const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { openDb } = require('./db');
const { AppError } = require('./errors');
const { agora, toInt, toStr, limitesDia, normSku } = require('./util');
const backup = require('./backup');

const MAGIC = [
  { ext: 'jpg', ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', ok: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', ok: (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' },
];

function createApp({ dbFile, dataDir, uploadsDir, env = process.env, cookieSecure = false } = {}) {
  const db = openDb(dbFile);
  const base = require('./services/base')(db);
  const estoque = require('./services/estoque')(db, base);
  const vendas = require('./services/vendas')(db, base, estoque);
  const financeiro = require('./services/financeiro')(db, base);
  const usuarios = require('./services/usuarios')(db, base, { sessaoHoras: Number(env.SESSAO_HORAS || 12) });
  const backupDir = env.BACKUP_DIR || path.join(dataDir, 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ── Segurança básica ──
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(self)',
    });
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
  const COOKIE = 'capricho_sid';
  app.use((req, res, next) => {
    req.token = cookies(req)[COOKIE];
    req.user = usuarios.usuarioPorToken(req.token);
    next();
  });
  // Bloqueia requisições de escrita vindas de outros sites
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const o = req.headers.origin;
    if (o) { try { if (new URL(o).host !== req.headers.host) return res.status(403).json({ erro: 'Origem não permitida.' }); } catch { return res.status(403).json({ erro: 'Origem inválida.' }); } }
    next();
  });

  const exigir = (min) => (req, res, next) => {
    if (!req.user) return res.status(401).json({ erro: 'Faça login para continuar.', codigo: 'LOGIN' });
    if (req.user.deve_trocar_senha && !req.path.startsWith('/api/auth')) return res.status(403).json({ erro: 'Defina uma nova senha para continuar.', codigo: 'TROCAR_SENHA' });
    if (usuarios.NIVEL[req.user.papel] < usuarios.NIVEL[min]) return res.status(403).json({ erro: 'Você não tem permissão para esta ação.' });
    next();
  };
  const caixa = exigir('caixa'), gerente = exigir('gerente'), admin = exigir('admin');
  const semCusto = (user, o) => {
    if (user.papel !== 'caixa') return o;
    const strip = (x) => { if (x && typeof x === 'object') { delete x.custo_cents; for (const k of Object.keys(x)) if (typeof x[k] === 'object') strip(x[k]); } return x; };
    return strip(JSON.parse(JSON.stringify(o)));
  };

  // ═══════════ ÁREA PÚBLICA (somente dados de vitrine) ═══════════
  const pub = express.Router();
  pub.use((req, res, next) => { res.set('Cache-Control', 'public, max-age=15'); next(); });

  pub.get('/config', (req, res) => {
    const c = base.getConfig();
    res.json({ loja_nome: c.loja_nome, whatsapp: c.whatsapp.replace(/\D/g, ''), mensagem_whatsapp: c.mensagem_whatsapp });
  });

  pub.get('/filtros', (req, res) => {
    const cond = 'p.publicado = 1 AND p.ativo = 1 AND v.ativo = 1';
    res.json({
      categorias: db.prepare(`SELECT DISTINCT c.id, c.nome FROM produtos p JOIN categorias c ON c.id=p.categoria_id JOIN variacoes v ON v.produto_id=p.id WHERE ${cond} ORDER BY c.nome`).all(),
      tamanhos: db.prepare(`SELECT DISTINCT v.tamanho FROM variacoes v JOIN produtos p ON p.id=v.produto_id WHERE ${cond} ORDER BY v.tamanho`).all().map((r) => r.tamanho),
      cores: db.prepare(`SELECT DISTINCT v.cor FROM variacoes v JOIN produtos p ON p.id=v.produto_id WHERE ${cond} ORDER BY v.cor`).all().map((r) => r.cor),
      preco: db.prepare(`SELECT MIN(preco_cents) min, MAX(preco_cents) max FROM produtos WHERE publicado=1 AND ativo=1`).get(),
    });
  });

  pub.get('/produtos', (req, res) => {
    const q = req.query, w = ['p.publicado = 1', 'p.ativo = 1'], p = [];
    const sub = ['v.produto_id = p.id', 'v.ativo = 1'], sp = [];
    if (q.busca) { w.push('(p.nome LIKE ? OR p.descricao LIKE ? OR p.marca LIKE ? OR p.tipo LIKE ?)'); const b = `%${String(q.busca).slice(0, 60)}%`; p.push(b, b, b, b); }
    if (q.categoria_id) { w.push('p.categoria_id = ?'); p.push(Number(q.categoria_id)); }
    if (q.min) { w.push('p.preco_cents >= ?'); p.push(Number(q.min)); }
    if (q.max) { w.push('p.preco_cents <= ?'); p.push(Number(q.max)); }
    if (q.tamanho) { sub.push('v.tamanho = ?'); sp.push(String(q.tamanho)); }
    if (q.cor) { sub.push('v.cor = ?'); sp.push(String(q.cor)); }
    if (q.disponivel === '1') sub.push('v.estoque > 0');
    w.push(`EXISTS (SELECT 1 FROM variacoes v WHERE ${sub.join(' AND ')})`); p.push(...sp);
    const prods = db.prepare(
      `SELECT p.id, p.nome, p.descricao, p.marca, p.tipo, p.preco_cents, p.link_compra, c.nome AS categoria, c.id AS categoria_id
       FROM produtos p JOIN categorias c ON c.id = p.categoria_id WHERE ${w.join(' AND ')} ORDER BY p.atualizado_em DESC, p.id DESC LIMIT 200`
    ).all(...p);
    const wa = base.getConfig().whatsapp.replace(/\D/g, '');
    for (const pr of prods) {
      pr.fotos = db.prepare('SELECT arquivo FROM produto_fotos WHERE produto_id = ? ORDER BY ordem, id').all(pr.id).map((f) => `/uploads/${f.arquivo}`);
      pr.variacoes = db.prepare('SELECT tamanho, cor, estoque FROM variacoes WHERE produto_id = ? AND ativo = 1 ORDER BY tamanho, cor').all(pr.id)
        .map((v) => ({ tamanho: v.tamanho, cor: v.cor, disponivel: v.estoque > 0, ultimas: v.estoque > 0 && v.estoque <= 2 }));
      pr.disponivel = pr.variacoes.some((v) => v.disponivel);
      pr.link_tipo = pr.link_compra ? 'custom' : (wa ? 'whatsapp' : null);
      pr.link = pr.link_compra || null;
      delete pr.link_compra;
    }
    res.json(prods);
  });
  app.use('/api/publico', pub);

  // ═══════════ AUTENTICAÇÃO ═══════════
  const tentativas = new Map();
  const chaveTent = (req) => `${req.ip}|${String(req.body?.login || '').toLowerCase()}`;
  app.post('/api/auth/login', wrap(async (req, res) => {
    const k = chaveTent(req), t = tentativas.get(k);
    if (t && t.n >= 5 && Date.now() < t.ate) throw new AppError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
    const u = await usuarios.autenticar(req.body?.login, req.body?.senha);
    if (!u) {
      const n = (t && Date.now() < t.ate ? t.n : 0) + 1;
      tentativas.set(k, { n, ate: Date.now() + 15 * 60 * 1000 });
      base.audit(null, 'login.falha', 'usuario', null, { login: String(req.body?.login || '').slice(0, 40) });
      throw new AppError(401, 'Login ou senha incorretos.');
    }
    tentativas.delete(k);
    const token = usuarios.abrirSessao(u.id);
    res.set('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Number(env.SESSAO_HORAS || 12) * 3600}${cookieSecure ? '; Secure' : ''}`);
    base.audit(u, 'login', 'usuario', u.id, null);
    res.json({ usuario: usuarios.pub(u) });
  }));
  app.post('/api/auth/logout', (req, res) => {
    if (req.token) usuarios.fecharSessao(req.token);
    res.set('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ ok: true });
  });
  app.get('/api/auth/eu', (req, res) => req.user ? res.json({ usuario: usuarios.pub(req.user) }) : res.status(401).json({ erro: 'Sem sessão.', codigo: 'LOGIN' }));
  app.post('/api/auth/trocar-senha', exigir('caixa'), wrap(async (req, res) => {
    await usuarios.trocarSenha(req.user, req.body.atual, req.body.nova);
    res.json({ ok: true });
  }));

  // ═══════════ CONFIGURAÇÕES / CATEGORIAS ═══════════
  app.get('/api/config', caixa, (req, res) => res.json({
    config: base.getConfig(), formas_pagamento: vendas.FORMAS, categorias_despesa: financeiro.CATEGORIAS_DESPESA,
  }));
  app.put('/api/config', admin, (req, res) => {
    const b = req.body || {}, out = {};
    const num = (k, campo, min, max) => { if (b[k] !== undefined) out[k] = String(toInt(b[k], campo, { min, max })); };
    num('etiqueta_largura_mm', 'Largura da etiqueta', 20, 200);
    num('etiqueta_altura_mm', 'Altura da etiqueta', 15, 200);
    num('estoque_minimo_padrao', 'Estoque mínimo padrão', 0, 1000);
    num('desconto_max_caixa_pct', 'Desconto máximo do caixa', 0, 100);
    const pct = (k, campo) => { if (b[k] !== undefined) { const n = Number(String(b[k]).replace(',', '.')); if (!(n >= 0 && n <= 30)) throw new AppError(400, `${campo} inválida.`); out[k] = String(n); } };
    pct('taxa_credito_pct', 'Taxa do crédito'); pct('taxa_debito_pct', 'Taxa do débito');
    if (b.whatsapp !== undefined) { const d = String(b.whatsapp).replace(/\D/g, ''); if (d && (d.length < 10 || d.length > 15)) throw new AppError(400, 'WhatsApp inválido. Use DDD + número (ex.: 61999998888).'); out.whatsapp = d; }
    if (b.mensagem_whatsapp !== undefined) out.mensagem_whatsapp = toStr(b.mensagem_whatsapp, 'Mensagem', { max: 200 });
    for (const [k, v] of Object.entries(out)) base.setConfig(k, v);
    base.audit(req.user, 'config.alterar', 'config', null, out);
    res.json({ config: base.getConfig() });
  });
  app.get('/api/categorias', caixa, (req, res) => res.json(db.prepare('SELECT id, nome FROM categorias WHERE ativo = 1 ORDER BY nome').all()));
  app.post('/api/categorias', gerente, (req, res) => {
    const nome = toStr(req.body.nome, 'Nome da categoria', { obrigatorio: true, max: 40 });
    if (db.prepare('SELECT 1 FROM categorias WHERE nome = ?').get(nome)) throw new AppError(409, 'Esta categoria já existe.');
    const id = Number(db.prepare('INSERT INTO categorias (nome) VALUES (?)').run(nome).lastInsertRowid);
    base.audit(req.user, 'categoria.criar', 'categoria', id, { nome });
    res.status(201).json({ id, nome });
  });

  // ═══════════ PRODUTOS E VARIAÇÕES ═══════════
  const produtoCompleto = (id) => {
    const p = db.prepare('SELECT p.*, c.nome AS categoria_nome FROM produtos p JOIN categorias c ON c.id = p.categoria_id WHERE p.id = ?').get(id);
    if (!p) return null;
    p.fotos = db.prepare('SELECT id, arquivo, ordem FROM produto_fotos WHERE produto_id = ? ORDER BY ordem, id').all(id);
    p.variacoes = db.prepare('SELECT * FROM variacoes WHERE produto_id = ? ORDER BY tamanho, cor').all(id);
    return p;
  };

  app.get('/api/produtos', caixa, (req, res) => {
    const q = req.query, w = [], p = [];
    if (q.busca) { w.push('(p.nome LIKE ? OR p.marca LIKE ? OR EXISTS (SELECT 1 FROM variacoes v WHERE v.produto_id = p.id AND v.sku LIKE ?))'); const b = `%${q.busca}%`; p.push(b, b, b); }
    if (q.categoria_id) { w.push('p.categoria_id = ?'); p.push(Number(q.categoria_id)); }
    if (q.status === 'ativo') w.push('p.ativo = 1'); else if (q.status === 'inativo') w.push('p.ativo = 0');
    if (q.publicado === '1') w.push('p.publicado = 1');
    const rows = db.prepare(
      `SELECT p.id, p.nome, p.marca, p.tipo, p.preco_cents, p.custo_cents, p.ativo, p.publicado, p.criado_em, c.nome AS categoria_nome,
              (SELECT arquivo FROM produto_fotos WHERE produto_id = p.id ORDER BY ordem, id LIMIT 1) AS foto,
              (SELECT COUNT(*) FROM variacoes WHERE produto_id = p.id AND ativo = 1) AS n_variacoes,
              (SELECT COALESCE(SUM(estoque),0) FROM variacoes WHERE produto_id = p.id AND ativo = 1) AS estoque_total
       FROM produtos p JOIN categorias c ON c.id = p.categoria_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.id DESC LIMIT 500`
    ).all(...p);
    res.json(semCusto(req.user, rows));
  });
  app.get('/api/produtos/:id', caixa, (req, res) => {
    const p = produtoCompleto(Number(req.params.id));
    if (!p) throw new AppError(404, 'Produto não encontrado.');
    res.json(semCusto(req.user, p));
  });
  app.post('/api/produtos', gerente, (req, res) => {
    const r = estoque.criarProduto(req.body, req.user);
    res.status(201).json({ ...r, produto: produtoCompleto(r.id) });
  });
  app.put('/api/produtos/:id', gerente, (req, res) => {
    estoque.editarProduto(Number(req.params.id), req.body, req.user);
    res.json(produtoCompleto(Number(req.params.id)));
  });
  app.post('/api/produtos/:id/variacoes', gerente, (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM produtos WHERE id = ?').get(id)) throw new AppError(404, 'Produto não encontrado.');
    const ids = estoque.criarVariacoes(id, req.body.variacoes, req.user);
    res.status(201).json({ ids, produto: produtoCompleto(id) });
  });
  app.put('/api/variacoes/:id', gerente, (req, res) => {
    estoque.editarVariacao(Number(req.params.id), req.body, req.user);
    res.json(estoque.variacaoPorId(Number(req.params.id)));
  });

  // Fotos (recebe a imagem bruta; valida pelo conteúdo, não pelo nome)
  app.post('/api/produtos/:id/fotos', gerente, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '6mb' }), (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM produtos WHERE id = ?').get(id)) throw new AppError(404, 'Produto não encontrado.');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100) throw new AppError(400, 'Envie uma imagem JPG, PNG ou WebP.');
    const tipo = MAGIC.find((m) => m.ok(buf));
    if (!tipo) throw new AppError(400, 'O arquivo não é uma imagem JPG, PNG ou WebP válida.');
    if (db.prepare('SELECT COUNT(*) c FROM produto_fotos WHERE produto_id = ?').get(id).c >= 8) throw new AppError(400, 'Limite de 8 fotos por produto.');
    const arquivo = `p${id}-${crypto.randomBytes(8).toString('hex')}.${tipo.ext}`;
    fs.writeFileSync(path.join(uploadsDir, arquivo), buf);
    const ordem = (db.prepare('SELECT COALESCE(MAX(ordem), -1) m FROM produto_fotos WHERE produto_id = ?').get(id).m) + 1;
    db.prepare('INSERT INTO produto_fotos (produto_id, arquivo, ordem) VALUES (?,?,?)').run(id, arquivo, ordem);
    base.audit(req.user, 'produto.foto_adicionar', 'produto', id, { arquivo });
    res.status(201).json(produtoCompleto(id));
  });
  app.delete('/api/produtos/:id/fotos/:fotoId', gerente, (req, res) => {
    const f = db.prepare('SELECT * FROM produto_fotos WHERE id = ? AND produto_id = ?').get(Number(req.params.fotoId), Number(req.params.id));
    if (!f) throw new AppError(404, 'Foto não encontrada.');
    db.prepare('DELETE FROM produto_fotos WHERE id = ?').run(f.id);
    try { fs.unlinkSync(path.join(uploadsDir, path.basename(f.arquivo))); } catch { /* já removida */ }
    base.audit(req.user, 'produto.foto_remover', 'produto', f.produto_id, { arquivo: f.arquivo });
    res.json(produtoCompleto(f.produto_id));
  });
  app.post('/api/produtos/:id/fotos/:fotoId/capa', gerente, (req, res) => {
    const pid = Number(req.params.id);
    const fotos = db.prepare('SELECT id FROM produto_fotos WHERE produto_id = ? ORDER BY ordem, id').all(pid).map((f) => f.id);
    const alvo = Number(req.params.fotoId);
    if (!fotos.includes(alvo)) throw new AppError(404, 'Foto não encontrada.');
    const nova = [alvo, ...fotos.filter((x) => x !== alvo)];
    const up = db.prepare('UPDATE produto_fotos SET ordem = ? WHERE id = ?');
    db.transaction(() => nova.forEach((fid, i) => up.run(i, fid)))();
    res.json(produtoCompleto(pid));
  });

  // ═══════════ ESTOQUE ═══════════
  app.get('/api/variacoes', caixa, (req, res) => {
    const q = req.query, w = [], p = [];
    if (q.busca) { const b = `%${q.busca}%`; w.push('(p.nome LIKE ? OR v.sku LIKE ? OR p.marca LIKE ?)'); p.push(b, b, b); }
    if (q.categoria_id) { w.push('p.categoria_id = ?'); p.push(Number(q.categoria_id)); }
    if (q.produto_id) { w.push('p.id = ?'); p.push(Number(q.produto_id)); }
    if (q.tamanho) { w.push('v.tamanho = ?'); p.push(String(q.tamanho)); }
    if (q.cor) { w.push('v.cor = ?'); p.push(String(q.cor)); }
    if (q.situacao === 'zerado') w.push('v.estoque = 0');
    else if (q.situacao === 'baixo') w.push('v.estoque > 0 AND v.estoque <= v.estoque_minimo');
    else if (q.situacao === 'alerta') w.push('v.estoque <= v.estoque_minimo');
    if (q.ativo !== 'todos') w.push('v.ativo = 1 AND p.ativo = 1');
    const rows = db.prepare(`${estoque.SQL_VARIACAO} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.nome, v.tamanho, v.cor LIMIT 1000`).all(...p);
    res.json(semCusto(req.user, rows));
  });
  // Consulta do caixa: identifica a peça a partir do código lido na etiqueta
  app.get('/api/variacoes/sku/:sku', caixa, (req, res) => {
    const v = estoque.variacaoPorSku(normSku(req.params.sku));
    if (!v) throw new AppError(404, `Código ${normSku(req.params.sku) || '(vazio)'} não encontrado.`, 'SKU_NAO_ENCONTRADO');
    res.json(semCusto(req.user, v));
  });
  app.post('/api/variacoes/:id/entrada', gerente, (req, res) => {
    const apos = estoque.entrada(Number(req.params.id), req.body.qtd, { custo_cents: req.body.custo_cents, motivo: req.body.motivo }, req.user);
    res.json({ estoque: apos });
  });
  app.post('/api/variacoes/:id/ajuste', gerente, (req, res) => {
    const apos = estoque.ajustar(Number(req.params.id), req.body.novo_estoque, req.body.motivo, req.user);
    res.json({ estoque: apos });
  });
  app.get('/api/movimentacoes', gerente, (req, res) => {
    const q = req.query, w = [], p = [];
    const { inicio, fim } = limitesDia(q.de, q.ate, base.getConfig().fuso);
    if (inicio) { w.push('m.criado_em >= ?'); p.push(inicio); }
    if (fim) { w.push('m.criado_em <= ?'); p.push(fim); }
    if (q.tipo) { w.push('m.tipo = ?'); p.push(String(q.tipo)); }
    if (q.variacao_id) { w.push('m.variacao_id = ?'); p.push(Number(q.variacao_id)); }
    if (q.busca) { const b = `%${q.busca}%`; w.push('(pr.nome LIKE ? OR v.sku LIKE ?)'); p.push(b, b); }
    res.json(db.prepare(
      `SELECT m.*, v.sku, v.tamanho, v.cor, pr.nome AS produto_nome, u.nome AS usuario_nome
       FROM movimentacoes m JOIN variacoes v ON v.id = m.variacao_id JOIN produtos pr ON pr.id = v.produto_id LEFT JOIN usuarios u ON u.id = m.usuario_id
       ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.id DESC LIMIT ?`
    ).all(...p, Math.min(Number(q.limite) || 300, 2000)));
  });

  // ═══════════ ETIQUETAS ═══════════
  app.post('/api/etiquetas/gerar', gerente, wrap(async (req, res) => {
    const itens = Array.isArray(req.body.itens) ? req.body.itens : [];
    if (!itens.length) throw new AppError(400, 'Selecione ao menos uma peça para etiquetar.');
    const out = []; let total = 0;
    for (const it of itens.slice(0, 200)) {
      const v = estoque.variacaoPorId(Number(it.variacao_id));
      if (!v) throw new AppError(404, 'Variação não encontrada.');
      const qtd = toInt(it.qtd, 'Quantidade de etiquetas', { min: 1, max: 500 });
      total += qtd;
      const qr = await QRCode.toString(v.sku, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
      out.push({ variacao_id: v.id, sku: v.sku, produto: v.produto_nome, marca: v.marca, tamanho: v.tamanho, cor: v.cor, preco_cents: v.preco_cents, qtd, qr });
    }
    if (total > 1000) throw new AppError(400, 'Máximo de 1000 etiquetas por impressão.');
    if (!req.body.preview) base.audit(req.user, 'etiqueta.imprimir', 'variacao', null, { itens: out.map((o) => `${o.sku}x${o.qtd}`).join(',').slice(0, 500) });
    res.json({ etiquetas: out, config: { largura_mm: Number(base.getConfig().etiqueta_largura_mm), altura_mm: Number(base.getConfig().etiqueta_altura_mm) } });
  }));

  // ═══════════ VENDAS ═══════════
  app.post('/api/vendas', caixa, (req, res) => {
    const r = vendas.criar(req.body, req.user);
    res.status(r.duplicada ? 200 : 201).json(semCusto(req.user, r));
  });
  app.get('/api/vendas', caixa, (req, res) => {
    const q = req.query;
    const { inicio, fim } = limitesDia(q.de, q.ate, base.getConfig().fuso);
    res.json(semCusto(req.user, vendas.listar({
      inicio, fim, forma: q.forma, status: q.status, busca: q.busca, limite: q.limite,
      usuario_id: req.user.papel === 'caixa' ? req.user.id : q.usuario_id,
    })));
  });
  app.get('/api/vendas/:id', caixa, (req, res) => {
    const v = vendas.detalhe(Number(req.params.id));
    if (!v || (req.user.papel === 'caixa' && v.usuario_id !== req.user.id)) throw new AppError(404, 'Venda não encontrada.');
    res.json(semCusto(req.user, v));
  });
  app.post('/api/vendas/:id/cancelar', gerente, (req, res) => res.json(vendas.cancelar(Number(req.params.id), req.body.motivo, req.user)));
  app.post('/api/vendas/:id/devolucoes', gerente, (req, res) => res.json(vendas.devolver(Number(req.params.id), req.body, req.user)));

  // ═══════════ FINANCEIRO ═══════════
  app.get('/api/relatorios', gerente, (req, res) => res.json(financeiro.relatorio(req.query)));
  app.post('/api/despesas', gerente, (req, res) => res.status(201).json({ id: financeiro.criarDespesa(req.body, req.user) }));
  app.delete('/api/despesas/:id', gerente, (req, res) => { financeiro.removerDespesa(Number(req.params.id), req.user); res.json({ ok: true }); });

  app.get('/api/painel', caixa, (req, res) => {
    const fuso = base.getConfig().fuso;
    const hoje = diaHoje(fuso);
    const { inicio, fim } = limitesDia(hoje, hoje, fuso);
    const mine = req.user.papel === 'caixa' ? req.user.id : null;
    const vendasHoje = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total_cents),0) total, COALESCE(SUM(custo_cents),0) custo FROM vendas WHERE status='concluida' AND criado_em BETWEEN ? AND ? ${mine ? 'AND usuario_id = ' + Number(mine) : ''}`).get(inicio, fim);
    const alertas = db.prepare(`SELECT COUNT(*) n FROM variacoes v JOIN produtos p ON p.id=v.produto_id WHERE v.ativo=1 AND p.ativo=1 AND v.estoque <= v.estoque_minimo`).get().n;
    const out = { hoje: { vendas: vendasHoje.n, faturamento: vendasHoje.total }, alertas_estoque: alertas, pecas_em_estoque: db.prepare('SELECT COALESCE(SUM(estoque),0) n FROM variacoes WHERE ativo=1').get().n };
    if (req.user.papel !== 'caixa') {
      out.hoje.lucro_bruto = vendasHoje.total - vendasHoje.custo;
      const mes = hoje.slice(0, 7);
      const r = financeiro.relatorio({ de: `${mes}-01`, ate: hoje });
      out.mes = r.resumo;
      out.valor_estoque_custo = db.prepare('SELECT COALESCE(SUM(v.estoque * p.custo_cents),0) n FROM variacoes v JOIN produtos p ON p.id=v.produto_id WHERE v.ativo=1').get().n;
      out.ultimas = vendas.listar({ limite: 6 });
    } else {
      out.ultimas = vendas.listar({ limite: 6, usuario_id: mine });
    }
    res.json(semCusto(req.user, out));
  });

  // ═══════════ USUÁRIOS / AUDITORIA / BACKUP ═══════════
  app.get('/api/usuarios', admin, (req, res) => res.json(usuarios.listar()));
  app.post('/api/usuarios', admin, wrap(async (req, res) => res.status(201).json({ id: await usuarios.criar({ ...req.body, deve_trocar_senha: true }, req.user) })));
  app.put('/api/usuarios/:id', admin, (req, res) => { usuarios.editar(Number(req.params.id), req.body, req.user); res.json({ ok: true }); });
  app.post('/api/usuarios/:id/senha', admin, wrap(async (req, res) => { await usuarios.redefinirSenha(Number(req.params.id), req.body.nova, req.user); res.json({ ok: true }); }));
  app.get('/api/auditoria', gerente, (req, res) => {
    const q = req.query, w = [], p = [];
    const { inicio, fim } = limitesDia(q.de, q.ate, base.getConfig().fuso);
    if (inicio) { w.push('criado_em >= ?'); p.push(inicio); }
    if (fim) { w.push('criado_em <= ?'); p.push(fim); }
    if (q.acao) { w.push('acao LIKE ?'); p.push(`${q.acao}%`); }
    res.json(db.prepare(`SELECT * FROM auditoria ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...p, Math.min(Number(q.limite) || 300, 2000)));
  });
  app.get('/api/backups', admin, (req, res) => res.json(backup.listar(backupDir)));
  app.post('/api/backups', admin, wrap(async (req, res) => {
    const nome = await backup.criarBackup(db, backupDir);
    base.audit(req.user, 'backup.criar', 'backup', null, { nome });
    res.status(201).json({ nome });
  }));
  app.get('/api/backups/:nome', admin, (req, res) => {
    const nome = path.basename(req.params.nome);
    if (!backup.listar(backupDir).some((b) => b.nome === nome)) throw new AppError(404, 'Backup não encontrado.');
    base.audit(req.user, 'backup.baixar', 'backup', null, { nome });
    res.download(path.join(backupDir, nome), nome);
  });

  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

  // ═══════════ ARQUIVOS ESTÁTICOS ═══════════
  const pubDir = path.join(__dirname, '..', 'public');
  app.use('/uploads', express.static(uploadsDir, { maxAge: '7d', index: false, dotfiles: 'deny' }));
  app.get('/vendor/jsqr.js', (req, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', 'jsqr', 'dist', 'jsQR.js')));
  app.get(/^\/admin$/, (req, res) => res.redirect('/admin/'));
  app.use('/admin', express.static(path.join(pubDir, 'admin'), { maxAge: 0, etag: true }));
  app.use('/', express.static(path.join(pubDir, 'loja'), { maxAge: 0, etag: true }));

  // ═══════════ ERROS ═══════════
  app.use((err, req, res, next) => {
    if (err instanceof AppError) return res.status(err.status).json({ erro: err.message, codigo: err.codigo });
    if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'Arquivo grande demais.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Requisição inválida.' });
    if (err.code && String(err.code).startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ erro: 'A operação viola uma regra de integridade dos dados (ex.: estoque negativo ou registro duplicado).' });
    console.error('[erro]', err);
    res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
  });

  return { app, db, services: { base, estoque, vendas, financeiro, usuarios }, backupDir };
}

function diaHoje(fuso) {
  const { diaLocal } = require('./util');
  return diaLocal(agora(), fuso);
}

module.exports = { createApp };
