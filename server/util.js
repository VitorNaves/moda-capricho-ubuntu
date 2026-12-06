const { AppError } = require('./errors');

const agora = () => new Date().toISOString();

function toInt(v, campo, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new AppError(400, `${campo} inválido.`);
  }
  return n;
}

function toStr(v, campo, { max = 200, obrigatorio = false, multilinha = false } = {}) {
  let s = v == null ? '' : String(v);
  s = multilinha ? s.trim() : s.trim().replace(/\s+/g, ' ');
  if (obrigatorio && !s) throw new AppError(400, `${campo} é obrigatório.`);
  if (s.length > max) throw new AppError(400, `${campo} deve ter no máximo ${max} caracteres.`);
  return s;
}

// "preta" -> "Preta"
function normCor(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1).toLocaleLowerCase('pt-BR');
}

// "pp" -> "PP" | "único" -> "Único"
function normTamanho(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (/^[uú]nic[oa]$/i.test(t)) return 'Único';
  return t.toLocaleUpperCase('pt-BR');
}

// Normaliza o texto lido pelo leitor (caixa alta, sem espaços/quebras)
function normSku(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function linkSeguro(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  if (s.length > 500) throw new AppError(400, 'Link de compra muito longo.');
  if (!/^https?:\/\//i.test(s)) throw new AppError(400, 'O link de compra deve começar com http:// ou https://');
  try { new URL(s); } catch { throw new AppError(400, 'Link de compra inválido.'); }
  return s;
}

function offsetMinutos(offset) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset || '-03:00');
  if (!m) return -180;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

// Converte "AAAA-MM-DD" (dia local da loja) em limites UTC ISO
function limitesDia(de, ate, offset) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const out = {};
  if (de) {
    if (!re.test(de)) throw new AppError(400, 'Data inicial inválida.');
    out.inicio = new Date(`${de}T00:00:00.000${offset}`).toISOString();
  }
  if (ate) {
    if (!re.test(ate)) throw new AppError(400, 'Data final inválida.');
    out.fim = new Date(`${ate}T23:59:59.999${offset}`).toISOString();
  }
  return out;
}

function diaLocal(iso, offset) {
  return new Date(Date.parse(iso) + offsetMinutos(offset) * 60000).toISOString().slice(0, 10);
}

module.exports = { agora, toInt, toStr, normCor, normTamanho, normSku, linkSeguro, offsetMinutos, limitesDia, diaLocal };
