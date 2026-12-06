// Uso: npm run restore -- capricho-AAAA-MM-DD-HH-MM-SS.db   (pare o servidor antes!)
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const nome = process.argv[2];
if (!nome) { console.error('Informe o arquivo de backup. Ex.: npm run restore -- capricho-2026-10-14-09-00-00.db'); process.exit(1); }
const origem = fs.existsSync(nome) ? nome : path.join(process.env.BACKUP_DIR || path.join(dataDir, 'backups'), path.basename(nome));
if (!fs.existsSync(origem)) { console.error('Backup não encontrado:', origem); process.exit(1); }
try { const t = new Database(origem, { readonly: true }); const ok = t.pragma('integrity_check', { simple: true }); t.close(); if (ok !== 'ok') throw new Error(ok); }
catch (e) { console.error('Backup inválido ou corrompido:', e.message); process.exit(1); }
const destino = path.join(dataDir, 'capricho.db');
if (fs.existsSync(destino)) { const seg = path.join(dataDir, `antes-da-restauracao-${Date.now()}.db`); fs.copyFileSync(destino, seg); console.log('Banco atual preservado em', seg); }
for (const s of ['-wal', '-shm']) if (fs.existsSync(destino + s)) fs.unlinkSync(destino + s);
fs.copyFileSync(origem, destino);
console.log('Restauração concluída. Inicie o servidor novamente (npm start).');
