const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server/app');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));
  const ctx = createApp({ dbFile: path.join(dir, 't.db'), dataDir: dir, uploadsDir: path.join(dir, 'up') });
  await ctx.services.usuarios.garantirAdmin({ ADMIN_PASSWORD: 'senha-inicial-1' });
  const server = await new Promise((r) => { const s = ctx.app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    const call = async (method, url, body, raw) => {
      const res = await fetch(base + url, {
        method, headers: { ...(raw ? raw.headers : body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: raw ? raw.body : body ? JSON.stringify(body) : undefined,
      });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      let data = null; try { data = await res.json(); } catch { /* sem corpo */ }
      return { status: res.status, data };
    };
    return { call, get: (u) => call('GET', u), post: (u, b) => call('POST', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u) };
  };
  const close = () => new Promise((r) => { server.close(() => { ctx.db.close(); r(); }); server.closeAllConnections(); });
  return { ...ctx, base, client, close };
}

async function logarAdmin(c) {
  let r = await c.post('/api/auth/login', { login: 'admin', senha: 'senha-inicial-1' });
  assert.equal(r.status, 200);
  assert.equal(r.data.usuario.deve_trocar_senha, true);
  r = await c.post('/api/auth/trocar-senha', { atual: 'senha-inicial-1', nova: 'senha-nova-123' });
  assert.equal(r.status, 200);
}

async function produtoExemplo(c, extra = {}) {
  const cats = (await c.get('/api/categorias')).data;
  const r = await c.post('/api/produtos', {
    nome: 'Camiseta Básica', categoria_id: cats[1].id, custo_cents: 2500, preco_cents: 5990, publicado: true,
    variacoes: [{ tamanho: 'p', cor: 'preta', qtd: 3 }, { tamanho: 'PP', cor: 'Branca', qtd: 5 }], ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.produto;
}

test('login protege a área administrativa e exige troca da senha inicial', async () => {
  const t = await boot(); const c = t.client();
  assert.equal((await c.get('/api/produtos')).status, 401);
  assert.equal((await c.post('/api/auth/login', { login: 'admin', senha: 'errada' })).status, 401);
  await c.post('/api/auth/login', { login: 'admin', senha: 'senha-inicial-1' });
  const bloqueado = await c.get('/api/produtos');
  assert.equal(bloqueado.status, 403);
  assert.equal(bloqueado.data.codigo, 'TROCAR_SENHA');
  await c.post('/api/auth/trocar-senha', { atual: 'senha-inicial-1', nova: 'senha-nova-123' });
  assert.equal((await c.get('/api/produtos')).status, 200);
  await t.close();
});

test('cadastro gera SKU único por variação e registra estoque inicial', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c);
  assert.equal(p.variacoes.length, 2);
  const skus = p.variacoes.map((v) => v.sku);
  assert.match(skus[0], /^CAP\d{6}$/); assert.notEqual(skus[0], skus[1]);
  assert.deepEqual(p.variacoes.map((v) => v.cor).sort(), ['Branca', 'Preta']); // normalizado
  const dup = await c.post(`/api/produtos/${p.id}/variacoes`, { variacoes: [{ tamanho: 'P', cor: 'PRETA', qtd: 1 }] });
  assert.equal(dup.status, 409);
  const mov = (await c.get('/api/movimentacoes')).data;
  assert.equal(mov.length, 2); assert.ok(mov.every((m) => m.tipo === 'entrada'));
  await t.close();
});

test('venda baixa estoque só na confirmação e nunca deixa negativo', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c); const v = p.variacoes[0];
  const lookup = await c.get(`/api/variacoes/sku/${v.sku.toLowerCase()}`);
  assert.equal(lookup.status, 200);
  assert.equal((await c.get(`/api/variacoes?busca=${v.sku}`)).data[0].estoque, 3, 'bipar não altera estoque');

  const ok = await c.post('/api/vendas', { chave: 'k1', itens: [{ sku: v.sku, qtd: 2 }], forma_pagamento: 'Pix' });
  assert.equal(ok.status, 201); assert.equal(ok.data.venda.total_cents, 11980);
  assert.equal((await c.get(`/api/variacoes?busca=${v.sku}`)).data[0].estoque, 1);

  const demais = await c.post('/api/vendas', { chave: 'k2', itens: [{ sku: v.sku, qtd: 2 }], forma_pagamento: 'Pix' });
  assert.equal(demais.status, 409);
  assert.equal((await c.get(`/api/variacoes?busca=${v.sku}`)).data[0].estoque, 1, 'falha não altera estoque');
  await t.close();
});

test('mesma chave não duplica a venda (leitura/clique repetido)', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c); const v = p.variacoes[0];
  const corpo = { chave: 'mesma', itens: [{ sku: v.sku, qtd: 1 }], forma_pagamento: 'Dinheiro' };
  const a = await c.post('/api/vendas', corpo), b = await c.post('/api/vendas', corpo);
  assert.equal(a.status, 201); assert.equal(b.status, 200); assert.equal(b.data.duplicada, true);
  assert.equal(a.data.venda.id, b.data.venda.id);
  assert.equal((await c.get(`/api/variacoes?busca=${v.sku}`)).data[0].estoque, 2);
  await t.close();
});

test('vendas simultâneas da última unidade: só uma passa', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c, { variacoes: [{ tamanho: 'G', cor: 'Azul', qtd: 1 }] }); const v = p.variacoes[0];
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => c.post('/api/vendas', { chave: `sim-${i}`, itens: [{ sku: v.sku, qtd: 1 }], forma_pagamento: 'Pix' })));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(rs.filter((r) => r.status === 409).length, 7);
  assert.equal((await c.get(`/api/variacoes?busca=${v.sku}`)).data[0].estoque, 0);
  await t.close();
});

test('cancelamento devolve estoque; devolução parcial respeita desconto e limites', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c); const [a, b] = p.variacoes;
  const est = async (sku) => (await c.get(`/api/variacoes?busca=${sku}`)).data[0].estoque;

  const v1 = (await c.post('/api/vendas', { chave: 'c1', itens: [{ sku: a.sku, qtd: 2 }], forma_pagamento: 'Pix' })).data.venda;
  assert.equal(await est(a.sku), 1);
  assert.equal((await c.post(`/api/vendas/${v1.id}/cancelar`, {})).status, 400, 'motivo obrigatório');
  assert.equal((await c.post(`/api/vendas/${v1.id}/cancelar`, { motivo: 'Cliente desistiu' })).status, 200);
  assert.equal(await est(a.sku), 3);
  assert.equal((await c.post(`/api/vendas/${v1.id}/cancelar`, { motivo: 'x' })).status, 409, 'não cancela duas vezes');

  // venda de 2 un. (11.980) com 10% de desconto => paga 10.782; devolve 1 => 5.391
  const v2 = (await c.post('/api/vendas', { chave: 'c2', itens: [{ sku: b.sku, qtd: 2 }], forma_pagamento: 'Pix', desconto_cents: 1198 })).data.venda;
  const dev = await c.post(`/api/vendas/${v2.id}/devolucoes`, { itens: [{ venda_item_id: v2.itens[0].id, qtd: 1 }], repor_estoque: true, motivo: 'Tamanho errado' });
  assert.equal(dev.status, 200); assert.equal(dev.data.devolucoes[0].valor_cents, 5391);
  assert.equal(await est(b.sku), 4);
  const exc = await c.post(`/api/vendas/${v2.id}/devolucoes`, { itens: [{ venda_item_id: v2.itens[0].id, qtd: 2 }], motivo: 'x' });
  assert.equal(exc.status, 409);
  assert.equal((await c.post(`/api/vendas/${v2.id}/cancelar`, { motivo: 'x' })).status, 409, 'com devolução não cancela inteiro');
  await t.close();
});

test('ajuste exige motivo e registra a divergência', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const v = (await produtoExemplo(c)).variacoes[0];
  assert.equal((await c.post(`/api/variacoes/${v.id}/ajuste`, { novo_estoque: 1 })).status, 400);
  assert.equal((await c.post(`/api/variacoes/${v.id}/ajuste`, { novo_estoque: 1, motivo: 'Contagem' })).status, 200);
  const m = (await c.get(`/api/movimentacoes?variacao_id=${v.id}&tipo=ajuste`)).data;
  assert.equal(m[0].quantidade, -2); assert.equal(m[0].estoque_apos, 1);
  await t.close();
});

test('perfil caixa: vende, mas não vê custo, não cancela e não gerencia', async () => {
  const t = await boot(); const adm = t.client(); await logarAdmin(adm);
  const p = await produtoExemplo(adm); const v = p.variacoes[0];
  assert.equal((await adm.post('/api/usuarios', { nome: 'Ana', login: 'ana', senha: 'senha-ana-123', papel: 'caixa' })).status, 201);
  const c = t.client();
  await c.post('/api/auth/login', { login: 'ana', senha: 'senha-ana-123' });
  await c.post('/api/auth/trocar-senha', { atual: 'senha-ana-123', nova: 'ana-nova-1234' });
  const prod = (await c.get(`/api/produtos/${p.id}`)).data;
  assert.equal(prod.custo_cents, undefined);
  assert.equal((await c.get(`/api/variacoes/sku/${v.sku}`)).data.custo_cents, undefined);
  assert.equal((await c.post('/api/produtos', {})).status, 403);
  assert.equal((await c.get('/api/relatorios')).status, 403);
  assert.equal((await c.get('/api/usuarios')).status, 403);
  const venda = await c.post('/api/vendas', { chave: 'ana1', itens: [{ sku: v.sku, qtd: 1 }], forma_pagamento: 'Pix' });
  assert.equal(venda.status, 201); assert.equal(venda.data.venda.custo_cents, undefined);
  assert.equal((await c.post(`/api/vendas/${venda.data.venda.id}/cancelar`, { motivo: 'x' })).status, 403);
  const desc = await c.post('/api/vendas', { chave: 'ana2', itens: [{ sku: v.sku, qtd: 1 }], forma_pagamento: 'Pix', desconto_cents: 3000 });
  assert.equal(desc.status, 403, 'desconto acima do limite');
  await t.close();
});

test('relatório: lucro bruto e líquido sem contar o custo duas vezes', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const v = (await produtoExemplo(c)).variacoes[0];
  await c.put('/api/config', { taxa_credito_pct: '3' });
  await c.post('/api/vendas', { chave: 'r1', itens: [{ sku: v.sku, qtd: 2 }], forma_pagamento: 'Cartão de crédito' }); // 11.980; custo 5.000
  const hoje = new Date().toISOString().slice(0, 10);
  await c.post('/api/despesas', { descricao: 'Sacolas', categoria: 'Embalagens', valor_cents: 1000, data: hoje });
  const r = (await c.get('/api/relatorios')).data.resumo;
  assert.equal(r.faturamento, 11980); assert.equal(r.cmv, 5000); assert.equal(r.lucro_bruto, 6980);
  assert.equal(r.vendas, 1); assert.equal(r.ticket_medio, 11980);
  assert.equal(r.despesas, 1000); assert.equal(r.taxas_cartao, 359);
  assert.equal(r.lucro_liquido, 6980 - 1000 - 359);
  const f = (await c.get('/api/relatorios?categoria_id=1')).data.resumo;
  assert.equal(f.lucro_liquido, null, 'com filtro de produto/categoria não há lucro líquido');
  await t.close();
});

test('vitrine: só mostra publicados, sem custo e com disponibilidade', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const pub = await produtoExemplo(c, { link_compra: 'https://instagram.com/capricho' });
  await produtoExemplo(c, { nome: 'Rascunho', publicado: false });
  const anon = t.client();
  const lista = (await anon.get('/api/publico/produtos')).data;
  assert.equal(lista.length, 1); assert.equal(lista[0].nome, 'Camiseta Básica');
  const txt = JSON.stringify(lista);
  for (const w of ['custo_cents', 'sku', 'CAP0', '"estoque"', 'senha', 'usuario']) assert.ok(!txt.includes(w), 'vazou: ' + w + ' em ' + txt);
  assert.equal(lista[0].link, 'https://instagram.com/capricho');
  // esgota uma variação => aparece indisponível
  const v = pub.variacoes[0];
  await c.post('/api/vendas', { chave: 'v1', itens: [{ sku: v.sku, qtd: 3 }], forma_pagamento: 'Pix' });
  const l2 = (await anon.get('/api/publico/produtos')).data[0];
  assert.equal(l2.variacoes.find((x) => x.tamanho === 'P').disponivel, false);
  assert.equal(l2.disponivel, true);
  assert.equal((await anon.get('/api/publico/produtos?tamanho=G')).data.length, 0);
  assert.equal((await anon.get('/api/publico/produtos?tamanho=PP&cor=Branca&disponivel=1')).data.length, 1);
  // oculta
  await c.put(`/api/produtos/${pub.id}`, { publicado: false });
  assert.equal((await anon.get('/api/publico/produtos')).data.length, 0);
  // área admin segue fechada
  assert.equal((await anon.get('/api/vendas')).status, 401);
  assert.equal((await anon.get('/api/relatorios')).status, 401);
  await t.close();
});

test('produto desativado não pode ser vendido; link inseguro é rejeitado', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c);
  assert.equal((await c.post('/api/produtos', { nome: 'X', categoria_id: 1, custo_cents: 1, preco_cents: 2, link_compra: 'javascript:alert(1)', variacoes: [{ tamanho: 'P', cor: 'A', qtd: 1 }] })).status, 400);
  await c.put(`/api/produtos/${p.id}`, { ativo: false });
  const r = await c.post('/api/vendas', { chave: 'd1', itens: [{ sku: p.variacoes[0].sku, qtd: 1 }], forma_pagamento: 'Pix' });
  assert.equal(r.status, 409);
  await t.close();
});

test('upload de foto valida o conteúdo real do arquivo', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const p = await produtoExemplo(c);
  const falso = await c.call('POST', `/api/produtos/${p.id}/fotos`, null, { headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.alloc(500, 65) });
  assert.equal(falso.status, 400);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]);
  const ok = await c.call('POST', `/api/produtos/${p.id}/fotos`, null, { headers: { 'Content-Type': 'image/jpeg' }, body: jpg });
  assert.equal(ok.status, 201); assert.equal(ok.data.fotos.length, 1);
  assert.match(ok.data.fotos[0].arquivo, /^p\d+-[0-9a-f]{16}\.jpg$/);
  await t.close();
});

test('etiquetas: QR contém exatamente o SKU da variação; backup funciona', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const v = (await produtoExemplo(c)).variacoes[0];
  const r = (await c.post('/api/etiquetas/gerar', { itens: [{ variacao_id: v.id, qtd: 3 }] })).data;
  assert.equal(r.etiquetas[0].sku, v.sku); assert.equal(r.etiquetas[0].qtd, 3);
  assert.ok(r.etiquetas[0].qr.startsWith('<svg'));
  const b = await c.post('/api/backups', {});
  assert.equal(b.status, 201);
  assert.ok((await c.get('/api/backups')).data.some((x) => x.nome === b.data.nome));
  await t.close();
});

test('requisições de outro site (Origin diferente) são bloqueadas', async () => {
  const t = await boot(); const c = t.client(); await logarAdmin(c);
  const res = await fetch(t.base + '/api/categorias', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://site-malicioso.com' }, body: '{"nome":"x"}' });
  assert.equal(res.status, 403);
  await t.close();
});
