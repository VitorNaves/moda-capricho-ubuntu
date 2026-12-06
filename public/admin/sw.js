// Service worker mínimo: só permite instalar o sistema como app no celular.
// Não guarda nada em cache (venda e estoque sempre vêm do servidor, ao vivo).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* passa direto para a rede */ });
