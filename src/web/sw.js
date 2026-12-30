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
  // version 26 : une fois la notification affichée, le nombre sur l'icône et la confirmation au script
  e.waitUntil(self.registration.showNotification(m.titre || 'Du nouveau dans le dépouillement', o).then(() => Promise.all([pastille(m.n), accuser(m.j)])));
});
// adresse du script : config.js, comme l'app. Sans elle, les notifications s'affichent quand même.
try { self.window = self; self.importScripts('config.js'); } catch (x) {}
async function pastille(n) { try { if (n > 0 && self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(n); } catch (x) {} }
// le script n'apprend que ceci : la notification qui porte ce jeton a été affichée. Pas de réponse à lire ; un second essai si le réseau manque.
async function accuser(jeton) {
  const url = (self.DEP_CONFIG || {}).SCRIPT_URL; if (!jeton || !url) return;
  const envoi = () => self.fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'accuse', jeton }) });
  try { await envoi(); } catch (x) { await new Promise(f => setTimeout(f, 4000)); try { await envoi(); } catch (y) {} }
}
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.hash) || '';
  e.waitUntil((async () => {
    const app = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.indexOf(self.registration.scope) === 0);
    if (app) { app.postMessage({ quoi: 'ouvrir', hash }); try { return await app.focus(); } catch (x) {} }
    return self.clients.openWindow(self.registration.scope + (hash ? '#' + hash : ''));
  })());
});
