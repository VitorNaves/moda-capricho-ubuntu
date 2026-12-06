const { AppError } = require('../errors');
const { agora, toInt, toStr, normSku } = require('../util');

const FORMAS = ['Dinheiro', 'Pix', 'Cartão de crédito', 'Cartão de débito', 'Outro'];

module.exports = (db, base, estoque) => {
  const { audit, getConfig } = base;

  function detalhe(id) {
    const v = db.prepare(
      `SELECT v.*, u.nome AS usuario_nome, uc.nome AS cancelada_por_nome
       FROM vendas v LEFT JOIN usuarios u ON u.id = v.usuario_id LEFT JOIN usuarios uc ON uc.id = v.cancelada_por WHERE v.id = ?`
    ).get(id);
    if (!v) return null;
    v.itens = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ? ORDER BY id').all(id);
    v.devolucoes = db.prepare(
      `SELECT d.*, u.nome AS usuario_nome, i.produto_nome, i.sku, i.tamanho, i.cor
       FROM devolucoes d JOIN venda_itens i ON i.id = d.venda_item_id LEFT JOIN usuarios u ON u.id = d.usuario_id
       WHERE d.venda_id = ? ORDER BY d.id`
    ).all(id);
    return v;
  }

  // Confirma a venda. Idempotente pela "chave": reenviar a mesma chave NÃO duplica a venda.
  const criar = db.transaction((d, user) => {
    const chave = toStr(d.chave, 'Chave da venda', { obrigatorio: true, max: 80 });
    const existente = db.prepare('SELECT id FROM vendas WHERE chave = ?').get(chave);
    if (existente) return { venda: detalhe(existente.id), duplicada: true };

    if (!Array.isArray(d.itens) || !d.itens.length) throw new AppError(400, 'Adicione ao menos um item à venda.');
    if (d.itens.length > 100) throw new AppError(400, 'Itens demais em uma única venda.');
    const forma = toStr(d.forma_pagamento, 'Forma de pagamento', { obrigatorio: true });
    if (!FORMAS.includes(forma)) throw new AppError(400, 'Forma de pagamento inválida.');

    // Agrupa SKUs repetidos
    const qtds = new Map();
    for (const it of d.itens) {
      const sku = normSku(it.sku);
      if (!sku) throw new AppError(400, 'Item sem código.');
      qtds.set(sku, (qtds.get(sku) || 0) + toInt(it.qtd, 'Quantidade', { min: 1, max: 999 }));
    }

    const linhas = [];
    let subtotal = 0, custo = 0;
    for (const [sku, qtd] of qtds) {
      const v = estoque.variacaoPorSku(sku);
      if (!v) throw new AppError(404, `Código ${sku} não encontrado.`);
      if (!v.ativo || !v.produto_ativo) throw new AppError(409, `"${v.produto_nome}" (${v.tamanho}/${v.cor}) está desativado e não pode ser vendido.`);
      if (v.estoque < qtd) throw new AppError(409, `Estoque insuficiente: "${v.produto_nome}" (${v.tamanho}/${v.cor}) tem ${v.estoque} un. e a venda pede ${qtd}.`, 'ESTOQUE_INSUFICIENTE');
      linhas.push({ v, qtd });
      subtotal += v.preco_cents * qtd;
      custo += v.custo_cents * qtd;
    }

    const desconto = toInt(d.desconto_cents ?? 0, 'Desconto', { min: 0, max: subtotal });
    if (user.papel === 'caixa') {
      const max = Number(getConfig().desconto_max_caixa_pct || 0);
      if (desconto * 100 > subtotal * max) throw new AppError(403, `Desconto acima do limite de ${max}% para o caixa. Peça a um gerente.`);
    }
    const total = subtotal - desconto;
    let recebido = null;
    if (d.valor_recebido_cents != null && d.valor_recebido_cents !== '') {
      recebido = toInt(d.valor_recebido_cents, 'Valor recebido', { min: 0, max: 100000000 });
      if (forma === 'Dinheiro' && recebido < total) throw new AppError(400, 'O valor recebido é menor que o total da venda.');
    }

    const vid = Number(db.prepare(
      `INSERT INTO vendas (chave, subtotal_cents, desconto_cents, total_cents, custo_cents, forma_pagamento, valor_recebido_cents, usuario_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(chave, subtotal, desconto, total, custo, forma, recebido, user.id, agora()).lastInsertRowid);

    const insItem = db.prepare(
      `INSERT INTO venda_itens (venda_id, variacao_id, produto_id, produto_nome, categoria_id, categoria_nome, sku, tamanho, cor, qtd, preco_cents, custo_cents)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    );
    for (const { v, qtd } of linhas) {
      insItem.run(vid, v.id, v.produto_id, v.produto_nome, v.categoria_id, v.categoria_nome, v.sku, v.tamanho, v.cor, qtd, v.preco_cents, v.custo_cents);
      // baixa atômica: só acontece aqui, na confirmação
      estoque.mover(db, { variacao_id: v.id, tipo: 'venda', delta: -qtd, venda_id: vid, usuario_id: user.id, motivo: `Venda #${vid}` });
    }
    audit(user, 'venda.criar', 'venda', vid, { total, itens: linhas.length, forma });
    return { venda: detalhe(vid), duplicada: false };
  });

  const cancelar = db.transaction((id, motivo, user) => {
    const v = db.prepare('SELECT * FROM vendas WHERE id = ?').get(id);
    if (!v) throw new AppError(404, 'Venda não encontrada.');
    if (v.status === 'cancelada') throw new AppError(409, 'Esta venda já foi cancelada.');
    if (db.prepare('SELECT 1 FROM devolucoes WHERE venda_id = ?').get(id)) {
      throw new AppError(409, 'Esta venda já tem devoluções registradas e não pode ser cancelada por inteiro.');
    }
    const m = toStr(motivo, 'Motivo do cancelamento', { obrigatorio: true, max: 200 });
    for (const it of db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(id)) {
      estoque.mover(db, { variacao_id: it.variacao_id, tipo: 'cancelamento', delta: it.qtd, venda_id: id, usuario_id: user.id, motivo: `Cancelamento da venda #${id}: ${m}` });
    }
    db.prepare("UPDATE vendas SET status='cancelada', cancelada_em=?, cancelada_por=?, motivo_cancelamento=? WHERE id=?").run(agora(), user.id, m, id);
    audit(user, 'venda.cancelar', 'venda', id, { motivo: m, total: v.total_cents });
    return detalhe(id);
  });

  const devolver = db.transaction((id, d, user) => {
    const v = db.prepare('SELECT * FROM vendas WHERE id = ?').get(id);
    if (!v) throw new AppError(404, 'Venda não encontrada.');
    if (v.status !== 'concluida') throw new AppError(409, 'Só é possível devolver itens de vendas concluídas.');
    if (!Array.isArray(d.itens) || !d.itens.length) throw new AppError(400, 'Selecione os itens devolvidos.');
    const motivo = toStr(d.motivo, 'Motivo da devolução', { obrigatorio: true, max: 200 });
    const repor = d.repor_estoque ? 1 : 0;
    let totalDevolvido = 0;
    for (const x of d.itens) {
      const it = db.prepare('SELECT * FROM venda_itens WHERE id = ? AND venda_id = ?').get(Number(x.venda_item_id), id);
      if (!it) throw new AppError(404, 'Item não pertence a esta venda.');
      const q = toInt(x.qtd, 'Quantidade devolvida', { min: 1, max: 999 });
      if (q > it.qtd - it.qtd_devolvida) throw new AppError(409, `"${it.produto_nome}": só restam ${it.qtd - it.qtd_devolvida} un. para devolver.`);
      // reembolso proporcional ao que realmente foi pago (considera o desconto da venda)
      const fator = v.subtotal_cents > 0 ? v.total_cents / v.subtotal_cents : 0;
      const valor = Math.round(it.preco_cents * q * fator);
      const custoRev = repor ? it.custo_cents * q : 0;
      db.prepare(
        `INSERT INTO devolucoes (venda_id, venda_item_id, qtd, valor_cents, custo_revertido_cents, repor_estoque, motivo, usuario_id, criado_em)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).run(id, it.id, q, valor, custoRev, repor, motivo, user.id, agora());
      db.prepare('UPDATE venda_itens SET qtd_devolvida = qtd_devolvida + ? WHERE id = ?').run(q, it.id);
      if (repor) estoque.mover(db, { variacao_id: it.variacao_id, tipo: 'devolucao', delta: q, venda_id: id, usuario_id: user.id, motivo: `Devolução da venda #${id}: ${motivo}` });
      totalDevolvido += valor;
    }
    audit(user, 'venda.devolver', 'venda', id, { valor: totalDevolvido, repor_estoque: !!repor, motivo });
    return detalhe(id);
  });

  function listar({ inicio, fim, forma, status, usuario_id, busca, limite = 200 }) {
    const w = [], p = [];
    if (inicio) { w.push('v.criado_em >= ?'); p.push(inicio); }
    if (fim) { w.push('v.criado_em <= ?'); p.push(fim); }
    if (forma) { w.push('v.forma_pagamento = ?'); p.push(forma); }
    if (status) { w.push('v.status = ?'); p.push(status); }
    if (usuario_id) { w.push('v.usuario_id = ?'); p.push(Number(usuario_id)); }
    if (busca) {
      const b = `%${busca}%`;
      w.push(`(CAST(v.id AS TEXT) = ? OR EXISTS (SELECT 1 FROM venda_itens i WHERE i.venda_id = v.id AND (i.produto_nome LIKE ? OR i.sku LIKE ?)))`);
      p.push(String(busca).replace('#', ''), b, b);
    }
    return db.prepare(
      `SELECT v.id, v.criado_em, v.status, v.total_cents, v.desconto_cents, v.custo_cents, v.forma_pagamento, u.nome AS usuario_nome,
              (SELECT COUNT(*) FROM venda_itens i WHERE i.venda_id = v.id) AS linhas,
              (SELECT COALESCE(SUM(qtd),0) FROM venda_itens i WHERE i.venda_id = v.id) AS pecas,
              (SELECT COALESCE(SUM(valor_cents),0) FROM devolucoes d WHERE d.venda_id = v.id) AS devolvido_cents
       FROM vendas v LEFT JOIN usuarios u ON u.id = v.usuario_id
       ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY v.id DESC LIMIT ?`
    ).all(...p, Math.min(Number(limite) || 200, 1000));
  }

  return { FORMAS, criar, cancelar, devolver, detalhe, listar };
};
