// Vitrine pública Capricho. Só consome /api/publico (nunca dados administrativos).
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ORDEM_TAM = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'Único'];
const ordTam = (a, b) => { const i = ORDEM_TAM.indexOf(a), j = ORDEM_TAM.indexOf(b); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || a.localeCompare(b, 'pt-BR', { numeric: true }); };

const st = { cfg: null, filtros: null, produtos: [], f: { q: '', cat: '', tam: '', cor: '', min: '', max: '', disp: false }, aberto: null };
const camada = $('#camada');
let ultimoFoco = null;

async function api(url) {
  const r = await fetch('/api/publico' + url);
  if (!r.ok) throw new Error('Não foi possível carregar os produtos agora.');
  return r.json();
}
const debounce = (fn, ms = 280) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function paramsApi() {
  const p = new URLSearchParams(), f = st.f;
  if (f.q) p.set('busca', f.q); if (f.cat) p.set('categoria_id', f.cat); if (f.tam) p.set('tamanho', f.tam); if (f.cor) p.set('cor', f.cor);
  const toC = (v) => Math.round(Number(String(v).replace(',', '.')) * 100);
  if (f.min && toC(f.min) >= 0) p.set('min', toC(f.min)); if (f.max && toC(f.max) > 0) p.set('max', toC(f.max));
  if (f.disp) p.set('disponivel', '1');
  const s = p.toString(); return s ? '?' + s : '';
}

function linkCompra(p, tam, cor) {
  if (p.link_tipo === 'custom' && /^https?:\/\//i.test(p.link || '')) return { href: p.link, texto: /instagram\.com/i.test(p.link) ? 'Ver no Instagram' : /wa\.me|whatsapp/i.test(p.link) ? 'Comprar pelo WhatsApp' : 'Ir para a compra' };
  if (st.cfg?.whatsapp) {
    const detalhe = [tam && `tamanho ${tam}`, cor && `cor ${cor}`].filter(Boolean).join(', ');
    const msg = `${st.cfg.mensagem_whatsapp} ${p.nome}${detalhe ? ' (' + detalhe + ')' : ''} — ${brl(p.preco_cents)}`;
    return { href: `https://wa.me/${st.cfg.whatsapp}?text=${encodeURIComponent(msg)}`, texto: 'Comprar pelo WhatsApp' };
  }
  return null;
}

function desenharCats() {
  const cats = st.filtros.categorias;
  $('#cats').innerHTML = [{ id: '', nome: 'Tudo' }, ...cats].map((c) => `<button class="cat" type="button" aria-pressed="${String(c.id) === String(st.f.cat)}" data-c="${c.id}">${esc(c.nome)}</button>`).join('');
}

function cartao(p) {
  const tams = [...new Set(p.variacoes.map((v) => v.tamanho))].sort(ordTam);
  const dispTam = (t) => p.variacoes.some((v) => v.tamanho === t && v.disponivel);
  const ult = p.disponivel && p.variacoes.every((v) => !v.disponivel || v.ultimas);
  const foto = p.fotos[0] ? `<img src="${esc(p.fotos[0])}" alt="${esc(p.nome)}" loading="lazy">` : `<div class="ph"><b>${esc(p.nome.charAt(0).toUpperCase())}</b><span>${esc(p.categoria)}</span></div>`;
  return `<button class="card ${p.disponivel ? '' : 'fora'}" type="button" data-id="${p.id}" aria-label="${esc(p.nome)}, ${brl(p.preco_cents)}${p.disponivel ? '' : ', indisponível'}">
    <div class="foto">${foto}${!p.disponivel ? '<span class="selo">Indisponível</span>' : ult ? '<span class="selo ult">Últimas unidades</span>' : ''}</div>
    <h2>${esc(p.nome)}</h2><div class="preco">${brl(p.preco_cents)}</div>
    <div class="tams" aria-hidden="true">${tams.map((t) => (dispTam(t) ? esc(t) : `<s>${esc(t)}</s>`)).join(' · ')}</div></button>`;
}

function desenharGrade() {
  const g = $('#grade'), n = st.produtos.length;
  $('#contagem').textContent = n ? `${n} ${n === 1 ? 'peça' : 'peças'}` : '';
  if (!n) {
    const tem = Object.values(st.f).some(Boolean);
    g.innerHTML = `<div class="vazio"><b>${tem ? 'Nenhuma peça com esses filtros' : 'Em breve, novas peças por aqui'}</b>${tem ? 'Tente remover algum filtro ou buscar por outro nome.' : 'Volte logo ou fale com a loja.'}${tem ? '<br><button class="btn-filtro" type="button" id="b-limpar">Limpar filtros</button>' : ''}</div>`;
    return;
  }
  g.innerHTML = st.produtos.map(cartao).join('');
}

function contarFiltros() { const f = st.f; const n = [f.tam, f.cor, f.min, f.max, f.disp].filter(Boolean).length; $('#n-filtros').textContent = n || ''; }

async function carregar() {
  try { st.produtos = await api('/produtos' + paramsApi()); } catch (e) { st.produtos = []; $('#grade').innerHTML = `<div class="vazio"><b>Ops!</b>${esc(e.message)}</div>`; return; }
  contarFiltros(); desenharGrade();
  const m = /^#p=(\d+)/.exec(location.hash); if (m && !st.aberto) abrirProduto(Number(m[1]), true);
}

// ── Camadas ──
function abrirCamada(html, classe = '') {
  ultimoFoco = document.activeElement;
  camada.innerHTML = `<div class="folha ${classe}" role="dialog" aria-modal="true"><button class="fechar" type="button" data-fechar aria-label="Fechar">×</button>${html}</div>`;
  camada.hidden = false; document.body.style.overflow = 'hidden';
  const f = camada.querySelector('.fechar'); f.focus();
}
function fecharCamada() {
  camada.hidden = true; camada.innerHTML = ''; document.body.style.overflow = ''; st.aberto = null;
  if (/^#p=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  ultimoFoco?.focus?.();
}
camada.addEventListener('mousedown', (e) => { if (e.target === camada) fecharCamada(); });
camada.addEventListener('click', (e) => { if (e.target.closest('[data-fechar]')) fecharCamada(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !camada.hidden) fecharCamada(); });

async function abrirProduto(id, doLink = false) {
  let p = st.produtos.find((x) => x.id === id);
  if (!p && doLink) { try { p = (await api('/produtos')).find((x) => x.id === id); } catch { /* segue sem */ } }
  if (!p) return;
  st.aberto = p.id; history.replaceState(null, '', `#p=${p.id}`);
  const tams = [...new Set(p.variacoes.map((v) => v.tamanho))].sort(ordTam), cores = [...new Set(p.variacoes.map((v) => v.cor))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const sel = { tam: tams.length === 1 ? tams[0] : '', cor: cores.length === 1 ? cores[0] : '', foto: 0 };
  const dispo = (t, c) => p.variacoes.some((v) => (!t || v.tamanho === t) && (!c || v.cor === c) && v.disponivel);
  abrirCamada('<div id="det"></div>');
  const det = $('#det');
  const pintar = () => {
    const v = sel.tam && sel.cor ? p.variacoes.find((x) => x.tamanho === sel.tam && x.cor === sel.cor) : null;
    const estado = !p.disponivel ? ['no', 'Indisponível no momento'] : v ? (v.disponivel ? (v.ultimas ? ['ult', 'Últimas unidades desta combinação'] : ['ok', 'Disponível']) : ['no', 'Combinação indisponível']) : ['', (tams.length > 1 || cores.length > 1) ? 'Escolha tamanho e cor para ver a disponibilidade.' : ''];
    const bloqueada = !p.disponivel || (v && !v.disponivel);
    const link = linkCompra(p, sel.tam, sel.cor);
    det.innerHTML = `<div class="det"><div class="galeria"><div class="principal">${p.fotos.length ? `<img src="${esc(p.fotos[sel.foto])}" alt="${esc(p.nome)}">` : `<div class="ph" style="aspect-ratio:4/5"><b>${esc(p.nome.charAt(0).toUpperCase())}</b><span>${esc(p.categoria)}</span></div>`}</div>
      ${p.fotos.length > 1 ? `<div class="minis">${p.fotos.map((f, i) => `<button type="button" data-foto="${i}" aria-current="${i === sel.foto}" aria-label="Foto ${i + 1}"><img src="${esc(f)}" alt=""></button>`).join('')}</div>` : ''}</div>
      <div class="info"><div class="cat-nome">${esc(p.categoria)}${p.marca ? ' · ' + esc(p.marca) : ''}</div><h2>${esc(p.nome)}</h2><div class="preco-g">${brl(p.preco_cents)}</div>
      ${p.descricao ? `<p class="desc">${esc(p.descricao)}</p>` : ''}
      <div class="opc"><div class="rot"><span>Tamanho${sel.tam ? ': ' + esc(sel.tam) : ''}</span></div><div class="fichas" role="group" aria-label="Tamanho">${tams.map((t) => `<button type="button" class="ficha" data-t="${esc(t)}" aria-pressed="${sel.tam === t}" ${dispo(t, sel.cor) ? '' : 'disabled'}>${esc(t)}</button>`).join('')}</div></div>
      <div class="opc"><div class="rot"><span>Cor${sel.cor ? ': ' + esc(sel.cor) : ''}</span></div><div class="fichas" role="group" aria-label="Cor">${cores.map((c) => `<button type="button" class="ficha" data-c="${esc(c)}" aria-pressed="${sel.cor === c}" ${dispo(sel.tam, c) ? '' : 'disabled'}>${esc(c)}</button>`).join('')}</div></div>
      <div class="estado ${estado[0]}" role="status">${esc(estado[1])}</div>
      ${link && !bloqueada ? `<a class="comprar" href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">${esc(link.texto)}</a>` : `<span class="comprar" aria-disabled="true">${bloqueada ? 'Indisponível' : 'Fale com a loja'}</span>`}
      <p class="nota">Você será direcionado ao atendimento da loja para combinar pagamento e entrega.</p></div></div>`;
  };
  det.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]'), c = e.target.closest('[data-c]'), f = e.target.closest('[data-foto]');
    if (t && !t.disabled) { sel.tam = sel.tam === t.dataset.t ? '' : t.dataset.t; if (sel.cor && !dispo(sel.tam, sel.cor)) sel.cor = ''; pintar(); }
    if (c && !c.disabled) { sel.cor = sel.cor === c.dataset.c ? '' : c.dataset.c; if (sel.tam && !dispo(sel.tam, sel.cor)) sel.tam = ''; pintar(); }
    if (f) { sel.foto = Number(f.dataset.foto); pintar(); }
  });
  pintar();
}

function abrirFiltros() {
  const f = st.f, fl = st.filtros;
  abrirCamada(`<div class="filtros"><h2>Filtros</h2>
    <div><label class="rot" for="ft" style="display:block;font-weight:500;margin-bottom:6px">Tamanho</label><select id="ft"><option value="">Todos</option>${[...fl.tamanhos].sort(ordTam).map((t) => `<option ${f.tam === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    <div><label for="fo" style="display:block;font-weight:500;margin-bottom:6px">Cor</label><select id="fo"><option value="">Todas</option>${fl.cores.map((t) => `<option ${f.cor === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    <div><div style="font-weight:500;margin-bottom:6px">Faixa de preço (R$)</div><div class="faixa"><input id="fmin" type="number" min="0" inputmode="decimal" placeholder="Mínimo" aria-label="Preço mínimo" value="${esc(f.min)}"><input id="fmax" type="number" min="0" inputmode="decimal" placeholder="Máximo" aria-label="Preço máximo" value="${esc(f.max)}"></div></div>
    <label class="chk"><input type="checkbox" id="fd" ${f.disp ? 'checked' : ''}> Mostrar só peças disponíveis</label>
    <div class="acoes"><button type="button" class="lim" id="f-lim">Limpar</button><button type="button" class="ver" id="f-ver">Ver peças</button></div></div>`, 'lado');
  $('#f-ver').addEventListener('click', () => { st.f.tam = $('#ft').value; st.f.cor = $('#fo').value; st.f.min = $('#fmin').value; st.f.max = $('#fmax').value; st.f.disp = $('#fd').checked; fecharCamada(); carregar(); });
  $('#f-lim').addEventListener('click', () => { Object.assign(st.f, { tam: '', cor: '', min: '', max: '', disp: false }); fecharCamada(); carregar(); });
}

// ── Eventos ──
$('#grade').addEventListener('click', (e) => { const c = e.target.closest('[data-id]'); if (c) abrirProduto(Number(c.dataset.id)); if (e.target.closest('#b-limpar')) { st.f = { q: '', cat: '', tam: '', cor: '', min: '', max: '', disp: false }; $('#q').value = ''; desenharCats(); carregar(); } });
$('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { st.f.cat = b.dataset.c; desenharCats(); carregar(); } });
$('#b-filtros').addEventListener('click', abrirFiltros);
$('#f-busca').addEventListener('submit', (e) => { e.preventDefault(); st.f.q = $('#q').value.trim(); carregar(); });
$('#q').addEventListener('input', debounce(() => { st.f.q = $('#q').value.trim(); carregar(); }));

(async function iniciar() {
  try {
    [st.cfg, st.filtros] = await Promise.all([api('/config'), api('/filtros')]);
    document.title = `${st.cfg.loja_nome} · Roupas novas`;
    if (st.cfg.whatsapp) { const z = $('#zap-topo'); z.hidden = false; z.href = `https://wa.me/${st.cfg.whatsapp}?text=${encodeURIComponent('Olá! Vim pelo site da Capricho.')}`; }
    desenharCats();
  } catch { /* segue: a grade mostra o erro */ }
  carregar();
})();
