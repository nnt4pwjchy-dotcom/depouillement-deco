// Mini-essai de notification : séparé de l'app (dossier, icône et service worker à part). À retirer une fois l'essai fait.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = null;
  try { m = e.data && e.data.json(); } catch (x) { m = null; }
  e.waitUntil(self.registration.showNotification(m ? m.titre : 'Essai reçu, sans son texte', { body: m ? m.texte : 'Recopie ce message à Claude : NOTIFICATION B.', icon: 'icone.png' }));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.openWindow('./')); });
