// Gera (e renova quando preciso) um certificado HTTPS próprio da loja, só com o Node.js.
// Serve para liberar a câmera do celular na rede local (o navegador exige https://).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// ── mini-codificador DER/ASN.1 ──
const comprimento = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, ...partes) => { const c = Buffer.concat(partes); return Buffer.concat([Buffer.from([tag]), comprimento(c.length), c]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
const inteiro = (buf) => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const nulo = () => Buffer.from([0x05, 0x00]);
const octetos = (...p) => tlv(0x04, ...p);
const bool = (v) => tlv(0x01, Buffer.from([v ? 0xff : 0]));
function oid(texto) {
  const n = texto.split('.').map(Number);
  const bytes = [n[0] * 40 + n[1]];
  for (const x of n.slice(2)) {
    const grupo = [x & 0x7f];
    for (let v = x >> 7; v > 0; v >>= 7) grupo.unshift((v & 0x7f) | 0x80);
    bytes.push(...grupo);
  }
  return tlv(0x06, Buffer.from(bytes));
}
const utcTime = (d) => {
  const p = (x) => String(x).padStart(2, '0');
  return tlv(0x17, Buffer.from(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`));
};
const extensao = (id, critica, valor) => seq(oid(id), ...(critica ? [bool(true)] : []), octetos(valor));
const pem = (rotulo, der) => `-----BEGIN ${rotulo}-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${rotulo}-----\n`;

function ipsDaRede() {
  // Em Docker o container não enxerga o IP do computador: ele é informado em CERT_IPS (ex.: 192.168.15.10)
  const informados = (process.env.CERT_IPS || '').split(',').map((x) => x.trim()).filter((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x));
  if (informados.length) return [...new Set(informados)].sort();
  const ips = [];
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  }
  return [...new Set(ips)].sort();
}

function criarCertificado(ips, dias) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sha256 = seq(oid('1.2.840.113549.1.1.11'), nulo());
  const nome = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('Capricho - sistema da loja')))));
  const inicio = new Date(Date.now() - 24 * 3600e3);
  const fim = new Date(Date.now() + dias * 24 * 3600e3);
  const nomes = [tlv(0x82, Buffer.from('localhost')), tlv(0x87, Buffer.from([127, 0, 0, 1])),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number))))];
  const extensoes = tlv(0xa3, seq(
    extensao('2.5.29.19', true, seq(bool(true))),                                   // basicConstraints (permite instalar no celular)
    extensao('2.5.29.15', true, Buffer.from([0x03, 0x02, 0x02, 0xa4])),             // digitalSignature, keyEncipherment, keyCertSign
    extensao('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))),                    // serverAuth
    extensao('2.5.29.17', false, seq(...nomes)),                                    // nomes/IPs válidos
  ));
  const serie = crypto.randomBytes(16); serie[0] &= 0x7f;
  const tbs = seq(tlv(0xa0, inteiro(Buffer.from([2]))), inteiro(serie), sha256, nome,
    seq(utcTime(inicio), utcTime(fim)), nome, publicKey.export({ type: 'spki', format: 'der' }), extensoes);
  const assinatura = crypto.sign('sha256', tbs, privateKey);
  const cert = seq(tbs, sha256, tlv(0x03, Buffer.from([0]), assinatura));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem('CERTIFICATE', cert), expira: fim.getTime() };
}

// Reaproveita o certificado salvo; cria outro se vencer ou se o IP do computador mudar.
function garantirCertificado(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const arqKey = path.join(dir, 'servidor.key'), arqCrt = path.join(dir, 'servidor.crt'), arqMeta = path.join(dir, 'servidor.json');
  const ips = ipsDaRede();
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(arqMeta, 'utf8')); } catch { /* ainda não existe */ }
  const valido = meta && fs.existsSync(arqKey) && fs.existsSync(arqCrt) && meta.expira > Date.now() + 30 * 24 * 3600e3
    && ips.every((ip) => meta.ips.includes(ip));
  let novo = false;
  if (!valido) {
    const c = criarCertificado(ips, 825);
    fs.writeFileSync(arqKey, c.key, { mode: 0o600 }); fs.writeFileSync(arqCrt, c.cert);
    fs.writeFileSync(arqMeta, JSON.stringify({ ips, expira: c.expira }));
    novo = true;
  }
  return { key: fs.readFileSync(arqKey), cert: fs.readFileSync(arqCrt), arquivoCert: arqCrt, ips, novo };
}

module.exports = { garantirCertificado, criarCertificado, ipsDaRede };
