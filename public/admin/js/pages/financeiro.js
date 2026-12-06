import { $, $$, esc, brl, fmtDia, get, post, del, qs, toast, erro, modal, fecharModal, confirmar, parseMoney, sessao, hoje, addDias, debounce } from '../core.js';

const periodo = (k) => {
  const h = hoje(), [a, m] = h.split('-');
  if (k === 'hoje') return [h, h];
  if (k === '7d') return [addDias(h, -6), h];
  if (k === 'mes') return [`${a}-${m}-01`, h];
  if (k === 'mes-ant') { const d = new Date(Date.UTC(Number(a), Number(m) - 2, 1)), f = new Date(Date.UTC(Number(a), Number(m) - 1, 0)); return [d.toISOString().slice(0, 10), f.toISOString().slice(0, 10)]; }
  if (k === 'ano') return [`${a}-01-01`, h];
  return null;
};
const compacto = (c) => { const r = c / 100; return Math.abs(r) >= 1000 ? `R$ ${(r / 1000).toFixed(1).replace('.', ',')} mil` : `R$ ${Math.round(r)}`; };

function grafico(serie) {
  if (!serie.length) return '<div class="empty"><b>Sem movimento no período</b>Registre vendas ou despesas para ver o gráfico.</div>';
  const W = 760, H = 270, L = 62, B = 30, T = 10, R = 8, pw = W - L - R, ph = H - B - T;
  const max = Math.max(1, ...serie.flatMap((d) => [d.faturamento, d.cmv, d.despesas]));
  const passo = 10 ** Math.floor(Math.log10(max / 4 || 1)); const nice = [1, 2, 2.5, 5, 10].map((x) => x * passo).find((x) => max / x <= 5) || passo * 10;
  const topo = Math.ceil(max / nice) * nice, y = (v) => T + ph - (v / topo) * ph;
  const gw = pw / serie.length, bw = Math.max(2, Math.min(16, gw / 3.6));
  const cores = ['var(--primary)', 'var(--accent)', '#a89aa6'];
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Faturamento, custo das mercadorias e despesas por dia">`;
  for (let v = 0; v <= topo + 1; v += nice) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#eee6e0"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compacto(v)}</text>`;
  const cada = Math.ceil(serie.length / 12);
  serie.forEach((d, i) => {
    const cx = L + gw * i + gw / 2;
    [d.faturamento, d.cmv, d.despesas].forEach((v, k) => { const x = cx + (k - 1) * (bw + 1) - bw / 2, h = Math.max(0, ph - (y(v) - T)); if (v > 0) s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${h}" rx="2" fill="${cores[k]}"><title>${fmtDia(d.data)} · ${['Faturamento', 'Custo das mercadorias', 'Despesas'][k]}: ${brl(v)}</title></rect>`; });
    if (i % cada === 0) s += `<text x="${cx}" y="${H - 10}" text-anchor="middle">${fmtDia(d.data).slice(0, 5)}</text>`;
  });
  return s + '</svg><div class="legend"><span><i style="background:var(--primary)"></i>Faturamento</span><span><i style="background:var(--accent)"></i>Custo das mercadorias</span><span><i style="background:#a89aa6"></i>Despesas</span></div>';
}

export async function render(root) {
  const [cats, prods] = await Promise.all([get('/categorias'), get('/produtos')]);
  const formas = sessao.config.formas_pagamento;
  const [d0, d1] = periodo('mes');
  root.innerHTML = `<div class="page-head"><h1>Financeiro</h1><div class="row gap-s" id="per">${[['hoje', 'Hoje'], ['7d', '7 dias'], ['mes', 'Este mês'], ['mes-ant', 'Mês passado'], ['ano', 'Este ano']].map(([k, n]) => `<button class="chip" data-p="${k}" aria-pressed="${k === 'mes'}">${n}</button>`).join('')}</div></div>
    <div class="filters">
      <div class="field"><label for="fd">De</label><input id="fd" type="date" value="${d0}"></div><div class="field"><label for="fa">Até</label><input id="fa" type="date" value="${d1}"></div>
      <div class="field"><label for="fc">Categoria</label><select id="fc"><option value="">Todas</option>${cats.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
      <div class="field wide"><label for="fp">Produto</label><select id="fp"><option value="">Todos</option>${prods.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select></div>
      <div class="field"><label for="ff">Pagamento</label><select id="ff"><option value="">Todos</option>${formas.map((f) => `<option>${esc(f)}</option>`).join('')}</select></div></div>
    <div id="res"></div>`;
  const res = $('#res', root);
  const carregar = async () => {
    const r = await get('/relatorios' + qs({ de: $('#fd').value, ate: $('#fa').value, categoria_id: $('#fc').value, produto_id: $('#fp').value, forma_pagamento: $('#ff').value }));
    const s = r.resumo, semDesp = s.despesas == null;
    const tot = Math.max(1, s.faturamento, s.cmv, (s.despesas || 0) + (s.taxas_cartao || 0));
    const linha = (n, v, cor) => `<div class="bar-row"><span>${n}</span><span class="t"><b style="width:${Math.max(0, Math.min(100, (v / tot) * 100))}%;background:${cor}"></b></span><b class="right">${brl(v)}</b></div>`;
    res.innerHTML = `<div class="metrics">
      <div class="metric main"><div class="l">Faturamento</div><div class="v">${brl(s.faturamento)}</div><div class="s">${s.devolucoes ? `vendas ${brl(s.faturamento_bruto)} − devoluções ${brl(s.devolucoes)}` : 'total vendido no período'}</div></div>
      <div class="metric"><div class="l">Vendas realizadas</div><div class="v">${s.vendas}</div><div class="s">${s.pecas} peça(s) vendida(s)</div></div>
      <div class="metric"><div class="l">Valor médio por venda</div><div class="v">${brl(s.ticket_medio)}</div></div>
      <div class="metric"><div class="l">Custo das mercadorias vendidas</div><div class="v">${brl(s.cmv)}</div><div class="s">custo registrado de cada peça</div></div>
      <div class="metric ${s.lucro_bruto >= 0 ? 'pos' : 'neg'}"><div class="l">Lucro bruto</div><div class="v">${brl(s.lucro_bruto)}</div><div class="s">margem de ${String(s.margem_bruta_pct).replace('.', ',')}% · faturamento − custo das peças</div></div>
      <div class="metric"><div class="l">Despesas operacionais</div><div class="v">${semDesp ? '—' : brl(s.despesas)}</div><div class="s">${semDesp ? 'não se aplicam a filtro de produto/categoria' : 'aluguel, embalagens, etc.'}</div></div>
      <div class="metric"><div class="l">Taxas de cartão (estimadas)</div><div class="v">${semDesp ? '—' : brl(s.taxas_cartao)}</div><div class="s">${semDesp ? '' : 'calculadas pelas taxas em Configurações'}</div></div>
      <div class="metric ${!semDesp && s.lucro_liquido >= 0 ? 'pos' : 'neg'} main"><div class="l">Lucro líquido</div><div class="v">${semDesp ? '—' : brl(s.lucro_liquido)}</div><div class="s">${semDesp ? 'remova o filtro de produto/categoria para ver' : 'lucro bruto − despesas − taxas'}</div></div></div>
    <div class="grid cols-2-1"><div class="card"><h2>Faturamento e custos por dia</h2>${grafico(r.serie)}</div>
      <div class="card"><h2>Faturamento × custos</h2>${linha('Faturamento', s.faturamento, 'var(--primary)')}${linha('Custo das peças', s.cmv, 'var(--accent)')}${linha('Despesas + taxas', (s.despesas || 0) + (s.taxas_cartao || 0), '#a89aa6')}
        <p class="hint" style="margin-top:10px">Lucro bruto = faturamento − custo das peças vendidas. Lucro líquido = lucro bruto − despesas e taxas.</p></div></div>
    <div class="card"><h2>Produtos mais vendidos</h2>${r.produtos.length ? `<div class="tbl-wrap"><table><thead><tr><th>Produto</th><th class="num">Peças</th><th class="num">Faturamento</th><th class="num">Custo</th><th class="num">Lucro bruto</th></tr></thead><tbody>
      ${r.produtos.map((p) => `<tr><td><b>${esc(p.nome)}</b><div class="small muted">${esc(p.categoria || '')}</div></td><td class="num">${p.qtd}</td><td class="num">${brl(p.faturamento)}</td><td class="num">${brl(p.cmv)}</td><td class="num"><b>${brl(p.lucro_bruto)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Sem vendas no período.</div>'}</div>
    <div class="grid g2" style="margin-top:18px"><div class="card" style="margin:0"><h2>Por categoria</h2>${tabelaSimples(r.categorias)}</div><div class="card" style="margin:0"><h2>Por forma de pagamento</h2>${tabelaSimples(r.formas)}</div></div>
    ${semDesp ? '' : `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Despesas do período</h2><button class="btn primary sm" id="b-desp">Registrar despesa</button></div>
      ${r.despesas_lista.length ? `<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th class="num">Valor</th><th></th></tr></thead><tbody>
      ${r.despesas_lista.map((d) => `<tr><td>${fmtDia(d.data)}</td><td>${esc(d.descricao)}</td><td>${esc(d.categoria)}</td><td class="num">${brl(d.valor_cents)}</td><td class="right"><button class="btn sm danger" data-del="${d.id}">Remover</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma despesa neste período.</div>'}</div>`}`;
    $('#b-desp', res)?.addEventListener('click', () => novaDespesa(carregar));
    $$('[data-del]', res).forEach((b) => b.addEventListener('click', async () => { if (await confirmar('Remover esta despesa? Ela deixa de entrar no lucro líquido (fica no histórico).', { ok: 'Remover', perigo: true })) { try { await del(`/despesas/${b.dataset.del}`); toast('Despesa removida.', 'ok'); carregar(); } catch (e) { erro(e); } } }));
  };
  const tabelaSimples = (rows) => rows.length ? `<div class="tbl-wrap"><table><thead><tr><th></th><th class="num">Peças</th><th class="num">Faturamento</th><th class="num">Lucro bruto</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${esc(x.nome)}</td><td class="num">${x.qtd}</td><td class="num">${brl(x.faturamento)}</td><td class="num">${brl(x.lucro_bruto)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Sem dados.</div>';
  const rec = debounce(() => carregar().catch(erro), 200);
  $$('.filters input,.filters select', root).forEach((e) => e.addEventListener('change', () => { $$('#per .chip', root).forEach((c) => c.setAttribute('aria-pressed', 'false')); rec(); }));
  $$('#per .chip', root).forEach((b) => b.addEventListener('click', () => { const [a, z] = periodo(b.dataset.p); $('#fd').value = a; $('#fa').value = z; $$('#per .chip', root).forEach((c) => c.setAttribute('aria-pressed', c === b)); rec(); }));
  await carregar();
}

function novaDespesa(recarregar) {
  const cats = sessao.config.categorias_despesa;
  const ov = modal({ titulo: 'Registrar despesa', corpo: `<div class="form-grid"><div class="field span-all"><label for="x-d">Descrição *</label><input id="x-d" type="text" maxlength="120" placeholder="Ex.: Aluguel de outubro"></div>
    <div class="field"><label for="x-c">Categoria *</label><select id="x-c">${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
    <div class="field"><label for="x-v">Valor (R$) *</label><input id="x-v" type="text" inputmode="decimal" placeholder="0,00"></div>
    <div class="field"><label for="x-t">Data *</label><input id="x-t" type="date" value="${hoje()}"></div></div>
    <p class="hint" style="margin-top:12px">Não registre aqui a compra de mercadoria para revenda: o custo das peças já entra no cálculo quando elas são vendidas.</p>`,
    rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="x-ok">Salvar despesa</button>' });
  $('#x-ok', ov).addEventListener('click', async () => {
    try { const v = parseMoney($('#x-v', ov).value); if (!(v > 0)) throw new Error('Informe um valor maior que zero.'); await post('/despesas', { descricao: $('#x-d', ov).value, categoria: $('#x-c', ov).value, valor_cents: v, data: $('#x-t', ov).value }); fecharModal(); toast('Despesa registrada.', 'ok'); recarregar(); } catch (e) { erro(e); }
  });
}
