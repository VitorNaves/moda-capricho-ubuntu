import { $, $$, esc, brl, fmtData, get, post, qs, toast, erro, modal, fecharModal, pode, hoje, addDias, debounce } from '../core.js';

const statusBadge = (v) => v.status === 'cancelada' ? '<span class="badge bad">Cancelada</span>' : v.devolvido_cents > 0 ? '<span class="badge warn">Com devolução</span>' : '<span class="badge ok">Concluída</span>';

export async function render(root, { query }) {
  const g = pode('gerente');
  const formas = (await get('/config')).formas_pagamento;
  root.innerHTML = `<div class="page-head"><h1>Vendas</h1></div>
    <div class="filters">
      <div class="field"><label for="vd">De</label><input id="vd" type="date" value="${g ? addDias(hoje(), -7) : hoje()}"></div>
      <div class="field"><label for="va">Até</label><input id="va" type="date" value="${hoje()}"></div>
      <div class="field"><label for="vf">Pagamento</label><select id="vf"><option value="">Todos</option>${formas.map((f) => `<option>${esc(f)}</option>`).join('')}</select></div>
      <div class="field"><label for="vs">Situação</label><select id="vs"><option value="">Todas</option><option value="concluida">Concluídas</option><option value="cancelada">Canceladas</option></select></div>
      <div class="field wide"><label for="vb">Nº da venda ou peça</label><input id="vb" type="search" placeholder="Ex.: 25 ou nome da peça"></div>
    </div><div id="res"></div>`;
  const res = $('#res', root);
  const carregar = async () => {
    const rows = await get('/vendas' + qs({ de: $('#vd').value, ate: $('#va').value, forma: $('#vf').value, status: $('#vs').value, busca: $('#vb').value.trim(), limite: 500 }));
    const ok = rows.filter((v) => v.status === 'concluida');
    const tot = ok.reduce((s, v) => s + v.total_cents - v.devolvido_cents, 0);
    res.innerHTML = rows.length ? `<p class="small muted" style="margin-bottom:8px">${ok.length} venda(s) concluída(s) · ${brl(tot)} (já sem devoluções)</p><div class="tbl-wrap"><table><thead><tr><th>#</th><th>Quando</th><th>Peças</th><th>Pagamento</th><th>Vendedor</th><th class="num">Total</th><th>Situação</th></tr></thead><tbody>
      ${rows.map((v) => `<tr class="click" data-id="${v.id}"><td><b>${v.id}</b></td><td class="nowrap">${fmtData(v.criado_em)}</td><td>${v.pecas}</td><td>${esc(v.forma_pagamento)}</td><td>${esc(v.usuario_nome || '—')}</td><td class="num">${brl(v.total_cents)}</td><td>${statusBadge(v)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty"><b>Nenhuma venda neste filtro</b>Amplie o período ou limpe a busca.</div>';
    $$('tr.click', res).forEach((tr) => tr.addEventListener('click', () => abrir(Number(tr.dataset.id), carregar)));
  };
  const rec = debounce(() => carregar().catch(erro), 250);
  $$('.filters input,.filters select', root).forEach((e) => e.addEventListener(e.tagName === 'SELECT' || e.type === 'date' ? 'change' : 'input', rec));
  await carregar();
  if (query.get('abrir')) abrir(Number(query.get('abrir')), carregar);
}

async function abrir(id, recarregar) {
  const g = pode('gerente');
  let v;
  try { v = await get(`/vendas/${id}`); } catch (e) { return erro(e); }
  const restantes = v.itens.some((i) => i.qtd - i.qtd_devolvida > 0);
  const ov = modal({ titulo: `Venda #${v.id}`, largo: true, corpo: `
    <div class="row" style="justify-content:space-between;margin-bottom:14px"><div><b>${fmtData(v.criado_em)}</b><div class="small muted">Vendedor: ${esc(v.usuario_nome || '—')} · ${esc(v.forma_pagamento)}</div></div>
      <div>${v.status === 'cancelada' ? '<span class="badge bad">Cancelada</span>' : '<span class="badge ok">Concluída</span>'}</div></div>
    ${v.status === 'cancelada' ? `<div class="alert err small" style="margin-bottom:14px">Cancelada em ${fmtData(v.cancelada_em)} por ${esc(v.cancelada_por_nome || '—')}. Motivo: ${esc(v.motivo_cancelamento)}</div>` : ''}
    <div class="tbl-wrap"><table><thead><tr><th>Peça</th><th>Código</th><th class="num">Qtd.</th><th class="num">Preço</th><th class="num">Subtotal</th><th class="num">Devolvidas</th></tr></thead><tbody>
      ${v.itens.map((i) => `<tr><td><b>${esc(i.produto_nome)}</b><div class="small muted">${esc(i.tamanho)} · ${esc(i.cor)}</div></td><td class="mono small">${esc(i.sku)}</td><td class="num">${i.qtd}</td><td class="num">${brl(i.preco_cents)}</td><td class="num">${brl(i.preco_cents * i.qtd)}</td><td class="num">${i.qtd_devolvida || '—'}</td></tr>`).join('')}</tbody></table></div>
    <div style="margin-top:14px;max-width:320px;margin-left:auto"><div class="total-line muted"><span>Subtotal</span><span>${brl(v.subtotal_cents)}</span></div>
      ${v.desconto_cents ? `<div class="total-line muted"><span>Desconto</span><span>− ${brl(v.desconto_cents)}</span></div>` : ''}
      <div class="total-line"><b>Total</b><b>${brl(v.total_cents)}</b></div>
      ${g ? `<div class="total-line muted small"><span>Custo das peças</span><span>${brl(v.custo_cents)}</span></div><div class="total-line small"><span>Lucro bruto</span><b>${brl(v.total_cents - v.custo_cents)}</b></div>` : ''}</div>
    ${v.devolucoes.length ? `<h3 style="margin-top:18px">Devoluções</h3><div class="tbl-wrap"><table><thead><tr><th>Quando</th><th>Peça</th><th class="num">Qtd.</th><th class="num">Valor</th><th>Estoque</th><th>Motivo</th><th>Por</th></tr></thead><tbody>
      ${v.devolucoes.map((d) => `<tr><td class="nowrap">${fmtData(d.criado_em)}</td><td>${esc(d.produto_nome)} <span class="muted small">${esc(d.tamanho)}/${esc(d.cor)}</span></td><td class="num">${d.qtd}</td><td class="num">${brl(d.valor_cents)}</td><td>${d.repor_estoque ? 'Voltou ao estoque' : 'Não voltou'}</td><td>${esc(d.motivo)}</td><td>${esc(d.usuario_nome || '—')}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
    rodape: `<button class="btn" data-close>Fechar</button>${g && v.status === 'concluida' && restantes ? '<button class="btn" id="b-dev">Registrar devolução</button>' : ''}${g && v.status === 'concluida' && !v.devolucoes.length ? '<button class="btn danger" id="b-canc">Cancelar venda</button>' : ''}` });
  $('#b-canc', ov)?.addEventListener('click', () => cancelar(v, recarregar));
  $('#b-dev', ov)?.addEventListener('click', () => devolver(v, recarregar));
}

function cancelar(v, recarregar) {
  const ov = modal({ titulo: `Cancelar venda #${v.id}`, corpo: `<div class="alert warn small" style="margin-bottom:14px">As ${v.itens.reduce((s, i) => s + i.qtd, 0)} peça(s) voltam ao estoque e a venda deixa de contar nos relatórios. Esta ação fica registrada no histórico.</div>
    <div class="field"><label for="c-m">Motivo do cancelamento *</label><input id="c-m" type="text" maxlength="200" placeholder="Ex.: erro de bipagem, cliente desistiu"></div>`,
    rodape: '<button class="btn" data-close>Voltar</button><button class="btn danger" id="c-ok">Cancelar venda</button>' });
  $('#c-ok', ov).addEventListener('click', async () => { try { await post(`/vendas/${v.id}/cancelar`, { motivo: $('#c-m', ov).value }); fecharModal(); toast('Venda cancelada e estoque devolvido.', 'ok'); recarregar(); } catch (e) { erro(e); } });
}

function devolver(v, recarregar) {
  const itens = v.itens.filter((i) => i.qtd - i.qtd_devolvida > 0);
  const ov = modal({ titulo: `Devolução · venda #${v.id}`, largo: true, corpo: `<p class="small muted" style="margin-bottom:12px">Informe quantas peças de cada item voltaram. O valor devolvido considera o desconto dado na venda.</p>
    <div class="tbl-wrap"><table><thead><tr><th>Peça</th><th class="num">Pode devolver</th><th class="num" style="width:110px">Devolver</th></tr></thead><tbody>
    ${itens.map((i) => `<tr><td><b>${esc(i.produto_nome)}</b><div class="small muted">${esc(i.tamanho)} · ${esc(i.cor)}</div></td><td class="num">${i.qtd - i.qtd_devolvida}</td><td class="num"><input type="number" min="0" max="${i.qtd - i.qtd_devolvida}" value="0" data-i="${i.id}" style="width:80px;text-align:right"></td></tr>`).join('')}</tbody></table></div>
    <div class="form-grid" style="margin-top:14px"><div class="field span-all"><label for="d-m">Motivo *</label><input id="d-m" type="text" maxlength="200" placeholder="Ex.: tamanho errado, defeito de fábrica"></div>
    <label class="check span-all"><input type="checkbox" id="d-r" checked> A peça voltou em boas condições: repor no estoque</label>
    <span class="hint span-all">Desmarque se a peça estiver danificada. Ela não volta ao estoque e o custo dela fica como prejuízo.</span></div>`,
    rodape: '<button class="btn" data-close>Voltar</button><button class="btn primary" id="d-ok">Registrar devolução</button>' });
  $('#d-ok', ov).addEventListener('click', async () => {
    const lista = $$('[data-i]', ov).map((i) => ({ venda_item_id: Number(i.dataset.i), qtd: Number(i.value) })).filter((x) => x.qtd > 0);
    try { if (!lista.length) throw new Error('Informe a quantidade devolvida de pelo menos um item.'); await post(`/vendas/${v.id}/devolucoes`, { itens: lista, motivo: $('#d-m', ov).value, repor_estoque: $('#d-r', ov).checked }); fecharModal(); toast('Devolução registrada.', 'ok'); recarregar(); } catch (e) { erro(e); }
  });
}
