const { AppError } = require('../errors');
const { agora, toInt, toStr, limitesDia, diaLocal } = require('../util');

const CATEGORIAS_DESPESA = ['Aluguel', 'Taxas de cartão', 'Embalagens', 'Energia', 'Água', 'Internet', 'Marketing', 'Salários', 'Impostos', 'Outros'];

module.exports = (db, base) => {
  const { audit, getConfig } = base;

  function relatorio(f = {}) {
    const cfg = getConfig();
    const fuso = cfg.fuso || '-03:00';
    const { inicio, fim } = limitesDia(f.de, f.ate, fuso);
    const filtraItem = !!(f.categoria_id || f.produto_id);

    // ── Itens vendidos (vendas concluídas) ──
    const w = ["v.status = 'concluida'"], p = [];
    if (inicio) { w.push('v.criado_em >= ?'); p.push(inicio); }
    if (fim) { w.push('v.criado_em <= ?'); p.push(fim); }
    if (f.forma_pagamento) { w.push('v.forma_pagamento = ?'); p.push(f.forma_pagamento); }
    if (f.usuario_id) { w.push('v.usuario_id = ?'); p.push(Number(f.usuario_id)); }
    if (f.categoria_id) { w.push('i.categoria_id = ?'); p.push(Number(f.categoria_id)); }
    if (f.produto_id) { w.push('i.produto_id = ?'); p.push(Number(f.produto_id)); }
    const itens = db.prepare(
      `SELECT i.id, i.venda_id, i.produto_id, i.produto_nome, i.categoria_nome, i.qtd, i.preco_cents, i.custo_cents,
              v.subtotal_cents, v.total_cents, v.forma_pagamento, v.criado_em
       FROM venda_itens i JOIN vendas v ON v.id = i.venda_id WHERE ${w.join(' AND ')}`
    ).all(...p);

    // ── Devoluções no período (pela data da devolução) ──
    const wd = ['1=1'], pd = [];
    if (inicio) { wd.push('d.criado_em >= ?'); pd.push(inicio); }
    if (fim) { wd.push('d.criado_em <= ?'); pd.push(fim); }
    if (f.forma_pagamento) { wd.push('v.forma_pagamento = ?'); pd.push(f.forma_pagamento); }
    if (f.usuario_id) { wd.push('v.usuario_id = ?'); pd.push(Number(f.usuario_id)); }
    if (f.categoria_id) { wd.push('i.categoria_id = ?'); pd.push(Number(f.categoria_id)); }
    if (f.produto_id) { wd.push('i.produto_id = ?'); pd.push(Number(f.produto_id)); }
    const devs = db.prepare(
      `SELECT d.valor_cents, d.custo_revertido_cents, d.criado_em, i.produto_id, i.produto_nome, i.categoria_nome, d.qtd
       FROM devolucoes d JOIN venda_itens i ON i.id = d.venda_item_id JOIN vendas v ON v.id = d.venda_id
       WHERE v.status = 'concluida' AND ${wd.join(' AND ')}`
    ).all(...pd);

    const dias = new Map();
    const dia = (iso) => {
      const k = diaLocal(iso, fuso);
      if (!dias.has(k)) dias.set(k, { data: k, faturamento: 0, cmv: 0, lucro_bruto: 0 });
      return dias.get(k);
    };
    const porProduto = new Map(), porCategoria = new Map(), porForma = new Map();
    const acc = (m, k, extra = {}) => {
      if (!m.has(k)) m.set(k, { nome: k, qtd: 0, faturamento: 0, cmv: 0, ...extra });
      return m.get(k);
    };

    let fat = 0, cmv = 0, devValor = 0, devCusto = 0;
    const vendasSet = new Set();
    const vendaTotal = new Map();
    for (const it of itens) {
      // receita do item = preço × qtd, já descontada a parcela do desconto da venda
      const fator = it.subtotal_cents > 0 ? it.total_cents / it.subtotal_cents : 0;
      const receita = it.preco_cents * it.qtd * fator;
      const custo = it.custo_cents * it.qtd;
      fat += receita; cmv += custo;
      vendasSet.add(it.venda_id);
      vendaTotal.set(it.venda_id, { forma: it.forma_pagamento, total: it.total_cents });
      const d = dia(it.criado_em); d.faturamento += receita; d.cmv += custo;
      const pp = acc(porProduto, `${it.produto_id}`, { produto_id: it.produto_id, nome: it.produto_nome, categoria: it.categoria_nome });
      pp.qtd += it.qtd; pp.faturamento += receita; pp.cmv += custo; pp.nome = it.produto_nome;
      const pc = acc(porCategoria, it.categoria_nome); pc.qtd += it.qtd; pc.faturamento += receita; pc.cmv += custo;
      const pf = acc(porForma, it.forma_pagamento); pf.qtd += it.qtd; pf.faturamento += receita; pf.cmv += custo;
    }
    for (const x of devs) {
      devValor += x.valor_cents; devCusto += x.custo_revertido_cents;
      const d = dia(x.criado_em); d.faturamento -= x.valor_cents; d.cmv -= x.custo_revertido_cents;
      const pp = acc(porProduto, `${x.produto_id}`, { produto_id: x.produto_id, nome: x.produto_nome });
      pp.qtd -= x.qtd; pp.faturamento -= x.valor_cents; pp.cmv -= x.custo_revertido_cents;
      const pc = acc(porCategoria, x.categoria_nome); pc.qtd -= x.qtd; pc.faturamento -= x.valor_cents; pc.cmv -= x.custo_revertido_cents;
    }

    const fatBruto = Math.round(fat);
    const fatLiq = Math.round(fat - devValor);
    const cmvLiq = Math.round(cmv - devCusto);
    const lucroBruto = fatLiq - cmvLiq;

    // ── Despesas e lucro líquido (só sem filtro de produto/categoria) ──
    let despesas = null, taxas = null, lucroLiquido = null, listaDespesas = [];
    if (!filtraItem) {
      const wx = ['removida = 0'], px = [];
      if (f.de) { wx.push('data >= ?'); px.push(f.de); }
      if (f.ate) { wx.push('data <= ?'); px.push(f.ate); }
      listaDespesas = db.prepare(`SELECT * FROM despesas WHERE ${wx.join(' AND ')} ORDER BY data DESC, id DESC`).all(...px);
      despesas = listaDespesas.reduce((s, x) => s + x.valor_cents, 0);
      let t = 0;
      for (const { forma, total } of vendaTotal.values()) {
        if (forma === 'Cartão de crédito') t += total * Number(cfg.taxa_credito_pct || 0) / 100;
        if (forma === 'Cartão de débito') t += total * Number(cfg.taxa_debito_pct || 0) / 100;
      }
      taxas = Math.round(t);
      lucroLiquido = lucroBruto - despesas - taxas;
      for (const x of listaDespesas) {
        const d = dias.get(x.data) || { data: x.data, faturamento: 0, cmv: 0, lucro_bruto: 0 };
        dias.set(x.data, d);
      }
    }
    const porDespesaDia = new Map();
    for (const x of listaDespesas) porDespesaDia.set(x.data, (porDespesaDia.get(x.data) || 0) + x.valor_cents);

    const serie = [...dias.values()].sort((a, b) => a.data.localeCompare(b.data)).map((d) => ({
      data: d.data,
      faturamento: Math.round(d.faturamento),
      cmv: Math.round(d.cmv),
      lucro_bruto: Math.round(d.faturamento - d.cmv),
      despesas: porDespesaDia.get(d.data) || 0,
    }));
    const fmt = (m) => [...m.values()].map((x) => ({ ...x, faturamento: Math.round(x.faturamento), cmv: Math.round(x.cmv), lucro_bruto: Math.round(x.faturamento - x.cmv) }));

    return {
      filtros: f,
      resumo: {
        faturamento_bruto: fatBruto, devolucoes: devValor, faturamento: fatLiq,
        vendas: vendasSet.size, ticket_medio: vendasSet.size ? Math.round(fatBruto / vendasSet.size) : 0,
        cmv: cmvLiq, lucro_bruto: lucroBruto, margem_bruta_pct: fatLiq > 0 ? Math.round((lucroBruto / fatLiq) * 1000) / 10 : 0,
        despesas, taxas_cartao: taxas, lucro_liquido: lucroLiquido,
        pecas: itens.reduce((s, x) => s + x.qtd, 0) - devs.reduce((s, x) => s + x.qtd, 0),
      },
      serie,
      produtos: fmt(porProduto).sort((a, b) => b.qtd - a.qtd || b.faturamento - a.faturamento).slice(0, 50),
      categorias: fmt(porCategoria).sort((a, b) => b.faturamento - a.faturamento),
      formas: fmt(porForma).sort((a, b) => b.faturamento - a.faturamento),
      despesas_lista: listaDespesas,
    };
  }

  function criarDespesa(d, user) {
    const desc = toStr(d.descricao, 'Descrição', { obrigatorio: true, max: 120 });
    const cat = toStr(d.categoria, 'Categoria', { obrigatorio: true, max: 40 });
    const valor = toInt(d.valor_cents, 'Valor', { min: 1, max: 1000000000 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.data || '')) throw new AppError(400, 'Data inválida.');
    const id = Number(db.prepare('INSERT INTO despesas (descricao, categoria, valor_cents, data, usuario_id, criado_em) VALUES (?,?,?,?,?,?)')
      .run(desc, cat, valor, d.data, user.id, agora()).lastInsertRowid);
    audit(user, 'despesa.criar', 'despesa', id, { desc, valor });
    return id;
  }

  function removerDespesa(id, user) {
    const r = db.prepare('UPDATE despesas SET removida = 1 WHERE id = ? AND removida = 0').run(id);
    if (!r.changes) throw new AppError(404, 'Despesa não encontrada.');
    audit(user, 'despesa.remover', 'despesa', id, null);
  }

  return { CATEGORIAS_DESPESA, relatorio, criarDespesa, removerDespesa };
};
