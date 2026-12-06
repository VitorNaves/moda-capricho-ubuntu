const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const { createApp } = require('./app');
const backup = require('./backup');
const { garantirCertificado } = require('./https');

const root = path.join(__dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const uploadsDir = process.env.UPLOADS_DIR || path.join(root, 'uploads');
const port = Number(process.env.PORT || 3000);

(async () => {
  const { app, db, services, backupDir } = createApp({
    dbFile: path.join(dataDir, 'capricho.db'),
    dataDir, uploadsDir,
    cookieSecure: process.env.COOKIE_SECURE === '1',
  });

  const novo = await services.usuarios.garantirAdmin(process.env);
  if (novo) {
    console.log('\n══════════════════════════════════════════════');
    console.log(' PRIMEIRO ACESSO — administrador criado');
    console.log(`   Login: ${novo.login}`);
    if (novo.gerada) console.log(`   Senha: ${novo.senha}   (anote agora: não será exibida de novo)`);
    console.log(' O sistema pedirá para você trocar a senha no primeiro login.');
    console.log('══════════════════════════════════════════════\n');
  }

  backup.agendar(db, backupDir);

  const host = process.env.HOST || '0.0.0.0';
  const certDir = path.join(dataDir, 'certs');
  // O certificado é público (não é segredo): o celular pode baixá-lo em /certificado.crt
  const handler = (req, res) => {
    if (req.method === 'GET' && req.url.split('?')[0] === '/certificado.crt') {
      const f = path.join(certDir, 'servidor.crt');
      if (fs.existsSync(f)) {
        res.setHeader('Content-Type', 'application/x-x509-ca-cert');
        res.setHeader('Content-Disposition', 'attachment; filename="capricho.crt"');
        return res.end(fs.readFileSync(f));
      }
    }
    app(req, res);
  };

  const servidores = [];
  const http_ = http.createServer(handler);
  servidores.push(http_);
  http_.listen(port, host, () => {
    console.log(`Capricho no ar:  vitrine http://localhost:${port}/   |   sistema http://localhost:${port}/admin/`);
  });

  // HTTPS na rede local: necessário para a câmera do celular ler o QR Code (HTTPS=0 desliga)
  if (process.env.HTTPS !== '0') {
    try {
      const portaHttps = Number(process.env.HTTPS_PORT || 3443);
      const c = garantirCertificado(certDir);
      const sh = https.createServer({ key: c.key, cert: c.cert }, handler);
      sh.on('error', (e) => console.error('[https] não iniciou:', e.message));
      servidores.push(sh);
      sh.listen(portaHttps, host, () => {
        console.log('\n Para usar a CÂMERA no celular (mesma rede Wi-Fi), abra:');
        for (const ip of c.ips.length ? c.ips : ['localhost']) console.log(`   https://${ip}:${portaHttps}/admin/`);
        console.log(' (na 1ª vez o celular avisa que a conexão não é segura: toque em Avançado > Continuar)');
        if (c.novo) console.log(' Certificado novo criado. Detalhes no LEIA-ME-PRIMEIROS-PASSOS.txt');
        console.log('');
      });
    } catch (e) { console.error('[https] desativado:', e.message); }
  }

  const parar = () => {
    let abertos = servidores.length;
    const fim = () => { if (--abertos <= 0) { db.close(); process.exit(0); } };
    for (const sv of servidores) { sv.close(fim); sv.closeAllConnections?.(); }
  };
  process.on('SIGINT', parar); process.on('SIGTERM', parar);
})();
