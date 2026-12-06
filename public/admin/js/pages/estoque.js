import { $, $$, esc, brl, fmtData, get, post, qs, toast, erro, modal, fecharModal, parseMoney, moneyInput, pode, thumb, badgeEstoque, debounce, hoje, addDias } from '../core.js';

const TIPOS = { entrada: ['Entrada', 'ok'], venda: ['Venda', 'info'], ajuste: ['Ajuste', 'warn'], devolucao: ['Devolução', 'ok'], cancelamento: ['Cancelamento', 'bad'] };

export async function render(root, { query }) {
  const g = pode('gerente');
  root.innerHTML = `<div class="page-head"><h1>Estoque</h1></div>
    <div class="tabs" role="tablist"><button role="tab" aria-selected="true" data-t="pecas">Peças</button>${g ? '<button role="tab" aria-selected="false" data-t="mov">Movimentações</button>' : ''}</div><div id="tab"></div>`;
  const tab = $('#tab', root);
  const abrir = (t) => { $$('.tabs button', root).forEach((b) => b.setAttribute('aria-selected', b.dataset.t === t)); (t === 'mov' ? movimentacoes(tab) : pecas(tab, query)).catch(erro); };
  $$('.tabs button', root).forEach((b) => b.addEventListener('click', () => abrir(b.dataset.t)));
  abrir('pecas');
}

async function pecas(box, query) {
  const g = pode('gerente');
  const [cats, todas] = await Promise.all([get('/categorias'), get('/variacoes')]);
  const tams = [...new Set(todas.map((v) => v.tamanho))].sort(), cores = [...new Set(todas.map((v) => v.cor))].sort();
  box.innerHTML = `<div class="filters">
    <div class="field wide"><label for="eb">Buscar</label><input id="eb" type="search" placeholder="Nome, marca ou código" value="${esc(query.get('busca') || '')}"></div>
    <div class="field"><label for="ec">Categoria</label><select id="ec"><option value="">Todas</option>${cats.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="et">Tamanho</label><select id="et"><option value="">Todos</option>${tams.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
    <div class="field"><label for="eo">Cor</label><select id="eo"><option value="">Todas</option>${cores.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>
    <div class="field"><label for="es">Situação</label><select id="es"><option value="">Todas</option><option value="alerta">Em alerta (baixo ou zerado)</option><option value="baixo">Estoque baixo</option><option value="zerado">Sem estoque</option></select></div>
  </div><div id="res"></div>`;
  if (query.get('situacao')) $('#es', box).value = query.get('situacao');
  const res = $('#res', box);
  const carregar = async () => {
    const rows = await get('/variacoes' + qs({ busca: $('#eb', box).value.trim(), categoria_id: $('#ec', box).value, tamanho: $('#et', box).value, cor: $('#eo', box).value, situacao: $('#es', box).value }));
    const total = rows.reduce((s, v) => s + v.estoque, 0);
    res.innerHTML = rows.length ? `<p class="small muted" style="margin-bottom:8px">${rows.length} variação(ões) · ${total} peça(s)</p><div class="tbl-wrap"><table><thead><tr><th>Produto</th><th>Tam.</th><th>Cor</th><th>Código</th><th class="num">Estoque</th><th class="num">Mínimo</th><th>Situação</th>${g ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.map((v) => `<tr><td><div class="prod-cell">${thumb(v.foto, v.produto_nome)}<div><b>${esc(v.produto_nome)}</b><div class="small muted">${esc(v.categoria_nome)}</div></div></div></td><td>${esc(v.tamanho)}</td><td>${esc(v.cor)}</td><td class="mono small">${esc(v.sku)}</td><td class="num"><b>${v.estoque}</b></td><td class="num muted">${v.estoque_minimo}</td><td>${badgeEstoque(v)}</td>
      ${g ? `<td class="right nowrap"><button class="btn sm" data-a="entrada" data-id="${v.id}">Entrada</button> <button class="btn sm" data-a="ajuste" data-id="${v.id}">Ajustar</button> <button class="btn sm" data-a="hist" data-id="${v.id}">Histórico</button> <a class="btn sm" href="#/etiquetas?v=${v.id}:${Math.max(v.estoque, 1)}">Etiqueta</a></td>` : ''}</tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty"><b>Nenhuma peça encontrada</b>Ajuste os filtros ou cadastre produtos.</div>';
    $$('[data-a]', res).forEach((b) => b.addEventListener('click', () => acao(b.dataset.a, rows.find((v) => v.id === Number(b.dataset.id)), carregar)));
  };
  const rec = debounce(() => carregar().catch(erro));
  $('#eb', box).addEventListener('input', rec); $$('select', box).forEach((s) => s.addEventListener('change', rec));
  await carregar();
}

function acao(tipo, v, recarregar) {
  const ident = `<p style="margin-bottom:14px"><b>${esc(v.produto_nome)}</b><br><span class="muted">${esc(v.tamanho)} · ${esc(v.cor)} · <span class="mono">${esc(v.sku)}</span> · estoque atual: <b>${v.estoque}</b></span></p>`;
  if (tipo === 'hist') return historico(v);
  if (tipo === 'entrada') {
    const ov = modal({ titulo: 'Registrar entrada', corpo: `${ident}<div class="form-grid">
      <div class="field"><label for="m-q">Quantidade que chegou *</label><input id="m-q" type="number" min="1" inputmode="numeric" value="1"></div>
      <div class="field"><label for="m-c">Novo custo unitário (opcional)</label><input id="m-c" type="text" inputmode="decimal" placeholder="${moneyInput(v.custo_cents)}"><span class="hint">Preencha só se o custo mudou. Vendas antigas mantêm o custo da época.</span></div>
      <div class="field span-all"><label for="m-m">Observação</label><input id="m-m" type="text" maxlength="200" placeholder="Ex.: Fornecedor X, nota 123"></div></div>`,
      rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="m-ok">Registrar entrada</button>' });
    $('#m-ok', ov).addEventListener('click', async () => {
      try {
        const c = $('#m-c', ov).value.trim(); const cents = c ? parseMoney(c) : null; if (c && isNaN(cents)) throw new Error('Custo inválido.');
        const r = await post(`/variacoes/${v.id}/entrada`, { qtd: Number($('#m-q', ov).value), custo_cents: cents, motivo: $('#m-m', ov).value });
        fecharModal(); toast(`Entrada registrada. Estoque agora: ${r.estoque}.`, 'ok'); recarregar();
      } catch (e) { erro(e); }
    });
  } else {
    const ov = modal({ titulo: 'Ajustar estoque', corpo: `${ident}<div class="alert info small" style="margin-bottom:14px">Use para corrigir divergências após contar as peças. O ajuste fica registrado no histórico.</div><div class="form-grid">
      <div class="field"><label for="m-q">Quantidade contada (real) *</label><input id="m-q" type="number" min="0" inputmode="numeric" value="${v.estoque}"></div>
      <div class="field span-all"><label for="m-m">Motivo do ajuste *</label><input id="m-m" type="text" maxlength="200" placeholder="Ex.: contagem do mês, peça danificada, extravio"></div></div>`,
      rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="m-ok">Salvar ajuste</button>' });
    $('#m-ok', ov).addEventListener('click', async () => {
      try { const r = await post(`/variacoes/${v.id}/ajuste`, { novo_estoque: Number($('#m-q', ov).value), motivo: $('#m-m', ov).value }); fecharModal(); toast(`Estoque ajustado para ${r.estoque}.`, 'ok'); recarregar(); } catch (e) { erro(e); }
    });
  }
}

async function historico(v) {
  const rows = await get(`/movimentacoes?variacao_id=${v.id}&limite=200`);
  modal({ titulo: `Histórico · ${v.produto_nome} (${v.tamanho}/${v.cor})`, largo: true, corpo: tabelaMov(rows, false), rodape: '<button class="btn" data-close>Fechar</button>' });
}

function tabelaMov(rows, comProduto = true) {
  if (!rows.length) return '<div class="empty"><b>Sem movimentações</b>Nada registrado para este filtro.</div>';
  return `<div class="tbl-wrap"><table><thead><tr><th>Quando</th><th>Tipo</th>${comProduto ? '<th>Produto</th>' : ''}<th class="num">Qtd.</th><th class="num">Estoque após</th><th>Motivo</th><th>Usuário</th></tr></thead><tbody>
    ${rows.map((m) => { const [n, c] = TIPOS[m.tipo] || [m.tipo, 'off']; return `<tr><td class="nowrap">${fmtData(m.criado_em)}</td><td><span class="badge ${c}">${n}</span></td>${comProduto ? `<td>${esc(m.produto_nome)}<div class="small muted">${esc(m.tamanho)} · ${esc(m.cor)} · <span class="mono">${esc(m.sku)}</span></div></td>` : ''}
    <td class="num"><b style="color:${m.quantidade < 0 ? 'var(--danger)' : 'var(--success)'}">${m.quantidade > 0 ? '+' : ''}${m.quantidade}</b></td><td class="num">${m.estoque_apos}</td><td>${esc(m.motivo)}</td><td>${esc(m.usuario_nome || '—')}</td></tr>`; }).join('')}</tbody></table></div>`;
}

async function movimentacoes(box) {
  box.innerHTML = `<div class="filters">
    <div class="field wide"><label for="mb">Produto ou código</label><input id="mb" type="search"></div>
    <div class="field"><label for="mt">Tipo</label><select id="mt"><option value="">Todos</option>${Object.entries(TIPOS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
    <div class="field"><label for="md">De</label><input id="md" type="date" value="${addDias(hoje(), -30)}"></div>
    <div class="field"><label for="ma">Até</label><input id="ma" type="date" value="${hoje()}"></div></div><div id="res"></div>`;
  const carregar = async () => { $('#res', box).innerHTML = tabelaMov(await get('/movimentacoes' + qs({ busca: $('#mb', box).value.trim(), tipo: $('#mt', box).value, de: $('#md', box).value, ate: $('#ma', box).value, limite: 500 }))); };
  const rec = debounce(() => carregar().catch(erro));
  $('#mb', box).addEventListener('input', rec); $$('select,input[type=date]', box).forEach((e) => e.addEventListener('change', rec));
  await carregar();
}
