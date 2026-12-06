import { $, $$, esc, brl, get, post, put, qs, toast, erro, sessao, pode, debounce } from '../core.js';

const PRESETS = [[40, 30], [50, 30], [60, 40], [60, 80], [100, 50]];

export function htmlEtiqueta(e, W, H) {
  const qr = Math.max(8, Math.min(H - 3, W * 0.38)).toFixed(1);
  const chave = esc([e.sku, e.produto, e.tamanho, e.cor, e.preco_cents].join('|'));
  return `<div class="etq" data-k="${chave}" style="--w:${W}mm;--h:${H}mm;--qr:${qr}mm"><div class="qr">${e.qr}</div><div class="tx"><div class="lj">Capricho</div><div class="pn">${esc(e.produto)}</div><div class="tc">${esc(e.tamanho)} · ${esc(e.cor)}</div><div class="pr">${brl(e.preco_cents)}</div><div class="sk">${esc(e.sku)}</div></div></div>`;
}

// Garante que nada seja cortado: reduz a fonte (--k) até o texto caber na etiqueta.
// A raiz precisa estar renderizada (não pode estar com display:none) para medir.
export function ajustarEtiquetas(raiz) {
  const cabe = (el) => {
    const tx = el.querySelector('.tx'); if (!tx) return true;
    const filhos = [...tx.children];
    const gap = parseFloat(getComputedStyle(tx).rowGap) || 0;
    const altura = filhos.reduce((s, c) => s + c.getBoundingClientRect().height, 0) + gap * (filhos.length - 1);
    return altura <= tx.clientHeight + 0.5 && filhos.every((c) => c.scrollWidth <= tx.clientWidth + 0.5);
  };
  const cache = new Map();
  for (const el of raiz.querySelectorAll('.etq')) {
    const id = `${el.dataset.k}|${el.getAttribute('style')}`;
    if (!cache.has(id)) {
      let k = 1;
      el.classList.remove('corte'); el.style.removeProperty('--k');
      while (!cabe(el) && k > 0.42) { k = Math.round((k - 0.04) * 100) / 100; el.style.setProperty('--k', k); }
      if (!cabe(el)) el.classList.add('corte');
      cache.set(id, { k, corte: el.classList.contains('corte') });
    } else {
      const r = cache.get(id); el.style.setProperty('--k', r.k); el.classList.toggle('corte', r.corte);
    }
  }
}

async function fontesProntas() { try { await document.fonts.ready; } catch { /* sem suporte: segue */ } }

let estiloPagina = null;
function definirPagina(W, H) {
  if (!estiloPagina) { estiloPagina = document.createElement('style'); document.head.append(estiloPagina); }
  estiloPagina.textContent = `@page { size: ${W}mm ${H}mm; margin: 0; }`;
}

export async function render(root, { query }) {
  const cfg = sessao.config.config;
  const sel = new Map();
  for (const par of (query.get('v') || '').split(',').filter(Boolean)) { const [id, q] = par.split(':').map(Number); if (id > 0 && q > 0) sel.set(id, q); }
  const [cats, todas] = await Promise.all([get('/categorias'), get('/variacoes')]);
  const porId = new Map(todas.map((v) => [v.id, v]));
  for (const id of [...sel.keys()]) if (!porId.has(id)) sel.delete(id);

  root.innerHTML = `<div class="page-head"><h1>Etiquetas</h1><div class="row"><button class="btn" id="b-limpar">Limpar seleção</button><button class="btn primary lg" id="b-imprimir">Imprimir <span id="n-etq">0</span> etiqueta(s)</button></div></div>
    <div class="grid cols-2-1">
      <div class="card"><h2>1. Escolha as peças</h2>
        <div class="filters"><div class="field wide"><label for="tb">Buscar</label><input id="tb" type="search" placeholder="Nome ou código"></div>
          <div class="field"><label for="tc">Categoria</label><select id="tc"><option value="">Todas</option>${cats.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
          <button class="btn sm" id="b-todas" type="button">Marcar todas com estoque</button></div>
        <div id="lista"></div></div>
      <div class="stack"><div class="card"><h2>2. Tamanho da etiqueta</h2>
        <div class="form-grid"><div class="field"><label for="ew">Largura (mm)</label><input id="ew" type="number" min="20" max="200" value="${esc(cfg.etiqueta_largura_mm)}"></div>
        <div class="field"><label for="eh">Altura (mm)</label><input id="eh" type="number" min="15" max="200" value="${esc(cfg.etiqueta_altura_mm)}"></div>
        <div class="field span-all"><label for="ep">Modelos comuns</label><select id="ep"><option value="">Personalizado</option>${PRESETS.map(([w, h]) => `<option value="${w}x${h}">${w} × ${h} mm</option>`).join('')}</select></div></div>
        ${pode('admin') ? '<button class="btn sm" id="b-padrao" style="margin-top:10px">Salvar como padrão da loja</button>' : ''}</div>
      <div class="card"><h2>3. Prévia</h2><div id="previa" class="etq-preview"><span class="muted small">Selecione peças para ver a prévia.</span></div>
        <p class="hint" style="margin-top:10px">Ao imprimir, na janela do navegador escolha a impressora de etiquetas, <b>margens: nenhuma</b> e <b>escala: 100%</b>. A impressão sai uma etiqueta por página.</p></div></div>
    </div>`;

  const lista = $('#lista', root);
  const medidas = () => [Number($('#ew', root).value) || 60, Number($('#eh', root).value) || 40];
  const total = () => [...sel.values()].reduce((s, q) => s + q, 0);
  const atualizarTotal = () => { $('#n-etq', root).textContent = total(); $('#b-imprimir', root).disabled = !total(); previa(); };

  const desenharLista = () => {
    const b = $('#tb', root).value.trim().toLowerCase(), c = $('#tc', root).value;
    const rows = todas.filter((v) => (!b || `${v.produto_nome} ${v.sku} ${v.marca}`.toLowerCase().includes(b)) && (!c || v.categoria_id === Number(c)));
    lista.innerHTML = rows.length ? `<div class="tbl-wrap" style="max-height:520px;overflow:auto"><table><thead><tr><th style="width:36px"></th><th>Peça</th><th>Código</th><th class="num">Estoque</th><th class="num" style="width:100px">Etiquetas</th></tr></thead><tbody>
      ${rows.map((v) => `<tr><td><input type="checkbox" data-id="${v.id}" ${sel.has(v.id) ? 'checked' : ''} aria-label="Selecionar ${esc(v.produto_nome)} ${esc(v.tamanho)} ${esc(v.cor)}" style="width:18px;height:18px;accent-color:var(--primary)"></td>
      <td><b>${esc(v.produto_nome)}</b><div class="small muted">${esc(v.tamanho)} · ${esc(v.cor)}</div></td><td class="mono small">${esc(v.sku)}</td><td class="num">${v.estoque}</td>
      <td class="num"><input type="number" min="1" max="500" data-q="${v.id}" value="${sel.get(v.id) ?? Math.max(v.estoque, 1)}" style="width:80px;text-align:right" ${sel.has(v.id) ? '' : 'disabled'}></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><b>Nenhuma peça</b>Cadastre produtos para gerar etiquetas.</div>';
    $$('[data-id]', lista).forEach((cb) => cb.addEventListener('change', () => {
      const id = Number(cb.dataset.id), q = $(`[data-q="${id}"]`, lista);
      if (cb.checked) { sel.set(id, Number(q.value) || 1); q.disabled = false; } else { sel.delete(id); q.disabled = true; }
      atualizarTotal();
    }));
    $$('[data-q]', lista).forEach((q) => q.addEventListener('input', () => { const id = Number(q.dataset.q); if (sel.has(id)) { sel.set(id, Math.max(1, Math.min(500, Number(q.value) || 1))); atualizarTotal(); } }));
  };

  const previa = debounce(async () => {
    const box = $('#previa', root); if (!box) return;
    const ids = [...sel.keys()].slice(0, 3);
    if (!ids.length) { box.innerHTML = '<span class="muted small">Selecione peças para ver a prévia.</span>'; return; }
    try {
      const [W, H] = medidas();
      const r = await post('/etiquetas/gerar', { preview: true, itens: ids.map((id) => ({ variacao_id: id, qtd: 1 })) });
      box.innerHTML = r.etiquetas.map((e) => htmlEtiqueta(e, W, H)).join('');
      await fontesProntas(); ajustarEtiquetas(box);
    } catch (e) { erro(e); }
  }, 300);

  $('#tb', root).addEventListener('input', debounce(desenharLista, 150)); $('#tc', root).addEventListener('change', desenharLista);
  $('#b-todas', root).addEventListener('click', () => { const b = $('#tb', root).value.trim().toLowerCase(); for (const v of todas) if (v.estoque > 0 && (!b || `${v.produto_nome} ${v.sku}`.toLowerCase().includes(b))) sel.set(v.id, v.estoque); desenharLista(); atualizarTotal(); });
  $('#b-limpar', root).addEventListener('click', () => { sel.clear(); desenharLista(); atualizarTotal(); });
  $('#ep', root).addEventListener('change', (e) => { if (e.target.value) { const [w, h] = e.target.value.split('x'); $('#ew', root).value = w; $('#eh', root).value = h; previa(); } });
  $('#ew', root).addEventListener('input', previa); $('#eh', root).addEventListener('input', previa);
  $('#b-padrao', root)?.addEventListener('click', async () => { try { const [W, H] = medidas(); const r = await put('/config', { etiqueta_largura_mm: W, etiqueta_altura_mm: H }); sessao.config.config = r.config; toast('Tamanho salvo como padrão.', 'ok'); } catch (e) { erro(e); } });

  $('#b-imprimir', root).addEventListener('click', async () => {
    const btn = $('#b-imprimir', root); btn.disabled = true;
    try {
      const [W, H] = medidas();
      const r = await post('/etiquetas/gerar', { itens: [...sel].map(([id, qtd]) => ({ variacao_id: id, qtd })) });
      definirPagina(W, H);
      const pr = $('#print-root'); pr.innerHTML = r.etiquetas.map((e) => Array.from({ length: e.qtd }, () => htmlEtiqueta(e, W, H)).join('')).join('');
      pr.classList.add('medindo'); await fontesProntas(); ajustarEtiquetas(pr); pr.classList.remove('medindo');
      window.addEventListener('afterprint', () => { pr.innerHTML = ''; }, { once: true });
      setTimeout(() => window.print(), 80);
    } catch (e) { erro(e); } finally { btn.disabled = !total(); }
  });

  desenharLista(); atualizarTotal();
}
