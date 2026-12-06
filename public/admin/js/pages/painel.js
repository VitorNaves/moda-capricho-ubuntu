import { esc, brl, fmtData, get, pode, sessao } from '../core.js';

export async function render(root) {
  const d = await get('/painel');
  const g = pode('gerente');
  const nome = esc(sessao.usuario.nome.split(' ')[0]);
  root.innerHTML = `
    <div class="page-head"><h1>Olá, ${nome}</h1><a class="btn gold lg" href="#/caixa">Nova venda</a></div>
    <div class="metrics">
      <div class="metric main"><div class="l">Vendas de hoje</div><div class="v">${brl(d.hoje.faturamento)}</div><div class="s">${d.hoje.vendas} venda(s)</div></div>
      ${g ? `<div class="metric pos"><div class="l">Lucro bruto de hoje</div><div class="v">${brl(d.hoje.lucro_bruto)}</div><div class="s">preço de venda − custo das peças</div></div>
      <div class="metric"><div class="l">Faturamento do mês</div><div class="v">${brl(d.mes.faturamento)}</div><div class="s">${d.mes.vendas} venda(s) · ticket médio ${brl(d.mes.ticket_medio)}</div></div>
      <div class="metric ${d.mes.lucro_liquido >= 0 ? 'pos' : 'neg'}"><div class="l">Lucro líquido do mês</div><div class="v">${brl(d.mes.lucro_liquido)}</div><div class="s">bruto ${brl(d.mes.lucro_bruto)} − despesas e taxas</div></div>` : ''}
      <div class="metric ${d.alertas_estoque ? 'neg' : ''}"><div class="l">Alertas de estoque</div><div class="v">${d.alertas_estoque}</div><div class="s"><a href="#/estoque?situacao=alerta">${d.alertas_estoque ? 'ver peças acabando' : 'tudo em dia'}</a></div></div>
      <div class="metric"><div class="l">Peças em estoque</div><div class="v">${d.pecas_em_estoque}</div>${g ? `<div class="s">${brl(d.valor_estoque_custo)} a preço de custo</div>` : ''}</div>
    </div>
    <div class="card"><h2>Últimas vendas</h2>
      ${d.ultimas.length ? `<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Quando</th><th>Peças</th><th>Pagamento</th><th class="num">Total</th><th>Situação</th></tr></thead><tbody>
        ${d.ultimas.map((v) => `<tr class="click" data-id="${v.id}"><td>${v.id}</td><td>${fmtData(v.criado_em)}</td><td>${v.pecas}</td><td>${esc(v.forma_pagamento)}</td><td class="num">${brl(v.total_cents)}</td>
        <td>${v.status === 'cancelada' ? '<span class="badge bad">Cancelada</span>' : '<span class="badge ok">Concluída</span>'}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty"><b>Nenhuma venda ainda</b>Abra o Caixa para registrar a primeira.</div>'}
    </div>`;
  root.querySelectorAll('tr.click').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/vendas?abrir=${tr.dataset.id}`; }));
}
