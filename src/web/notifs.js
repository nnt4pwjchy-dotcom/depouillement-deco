/* Version 25 : ce que l'app fait en dehors de ses écrans.
   - Notifications (Web Push) : chacun les active appareil par appareil ; le script les envoie. Réservées au propriétaire du dépouillement tant
     qu'il ne les a pas ouvertes à l'équipe : pour les autres, rien ne s'affiche (le script répond alors notifs : null).
   - Bandeau « Nouvelle version disponible » : version.json (quelques octets) est lu une fois l'écran affiché, puis au retour sur l'app. Rien
     n'est rechargé sans le geste de la personne. */
(function () {
  'use strict';
  const NOTIFICATIONS = true;   // false : tout ce qui touche aux notifications disparaît de l'app, chacun garde les e-mails
  const VERSION = +'__APP_VERSION_N__' || 0;
  const W = window.__web, O = W.outils, esc = O.esc, ls = O.ls;

  // ---------- service worker ----------
  let sw = null;
  const swPret = () => (sw = sw || ('serviceWorker' in navigator && window.isSecureContext ? navigator.serviceWorker.register('sw.js?v=' + VERSION).then(() => navigator.serviceWorker.ready).catch(e => { sw = null; throw e; }) : Promise.reject(new Error('pas de service worker'))));
  swPret().catch(() => {});
  // une notification touchée pendant que l'app est ouverte : elle mène à la bonne page, sans fermer une saisie en cours
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    const h = e.data && e.data.quoi === 'ouvrir' ? String(e.data.hash || '') : null; if (h == null || !/^[\w-]*$/.test(h)) return;
    if (document.body.classList.contains('wmodal-open')) W.toast(`Ta saisie en cours est gardée. Termine-la, puis <a href="#${h || 'sequences'}">ouvre la nouveauté</a>.`);
    else if (h) location.hash = '#' + h;
    O.refresh(true);
  });

  // ---------- notifications ----------
  const N = { busy: '', err: '', ok: '', essais: null, vu: false };
  W.notifs = N;
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installee = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const nomAppareil = () => {
    const u = navigator.userAgent, quoi = /iPad/.test(u) || (iPhone && /Macintosh/.test(u)) ? 'iPad' : iPhone ? 'iPhone' : /Android/.test(u) ? 'Téléphone Android' : /Macintosh/.test(u) ? 'Mac' : /Windows/.test(u) ? 'PC Windows' : 'Ordinateur';
    return quoi + (iPhone ? '' : /Edg\//.test(u) ? ' · Edge' : /Firefox\//.test(u) ? ' · Firefox' : /Chrome\//.test(u) ? ' · Chrome' : /Safari\//.test(u) ? ' · Safari' : '');
  };
  // abonnement de cet appareil : {id (celui du script), endpoint, email}
  const garde = () => { try { const o = JSON.parse(ls.get('push') || 'null'); return o && o.email === W.email ? o : null; } catch (e) { return null; } };
  const octets = t => { const b = atob(t.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const etat = () => (W.payload && W.payload.notifs) || null;
  const ici = () => { const g = garde(), e = etat(); return g && e && e.appareils.some(a => a.id === g.id) ? g : null; };
  async function dire(quoi, plus) {
    const rep = await O.call('notifications', Object.assign({ quoi }, plus || {}));
    if (W.payload) { W.payload.notifs = rep.notifs; O.garderCopie(); }
    return rep;
  }
  // abonne cet appareil et le dit au script ; un abonnement fait avec une ancienne clé est refait
  async function abonner() {
    const reg = await swPret(), cle = octets((await dire('lire')).clePublique);
    let s = await reg.pushManager.getSubscription();
    const k = s && s.options && s.options.applicationServerKey ? new Uint8Array(s.options.applicationServerKey) : null;
    if (s && k && k.join() !== cle.join()) { await s.unsubscribe(); s = null; }
    if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
    const j = s.toJSON(), rep = await dire('abonner', { abonnement: { endpoint: j.endpoint, keys: j.keys }, nom: nomAppareil() });
    ls.set('push', JSON.stringify({ id: rep.appareil, endpoint: j.endpoint, email: W.email }));
  }
  async function faire(quoi, f) {
    if (N.busy) return;
    Object.assign(N, { busy: quoi, err: '', ok: '', essais: quoi === 'essai' ? null : N.essais }); O.rerender();
    try { await f(); } catch (e) { if (!O.refusal(e)) N.err = e.code ? e.message : 'Ce navigateur a refusé : ' + (e && e.message || e); O.log('notifications, ' + quoi + ' : ' + (e && e.message || e)); }
    N.busy = ''; O.rerender();
  }
  const activer = () => faire('activer', async () => {
    const p = await Notification.requestPermission();   // la question du téléphone n'est posée qu'après ce geste
    if (p !== 'granted') { if (p !== 'denied') N.err = 'Tu n’as pas répondu à la question du navigateur. Recommence, puis choisis « Autoriser ».'; return; }
    await abonner(); N.ok = 'Notifications activées sur cet appareil.';
  });
  async function arreter(id) {
    const g = garde(), moi = !!g && g.id === id;
    if (moi) { try { const s = await (await swPret()).pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch (e) {} ls.del('push'); }
    await dire('desabonner', { id });
  }
  const essayer = () => faire('essai', async () => { const rep = await dire('essai'); N.essais = rep.essais; });
  // à l'ouverture : l'appareil a changé d'adresse d'envoi, ou le script l'a oublié : il se réabonne sans rien demander
  async function verifier() {
    if (N.vu || !NOTIFICATIONS || !etat() || !garde() || !possible() || Notification.permission !== 'granted') return;
    N.vu = true;
    try {
      const s = await (await swPret()).pushManager.getSubscription(), g = garde();
      if (!s || !g || s.endpoint !== g.endpoint || !ici()) { await abonner(); O.log('notifications : appareil réabonné'); }
    } catch (e) { O.log('notifications : ' + (e && e.message || e)); }
  }
  // déconnexion : cet appareil ne reçoit plus rien pour ce compte
  W.notifsDepart = async () => { const g = garde(); if (g) { try { await arreter(g.id); } catch (e) { O.log('notifications : ' + e.message); } } };

  const CODES = { 401: 'signature refusée', 403: 'signature refusée', 404: 'cet appareil n’accepte plus les notifications', 410: 'cet appareil n’accepte plus les notifications', 413: 'message trop long', 429: 'trop d’envois, réessaie plus tard', 0: 'Google n’a pas pu l’envoyer' };
  const essaiHTML = x => `<li class="${x.ok ? 'ok' : 'ko'}"><b>${esc(x.nom)}</b> : ${x.ok ? (x.sansTexte ? 'envoyée, sans son texte' : 'envoyée') : 'pas envoyée, ' + (CODES[x.code] || 'refus ' + x.code)}${x.ok && !x.sansTexte ? '' : x.raison ? `<span class="hint">${esc(x.raison)}</span>` : ''}</li>`;
  W.notifsHTML = function () {
    const E = etat(); if (!NOTIFICATIONS || !E || !W.role) return '';
    const g = ici(), dis = N.busy ? ' disabled' : '', autres = E.appareils.filter(a => !g || a.id !== g.id);
    const bloque = possible() && Notification.permission === 'denied';
    let ce;
    if (g && !bloque) ce = `<div class="nfici"><span><b>✓ Activées sur cet appareil</b></span><button class="btn" type="button" data-act="nfArreter" data-id="${esc(g.id)}"${dis}>Désactiver</button></div>`;
    else if (iPhone && !installee()) ce = `<p><b>Sur ${/iPad/.test(nomAppareil()) ? 'iPad' : 'iPhone'}, l’app doit d’abord être sur l’écran d’accueil.</b></p><ol class="nfpas"><li>Dans Safari, appuie sur Partager.</li><li>Choisis « Sur l’écran d’accueil », puis « Ajouter ».</li><li>Ouvre l’app depuis sa nouvelle icône et reviens ici.</li></ol>`;
    else if (!possible()) ce = '<p>Ce navigateur ne sait pas recevoir de notifications. Tu continues à recevoir les e-mails.</p>';
    else if (bloque) ce = `<p><b>Les notifications de l’app sont bloquées sur cet appareil.</b> ${iPhone ? 'Réglages › Notifications › Dépouillement › Autoriser les notifications.' : 'Autorise-les dans les réglages du site (à gauche de l’adresse de la page), puis reviens ici.'}</p>`;
    else ce = `<button class="btn primary" type="button" data-act="nfActiver" id="nfActiver"${dis}>${N.busy === 'activer' ? 'Activation…' : 'Activer les notifications'}</button>`;
    return `<section class="panel webpanel" id="nfCard"><h2>Mes notifications</h2>
      <p class="hint nfaide">${W.role === 'administrateur' ? 'Une proposition à valider, un changement sur un décor suivi, une réponse à tes questions.' : 'Un changement sur un décor suivi, une réponse à tes questions, une proposition refusée.'} Une seule par décor, rien entre 21 h et 7 h. Elles remplacent les alertes par e-mail ; le récap reste un e-mail.</p>
      ${ce}
      ${autres.length ? `<ul class="nfliste">${autres.map(a => `<li><span>${esc(a.nom)}</span><button class="btn small" type="button" data-act="nfArreter" data-id="${esc(a.id)}" aria-label="Désactiver sur ${esc(a.nom)}"${dis}>Désactiver</button></li>`).join('')}</ul>` : ''}
      ${E.appareils.length ? `<div class="row"><button class="btn" type="button" data-act="nfEssai" id="nfEssai"${dis}>${N.busy === 'essai' ? 'Envoi…' : 'Envoyer un essai'}</button></div>` : ''}
      ${N.essais ? `<ul class="nfessais" role="status">${N.essais.map(essaiHTML).join('')}</ul>` : ''}
      ${N.ok ? `<p class="log" id="nfOk">${esc(N.ok)}</p>` : ''}${N.err ? `<p class="log err" id="nfErr" role="alert">${esc(N.err)}</p>` : ''}
      ${E.proprietaire ? `<label class="regle"><input type="checkbox" id="nfOuvrir"${E.ouvertes ? ' checked' : ''}${dis}><span><b>Ouvrir les notifications à l’équipe</b><span class="hint">${E.ouvertes ? 'Chacun peut les activer sur ses appareils.' : 'Pour l’instant, toi seul vois cette carte. Fais un essai avant de les ouvrir.'}</span></span></label>` : ''}</section>`;
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="nf"], #majGo, #majTard'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'nfActiver') activer();
    else if (a === 'nfEssai') essayer();
    else if (a === 'nfArreter') faire('arreter', async () => { await arreter(b.dataset.id); N.ok = 'Notifications désactivées sur cet appareil.'; N.essais = null; });
    else if (b.id === 'majGo') mettreAJour(b);
    else if (b.id === 'majTard') { MAJ.tard = MAJ.n; dessinerMaj(); }
  });
  document.addEventListener('change', e => {
    if (e.target.id !== 'nfOuvrir') return;
    const oui = e.target.checked; faire('ouvrir', async () => { await dire('ouvrir', { ouvertes: oui }); O.journalChange(); N.ok = oui ? 'L’équipe peut maintenant activer les notifications.' : 'Les notifications sont de nouveau réservées à ton compte.'; });
  });

  // ---------- « Nouvelle version disponible » ----------
  const MAJ = { n: 0, tard: 0, lu: 0, armed: false };
  W.maj = MAJ;
  async function chercherVersion() {
    if (Date.now() - MAJ.lu < 5 * 60000 || navigator.onLine === false) return;
    MAJ.lu = Date.now();
    try { const r = await fetch('version.json?t=' + MAJ.lu, { cache: 'no-store' }), v = r.ok ? await r.json() : {}; if (+v.n > VERSION) { MAJ.n = +v.n; dessinerMaj(); } } catch (e) {}
  }
  function dessinerMaj(texte) {
    let el = document.getElementById('majBar');
    if (!MAJ.n || MAJ.tard === MAJ.n) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'majBar'; el.className = 'majbar'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Mise à jour'); document.body.appendChild(el); W.annoncer('Nouvelle version disponible'); }
    el.innerHTML = `<span>${texte || '<b>Nouvelle version disponible</b>'}</span><span class="majb"><button class="btn" type="button" id="majTard">Plus tard</button><button class="btn primary" type="button" id="majGo">${MAJ.armed ? 'Mettre à jour quand même' : 'Mettre à jour'}</button></span>`;
  }
  // les textes tapés dans une fenêtre sont gardés sur l'appareil et rouverts après ; le reste (correction, réglages, import) est signalé avant
  async function mettreAJour(b) {
    if (!MAJ.armed && W.saisieOuverte()) { MAJ.armed = true; return dessinerMaj('<b>Une saisie n’est pas enregistrée sur cette page.</b> Enregistre-la d’abord.'); }
    b.disabled = true; b.textContent = 'Mise à jour…';
    await O.attendre();   // fin des écritures en cours
    O.garderSaisies();
    try { const r = await fetch(location.pathname, { cache: 'reload' }); if (!r.ok) throw 0; }
    catch (e) { return dessinerMaj('Pas de connexion internet. Réessaie dans un instant.'); }
    location.reload();
  }
  // après l'affichage, quand le navigateur n'a rien de mieux à faire ; jamais avant
  const auCalme = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 8000 }) : setTimeout(f, 3000));
  let attente = 0;
  const demarrer = () => { if (W.isReady && W.isReady() && W.etape.connexion) auCalme(() => { chercherVersion(); verifier(); }); else if (++attente < 60) setTimeout(demarrer, 2000); else chercherVersion(); };
  addEventListener('load', () => setTimeout(demarrer, 1500));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) auCalme(chercherVersion); });
  setInterval(() => { if (!document.hidden) chercherVersion(); }, 30 * 60000);
})();
