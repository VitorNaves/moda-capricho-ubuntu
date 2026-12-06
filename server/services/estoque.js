const { AppError } = require('../errors');
const { agora, toInt, toStr, normCor, normTamanho, linkSeguro } = require('../util');

module.exports = (db, base) => {
  const { audit, getConfig } = base;

  // ── Núcleo atômico: SEMPRE chamar dentro de uma transação ──────────────
  // Garante que o estoque nunca fique negativo (UPDATE condicional + CHECK do banco).
  function mover(db_, { variacao_id, tipo, delta, motivo = '', venda_id = null, usuario_id = null, custo_unit_cents = null }) {
    const r = db.prepare('UPDATE variacoes SET estoque = estoque + ? WHERE id = ? AND estoque + ? >= 0').run(delta, variacao_id, delta);
    if (r.changes === 0) throw new AppError(409, 'Estoque insuficiente para esta operação.', 'ESTOQUE_INSUFICIENTE');
    const { estoque } = db.prepare('SELECT estoque FROM variacoes WHERE id = ?').get(variacao_id);
    db.prepare(
      `INSERT INTO movimentacoes (variacao_id, tipo, quantidade, estoque_apos, custo_unit_cents, motivo, venda_id, usuario_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(variacao_id, tipo, delta, estoque, custo_unit_cents, motivo, venda_id, usuario_id, agora());
    return estoque;
  }

  const SQL_VARIACAO = `
    SELECT v.id, v.produto_id, v.sku, v.tamanho, v.cor, v.estoque, v.estoque_minimo, v.ativo,
           p.nome AS produto_nome, p.marca, p.preco_cents, p.custo_cents, p.ativo AS produto_ativo,
           p.categoria_id, c.nome AS categoria_nome,
           (SELECT arquivo FROM produto_fotos WHERE produto_id = p.id ORDER BY ordem, id LIMIT 1) AS foto
    FROM variacoes v JOIN produtos p ON p.id = v.produto_id JOIN categorias c ON c.id = p.categoria_id`;

  const variacaoPorSku = (sku) => db.prepare(`${SQL_VARIACAO} WHERE v.sku = ?`).get(sku);
  const variacaoPorId = (id) => db.prepare(`${SQL_VARIACAO} WHERE v.id = ?`).get(id);

  function criarVariacao(produto_id, { tamanho, cor, qtd = 0, estoque_minimo }, user) {
    const t = normTamanho(toStr(tamanho, 'Tamanho', { obrigatorio: true, max: 20 }));
    const c = normCor(toStr(cor, 'Cor', { obrigatorio: true, max: 30 }));
    const q = toInt(qtd, 'Quantidade', { min: 0, max: 100000 });
    const min = estoque_minimo == null ? Number(getConfig().estoque_minimo_padrao || 2) : toInt(estoque_minimo, 'Estoque mínimo', { min: 0, max: 1000 });
    const dup = db.prepare('SELECT id FROM variacoes WHERE produto_id = ? AND tamanho = ? AND cor = ?').get(produto_id, t, c);
    if (dup) throw new AppError(409, `A variação ${t} / ${c} já existe neste produto.`);
    const ins = db.prepare(
      'INSERT INTO variacoes (produto_id, sku, tamanho, cor, estoque, estoque_minimo, criado_em) VALUES (?,?,?,?,0,?,?)'
    ).run(produto_id, 'TMP' + Math.random().toString(36).slice(2), t, c, min, agora());
    const id = Number(ins.lastInsertRowid);
    const sku = 'CAP' + String(id).padStart(6, '0'); // único por construção (derivado do id)
    db.prepare('UPDATE variacoes SET sku = ? WHERE id = ?').run(sku, id);
    if (q > 0) mover(db, { variacao_id: id, tipo: 'entrada', delta: q, motivo: 'Estoque inicial', usuario_id: user?.id });
    return id;
  }

  const criarVariacoes = db.transaction((produto_id, lista, user) => {
    if (!Array.isArray(lista) || !lista.length) throw new AppError(400, 'Informe ao menos uma variação (tamanho e cor).');
    if (lista.length > 200) throw new AppError(400, 'Muitas variações de uma vez (máximo 200).');
    const ids = lista.map((v) => criarVariacao(produto_id, v, user));
    audit(user, 'variacoes.criar', 'produto', produto_id, { variacoes: ids.length });
    return ids;
  });

  const criarProduto = db.transaction((d, user) => {
    const nome = toStr(d.nome, 'Nome', { obrigatorio: true, max: 120 });
    const cat = db.prepare('SELECT id FROM categorias WHERE id = ? AND ativo = 1').get(Number(d.categoria_id));
    if (!cat) throw new AppError(400, 'Selecione uma categoria válida.');
    const custo = toInt(d.custo_cents, 'Preço de custo', { min: 0, max: 100000000 });
    const preco = toInt(d.preco_cents, 'Preço de venda', { min: 1, max: 100000000 });
    const t = agora();
    const r = db.prepare(
      `INSERT INTO produtos (nome, descricao, categoria_id, tipo, marca, custo_cents, preco_cents, publicado, link_compra, criado_em, atualizado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    ).run(nome, toStr(d.descricao, 'Descrição', { max: 2000, multilinha: true }), cat.id,
      toStr(d.tipo, 'Tipo', { max: 60 }), toStr(d.marca, 'Marca', { max: 60 }), custo, preco,
      d.publicado ? 1 : 0, linkSeguro(d.link_compra), t, t);
    const id = Number(r.lastInsertRowid);
    const ids = criarVariacoes(id, d.variacoes, user);
    audit(user, 'produto.criar', 'produto', id, { nome, variacoes: ids.length });
    return { id, variacoes: ids };
  });

  const editarProduto = db.transaction((id, d, user) => {
    const atual = db.prepare('SELECT * FROM produtos WHERE id = ?').get(id);
    if (!atual) throw new AppError(404, 'Produto não encontrado.');
    const novo = {
      nome: d.nome !== undefined ? toStr(d.nome, 'Nome', { obrigatorio: true, max: 120 }) : atual.nome,
      descricao: d.descricao !== undefined ? toStr(d.descricao, 'Descrição', { max: 2000, multilinha: true }) : atual.descricao,
      categoria_id: d.categoria_id !== undefined ? Number(d.categoria_id) : atual.categoria_id,
      tipo: d.tipo !== undefined ? toStr(d.tipo, 'Tipo', { max: 60 }) : atual.tipo,
      marca: d.marca !== undefined ? toStr(d.marca, 'Marca', { max: 60 }) : atual.marca,
      custo_cents: d.custo_cents !== undefined ? toInt(d.custo_cents, 'Preço de custo', { min: 0, max: 100000000 }) : atual.custo_cents,
      preco_cents: d.preco_cents !== undefined ? toInt(d.preco_cents, 'Preço de venda', { min: 1, max: 100000000 }) : atual.preco_cents,
      ativo: d.ativo !== undefined ? (d.ativo ? 1 : 0) : atual.ativo,
      publicado: d.publicado !== undefined ? (d.publicado ? 1 : 0) : atual.publicado,
      link_compra: d.link_compra !== undefined ? linkSeguro(d.link_compra) : atual.link_compra,
    };
    if (!db.prepare('SELECT 1 FROM categorias WHERE id = ?').get(novo.categoria_id)) throw new AppError(400, 'Categoria inválida.');
    db.prepare(
      `UPDATE produtos SET nome=@nome, descricao=@descricao, categoria_id=@categoria_id, tipo=@tipo, marca=@marca,
       custo_cents=@custo_cents, preco_cents=@preco_cents, ativo=@ativo, publicado=@publicado, link_compra=@link_compra,
       atualizado_em=@t WHERE id=@id`
    ).run({ ...novo, t: agora(), id });
    const mudancas = {};
    for (const k of Object.keys(novo)) if (novo[k] !== atual[k]) mudancas[k] = [atual[k], novo[k]];
    if (Object.keys(mudancas).length) audit(user, 'produto.editar', 'produto', id, mudancas);
    return id;
  });

  const editarVariacao = db.transaction((id, d, user) => {
    const v = db.prepare('SELECT * FROM variacoes WHERE id = ?').get(id);
    if (!v) throw new AppError(404, 'Variação não encontrada.');
    const ativo = d.ativo !== undefined ? (d.ativo ? 1 : 0) : v.ativo;
    const min = d.estoque_minimo !== undefined ? toInt(d.estoque_minimo, 'Estoque mínimo', { min: 0, max: 1000 }) : v.estoque_minimo;
    db.prepare('UPDATE variacoes SET ativo = ?, estoque_minimo = ? WHERE id = ?').run(ativo, min, id);
    audit(user, 'variacao.editar', 'variacao', id, { sku: v.sku, ativo, estoque_minimo: min });
  });

  const entrada = db.transaction((variacao_id, qtd, { custo_cents, motivo } = {}, user) => {
    const v = db.prepare('SELECT * FROM variacoes WHERE id = ?').get(variacao_id);
    if (!v) throw new AppError(404, 'Variação não encontrada.');
    const q = toInt(qtd, 'Quantidade', { min: 1, max: 100000 });
    let custo = null;
    if (custo_cents != null && custo_cents !== '') {
      custo = toInt(custo_cents, 'Custo', { min: 0, max: 100000000 });
      db.prepare('UPDATE produtos SET custo_cents = ?, atualizado_em = ? WHERE id = ?').run(custo, agora(), v.produto_id);
    }
    const apos = mover(db, { variacao_id, tipo: 'entrada', delta: q, motivo: toStr(motivo, 'Motivo', { max: 200 }) || 'Entrada de mercadoria', usuario_id: user.id, custo_unit_cents: custo });
    audit(user, 'estoque.entrada', 'variacao', variacao_id, { sku: v.sku, qtd: q, custo });
    return apos;
  });

  const ajustar = db.transaction((variacao_id, novoEstoque, motivo, user) => {
    const v = db.prepare('SELECT * FROM variacoes WHERE id = ?').get(variacao_id);
    if (!v) throw new AppError(404, 'Variação não encontrada.');
    const alvo = toInt(novoEstoque, 'Quantidade contada', { min: 0, max: 100000 });
    const m = toStr(motivo, 'Motivo do ajuste', { obrigatorio: true, max: 200 });
    const delta = alvo - v.estoque;
    if (delta === 0) throw new AppError(400, 'A quantidade informada é igual ao estoque atual.');
    const apos = mover(db, { variacao_id, tipo: 'ajuste', delta, motivo: m, usuario_id: user.id });
    audit(user, 'estoque.ajuste', 'variacao', variacao_id, { sku: v.sku, de: v.estoque, para: alvo, motivo: m });
    return apos;
  });

  return { mover, variacaoPorSku, variacaoPorId, criarProduto, editarProduto, criarVariacoes, editarVariacao, entrada, ajustar, SQL_VARIACAO };
};
