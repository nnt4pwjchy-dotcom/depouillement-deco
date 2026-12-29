// App installable (jalon 4) : service worker minimal, version __APP_VERSION_N__.
// Il ne garde rien en cache : chaque ouverture lit la dernière version de l'app et du Sheet.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// Version 25 : notifications envoyées par le script Google, {titre, texte, hash, tag}. Toujours en afficher une : un téléphone retire son
// autorisation à une app qui reçoit sans rien montrer. tag : la suivante du même décor remplace la précédente.
self.addEventListener('push', e => {
  let m = {}; try { m = (e.data && e.data.json()) || {}; } catch (x) {}
  const o = { body: m.texte || (m.titre ? '' : 'Ouvre l’app pour voir ce qui a changé.'), icon: 'icons/icon-192.png', data: { hash: m.hash || '' } };
  if (m.tag) Object.assign(o, { tag: m.tag, renotify: true });
  e.waitUntil(self.registration.showNotification(m.titre || 'Du nouveau dans le dépouillement', o));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.hash) || '';
  e.waitUntil((async () => {
    const app = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.indexOf(self.registration.scope) === 0);
    if (app) { app.postMessage({ quoi: 'ouvrir', hash }); try { return await app.focus(); } catch (x) {} }
    return self.clients.openWindow(self.registration.scope + (hash ? '#' + hash : ''));
  })());
});
