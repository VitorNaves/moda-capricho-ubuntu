const fs = require('fs');
const path = require('path');

const MANTER = 30;
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

async function criarBackup(db, dir, prefixo = 'capricho') {
  fs.mkdirSync(dir, { recursive: true });
  const nome = `${prefixo}-${stamp()}.db`;
  await db.backup(path.join(dir, nome)); // cópia consistente, mesmo com o sistema em uso
  limpar(dir);
  return nome;
}

function listar(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^capricho-.*\.db$/.test(f)).map((f) => {
    const s = fs.statSync(path.join(dir, f));
    return { nome: f, tamanho: s.size, criado_em: s.mtime.toISOString() };
  }).sort((a, b) => b.criado_em.localeCompare(a.criado_em));
}

function limpar(dir) {
  for (const b of listar(dir).slice(MANTER)) fs.unlinkSync(path.join(dir, b.nome));
}

// Garante ao menos um backup por dia; verifica a cada hora
function agendar(db, dir, log = console) {
  const tick = async () => {
    try {
      const hoje = new Date().toISOString().slice(0, 10);
      if (!listar(dir).some((b) => b.criado_em.slice(0, 10) === hoje)) {
        const n = await criarBackup(db, dir);
        log.log(`[backup] criado: ${n}`);
      }
    } catch (e) { log.error('[backup] falhou:', e.message); }
  };
  tick();
  const t = setInterval(tick, 3600 * 1000);
  t.unref();
  return t;
}

module.exports = { criarBackup, listar, agendar, MANTER };
