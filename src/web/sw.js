// App installable (jalon 4) : service worker minimal, version __APP_VERSION_N__.
// Il ne garde rien en cache : chaque ouverture lit la dernière version de l'app et du Sheet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
