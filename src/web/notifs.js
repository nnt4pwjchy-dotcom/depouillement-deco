/* Versions 25 et 26 : ce que l'app fait en dehors de ses écrans.
   - Notifications (Web Push) : chacun les active appareil par appareil ; le script les envoie. Réservées au propriétaire du dépouillement tant
     qu'il ne les a pas ouvertes à l'équipe : pour les autres, rien ne s'affiche (le script répond alors notifs : null).
   - Version 26 : état de chaque appareil, « Dernières alertes », pastille sur l'icône, réactivation au retour sur son compte.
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
  const N = { busy: '', err: '', ok: '', essais: null, vu: '', debut: 0, attente: false };
  const SUIVI = 26, DELAI = 15 * 60000;   // version de l'app et du script qui savent confirmer ; délai du script avant l'e-mail de secours
  const suivi = () => W.scriptN >= SUIVI;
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
  // comptes qui ont activé les notifications sur cet appareil : au retour sur l'un d'eux, elles se réactivent. Gardés sans l'adresse, seulement son empreinte.
  const empreinte = t => { let h = 5381; for (const c of String(t).toLowerCase()) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
  const comptes = () => { try { return JSON.parse(ls.get('pushcomptes') || '{}') || {}; } catch (e) { return {}; } };
  const garderCompte = id => { const c = comptes(), k = empreinte(W.email); if (id) c[k] = id; else delete c[k]; ls.set('pushcomptes', JSON.stringify(c)); };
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
    const j = s.toJSON(), rep = await dire('abonner', { abonnement: { endpoint: j.endpoint, keys: j.keys }, nom: nomAppareil(), v: VERSION, remplace: comptes()[empreinte(W.email)] || (garde() || {}).id || '' });
    garderCompte(rep.appareil);
    ls.set('push', JSON.stringify({ id: rep.appareil, endpoint: j.endpoint, email: W.email }));
  }
  async function faire(quoi, f) {
    if (N.busy) return;
    Object.assign(N, { busy: quoi, err: '', ok: '', essais: quoi === 'essai' ? null : N.essais }); O.rerender();
    try { await f(); } catch (e) { if (!O.refusal(e)) N.err = e.code ? e.message : 'Ce navigateur a refusé : ' + (e && e.message || e); O.log('notifications, ' + quoi + ' : ' + (e && e.message || e)); }
    N.busy = ''; O.rerender();
  }
  const activer = () => faire('activer', async () => {
    N.debut = 0;
    const p = await Notification.requestPermission();   // la question du téléphone n'est posée qu'après ce geste
    if (p !== 'granted') { if (p !== 'denied') N.err = 'Tu n’as pas répondu à la question du navigateur. Recommence, puis choisis « Autoriser ».'; return; }
    await abonner(); N.ok = 'Notifications activées sur cet appareil.';
  });
  async function arreter(id, depart) {
    const g = garde(), moi = !!g && g.id === id;
    if (moi && !depart) garderCompte('');
    if (moi) { try { const s = await (await swPret()).pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch (e) {} ls.del('push'); }
    await dire('desabonner', { id });
  }
  const essayer = () => faire('essai', async () => { const rep = await dire('essai'); N.essais = rep.essais; N.debut = rep.debut || 0; N.attente = !!N.debut; if (N.attente) relireEssai(N.debut); });
  const recuEssai = x => { const a = N.debut && (etat() || { appareils: [] }).appareils.find(y => y.id === x.id); return !!a && a.recu >= N.debut; };
  // l'appareil confirme en général en quelques secondes : l'écran se met à jour, puis conclut au bout de 25 secondes
  async function relireEssai(debut) {
    for (const s of [3, 7, 15]) {
      await new Promise(f => setTimeout(f, s * 1000)); if (N.debut !== debut || !W.email) return;
      try { await dire('lire'); } catch (e) { break; }
      if (N.essais && N.essais.every(x => !x.ok || recuEssai(x))) break;
      rendreCarte();
    }
    if (N.debut === debut) { N.attente = false; rendreCarte(); }
  }
  const rendreCarte = () => { if (document.getElementById('nfCard')) O.rerender(); };
  // à l'ouverture : l'appareil a changé d'adresse d'envoi, ou le script l'a oublié : il se réabonne sans rien demander
  async function verifier() {
    const retour = comptes()[empreinte(W.email)];
    if (N.vu === W.email || !W.email || !NOTIFICATIONS || !etat() || !(garde() || retour) || !possible() || Notification.permission !== 'granted') return;
    N.vu = W.email;
    try {
      const s = await (await swPret()).pushManager.getSubscription(), g = garde();
      if (!s || !g || s.endpoint !== g.endpoint || !ici() || (suivi() && (etat().appareils.find(a => a.id === g.id) || {}).v !== VERSION)) {
        await abonner(); O.log('notifications : appareil réabonné'); rendreCarte();
        if (!g) W.toast('✓ <b>Notifications réactivées</b> sur cet appareil');
      }
    } catch (e) { O.log('notifications : ' + (e && e.message || e)); }
  }
  // déconnexion : cet appareil ne reçoit plus rien pour ce compte
  W.notifsDepart = async () => { const g = garde(); if (g) { try { await arreter(g.id, true); } catch (e) { O.log('notifications : ' + e.message); } } N.vu = ''; N.lu = 0; AL.liste = null; effacerPastille(); };

  // app ouverte : la pastille s'efface ici, et le compte repart de zéro pour les prochaines alertes
  const effacerPastille = () => { try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } catch (e) {} };
  async function lues() {
    if (document.hidden || !NOTIFICATIONS) return;
    effacerPastille();
    const E = etat(); if (!E || !suivi() || !W.jeton || !E.nonLues && !(ici() && Date.now() - N.lu > 60000)) return;
    N.lu = Date.now(); if (E.nonLues) AL.depuis = E.vu;
    try { await dire('vu'); } catch (e) { O.log('notifications : ' + (e && e.message || e)); }
  }
  W.notifsLues = () => auCalme(async () => { if (!N.lu) N.lu = Date.now(); await verifier(); await lues(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && W.etape.connexion) lues(); });

  // ---------- « Dernières alertes » ----------
  const AL = { liste: null, busy: false, err: '', lu: 0, depuis: null };
  W.alertesDispo = () => NOTIFICATIONS && suivi() && !!etat();
  async function chargerAlertes(force) {
    if (AL.busy || !W.jeton || (!force && AL.liste && Date.now() - AL.lu < 20000)) return;
    AL.busy = true; AL.err = '';
    try { AL.liste = (await dire('alertes')).alertes; } catch (e) { if (!O.refusal(e)) AL.err = e.message; }
    AL.lu = Date.now(); AL.busy = false; if (W.app.view() === 'alertes') W.app.render();
  }
  const heure = t => { const d = new Date(t), h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', ' + h; };
  const envoiHTML = (x, le) => { const mail = /^e-mail/.test(x.par), ok = mail ? x.reponse === 'envoyé' : !!x.recu;
    return `<span class="alenvoi${ok ? ' ok' : ''}">${esc(x.par)} : ${mail ? esc(x.reponse) : x.recu ? 'reçue · ' + esc(heure(x.recu)) : /^acceptée/.test(x.reponse) ? (Date.now() - new Date(le) < DELAI ? 'envoyée, pas encore confirmée' : 'pas de confirmation') : esc(x.reponse)}</span>`; };
  W.alertesHTML = function () {
    const head = `<div class="view-title"><h1>Dernières alertes</h1><span class="vtbtns">${W.alertesDispo() ? O.rafraichir('nfAlertes', AL.busy) : ''}<a class="btn small" href="#projet">‹ Projet</a></span></div>`;
    if (!W.alertesDispo()) return head + '<div class="empty"><h2>Pas encore disponible</h2><p>Les notifications ne sont pas ouvertes pour ton compte.</p></div>';
    if (!AL.busy && !AL.err && Date.now() - AL.lu > 20000) setTimeout(() => chargerAlertes(false), 0);
    if (!AL.liste) return head + `<div class="empty"><h2>${AL.err ? 'Alertes indisponibles' : 'Lecture des alertes…'}</h2>${AL.err ? `<p>${esc(AL.err)}</p><div class="tips"><button class="btn" type="button" data-act="nfAlertes">Réessayer</button></div>` : ''}</div>`;
    if (!AL.liste.length) return head + '<div class="empty"><h2>Aucune alerte pour l’instant</h2><p>Les prochaines notifications resteront ici, même effacées du téléphone.</p></div>';
    return head + (AL.err ? `<p class="log err" role="alert">${esc(AL.err)}</p>` : '') + `<ul class="alliste">${AL.liste.map(a => { const h = /^[\w-]*$/.test(a.hash) ? a.hash : '', neuf = AL.depuis != null && new Date(a.le) > AL.depuis;
      return `<li><a href="#${h || 'sequences'}"><span class="alhaut"><b>${esc(a.titre)}</b><span class="hint">${esc(heure(a.le))}</span></span>${a.texte ? `<span class="altexte">${esc(a.texte)}</span>` : ''}${neuf ? '<span class="chip">Nouveau</span>' : ''}</a><p class="hint alenvois">${a.envois.map(x => envoiHTML(x, a.le)).join('')}</p></li>`; }).join('')}</ul>`;
  };
  // sous le nom d'un appareil : la dernière réception, ou ce qui ne va pas
  function etatAppareil(a) {
    if (!suivi()) return '';
    const t = (cls, x) => `<span class="nfetat ${cls}">${x}</span>`;
    if (a.refus) return t('ko', `⚠ Dernier envoi refusé (${esc(heure(a.envoye))}). Désactive puis réactive les notifications sur cet appareil.`);
    if (a.v < SUIVI) return t('', 'Ouvre l’app sur cet appareil pour suivre ce qu’il reçoit.');
    const derniere = a.recu ? 'Dernière notification reçue : ' + esc(heure(a.recu)) + '.' : '';
    if (a.envoye > a.recu && Date.now() - a.envoye > DELAI) return t('ko', `⚠ Dernier envoi pas confirmé (${esc(heure(a.envoye))}). ${derniere || 'Cet appareil n’a encore rien confirmé.'}`);
    return t('', derniere || (a.envoye ? 'Envoi en cours de confirmation.' : 'Rien reçu pour l’instant.'));
  }

  const CODES = { 401: 'signature refusée', 403: 'signature refusée', 404: 'cet appareil n’accepte plus les notifications', 410: 'cet appareil n’accepte plus les notifications', 413: 'message trop long', 429: 'trop d’envois, réessaie plus tard', 0: 'Google n’a pas pu l’envoyer' };
  const essaiHTML = x => `<li class="${!x.ok ? 'ko' : N.debut && !N.attente && !recuEssai(x) ? 'doute' : 'ok'}"><b>${esc(x.nom)}</b> : ${x.ok ? (x.sansTexte ? 'envoyée, sans son texte' : 'envoyée') + (!N.debut ? '' : recuEssai(x) ? ' et reçue ✓' : N.attente ? ', en attente de confirmation…' : ', mais pas de confirmation') : 'pas envoyée, ' + (CODES[x.code] || 'refus ' + x.code)}${x.ok && !x.sansTexte ? '' : x.raison ? `<span class="hint">${esc(x.raison)}</span>` : ''}</li>`;
  W.notifsHTML = function () {
    const E = etat(); if (!NOTIFICATIONS || !E || !W.role) return '';
    const g = ici(), dis = N.busy ? ' disabled' : '', autres = E.appareils.filter(a => !g || a.id !== g.id);
    const bloque = possible() && Notification.permission === 'denied';
    let ce;
    if (g && !bloque) ce = `<div class="nfici"><span><b>✓ Activées sur cet appareil</b>${etatAppareil(E.appareils.find(a => a.id === g.id))}</span><button class="btn" type="button" data-act="nfArreter" data-id="${esc(g.id)}"${dis}>Désactiver</button></div>`;
    else if (iPhone && !installee()) ce = `<p><b>Sur ${/iPad/.test(nomAppareil()) ? 'iPad' : 'iPhone'}, l’app doit d’abord être sur l’écran d’accueil.</b></p><ol class="nfpas"><li>Dans Safari, appuie sur Partager.</li><li>Choisis « Sur l’écran d’accueil », puis « Ajouter ».</li><li>Ouvre l’app depuis sa nouvelle icône et reviens ici.</li></ol>`;
    else if (!possible()) ce = '<p>Ce navigateur ne sait pas recevoir de notifications. Tu continues à recevoir les e-mails.</p>';
    else if (bloque) ce = `<p><b>Les notifications de l’app sont bloquées sur cet appareil.</b> ${iPhone ? 'Réglages › Notifications › Dépouillement › Autoriser les notifications.' : 'Autorise-les dans les réglages du site (à gauche de l’adresse de la page), puis reviens ici.'}</p>`;
    else ce = `<button class="btn primary" type="button" data-act="nfActiver" id="nfActiver"${dis}>${N.busy === 'activer' ? 'Activation…' : 'Activer les notifications'}</button>`;
    return `<section class="panel webpanel" id="nfCard"><h2>Mes notifications</h2>
      <p class="hint nfaide">${W.role === 'administrateur' ? 'Une proposition à valider, une note de repérage, un changement sur un décor suivi, une réponse à tes questions.' : 'Un changement sur un décor suivi, une réponse à tes questions, une proposition refusée.'} Une seule par décor, rien entre 21 h et 7 h. Elles remplacent les alertes par e-mail ; le récap reste un e-mail.${suivi() ? ' Si aucun de tes appareils ne confirme une alerte en 15 minutes, elle part aussi par e-mail.' : ''}</p>
      ${ce}
      ${autres.length ? `<ul class="nfliste">${autres.map(a => `<li><span>${esc(a.nom)}${etatAppareil(a)}</span><button class="btn small" type="button" data-act="nfArreter" data-id="${esc(a.id)}" aria-label="Désactiver sur ${esc(a.nom)}"${dis}>Désactiver</button></li>`).join('')}</ul>` : ''}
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
    else if (a === 'nfAlertes') { chargerAlertes(true); W.app.render(); }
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
