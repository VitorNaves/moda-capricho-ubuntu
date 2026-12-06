import { $, $$, esc, brl, get, post, qs, toast, erro, modal, fecharModal, confirmar, sessao, parseMoney, thumb, genKey, beep } from '../core.js';

const SKU_RE = /^CAP\d{6}$/;
const isCampo = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

export async function render(root) {
  const FORMAS = sessao.config.formas_pagamento;
  const limiteCaixa = sessao.usuario.papel === 'caixa' ? Number(sessao.config.config.desconto_max_caixa_pct) : 100;
  let cart = [], sessionKey = genKey(), forma = null, enviando = false, ultimo = { sku: '', t: 0 };
  let cam = null;

  root.innerHTML = `<div class="page-head"><h1>Caixa</h1><span class="muted small" id="aviso-leitor"></span></div>
    <div class="pdv">
      <div>
        <div class="card">
          <div class="scan-box"><input id="scan" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Bipe a etiqueta ou digite o código / nome da peça" aria-label="Código da peça"><button class="btn gold" id="b-add" type="button">Adicionar</button><button class="btn" id="b-cam" type="button" title="Ler com a câmera">Câmera</button></div>
          <div class="scan-status" id="status" role="status" aria-live="polite"></div>
          <div id="cam" hidden></div>
        </div>
        <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Itens da venda</h2><button class="link-btn small" id="b-limpar">Limpar tudo</button></div><div id="itens"></div></div>
      </div>
      <aside class="pdv-side"><div class="card">
        <div id="ok-venda"></div>
        <div class="total-line muted"><span>Subtotal (<span id="n-pecas">0</span> peça(s))</span><span id="subtotal">R$ 0,00</span></div>
        <div class="row gap-s" style="margin:8px 0"><label class="lbl" for="desc" style="min-width:64px">Desconto</label>
          <input id="desc" type="text" inputmode="decimal" placeholder="0" style="max-width:110px"><select id="desc-t" style="max-width:76px"><option value="%">%</option><option value="R$">R$</option></select><span class="hint" id="desc-hint"></span></div>
        <div class="total-line" style="align-items:baseline;margin-top:6px"><span>Total</span><span class="total-big" id="total">R$ 0,00</span></div>
        <div class="lbl" style="margin:16px 0 8px">Forma de pagamento</div>
        <div class="pay-grid" id="pay">${FORMAS.map((f) => `<button type="button" aria-pressed="false" data-f="${esc(f)}">${esc(f)}</button>`).join('')}</div>
        <div id="din" hidden style="margin-top:12px"><div class="row gap-s"><label class="lbl" for="rec">Valor recebido</label><input id="rec" type="text" inputmode="decimal" placeholder="0,00" style="max-width:130px"></div><div class="total-line" style="margin-top:6px"><span>Troco</span><b id="troco">R$ 0,00</b></div></div>
        <div class="stack" style="margin-top:18px"><div id="erro-venda"></div><button class="btn primary lg block" id="b-ok" disabled>Confirmar venda</button><button class="btn block" id="b-cancel">Cancelar venda</button></div>
      </div></aside>
    </div>`;

  const scan = $('#scan', root), status = (msg, tipo = '') => { $('#status', root).innerHTML = msg ? `<span style="color:${tipo === 'err' ? 'var(--danger)' : tipo === 'ok' ? 'var(--success)' : 'var(--text-muted)'};font-weight:${tipo ? 600 : 400}">${msg}</span>` : ''; };
  const focar = () => { if (!document.querySelector('.overlay')) scan.focus({ preventScroll: true }); };
  const subtotal = () => cart.reduce((s, i) => s + i.preco_cents * i.qtd, 0);
  const pecas = () => cart.reduce((s, i) => s + i.qtd, 0);
  const descCents = () => {
    const raw = $('#desc', root).value.trim(); if (!raw) return 0;
    const st = subtotal();
    if ($('#desc-t', root).value === '%') { const p = Number(raw.replace(',', '.')); return Number.isFinite(p) && p >= 0 ? Math.round(st * Math.min(p, 100) / 100) : NaN; }
    return parseMoney(raw);
  };
  const total = () => subtotal() - (Number.isNaN(descCents()) ? 0 : descCents());

  function desenhar() {
    const st = subtotal(), d = descCents(), tot = st - (Number.isNaN(d) ? 0 : d);
    $('#itens', root).innerHTML = cart.length ? cart.map((i, idx) => `<div class="cart-item"><div>${thumb(i.foto, i.produto_nome)}</div>
      <div><div class="nm">${esc(i.produto_nome)}</div><div class="sub">${esc(i.tamanho)} · ${esc(i.cor)} · <span class="mono">${esc(i.sku)}</span> · ${brl(i.preco_cents)} un.${i.estoque <= i.estoque_minimo ? ` · <b style="color:var(--warning)">restam ${i.estoque}</b>` : ''}</div></div>
      <div class="qty" role="group" aria-label="Quantidade"><button data-m="-" data-i="${idx}" aria-label="Diminuir">−</button><span>${i.qtd}</span><button data-m="+" data-i="${idx}" aria-label="Aumentar">+</button></div>
      <div class="sub-total right"><b>${brl(i.preco_cents * i.qtd)}</b><br><button class="link-btn small" data-rm="${idx}">remover</button></div></div>`).join('')
      : '<div class="empty"><b>Nenhuma peça na venda</b>Bipe a etiqueta de uma peça para começar.</div>';
    $('#subtotal', root).textContent = brl(st); $('#n-pecas', root).textContent = pecas();
    $('#total', root).textContent = brl(tot);
    let dh = '', dinvalido = false;
    if (Number.isNaN(d)) { dh = 'Valor inválido'; dinvalido = true; }
    else if (d > st) { dh = 'Maior que o subtotal'; dinvalido = true; }
    else if (limiteCaixa < 100 && d * 100 > st * limiteCaixa) { dh = `Limite do caixa: ${limiteCaixa}%`; dinvalido = true; }
    else if (d > 0) dh = `− ${brl(d)}`;
    $('#desc-hint', root).textContent = dh; $('#desc-hint', root).style.color = dinvalido ? 'var(--danger)' : '';
    $('#din', root).hidden = forma !== 'Dinheiro';
    const rec = parseMoney($('#rec', root).value);
    $('#troco', root).textContent = forma === 'Dinheiro' && !Number.isNaN(rec) ? brl(Math.max(0, rec - tot)) : 'R$ 0,00';
    const faltaDin = forma === 'Dinheiro' && $('#rec', root).value.trim() && (Number.isNaN(rec) || rec < tot);
    $$('#pay button', root).forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === forma));
    $('#b-ok', root).disabled = enviando || !cart.length || !forma || dinvalido || faltaDin;
    $('#b-ok', root).textContent = enviando ? 'Registrando…' : `Confirmar venda · ${brl(tot)}`;
  }

  function adicionar(v) {
    if (!v.ativo || !v.produto_ativo) { beep(false); return status(`"${esc(v.produto_nome)}" está desativado e não pode ser vendido.`, 'err'); }
    if (v.estoque <= 0) { beep(false); return status(`Sem estoque: ${esc(v.produto_nome)} (${esc(v.tamanho)}/${esc(v.cor)}). Confira a etiqueta e o estoque.`, 'err'); }
    const ex = cart.find((i) => i.sku === v.sku);
    if (ex) {
      if (ex.qtd + 1 > v.estoque) { beep(false); return status(`Só há ${v.estoque} un. de ${esc(v.produto_nome)} (${esc(v.tamanho)}/${esc(v.cor)}) em estoque.`, 'err'); }
      ex.qtd += 1; ex.estoque = v.estoque;
    } else cart.push({ ...v, qtd: 1 });
    beep(true); status(`Adicionado: <b>${esc(v.produto_nome)}</b> · ${esc(v.tamanho)} · ${esc(v.cor)} · ${brl(v.preco_cents)}`, 'ok');
    $('#ok-venda', root).innerHTML = ''; $('#erro-venda', root).innerHTML = '';
    desenhar();
  }

  async function lerCodigo(bruto, origem = 'leitor') {
    const texto = String(bruto || '').trim(); if (!texto) return;
    const sku = texto.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (SKU_RE.test(sku)) {
      const agora = Date.now();
      if (origem === 'leitor' && sku === ultimo.sku && agora - ultimo.t < 700) { status('Leitura repetida ignorada.'); return; } // evita duplicar por leitura dupla
      ultimo = { sku, t: agora };
      try { adicionar(await get(`/variacoes/sku/${sku}`)); } catch (e) { beep(false); status(esc(e.message), 'err'); }
    } else {
      try {
        const achados = await get('/variacoes' + qs({ busca: texto }));
        if (!achados.length) { beep(false); return status(`Nada encontrado para "${esc(texto)}".`, 'err'); }
        escolher(achados.slice(0, 40), texto);
      } catch (e) { erro(e); }
    }
  }

  function escolher(lista, texto) {
    const ov = modal({ titulo: `Resultados para "${texto}"`, largo: true, corpo: `<div class="tbl-wrap"><table><thead><tr><th>Peça</th><th>Tam.</th><th>Cor</th><th class="num">Preço</th><th class="num">Estoque</th><th></th></tr></thead><tbody>
      ${lista.map((v) => `<tr><td><div class="prod-cell">${thumb(v.foto, v.produto_nome)}<div><b>${esc(v.produto_nome)}</b><div class="small mono muted">${esc(v.sku)}</div></div></div></td><td>${esc(v.tamanho)}</td><td>${esc(v.cor)}</td><td class="num">${brl(v.preco_cents)}</td><td class="num">${v.estoque}</td><td class="right"><button class="btn sm primary" data-sku="${esc(v.sku)}" ${v.estoque <= 0 ? 'disabled' : ''}>Adicionar</button></td></tr>`).join('')}</tbody></table></div>`,
      aoFechar: () => setTimeout(focar, 30) });
    $$('[data-sku]', ov).forEach((b) => b.addEventListener('click', () => { adicionar(lista.find((v) => v.sku === b.dataset.sku)); fecharModal(); }));
  }

  // ── Entrada do leitor (simula teclado: caracteres + Enter) ──
  scan.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = scan.value; scan.value = ''; lerCodigo(v); } });
  $('#b-add', root).addEventListener('click', () => { const v = scan.value; scan.value = ''; lerCodigo(v, 'manual'); focar(); });
  // Se o foco estiver em botão/página e o leitor começar a "digitar", redireciona para o campo (evita Enter acionar um botão)
  const capturaGlobal = (e) => {
    if (document.querySelector('.overlay') || e.target === scan || isCampo(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || e.key === 'Enter') { scan.focus({ preventScroll: true }); }
  };
  document.addEventListener('keydown', capturaGlobal, true);

  // ── Carrinho ──
  $('#itens', root).addEventListener('click', (e) => {
    const m = e.target.closest('[data-m]'), r = e.target.closest('[data-rm]');
    if (m) { const i = cart[Number(m.dataset.i)]; if (m.dataset.m === '+') { if (i.qtd + 1 > i.estoque) { beep(false); status(`Só há ${i.estoque} un. em estoque.`, 'err'); } else i.qtd++; } else if (i.qtd > 1) i.qtd--; else cart.splice(Number(m.dataset.i), 1); desenhar(); }
    if (r) { cart.splice(Number(r.dataset.rm), 1); desenhar(); }
    focar();
  });
  const limpar = () => { cart = []; forma = null; sessionKey = genKey(); $('#desc', root).value = ''; $('#rec', root).value = ''; $('#erro-venda', root).innerHTML = ''; desenhar(); focar(); };
  $('#b-limpar', root).addEventListener('click', async () => { if (cart.length && !(await confirmarLimpar())) return; limpar(); });
  $('#b-cancel', root).addEventListener('click', async () => { if (cart.length && !(await confirmarLimpar())) return; limpar(); status('Venda cancelada. Nenhuma alteração foi feita no estoque.'); });
  const confirmarLimpar = () => confirmar('Cancelar esta venda em andamento? Nada será baixado do estoque.', { ok: 'Cancelar venda', perigo: true });
  $('#pay', root).addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { forma = b.dataset.f; desenhar(); if (forma === 'Dinheiro') $('#rec', root).focus(); else focar(); } });
  $('#desc', root).addEventListener('input', desenhar); $('#desc-t', root).addEventListener('change', desenhar); $('#rec', root).addEventListener('input', desenhar);
  $('#rec', root).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('#b-ok', root).disabled) { e.preventDefault(); confirmarVenda(); } });

  // ── Confirmação (idempotente: a chave depende do conteúdo, então reenviar não duplica) ──
  async function confirmarVenda() {
    if (enviando || $('#b-ok', root).disabled) return;
    enviando = true; desenhar();
    const rec = parseMoney($('#rec', root).value);
    const corpo = { itens: cart.map((i) => ({ sku: i.sku, qtd: i.qtd })), desconto_cents: descCents(), forma_pagamento: forma, valor_recebido_cents: forma === 'Dinheiro' && !Number.isNaN(rec) ? rec : null };
    corpo.chave = `${sessionKey}-${hash(JSON.stringify(corpo))}`;
    const totalEsperado = total();
    try {
      const r = await post('/vendas', corpo);
      const troco = corpo.valor_recebido_cents != null ? Math.max(0, corpo.valor_recebido_cents - r.venda.total_cents) : null;
      beep(true);
      cart = []; forma = null; sessionKey = genKey(); $('#desc', root).value = ''; $('#rec', root).value = '';
      $('#ok-venda', root).innerHTML = `<div class="sale-done" role="status"><b>Venda #${r.venda.id} registrada</b> · ${brl(r.venda.total_cents)}${troco ? ` · troco ${brl(troco)}` : ''}${r.duplicada ? '<br><small>Esta venda já havia sido registrada (não foi duplicada).</small>' : ''}</div>`;
      status('Pronto para a próxima venda.', 'ok');
    } catch (e) {
      beep(false);
      $('#erro-venda', root).innerHTML = `<div class="alert err" role="alert">${esc(e.message)}${e.rede ? '<br>Se a venda já tiver sido registrada, reenviar não duplica.' : ''}</div>`;
      if (e.codigo === 'ESTOQUE_INSUFICIENTE') { for (const i of cart) { try { const v = await get(`/variacoes/sku/${i.sku}`); i.estoque = v.estoque; if (i.qtd > v.estoque) i.qtd = Math.max(v.estoque, 0); } catch { /* ignora */ } } cart = cart.filter((i) => i.qtd > 0); }
    } finally { enviando = false; desenhar(); focar(); }
  }
  $('#b-ok', root).addEventListener('click', confirmarVenda);

  // ── Câmera (alternativa ao leitor USB) ──
  async function carregarJsQR() {
    if (window.jsQR) return;
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/jsqr.js'; s.onload = ok; s.onerror = () => no(new Error('Não foi possível carregar o leitor de câmera.')); document.head.append(s); });
  }
  async function ligarCamera() {
    if (cam) return pararCamera();
    if (!navigator.mediaDevices?.getUserMedia) return toast('A câmera só funciona em endereço seguro (https:// ou localhost).', 'err');
    try {
      await carregarJsQR();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      const box = $('#cam', root); box.hidden = false; box.className = 'cam-panel';
      box.innerHTML = '<video playsinline muted></video><div class="aim"></div><button class="btn sm" type="button" id="cam-x">Fechar câmera</button>';
      const video = $('video', box); video.srcObject = stream; await video.play();
      $('#cam-x', box).addEventListener('click', pararCamera);
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
      cam = { stream, ativo: true, ultimo: { c: '', t: 0 } };
      const ciclo = () => {
        if (!cam?.ativo) return;
        if (video.readyState >= 2) {
          const k = Math.min(1, 640 / video.videoWidth); canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const q = window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
          if (q?.data && !(q.data === cam.ultimo.c && Date.now() - cam.ultimo.t < 2500)) { cam.ultimo = { c: q.data, t: Date.now() }; lerCodigo(q.data, 'camera'); }
        }
        setTimeout(ciclo, 140);
      };
      ciclo();
    } catch (e) { pararCamera(); toast(e.name === 'NotAllowedError' ? 'Permissão da câmera negada. Libere o acesso no navegador.' : e.message, 'err'); }
  }
  function pararCamera() { if (cam) { cam.ativo = false; cam.stream.getTracks().forEach((t) => t.stop()); cam = null; } const box = $('#cam', root); if (box) { box.hidden = true; box.innerHTML = ''; } focar(); }
  $('#b-cam', root).addEventListener('click', ligarCamera);

  // Aviso se sair da página com venda em andamento
  const aviso = (e) => { if (cart.length) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', aviso);

  desenhar(); focar();
  return { destruir() { pararCamera(); document.removeEventListener('keydown', capturaGlobal, true); window.removeEventListener('beforeunload', aviso); } };
}
