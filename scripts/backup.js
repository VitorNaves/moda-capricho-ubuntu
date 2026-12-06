const path = require('path');
const { openDb } = require('../server/db');
const { criarBackup } = require('../server/backup');
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const db = openDb(path.join(dataDir, 'capricho.db'));
criarBackup(db, process.env.BACKUP_DIR || path.join(dataDir, 'backups')).then((n) => { console.log('Backup criado:', n); db.close(); });
