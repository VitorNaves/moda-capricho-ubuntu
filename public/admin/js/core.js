// Utilidades compartilhadas da área administrativa
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const TZ = 'America/Sao_Paulo';
export const fmtData = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: TZ }) : '';
export const fmtDia = (ymd) => ymd.split('-').reverse().join('/');
export const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const addDias = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// "59,90" | "1.234,50" | "59.90" -> centavos (NaN se inválido)
export function parseMoney(s) {
  let t = String(s ?? '').trim().replace(/[R$\s]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
export const moneyInput = (c) => (Number.isFinite(c) ? (c / 100).toFixed(2).replace('.', ',') : '');

export const sessao = { usuario: null, config: null, onAuth: null };
export const NIVEL = { caixa: 1, gerente: 2, admin: 3 };
export const pode = (min) => sessao.usuario && NIVEL[sessao.usuario.papel] >= NIVEL[min];

export async function api(method, url, body, opts = {}) {
  let res;
  try {
    res = await fetch('/api' + url, {
      method, credentials: 'same-origin',
      headers: body !== undefined && !opts.raw ? { 'Content-Type': 'application/json' } : (opts.headers || {}),
      body: body === undefined ? undefined : (opts.raw ? body : JSON.stringify(body)),
    });
  } catch {
    const e = new Error('Sem conexão com o servidor. Verifique a internet/rede e tente novamente.'); e.rede = true; throw e;
  }
  let data = null; try { data = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok) {
    const e = new Error(data?.erro || `Erro ${res.status}`); e.status = res.status; e.codigo = data?.codigo;
    if ((res.status === 401 || e.codigo === 'TROCAR_SENHA') && sessao.onAuth) sessao.onAuth(e);
    throw e;
  }
  return data;
}
export const get = (u) => api('GET', u);
export const post = (u, b) => api('POST', u, b ?? {});
export const put = (u, b) => api('PUT', u, b ?? {});
export const del = (u) => api('DELETE', u);
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };

export function toast(msg, tipo = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + tipo; el.textContent = msg; el.setAttribute('role', tipo === 'err' ? 'alert' : 'status');
  $('#toasts').append(el);
  setTimeout(() => el.remove(), tipo === 'err' ? 7000 : 3500);
}
export const erro = (e) => { if (e?.codigo !== 'LOGIN' && e?.codigo !== 'TROCAR_SENHA') toast(e.message || 'Algo deu errado.', 'err'); };

let modalAtual = null;
export function modal({ titulo, corpo, rodape = '', largo = false, aoFechar }) {
  fecharModal();
  const root = $('#modal-root');
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${largo ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div class="modal-h"><h2>${esc(titulo)}</h2><button class="x-btn" data-close aria-label="Fechar">×</button></div>
    <div class="modal-b">${corpo}</div>${rodape ? `<div class="modal-f">${rodape}</div>` : ''}</div>`;
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) fecharModal(); });
  ov.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) fecharModal(); });
  root.append(ov);
  modalAtual = { ov, aoFechar };
  const f = ov.querySelector('input:not([type=hidden]), select, textarea'); if (f) setTimeout(() => f.focus(), 30);
  return ov;
}
export function fecharModal() {
  if (!modalAtual) return;
  const { ov, aoFechar } = modalAtual; modalAtual = null; ov.remove(); aoFechar?.();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });

export function confirmar(msg, { ok = 'Confirmar', perigo = false } = {}) {
  return new Promise((res) => {
    let feito = false; const fim = (v) => { if (!feito) { feito = true; res(v); } };
    const ov = modal({ titulo: 'Confirmação', corpo: `<p>${esc(msg)}</p>`, aoFechar: () => fim(false),
      rodape: `<button class="btn" data-close>Voltar</button><button class="btn ${perigo ? 'danger' : 'primary'}" id="cf-ok">${esc(ok)}</button>` });
    ov.querySelector('#cf-ok').addEventListener('click', () => { fim(true); fecharModal(); });
    ov.querySelector('#cf-ok').focus();
  });
}

export function carregando(root, msg = 'Carregando…') { root.innerHTML = `<div class="empty">${esc(msg)}</div>`; }

export function thumb(arquivo, nome) {
  return arquivo ? `<img class="thumb" src="/uploads/${esc(arquivo)}" alt="" loading="lazy">`
    : `<div class="thumb ph" aria-hidden="true">${esc((nome || '?').charAt(0).toUpperCase())}</div>`;
}
export const badgeEstoque = (v) => v.estoque <= 0 ? '<span class="badge bad">Sem estoque</span>'
  : v.estoque <= v.estoque_minimo ? '<span class="badge warn">Estoque baixo</span>' : '<span class="badge ok">Disponível</span>';

export function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

export function genKey() {
  const b = new Uint8Array(12); crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function beep(ok = true) {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    beep.ctx = beep.ctx || new C();
    const o = beep.ctx.createOscillator(), g = beep.ctx.createGain();
    o.frequency.value = ok ? 1100 : 220; o.type = ok ? 'sine' : 'square'; g.gain.value = 0.06;
    o.connect(g); g.connect(beep.ctx.destination); o.start(); o.stop(beep.ctx.currentTime + (ok ? 0.08 : 0.28));
  } catch { /* sem áudio */ }
}
