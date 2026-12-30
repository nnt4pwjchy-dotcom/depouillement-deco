/* App web (jalons 1 à 3) : remplace la base de claude.ai par le Google Sheet du projet, lu par le script Google.
   - Connexion Google par redirection, jeton vérifié par le script ; le script renvoie ensuite un laissez-passer de 30 jours.
   - Affiche tout de suite la dernière copie gardée sur l'appareil, puis relit le dépouillement en arrière-plan.
   - Scénarios : PDF du dossier SCENARIOS, lus une fois (pdf.js) ; le résultat est gardé sur l'appareil et,
     quand un administrateur fait la lecture, dans le dossier CACHE du Drive pour toute l'équipe.
   - Jalon 2 : droits par rôle envoyés par le script (le script les vérifie aussi à chaque appel) ;
     écran « Personnes » (#personnes) pour les administrateurs : ajouter, changer de rôle, retirer.
   - Jalon 3 : propositions depuis la page séquence (✎), écrans Propositions (#propositions) et Journal (#journal),
     photos du dépouillement (dossier VERSIONS) comparées avec la version lue.
   - Jalon 4 : un seul bouton « Modifier » par séquence (tous les champs d'un coup, un seul appel au script),
     DATE TOURNAGE non modifiable, questions (onglet QUESTIONS, fenêtres Poser / Répondre), fiches décors et
     remarques écrites dans le dépouillement, FDS du dossier FDS (dépôt par un admin), carte « Informations du projet »
     modifiable (admin), chargement en étapes, app installable.
   - Jalon 4b : Excel (télécharger, réimporter → propositions), crayon du tableau « Demander une modification »,
     suggestions et alerte « nom proche », demande d'accès, « Mes e-mails », fiches d'intervention, annulation des
     fiches décors et des questions depuis le journal, plus aucune estimation.
   - Retours du 07/12/2026 : connexion par redirection seule + laissez-passer de 30 jours émis par le script ; messages dans
     un encart en bas à droite ; un seul crayon dans le tableau (choix séquence puis colonne) ; « Modifier » en fenêtre ;
     motif retiré ; colonnes QUESTIONS au même niveau que l'onglet QUESTIONS ; onglet « Propositions (N) » (admins),
     Historique (ex-Journal) réservé aux admins ; plan de tournage replié ; cellules fusionnées dans l'Excel ; bulle retirée.
   - Version 18 : une écriture porte une clé (réponse perdue = même demande renvoyée, jamais faite deux fois) ; pannes dites en
     français avec « Réessayer » ; saisie gardée pendant une relecture ; fenêtres avec titre annoncé, Tab, Échap et « Abandonner
     la saisie ? » ; copie de l'appareil effacée à la déconnexion ; historique complet ; fiches et questions détachées ;
     colonnes créées à l'import ; plan de travail et écran Tournage (src/web/tournage.js) ; versions dans l'en-tête.
   Rien n'est deviné : les cellules arrivent telles qu'affichées dans le dépouillement. */
(function () {
  'use strict';
  const C = window.DEP_CONFIG || {};
  const APPV = '__APP_VERSION_N__';
  const SCRIPT_MIN = 20;   // version du script Google dont cette app a besoin (un script plus ancien est signalé aux administrateurs)
  const SCRIPT_REPONSES = 24;   // à partir de ce script : répondre aux questions écrites dans le dépouillement
  const SCRIPT_SUIVI = 26;   // à partir de ce script : notifications confirmées, dernières alertes
  const SCRIPT_MAILS = 25;   // à partir de ce script : chef déco, mail de refus d'accès, onglet Questions réglable, notifications
  const SCRIPT_REPERAGE = 23;   // à partir de ce script : notes de repérage, dossiers réglables, tableau de consultation (avant, l'app ne les montre pas)
  // à changer quand la lecture des PDF change (parser.js) : les scénarios sont alors relus
  const LECTURE_V = 'lecture-2';
  const P = window.DepParser;
  // FDS et PDT : version du lecteur (src/fds.js, src/pdt.js) ; une lecture gardée par une version d'avant est refaite
  const LECTEUR = { fds: window.FDS.LECTEUR, pdt: window.PDT.LECTEUR };
  const RESERVED = { 'TITRE': 'title', 'EPISODES': 'episodes', "NOMBRE D'EPISODES": 'nbEpisodes', 'FILIGRANE': 'filigrane', 'DOSSIER SCENARIOS': 'dossier',
    // réglages du script (jalon 3) : pas des informations du projet
    'LIMITE ENVOIS PAR JOUR': 'limite', 'ALERTE A CHAQUE PROPOSITION': 'alerte', 'ADRESSE APP': 'adresse', 'DOSSIER FDS': 'dossierFds',
    'DOSSIER FICHES INTERVENTION': 'dossierFiches', 'DOSSIER PROJET': 'dossierProjet', 'DOSSIER PDT': 'dossierPdt', 'VERSION DEPOUILLEMENT': 'versionDep', 'ONGLET QUESTIONS': 'questions' };
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k) { try { return localStorage.getItem('dep-web:' + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('dep-web:' + k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem('dep-web:' + k); } catch (e) {} } };
  const W = { jeton: null, email: '', role: '', droits: [], payload: null, scen: {}, scenErr: {}, scenBusy: '', lastFetch: 0, fetching: false, msg: '', msgKind: '', refused: null,
    premiere: false, panne: '', scriptVieux: false, etape: { connexion: false, pret: false }, etapeScen: null,
    diag: { app: 'v' + APPV, navigateur: navigator.userAgent, evenements: [] } };
  const log = t => { W.diag.evenements.push(new Date().toLocaleTimeString('fr-FR') + ' ' + t); if (W.diag.evenements.length > 60) W.diag.evenements.shift(); };
  window.__web = W;
  // droits du rôle (liste envoyée par le script) : l'app n'affiche que les boutons permis
  W.peut = d => (W.droits || []).indexOf(d) >= 0;
  const ROLE_LAB = { administrateur: 'Administrateur', contributeur: 'Contributeur' };
  function setWho(rep) {
    const avant = W.role + '|' + (W.droits || []).join();
    W.role = rep.role || ''; W.email = rep.email || W.email; W.droits = rep.droits || [];
    ls.set('who', JSON.stringify({ email: W.email, role: W.role, droits: W.droits }));
    return avant !== W.role + '|' + W.droits.join();
  }

  // ---------- stockage sur l'appareil (IndexedDB, sinon mémoire) ----------
  let idb = null; const mem = {};
  const dbReady = new Promise(res => {
    try {
      const r = indexedDB.open('depouillement-deco-web', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { idb = r.result; res(); }; r.onerror = () => res();
    } catch (e) { res(); }
  });
  function kv(kind, k, v) {
    if (!idb) { if (kind === 'get') return Promise.resolve(mem[k]); if (kind === 'put') mem[k] = v; else if (kind === 'clear') Object.keys(mem).forEach(x => delete mem[x]); else delete mem[k]; return Promise.resolve(); }
    return new Promise((res, rej) => {
      const tx = idb.transaction('kv', kind === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('kv');
      const r = kind === 'get' ? st.get(k) : kind === 'put' ? st.put(v, k) : kind === 'clear' ? st.clear() : st.delete(k);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  const get = async k => { await dbReady; try { return await kv('get', k); } catch (e) { return undefined; } };
  const put = async (k, v) => { await dbReady; try { await kv('put', k, v); } catch (e) {} };

  // ---------- jeton de connexion ----------
  function claims(t) {
    try { const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); } catch (e) { return {}; }
  }
  function setJeton(t, how) {
    const c = claims(t);
    W.jeton = t; W.email = (c.email || '').toLowerCase();
    ls.set('jeton', JSON.stringify({ t, exp: c.exp || 0 }));
    log('connecté (' + how + ') : ' + W.email);
    hideLogin();
    refresh(true);
  }
  W.setJeton = setJeton;
  // retours du 07/12/2026 : après une connexion Google, le script renvoie un laissez-passer de 30 jours (« S1.… ») ;
  // l'app le garde et s'en sert à la place du jeton Google (qui expire au bout d'une heure)
  function garderSession(t) {
    if (!t || t === W.jeton) return;
    W.jeton = t; ls.set('jeton', JSON.stringify({ t, exp: claims(t).exp || 0 }));
    log('connexion gardée 30 jours');
  }
  function savedJeton() {
    try { const o = JSON.parse(ls.get('jeton') || 'null'); if (o && o.t && o.exp * 1000 > Date.now() + 60000) return o.t; } catch (e) {}
    return null;
  }
  function dropJeton() { W.jeton = null; ls.del('jeton'); }
  // retour de la redirection Google (#id_token=…), avant que l'app ne lise l'adresse
  (function retour() {
    const h = location.hash;
    if (h.indexOf('id_token=') < 0 && h.indexOf('error=') < 0) return;
    const p = {}; h.slice(1).split('&').forEach(kv => { const i = kv.indexOf('='); p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
    let attendu = null, ret = '';
    try { attendu = sessionStorage.getItem('dep-nonce'); ret = sessionStorage.getItem('dep-retour') || ''; sessionStorage.removeItem('dep-nonce'); sessionStorage.removeItem('dep-retour'); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.search + ret);
    if (p.error) { W.msg = 'Connexion annulée ou refusée par Google (' + p.error + ').'; W.msgKind = 'ko'; log('redirection : ' + p.error); return; }
    if (!attendu || claims(p.id_token).nonce !== attendu) { W.msg = 'Connexion refusée : contrôle de sécurité échoué, recommence.'; W.msgKind = 'ko'; log('redirection : nonce'); return; }
    W.jeton = p.id_token; W.email = (claims(p.id_token).email || '').toLowerCase();
    ls.set('jeton', JSON.stringify({ t: p.id_token, exp: claims(p.id_token).exp || 0 }));
    log('connecté (redirection) : ' + W.email);
  })();
  if (!W.jeton) W.jeton = savedJeton();
  if (W.jeton) W.email = (claims(W.jeton).email || '').toLowerCase();
  function redirection() {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    const nonce = Array.from(a, x => ('0' + x.toString(16)).slice(-2)).join('');
    try { sessionStorage.setItem('dep-nonce', nonce); sessionStorage.setItem('dep-retour', location.hash.indexOf('id_token') < 0 ? location.hash : ''); } catch (e) {}
    const q = { client_id: C.CLIENT_ID, redirect_uri: location.origin + location.pathname, response_type: 'id_token', scope: 'openid email', nonce, prompt: 'select_account' };
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + Object.keys(q).map(k => k + '=' + encodeURIComponent(q[k])).join('&');
  }
  // retours du 07/12/2026 : la connexion par redirection est la seule (plus de fenêtre Google ni de bibliothèque Google)

  // ---------- connexion et demande d'accès ----------
  // version 21 (maquette validée par Corentin le 24/12/2026) : trois écrans, une seule action principale chacun.
  // connexion : le bouton Google ; acces : compte absent de la liste, il peut demander l'accès ; envoyee : sa demande attend un administrateur
  const DEM = { jeton: null, email: '', date: '', message: '', busy: false };   // jeton gardé à part, seulement pour envoyer la demande
  W.dem = DEM;
  const dateLongue = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  const ECRANS = {
    connexion: () => `<h2 id="wlTitle">Dépouillement déco</h2>
      <p class="hint">Connecte-toi avec ton compte Google. L’app ne demande que ton adresse e-mail, et garde la connexion 30 jours sur cet appareil.</p>
      <button class="btn primary" type="button" id="wlRedir">Se connecter avec Google</button><p class="err" id="wlErr" role="alert"></p>`,
    acces: () => `<h2 id="wlTitle" tabindex="-1">Tu n’as pas encore accès</h2>
      <p>L’adresse <b>${esc(DEM.email)}</b> n’est pas dans la liste du projet. Un administrateur peut t’ouvrir l’accès.</p>
      <label class="pl"><span class="label">Message (facultatif)</span><textarea id="wlDemMsg" rows="2" maxlength="500" placeholder="Ex. : je rejoins l’équipe accessoires">${esc(DEM.message)}</textarea></label>
      <button class="btn primary" type="button" id="wlDemSend">Demander l’accès</button><p class="err" id="wlErr" role="alert"></p>
      <button class="wlautre" type="button" id="wlAutre">Utiliser un autre compte Google</button>`,
    envoyee: () => `<h2 id="wlTitle" tabindex="-1">Demande envoyée</h2>
      <p>${dateLongue(DEM.date) ? 'Le ' + dateLongue(DEM.date) + ', pour' : 'Pour'} l’adresse <b>${esc(DEM.email)}</b>.</p>
      <p>Un administrateur du projet doit l’accepter. Tu recevras alors un e-mail avec le lien de l’app. Tu peux fermer cette page.</p>
      <button class="wlautre" type="button" id="wlAutre">Utiliser un autre compte Google</button>`,
  };
  function showLogin(msg) {
    let box = document.getElementById('webLogin');
    if (!box) {
      box = document.createElement('div'); box.id = 'webLogin'; box.className = 'lock';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'wlTitle');
      box.innerHTML = '<form onsubmit="return false"></form>';
      document.body.appendChild(box);
      box.addEventListener('click', e => { if (e.target.closest('#wlRedir, #wlAutre')) redirection(); else if (e.target.closest('#wlDemSend')) envoyerDemande(); });
      box.addEventListener('input', e => { if (e.target.id === 'wlDemMsg') DEM.message = e.target.value; });
    }
    // la page appelle showLogin à chaque retour sur l'onglet : un écran déjà affiché n'est pas refait (texte tapé, place du curseur)
    const ecran = DEM.date ? 'envoyee' : DEM.jeton ? 'acces' : 'connexion', change = box.dataset.ecran !== ecran;
    if (change) { box.dataset.ecran = ecran; box.firstChild.innerHTML = ECRANS[ecran](); }
    if (change || box.hidden || !box.contains(document.activeElement)) setTimeout(() => { const x = box.querySelector('#wlRedir, #wlTitle[tabindex]'); if (x) x.focus(); }, 0);
    box.hidden = false; fond(true);
    dire(msg);
  }
  function dire(msg) { const el = document.getElementById('wlErr'); if (el) el.textContent = msg || ''; }
  function oublierDemande() { Object.assign(DEM, { jeton: null, email: '', date: '', message: '' }); }
  function hideLogin() { const b = document.getElementById('webLogin'); if (b && !b.hidden) { b.hidden = true; b.dataset.ecran = ''; fond(false); } oublierDemande(); }
  // la page derrière la connexion ou une fenêtre n'est atteignable ni au clavier ni au lecteur d'écran
  function fond(inerte) { document.querySelectorAll('header.top, #main, #appVer').forEach(x => { x.inert = inerte; }); }

  async function envoyerDemande() {
    if (DEM.busy || !DEM.jeton) return;
    const bouton = document.getElementById('wlDemSend'), zone = document.getElementById('wlDemMsg');
    const occupe = oui => { DEM.busy = bouton.disabled = zone.disabled = oui; bouton.textContent = oui ? 'Envoi…' : 'Demander l’accès'; };
    occupe(true); dire('');
    try {
      const rep = await envoyerAuScript(JSON.stringify({ action: 'demanderAcces', idToken: DEM.jeton, message: DEM.message }), 60000);
      log('demanderAcces : ' + (rep.ok ? 'OK' : rep.code));
      occupe(false);
      if (rep.ok || rep.demande) { DEM.date = rep.demande || new Date().toISOString(); showLogin(''); }
      else if (rep.code === 'ACTION_INCONNUE') setJeton(DEM.jeton, 'accès ouvert entre-temps');   // cette adresse vient d'être ajoutée à la liste
      else if (/^JETON_|^NON_CONNECTE$/.test(rep.code)) { oublierDemande(); showLogin('La connexion a expiré. Reconnecte-toi, puis demande l’accès.'); }
      else { dire(rep.message || rep.code); bouton.focus(); }
    } catch (e) { occupe(false); dire(e.message + ' Réessaie dans un instant.'); bouton.focus(); }
  }

  // ---------- appels au script ----------
  // Version 18. Une panne est dite en français ; le détail technique reste dans le diagnostic. Une lecture sans réponse est redemandée
  // une fois. Une écriture porte une clé tirée au hasard : si la réponse de Google se perd, la même demande repart avec la même clé et
  // le script rend la réponse déjà préparée, rien n'est écrit deux fois. EN_COURS : Google travaille encore (long import), on redemande.
  const ECRITURES = new Set(['ajouterPersonne', 'modifierPersonne', 'retirerPersonne', 'accepterAcces', 'refuserAcces', 'proposer', 'proposerLot',
    'retirerProposition', 'decider', 'deciderLot', 'annuler', 'poserQuestion', 'repondreQuestion', 'ficheDecor', 'remarque',
    'modifierInfos', 'mesEmails', 'deposerFds', 'deposerPdt', 'appliquerPdt', 'garderPdt', 'importer', 'envoyerTableau', 'importerTableau',
    'annulerImport', 'rattacherFiche', 'rattacherQuestion', 'noterVersions', 'remplacerDepouillement', 'renumeroter', 'reprendreCouleurs',
    'envoyerNote', 'envoyerPhotoReperage', 'rangerPassage', 'laisserDeCote', 'terminerNote', 'retirerIntention', 'remettreIntentions', 'rattacherIntention',
    'reglerDossiers', 'creerConsultation', 'majConsultation', 'reglerMenu']);
  const AVEC_FICHIER = new Set(['scenarioPdf', 'scenarioLu', 'fdsPdf', 'fdsLues', 'pdtPdf', 'pdtLus', 'ficheInterventionPdf', 'lireDrive', 'tableauImport', 'photo']);
  const ATTENTE_MAX = 390000;    // Google arrête une opération au bout de 6 minutes
  const enSuspens = new Map();   // écritures restées sans réponse : contenu → clé, reprise si la personne recommence à l'identique
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const hasard = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), x => ('0' + x.toString(16)).slice(-2)).join('');
  function panne(code, message, detail) { const e = new Error(message); e.code = code; e.detail = detail || ''; return e; }
  async function envoyerAuScript(corps, delai) {
    const arret = window.AbortController ? new AbortController() : null, minuteur = arret && setTimeout(() => arret.abort(), delai);
    let r, t;
    try {
      r = await fetch(C.SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: corps, redirect: 'follow', signal: arret ? arret.signal : undefined });
      t = await r.text();
    } catch (e) {
      throw navigator.onLine === false ? panne('HORS_LIGNE', 'Pas de connexion internet.', e.message) : panne('SANS_REPONSE', 'Le script Google ne répond pas.', e.message);
    } finally { clearTimeout(minuteur); }
    try { const rep = JSON.parse(t); if (rep && typeof rep === 'object') return rep; } catch (e) {}
    throw panne('SANS_REPONSE', 'Google a renvoyé une page d’erreur au lieu de répondre.', 'HTTP ' + r.status + ' ' + t.replace(/<(style|script)[\s\S]*?<\/\1>|<[^>]*>/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 120));
  }
  async function demander(action, extra, cleGardee) {
    const ecrit = ECRITURES.has(action), contenu = JSON.stringify([action, extra || {}]), suspens = fnv(contenu) + contenu.length;
    const cle = ecrit ? enSuspens.get(suspens) || cleGardee || hasard() : '';
    const corps = JSON.stringify(Object.assign({ action, idToken: W.jeton }, ecrit ? { cle } : {}, extra || {}));
    // au-delà de ce délai la demande est tenue pour perdue (un fichier a besoin de plus de temps : 50 Ko par seconde au moins)
    const delai = (ecrit ? 55000 : AVEC_FICHIER.has(action) ? 300000 : 75000) + corps.length / 50, debut = Date.now();
    let essais = 0, occupe = 0, partie = enSuspens.has(suspens);
    for (;;) {
      let rep;
      try { rep = await envoyerAuScript(corps, delai); }
      catch (e) {
        if (e.code !== 'HORS_LIGNE') partie = true;
        log(action + ' sans réponse : ' + e.message + (e.detail ? ' (' + e.detail + ')' : ''));
        essais++;
        if (ecrit ? partie && essais < 4 : e.code !== 'HORS_LIGNE' && essais < 2) { await pause(1500 * essais); continue; }
        if (ecrit && partie) {   // rien ne dit si c'est écrit : on relira, et recommencer à l'identique n'écrira pas deux fois
          enSuspens.set(suspens, cle); W.relireApres = true;
          e.message += ' C’est peut-être déjà écrit. Tu peux recommencer : rien ne sera écrit deux fois.';
        } else if (ecrit) e.message += ' Rien n’a été écrit.';
        throw e;
      }
      if (rep.code === 'EN_COURS') {
        partie = true;
        if (Date.now() - debut < ATTENTE_MAX) { await pause(4000); continue; }
        W.relireApres = true;
        throw panne('TROP_LONG', 'Google n’a pas fini au bout de 6 minutes. Regarde l’Historique (Projet) : ce qui a été écrit y est noté et peut être annulé.');
      }
      if (rep.code === 'OCCUPE' && ecrit && ++occupe < 4) { await pause(5000); continue; }
      enSuspens.delete(suspens);
      return rep;
    }
  }
  async function call(action, extra, cle) {
    try { return await appeler(action, extra, cle); }
    finally { if (W.relireApres && !W.ecritures && action !== 'projet') { W.relireApres = false; setTimeout(() => refresh(true), 0); } }
  }
  async function appeler(action, extra, cle) {
    const t0 = performance.now();
    const rep = await demander(action, extra, cle);
    if (rep.session) garderSession(rep.session);
    if (rep.attente && W.payload && action !== 'projet') W.payload.attente = rep.attente;
    log(action + ' : ' + (rep.ok ? 'OK' : rep.code) + (rep.dejaRecue ? ' (déjà reçue)' : '') + ' en ' + Math.round(performance.now() - t0) + ' ms (script ' + rep.dureeScriptMs + ' ms, ' + rep.version + ')' + (rep.detail ? ' · ' + rep.detail : ''));
    W.diag.script = rep.version;
    const v = /^v(\d+)/.exec(rep.version || ''); W.scriptN = v ? +v[1] : 0; W.scriptVieux = !!v && +v[1] < SCRIPT_MIN;
    if (rep.relire) W.relireApres = true;   // réponse retrouvée sans ses longues listes : relecture après
    if (!rep.ok) {
      const e = panne(rep.code, rep.code === 'ACTION_INCONNUE' ? 'Le script Google est plus ancien que l’app. ' + (W.peut('valider') ? 'Publie sa nouvelle version (Gérer les déploiements › Nouvelle version).' : 'Préviens un administrateur.') : rep.message || rep.code, rep.detail);
      e.rep = rep; throw e;
    }
    return rep;
  }
  function refusal(e) {
    if (e.code === 'NON_AUTORISE') {
      // plusieurs lectures partent à la fois : le premier refus a tout effacé et gardé le jeton, les suivants ne changent plus l'écran
      if (DEM.jeton && !W.jeton) return true;
      // personne retirée de la liste : la copie de l'appareil est effacée
      W.refused = W.email; Object.assign(DEM, { jeton: W.jeton, email: (e.rep && e.rep.email) || W.email, date: (e.rep && e.rep.demande) || '' });
      dropJeton(); oublierTout();
      showLogin('');
      return true;
    }
    if (e.code === 'JETON_EXPIRE' || e.code === 'JETON_INVALIDE' || e.code === 'NON_CONNECTE') {
      dropJeton();
      if (W.payload) setMsg('Connexion expirée : reconnecte-toi pour mettre à jour.', 'warn', true);
      else showLogin(e.code === 'JETON_INVALIDE' ? e.message : '');
      return true;
    }
    return false;
  }

  // ---------- lecture du Sheet ----------
  async function refresh(force) {
    if (!C.SCRIPT_URL || !C.CLIENT_ID) { setMsg('Réglages manquants : CLIENT_ID et SCRIPT_URL dans config.js.', 'ko'); return; }
    if (!W.jeton) { if (W.payload) setMsg('Connecte-toi pour mettre à jour.', 'warn', true); else showLogin(W.msg); return; }
    if (W.email) reprendreEnvois();
    if (W.ecritures > 0) { W.relireApres = true; return; }   // écritures en cours : on relira après (sinon l'affichage reviendrait en arrière)
    if (W.fetching || (!force && Date.now() - W.lastFetch < 60000)) return;
    W.fetching = true; W.panne = ''; setMsg(W.payload ? 'Mise à jour depuis le dépouillement…' : 'Lecture du dépouillement…', 'busy');
    if (!W.payload && W.app) W.app.render();
    const n0 = W.nEcritures; let depassee = false;
    try {
      const rep = await call('projet', { connu: W.payload ? W.payload.empreinte : '' });
      // version 18 : une écriture est partie pendant cette lecture, ce qu'elle rapporte est donc dépassé : ignoré, puis relu
      if (W.nEcritures !== n0) { depassee = true; log('lecture dépassée par une écriture : ignorée'); return; }
      const horsEmpreinte = p => JSON.stringify(p ? [p.reperage || null, p.consultation || null, p.reglages || null, p.notifs || null, p.version || ''] : 0), avant = horsEmpreinte(W.payload);
      const autre = setWho(rep); W.lastFetch = Date.now(); W.refused = null; W.etape.connexion = true;
      if (rep.inchange && W.payload) { Object.assign(W.payload, { version: rep.version, lu: rep.lu, maj: rep.maj || W.payload.maj, attente: rep.attente || [], photos: rep.photos || [], reperage: rep.reperage || null, consultation: rep.consultation || null, reglages: rep.reglages || null, notifs: rep.notifs || null }); await garderCopie(); }
      else { W.payload = rep; await garderCopie(); }
      setMsg('', '');
      // droits, notes de repérage et réglages ne sont pas dans l'empreinte : publish() ne redessinerait pas l'écran
      quandLibre(() => { publish(); if ((autre || horsEmpreinte(W.payload) !== avant) && W.app && W.app.seqs().length) W.app.render(); });
      await scenarios();
      W.etape.pret = true; renderMsg();
      chargerFds();
      if (W.notifsLues) W.notifsLues();
    } catch (e) {
      log('échec : ' + (e.code || '') + ' ' + e.message);
      if (!refusal(e)) {
        W.panne = e.message;
        setMsg(W.payload ? e.message + ' Copie de l’appareil du ' + luLabel() + '.' : e.message, 'ko', true, true);
      }
      if (!W.payload) publish();
    } finally {
      W.fetching = false;
      if (depassee) { if (W.ecritures > 0) W.relireApres = true; else refresh(true); }
      else ouvrirAttente();
      const b = document.getElementById('webReloadBtn'); if (b) b.disabled = W.fetching;   // page Projet dessinée pendant la relecture : son bouton restait grisé
    }
  }
  const luLabel = () => W.payload && W.payload.lu ? new Date(W.payload.lu).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '?';

  // ---------- paramètres et projet ----------
  function params() {
    const out = { fields: [] };
    // colonne A = nom du paramètre, B = valeur. Les noms réservés règlent l'app, les autres lignes sont les
    // informations du projet (onglet Projet), dans l'ordre du Sheet.
    for (const l of ((W.payload && W.payload.parametres) || []).slice(1)) {
      const k = String(l[0] || '').trim(), v = String(l[1] == null ? '' : l[1]).trim();
      if (!k) continue;
      const f = P.fold(k).toUpperCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
      if (RESERVED[f]) out[RESERVED[f]] = v;
      else out.fields.push({ label: k, value: v });
    }
    return out;
  }
  // le dépouillement a-t-il des lieux ? (une colonne LIEU entièrement vide compte comme absente, comme dans les filtres)
  const avecLieux = () => { const d = dep(), k = d && d.roles.ville; return !!k && d.rows.some(r => String((r.cells || {})[k] || '').trim()); };
  const nomPlie = s => P.fold(s).replace(/\s+/g, ' ').trim(), cleFiche = (nom, lieu) => (lieu ? nomPlie(lieu) + ' | ' : '') + nomPlie(nom);
  function decorInfo() {
    const rows = (W.payload && W.payload.decors) || [];
    if (!rows.length) return {};
    const h = rows[0].map(x => P.fold(x).toUpperCase().replace(/\s+/g, ' ').trim());
    const ix = n => h.indexOf(n);
    const F = { adresse: 'ADRESSE', contact: 'CONTACT', acces: 'ACCES', parking: 'PARKING', horaires: 'HORAIRES', notes: 'NOTES' };
    const out = {};
    for (const r of rows.slice(1)) {
      const name = r[ix('DECOR')] || '', ville = ix('LIEU') >= 0 ? r[ix('LIEU')] || '' : '';
      if (!String(name).trim()) continue;
      const o = { nom: String(name).trim(), lieu: String(ville).trim() };
      for (const k in F) if (ix(F[k]) >= 0 && String(r[ix(F[k])] || '').trim()) o[k] = String(r[ix(F[k])]).trim();
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(r[ix('MODIFIE LE')] || '');
      if (m) o.updatedAt = new Date(+m[3], +m[2] - 1, +m[1], 12).toISOString();
      if (ix('PAR') >= 0 && r[ix('PAR')]) o.updatedBy = r[ix('PAR')];
      if (ville) out[cleFiche(name, ville)] = o;
      // version 18 : le nom seul ne suffit que pour un décor sans LIEU ; sinon la fiche d'un autre décor du même nom s'afficherait
      if (!ville || !avecLieux()) out[nomPlie(name)] = out[nomPlie(name)] || o;
    }
    return out;
  }

  // ---------- scénarios ----------
  const cleOf = (f, pr) => f.id + '-' + f.maj + '-' + fnv(LECTURE_V + '|' + (pr.filigrane || ''));
  let pdfjsP = null;
  function loadPdf() {
    if (!pdfjsP) pdfjsP = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/pdf.min.js?v=' + APPV;
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js?v=' + APPV, location.href).href; res(); };
      s.onerror = () => { pdfjsP = null; rej(new Error('lecteur PDF indisponible')); };
      document.head.appendChild(s);
    });
    return pdfjsP;
  }
  async function lirePdf(f, pr) {
    W.scenBusy = 'Lecture du scénario ' + f.nom + '…'; renderMsg();
    const rep = await call('scenarioPdf', { id: f.id });
    await loadPdf();
    const bin = atob(rep.base64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const strip = String(pr.filigrane || '').split(/\n+/).map(t => t.trim()).filter(Boolean);
    const parsed = await P.pdfToLines(window.pdfjsLib, u, (p, n) => { W.scenBusy = 'Lecture de ' + f.nom + ' : page ' + p + ' / ' + n; renderMsg(); }, { strip });
    const sc = parsed.lines.length ? P.splitScenes(parsed) : { scenes: [] };
    return { nom: f.nom, numPages: parsed.numPages, removed: parsed.removed || 0, scenes: sc.scenes, diag: sc.scenes.length ? null : P.diagLines(parsed, 150), vide: !parsed.lines.length };
  }
  async function scenarios() {
    const list = (W.payload && W.payload.scenarios && W.payload.scenarios.fichiers) || [];
    const pr = params();
    let changed = false;
    const keep = {};
    W.etapeScen = { fait: 0, total: list.length }; renderMsg();
    for (const f of list) {
      W.etapeScen.fait++;
      const cle = cleOf(f, pr); keep[f.id] = cle;
      if (W.scen[f.id] && W.scen[f.id].cle === cle) continue;
      try {
        let lu = await get('scen:' + cle);
        if (!lu && (f.lus || []).includes(cle)) {
          W.scenBusy = 'Chargement du scénario ' + f.nom + '…'; renderMsg();
          lu = JSON.parse((await call('scenarioLu', { id: f.id, cle })).json);
        }
        if (!lu) {
          lu = await lirePdf(f, pr);
          if (W.role === 'administrateur' && lu.scenes.length) call('enregistrerLecture', { id: f.id, cle, json: JSON.stringify(lu) }).catch(e => log('lecture non gardée sur le Drive : ' + e.message));
        }
        await put('scen:' + cle, lu);
        W.scen[f.id] = Object.assign({ cle, id: f.id, maj: f.maj }, lu); delete W.scenErr[f.id]; changed = true;
      } catch (e) { W.scenErr[f.id] = f.nom + ' : ' + (e.message || e); log('scénario ' + f.nom + ' : ' + e.message); if (refusal(e)) break; }
    }
    for (const id of Object.keys(W.scen)) if (!keep[id]) { delete W.scen[id]; changed = true; }
    W.scenBusy = '';
    ls.set('scen-ids', JSON.stringify(keep));
    renderMsg();
    if (changed) publish();
  }

  // champs d'une fiche décor : nom dans l'app, titre
  const CHAMPS_FICHE = [['adresse', 'Adresse'], ['contact', 'Contact'], ['acces', 'Accès'], ['parking', 'Parking'], ['horaires', 'Horaires'], ['notes', 'Notes']];

  // ---------- assemblage : Sheet + scénarios -> snapshot de l'outil ----------
  // version 15 : épisode écrit dans le nom du PDF (« BRI-EPISODE7 », « EP 7 », « ÉP.07 » ; version 18 : « S03E07 », « E07 ») ; 0 = pas de numéro d'épisode
  const nomNu = nom => P.fold(String(nom || '').replace(/\.[a-z0-9]{2,8}$/i, '')).toUpperCase();
  function epDuNom(nom) {
    const t = nomNu(nom), m = /(?:^|[^A-Z])(?:EPISODES?|EPI|EP)[\s._\-]*0*(\d{1,2})(?!\d)/.exec(t) || /(?:S\d{1,2}[\s._\-]*|^|[^A-Z0-9])E0*(\d{1,2})(?!\d)/.exec(t);
    return m && +m[1] ? +m[1] : 0;
  }
  // version 18 : version écrite dans le nom d'un fichier (« BRI EP2 V4 », « VERSION 12 », et pour un PDT « PDT 3.0 ») ; '' si elle n'y est
  // pas ou si c'est peut-être une date (« PDT 12-01 ») : l'app la demande, elle ne la devine pas
  function versionDuNom(nom, pdt) {
    const t = ' ' + nomNu(nom) + ' ', num = '[\\s._\\-]*0*(\\d{1,3}(?:[.,]\\d{1,2})*[A-Z]?)(?![A-Z0-9]|[-.,/_]\\d)';
    const m = new RegExp('[^A-Z0-9](?:VERSION|VERS|V)' + num).exec(t) || (pdt && new RegExp('[^A-Z](?:PDT|PLAN DE TRAVAIL)' + num).exec(t));
    return m ? m[1].replace(/,/g, '.') : '';
  }
  // ce que la personne tape (« V3.1 », « v 3,1 », « 3.1 ») : le numéro seul
  const versionTapee = t => String(t || '').trim().replace(/^v(?:ersion)?\s*\.?\s*(?=\d)/i, '').replace(/,/g, '.').slice(0, 20);
  W.versionDuNom = versionDuNom; W.versionTapee = versionTapee;
  // règle des épisodes, comme dans l'outil : PARAMETRES › EPISODES, sinon COLONNE s'il y a une colonne ÉPISODE, sinon CENTAINES
  function modeEp(pr, dep) {
    const raw = P.fold(pr.episodes || '').toUpperCase().trim();
    return /^FILM/.test(raw) ? 'FILM' : /^COL/.test(raw) ? 'COLONNE' : /^CENT/.test(raw) ? 'CENTAINES' : dep && dep.roles && dep.roles.episode ? 'COLONNE' : 'CENTAINES';
  }
  // règle des centaines : un numéro de 1 à 99 de l'ép. N (N ≥ 2) devient N01 à N99 (« 12A » de l'ép. 7 → « 712A ») ; le reste ne bouge pas
  function decaler(id, ep) {
    if (!(ep >= 2)) return id;
    const m = /^(\d+)(.*)$/.exec(String(id || ''));
    if (!m || +m[1] >= 100) return id;
    return String(ep * 100 + +m[1]) + m[2];
  }
  W.epDuNom = epDuNom; W.decaler = decaler;
  function epOfPdf(scenes, pr, dep) {
    const mode = P.fold(pr.episodes || '').toUpperCase();
    if (/^FILM/.test(mode)) return 1;
    const byId = {};
    const epCol = dep && dep.roles.episode;
    if (epCol && (/^COL/.test(mode) || !mode)) dep.rows.forEach(r => { const m = /\d+/.exec(r.cells[epCol] || ''); if (m) byId[r.id] = +m[0]; });
    const cnt = {};
    scenes.forEach(x => { const e = byId[x.id] || P.epOf(x.id); cnt[e] = (cnt[e] || 0) + 1; });
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    return best ? +best[0] : 1;
  }
  // depGrid : onglet DEPOUILLEMENT (celui lu dans le Sheet, ou une photo du dossier VERSIONS)
  function snapshot(depGrid) {
    const p = W.payload;
    const pr = params();
    const dep = P.parseSheetGrid(depGrid || p.dep);
    dep.name = 'Google Sheets · ' + ((p.sheet && p.sheet.nom) || 'DEPOUILLEMENT');
    const parts = [], scenes = [];
    const seen = {};
    W.dupes = [];
    const lus = Object.values(W.scen).filter(s => s.scenes && s.scenes.length).sort((a, b) => b.maj - a.maj);
    const mode = modeEp(pr, dep);
    W.epColonneManque = mode === 'COLONNE' && !(dep.roles && dep.roles.episode);
    for (const s of lus) {
      // version 15 : l'épisode écrit dans le nom du fichier passe avant celui déduit des numéros de séquence
      const epNom = mode === 'FILM' ? 0 : epDuNom(s.nom);
      const ep = epNom || epOfPdf(s.scenes, pr, dep);
      if (seen[ep]) { W.dupes.push({ ep, garde: seen[ep], ignore: s.nom }); continue; }
      seen[ep] = s.nom;
      // PDF numéroté à partir de 1 alors que le dépouillement suit la règle des centaines : « 1 » de l'ép. 7 = séquence 701
      const nums = s.scenes.map(x => P.leadNum(x.id)).filter(n => isFinite(n));
      const dec = mode === 'CENTAINES' && epNom >= 2 && nums.length && nums.every(n => n < 100) ? epNom * 100 : 0;
      parts.push({ ep, name: s.nom, cle: s.id + '-' + s.maj, numPages: s.numPages, count: s.scenes.length, removed: s.removed, epNom: !!epNom,
        decalage: dec ? { de: Math.min(...nums), a: Math.max(...nums) } : null });
      // jalon 4b : aucune estimation (durée en huitièmes, personnages repérés dans le PDF) : l'outil ne devine rien
      scenes.push(...s.scenes.map(x => Object.assign({}, x, { ep, eighths: 0, characters: [] }, dec ? { id: decaler(x.id, ep), label: decaler(x.label, ep), numPdf: x.label } : {})));
    }
    parts.sort((a, b) => a.ep - b.ep);
    const scen = parts.length ? { name: parts.map(x => x.name).join(' + '), numPages: parts.reduce((a, x) => a + (x.numPages || 0), 0), scenes, parts } : null;
    return { schema: 1, createdAt: p.lu, note: '', dep, scen, params: { episodes: pr.episodes || '', nbEpisodes: pr.nbEpisodes || '' } };
  }

  // ---------- base « claude.ai » simulée pour l'outil ----------
  let docs = {};
  const subs = new Set();
  let readyRes; const ready = new Promise(r => { readyRes = r; });
  function publish() {
    majOngletProp();
    if (W.payload) {
      const pr = params();
      const asset = W.payload.empreinte + '.' + Object.values(W.scen).map(s => s.cle).sort().join('.') + (W.rev ? '.r' + W.rev : '');
      const names = Object.values(W.scen).map(s => s.nom).sort();
      docs = {
        'meta/project': { title: pr.title || '', fields: pr.fields },
        'meta/current': { versionId: 'sheet', assetId: asset, createdAt: W.payload.lu },
        'versions/sheet': { assetId: asset, createdAt: W.payload.lu, note: 'Lu dans le dépouillement (Google Sheets)', depName: (W.payload.sheet && W.payload.sheet.nom) || '', pdfName: names.join(', ') },
      };
      // photos du dépouillement (les plus récentes d'abord) : « Comparer » montre ce qui a changé depuis
      for (const ph of (W.payload.photos || [])) docs['versions/photo-' + ph.id] = { assetId: 'photo:' + ph.id, createdAt: ph.date, note: 'Photo du dépouillement (dossier VERSIONS)', depName: ph.nom, pdfName: names.join(', ') };
    } else docs = {};
    readyRes();
    subs.forEach(f => { try { f(); } catch (e) {} });
  }
  const snapOf = p => ({ id: p.split('/').pop(), exists: p in docs, data: () => docs[p], metadata: { fromCache: false, hasPendingWrites: false } });
  const refuse = async () => { const e = new Error('lecture seule'); e.code = 'invalid_argument'; throw e; };
  const docRef = p => ({ path: p, id: p.split('/').pop(), get: async () => snapOf(p), set: refuse, update: refuse, delete: refuse,
    onSnapshot(next) { const f = () => next(snapOf(p)); subs.add(f); ready.then(f); return () => subs.delete(f); } });
  const run = c => { const ds = Object.keys(docs).filter(k => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(snapOf); return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: {} }; };
  const query = c => ({ where: () => query(c), orderBy: () => query(c), limit: () => query(c), get: async () => run(c), onSnapshot(next) { const f = () => next(run(c)); subs.add(f); ready.then(f); return () => subs.delete(f); } });
  const db = { doc: docRef, collection: c => Object.assign(query(c), { path: c, doc: id => docRef(c + '/' + id), add: refuse }) };
  const user = { isOwner: async () => false, canEdit: async () => false, can: async () => false };
  window.claude = { use: async n => n === 'db' ? db : n === 'user' ? user : null };

  // ---------- encart d'état (retours du 07/12/2026 : en bas à droite, ne fait plus sauter l'écran) ----------
  // version 18 : zone d'annonce pour lecteur d'écran, présente dès l'ouverture (confirmations, erreurs, changements de page) ;
  // les étapes de lecture qui défilent (« page 12 / 60 ») n'y passent pas
  const zone = (id, cls, roleNom) => { const el = document.createElement('div'); el.id = id; el.className = cls; el.hidden = id !== 'webAnnonce'; if (roleNom) el.setAttribute('role', roleNom); document.body.appendChild(el); return el; };
  const zoneAnnonce = zone('webAnnonce', 'sr', 'status');
  zone('webMsg', 'webmsg'); zone('webToast', 'webtoast');
  let annonceT = 0;
  function annoncer(t) {
    clearTimeout(annonceT); zoneAnnonce.textContent = '';
    if (t) annonceT = setTimeout(() => { zoneAnnonce.textContent = t; }, 80);   // vidée puis remplie : le même message est redit
  }
  W.annoncer = annoncer;
  // messages écrits dans la page ou dans une fenêtre (« Personne ajoutée », « Choisis un rôle »…) : dits une seule fois
  let dits = new Set();
  function direMessages() {
    const L = [...document.querySelectorAll('#main p.log[id], #main .log.err, #webModal .log')].map(x => x.textContent.trim()).filter(Boolean), neufs = L.filter(t => !dits.has(t));
    dits = new Set(L); if (neufs.length) annoncer(neufs.join(' '));
  }
  function setMsg(t, kind, sticky, reessayer) {
    if (t && kind !== 'busy' && t !== W.msg) annoncer(t);
    W.msg = t; W.msgKind = kind; W.sticky = !!sticky; W.reessayer = !!reessayer; renderMsg();
  }
  const HORS_DONNEES = ['projet', 'personnes', 'propositions', 'journal', 'excel', 'alertes'];   // écrans qui s'affichent sans dépouillement lu
  W.videHTML = function (erreur) {
    const vide = (h, p, b) => `<div class="empty"><h2>${h}</h2><p>${p}</p>${b ? `<div class="tips">${b}</div>` : ''}</div>`;
    const encore = '<button class="btn primary" type="button" data-act="webReload">Réessayer</button> <a class="btn" href="#projet">Voir l’onglet Projet</a>';
    if (!W.jeton) return vide('Connecte-toi pour voir le dépouillement', 'Il est réservé aux personnes de la liste du projet.', '<button class="btn primary" type="button" data-act="webLogin">Se connecter</button>');
    if (erreur || W.panne) return vide('Le dépouillement n’a pas pu être lu', esc(erreur || W.panne), encore);
    return vide('Lecture du dépouillement…', 'Les séquences, les décors et les dates de tournage s’affichent ici dès que c’est lu.');
  };
  function renderMsg() {
    const el = document.getElementById('webMsg'); if (!el) return;
    const t = W.msg || W.scenBusy;
    // jalon 4 : première ouverture (rien sur l'appareil) = étapes nommées et barre qui avance
    if (W.premiere && W.jeton && !W.etape.pret && !(W.msg && W.msgKind === 'ko')) {
      const E = W.etape, sc = W.etapeScen || { fait: 0, total: 0 };
      const pct = Math.min(99, Math.round((E.connexion ? 15 : 5) + (W.payload ? 35 : 0) + (sc.total ? 50 * sc.fait / sc.total : W.payload ? 25 : 0)));
      const st = (ok, cours, lab) => `<li class="${ok ? 'ok' : cours ? 'cours' : ''}"><span aria-hidden="true">${ok ? '✓' : cours ? '◐' : '○'}</span> ${lab}</li>`;
      const nSeq = W.payload && W.payload.dep ? Math.max(0, W.payload.dep.valeurs.length - 1) : 0;
      el.className = 'webmsg webload'; el.hidden = false;
      el.innerHTML = `<div class="wlhead"><b>Chargement</b><span class="num" id="webPct">${pct} %</span></div><div class="wlbar"><i style="width:${pct}%"></i></div>
        <ul class="wlsteps">${st(E.connexion, !E.connexion, 'Connexion')}${st(!!W.payload, E.connexion && !W.payload, 'Lecture du dépouillement' + (W.payload ? ' (' + nSeq + ' lignes)' : ''))}${st(false, !!W.payload, 'Scénarios' + (sc.total ? ' : ' + sc.fait + ' PDF sur ' + sc.total : ''))}${st(false, false, 'Prêt')}</ul>`;
    } else {
      el.className = 'webmsg ' + (W.msg ? W.msgKind : 'busy');
      el.hidden = !t || (!W.payload && !!W.panne && !HORS_DONNEES.includes(W.app && W.app.view()));   // la page dit déjà la panne (videHTML)
      const maj = W.msgKind === 'busy' && /^Mise à jour/.test(W.msg) && W.payload && W.payload.lu ? `<span class="wlsub">Dernière mise à jour : ${esc(luLabel())}</span>` : '';
      const ko = W.msg && W.msgKind === 'ko' && W.reessayer ? ' <button class="btn small" type="button" data-act="webReload">Réessayer</button>' : '';
      el.innerHTML = t ? `<span class="wltxt">${esc(t)}${maj}</span>` + (!W.jeton && W.payload ? ' <button class="btn small" type="button" data-act="webLogin">Se connecter</button>' : '') + ko
        + (W.msgKind === 'busy' || !W.msg ? '<span class="wlbar ind" aria-hidden="true"><i></i></span>' : '') : '';
    }
    majOngletProp();
  }
  // retours du 07/12/2026 : onglet « Propositions (N) » dans la barre, administrateurs seulement, titre en rouge
  function majOngletProp() {
    const tq = document.querySelector('#tabs a[data-v=questions]'); if (tq) tq.hidden = !W.ongletQuestions();
    const a = document.getElementById('tabProp'); if (!a) return;
    const admin = W.peut('valider'), n = admin && W.payload && W.payload.attente ? W.payload.attente.length : 0;
    // version 17 : visible seulement s'il y a quelque chose à valider (ou si l'écran est ouvert)
    a.hidden = !admin || (!n && !(W.app && W.app.view() === 'propositions'));
    const lab = a.querySelector('.plab'); if (lab) lab.textContent = n ? n + ' proposition' + (n > 1 ? 's' : '') + ' à valider' : 'Propositions';
    const pj = document.querySelector('#tabs a[data-v=projet]'); if (pj) { pj.classList.toggle('avalider', !!n); pj.setAttribute('aria-label', 'Projet' + (n ? ', ' + n + ' proposition' + (n > 1 ? 's' : '') + ' à valider' : '')); }
  }
  W.majOngletProp = majOngletProp;
  // version 25 : l'onglet Questions est masqué au départ ; un administrateur le montre à toute l'équipe (PARAMETRES › ONGLET QUESTIONS = OUI). Le
  // dernier réglage lu est gardé sur l'appareil, pour que le menu ne change pas après l'ouverture
  W.ongletQuestions = () => { if (W.payload) { const v = /^OUI/i.test(params().questions || ''); ls.set('onglet-questions', v ? '1' : ''); return v; } return ls.get('onglet-questions') === '1'; };

  // ---------- onglet Projet : connexion, source, scénarios, appareil ----------
  // version 17 : trois cartes. Informations ; Mon compte et mes e-mails ; Réglages techniques (repliés, ouverts d'un clic).
  // Chiffres, Personnes et Historique s'ouvrent depuis le haut de la page.
  let techOuvert = false;
  document.addEventListener('toggle', e => { if (e.target.id === 'techCard') techOuvert = e.target.open; else if (e.target.id === 'emDecors') EM.decOuvert = e.target.open; }, true);
  W.projetPage = function (versions, versionLab) {
    const n = W.nAttente();
    const lien = (h, t, d, cls) => `<a class="pjlien${cls ? ' ' + cls : ''}" href="#${h}"><span><b>${t}</b><span class="hint">${d}</span></span><span aria-hidden="true">›</span></a>`;
    return `<div class="view-title"><h1>Projet</h1><span class="vtbtns">${rafraichir('webReload', W.fetching, 'webReloadBtn')}</span></div>
      ${W.versionsLigne()}<nav class="pjliens" aria-label="Autres écrans">${n ? lien('propositions', n + ' proposition' + (n > 1 ? 's' : '') + ' à valider', 'Valider, corriger ou refuser', 'smonly pjprop') : ''}${lien('chiffres', 'Chiffres', 'Séquences, décors, plan de tournage')}${W.peut('personnes') ? lien('personnes', 'Personnes', 'Ajouter quelqu’un, changer un rôle, demandes d’accès') : ''}${W.peut('journal') ? lien('journal', 'Historique', 'Ce qui a été écrit, et annuler') : ''}${W.alertesDispo && W.alertesDispo() ? lien('alertes', 'Dernières alertes', 'Retrouver une notification effacée') : ''}</nav>
      ${aVerifierHTML()}<div class="pjcartes">${W.infoHTML()}${compteHTML()}${W.notifsHTML ? W.notifsHTML() : ''}${menuHTML()}${W.dossiersHTML ? W.dossiersHTML() : ''}</div>${techHTML(versions, versionLab)}`;
  };

  const MENU = { busy: false, err: '' };
  function menuHTML() {
    if (!W.peut('infosProjet') || !W.payload || !(W.scriptN >= SCRIPT_MAILS)) return '';
    return `<section class="panel webpanel" id="menuCard"><h2>Menu de l’équipe</h2><label class="regle"><input type="checkbox" id="mnQuestions"${W.ongletQuestions() ? ' checked' : ''}${MENU.busy ? ' disabled' : ''}><span><b>Afficher l’onglet Questions</b><span class="hint">Pour toute l’équipe. Sans lui, les questions restent dans les pages séquence et décor, et le tableau a un filtre « Questions ouvertes ».</span></span></label>
      ${MENU.err ? `<p class="log err" role="alert">${esc(MENU.err)}</p>` : ''}</section>`;
  }
  document.addEventListener('change', async e => {
    if (e.target.id !== 'mnQuestions' || MENU.busy) return;
    const oui = e.target.checked; Object.assign(MENU, { busy: true, err: '' });
    e.target.disabled = true;
    try {
      const rep = await enchainer(() => call('reglerMenu', { questions: oui }));
      W.payload.parametres = rep.parametres; PROP.journal = null; garderCopie();
      toast(oui ? '✓ <b>Onglet Questions affiché</b> pour toute l’équipe' : '✓ <b>Onglet Questions masqué</b> pour toute l’équipe');
    } catch (x) { if (!refusal(x)) MENU.err = x.message; }
    MENU.busy = false; rerender(); majOngletProp();
  });

  // ---------- « À vérifier » en haut de l'onglet Projet (version 18, administrateurs, seulement s'il y a quelque chose) ----------
  // Ce que l'app voit et ne peut pas régler seule : script pas à jour, numéros en double, textes dans une colonne sans titre, fiches et
  // questions détachées de leur décor ou de leur séquence, scènes du scénario sans ligne. Rien n'est rapproché tout seul.
  const AV = { choix: {}, busy: '', err: {}, liens: {} };
  const lettreCol = i => (i >= 26 ? lettreCol(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
  const nomFiche = (nom, lieu) => (lieu ? lieu + ' · ' : '') + nom;
  const enListe = L => L.length < 2 ? L.join('') : L.slice(0, -1).join(', ') + ' et ' + L[L.length - 1];
  function aVerifier() {
    const out = [], d = dep(), S = W.app ? W.app.seqs() : [], nb = (n, un, des) => n.toLocaleString('fr-FR') + ' ' + (n > 1 ? des : un);
    AV.liens = {};
    if (W.scriptVieux) out.push({ t: 'Le script Google est plus ancien que l’app', d: 'Colle le nouveau script dans l’éditeur, puis publie-le : Déployer › Gérer les déploiements › Nouvelle version.' });
    else if (W.scriptN && W.scriptN < SCRIPT_REPONSES) out.push({ t: (W.scriptN < SCRIPT_REPERAGE ? 'Notes de repérage, dossiers de l’équipe, tableau de consultation, r' : 'R') + 'éponses aux questions du dépouillement : en attente du nouveau script', d: 'Disponible dès que le nouveau script Google sera publié : Déployer › Gérer les déploiements › Nouvelle version. Le reste de l’app marche normalement.' });
    else if (W.scriptN && W.scriptN < SCRIPT_MAILS) out.push({ t: 'Nouveaux e-mails, chef déco, onglet Questions au choix : en attente du nouveau script', d: 'Disponible dès que le nouveau script Google sera publié : Déployer › Gérer les déploiements › Nouvelle version. Le reste de l’app marche normalement.' });
    else if (W.scriptN && W.scriptN < SCRIPT_SUIVI) out.push({ t: 'Suivi des notifications et dernières alertes : en attente du nouveau script', d: 'Disponible dès que le nouveau script Google sera publié : Déployer › Gérer les déploiements › Nouvelle version. Le reste de l’app marche normalement.' });
    if (!d || !W.payload) return out;
    // numéros décalés (decales.js) : en premier, ce qui suit en vient souvent
    const dec = W.decales ? W.decales() : [], eps = [...new Set(dec.map(s => s.ep))];
    if (dec.length) out.push({ t: `${nb(dec.length, 'numéro décalé', 'numéros décalés')} entre ${W.nomRefs(dec)} et le dépouillement`,
      d: `${eps.length > 1 ? enListe(eps.map(ep => `${dec.filter(s => s.ep === ep).length} dans l’épisode ${ep}`)) + '. ' : ''}Sous ${dec.length > 1 ? 'ces numéros' : 'ce numéro'}, ce n’est pas la même séquence. ${dec.length > 1 ? 'Leurs dates sont marquées' : 'Sa date est marquée'} « à vérifier ».`,
      a: '<a class="btn" href="#numeros">Voir les numéros</a>' });
    // choisir puis rattacher : jamais de choix par défaut
    const rattacher = (k, lab, vide, options) => {
      const v = AV.choix[k] || '', i = Object.keys(AV.liens).length;
      return `<div class="plien"><label for="av${i}">${lab}</label><select id="av${i}" data-avk="${esc(k)}"${AV.busy ? ' disabled' : ''}><option value="">${vide}</option>${v ? options.replace(`value="${esc(v)}"`, m => m + ' selected') : options}</select>
        <button class="btn" type="button" data-act="webAvLier" data-k="${esc(k)}"${!v || AV.busy ? ' disabled' : ''}>${AV.busy === k ? 'Enregistrement…' : 'Rattacher'}</button></div>${AV.err[k] ? `<p class="log err">${esc(AV.err[k])}</p>` : ''}`;
    };
    // numéros en double (« 4B » et « 4 B » sont le même)
    const par = new Map();
    d.rows.forEach(r => { const s = String(r.cells[d.roles.seq] || '').trim(), k = P.normId(s); if (k) par.set(k, (par.get(k) || []).concat({ s, n: r.row })); });
    const dbl = [...par.values()].filter(L => L.length > 1);
    if (dbl.length) out.push({ t: dbl.length > 1 ? dbl.length + ' numéros sont écrits sur plusieurs lignes' : 'Un numéro est écrit sur plusieurs lignes',
      d: dbl.map((L, i) => (i ? 'séq. ' : 'Séq. ') + enListe([...new Set(L.map(x => x.s))].map(esc)) + ' : lignes ' + enListe(L.map(x => x.n))).join(' ; ') + '. Un import, une FDS ou un PDT ne sait pas laquelle prendre : corrige un des deux numéros dans le dépouillement.' });
    // textes d'une colonne sans titre
    (d.sansTitre || []).forEach(c => out.push({ t: nb(c.n, 'texte dans une colonne sans titre', 'textes dans une colonne sans titre'),
      d: `Colonne ${lettreCol(c.idx)}. Ces textes ne s’affichent nulle part dans l’app : donne un titre à la colonne dans le dépouillement.` }));
    // fiches dont le décor n'existe plus sous ce nom
    const info = decorInfo(), decors = new Map(), prises = new Set();
    S.forEach(s => { if (s.cells && s.decor) { const k = cleFiche(s.decor, s.ville); if (!decors.has(k)) decors.set(k, { nom: s.decor, lieu: s.ville || '' }); } });
    decors.forEach((x, k) => { if (info[k]) prises.add(info[k]); });
    const perdues = [...new Set(Object.values(info))].filter(o => !prises.has(o) && CHAMPS_FICHE.some(([c]) => o[c]));
    const optDecors = perdues.length ? [...decors].filter(([k]) => !info[k]).sort((a, b) => a[1].nom.localeCompare(b[1].nom, 'fr')).map(([k, x]) => `<option value="${esc(k)}">${esc(nomFiche(x.nom, x.lieu))}</option>`).join('') : '';
    perdues.forEach(o => {
      const k = 'f|' + cleFiche(o.nom, o.lieu);
      out.push({ t: `Fiche « ${esc(nomFiche(o.nom, o.lieu))} » sans décor`, d: `Aucun décor ne porte ce nom dans le dépouillement. ${CHAMPS_FICHE.filter(([c]) => o[c]).map(([c, lab]) => lab + ' : ' + esc(court(o[c]))).join(' · ')}`,
        a: rattacher(k, 'Rattacher à', optDecors ? 'Choisir un décor' : 'Chaque décor a déjà une fiche', optDecors) });
      AV.liens[k] = { fiche: o, decors };
    });
    // questions dont la séquence n'existe plus sous ce numéro
    const nums = new Set(S.map(s => normSeq(seqText(s) || s.label))), seules = questions().filter(q => !nums.has(normSeq(q.seq)));
    const optSeqs = seules.length ? S.filter(s => seqText(s)).map(s => `<option value="${esc(seqText(s))}">${esc([seqText(s), s.decor].filter(Boolean).join(' · '))}</option>`).join('') : '';
    seules.forEach(q => {
      const k = 'q|' + q.id;
      out.push({ t: `Question sans séquence : « ${esc(court(q.question))} »`, d: `Posée par ${esc(q.par || '?')} sur la séq. ${esc(q.seq || '?')}, qui n’est plus dans le dépouillement.${q.reponse ? ' Réponse : ' + esc(court(q.reponse)) : ''}`,
        a: rattacher(k, 'Rattacher à', 'Choisir une séquence', optSeqs) });
      AV.liens[k] = { question: q };
    });
    // scènes du scénario sans ligne
    const scenes = S.filter(s => !s.cells && s.scene);
    if (scenes.length) {
      const L = scenes.map(s => `<a class="seqlink ${s.cls || ''}" href="#${s.hash}">${esc(s.label)}</a>`).join(' ');
      out.push({ t: nb(scenes.length, 'scène du scénario n’a pas de ligne dans le dépouillement', 'scènes du scénario n’ont pas de ligne dans le dépouillement'),
        d: (dec.length ? 'Commence par les numéros décalés : une partie de ces scènes a sans doute sa ligne sous un autre numéro. ' : '') + (scenes.length > 12 ? '' : `<span class="seqs">${L}</span>`),
        a: scenes.length > 12 ? `<details class="avscenes"><summary>Voir les ${scenes.length} scènes</summary><p class="seqs">${L}</p></details>` : '' });
    }
    return out;
  }
  function aVerifierHTML() {
    if (!estAdmin()) return '';
    const L = aVerifier(); if (!L.length) return '';
    return `<section id="aVerifier" aria-labelledby="avT"><h2 class="ph av" id="avT">À vérifier · ${L.length} point${L.length > 1 ? 's' : ''}</h2>
      <ul class="panel pvers">${L.map(x => `<li class="pver"><div><b>${x.t}</b>${x.d ? `<span>${x.d}</span>` : ''}</div>${x.a || ''}</li>`).join('')}</ul></section>`;
  }
  async function avLier(k) {
    const x = AV.liens[k], v = AV.choix[k]; if (!x || !v || AV.busy) return;
    const cible = x.fiche ? x.decors.get(v) : null;
    AV.busy = k; delete AV.err[k]; rerender();
    let fait = '';
    try {
      const rep = await enchainer(() => x.fiche ? call('rattacherFiche', { lieu: x.fiche.lieu, decor: x.fiche.nom, versLieu: cible.lieu, versDecor: cible.nom }) : call('rattacherQuestion', { id: x.question.id, seq: v, seqColonne: seqColName() }));
      if (rep.decors) W.payload.decors = rep.decors;
      if (rep.questions) W.payload.questions = rep.questions;
      PROP.journal = null; delete AV.choix[k];
      fait = x.fiche ? '✓ <b>Fiche rattachée</b> à ' + esc(nomFiche(cible.nom, cible.lieu)) : '✓ <b>Question rattachée</b> à la séq. ' + esc(v);
    } catch (e) { if (!refusal(e)) AV.err[k] = e.message; }
    AV.busy = '';
    if (!fait) return rerender();
    viserApres('avT'); majLocale(); toast(fait);
  }
  document.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.avk; if (k == null) return;
    AV.choix[k] = e.target.value;
    const b = e.target.parentElement.querySelector('[data-act="webAvLier"]'); if (b) b.disabled = !e.target.value;
  });
  document.addEventListener('click', e => { const b = e.target.closest('[data-act="webAvLier"]'); if (b) avLier(b.dataset.k); });
  function techHTML(versions, versionLab) {
    const p = W.payload || {}, pr = params(), sc = p.scenarios || { fichiers: [] };
    const rule = /^FILM/i.test(pr.episodes || '') ? 'FILM : un seul épisode' : /^COL/i.test(pr.episodes || '') ? 'COLONNE : épisode écrit dans la colonne ÉPISODE' : 'CENTAINES : 1 à 199 = ép. 1, 200 à 299 = ép. 2…' + (pr.episodes ? '' : ' (par défaut)');
    let h = `<section class="webpanel"><h3>Source : Google Sheets</h3><div class="form ro">
      <div class="f"><span class="label">Dépouillement</span><span class="val">${esc((p.sheet && p.sheet.nom) || '?')}</span></div>
      <div class="f"><span class="label">Épisodes</span><span class="val">${esc(rule)}${pr.nbEpisodes ? ' · ' + esc(pr.nbEpisodes) + ' épisodes' : ''}</span></div>
      ${pr.filigrane ? '<div class="f"><span class="label">Filigrane</span><span class="val">retiré des PDF à la lecture</span></div>' : ''}</div></section>`;
    const rows = sc.fichiers.map(f => {
      const s = W.scen[f.id], err = W.scenErr[f.id];
      const st = s ? (s.scenes.length ? `${s.scenes.length} séquences · ${s.numPages} pages${s.removed ? ' · filigrane retiré ' + s.removed + ' fois' : ''}` : (s.vide ? 'aucun texte lisible (scan ?)' : 'aucun intitulé de séquence reconnu')) : err ? 'erreur : ' + err : 'pas encore lu';
      const dupe = (W.dupes || []).find(d => d.ignore === f.nom);
      const part = ((lastSnap && lastSnap.scen && lastSnap.scen.parts) || []).find(x => x.name === f.nom);
      const dec = part && part.decalage, epTxt = part && part.epNom ? 'Épisode lu dans le nom du fichier.' : '';
      const decTxt = dec ? ` Numéros ${dec.de} à ${dec.a} du PDF = séquences ${decaler(String(dec.de), part.ep)} à ${decaler(String(dec.a), part.ep)} du dépouillement (règle des centaines).` : '';
      return `<div class="li"><span class="label">${s && s.scenes.length ? esc(epName(s)) : '—'}</span><span><b>${esc(f.nom)}</b><br><span class="hint">${esc(st)}</span>${epTxt || decTxt ? `<br><span class="hint scdec">${esc(epTxt + decTxt)}</span>` : ''}${dupe ? `<br><span class="chip warn">Ignoré : même épisode que ${esc(dupe.garde)}</span>` : ''}${s && s.diag ? `<details><summary class="hint">Diagnostic de lecture (texte masqué)</summary><pre class="log" style="max-height:200px;overflow:auto;font-size:11px">${esc(s.diag.join('\n'))}</pre></details>` : ''}</span></div>`;
    }).join('');
    const avertEp = W.epColonneManque ? '<p class="hint warnline" id="epColManque" style="margin:0 0 8px">⚠ PARAMETRES › EPISODES vaut COLONNE, mais le dépouillement n’a pas de colonne ÉPISODE. Si tes numéros suivent la règle des centaines (201 = ép. 2), écris CENTAINES dans PARAMETRES › EPISODES.</p>' : '';
    const souci = !sc.dossier || !rows || (W.dupes || []).length || sc.fichiers.some(f => W.scenErr[f.id] || (W.scen[f.id] && !W.scen[f.id].scenes.length));
    h += `<section class="webpanel"><h3>Scénarios (PDF)</h3>${!sc.dossier ? '<p class="hint" style="margin:0">Dossier SCENARIOS introuvable à côté du dépouillement (ou dossier indiqué dans PARAMETRES).</p>' : rows ? `<div class="list">${rows}</div>` : '<p class="hint" style="margin:0">Aucun PDF dans le dossier ' + esc(sc.nom || 'SCENARIOS') + '.</p>'}
      <p class="hint" style="margin:10px 0 0">Un PDF par épisode dans le dossier SCENARIOS, avec le numéro d’épisode dans son nom (ex. « EPISODE7 »). Chaque PDF est lu une fois${W.role === 'administrateur' ? ' ; ta lecture est gardée sur le Drive pour toute l’équipe' : ''}.</p></section>`;
    h += `<section class="webpanel"><h3>Version lue et photos du dépouillement</h3>${versions}
      <p class="hint" style="margin:6px 0 0">Une photo par nuit quand le dépouillement change${(p.photos || []).length ? ', gardée dans le dossier VERSIONS du Drive' : ' ; aucune pour l’instant'}.</p>
      ${W.peut('valider') ? '<div class="row"><button class="btn small" type="button" data-act="webPhoto" id="webPhotoBtn">Prendre une photo maintenant</button><span class="hint" id="webPhotoMsg"></span></div>' : ''}</section>`;
    if (W.peut('personnes')) h += `<section class="webpanel" id="emAutres"><h3>E-mails de l’équipe</h3><p class="hint" style="margin:0">Pour changer les choix de quelqu’un d’autre : colonnes RECAP (OUI / NON), ALERTES (TOUTES / ME CONCERNE / AUCUNE), HEURE RECAP, DECORS SUIVIS (un par ligne) et CHEF DECO (OUI) de l’onglet UTILISATEURS du dépouillement ; case vide = récap à 7 h, et alertes par défaut du rôle.${EM.quota != null ? ` Quota Gmail : encore ${EM.quota} e-mail${EM.quota > 1 ? 's' : ''} possible${EM.quota > 1 ? 's' : ''} aujourd’hui.` : ''}</p></section>`;
    h += `<section class="webpanel"><h3>Sur cet appareil</h3><p class="hint" style="margin:0 0 10px">Une copie du dépouillement est gardée sur cet appareil pour s’afficher tout de suite. Elle est effacée si ton adresse est retirée de la liste.</p>
      <div class="row"><button class="btn small" type="button" data-act="webWipe">Effacer la copie de cet appareil</button><button class="btn small" type="button" data-act="webDiag">Copier le diagnostic</button><span class="hint" id="webDiagMsg"></span></div></section>
      <section class="webpanel" id="verCard"><h3>Version de l’outil</h3><p style="margin:0"><b class="num">${esc(versionLab)}</b></p></section>`;
    // ce qui demande une action reste visible, même replié
    return `${avertEp}<details class="panel techcard" id="techCard"${techOuvert ? ' open' : ''}><summary><b>Réglages techniques</b>${souci && W.payload ? ' <span class="chip warn">⚠ Scénarios à vérifier</span>' : ''}</summary>${h}</details>`;
  }
  const ROLE_TXT = {
    contributeur: 'Contributeur : tu consultes tout, tu poses des questions, tu complètes les fiches décors et tu proposes des modifications (cellules déco, contexte, ajout ou suppression de séquence, import d’un tableau) et des réponses aux questions.',
    administrateur: 'Administrateur : tout, plus : tu modifies et réponds directement, tu valides, corriges ou refuses les propositions, tu annules depuis l’historique, tu déposes les FDS, tu gères les informations du projet, les personnes et les rôles.'
  };

  // ---------- écran « Personnes » (administrateurs) ----------
  // La liste vient de l'onglet UTILISATEURS, lue et modifiée par le script ; chaque changement est noté dans JOURNAL.
  // busy : un changement est en cours (tout est grisé) ; lit : la liste est relue en arrière-plan (rien n'est grisé)
  const PERS = { liste: null, proprio: '', lu: 0, busy: false, lit: false, n: 0, err: '', ok: '', form: { email: '', nom: '', role: '', reperage: false, chef: false }, edits: {}, demandes: [], demRole: {}, demNom: {}, demRep: {}, demChef: {} };
  W.pers = PERS;
  const rerender = () => { const A = W.app; if (A && ['personnes', 'projet'].indexOf(A.view()) >= 0) A.render(); };
  async function chargerPersonnes(force) {
    if (!W.peut('personnes') || PERS.busy || PERS.lit || !W.jeton) return;
    if (!force && PERS.liste && Date.now() - PERS.lu < 30000) return;
    const n0 = PERS.n; PERS.lit = true; PERS.err = ''; rerender();
    try {
      const rep = await call('personnes');
      if (PERS.n === n0) { PERS.liste = rep.personnes; PERS.demandes = rep.demandes || []; PERS.proprio = rep.proprietaire || ''; PERS.lu = Date.now(); }   // sinon un changement, parti entre-temps, rapporte la liste
      if (setWho(rep)) publish();
    }
    catch (e) { if (!refusal(e)) { PERS.err = e.code === 'REFUSE' ? 'Réservé aux administrateurs.' : 'Liste illisible : ' + e.message; if (e.code === 'REFUSE') refresh(true); } }
    finally { PERS.lit = false; rerender(); }
  }
  async function changerPersonne(action, extra, okMsg) {
    if (PERS.busy) return;
    PERS.n++; PERS.busy = true; PERS.err = ''; PERS.ok = ''; rerender();
    try {
      const rep = await call(action, extra);
      PERS.liste = rep.personnes; PERS.demandes = rep.demandes || PERS.demandes; PERS.proprio = rep.proprietaire || ''; PERS.lu = Date.now(); PERS.ok = okMsg;
      if (action === 'ajouterPersonne') PERS.form = { email: '', nom: '', role: '', reperage: false, chef: false };
      // jalon 4b : e-mail d'invitation envoyé par le script à chaque ajout
      if (rep.invitation === 'envoyée') PERS.ok += ' E-mail d’invitation envoyé.';
      else if (rep.invitation) PERS.ok += ' L’e-mail d’invitation n’a pas pu partir (quota Gmail du jour ?) : préviens-la toi-même.';
      if (action === 'refuserAcces' && rep.message) PERS.ok += rep.message === 'envoyée' ? ' Un e-mail court lui a été envoyé.' : ' L’e-mail n’a pas pu partir (limite de Google du jour ?).';
      delete PERS.edits[extra.email];
      if (setWho(rep)) { publish(); if (!W.peut('personnes')) PERS.ok += ' Tu n’es plus administrateur : cet écran ne t’est plus accessible.'; }
    } catch (e) { if (!refusal(e)) PERS.err = e.message; }
    finally { PERS.busy = false; rerender(); }
  }
  // version 23 : case « Repérage » (envoyer des notes et des photos de repérage) ; absente tant que le script ne la connaît pas. Un administrateur l'a toujours.
  const avecReperage = () => !!PERS.liste && PERS.liste.some(p => p.reperage !== undefined);
  const caseReperage = (attrs, oui, role, dis) => (avecReperage() ? `<label class="prep"><input type="checkbox" ${attrs}${oui || role === 'administrateur' ? ' checked' : ''}${dis || role === 'administrateur' ? ' disabled' : ''}> Repérage</label>` : '');
  // version 25 : case « Chef déco » (mêmes e-mails qu'un administrateur, sans pouvoir décider) ; sans objet pour un administrateur
  const avecChef = () => !!PERS.liste && PERS.liste.some(p => p.chef !== undefined);
  const caseChef = (attrs, oui, role, dis) => (avecChef() && role !== 'administrateur' ? `<label class="prep"><input type="checkbox" ${attrs}${oui ? ' checked' : ''}${dis ? ' disabled' : ''}> Chef déco</label>` : '');
  const roleSelect = (id, val, attrs) => `<select id="${id}" ${attrs || ''}><option value=""${val ? '' : ' selected'} disabled>Choisir un rôle…</option>${['contributeur', 'administrateur'].map(r => `<option value="${r}"${val === r ? ' selected' : ''}>${ROLE_LAB[r]}</option>`).join('')}</select>`;
  W.personnesHTML = function () {
    const head = '<div class="view-title"><h1>Personnes</h1><span class="vtbtns"><a class="btn small" href="#projet">‹ Projet</a></span></div>';
    if (!W.peut('personnes')) return head + '<div class="empty"><h2>Réservé aux administrateurs</h2><p>Seul un administrateur peut ajouter des personnes ou changer les rôles. Demande à un administrateur si ton rôle doit changer.</p></div>';
    if (!PERS.liste) { if (!PERS.err) setTimeout(() => chargerPersonnes(false), 0); return head + `<div class="empty"><h2>${PERS.err ? 'Liste indisponible' : 'Lecture de la liste…'}</h2><p>${esc(PERS.err || 'Onglet UTILISATEURS du dépouillement.')}</p>${PERS.err ? '<div class="tips"><button class="btn" type="button" data-act="webPReload">Réessayer</button></div>' : ''}</div>`; }
    const L = PERS.liste, F = PERS.form, dis = PERS.busy ? ' disabled' : '';
    const n = r => L.filter(p => p.role === r).length;
    const rows = L.map(p => {
      const moi = p.email === W.email, proprio = p.email === PERS.proprio;
      const val = PERS.edits[p.email] != null ? PERS.edits[p.email] : p.role;
      const lock = proprio || PERS.busy;
      const lab = [moi ? '<span class="chip ink">toi</span>' : '', proprio ? '<span class="chip">propriétaire du dépouillement</span>' : '', !p.role ? `<span class="chip warn">rôle illisible : « ${esc(p.roleEcrit || 'vide')} »</span>` : ''].join(' ');
      return `<div class="li pers" data-email="${esc(p.email)}"><span class="pwho"><b>${esc(p.nom || p.email)}</b>${p.nom ? `<br><span class="hint">${esc(p.email)}</span>` : ''}${lab.trim() ? '<br>' + lab : ''}</span>
        <span class="pact">${roleSelect('pr-' + p.ligne, val, `data-pemail="${esc(p.email)}" aria-label="Rôle de ${esc(p.email)}"${lock ? ' disabled' : ''}`)}
        ${caseReperage(`data-prep="${esc(p.email)}" aria-label="Repérage, ${esc(p.nom || p.email)}"`, p.reperage, p.role, PERS.busy || !p.role)}${caseChef(`data-pchef="${esc(p.email)}" aria-label="Chef déco, ${esc(p.nom || p.email)}"`, p.chef, p.role, PERS.busy || !p.role)}
        ${!proprio && val && val !== p.role ? `<button class="btn small primary" type="button" data-act="webPSave" data-email="${esc(p.email)}"${dis}>Enregistrer</button>` : ''}
        ${!proprio ? `<button class="btn small" type="button" data-act="webPDel" data-email="${esc(p.email)}"${dis}>Retirer</button>` : ''}</span></div>`;
    }).join('');
    return head + `<div class="grid2" style="grid-template-columns:1fr">
      <section class="panel webpanel"><h2>Ajouter une personne</h2>
        <div class="pform"><label><span class="label">Adresse e-mail Google</span><input id="pEmail" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(F.email)}" placeholder="prenom.nom@gmail.com"></label>
        <label><span class="label">Prénom (facultatif, utilisé dans les e-mails)</span><input id="pNom" autocomplete="off" value="${esc(F.nom)}"></label>
        <label><span class="label">Rôle</span>${roleSelect('pRole', F.role)}</label></div><div class="prow">${caseReperage('id="pRep"', F.reperage, F.role, PERS.busy)}${caseChef('id="pChef"', F.chef, F.role, PERS.busy)}</div>
        <div class="row"><button class="btn primary" type="button" data-act="webPAdd" id="pAdd"${dis}>Ajouter</button>${PERS.busy ? '<span class="hint">Écriture dans le dépouillement…</span>' : ''}</div>
        ${PERS.err ? `<p class="log err" id="pErr" style="margin:10px 0 0">${esc(PERS.err)}</p>` : ''}${PERS.ok ? `<p class="log" id="pOk" style="margin:10px 0 0">${esc(PERS.ok)}</p>` : ''}
        <p class="hint" style="margin:10px 0 0">Un e-mail d’invitation lui est envoyé avec le lien de l’app (PARAMETRES › ADRESSE APP). Elle se connecte ensuite avec ce compte Google.</p></section>
      ${demandesHTML()}
      <section class="panel webpanel"><h2>Liste · ${L.length} personne${L.length > 1 ? 's' : ''}</h2>
        <p class="hint" style="margin:0 0 10px">${n('administrateur')} administrateur${n('administrateur') > 1 ? 's' : ''} · ${n('contributeur')} contributeur${n('contributeur') > 1 ? 's' : ''}</p>
        <div class="list" id="pList">${rows}</div>
        <div class="row">${rafraichir('webPReload', PERS.busy || PERS.lit)}</div>
        <p class="hint" style="margin:10px 0 0">Liste écrite dans l’onglet UTILISATEURS du dépouillement ; chaque changement est noté dans l’onglet JOURNAL. Un changement de rôle compte dès l’action suivante de la personne.</p></section>
      <section class="panel webpanel"><h2>Rôles</h2><div class="form ro">
        <div class="f"><span class="label">Contributeur</span><span class="val">Consulte tout, pose des questions, complète les fiches décors, propose des modifications (cellules déco, contexte, ajout ou suppression de séquence, import d’un tableau) et des réponses aux questions.</span></div>
        <div class="f"><span class="label">Administrateur</span><span class="val">Tout, plus : modifier et répondre directement, valider / corriger / refuser les propositions, annuler depuis l’historique, déposer les FDS, informations du projet, personnes et rôles.</span></div>${avecReperage() ? '<div class="f"><span class="label">Case « Repérage »</span><span class="val">Ajoute le bouton « ＋ Note » dans l’onglet Décors : envoyer des notes et des photos de repérage. Seuls les administrateurs lisent les notes des autres et les rangent.</span></div>' : ''}${avecChef() ? '<div class="f"><span class="label">Case « Chef déco »</span><span class="val">Reçoit les mêmes e-mails qu’un administrateur : les propositions en attente et les changements. Ne peut pas valider, et ne reçoit pas les demandes d’accès.</span></div>' : ''}</div></section></div>`;
  };
  // jalon 4b : demandes d'accès envoyées depuis l'écran de connexion (onglet DEMANDES du Sheet)
  function demandesHTML() {
    const D = PERS.demandes || [];
    if (!D.length) return '';
    const dis = PERS.busy ? ' disabled' : '';
    return `<section class="panel webpanel" id="pDemandes"><h2>Demandes d’accès · ${D.length}</h2><div class="list">${D.map(d => `<div class="li pers" data-demande="${esc(d.email)}">
        <span class="pwho"><b>${esc(d.email)}</b><br><span class="hint">Demande du ${esc(dateLongue(d.date) || d.date)}</span>${d.message ? `<br><span class="dmsg">« ${esc(d.message)} »</span>` : ''}</span>
        <span class="pact"><input class="dnom" data-demnom="${esc(d.email)}" value="${esc(PERS.demNom[d.email] || '')}" placeholder="Prénom" aria-label="Prénom de ${esc(d.email)}" autocomplete="off"${dis}>
        ${roleSelect('dr-' + d.ligne, PERS.demRole[d.email] || '', `data-demrole="${esc(d.email)}" aria-label="Rôle à donner à ${esc(d.email)}"${dis}`)}
        ${caseReperage(`data-demrep="${esc(d.email)}" aria-label="Repérage, ${esc(d.email)}"`, PERS.demRep[d.email], PERS.demRole[d.email], PERS.busy)}${caseChef(`data-demchef="${esc(d.email)}" aria-label="Chef déco, ${esc(d.email)}"`, PERS.demChef[d.email], PERS.demRole[d.email], PERS.busy)}
        <button class="btn small primary" type="button" data-act="webDAccepter" data-email="${esc(d.email)}"${dis}>Accepter</button>
        <button class="btn small" type="button" data-act="webDRefuser" data-email="${esc(d.email)}"${dis}>Refuser</button></span></div>`).join('')}</div>
      <p class="hint" style="margin:10px 0 0">Accepter ajoute la personne avec le rôle choisi et lui envoie l’e-mail d’invitation. ${W.scriptN >= SCRIPT_MAILS ? 'Refuser lui envoie un e-mail court.' : 'Refuser n’envoie rien.'} Demandes notées dans l’onglet DEMANDES du dépouillement.</p></section>`;
  }
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'pEmail') PERS.form.email = t.value; else if (t.id === 'pNom') PERS.form.nom = t.value;
    else if (t.dataset && t.dataset.demnom) PERS.demNom[t.dataset.demnom] = t.value;
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'pRole') { PERS.form.role = t.value; if (avecReperage()) rerender(); }
    else if (t.id === 'pChef') PERS.form.chef = t.checked;
    else if (t.dataset && t.dataset.demchef) PERS.demChef[t.dataset.demchef] = t.checked;
    else if (t.dataset && t.dataset.pchef) {
      const p = (PERS.liste || []).find(x => x.email === t.dataset.pchef), qui = p && (p.nom || p.email);
      if (p) changerPersonne('modifierPersonne', { email: p.email, role: p.role, chef: t.checked }, t.checked ? qui + ' reçoit maintenant les e-mails du chef déco.' : qui + ' ne reçoit plus les e-mails du chef déco.');
    }
    else if (t.id === 'pRep') PERS.form.reperage = t.checked;
    else if (t.dataset && t.dataset.demrep) PERS.demRep[t.dataset.demrep] = t.checked;
    else if (t.dataset && t.dataset.prep) {
      const p = (PERS.liste || []).find(x => x.email === t.dataset.prep), qui = p && (p.nom || p.email);
      if (p) changerPersonne('modifierPersonne', { email: p.email, role: p.role, reperage: t.checked }, t.checked ? qui + ' peut envoyer des notes et des photos de repérage.' : qui + ' ne peut plus envoyer de notes de repérage.');
    }
    else if (t.dataset && t.dataset.pemail) { PERS.edits[t.dataset.pemail] = t.value; PERS.ok = ''; rerender(); }
    else if (t.dataset && t.dataset.demrole) { PERS.demRole[t.dataset.demrole] = t.value; if (avecReperage()) rerender(); }
  });
  // ---------- jalon 3 : propositions, file d'attente, journal ----------
  // Contributeur : propose (validé par un administrateur), répond directement dans les colonnes QUESTIONS.
  // Administrateur : écrit directement (ou met en file d'attente), valide / refuse / corrige, annule depuis le journal.
  // Le script vérifie tout (droits, conflits, limite) ; l'app n'affiche que ce qui est permis.
  const PROP = { open: null, text: '', avant: '', vals: {}, busy: false, err: '', ok: '', okSeq: '', liste: null, limite: null, lu: 0, lerr: '', neuves: '',
    edits: {}, lots: {}, conflits: {}, armed: {}, msg: {}, enCours: {},
    journal: null, imports: null, jsuite: false, jancien: 0, jImpTous: false, jerr: '', jpanne: '', jlu: 0, jconf: {}, jarmed: {}, jmsg: '', jEnCours: {} };
  W.prop = PROP;
  const dep = () => lastSnap && lastSnap.dep;
  const seqColName = () => { const d = dep(); const c = d && d.columns.find(x => x.key === d.roles.seq); return c ? c.name : 'SEQUENCE'; };
  const seqText = s => { const d = dep(); return d && s.cells ? String(s.cells[d.roles.seq] || '').trim() : ''; };
  // nature d'une colonne : contexte (rôle connu), date de tournage (jamais modifiable : elle vient des FDS et du PDT), cellule déco
  // (colonnes QUESTIONS comprises) ; le numéro de séquence ne se modifie pas
  function champ(c) {
    const d = dep(); if (!d || c.key === d.roles.seq) return null;
    if (c.role === 'tournage') return 'tournage';
    return c.role ? 'contexte' : 'cellule';
  }
  const DROIT = { cellule: 'proposerCellule', contexte: 'proposerContexte' };
  const peutCol = c => { const k = champ(c); return !!k && !!DROIT[k] && W.peut(DROIT[k]); };
  const estAdmin = () => W.peut('valider');
  const nomOu = p => p.nom || p.email || '?';   // prénom de la liste des personnes, adresse s'il manque (ou si le script est d'avant la version 24)
  const attenteDe = seq => ((W.payload && W.payload.attente) || []).filter(a => a.seq === seq);
  const seqOf = label => { const A = W.app && W.app.seqs ? W.app.seqs() : []; return A.find(s => seqText(s) === label) || A.find(s => s.label === label) || (label ? A.find(s => normSeq(seqText(s) || s.label) === normSeq(label)) : undefined); };
  const seqLink = label => { const s = seqOf(label); return s ? `<a class="seqlink ${s.cls || ''}" href="#${s.hash}">${esc(label)}</a>` : `<span class="seqlink">${esc(label || '?')}</span>`; };
  const quand = iso => { const d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const bloc = (t, cls) => `<div class="ptxt ${cls || ''}">${t ? esc(t) : '<span class="hint">(vide)</span>'}</div>`;
  const rerenderSeq = () => { const A = W.app; if (A && ['seq', 'propositions', 'journal', 'projet', 'plus'].indexOf(A.view()) >= 0) A.render(); };

  // à côté du nom d'un champ (page séquence) : une proposition en attente est signalée (plus de crayon par champ au jalon 4)
  const EN_ATTENTE = '<span class="chip warn">proposition en attente</span>';
  const caseEnAttente = (s, c) => attenteDe(seqText(s)).some(a => a.colonne === c.name.replace(/\s+/g, ' ').trim());
  W.cellBtn = (s, c) => (s.cells && dep() && caseEnAttente(s, c) ? ' ' + EN_ATTENTE : '');
  // sous le dépouillement de la page séquence : propositions en attente ; en mode Modifier, ajouter / supprimer la séquence
  W.seqHTML = function (s) {
    if (!s.cells || !dep()) return '';
    const d = dep(), seq = seqText(s);
    const att = attenteDe(seq).filter(a => a.type !== 'réponse à une question');
    const o = PROP.open && PROP.open.seq === s.id ? PROP.open : null;
    if (!att.length && !(PROP.ok && PROP.okSeq === s.id) && !o) return '';
    let h = `<div class="propzone" id="propZone">`;
    if (att.length) h += `<p class="hint" style="margin:0 0 8px"><span class="chip warn">${att.length} en attente</span> ${att.map(a => esc(a.type === 'cellule' ? a.colonne : a.type) + ' (' + esc(nomOu(a)) + ')').join(' · ')}${estAdmin() ? ' · <a href="#propositions">voir</a>' : ''}</p>`;
    if (PROP.ok && PROP.okSeq === s.id) h += `<p class="log" id="propOk" style="margin:0 0 8px">${esc(PROP.ok)}</p>`;
    if (!o) {
      return h + '</div>';
    }
    const dis = PROP.busy ? ' disabled' : '';
    const err = PROP.err ? `<p class="log err" id="propErr" style="margin:8px 0 0">${esc(PROP.err)}</p>` : '';
    const envoi = lab1 => `<div class="row"><button class="btn primary" type="button" data-act="webPropSend" id="propSend"${dis}>${lab1}</button><button class="btn" type="button" data-act="webPropClose"${dis}>Annuler</button>${PROP.busy ? '<span class="hint">Envoi au dépouillement…</span>' : ''}</div>`;
    if (o.mode === 'ajout') {
      h += `<div class="propform"><h3>${estAdmin() ? 'Ajouter' : 'Proposer'} une séquence après la séq. ${esc(seq || s.label)}</h3>
        <p class="hint" style="margin:0">Remplis ce qui est connu ; le reste se complète ensuite. La ligne est insérée sans couleur de fond (à colorer dans le dépouillement). La date de tournage vient des FDS et du PDT.</p>
        <div class="pgrid">${d.columns.filter(c => c.role !== 'tournage').map(c => `<label class="pl"><span class="label">${esc(c.name)}${c.key === d.roles.seq ? ' (obligatoire)' : ''}</span>${estSugg(c) ? `<input data-pv="${esc(c.key)}" list="sg-${esc(c.key)}" value="${esc(PROP.vals[c.key] || '')}" autocomplete="off"${dis}>${datalist(c)}${alerteHTML(c, PROP.vals[c.key] || '', `data-pvwarn="${esc(c.key)}"`)}` : `<textarea rows="1" data-pv="${esc(c.key)}"${c.key === d.roles.seq ? ' required' + (PROP.err ? ' aria-invalid="true" aria-describedby="propErr"' : '') : ''}${dis}>${esc(PROP.vals[c.key] || '')}</textarea>`}</label>`).join('')}</div>
        ${err}${estAdmin() ? envoi('Ajouter dans le dépouillement') : envoi('Envoyer la proposition')}</div>`;
    } else {
      const resume = d.columns.filter(c => s.cells[c.key]).map(c => c.name + ' : ' + s.cells[c.key]).join('\n');
      h += `<div class="propform"><h3>${estAdmin() ? 'Supprimer' : 'Proposer la suppression de'} la séq. ${esc(seq || s.label)}</h3>
        <div class="pl"><span class="label">Ligne ${s.row || ''} du dépouillement</span>${bloc(resume)}</div>${err}
        ${estAdmin() ? envoi('Supprimer la ligne du dépouillement') : envoi('Envoyer la proposition')}</div>`;
    }
    return h + '</div>';
  };
  // ---------- vitesse (A + B) : la copie locale suit les écritures, sans relire tout le Sheet ----------
  // B : le script renvoie la cellule ou la ligne écrite ; l'app corrige sa grille et republie.
  // A : une écriture de cellule s'affiche tout de suite ; elle est retirée si le script refuse (conflit, erreur).
  // Les appels partent un par un, dans l'ordre ; pas de relecture complète du Sheet tant qu'il en reste.
  // Version 18 : W.nEcritures compte les écritures parties depuis l'ouverture ; une lecture commencée avant l'une d'elles est ignorée.
  W.rev = 0; W.ecritures = 0; W.nEcritures = 0; W.relireApres = false;
  let chaine = Promise.resolve();
  function enchainer(f) {
    W.ecritures++; W.nEcritures++; PROP.lu = PROP.jlu = 0; majEcritures();
    const miens = essais.filter(e => !e.parti); miens.forEach(e => { e.parti = true; });
    const lever = () => { essais = essais.filter(e => miens.indexOf(e) < 0); };
    const p = chaine.then(f, f).then(r => { lever(); if (miens.length && W.payload) garderCopie(); return r; }, e => { lever(); throw e; });
    chaine = p.catch(() => {}).then(() => {
      if (--W.ecritures === 0) { majEcritures(); if (W.relireApres) { W.relireApres = false; refresh(true); } }
    });
    return p;
  }
  // Version 24 : un texte affiché avant la réponse du script (« essai ») n'entre pas dans la copie de l'appareil. Page fermée trop tôt, il
  // resterait sinon affiché ici comme s'il était écrit, alors que le Sheet ne l'a jamais reçu.
  let essais = [];
  function garderCopie() {
    let p = W.payload;
    if (essais.length && p && p.dep && p.dep.valeurs) {
      const v = p.dep.valeurs.slice(); p = Object.assign({}, p, { dep: Object.assign({}, p.dep, { valeurs: v }) });
      essais.slice().reverse().forEach(e => {
        const l = v[e.ligne - 1]; if (!l || String(l[e.col] == null ? '' : l[e.col]).trim() !== String(e.texte).trim()) return;
        v[e.ligne - 1] = l.slice(); v[e.ligne - 1][e.col] = e.avant;
      });
    }
    return put('projet', p);
  }

  // Version 24 : un texte envoyé est gardé sur l'appareil, avec sa clé, jusqu'à la réponse du script. App fermée avant : il repart à
  // l'ouverture suivante, pour le même compte ; la clé empêche de l'écrire deux fois. Le script oublie les clés au bout de 6 heures :
  // passé ce délai rien ne repart tout seul, le texte est remontré et la personne décide.
  const ENVOI_MAX = 5.5 * 3600 * 1000, enVol = new Set();
  let envoiN = 0, reprisePas = 0;
  function envoi(action, extra, saisie) {
    const contenu = JSON.stringify([action, extra]), cle = enSuspens.get(fnv(contenu) + contenu.length) || hasard();
    ls.set('envoi:' + cle, JSON.stringify({ cle, action, extra, saisie, email: W.email, le: Date.now(), n: ++envoiN }));
    enVol.add(cle);
    const fini = () => { enVol.delete(cle); ls.del('envoi:' + cle); };
    return enchainer(() => call(action, extra, cle)).then(r => { fini(); return r; }, e => { fini(); throw e; });
  }
  function envoisGardes() {
    const L = [];
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.indexOf('dep-web:envoi:') !== 0) continue;
        const e = JSON.parse(localStorage.getItem(k)); if (e && e.email === W.email && !enVol.has(e.cle)) L.push(e);
      }
    } catch (e) {}
    return L.sort((a, b) => a.le - b.le || a.n - b.n);
  }
  function reprendreEnvois() {
    if (Date.now() < reprisePas) return;
    const L = envoisGardes(); if (!L.length) return;
    let arret = false;
    L.forEach(x => {
      const oublier = () => ls.del('envoi:' + x.cle);
      if (Date.now() - x.le > ENVOI_MAX) { mettreEnAttente(x.saisie, 'L’app s’était fermée avant la réponse de Google. Ce texte n’est peut-être pas écrit : vérifie, puis envoie-le.'); oublier(); return; }
      enVol.add(x.cle);
      log('envoi repris : ' + x.action);
      enchainer(() => (arret ? Promise.reject(panne('PLUS_TARD', '')) : call(x.action, x.extra, x.cle))).then(rep => {
        oublier();
        if (W.payload) { if (rep.questions) W.payload.questions = rep.questions; if (rep.decors) W.payload.decors = rep.decors; }
        const rates = (rep.resultats || []).map((r, i) => ({ r, c: x.extra.lot[i] })).filter(({ r, c }) => !r.ok && !dejaEcrit(r, c.texte));
        if (rates.length) {
          const champs = {}; rates.forEach(({ r, c }) => { champs[c.colonne] = { avant: r.actuel != null ? r.actuel : c.avant, texte: c.texte, conflit: r.code === 'CONFLIT' }; });
          mettreEnAttente(Object.assign({}, x.saisie, { champs }), rates.map(({ r, c }) => c.colonne + ' : ' + r.message).join(' '));
        }
        if (!rates.length || rates.length < rep.resultats.length) toast('✓ <b>Enregistrement repris</b> · ' + esc(nomSaisie(x.saisie)) + ' · l’app s’était fermée avant la fin');
        PROP.liste = PROP.journal = null;
      }).catch(e => {
        if (e.code === 'PLUS_TARD') return;
        if (e.rep && dejaEcrit(e.rep, x.extra.texte)) return oublier();
        const expire = refusal(e);
        if (expire || ['HORS_LIGNE', 'SANS_REPONSE', 'OCCUPE', 'TROP_LONG'].indexOf(e.code) >= 0) {   // gardé, réessayé plus tard
          arret = true; reprisePas = expire ? 0 : Date.now() + 60000;
          if (W.payload) toast('⚠ <b>Pas encore enregistré</b> · ' + esc(nomSaisie(x.saisie)) + ' · gardé sur cet appareil, l’app réessaiera', 'ko');
          return;
        }
        oublier(); mettreEnAttente(x.saisie, e.message);
      }).finally(() => enVol.delete(x.cle));
    });
  }
  // la case contient déjà ce texte : l'envoi avait abouti
  const dejaEcrit = (r, texte) => r.code === 'INCHANGE' || (texte != null && r.actuel != null && nettoyer(r.actuel) === nettoyer(texte));

  // Version 24 : saisies pas encore enregistrées. {type: 'mod', seq, champs: {colonne: {avant, texte, conflit}}}, {type: 'question', …} ou
  // {type: 'texte', titre, lignes}. Celle de la fenêtre ouverte est gardée sur l'appareil à chaque frappe ; celles qui attendent (envoi refusé
  // pendant qu'une autre fenêtre est ouverte, page rechargée) se rouvrent l'une après l'autre, jamais par-dessus une autre saisie.
  let enReserve = [], saisiesDe = null, attenteN = 0;
  const RETROUVEE = 'Texte retrouvé : la page s’était rechargée avant l’envoi. Il n’est pas encore enregistré.';
  const nomSaisie = x => (x.titre ? x.titre : 'Séq. ' + x.seq + (x.type === 'question' ? ' · ' + (x.mode === 'poser' ? 'question' : 'réponse') : ' · ' + Object.keys(x.champs || {}).join(', ')));
  function lireSaisies() {
    if (!W.email || saisiesDe === W.email) return;
    saisiesDe = W.email; enReserve = [];
    try { enReserve = (JSON.parse(ls.get('saisies:' + W.email)) || []).map(x => Object.assign(x, { relue: true, err: x.err || RETROUVEE })); } catch (e) {}
  }
  function saisieCourante() {
    if (occupee() || !fenOuverte()) return null;
    const cols = (dep() || { columns: [] }).columns, nom = k => (cols.find(c => c.key === k) || {}).name;
    if (MOD) {
      const s = ((W.app && W.app.seqs()) || []).find(x => x.id === MOD.seq), champs = {};
      modChanges().forEach(k => { if (nom(k)) champs[nom(k)] = { avant: MOD.avant[k], texte: MOD.vals[k], conflit: !!MOD.conflits[k] }; });
      return s && Object.keys(champs).length ? { type: 'mod', seq: seqText(s), champs } : null;
    }
    if (QM.mode) return aSaisie() ? saisieQuestion() : null;
    if (CM.open && CM.s && nom(CM.col) && aSaisie()) return { type: 'mod', seq: seqText(CM.s), champs: { [nom(CM.col)]: { avant: CM.actuel != null ? CM.actuel : String(CM.s.cells[CM.col] || ''), texte: CM.texte } } };
    return null;
  }
  const saisieQuestion = () => ({ type: 'question', mode: QM.mode, seq: QM.seq, id: QM.id, colonne: QM.col ? { nom: QM.col.colonne, texte: QM.col.question } : null, libre: QM.libre, texte: QM.texte, pour: Object.assign({}, QM.pour), avant: QM.avant });
  function garderSaisies() {
    if (!W.email) return;
    lireSaisies();
    const L = [saisieCourante()].concat(enReserve).filter(Boolean);
    if (L.length) ls.set('saisies:' + W.email, JSON.stringify(L)); else ls.del('saisies:' + W.email);
  }
  function mettreEnAttente(x, err) {
    lireSaisies();
    enReserve.push(Object.assign({}, x, { err })); garderSaisies();
    if (fenOuverte()) toast('⚠ <b>Pas enregistré</b> · ' + esc(nomSaisie(x)) + ' · ton texte est gardé et se rouvrira quand tu fermeras cette fenêtre', 'ko');
    else ouvrirAttente();
  }
  function ouvrirAttente() {
    lireSaisies();
    if (!enReserve.length || fenOuverte() || !W.payload || !W.role || !W.app || !(W.app.seqs() || []).length) return;
    const a = document.activeElement;   // quelqu'un écrit dans la page : on attend
    if (a && a.closest('#main') && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio)$/.test(a.type)))) { setTimeout(ouvrirAttente, 2000); return; }
    // l'app dessine un moment après la lecture : on attend qu'elle montre le dépouillement d'aujourd'hui (10 s au plus)
    if (!W.app.montre((docs['meta/current'] || {}).assetId) && attenteN++ < 100) { setTimeout(ouvrirAttente, 100); return; }
    attenteN = 0;
    const x = enReserve.shift(), s = seqOf(x.seq || '');
    if (x.type === 'mod' && s && s.cells) {
      const avant = {}, vals = {}, conflits = {}, reste = Object.assign({}, x.champs);
      modCols().forEach(c => {
        const ici = String(s.cells[c.key] || ''), k = Object.keys(reste).find(n => nomPlie(n) === nomPlie(c.name)), ch = k != null && reste[k];
        avant[c.key] = vals[c.key] = ici; if (!ch) return;
        delete reste[k]; if (x.relue && nettoyer(ch.texte) === nettoyer(ici)) return;   // déjà écrit
        avant[c.key] = ch.avant; vals[c.key] = ch.texte; if (ch.conflit) conflits[c.key] = 1;
      });
      if (Object.keys(reste).length) enReserve.unshift(enTexte(Object.assign({}, x, { champs: reste }), 'Cette colonne n’est plus modifiable dans le dépouillement. ' + (x.err || '')));
      MOD = { seq: s.id, avant, vals, conflits, err: x.err || '' };
      if (modChanges().length) dessinerMod(); else { MOD = null; garderSaisies(); return ouvrirAttente(); }
    } else if (x.type === 'question' && (x.mode === 'poser' || trouverQ(x))) {
      const q = x.mode === 'poser' ? null : trouverQ(x);
      if (q && x.relue && nettoyer(q.reponse || '') === nettoyer(x.texte)) { garderSaisies(); return ouvrirAttente(); }
      Object.assign(QM, { mode: x.mode, seq: x.seq, id: x.id || '', col: q && q.col ? q : null, libre: !!x.libre, texte: x.texte, pour: Object.assign({ MES: false, DECO: false }, x.pour), avant: x.avant || '', err: x.err || '' });
      dessinerModal();
    } else {
      const t = enTexte(x, x.err);
      modal(`${fenTete('Texte pas enregistré', esc(t.titre), 'webAttFermer')}<p class="log err" style="margin:0">${esc(t.err)}</p><p class="hint" style="margin:0">Copie ce que tu veux garder : ce texte est effacé de l’appareil quand tu fermes.</p>
        ${t.lignes.map(([l, v]) => `<label class="pl"><span class="label">${esc(l)}</span><textarea rows="4" readonly>${esc(v)}</textarea></label>`).join('')}
        <div class="row wmfoot"><button class="btn primary" type="button" data-act="webAttFermer">Fermer</button></div>`);
    }
    garderSaisies();
  }
  const trouverQ = x => (x.colonne ? colQs().find(q => cleQ(q.seq, q.colonne, q.question) === cleQ(x.seq, x.colonne.nom, x.colonne.texte)) : questions().find(q => q.id === x.id));
  // ce qui n'a plus sa place dans l'app (séquence supprimée, colonne retirée, fiche, remarque) est montré tel quel, à copier
  const enTexte = (x, err) => (x.type === 'texte' ? Object.assign({}, x, { err }) : { type: 'texte', titre: nomSaisie(x), err: (x.type === 'mod' && !(seqOf(x.seq || '') || {}).cells ? 'Cette séquence n’est plus dans le dépouillement. ' : '') + (err || ''),
    lignes: x.type === 'mod' ? Object.keys(x.champs).map(k => [k, x.champs[k].texte]) : [[x.mode === 'poser' ? 'Question' : 'Réponse', x.texte]] });
  ['input', 'change'].forEach(t => window.addEventListener(t, e => { if (fen.contains(e.target)) garderSaisies(); }));   // window : après les écouteurs qui notent la saisie

  // le dépouillement relu tel qu'il est maintenant : après les écritures en cours, et après une lecture déjà commencée
  async function relire() {
    await chaine; while (W.fetching) await pause(200);
    await refresh(true); if (W.panne) throw panne('SANS_REPONSE', W.panne);
  }
  function majEcritures() {
    if (W.ecritures > 0) setMsg('Enregistrement dans le dépouillement…' + (W.ecritures > 1 ? ' (' + W.ecritures + ')' : ''), 'busy');
    else if (W.msgKind === 'busy' && /^Enregistrement/.test(W.msg)) setMsg('', '');
  }
  const grille = () => W.payload && W.payload.dep && W.payload.dep.valeurs;
  const propre = t => String(t == null ? '' : t).replace(/\r/g, '').replace(/\s+$/, '').replace(/^\s*\n/, '');
  const colIdx = key => Number(String(key).slice(1));
  function lireCellule(ligne, col) { const g = grille(), r = g && g[ligne - 1]; return r && r[col] != null ? String(r[col]) : ''; }
  // écrit dans la copie locale ; renvoie true si l'affichage change
  function poserCellule(ligne, col, texte) {
    const g = grille(); if (!g || !(ligne >= 1) || !(col >= 0)) return false;
    while (g.length < ligne) g.push([]);
    const r = g[ligne - 1]; while (r.length <= col) r.push('');
    if (String(r[col]).trim() === String(texte).trim()) return false;
    r[col] = texte; return true;
  }
  // fonds de couleur « ligne:colonne » (lignes comptées depuis 0) décalés après une insertion ou une suppression
  function decalerFonds(idx, delta) {
    const f = W.payload.dep.fonds; if (!f) return;
    const out = {};
    for (const k in f) {
      const [r, i] = k.split(':').map(Number);
      if (delta < 0 && r === idx) continue;
      out[(r >= idx + (delta < 0 ? 1 : 0) ? r + delta : r) + ':' + i] = f[k];
    }
    W.payload.dep.fonds = out;
    // cellules fusionnées « ligne:colonne:lignes:colonnes » décalées de la même façon (une fusion sur la ligne supprimée est oubliée)
    const fu = W.payload.dep.fusions;
    if (fu) W.payload.dep.fusions = fu.map(x => x.split(':').map(Number)).filter(m => !(delta < 0 && m[0] === idx))
      .map(m => (m[0] >= idx + (delta < 0 ? 1 : 0) ? [m[0] + delta].concat(m.slice(1)) : m).join(':'));
  }
  W.majLocale = () => majLocale();
  function majLocale() {
    W.rev++; W.payload.maj = new Date().toISOString();
    garderCopie();
    quandLibre(publish);
  }
  // ne pas redessiner l'écran sous les doigts de quelqu'un qui écrit (champ actif de la page) : on attend qu'il en sorte.
  // La recherche et les fenêtres sont hors de la page : elles ne sont pas redessinées, rien n'attend. Une case à cocher n'a pas de texte à perdre.
  let enAttenteLibre = null;
  function quandLibre(f) {
    const a = document.activeElement;
    if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || /^(checkbox|radio)$/.test(a.type) || !a.closest('#main')) { enAttenteLibre = null; return f(); }
    const premier = !enAttenteLibre; enAttenteLibre = f;
    if (premier) a.addEventListener('blur', () => setTimeout(() => { const g = enAttenteLibre; enAttenteLibre = null; if (g) quandLibre(g); }, 400), { once: true });
  }
  // version 20 : l'écran peut se redessiner pendant que quelqu'un cherche un fichier. Le champ ouvert n'est alors plus dans la page : le fichier
  // choisi passe à celui qui l'a remplacé, au lieu d'être perdu.
  let champFichier = null;
  document.addEventListener('click', e => {
    if (e.target.type !== 'file') return;
    champFichier = e.target;
    champFichier.onchange = () => {
      const ici = champFichier.isConnected ? null : document.getElementById(champFichier.id);
      if (ici) { ici.files = champFichier.files; ici.dispatchEvent(new Event('change', { bubbles: true })); }
    };
  });
  // version 18 : la copie de l'appareil a-t-elle encore les mêmes colonnes que le Sheet ? (une colonne ajoutée ou déplacée entre-temps
  // décalerait le texte affiché) ; sinon rien n'est posé et tout est relu
  const memesTitres = titres => { const g = grille(), h = g ? ligneTete(g, seqColName()) : -1; return h >= 0 && titres.every((t, i) => cleCol(t) === cleCol((g[h] || [])[i])); };
  const memeCase = c => {
    const g = grille(), h = g ? ligneTete(g, seqColName()) : -1; if (h < 0) return false;
    const iSeq = (g[h] || []).findIndex(t => cleCol(t) === cleCol(seqColName()));
    return (c.colonne == null || cleCol((g[h] || [])[c.col]) === cleCol(c.colonne)) && (c.seq == null || normSeq((g[c.ligne - 1] || [])[iSeq]) === normSeq(c.seq));
  };
  // B : applique ce que le script a écrit (cellule ou cellules, ligne ajoutée, ligne supprimée)
  function appliquer(rep) {
    const g = grille(); if (!g || !rep) return false;
    const cases = (rep.cellules || []).concat(rep.cellule || []);
    if (cases.some(c => !memeCase(c)) || (rep.ligneAjoutee && rep.ligneAjoutee.titres && !memesTitres(rep.ligneAjoutee.titres))) {
      log('le dépouillement a changé de colonnes ou de lignes : relecture');
      if (W.ecritures > 0) W.relireApres = true; else refresh(true);
      return true;
    }
    let change = false;
    cases.forEach(c => { change = poserCellule(c.ligne, c.col, c.texte) || change; });
    if (rep.ligneAjoutee && rep.ligneAjoutee.valeurs) { const a = rep.ligneAjoutee.apres; g.splice(a, 0, rep.ligneAjoutee.valeurs.slice()); decalerFonds(a, 1); change = true; }
    if (rep.ligneSupprimee) { const n = rep.ligneSupprimee; g.splice(n - 1, 1); decalerFonds(n - 1, -1); change = true; }
    if (change) majLocale();
    return !!(cases.length || rep.ligneAjoutee || rep.ligneSupprimee);
  }
  // A : affichage immédiat d'une cellule ; renvoie de quoi revenir en arrière
  function essayer(ligne, col, texte) {
    const e = { ligne, col, avant: lireCellule(ligne, col), texte };
    if (poserCellule(ligne, col, texte)) { essais.push(e); majLocale(); }
    return e;
  }
  function revenir(e, actuel) {
    if (!e) return;
    // seulement si la cellule montre encore notre essai (une autre écriture a pu passer depuis)
    if (String(lireCellule(e.ligne, e.col)).trim() !== String(e.texte).trim()) return;
    if (poserCellule(e.ligne, e.col, actuel != null ? actuel : e.avant)) majLocale();
  }
  W.vitesse = { enchainer, appliquer, essayer, revenir };

  function ouvrir(s, mode, colKey) {
    const d = dep(); if (!d || !s) return;
    PROP.open = { seq: s.id, mode, col: colKey || '' }; PROP.err = ''; PROP.ok = ''; PROP.vals = {};
    fermerModal(true);   // le formulaire d'ajout / suppression remplace la fenêtre Modifier (un seul bouton d'envoi à l'écran)
    rerenderSeq();
    setTimeout(() => { const el = document.getElementById('propZone'); if (!el) return; el.scrollIntoView({ block: 'center' }); const t = el.querySelector('.propform h3'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } }, 0);
  }
  const seqCourante = () => { const A = W.app; if (!A || A.view() !== 'seq') return null; const h = (location.hash || '').slice(1); return (A.seqs() || []).find(s => s.hash === h) || null; };
  // ajout ou suppression d'une séquence (depuis le mode Modifier)
  async function envoyer() {
    const s = seqCourante(), d = dep(), o = PROP.open;
    if (!s || !d || !o || PROP.busy) return;
    const seq = seqText(s), base = { seqColonne: seqColName() };
    let extra;
    if (o.mode === 'ajout') {
      const valeurs = {};
      d.columns.forEach(c => { if (nettoyer(PROP.vals[c.key])) valeurs[c.name] = nettoyer(PROP.vals[c.key]); });
      if (!(PROP.vals[d.roles.seq] || '').trim()) { PROP.err = 'Indique le numéro de la nouvelle séquence.'; rerenderSeq(); const el = document.querySelector(`[data-pv="${CSS.escape(d.roles.seq)}"]`); if (el) el.focus(); return; }
      extra = Object.assign(base, { type: 'ajout', apres: seq, apresLigne: s.row, valeurs });
    } else extra = Object.assign(base, { type: 'suppression', seq, ligne: s.row });
    PROP.busy = true; PROP.err = ''; rerenderSeq();
    try {
      const rep = await (o.mode === 'ajout' ? envoi('proposer', extra, { type: 'texte', titre: 'Séquence ' + extra.valeurs[seqColName()] + ' à ajouter après la ' + seq, lignes: Object.entries(extra.valeurs) }) : enchainer(() => call('proposer', extra)));
      if (setWho(rep)) publish();
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      const ecrit = rep.fait === 'ecrit', ajoutee = o.mode === 'ajout' ? nettoyer(PROP.vals[d.roles.seq]) : '';
      PROP.ok = !ecrit ? 'Proposition envoyée : un administrateur va la valider.' : ajoutee ? 'Séquence ' + ajoutee + ' ajoutée dans le dépouillement.' : '';
      PROP.okSeq = s.id; PROP.open = null; PROP.liste = null; MOD = null;
      // version 18 : la page d'une séquence supprimée n'existe plus : retour au tableau, avec ce qui s'est passé
      if (ecrit && !ajoutee && seqCourante() === s) { location.hash = '#sequences'; }
      if (ecrit) toast(ajoutee ? `✓ <b>Séquence ${esc(ajoutee)} ajoutée</b> · notée dans l’historique` : `✓ <b>Séquence ${esc(seq)} supprimée du dépouillement</b> · elle peut être remise depuis l’Historique`);
      if (ecrit && !appliquer(rep)) refresh(true);   // ancien script : relecture complète
    } catch (e) {
      if (!refusal(e)) PROP.err = e.message;
    } finally { PROP.busy = false; rerenderSeq(); }
  }
  // écran Propositions (#propositions)
  async function chargerPropositions(force) {
    if (!W.peut('journal') || PROP.lbusy || !W.jeton) return;
    if (!force && PROP.liste && Date.now() - PROP.lu < 20000) return;
    PROP.lbusy = true; PROP.lerr = '';
    let depassee = false;
    try {
      await chaine; const n0 = W.nEcritures, rep = await call('propositions');
      depassee = W.nEcritures !== n0;   // quelque chose a été écrit pendant la lecture : elle est refaite
      if (!depassee) { PROP.liste = rep.propositions; PROP.limite = rep.limite; PROP.lu = Date.now(); majAttente(); }
      if (setWho(rep)) publish();
    }
    catch (e) { if (!refusal(e)) PROP.lerr = e.message; }
    finally { PROP.lbusy = false; if (depassee) chargerPropositions(true); else quandLibre(rerenderSeq); }
  }
  function majAttente() {
    if (!W.payload || !PROP.liste) return;
    W.payload.attente = PROP.liste.filter(p => p.statut === 'en attente').map(p => ({ id: p.id, type: p.type, seq: p.seq, colonne: p.colonne, email: p.email, question: p.donnees && p.donnees.question }));
    renderMsg();
  }
  async function agir(action, extra, id) {
    if (PROP.enCours[id]) return;
    const p = PROP.liste && PROP.liste.find(x => x.id === id);
    let ess = null, ancien = null;
    // A : une validation de cellule s'affiche tout de suite (carte « validée », texte dans la séquence)
    if (action === 'decider' && extra.decision === 'valider' && p && p.type === 'cellule') {
      const d = dep(), c = d && d.columns.find(x => P.fold(x.name).trim() === P.fold(p.colonne).trim());
      const ligne = (d && d.rows.find(r => String(r.cells[d.roles.seq] || '').trim() === p.seq) || {}).row;
      if (c && ligne && (extra.force || !PROP.conflits[id])) ess = essayer(ligne, colIdx(c.key), propre(extra.texte != null ? extra.texte : p.texte));
      ancien = p.statut; p.statut = 'validée';
      if (W.payload && W.payload.attente) { W.payload.attente = W.payload.attente.filter(a => a.id !== id); renderMsg(); }
    }
    PROP.enCours[id] = 1; PROP.msg[id] = ess || ancien ? 'Validée ; enregistrement dans le dépouillement…' : ''; rerenderSeq();
    try {
      const rep = await enchainer(() => call(action, extra));
      if (rep.propositions) { PROP.liste = rep.propositions; PROP.lu = Date.now(); majAttente(); } else if (rep.relire) PROP.lu = 0;
      if (rep.questions && W.payload) { W.payload.questions = rep.questions; garderCopie(); }
      delete PROP.conflits[id]; delete PROP.armed[id];
      PROP.msg[id] = { validee: rep.statut === 'validée avec correction' ? 'Validée avec ta correction : écrite dans le dépouillement.' : 'Validée : écrite dans le dépouillement.', refusee: 'Refusée.', retiree: 'Proposition retirée.' }[rep.fait] || 'Fait.';
      delete PROP.edits[id];
      if (rep.fait === 'validee' && !appliquer(rep) && !ess) refresh(true);
    } catch (e) {
      if (ancien && p) { p.statut = ancien; if (W.payload) W.payload.attente = (W.payload.attente || []).concat([{ id: p.id, type: p.type, seq: p.seq, colonne: p.colonne, email: p.email }]); }
      revenir(ess, e.code === 'CONFLIT' && e.rep && e.rep.actuel != null ? e.rep.actuel : null);
      if (!refusal(e)) {
        PROP.msg[id] = '⚠ ' + e.message;
        if (e.code === 'CONFLIT') PROP.conflits[id] = e.rep && e.rep.actuel != null ? e.rep.actuel : true;
        if (e.code === 'DEJA_DECIDE') chargerPropositions(true);
      }
    } finally { delete PROP.enCours[id]; renderMsg(); quandLibre(rerenderSeq); }
  }
  const STAT = { 'en attente': 'warn', 'validée': 'ink', 'validée avec correction': 'ink', 'refusée': '', 'retirée': '' };
  const TYPE_CEL = ['cellule', 'réponse à une question'];
  // lieu de la séquence proposée : son décor, ou celui écrit dans la ligne à ajouter
  function decorPropose(p) {
    const s = seqOf(p.seq), v = (p.donnees && p.donnees.valeurs) || {}, k = Object.keys(v).find(x => cleCol(x) === 'DECOR');
    return s ? [s.decor, s.sous].filter(Boolean).join(' · ') : k ? String(v[k]) : '';
  }
  // version 25 : l'information à valider d'abord et en grand, sa colonne juste au-dessus, le texte d'avant dessous, puis le décor, puis la
  // personne et la séquence ; le texte à corriger (PROP.edits) s'ouvre à la demande
  function carte(p) {
    const admin = estAdmin(), att = p.statut === 'en attente', dis = PROP.enCours[p.id] ? ' disabled' : '';
    const conf = PROP.conflits[p.id] != null ? PROP.conflits[p.id] : p.conflit ? (p.actuel != null ? p.actuel : true) : null;
    const rq = p.type === 'réponse à une question', tableau = p.type === TYPE_TABLEAU, suppr = p.type === 'suppression de séquence', corr = PROP.edits[p.id];
    const quoi = p.type === 'cellule' ? p.colonne : rq ? 'Réponse à une question' : tableau ? 'Tableau à importer' : suppr ? 'Séquence à supprimer' : 'Séquence à ajouter';
    const bouton = (act, nom, cls) => `<button class="${cls || 'btn'}" type="button" data-act="${act}" data-id="${esc(p.id)}"${dis}>${nom}</button>`;
    const ligne = (nom, t) => `<p class="pavant"><span>${nom}</span> ${esc(t)}</p>`, info = suppr ? p.avant : p.ecrit && !tableau ? p.ecrit : p.texte, decor = tableau ? '' : decorPropose(p);
    let h = `<div class="pcard" data-pid="${esc(p.id)}"><div class="phead"><span class="pcol">${esc(quoi)}</span>${att ? '' : `<span class="chip ${STAT[p.statut] || ''}">${esc(p.statut)}</span>`}</div>
      <p class="pinfo${suppr ? ' psup' : ''}">${info ? esc(info) : '<span class="hint">Case vidée</span>'}</p>`;
    // version 14 : tableau envoyé par un contributeur ; l'administrateur relie les colonnes, voit l'aperçu, choisit
    if (tableau) h += p.ecrit ? `<p class="pavant">${esc(p.ecrit)}</p>` : '';
    else if (rq) h += ligne('Question :', p.question || p.colonne.replace(/^Question : /, '')) + (p.avant ? ligne('Avant :', p.avant) : '');
    else if (p.type === 'cellule') h += ligne('Avant :', p.avant || 'case vide');
    else if (!suppr && p.avant) h += `<p class="pavant">${esc(p.avant)}</p>`;
    h += `${decor ? `<p class="pdecor">${esc(decor)}</p>` : ''}<p class="hint pqui">${esc(nomOu(p))}${tableau ? '' : ' · séq. ' + seqLink(p.seq)} · ${esc(quand(p.date))}${p.decidePar ? ' · décidé par ' + esc(p.decideParNom || p.decidePar) + (p.decideLe ? ' le ' + esc(quand(p.decideLe)) : '') : ''}</p>`;
    if (att && conf != null) h += `<div class="ecartbox pconf" role="note"><b>⚠ Conflit</b> <span>${esc(p.conflit || 'Le dépouillement a changé depuis la proposition.')}</span>${conf !== true ? `<span class="label" style="display:block;margin-top:6px">État actuel de la cellule</span>${bloc(conf)}` : ''}</div>`;
    if (PROP.msg[p.id]) h += `<p class="log${/^⚠/.test(PROP.msg[p.id]) ? ' err' : ''}" style="margin:8px 0 0">${esc(PROP.msg[p.id])}</p>`;
    if (!att || !admin) return h + '</div>';
    if (corr != null) h += `<label class="pl"><span class="label">Ta correction</span><textarea rows="${Math.min(10, Math.max(2, corr.split('\n').length + 1))}" data-pedit="${esc(p.id)}"${dis}>${esc(corr)}</textarea></label>`;
    return h + `<div class="row">${tableau ? bouton('webPTableau', 'Préparer l’import ›', 'btn primary') + bouton('webPRefuser', 'Refuser')
      : bouton('webPValider', corr != null ? 'Valider la correction' : 'Valider', 'btn primary') + (conf != null ? bouton('webPForcer', PROP.armed[p.id] ? 'Confirmer : écrire quand même' : 'Valider quand même') : '')
        + (TYPE_CEL.includes(p.type) ? corr != null ? bouton('webPCorrFermer', 'Annuler la correction') : bouton('webPCorriger', 'Corriger') : '') + bouton('webPRefuser', 'Refuser')}</div></div>`;
  }
  // ouvre (texte) ou ferme (null) la correction d'une proposition
  function propCorriger(id, texte) {
    if (texte == null) delete PROP.edits[id]; else PROP.edits[id] = texte;
    rerenderSeq();
    const x = document.querySelector(`[data-pedit="${CSS.escape(id)}"]`) || document.querySelector(`[data-act="webPCorriger"][data-id="${CSS.escape(id)}"]`);
    if (x) { x.focus(); if (x.setSelectionRange) x.setSelectionRange(x.value.length, x.value.length); }
  }
  // jalon 4b : les propositions d'un même réimport Excel sont regroupées (« Tout valider (sauf conflits) », « Tout refuser »)
  function groupes(L) {
    const out = [], vu = {};
    L.forEach(p => {
      const imp = p.donnees && p.donnees.import;
      if (!imp) { out.push({ p }); return; }
      if (!vu[imp]) { vu[imp] = { imp, liste: [] }; out.push(vu[imp]); }
      vu[imp].liste.push(p);
    });
    return out;
  }
  function groupeImport(g) {
    const p0 = g.liste[0], d = p0.donnees || {}, admin = estAdmin(), lot = PROP.lots[g.imp] || {};
    const nConf = g.liste.filter(p => p.conflit || PROP.conflits[p.id] != null).length;
    const dis = lot.busy ? ' disabled' : '';
    return `<div class="pimport" data-imp="${esc(g.imp)}"><div class="phead"><span><b>Import de fichier</b>${d.fichier ? ' · ' + esc(d.fichier) : ''}</span><span class="chip warn">${g.liste.length} changement${g.liste.length > 1 ? 's' : ''}</span></div>
      <p class="hint" style="margin:4px 0 0">${esc(nomOu(p0))} · ${esc(quand(p0.date))}${d.telecharge ? ' · fichier téléchargé le ' + esc(quand(d.telecharge)) : ''}${nConf ? ` · <b>${nConf} conflit${nConf > 1 ? 's' : ''}</b>` : ''}</p>
      ${lot.msg ? `<p class="log${/^⚠/.test(lot.msg) ? ' err' : ''}" style="margin:8px 0 0">${esc(lot.msg)}</p>` : ''}
      ${admin ? `<div class="row"><button class="btn primary" type="button" data-act="webPLot" data-imp="${esc(g.imp)}" data-decision="valider"${dis}>Tout valider${nConf ? ' (sauf conflits)' : ''}</button><button class="btn" type="button" data-act="webPLot" data-imp="${esc(g.imp)}" data-decision="refuser"${dis}>Tout refuser</button>${lot.busy ? '<span class="hint">Écriture dans le dépouillement…</span>' : ''}</div>` : ''}
      <details${g.liste.length <= 6 ? ' open' : ''}><summary class="hint">Voir ${g.liste.length > 1 ? 'les ' + g.liste.length + ' changements' : 'le changement'} (validables un par un)</summary><div class="plist">${g.liste.map(carte).join('')}</div></details></div>`;
  }
  const LOT = 200;
  async function deciderLot(imp, decision) {
    const L = (PROP.liste || []).filter(p => p.statut === 'en attente' && p.donnees && p.donnees.import === imp);
    if (!L.length) return;
    const ids = L.filter(p => decision === 'refuser' || !(p.conflit || PROP.conflits[p.id] != null)).map(p => p.id);
    const lot = PROP.lots[imp] = { busy: true, msg: '' }; rerenderSeq();
    let ok = 0, ko = 0;
    try {
      for (let i = 0; i < ids.length; i += LOT) {   // version 18 : par blocs de 200, écrits en une fois ; la liste est relue à la fin
        const part = ids.slice(i, i + LOT), textes = {};
        part.forEach(id => { if (PROP.edits[id] != null) textes[id] = PROP.edits[id]; });
        lot.msg = (decision === 'valider' ? 'Validation' : 'Refus') + ' en cours : ' + Math.min(i + part.length, ids.length) + ' / ' + ids.length + '…'; rerenderSeq();
        const rep = await enchainer(() => call('deciderLot', { ids: part, decision, textes, sansListe: i + LOT < ids.length }));
        rep.resultats.forEach(r => { if (r.ok) ok++; else { ko++; if (r.code === 'CONFLIT') PROP.conflits[r.id] = true; } });
        if (rep.propositions) { PROP.liste = rep.propositions; PROP.lu = Date.now(); majAttente(); }
        if (rep.questions && W.payload) W.payload.questions = rep.questions;
      }
      const reste = L.length - ids.length + ko;
      lot.msg = (decision === 'valider' ? ok + ' validée' + (ok > 1 ? 's' : '') + ' et écrite' + (ok > 1 ? 's' : '') + ' dans le dépouillement' : ok + ' refusée' + (ok > 1 ? 's' : '')) + (reste ? ' · ' + reste + ' en attente (conflit ou erreur : à voir une par une)' : '') + '.';
      if (decision === 'valider' && ok) refresh(true);
    } catch (e) {
      if (!refusal(e)) lot.msg = '⚠ ' + (ok ? ok + ' déjà ' + (decision === 'valider' ? 'validée' : 'refusée') + (ok > 1 ? 's' : '') + '. ' : '') + e.message;
      if (ok) { PROP.liste = null; if (decision === 'valider') W.relireApres = true; }
    }
    finally { lot.busy = false; PROP.lotMsg = lot.msg; renderMsg(); quandLibre(rerenderSeq); }
  }
  W.propositionsHTML = function () {
    const head = `<div class="view-title"><h1 class="hprop">Propositions</h1><span class="vtbtns">${W.peut('journal') ? `${rafraichir('webPList', PROP.lbusy)}<a class="btn small" href="#journal" id="pHistLink">Historique ›</a>` : ''}</span></div>`;
    if (!W.peut('journal')) return head + '<div class="empty"><h2>Réservé aux administrateurs</h2><p>Les propositions sont validées par un administrateur.</p></div>';
    if (!PROP.liste) { if (!PROP.lerr) setTimeout(() => chargerPropositions(false), 0); return head + `<div class="empty"><h2>${PROP.lerr ? 'Liste indisponible' : 'Lecture des propositions…'}</h2><p>${esc(PROP.lerr || 'Onglet SOUMISSIONS du dépouillement.')}</p>${PROP.lerr ? '<div class="tips"><button class="btn" type="button" data-act="webPList">Réessayer</button></div>' : ''}</div>`; }
    // retours du 07/12 : plus de liste « Décidées récemment » ; une proposition décidée ici reste visible avec son résultat
    // jusqu'au prochain « Rafraîchir »
    const L = PROP.liste, nAtt = L.filter(p => p.statut === 'en attente').length, att = L.filter(p => p.statut === 'en attente' || PROP.msg[p.id]);
    const admin = estAdmin();
    // une proposition arrivée depuis la dernière lecture (l'onglet la compte déjà) : la liste est relue
    const neuves = ((W.payload && W.payload.attente) || []).map(a => a.id).filter(id => id && !L.some(p => p.id === id)).join();
    if (neuves && neuves !== PROP.neuves) { PROP.neuves = neuves; setTimeout(() => chargerPropositions(true), 0); }
    return head + `<div class="grid2" style="grid-template-columns:1fr">
      <section class="panel webpanel"><h2>${admin ? 'À valider' : 'En attente'} · ${nAtt}</h2>
        ${PROP.lotMsg ? `<p class="log${/^⚠/.test(PROP.lotMsg) ? ' err' : ''}" id="pLotMsg" style="margin:0 0 10px">${esc(PROP.lotMsg)}</p>` : ''}
        ${PROP.lerr ? `<p class="log err" id="pPanne" style="margin:0 0 10px">La liste n’a pas pu être relue : ${esc(PROP.lerr)}</p>` : ''}
        ${att.length ? `<div class="plist" id="pAtt">${groupes(att).map(g => g.imp ? groupeImport(g) : carte(g.p)).join('')}</div>` : '<p class="hint" style="margin:0">Aucune proposition en attente.</p>'}
      </section></div>`;
  };

  // écran Journal (#journal) : les écritures, par pages de 300 ; un administrateur annule une écriture ou tout un import.
  // Version 18 : tous les imports sont listés, même anciens ou interrompus ; une écriture est désignée par son identifiant
  // (par son numéro de ligne pour les plus anciennes, écrites avant la version 18).
  const cleJ = e => e.id || String(e.n);
  function journalRecu(rep) {   // les pages plus anciennes déjà affichées sont relues au clic suivant sur « Voir plus ancien »
    if (!rep.journal) { PROP.journal = null; return; }
    PROP.journal = rep.journal; PROP.jlu = Date.now(); PROP.imports = rep.imports || null; suiteJournal(rep);
  }
  // reste-t-il des écritures plus anciennes, et avant quelle ligne du JOURNAL les demander
  function suiteJournal(rep) {
    const der = rep.journal[rep.journal.length - 1];
    PROP.jsuite = !!rep.plusAncien && !!der; if (der) PROP.jancien = der.n;
  }
  async function chargerJournal(force) {
    if (!W.peut('journal') || PROP.jbusy || !W.jeton) return;
    if (!force && PROP.journal && Date.now() - PROP.jlu < 20000) return;
    PROP.jbusy = true; PROP.jerr = ''; PROP.jpanne = '';
    let depassee = false;
    try { await chaine; const n0 = W.nEcritures, rep = await call('journal'); depassee = W.nEcritures !== n0; if (!depassee) journalRecu(rep); }
    catch (e) { if (!refusal(e)) { PROP.jerr = e.message; if (PROP.journal) PROP.jpanne = e.message; } }
    finally { PROP.jbusy = false; if (depassee) chargerJournal(true); else rerenderSeq(); }
  }
  async function journalAncien() {
    if (PROP.jbusy || !PROP.jsuite) return;
    PROP.jbusy = true; PROP.jpanne = ''; rerenderSeq();
    const n0 = PROP.journal.length;
    try {
      const rep = await call('journal', { avantLigne: PROP.jancien }), vues = new Set(PROP.journal.map(cleJ));
      PROP.journal = PROP.journal.concat(rep.journal.filter(e => !vues.has(cleJ(e)))); suiteJournal(rep);
    } catch (e) { if (!refusal(e)) PROP.jpanne = e.message; }
    finally {
      PROP.jbusy = false; rerenderSeq();
      const suivante = document.querySelectorAll('#jList .jrow')[n0]; if (suivante) { suivante.tabIndex = -1; suivante.focus({ preventScroll: true }); }
    }
  }
  async function annuler(k, force) {
    if (PROP.jEnCours[k]) return;
    const e0 = PROP.journal && PROP.journal.find(x => cleJ(x) === k);
    if (!e0) return;
    let ess = null;
    const surDep = !e0.onglet || e0.onglet === 'DEPOUILLEMENT', numeros = e0.action === 'séquences renumérotées';
    if (surDep && !numeros && (force || PROP.jconf[k] == null)) {
      const d = dep(), c = d && d.columns.find(x => P.fold(x.name).trim() === P.fold(e0.colonne || '').trim());
      const ligne = d && (d.rows.find(r => String(r.cells[d.roles.seq] || '').trim() === String(e0.seq || '').trim()) || {}).row;
      if (c && ligne) ess = essayer(ligne, colIdx(c.key), e0.avant || '');
    }
    PROP.jEnCours[k] = 1; PROP.jmsg = ess ? 'Texte d’avant affiché ; enregistrement dans le dépouillement…' : ''; rerenderSeq();
    try {
      const rep = await enchainer(() => call('annuler', Object.assign(e0.id ? { id: e0.id } : { n: e0.n }, { seqColonne: seqColName(), force: !!force })));
      journalRecu(rep); delete PROP.jconf[k];
      const act = e0.action;
      PROP.jmsg = act === 'question posée' ? 'Annulé : la question est retirée de l’onglet QUESTIONS.'
        : act === 'séquence ajoutée' ? `Annulé : la séquence ${e0.seq} est retirée du dépouillement.`
        : act === 'séquence supprimée' ? `Annulé : la séquence ${e0.seq} est remise dans le dépouillement, à sa place.`
        : act === 'intention rangée' ? 'Annulé : l’intention est retirée des pages décors' + (e0.colonne && (rep.cellules || []).length ? ' et de ' + pl(rep.cellules.length, 'case') + ' du dépouillement' : '') + ((rep.laisses || []).length ? ', sauf :' : '.')
        : act === 'informations du projet' ? 'Annulé : les informations du projet reprennent leur texte d’avant.'
        : numeros ? 'Annulé : ces séquences ont repris leur numéro d’avant.'
        : rep.versions ? 'Annulé : le numéro de version d’avant est remis.'
        : rep.pdt !== undefined ? 'Annulé : le plan de travail d’avant est remis en place.'
        : 'Annulé : le texte d’avant est remis dans le dépouillement' + (e0.onglet && !surDep ? ' (onglet ' + e0.onglet + ')' : '') + '.';
      // jalon 4b : fiches décors (onglet DECORS) et questions (onglet QUESTIONS) annulables aussi
      if (act === 'intention rangée') PROP.laisses = rep.laisses || [];
      if (numeros) refresh(true);
      else if (rep.intentions && W.payload) { W.payload.intentions = rep.intentions; W.payload.reperage = rep.reperage; if (!appliquer(rep)) majLocale(); }
      else if (rep.versions) versionsRecues(rep);
      else if (rep.decors && W.payload) { W.payload.decors = rep.decors; majLocale(); }
      else if (rep.questions && W.payload) { W.payload.questions = rep.questions; majLocale(); }
      else if (rep.pdt !== undefined && W.payload) { W.payload.pdt = rep.pdt; majLocale(); }
      else if (rep.parametres && W.payload) { W.payload.parametres = rep.parametres; majLocale(); }
      else if (rep.ligneRetiree || rep.ligneRemise) { appliquer(rep); if (rep.ligneRemise) refresh(true); }   // séquence retirée ou remise tout de suite ; relecture pour les couleurs
      else if (surDep && !appliquer(rep) && !ess) refresh(true);
    }
    catch (e) {
      revenir(ess, e.code === 'CONFLIT' && e.rep && e.rep.actuel != null ? e.rep.actuel : null);
      if (!refusal(e)) { PROP.jmsg = '⚠ ' + e.message; if (e.code === 'CONFLIT') PROP.jconf[k] = e.rep && e.rep.actuel != null ? e.rep.actuel : ''; }
    }
    finally { delete PROP.jEnCours[k]; delete PROP.jarmed[k]; renderMsg(); quandLibre(rerenderSeq); }
  }
  // version 19 : nouveaux numéros validés par un administrateur, L = [{ s: séquence, a: nouveau numéro }] (écran #numeros, decales.js). L'écran attend
  // la relecture : numéros, questions et propositions changent ensemble. Rend { fait } ou { err }.
  W.renumeroter = async L => {
    try {
      const rep = await enchainer(() => call('renumeroter', { seqColonne: seqColName(), lignes: L.map(x => ({ de: seqText(x.s), ligne: x.s.row, a: x.a })) }));
      PROP.liste = PROP.journal = null; viserApres('nuT');
      await relire().catch(() => {});   // écrit, mais pas relu : le message en bas de l'écran propose de réessayer
      toast(`✓ <b>${pl(rep.n, 'séquence renumérotée', 'séquences renumérotées')}</b> · annulable dans l’Historique`);
      return { fait: true };
    } catch (e) {
      if (refusal(e)) return {};
      if (e.code === 'CONFLIT') refresh(true);
      return { err: e.message };
    }
  };
  const court = t => t.length > 160 ? t.slice(0, 160) + '…' : t;
  // tous les imports (liste envoyée par le script) ; script plus ancien : ceux des écritures affichées
  function importsJournal() {
    if (PROP.imports) return PROP.imports.map(g => Object.assign({ actifs: g.n - (g.annulees || 0) }, g));
    const out = [];
    PROP.journal.forEach(e => {
      if (!e.import || e.action === 'annulation') return;
      let g = out.find(x => x.id === e.import);
      if (!g) { g = { id: e.import, n: 0, actifs: 0, date: e.date, email: e.email, etat: 'terminé' }; out.push(g); }
      g.n++; if (!e.annulePar) g.actifs++;
    });
    return out;
  }
  function importLigne(g) {
    const pl = (n, t) => n + ' ' + t + (n > 1 ? 's' : ''), deja = g.n - g.actifs;
    const etat = g.etat === 'incomplet' ? '<span class="chip warn">incomplet</span>' : g.etat === 'en cours' ? '<span class="chip">en cours</span>' : !g.actifs && g.n ? '<span class="chip">annulé</span>'
      : g.etat === 'remplacé' ? '<span class="chip" title="Un autre tableau a pris la place de tout le dépouillement depuis">remplacé depuis</span>' : '';
    const M = g.remplace ? { fait: `tout le dépouillement remplacé : ${pl(g.remplace.lignes, 'séquence')} (${g.remplace.avant} avant)`, arret: 'Le remplacement s’est arrêté en route. Annule-le : le dépouillement revient comme avant.', annuler: 'Annuler le remplacement', confirmer: 'remettre l’état d’avant' }
      : g.couleurs != null ? { fait: 'couleurs reprises : ' + pl(g.couleurs, 'case'), arret: 'La reprise des couleurs s’est arrêtée en route. Annule-la : les couleurs reviennent comme avant.', annuler: 'Annuler la reprise des couleurs', confirmer: 'remettre les couleurs d’avant' }
      : { fait: pl(g.n, 'écriture'), arret: 'L’import s’est arrêté en route. Relance-le pour écrire le reste, ou annule ce qui a été écrit.', annuler: 'Annuler l’import', confirmer: 'annuler tout l’import' };
    const quoi = [esc(g.email), M.fait, (g.colonnes || []).length ? pl(g.colonnes.length, 'colonne') + ' créée' + (g.colonnes.length > 1 ? 's' : '') : '', deja && g.actifs ? deja + ' déjà annulée' + (deja > 1 ? 's' : '') : ''].filter(Boolean).join(' · ');
    return `<div class="li jrow" data-imp="${esc(g.id)}"><span class="label">${esc(quand(g.date))}</span><span><b>${esc(g.fichier || 'Import ' + g.id)}</b> ${etat}<br><span class="hint">${quoi}${g.membre && g.membre !== g.email ? ' · tableau de ' + esc(g.membre) : ''}</span>
        ${g.etat === 'incomplet' && g.actifs ? `<br><span class="hint">${M.arret}</span>` : ''}
        ${confImport(g.id, 'webJImpForcer') || (g.actifs && g.etat !== 'en cours' && g.etat !== 'remplacé' ? `<span class="row"><button class="btn small" type="button" data-act="webJImport" data-imp="${esc(g.id)}"${PROP.impBusy ? ' disabled' : ''}>${PROP.impArmed === g.id ? 'Confirmer : ' + M.confirmer : M.annuler}</button></span>` : '')}</span></div>`;
  }
  W.journalHTML = function () {
    const head = `<div class="view-title"><h1>Historique</h1><span class="vtbtns">${W.peut('journal') ? rafraichir('webJList', PROP.jbusy) : ''}<a class="btn small" href="#projet">‹ Projet</a></span></div>`;
    if (!W.peut('journal')) return head + '<div class="empty"><h2>Réservé aux administrateurs</h2></div>';
    if (!PROP.journal) { if (!PROP.jerr) setTimeout(() => chargerJournal(false), 0); return head + `<div class="empty"><h2>${PROP.jerr ? 'Historique indisponible' : 'Lecture de l’historique…'}</h2><p>${esc(PROP.jerr || 'Onglet JOURNAL du dépouillement.')}</p>${PROP.jerr ? '<div class="tips"><button class="btn" type="button" data-act="webJList">Réessayer</button></div>' : ''}</div>`; }
    const rows = PROP.journal.map(e => {
      const k = cleJ(e), conf = PROP.jconf[k], dis = PROP.jEnCours[k] ? ' disabled' : '';
      return `<div class="li jrow" data-j="${esc(k)}"><span class="label">${esc(quand(e.date))}</span><span><b>${esc(e.action)}</b>${e.seq ? ' · séq. ' + seqLink(e.seq) + (e.seqAlors && !/retirée\)$/.test(e.seq) ? ' (alors ' + esc(e.seqAlors) + ')' : '') : ''}${e.colonne && e.colonne[0] !== '(' ? ' · ' + esc(e.colonne) : ''} · <span class="hint">${esc(nomOu(e))}</span>
        ${e.avant || e.apres ? `<br><span class="jdiff">${e.avant ? `<del>${esc(court(e.avant))}</del> ` : ''}${e.apres ? `<ins>${esc(court(e.apres))}</ins>` : ''}</span>` : ''}
        ${e.propose ? `<br><span class="hint">Texte proposé : ${esc(court(e.propose))}</span>` : ''}${e.annulePar ? `<br><span class="chip">annulé par ${esc(e.annuleParNom || e.annulePar)}</span>` : ''}
        ${conf != null ? `<br><span class="chip warn">Conflit</span> <span class="hint">${e.onglet && e.onglet !== 'DEPOUILLEMENT' ? 'Contient' : 'La cellule contient'} maintenant : ${esc(court(conf || '(vide)'))}</span>` : ''}
        ${e.annulable && estAdmin() ? `<span class="row"><button class="btn small" type="button" data-act="webJAnnuler" data-j="${esc(k)}"${dis}>${PROP.jarmed[k] ? 'Confirmer l’annulation' : 'Annuler'}</button>${conf != null ? `<button class="btn small" type="button" data-act="webJForcer" data-j="${esc(k)}"${dis}>Annuler quand même</button>` : ''}</span>` : ''}</span></div>`;
    }).join('');
    const imports = estAdmin() ? importsJournal() : [], nImp = PROP.jImpTous ? imports.length : Math.min(imports.length, 5);
    const suite = PROP.jsuite ? `<div class="row"><button class="btn" type="button" data-act="webJSuite" id="jSuite"${PROP.jbusy ? ' disabled' : ''}>${PROP.jbusy ? 'Lecture…' : 'Voir plus ancien'}</button></div>` : '';
    return head + `${imports.length ? `<section class="panel webpanel"><h2>Imports · ${imports.length}</h2><div class="list" id="jImports">${imports.slice(0, nImp).map(importLigne).join('')}</div>${imports.length > nImp ? `<div class="row"><button class="btn small" type="button" data-act="webJImpTous" id="jImpTous">Voir les ${imports.length} imports</button></div>` : ''}</section>` : ''}<section class="panel webpanel"><h2>${PROP.journal.length} dernière${PROP.journal.length > 1 ? 's' : ''} écriture${PROP.journal.length > 1 ? 's' : ''}</h2>
      ${PROP.jmsg ? `<p class="log${/^⚠/.test(PROP.jmsg) ? ' err' : ''}" id="jMsg" style="margin:0 0 10px">${esc(PROP.jmsg)}</p>${listeDite(PROP.laisses)}` : ''}
      ${rows ? `<div class="list" id="jList">${rows}</div>` : '<p class="hint">Aucune écriture pour l’instant.</p>'}
      ${PROP.jpanne ? `<p class="log err" id="jPanne" style="margin:10px 0 0">${esc(PROP.jpanne)}</p>` : ''}${suite}
      <p class="hint" style="margin:10px 0 0">Onglet JOURNAL du dépouillement. ${estAdmin() ? 'Annuler remet le texte d’avant (cellule du dépouillement, champ d’une fiche décor, réponse à une question, informations du projet, plan de travail) si personne ne l’a modifié depuis ; une question sans réponse est retirée ; une séquence ajoutée est retirée, une séquence supprimée revient à sa place avec ses couleurs, une séquence renumérotée reprend son ancien numéro. L’annulation est elle-même notée.' : 'Un administrateur peut annuler une écriture : cellule, séquence ajoutée ou supprimée, fiche décor, question, réponse ou informations du projet.'}</p></section>`;
  };

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'propText') PROP.text = t.value;
    else if (t.dataset && t.dataset.pv) { PROP.vals[t.dataset.pv] = t.value; const c = dep() && dep().columns.find(x => x.key === t.dataset.pv); if (c && estSugg(c)) majAlerte(`[data-pvwarn="${CSS.escape(c.key)}"]`, c, t.value); }
    else if (t.dataset && t.dataset.pedit) PROP.edits[t.dataset.pedit] = t.value;
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webP"],[data-act^="webJ"]'); if (!b) return;
    const a = b.dataset.act, id = b.dataset.id;
    const p = id && PROP.liste ? PROP.liste.find(x => x.id === id) : null;
    if (a === 'webPropAjout' || a === 'webPropSuppr') {
      const s = seqCourante(), suite = () => ouvrir(s, a === 'webPropAjout' ? 'ajout' : 'suppression');
      if (fenOuverte()) quitterFenetre(suite); else suite();
    }
    else if (a === 'webPropClose') { PROP.open = null; PROP.err = ''; rerenderSeq(); }
    else if (a === 'webPropSend') envoyer();
    else if (a === 'webPList') { PROP.msg = {}; PROP.lotMsg = ''; chargerPropositions(true); }
    else if (a === 'webPValider' && p) agir('decider', { id, decision: 'valider', texte: PROP.edits[id] }, id);
    else if (a === 'webPCorriger' && p) propCorriger(id, p.texte);
    else if (a === 'webPCorrFermer') propCorriger(id, null);
    else if (a === 'webPForcer' && p) {
      if (!PROP.armed[id]) { PROP.armed[id] = 1; rerenderSeq(); return; }
      agir('decider', { id, decision: 'valider', force: true, texte: PROP.edits[id] }, id);
    }
    else if (a === 'webPRefuser' && p) agir('decider', { id, decision: 'refuser' }, id);
    else if (a === 'webPLot') {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = b.dataset.decision === 'valider' ? 'Confirmer : tout valider' : 'Confirmer : tout refuser'; b.classList.add('primary'); return; }
      deciderLot(b.dataset.imp, b.dataset.decision);
    }
    else if (a === 'webJList') { PROP.jmsg = ''; PROP.jerr = ''; chargerJournal(true); rerenderSeq(); }
    else if (a === 'webJSuite') journalAncien();
    else if (a === 'webJImpTous') { PROP.jImpTous = true; rerenderSeq(); }
    else if (a === 'webJAnnuler') { const k = b.dataset.j; if (!PROP.jarmed[k]) { PROP.jarmed[k] = 1; rerenderSeq(); return; } annuler(k, false); }
    else if (a === 'webJForcer') annuler(b.dataset.j, true);
  });

  // photos du dépouillement (dossier VERSIONS) : comparées avec la version lue par le bouton « Comparer » de la v4
  async function photoSnap(id) {
    const rep = await call('photo', { id });
    return snapshot(JSON.parse(rep.json).dep);
  }
  async function prendrePhoto() {
    const m = document.getElementById('webPhotoMsg'); if (m) m.textContent = 'Photo en cours…';
    try { const rep = await call('prendrePhoto'); if (W.payload) W.payload.photos = rep.photos; publish(); const m2 = document.getElementById('webPhotoMsg'); if (m2) m2.textContent = 'Photo gardée dans le dossier VERSIONS du Drive.'; }
    catch (e) { if (!refusal(e)) { const m2 = document.getElementById('webPhotoMsg'); if (m2) m2.textContent = e.message; } }
  }

  const epName = s => { const parts = (lastSnap && lastSnap.scen && lastSnap.scen.parts) || []; const p = parts.find(x => x.name === s.nom); return p ? 'Ép. ' + p.ep : '—'; };
  let lastSnap = null;

  // version 18 : la copie de l'appareil comprend le dépouillement et les scénarios (IndexedDB), les FDS et PDT lus et les derniers
  // écrans ouverts (localStorage)
  async function wipeLocal() {
    ls.del('who'); ls.del('scen-ids');
    try { Object.keys(localStorage).filter(k => /^(dep-web:envoi:|dep-web:saisies:|fds:|pdt:|dep-recent$|depouillement-prenom$)/.test(k)).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    await dbReady; try { await kv('clear'); } catch (e) {}
  }
  // efface la copie et ce qui est gardé en mémoire : plus rien du projet à l'écran
  function oublierTout() {
    fermerModal(true); enReserve = []; saisiesDe = null; essais = [];
    W.payload = null; W.scen = {}; W.scenErr = {}; W.role = ''; W.droits = []; W.etape = { connexion: false, pret: false }; W.premiere = true; lastSnap = null; docs = {};
    Object.assign(PERS, { liste: null, demandes: [], proprio: '', edits: {}, ok: '', err: '' }); Object.assign(PROP, { open: null, liste: null, journal: null, imports: null, msg: {}, edits: {}, conflits: {}, lots: {}, lotMsg: '', ok: '' });
    Object.assign(EM, { prefs: null, form: null, ok: '', err: '' }); Object.assign(INFO, { edit: false, avant: null, lignes: [] }); Object.assign(XL, { analyse: null, ok: '', err: '' });
    impReset(); IMP.memo = null; IMP.soumission = ''; if (W.oublierPdt) W.oublierPdt(); if (W.oublierReperage) W.oublierReperage();
    if (W.app && W.app.oublier) W.app.oublier();
    const fini = wipeLocal();
    setMsg('', ''); publish();
    return fini;
  }
  async function deconnecter(b) {
    const gardes = W.ecritures ? 0 : envoisGardes().length + enReserve.length;
    const reste = [W.noteEnAttente ? W.noteEnAttente() : '', gardes ? 'effacer aussi ' + gardes + ' texte' + (gardes > 1 ? 's' : '') + ' pas enregistré' + (gardes > 1 ? 's' : '') : ''].filter(Boolean).join(', ');
    if (reste && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirmer : ' + reste; b.classList.add('primary'); return; }
    if (W.ecritures > 0) { b.disabled = true; toast('Fin de l’enregistrement en cours, puis déconnexion…'); await chaine; }
    if (W.notifsDepart) await W.notifsDepart();   // cet appareil ne reçoit plus rien pour ce compte
    dropJeton(); W.email = ''; await oublierTout();
    log('déconnecté, copie de l’appareil effacée');
    showLogin('Déconnecté. La copie du dépouillement est effacée de cet appareil.');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="web"]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'webReload') refresh(true);
    else if (a === 'webPhoto') prendrePhoto();
    else if (a === 'webLogin') showLogin('');
    else if (a === 'webLogout') deconnecter(b);
    else if (a === 'webWipe') { if (b.dataset.armed) { wipeLocal().then(() => { dropJeton(); location.reload(); }); } else { b.dataset.armed = '1'; b.textContent = 'Confirmer : effacer'; b.classList.add('primary'); } }
    else if (a === 'webPReload') { PERS.ok = ''; chargerPersonnes(true); }
    else if (a === 'webPAdd') {
      const f = PERS.form, email = f.email.trim().toLowerCase();
      PERS.ok = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { PERS.err = 'Indique une adresse e-mail valide.'; rerender(); return; }
      if (!f.role) { PERS.err = 'Choisis un rôle.'; rerender(); return; }
      changerPersonne('ajouterPersonne', Object.assign({ email, role: f.role, nom: f.nom.trim() }, f.reperage && f.role !== 'administrateur' ? { reperage: true } : {}, f.chef && f.role !== 'administrateur' ? { chef: true } : {}), email + ' ajouté(e) : ' + ROLE_LAB[f.role].toLowerCase() + '.');
    }
    else if (a === 'webDAccepter') {
      const em = b.dataset.email, r = PERS.demRole[em];
      if (!r) { PERS.err = 'Choisis le rôle à donner à ' + em + '.'; rerender(); return; }
      changerPersonne('accepterAcces', Object.assign({ email: em, role: r, nom: (PERS.demNom[em] || '').trim() }, PERS.demRep[em] && r !== 'administrateur' ? { reperage: true } : {}, PERS.demChef[em] && r !== 'administrateur' ? { chef: true } : {}), em + ' ajouté(e) : ' + ROLE_LAB[r].toLowerCase() + '.');
    }
    else if (a === 'webDRefuser') {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirmer le refus'; b.classList.add('primary'); return; }
      changerPersonne('refuserAcces', { email: b.dataset.email }, 'Demande de ' + b.dataset.email + ' refusée.');
    }
    else if (a === 'webPSave') { const em = b.dataset.email, r = PERS.edits[em]; if (r) changerPersonne('modifierPersonne', { email: em, role: r }, em + ' est maintenant ' + ROLE_LAB[r].toLowerCase() + '.'); }
    else if (a === 'webPDel') {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirmer le retrait'; b.classList.add('primary'); return; }
      changerPersonne('retirerPersonne', { email: b.dataset.email }, b.dataset.email + ' retiré(e) de la liste.');
    }
    else if (a === 'webDiag') {
      const t = JSON.stringify(Object.assign({}, W.diag, { email: W.email, role: W.role, droits: W.droits, lu: W.payload && W.payload.lu, scenarios: Object.values(W.scen).map(s => s.nom + ' : ' + s.scenes.length), erreurs: W.scenErr }), null, 1);
      const m = document.getElementById('webDiagMsg');
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { if (m) m.textContent = 'Copié.'; }, () => { if (m) m.textContent = t; });
    }
  });

  // =====================================================================================
  // Jalon 4
  // =====================================================================================
  const toastQ = [];
  function toast(t, kind) {
    const el = document.getElementById('webToast');
    el.className = 'webtoast ' + (kind || 'ok'); el.innerHTML = t; el.hidden = false;
    annoncer(el.textContent);
    clearTimeout(toastQ[0]); toastQ[0] = setTimeout(() => { el.hidden = true; }, Math.max(kind === 'ko' ? 8000 : 4000, 70 * el.textContent.length));
  }
  W.toast = toast;
  // retours du 07/12/2026 : « Relire » devient « Rafraîchir », avec la flèche qui tourne
  const fleche = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  function rafraichir(act, busy, id) { return `<button class="btn small rafr" type="button" data-act="${act}"${id ? ` id="${id}"` : ''}${busy ? ' disabled' : ''}>${fleche}<span>Rafraîchir</span></button>`; }
  W.rafraichir = rafraichir;
  const crayon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';

  // ---------- page séquence : un seul bouton « Modifier » (maquettes M1 validées le 04/12/2026) ----------
  // Tous les champs permis deviennent modifiables d'un coup ; rien n'est envoyé avant le bouton du bas.
  // Administrateur : « Écrire dans le Sheet » (direct) ; contributeur : « Envoyer » (une proposition par champ).
  // Tout part en un seul appel (proposerLot). DATE TOURNAGE et numéro de séquence : lecture seule.
  let MOD = null;
  W.mod = () => MOD;
  const enModSeq = s => !!(MOD && s && s.cells && MOD.seq === s.id);
  // retours du 07/12/2026 : la modification s'ouvre dans une fenêtre ; la page séquence reste en lecture
  W.enModSeq = () => false;
  W.enMod = () => false;
  const modCols = () => { const d = dep(); return d ? d.columns.filter(peutCol) : []; };
  W.modBtn = function (s) {
    if (!s || !s.cells || !modCols().length) return '';
    return `<div class="modrow"><button class="btn modbtn" type="button" data-act="webModOn" id="modOn" aria-label="Modifier cette séquence" title="Modifier">${crayon}</button></div>`;
  };
  // version 24, téléphone : appuyer sur un texte de la page séquence ouvre la fenêtre sur ce champ (le crayon reste)
  W.champMod = (s, c) => (s.cells && peutCol(c) ? ` data-champ="${esc(c.key)}"` : '');
  document.addEventListener('click', e => {
    const d = e.target.closest('dd[data-champ]');
    if (!d || e.target.closest('a, button') || fenOuverte() || !window.matchMedia('(max-width: 760px)').matches || !window.getSelection().isCollapsed) return;
    modOuvrir(seqCourante(), d.dataset.champ);
  });
  function modOuvrir(s, cle) {
    if (!s || !s.cells) return;
    const avant = {}; modCols().forEach(c => { avant[c.key] = String(s.cells[c.key] || ''); });
    MOD = { seq: s.id, avant, vals: Object.assign({}, avant), err: '', conflits: {} };
    PROP.open = null; PROP.ok = '';
    dessinerMod(cle);
  }
  // fenêtre « Modifier » : tous les champs permis, puis « Écrire dans le dépouillement » (admin) ou « Envoyer » (contributeur)
  function dessinerMod(cle) {
    const s = MOD && ((W.app && W.app.seqs()) || []).find(x => x.id === MOD.seq);
    if (!s) return modal('');
    const peutSeq = W.peut('proposerSequence'), admin = estAdmin();
    modal(`${fenTete('Modifier · Séq. ' + esc(seqText(s) || s.label), esc([s.decor, s.sous, effLab(s)].filter(Boolean).join(' · ')), 'webModCancel')}
      <p class="hint" style="margin:0">${admin ? 'Rien n’est écrit avant « Écrire dans le dépouillement ».' : 'Rien n’est envoyé avant « Envoyer » : chaque champ modifié devient une proposition, validée par un administrateur.'}</p>
      ${MOD.err ? `<p class="log err" id="modErr" style="margin:0">${esc(MOD.err)}</p>` : ''}
      <dl class="fields modfields">${dep().columns.map(c => modDD(s, c)).join('')}</dl>
      ${peutSeq ? `<div class="row"><button class="btn small" type="button" data-act="webPropAjout">${admin ? 'Ajouter' : 'Proposer'} une séquence après</button><button class="btn small" type="button" data-act="webPropSuppr">${admin ? 'Supprimer' : 'Proposer la suppression de'} cette séquence</button></div>` : ''}
      <div class="row wmfoot modbar" id="modBar"><span class="modcount" id="modCount">${esc(modBarTxt())}</span><span class="modbtns"><button class="btn" type="button" data-act="webModCancel">Annuler</button><button class="btn primary" type="button" data-act="webModSend" id="modSend">${admin ? 'Écrire dans le dépouillement' : 'Envoyer'}</button></span></div>`, cle ? `[data-mod="${CSS.escape(cle)}"]` : '[data-mod]');
  }
  const modChanges = () => MOD ? Object.keys(MOD.vals).filter(k => nettoyer(MOD.vals[k]) !== nettoyer(MOD.avant[k])) : [];
  W.modDD = () => '';   // la page séquence reste en lecture (champs modifiables dans la fenêtre)
  function modDD(s, c) {
    if (!enModSeq(s)) return '';
    const k = champ(c), d = dep();
    const ro = (txt, note) => `<dt>${esc(c.name)}${note ? ` <span class="modnote">· ${note}</span>` : ''}</dt><dd class="modro">${txt ? esc(txt) : '<span class="hint">(vide)</span>'}</dd>`;
    if (!k) return ro(s.cells[c.key], 'non modifiable ici');
    if (k === 'tournage') return ro(s.cells[c.key], 'vient des FDS et du PDT');
    if (!peutCol(c)) return ro(s.cells[c.key], 'réservé aux administrateurs');
    const v = MOD.vals[c.key] != null ? MOD.vals[c.key] : String(s.cells[c.key] || ''), av = MOD.avant[c.key] || '';
    const ch = nettoyer(v) !== nettoyer(av), conf = MOD.conflits[c.key];
    const rows = Math.min(8, Math.max(1, Math.ceil(v.length / 60), v.split('\n').length));
    // jalon 4b : DÉCOR, SOUS-DÉCOR, EFFET, LIEU, RÉGION : noms déjà écrits proposés, nom proche signalé
    const saisie = estSugg(c) && v.indexOf('\n') < 0 ? `<input class="modta" data-mod="${esc(c.key)}" list="sg-${esc(c.key)}" value="${esc(v)}" aria-label="${esc(c.name)}" autocomplete="off">${datalist(c)}${alerteHTML(c, v, `data-modwarn="${esc(c.key)}"`)}`
      : `<textarea class="modta" data-mod="${esc(c.key)}" rows="${rows}" aria-label="${esc(c.name)}">${esc(v)}</textarea>`;
    return `<dt>${esc(c.name)}<span class="modtag" data-modtag="${esc(c.key)}"${ch ? '' : ' hidden'}> · modifié</span>${conf ? ' <span class="chip warn">conflit</span>' : ''}</dt>
      <dd class="moddd${d && c.key === d.roles.action ? ' act' : ''}">${saisie}
      <div class="modavant" data-modavant="${esc(c.key)}"${ch ? '' : ' hidden'}>Avant : ${av ? esc(av) : '(vide)'}${!estAdmin() ? ' · sera proposé' : ''}</div></dd>`;
  };
  function modBarTxt() {
    const n = modChanges().length;
    return n ? n + (estAdmin() ? ' champ' + (n > 1 ? 's' : '') + ' modifié' + (n > 1 ? 's' : '') : ' proposition' + (n > 1 ? 's' : '')) : 'Aucun champ modifié';
  }
  // retours du 07/12/2026 : en-tête et barre du mode Modifier dans la fenêtre (dessinerMod), plus de motif
  function modMaj(key) {
    const ch = nettoyer(MOD.vals[key]) !== nettoyer(MOD.avant[key]);
    const t = document.querySelector(`[data-modtag="${CSS.escape(key)}"]`), a = document.querySelector(`[data-modavant="${CSS.escape(key)}"]`);
    if (t) t.hidden = !ch; if (a) a.hidden = !ch;
    const c = dep() && dep().columns.find(x => x.key === key); if (c && estSugg(c)) majAlerte(`[data-modwarn="${CSS.escape(key)}"]`, c, MOD.vals[key]);
    const n = document.getElementById('modCount'); if (n) n.textContent = modBarTxt();
  }
  async function modEnvoyer() {
    // la séquence est celle de la fenêtre : elle peut s'être rouverte (envoi raté) alors qu'on regarde déjà une autre page
    const s = MOD && ((W.app && W.app.seqs()) || []).find(x => x.id === MOD.seq), d = dep();
    if (!s || !d) return;
    const keys = modChanges();
    if (!keys.length) { MOD.err = 'Aucun champ modifié : rien à écrire.'; dessinerMod(); return; }
    const seq = seqText(s), admin = estAdmin(), m = MOD;
    const cols = keys.map(k => d.columns.find(c => c.key === k)).filter(Boolean);
    const lot = cols.map(c => ({ type: 'cellule', seqColonne: seqColName(), seq, ligne: s.row, colonne: c.name, champ: champ(c), avant: m.avant[c.key], texte: nettoyer(m.vals[c.key]) }));
    // A : affichage immédiat (admin) ; propositions comptées tout de suite (contributeur)
    const ess = admin ? cols.map(c => essayer(s.row, colIdx(c.key), nettoyer(m.vals[c.key]))) : [];
    const tmp = admin ? [] : cols.map((c, i) => ({ id: 'envoi-' + Date.now() + '-' + i, type: 'cellule', seq, colonne: c.name, email: W.email }));
    if (tmp.length && W.payload) { W.payload.attente = (W.payload.attente || []).concat(tmp); }
    const saisie = (L, plus) => ({ type: 'mod', seq, champs: Object.fromEntries(L.map((c, i) => [c.name, Object.assign({ avant: m.avant[c.key], texte: m.vals[c.key] }, plus && plus[i])])) });
    PROP.ok = ''; fermerModal(); rerenderSeq();
    setMsg('Enregistrement dans le dépouillement… ' + cols.length + ' modification' + (cols.length > 1 ? 's' : '') + ' · Séq. ' + seq, 'busy');
    let rep;
    try {
      rep = await envoi('proposerLot', { lot }, saisie(cols));
    } catch (e) {
      if (W.payload) W.payload.attente = (W.payload.attente || []).filter(x => tmp.indexOf(x) < 0);
      ess.forEach(x => revenir(x, null));
      const expire = refusal(e); if (expire && !W.payload) return;
      if (!expire) setMsg('', '');
      quandLibre(rerenderSeq);
      mettreEnAttente(saisie(cols), expire ? 'Ta connexion a expiré : reconnecte-toi, ton texte est gardé.' : e.message + ' Ta saisie est gardée ici.'); return;
    }
    setMsg('', '');
    if (setWho(rep)) publish();
    if (W.payload && rep.attente) W.payload.attente = rep.attente;
    const ok = [], ko = [];
    rep.resultats.forEach((r, i) => {
      const c = cols[i];
      if (r.ok) { ok.push(c.name); if (r.cellule) appliquer({ cellule: r.cellule }); }
      else { if (ess[i]) revenir(ess[i], r.code === 'CONFLIT' && r.actuel != null ? r.actuel : null); ko.push({ c, r }); }
    });
    if (ko.length) {
      // le mode Modifier revient avec les champs refusés, saisie gardée, état actuel de la cellule en « Avant »
      mettreEnAttente(saisie(ko.map(x => x.c), ko.map(({ r }) => (r.code === 'CONFLIT' && r.actuel != null ? { avant: r.actuel, conflit: true } : {}))),
        ko.map(({ c, r }) => c.name + ' : ' + r.message).join(' ') + (ko.some(x => x.r.code === 'CONFLIT') ? ' L’état actuel de la cellule est affiché sous « Avant » ; ta saisie est gardée.' : ''));
    }
    PROP.okSeq = s.id; PROP.liste = null;
    renderMsg(); quandLibre(rerenderSeq);
    if (ok.length) toast(admin ? `✓ <b>Écrit dans le dépouillement</b> · Séq. ${esc(seq)} · ${esc(ok.join(', '))} · noté dans l’historique` : `✓ <b>Proposition${ok.length > 1 ? 's' : ''} envoyée${ok.length > 1 ? 's' : ''}</b> · Séq. ${esc(seq)} · ${esc(ok.join(', '))} · un administrateur va valider`, 'ok');
  }

  // ---------- questions : onglet QUESTIONS (une ligne par question) ----------
  // Poser : tout le monde, sans validation. Répondre : contributeur = proposition validée par un admin, admin = direct.
  const QCOLS = { ID: 'id', SEQUENCE: 'seq', QUESTION: 'question', POUR: 'pour', 'POSEE PAR': 'par', 'POSEE LE': 'le', REPONSE: 'reponse', 'REPONDU PAR': 'rpar', 'REPONDU LE': 'rle', COLONNE: 'surColonne' };
  function questions() {
    const rows = (W.payload && W.payload.questions) || [];
    if (!rows.length) return [];
    const h = rows[0].map(x => P.fold(x).toUpperCase().replace(/\s+/g, ' ').trim());
    return rows.slice(1).map((r, i) => { const o = { n: i + 2 }; h.forEach((k, j) => { if (QCOLS[k]) o[QCOLS[k]] = String(r[j] == null ? '' : r[j]).trim(); }); return o; })
      .filter(q => q.id && q.question);
  }
  W.questions = questions;
  const normSeq = t => String(t || '').toUpperCase().replace(/\s+/g, '');
  // version 24 : la réponse à une question écrite dans une colonne du dépouillement est une ligne de l'onglet QUESTIONS qui nomme la colonne
  // (surColonne). Elle s'affiche sous la question ; si le texte de la case a changé depuis, elle reste visible comme une question à part.
  const texteQ = t => String(t == null ? '' : t).replace(/\r/g, '').trim(), cleQ = (seq, col, texte) => [normSeq(seq), nomPlie(col), texteQ(texte)].join('|');
  function questionsAPart() {
    const L = questions(); if (!L.some(q => q.surColonne)) return L;
    const cases = new Set(colQs().map(q => cleQ(q.seq, q.colonne, q.question)));
    return L.filter(q => !q.surColonne || (q.reponse && !cases.has(cleQ(q.seq, q.surColonne, q.question))));
  }
  const repondColonnes = () => { const v = /^v(\d+)/.exec((W.payload && W.payload.version) || ''); return Math.max(W.scriptN || 0, v ? +v[1] : 0) >= SCRIPT_REPONSES; };
  const qDe = s => { const n = normSeq(seqText(s) || s.label); return questionsAPart().filter(q => normSeq(q.seq) === n); };
  const pourTags = q => (q.pour || '').split(/[,;\/]+/).map(x => x.trim()).filter(Boolean).map(x => `<span class="qpour">${esc(P.fold(x).toUpperCase() === 'DECO' ? 'DÉCO' : x.toUpperCase())}</span>`).join('');
  const qAttente = q => ((W.payload && W.payload.attente) || []).some(a => a.type === 'réponse à une question' && (q.col ? !!a.surColonne && cleQ(a.seq, a.surColonne.nom, a.surColonne.texte) === cleQ(q.seq, q.colonne, q.question) : a.question === q.id));
  function qItem(q, avecSeq) {
    const s = avecSeq ? seqOf(q.seq) : null;
    return `<div class="qitem ${q.reponse ? 'rep' : 'ouv'}" data-qid="${esc(q.id)}">
      ${avecSeq ? `<div class="qseq">Séq. ${seqLink(q.seq)}${s ? ` <span class="hint">${esc([s.decor, s.sous, effLab(s)].filter(Boolean).join(' · '))}</span>` : ` <span class="hint">n’est plus dans le dépouillement${estAdmin() ? ', <a href="#projet">rattache cette question</a>' : ''}</span>`}</div>` : ''}
      <div class="qline">${pourTags(q)}<span class="qtxt">${esc(q.question)}</span>${!q.reponse && W.peut('repondreQuestion') ? `<button class="btn small" type="button" data-act="webQRep" data-id="${esc(q.id)}">Répondre</button>` : ''}</div>
      <div class="qmeta hint">${q.surColonne ? 'Était écrite dans le dépouillement · colonne ' + esc(q.surColonne) : 'Posée par ' + esc(q.par || '?')}${q.le ? ' · ' + esc(q.le) : ''}${enAttenteQ(q)}</div>
      ${reponseHTML(q, `data-id="${esc(q.id)}"`)}</div>`;
  }
  const enAttenteQ = q => (qAttente(q) ? ' · <span class="chip warn">réponse en attente de validation</span>' : '');
  const reponseHTML = (q, ref) => (q.reponse ? `<div class="qrep"><span class="label">Réponse · ${esc(q.rpar || '?')}${q.rle ? ' · ' + esc(q.rle) : ''}</span><div>${esc(q.reponse)}</div>${W.peut('valider') ? `<button class="btn small" type="button" data-act="webQRep" ${ref}>Modifier la réponse</button>` : ''}</div>` : '');
  const effLab = s => [s.ie, s.mo].filter(Boolean).join(' · ');
  // retours du 07/12/2026 (option B) : les colonnes QUESTIONS du dépouillement (QUESTIONS MES, QUESTIONS DECO…) sont des questions
  // comme celles de l'onglet QUESTIONS, au même niveau ; étiquette MES ou DÉCO d'après le nom de la colonne ; texte tel qu'écrit.
  // Version 24 : elles se répondent comme les autres (avant, seulement dans le dépouillement) ; la case du tableau ne change pas.
  const pourCol = nom => { const f = ' ' + P.fold(nom).toUpperCase().replace(/[^A-Z]+/g, ' ') + ' '; return / MES /.test(f) ? 'MES' : / DECO /.test(f) ? 'DECO' : ''; };
  function colQs(L) {
    const d = dep(); if (!d) return [];
    const out = [], rep = new Map(questions().filter(q => q.surColonne && q.reponse).map(q => [cleQ(q.seq, q.surColonne, q.question), q]));
    (L || (W.app && W.app.seqs ? W.app.seqs() : [])).forEach(s => (s.questions || []).forEach(x => {
      const c = d.columns.find(y => y.key === x.k); if (!c || !String(x.v || '').trim()) return;
      const seq = seqText(s) || s.label, r = rep.get(cleQ(seq, c.name, x.v)) || {};
      out.push({ col: true, s, seq, colonne: c.name, pour: pourCol(c.name), question: String(x.v).trim(), reponse: r.reponse || '', rpar: r.rpar, rle: r.rle });
    }));
    return out;
  }
  W.colQs = colQs;
  function qColItem(q, avecSeq) {
    const s = q.s, repondre = repondColonnes() && W.peut('repondreQuestion') && s.cells, ref = `data-sid="${esc(s.id)}" data-col="${esc(q.colonne)}"`;
    return `<div class="qitem ${q.reponse ? 'rep' : 'ouv'} qcol">
      ${avecSeq ? `<div class="qseq">Séq. ${seqLink(q.seq)}${s ? ` <span class="hint">${esc([s.decor, s.sous, effLab(s)].filter(Boolean).join(' · '))}</span>` : ''}</div>` : ''}
      <div class="qline">${q.pour ? pourTags(q) : ''}<span class="qtxt">${esc(q.question)}</span>${!q.reponse && repondre ? `<button class="btn small" type="button" data-act="webQRep" ${ref}>Répondre</button>` : ''}</div>
      <div class="qmeta hint">Écrite dans le dépouillement · colonne ${esc(q.colonne)}${enAttenteQ(q)}</div>
      ${reponseHTML(q, ref)}</div>`;
  }
  const qItemTout = (q, avecSeq) => q.col ? qColItem(q, avecSeq) : qItem(q, avecSeq);
  W.questionsSeqHTML = function (s) {
    if (!s || !W.payload) return '';
    const L = qDe(s).concat(colQs([s])), ouv = L.filter(q => !q.reponse).length;
    if (!L.length && !W.peut('poserQuestion')) return '';
    return `<div class="qblock" id="qBlock"><div class="qhead"><h2>Questions${L.length ? ` · ${ouv} ouverte${ouv > 1 ? 's' : ''}${L.length > ouv ? ` · ${L.length - ouv} répondue${L.length - ouv > 1 ? 's' : ''}` : ''}` : ''}</h2>
      ${W.peut('poserQuestion') ? '<button class="btn small" type="button" data-act="webQPoser" id="qPoser" aria-label="Ajouter une question">+ Ajouter</button>' : ''}</div>
      ${L.length ? L.map(q => qItemTout(q, false)).join('') : '<p class="hint" style="margin:0">Aucune question sur cette séquence.</p>'}</div>`;
  };
  // écran Questions : questions de l'onglet QUESTIONS (filtres), puis les colonnes QUESTIONS du dépouillement telles qu'écrites
  const QF = { etat: 'ouvertes', pour: '' };
  W.questionsHTML = function (ancien) {
    const epSeqs = W.app && W.app.seqsEp ? W.app.seqsEp() : [];
    const dansEp = q => { const s = seqOf(q.seq); return !s || !epSeqs.length || epSeqs.indexOf(s) >= 0; };
    // onglet QUESTIONS et colonnes QUESTIONS du dépouillement, au même niveau, dans l'ordre des séquences
    const ordre = {}; ((W.app && W.app.seqs && W.app.seqs()) || []).forEach((s, i) => { ordre[normSeq(seqText(s) || s.label)] = i; });
    const rang = q => ordre[normSeq(q.seq)] != null ? ordre[normSeq(q.seq)] : 1e9;
    const all = questionsAPart().filter(dansEp).concat(colQs(epSeqs.length ? epSeqs : null)).map((q, i) => ({ q, i })).sort((a, b) => rang(a.q) - rang(b.q) || a.i - b.i).map(x => x.q);
    const pourDe = q => (q.pour || '').split(/[,;\/]+/).map(x => P.fold(x).trim().toUpperCase());
    const n = f => all.filter(f).length;
    const L = all.filter(q => (QF.etat === 'toutes' || (QF.etat === 'ouvertes' ? !q.reponse : !!q.reponse)) && (!QF.pour || pourDe(q).indexOf(QF.pour) >= 0));
    const b = (k, v, lab) => `<button data-act="webQF" data-k="${k}" data-val="${v}" aria-pressed="${QF[k] === v}">${lab}</button>`;
    let h = `<div class="view-title vtserre"><h1>Questions</h1><span class="hint num">${n(q => !q.reponse)} ouverte${n(q => !q.reponse) > 1 ? 's' : ''} · ${n(q => !!q.reponse)} répondue${n(q => !!q.reponse) > 1 ? 's' : ''}</span>${W.peut('poserQuestion') ? '<span class="vtbtns"><button class="btn primary" type="button" data-act="webQNouvelle" id="qNouvelle" aria-label="Poser une question">＋ Question</button></span>' : ''}</div>
      <div class="filters"><div class="seg" role="group" aria-label="État">${b('etat', 'toutes', 'Toutes · ' + all.length)}${b('etat', 'ouvertes', 'Ouvertes · ' + n(q => !q.reponse))}${b('etat', 'repondues', 'Répondues · ' + n(q => !!q.reponse))}</div>
      <div class="seg" role="group" aria-label="Pour">${b('pour', '', 'Tout le monde')}${b('pour', 'MES', 'Pour la MES · ' + n(q => pourDe(q).indexOf('MES') >= 0))}${b('pour', 'DECO', 'Pour la DÉCO · ' + n(q => pourDe(q).indexOf('DECO') >= 0))}</div></div>`;
    h += L.length ? `<div class="qlist" id="qList">${L.map(q => qItemTout(q, true)).join('')}</div>` : `<div class="empty"><h2>Aucune question ${QF.etat === 'repondues' ? 'répondue' : QF.etat === 'ouvertes' ? 'ouverte' : ''}</h2><p>${W.peut('poserQuestion') ? '« ＋ Question », en haut, pour en poser une.' : 'Les questions sont posées depuis la page d’une séquence.'}</p></div>`;
    return h;
  };

  // ---------- fenêtres (plein écran sur téléphone) ----------
  // Version 18 : Modifier, Question, Réponse et Cellule s'ouvrent et se quittent de la même façon. Le titre est annoncé, Tab reste
  // dedans, Échap ferme, le focus revient au bouton d'où l'on vient. Aucune saisie n'est perdue sans question : clic à côté, ×,
  // Annuler, Échap et retour en arrière passent tous par quitterFenetre().
  const QM = { mode: '', seq: '', id: '', col: null, libre: false, texte: '', pour: { MES: false, DECO: false }, avant: '', busy: false, err: '' };
  const FEN = { origine: null, tenu: null, suite: null, confirme: false }, fen = zone('webModal', 'wmodalbg');
  const fenOuverte = () => !fen.hidden;
  const fenTete = (titre, sous, act) => `<div class="wmhead"><div><b id="wmTitre">${titre}</b><span class="hint" id="wmSous">${sous}</span></div><button class="wmx" type="button" data-act="${act}" aria-label="Fermer">×</button></div>`;
  // retient l'élément actif d'une zone avant un nouveau dessin. La fonction rendue le retrouve (identifiant, sinon balise, action et
  // rang) et lui redonne le focus, curseur compris ; elle rend false s'il n'existe plus, null s'il est grisé (envoi en cours).
  function tenir(dans) {
    const a = document.activeElement;
    if (!a || a === document.body || !dans.contains(a)) return null;
    let deb = null, fin = null; try { deb = a.selectionStart; fin = a.selectionEnd; } catch (e) {}
    const id = a.id, val = a.value, titre = a.getAttribute('tabindex') === '-1', act = a.dataset ? a.dataset.act : '';
    const sel = a.tagName.toLowerCase() + [...a.attributes].filter(x => /^(data-|href$|name$|type$)/.test(x.name) && x.name !== 'data-armed').map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
    const rang = [...dans.querySelectorAll(sel)].indexOf(a);
    return () => {
      const el = id ? document.getElementById(id) : dans.querySelectorAll(sel)[rang] || dans.querySelector(sel) || (act ? dans.querySelector(`[data-act="${CSS.escape(act)}"]`) : null);
      if (!el) return false;
      if (el.disabled) return null;
      if (titre) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      if (deb != null && el.value === val) try { el.setSelectionRange(deb, fin); } catch (e) {}
      return true;
    };
  }
  // premier : champ à activer à l'ouverture ; quand la fenêtre est seulement redessinée, le champ tenu le reste
  function modal(html, premier) {
    const ouverte = fenOuverte(), boite = fen.firstElementChild;
    if (!html && !ouverte) return;
    if (ouverte && html) FEN.tenu = document.activeElement === boite && FEN.tenu || tenir(fen);
    if (html && !ouverte) { FEN.origine = tenir(document.body); FEN.tenu = null; }
    fen.hidden = !html; FEN.confirme = false; FEN.suite = null; fond(!!html);
    fen.innerHTML = html ? `<div class="wmodal" role="dialog" aria-modal="true" aria-labelledby="wmTitre" aria-describedby="wmSous" tabindex="-1">${html}</div>` : '';
    document.body.classList.toggle('wmodal-open', !!html);
    if (html && ouverte) { if (!FEN.tenu || !FEN.tenu()) fen.firstElementChild.focus({ preventScroll: true }); }
    else if (html) setTimeout(() => { if (fenOuverte() && !fen.contains(document.activeElement)) (premier && fen.querySelector(premier) || fen.firstElementChild).focus(); }, 30);
    else if (ouverte && FEN.origine) { const o = FEN.origine; FEN.origine = null; setTimeout(() => { if (!fenOuverte() && document.activeElement === document.body) o(); }, 0); }
    direMessages();
  }
  // ailleurs : on part vers un autre endroit de l'app, le focus n'est pas rendu au bouton d'origine
  function fermerModal(ailleurs) { if (ailleurs) FEN.origine = null; QM.mode = ''; CM.open = false; CM.s = null; MOD = null; VT.docs = null; if (W.noteFermee) W.noteFermee(); modal(''); garderSaisies(); setTimeout(ouvrirAttente, 400); }
  const aSaisie = () => MOD ? modChanges().length > 0 : VT.docs ? versionsTapees().length > 0 : QM.mode ? nettoyer(QM.texte) !== nettoyer(QM.avant)
    : !!(CM.open && CM.s && CM.col) && nettoyer(CM.texte) !== nettoyer(CM.actuel != null ? CM.actuel : CM.s.cells[CM.col]);
  const occupee = () => QM.busy || CM.busy || VT.busy;
  // suite : ce qui était demandé en plus de fermer (page d'avant, ajout d'une séquence…), fait seulement si la saisie est abandonnée
  function quitterFenetre(suite) {
    if (!fenOuverte() || occupee()) return;
    if (!aSaisie()) { fermerModal(!!suite); if (suite) suite(); return; }
    FEN.suite = suite || null; if (FEN.confirme) return;
    FEN.tenu = tenir(fen) || FEN.tenu; FEN.confirme = true; fen.firstElementChild.inert = true;
    fen.insertAdjacentHTML('beforeend', `<div class="wmconf"><div class="wmconfb" role="alertdialog" aria-modal="true" aria-labelledby="wmConfT" aria-describedby="wmConfP"><b id="wmConfT">Abandonner la saisie ?</b><p id="wmConfP">Ton texte n’est pas enregistré.</p>
      <div class="row"><button class="btn" type="button" data-act="webFenAbandon">Abandonner</button><button class="btn primary" type="button" data-act="webFenGarder" id="wmGarder">Continuer la saisie</button></div></div></div>`);
    document.getElementById('wmGarder').focus();
  }
  function garderSaisie() {
    const c = fen.querySelector('.wmconf'); if (c) c.remove();
    FEN.confirme = false; FEN.suite = null; fen.firstElementChild.inert = false;
    if (!FEN.tenu || !FEN.tenu()) fen.firstElementChild.focus({ preventScroll: true });
  }
  // un texte sélectionné jusqu'au bord ne ferme pas la fenêtre : le clic doit commencer et finir à côté. Le champ en cours est noté
  // avant que ce clic ne le quitte : « Continuer la saisie » y revient.
  let clicDehors = false;
  fen.addEventListener('pointerdown', e => { clicDehors = e.target === fen || e.target.classList.contains('wmconf'); if (e.target === fen) FEN.tenu = tenir(fen) || FEN.tenu; });
  fen.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webFen"]'), dehors = clicDehors; clicDehors = false;
    if (b ? b.dataset.act === 'webFenGarder' : dehors && e.target.classList.contains('wmconf')) garderSaisie();
    else if (b) { const suite = FEN.suite; fermerModal(!!suite); if (suite) suite(); }
    else if (dehors && e.target === fen) quitterFenetre();
  });
  document.addEventListener('keydown', e => {
    if (!fenOuverte() || e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); if (FEN.confirme) garderSaisie(); else quitterFenetre(); return; }
    if (e.key !== 'Tab') return;
    const boite = fen.querySelector('.wmconfb') || fen.firstElementChild;
    const L = [...boite.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex="0"]')].filter(x => !x.disabled && x.type !== 'hidden' && x.getClientRects().length);
    const i = L.indexOf(document.activeElement); if (!L.length) { e.preventDefault(); return; }
    if (e.shiftKey ? i <= 0 : i < 0 || i === L.length - 1) { e.preventDefault(); L[e.shiftKey ? L.length - 1 : 0].focus(); }
  });
  // retour en arrière avec le menu Drive ouvert : il se ferme, la page reste (un clic ailleurs l'a déjà fermé)
  addEventListener('hashchange', e => {
    if (!driveOuvert) return;
    e.stopImmediatePropagation(); driveOuvert = false;
    history.pushState(null, '', new URL(e.oldURL).hash || '#sequences'); majBarre();
  });
  // retour en arrière (ou autre adresse) avec une fenêtre ouverte : elle se ferme ; s'il y a une saisie, on reste et on demande.
  // Cet écouteur passe avant celui qui change de page (04-routes-ui.js), enregistré après.
  addEventListener('hashchange', e => {
    if (!fenOuverte()) return;
    if (!occupee() && !aSaisie()) { fermerModal(true); return; }
    e.stopImmediatePropagation();
    history.pushState(null, '', new URL(e.oldURL).hash || '#sequences');
    quitterFenetre(() => history.back());
  });
  function dessinerModal() {
    if (!QM.mode) return modal('');
    const s = seqOf(QM.seq), titre = `Séq. ${esc(QM.seq)}${s && s.decor ? ' · ' + esc(s.decor) + (s.sous ? ' · ' + esc(s.sous) : '') : ''}`;
    const dis = QM.busy ? ' disabled' : '', err = QM.err ? `<p class="log err" id="qmErr">${esc(QM.err)}</p>` : '', lie = QM.err ? ' aria-describedby="qmErr"' + (QM.texte.trim() ? '' : ' aria-invalid="true"') : '';
    if (QM.mode === 'poser') {
      const S = (QM.libre && W.app && W.app.seqs()) || [];
      modal(`${fenTete('Poser une question', QM.libre ? 'Choisis d’abord la séquence' : titre, 'webQClose')}
        ${QM.libre ? `<label class="pl"><span class="label">Séquence</span><input id="qmSeq" list="qmSeqs" value="${esc(QM.seq)}" autocomplete="off" autocapitalize="characters" placeholder="Numéro" aria-describedby="qmSeqNom"${dis}><datalist id="qmSeqs">${S.map(x => `<option value="${esc(seqText(x) || x.label)}">${esc([x.decor, x.sous].filter(Boolean).join(' · '))}</option>`).join('')}</datalist></label><p class="hint" id="qmSeqNom" aria-live="polite">${esc(nomSeqChoisie())}</p>` : ''}
        <label class="pl"><span class="label">Question</span><textarea id="qmTexte" rows="4"${lie}${dis}>${esc(QM.texte)}</textarea></label>
        <fieldset class="qmpour"><legend class="label">Question pour</legend><label><input type="checkbox" id="qmMes"${QM.pour.MES ? ' checked' : ''}${dis}> la MES</label><label><input type="checkbox" id="qmDeco"${QM.pour.DECO ? ' checked' : ''}${dis}> la DÉCO</label></fieldset>
        <p class="hint">Envoyée tout de suite dans le dépouillement (onglet QUESTIONS), sans validation. Signée à ton nom.</p>${err}
        <div class="row wmfoot"><button class="btn" type="button" data-act="webQClose"${dis}>Annuler</button><button class="btn primary" type="button" data-act="webQEnvoyer" id="qmSend"${dis}>${QM.busy ? 'Envoi…' : 'Envoyer la question'}</button></div>`, QM.libre ? '#qmSeq' : '#qmTexte');
    } else {
      const q = QM.col || questions().find(x => x.id === QM.id) || {};
      modal(`${fenTete('Répondre', titre, 'webQClose')}
        <div class="qmq"><div>${pourTags(q)} <span class="hint">${q.col ? 'écrite dans le dépouillement, colonne ' + esc(q.colonne) : 'posée par ' + esc(q.par || '?')}${q.le ? ' · ' + esc(q.le) : ''}</span></div><p>${esc(q.question || '')}</p></div>
        ${QM.avant ? `<div class="pl"><span class="label">Réponse actuelle</span>${bloc(QM.avant)}</div>` : ''}
        <label class="pl"><span class="label">Ta réponse</span><textarea id="qmTexte" rows="4"${lie}${dis}>${esc(QM.texte)}</textarea></label>
        ${estAdmin() ? '' : '<p class="hint">Tu es contributeur : ta réponse part aux administrateurs et s’affiche ici une fois validée.</p>'}${err}
        <div class="row wmfoot"><button class="btn" type="button" data-act="webQClose"${dis}>Annuler</button><button class="btn primary" type="button" data-act="webQEnvoyer" id="qmSend"${dis}>${QM.busy ? 'Envoi…' : 'Envoyer la réponse'}</button></div>`, '#qmTexte');
    }
  }
  // « ＋ Question » de l'onglet Questions : décor de la séquence tapée, pour vérifier que c'est la bonne
  const nomSeqChoisie = () => { const s = QM.seq.trim() ? seqOf(QM.seq.trim()) : null; return s ? [s.decor || 'Décor non renseigné', s.sous, effLab(s)].filter(Boolean).join(' · ') : QM.seq.trim() ? 'Pas dans le dépouillement' : ''; };
  async function qEnvoyer() {
    if (QM.busy) return;
    if (QM.libre) {
      const s = seqOf(QM.seq.trim());
      if (!QM.seq.trim() || !s) { QM.err = QM.seq.trim() ? 'La séquence ' + QM.seq.trim() + ' n’est pas dans le dépouillement.' : 'Écris le numéro de la séquence.'; dessinerModal(); document.getElementById('qmSeq').focus(); return; }
      QM.seq = seqText(s) || s.label;
    }
    const t = nettoyer(QM.texte);
    if (!t) { QM.err = QM.mode === 'poser' ? 'Écris la question.' : 'Écris la réponse.'; dessinerModal(); document.getElementById('qmTexte').focus(); return; }
    if (QM.mode === 'poser' && !QM.pour.MES && !QM.pour.DECO) { QM.err = 'Coche à qui s’adresse la question : la MES, la DÉCO ou les deux.'; return dessinerModal(); }
    QM.busy = true; QM.err = ''; dessinerModal();
    try {
      garderSaisies();
      const rep = await (QM.mode === 'poser' ? envoi('poserQuestion', { seq: QM.seq, question: t, pour: Object.keys(QM.pour).filter(k => QM.pour[k]) }, saisieQuestion())
        : envoi('repondreQuestion', QM.col ? { colonne: { nom: QM.col.colonne, texte: QM.col.question }, seq: QM.seq, seqColonne: seqColName(), ligne: QM.col.s.row, reponse: t, avant: QM.avant } : { id: QM.id, reponse: t, avant: QM.avant }, saisieQuestion()));
      if (setWho(rep)) publish();
      if (W.payload) { if (rep.questions) W.payload.questions = rep.questions; if (rep.attente) W.payload.attente = rep.attente; garderCopie(); }
      const mode = QM.mode; QM.busy = false; fermerModal(); renderMsg(); rerenderQ();
      toast(mode === 'poser' ? '✓ <b>Question envoyée</b> · écrite dans l’onglet QUESTIONS' : rep.fait === 'ecrit' ? '✓ <b>Réponse écrite dans le dépouillement</b> · notée dans l’historique' : '✓ <b>Réponse envoyée</b> · un administrateur va la valider');
    } catch (e) {
      QM.busy = false;
      const expire = refusal(e); if (expire && !W.payload) return;
      QM.err = expire ? 'Ta connexion a expiré. Copie ton texte, puis reconnecte-toi.' : e.message;
      if (e.code === 'CONFLIT' && e.rep) { QM.avant = e.rep.actuel || ''; }
      dessinerModal(); garderSaisies();
    }
  }
  // ---------- nouveau dessin de la page sans perdre sa place (version 18) ----------
  // render() refait toute la page : après un filtre, un envoi, une relecture du dépouillement. Ce que la personne avait sous la main est
  // noté avant et remis après : élément actif et curseur, texte tapé dans une fiche décor, parties ouvertes ou fermées à la main,
  // défilement des tableaux, comparaison affichée. Page changée : rien n'est repris, le focus va au titre, que le lecteur d'écran annonce.
  // Version 19 : une page quittée pour une séquence, un décor ou un jour de FDS est retrouvée au retour comme elle était (retour), sauf si un
  // filtre a changé entre-temps ; passer par un autre onglet l'oublie.
  const DESSIN = { page: null, tenu: null, attente: null, vues: false, plis: {}, defauts: {}, saisie: null, defile: [], filtre: '', cmp: '', resume: '', quittees: {}, retour: null };
  const DEFILENT = '.tablewrap, .xllist, .emdeclist, .rpdecors, .compo';
  // parties repliables, par identifiant, sinon par classe, titre (sans ses nombres) et rang
  function plisDe(main) {
    const n = {}, out = {};
    main.querySelectorAll('details').forEach(d => {
      const k = d.id || d.className + '|' + (d.querySelector('summary') || d).textContent.replace(/\d+/g, '').trim().slice(0, 80);
      n[k] = (n[k] || 0) + 1; out[k + '#' + n[k]] = d;
    });
    return out;
  }
  const filtreDe = main => { const f = main.querySelector('.activef'); return [f ? f.textContent.replace(/\d+/g, '') : '', document.getElementById('epSel').value, document.getElementById('q').value].join('|'); };
  const detail = page => (/^#(seq|decor|fds)-/.exec(page) || [''])[0];
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';   // retour du navigateur : la place est reprise ici, pas par lui
  function viserTitre(h) { if (!h) return; h.tabIndex = -1; h.focus({ preventScroll: true }); }
  // la ligne activée va disparaître (fiche rattachée…) : le focus ira à cet élément au prochain dessin, sinon au titre de la page
  function viserApres(id) {
    if (document.activeElement) document.activeElement.blur();
    DESSIN.attente = () => { const x = document.getElementById(id); if (!x) return false; viserTitre(x); return true; };
  }
  const pageOuverte = () => location.hash || '#sequences';
  // Propositions, Historique et Personnes gardent leur liste ; à l'ouverture de l'écran, elle est relue si elle a plus de quelques
  // secondes ou si quelque chose a été écrit depuis, et une panne d'avant est oubliée
  const LISTES = { '#propositions': [PROP, 'liste', 'lerr', chargerPropositions], '#journal': [PROP, 'journal', 'jerr', chargerJournal], '#personnes': [PERS, 'liste', 'err', chargerPersonnes] };
  W.avantRendu = function () {
    const L = pageOuverte() !== DESSIN.page && LISTES[pageOuverte()]; if (L && !L[0][L[1]]) L[0][L[2]] = '';
    const main = document.getElementById('main'), D = DESSIN, a = document.activeElement, dedans = !!a && a !== main && main.contains(a);
    D.tenu = dedans ? tenir(main) : !a || a === document.body ? D.attente : null; D.attente = null;
    D.vues = dedans && !!a.closest('.tvues');
    const plis = plisDe(main); D.plis = {};
    Object.keys(plis).forEach(k => { if (k in D.defauts && plis[k].open !== D.defauts[k]) D.plis[k] = plis[k].open; });
    const f = document.getElementById('decorForm'), c = document.getElementById('cmp');
    D.saisie = f ? { cle: f.dataset.key, champs: [...f.querySelectorAll('input[id], textarea[id]')].filter(x => x.value !== x.defaultValue).map(x => [x.id, x.value]) } : null;
    D.defile = [...main.querySelectorAll(DEFILENT)].map(x => [x.scrollLeft, x.scrollTop]);
    D.filtre = filtreDe(main); D.cmp = c ? c.innerHTML : '';
    const page = pageOuverte(), de = D.page; D.retour = null; if (de === null || page === de) return;
    D.quittees[de] = { de, y: window.scrollY, plis: D.plis, defauts: D.defauts, defile: D.defile, filtre: D.filtre };
    if (detail(de) && detail(de) !== detail(page) && D.quittees[page]) D.retour = Object.assign({}, D.quittees[page], { de });
    else if (page === '#numeros' && detail(de)) D.retour = { de, y: 0, plis: {}, defauts: {}, defile: [], filtre: null };   // la ligne de la séquence d'où l'on vient
    if (!detail(page)) D.quittees = {};
  };
  W.apresRendu = function () {
    const main = document.getElementById('main'), D = DESSIN, page = pageOuverte(), meme = page === D.page, ouverture = D.page === null, L = !meme && LISTES[page];
    D.page = page; majBarre(); renderMsg(); if (L && L[0][L[1]]) setTimeout(() => L[3](false), 0);
    const cmp = document.getElementById('cmp'); if (meme && cmp && D.cmp) cmp.innerHTML = D.cmp;
    if (D.retour && D.retour.filtre !== null && D.retour.filtre !== filtreDe(main)) D.retour = null;
    const plis = plisDe(main), defauts = {}, R = meme ? D : D.retour;
    Object.keys(plis).forEach(k => { const d = plis[k]; defauts[k] = d.open; if (R && k in R.plis && R.defauts[k] === d.open) d.open = R.plis[k]; });
    D.defauts = defauts;
    const f = document.getElementById('decorForm');
    if (meme && f && D.saisie && D.saisie.cle === f.dataset.key) D.saisie.champs.forEach(([id, v]) => { const x = document.getElementById(id); if (x) x.value = v; });
    if (R && R.filtre === filtreDe(main)) { const L = main.querySelectorAll(DEFILENT); R.defile.forEach(([x, y], i) => { if (L[i] && (x || y)) { L[i].scrollLeft = x; L[i].scrollTop = y; } }); }
    const h = main.querySelector('h1'), s = W.app && W.app.seq(), titre = params().title || 'Dépouillement déco';
    const nom = s ? ['Séq. ' + s.label, s.decor].filter(Boolean).join(' · ') : h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
    document.title = nom ? nom + ' · ' + titre : titre;
    const a = document.activeElement, perdu = !a || a === document.body;
    if (!ouverture && !fenOuverte() && (meme || D.vues) && D.tenu) { const repris = D.tenu(); if (repris === null) D.attente = D.tenu; else if (!repris) viserTitre(h); }
    else if (!ouverture && !fenOuverte() && !meme) { if (!perdu && a.id !== 'q') annoncer(nom); else if (perdu && !D.retour) viserTitre(h); }
    const r = main.querySelector('.summary'), t = r ? r.textContent.replace(/\s+/g, ' ').trim() : '';
    if (t && t !== D.resume && document.activeElement && document.activeElement.id === 'q') annoncer(t);
    D.resume = t; direMessages(); suivreBandeau(main);
  };
  // téléphone, page séquence : le numéro et le décor s'affichent sous les onglets, restés en haut, quand le bandeau est passé
  let bandeau = null;
  function suivreBandeau(main) {
    if (bandeau) { bandeau.disconnect(); bandeau = null; }
    const b = main.querySelector('.sband'), t = main.querySelector('.mtabs:has(.mnum)'); if (!b || !t) return;
    bandeau = new IntersectionObserver(L => { const x = L[L.length - 1]; t.classList.toggle('passe', !x.isIntersecting && x.boundingClientRect.bottom < innerHeight / 2); }, { rootMargin: '-64px 0px 0px' });
    bandeau.observe(b);
  }
  // appelé par route() une fois la page dessinée ; vrai si elle est reprise où elle en était. La dernière séquence vue (ou le décor, ou le jour)
  // est à l'écran, sa ligne s'allume un instant et son lien a le focus
  W.reprendre = function () {
    const R = DESSIN.retour, main = document.getElementById('main'); DESSIN.retour = null; if (!R) return false;
    window.scrollTo(0, R.y);
    const haut = barreHaut.getBoundingClientRect().bottom, L = [...main.querySelectorAll('a[href]')].filter(x => x.getAttribute('href') === R.de && x.getClientRects().length && !x.closest('details:not([open]) > :not(summary)'));
    const lien = L.find(x => { const r = x.getBoundingClientRect(); return r.top >= haut && r.bottom <= innerHeight; }) || L[0], a = document.activeElement;
    if (!fenOuverte() && (!a || a === document.body)) { if (lien) lien.focus({ preventScroll: true }); else viserTitre(main.querySelector('h1')); }
    const tr = lien && lien.closest('tr[id]'); if (lien) (tr || lien).scrollIntoView({ block: 'nearest' });
    if (tr) { tr.classList.add('flash'); setTimeout(() => tr.classList.remove('flash'), 1600); }
    return true;
  };

  // ---------- en-tête (ordinateur) : titre du projet, puis un encadré par document avec sa version (version 18) ----------
  // Scénario et PDT : version lue dans le nom du fichier, ou tapée. Dépouillement : PARAMETRES › VERSION DEPOUILLEMENT, notée à l'import
  // d'un tableau, ou tapée. Rien n'est deviné : « V? » quand elle n'est écrite nulle part. Encadré blanc : il s'ouvre ; gris : il informe.
  const jourHeure = iso => { const d = new Date(iso); return isNaN(d) ? '?' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const V = v => !v ? 'V?' : /^\d/.test(v) ? 'V' + esc(v) : esc(v);   // « V3.1 », mais « bleue » tel quel
  W.nomV = V;
  const ordreV = (a, b) => a.localeCompare(b, 'fr', { numeric: true });
  function versionsScen() {
    const sc = lastSnap && lastSnap.scen, tapees = W.payload.versions || {};
    const F = sc ? sc.parts : ((W.payload.scenarios && W.payload.scenarios.fichiers) || []).map(x => ({ ep: epDuNom(x.nom), name: x.nom, cle: x.id + '-' + x.maj }));
    return F.map(x => { const lue = versionDuNom(x.name); return { ep: x.ep, nom: x.name, cle: x.cle, lue, v: tapees[x.cle] || lue }; }).sort((a, b) => a.ep - b.ep);
  }
  const nomEp = x => x.ep ? 'Épisode ' + x.ep : 'Sans épisode';
  // version 19 : un administrateur ouvre la fenêtre des numéros depuis n'importe quel encadré (il faut le script de la version 19)
  const peutTaper = () => W.peut('infosProjet') && !!W.payload.versions;
  function versionsHTML() {
    const p = W.payload; if (!p) return '';
    const taper = peutTaper();
    const boite = (nom, val, aide, k) => taper && k ? `<button class="hv" type="button" data-act="webVersions" data-k="${k}" aria-haspopup="dialog" title="${esc(aide || 'Changer le numéro de version')}"><span>${nom}</span> <b>${val}</b>${crayon}</button>`
      : `<span class="hv"${aide ? ` title="${esc(aide)}"` : ''}><span>${nom}</span> <b>${val}</b></span>`;
    const L = versionsScen(), vs = [...new Set(L.map(x => x.v))], connues = vs.filter(Boolean).sort(ordreV), der = connues[connues.length - 1];
    const absent = 'Le numéro n’est pas dans le nom du PDF' + (taper ? ' : clique pour le taper' : ''), de = V(connues[0]) + (connues.length > 1 ? ' à ' + V(der) : '') + (connues.length && L.some(x => !x.v) ? ', V?' : '');
    const scen = !L.length ? boite('Scénario', 'aucun') : vs.length === 1 || taper ? boite('Scénario', de, L.some(x => !x.v) ? absent : '', 'scenario')
      : `<details class="hvd"><summary class="hv"><span>Scénario</span> <b>${de}</b></summary><ul>${L.map(x => `<li><span>${nomEp(x)}</span><b>${V(x.v)}</b></li>`).join('')}</ul></details>`;
    const vd = versionTapee(params().versionDep), pdt = p.pdt;
    return scen + (pdt ? boite('PDT', V(pdt.version), pdt.fichier, 'pdt') : boite('PDT', 'aucun')) + boite('Dépouillement', V(vd), vd ? '' : taper ? 'Clique pour taper le numéro' : 'Numéro de version pas encore noté', 'dep')
      + `<span class="hvmaj">${p.maj ? boite('Dernière MAJ', jourHeure(p.maj), 'Dernière modification du dépouillement') : boite('Lu le', jourHeure(p.lu))}</span>`;
  }
  // téléphone : l'en-tête n'a pas la place des versions, elles sont en haut de Projet
  W.versionsLigne = function () {
    const p = W.payload; if (!p) return '';
    const L = versionsScen(), vs = [...new Set(L.map(x => x.v))].sort((a, b) => ordreV(a || '', b || ''));
    return `<p class="pjvers smonly">${['Scénario <b>' + (L.length ? vs.map(V).join(', ') : 'aucun') + '</b>', 'PDT <b>' + (p.pdt ? V(p.pdt.version) : 'aucun') + '</b>', p.maj ? 'mis à jour le ' + jourHeure(p.maj) : 'lu le ' + jourHeure(p.lu)].map(t => `<span>${t}</span>`).join(' · ')}</p>`;
  };
  let entete0 = null;
  W.entete = function (titre) {
    const t = document.getElementById('projTitle'), el = document.getElementById('hVers'), html = versionsHTML();
    t.innerHTML = esc(titre || 'Dépouillement').replace(/\./g, '<span class="dot">.</span>');
    if (html === entete0) return;
    const ouvert = !!el.querySelector('details[open]'), tenu = tenir(el);
    el.innerHTML = entete0 = html;
    const d = el.querySelector('details'); if (d) d.open = ouvert;
    if (tenu) tenu();
  };
  // ---------- version 19 : numéros de version tapés par un administrateur ----------
  // Une seule fenêtre pour tous les documents, au numéro de l'encadré cliqué. Un numéro tapé ne vaut que pour le fichier en place : le
  // fichier suivant prend celui de son nom. Un champ de scénario vidé, ou qui redit le nom du fichier, retire le numéro tapé.
  const VT = { docs: null, val: {}, busy: false, err: '' };
  function versionsDocs() {
    const L = versionsScen(), pdt = W.payload.pdt;
    return L.map((x, i) => ({ id: 'vtS' + i, quoi: 'scenario', cle: x.cle, nom: x.nom, titre: L.length > 1 ? nomEp(x) : 'Scénario', v: x.v, lue: x.lue }))
      .concat(pdt ? { id: 'vtP', quoi: 'pdt', cle: pdt.cle, nom: pdt.fichier, titre: 'PDT', v: pdt.version } : [], { id: 'vtD', quoi: 'dep', titre: 'Dépouillement', v: versionTapee(params().versionDep) });
  }
  const versionsTapees = () => VT.docs.map(d => Object.assign({}, d, { tape: versionTapee(VT.val[d.id]) })).filter(d => d.tape !== d.v);
  function versionsFenetre(premier) {
    const dis = VT.busy ? ' disabled' : '', S = VT.docs.filter(d => d.quoi === 'scenario');
    const champ = d => `<label class="vtl" for="${d.id}"><span class="label">${esc(d.titre)}</span><input id="${d.id}" data-vt="${d.id}" value="${esc(VT.val[d.id])}" placeholder="?" autocomplete="off" maxlength="20"${dis}><span class="hint">${esc(d.nom || '')}</span></label>`;
    modal(`${fenTete('Numéros de version', 'Lus dans le nom des fichiers. Tape un numéro s’il manque ou s’il est faux.', 'webVersionsFermer')}
      <form id="vtForm" class="vtform">${S.length > 1 ? `<fieldset><legend class="label">Scénario</legend>${S.map(champ).join('')}</fieldset>` : ''}${VT.docs.filter(d => S.length < 2 || d.quoi !== 'scenario').map(champ).join('')}
        <p class="hint">Au prochain fichier importé, le numéro écrit dans son nom remplace celui-ci.</p>${VT.err ? `<p class="log err" id="vtErr">${esc(VT.err)}</p>` : ''}
        <div class="row wmfoot"><button class="btn" type="button" data-act="webVersionsFermer"${dis}>Annuler</button><button class="btn primary" type="submit" id="vtOk"${dis}>${VT.busy ? 'Enregistrement…' : 'Enregistrer'}</button></div></form>`, premier);
  }
  function versionsOuvrir(quoi) {
    const docs = versionsDocs(), D = docs.filter(d => d.quoi === quoi), d = D.find(x => !x.v) || D[0]; if (!d) return;
    Object.assign(VT, { docs, val: Object.fromEntries(docs.map(x => [x.id, x.v])), busy: false, err: '' });
    versionsFenetre('#' + d.id);
  }
  function versionsRecues(rep) {
    if (!W.payload) return;
    ['versions', 'pdt', 'parametres'].forEach(k => { if (rep[k] !== undefined) W.payload[k] = rep[k]; });
    majLocale();
  }
  async function versionsEcrire() {
    if (VT.busy) return;
    const L = versionsTapees(), sans = L.find(d => d.quoi === 'pdt' && !d.tape); if (!L.length) return fermerModal();
    if (sans) { VT.err = 'Indique la version de ce PDT (exemple : 3.1).'; return versionsFenetre(); }
    VT.busy = true; VT.err = ''; versionsFenetre();
    try {
      const rep = await enchainer(() => call('noterVersions', { versions: L.map(d => ({ quoi: d.quoi, cle: d.cle, nom: d.nom, version: d.quoi === 'scenario' && d.tape === d.lue ? '' : d.tape })) }));
      VT.busy = false; fermerModal(); versionsRecues(rep); renderMsg();
      toast('✓ <b>' + (L.length > 1 ? L.length + ' numéros de version enregistrés' : esc(L[0].titre) + ' ' + V(L[0].tape || L[0].lue)) + '</b> · noté dans l’historique');
    } catch (e) {
      VT.busy = false; if (refusal(e) && !W.payload) return;
      VT.err = e.message; versionsFenetre();
    }
  }
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.vt; if (k && VT.docs) VT.val[k] = e.target.value; });
  document.addEventListener('submit', e => { if (e.target.id === 'vtForm') { e.preventDefault(); versionsEcrire(); } });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webVersions"]'); if (!b) return;
    if (b.dataset.act === 'webVersions') versionsOuvrir(b.dataset.k); else quitterFenetre();
  });
  // hauteur de l'en-tête, pour tout ce qui se cale dessous (--hdrh au téléphone, --headh sur ordinateur)
  const barreHaut = document.querySelector('header.top'), petitEcran = matchMedia('(max-width: 760px)');
  const direHauteur = () => {
    const h = barreHaut.offsetHeight, st = document.documentElement.style;
    st.setProperty('--hdrh', h + 'px'); st.setProperty('--headh', (petitEcran.matches ? 0 : h) + 'px');
  };
  if (window.ResizeObserver) new ResizeObserver(direHauteur).observe(barreHaut); else { direHauteur(); addEventListener('resize', direHauteur); }
  // le détail des versions se ferme comme un menu : clic ailleurs ou Échap
  document.addEventListener('click', e => { const d = document.querySelector('.hvd[open]'); if (d && !d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', e => { const d = e.key === 'Escape' && document.querySelector('.hvd[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); } });

  const rerenderQ = () => { const A = W.app; if (A && ['seq', 'questions'].indexOf(A.view()) >= 0) quandLibre(() => A.render()); };

  // ---------- onglet Projet : carte « Informations du projet » modifiable par un administrateur ----------
  const INFO = { edit: false, titre: '', lignes: [], avant: null, busy: false, err: '' };
  W.info = INFO;
  W.infoHTML = function () {
    const pr = params(), admin = W.peut('infosProjet');
    if (INFO.edit && admin) {
      const av = INFO.avant, chg = INFO.lignes.filter((l, i) => av.lignes[i] && (l.label !== av.lignes[i].label || l.value !== av.lignes[i].value)).length,
        aj = Math.max(0, INFO.lignes.length - av.lignes.length), sup = Math.max(0, av.lignes.length - INFO.lignes.length) + INFO.lignes.filter(l => !l.label.trim()).length;
      const bilan = [INFO.titre !== av.titre ? 'titre modifié' : '', chg ? chg + ' modifiée' + (chg > 1 ? 's' : '') : '', aj ? aj + ' ajoutée' + (aj > 1 ? 's' : '') : '', sup ? sup + ' retirée' + (sup > 1 ? 's' : '') : ''].filter(Boolean).join(', ');
      const dis = INFO.busy ? ' disabled' : '';
      return `<section class="panel webpanel infoedit" id="infoCard"><h2>Informations du projet · mode Modifier <span class="chip">Administrateurs seulement</span></h2>
        <label class="pl"><span class="label">Titre</span><input id="infoTitre" value="${esc(INFO.titre)}"${dis}></label>
        <div class="infohead"><span class="label">Intitulé</span><span class="label">Valeur</span></div>
        <div id="infoLignes">${INFO.lignes.map((l, i) => `<div class="inforow"><input data-il="${i}" value="${esc(l.label)}" aria-label="Intitulé"${dis}><input data-iv="${i}" value="${esc(l.value)}" aria-label="Valeur de ${esc(l.label)}"${dis}><button class="btn small" type="button" data-act="webInfoDel" data-i="${i}" aria-label="Retirer la ligne"${dis}>×</button></div>`).join('')}</div>
        <button class="btn small" type="button" data-act="webInfoAdd"${dis}>+ Ajouter une ligne</button>
        <p class="hint" style="margin:10px 0 0">Écrit dans l’onglet PARAMETRES du dépouillement (colonnes A et B), noté dans l’historique. Les réglages techniques (EPISODES, FILIGRANE, LIMITE ENVOIS…) ne sont pas dans cette carte.</p>
        ${INFO.err ? `<p class="log err" id="infoErr" style="margin:8px 0 0">${esc(INFO.err)}</p>` : ''}
        <div class="row"><span class="hint" id="infoBilan">${esc(bilan || 'Rien de modifié')}</span><span style="flex:1"></span><button class="btn" type="button" data-act="webInfoCancel"${dis}>Annuler</button><button class="btn primary" type="button" data-act="webInfoSave" id="infoSave"${dis}>${INFO.busy ? 'Enregistrement…' : 'Enregistrer'}</button></div></section>`;
    }
    const fl = pr.fields.filter(f => f.value);
    return `<section class="panel" id="infoCard"><h2>Informations${admin ? `<button class="btn modbtn" type="button" data-act="webInfoEdit" id="infoEdit" aria-label="Modifier les informations du projet" title="Modifier">${crayon}</button>` : ''}</h2>
      ${pr.title || fl.length ? `<div class="form ro">${pr.title ? `<div class="f"><span class="label">Titre</span><span class="val"><b>${esc(pr.title)}</b></span></div>` : ''}${fl.map(f => `<div class="f"><span class="label">${esc(f.label)}</span><span class="val">${esc(f.value)}</span></div>`).join('')}</div>` : '<p class="hint">Les informations du projet n’ont pas encore été renseignées.</p>'}
      ${INFO.ok ? `<p class="log" style="margin:8px 0 0">${esc(INFO.ok)}</p>` : ''}</section>`;
  };
  function infoOuvrir() {
    const pr = params();
    const lignes = pr.fields.map(f => ({ label: f.label, value: f.value }));
    INFO.avant = { titre: pr.title || '', lignes: lignes.map(l => Object.assign({}, l)) };
    Object.assign(INFO, { edit: true, titre: pr.title || '', lignes, err: '', ok: '' });
    rerender();
  }
  async function infoEnregistrer() {
    if (INFO.busy) return;
    INFO.busy = true; INFO.err = ''; rerender();
    try {
      const rep = await enchainer(() => call('modifierInfos', { titre: INFO.titre, lignes: INFO.lignes.filter(l => l.label.trim()), avant: INFO.avant }));
      if (W.payload && rep.parametres) { W.payload.parametres = rep.parametres; majLocale(); }
      Object.assign(INFO, { edit: false, ok: '' });
      toast('✓ <b>Informations du projet écrites dans le dépouillement</b> · notées dans l’historique');
    } catch (e) {
      if (!refusal(e)) {
        INFO.err = e.message;
        if (e.code === 'CONFLIT' && e.rep && e.rep.parametres && W.payload) { W.payload.parametres = e.rep.parametres; majLocale(); const t = INFO.err; infoOuvrir(); INFO.err = t; }
      }
    } finally { INFO.busy = false; rerender(); }
  }

  // ---------- services du Drive pour les vues de la v4 : fiches décors, remarques, FDS ----------
  // Les vues de l'outil (fiche décor, bulle de remarques, onglet FDS) appellent S.srv ; ici, S.srv passe par le script.
  const FDS = { maj: {}, force: false, dossier: null, depot: '', busy: false, pdt: null };
  W.fds = FDS;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  // lecture d'une FDS ou d'un PDT gardée sur l'appareil : son nom porte la version du lecteur et la date du PDF
  const cleLu = (quoi, f) => quoi + ':r' + LECTEUR[quoi] + ':' + f.id + ':' + f.updated;
  // les lectures d'une version d'avant, ou de PDF retirés du dossier, ne servent plus
  function rangerLus(quoi, files) {
    const utiles = new Set(files.map(f => cleLu(quoi, f)));
    try { Object.keys(localStorage).filter(k => k.startsWith(quoi + ':') && !utiles.has(k)).forEach(k => localStorage.removeItem(k)); } catch (e) {}
  }
  const dejaLu = (quoi, f) => (f.lus || []).includes(LECTEUR[quoi]);
  function enBase64(buf) { const u = new Uint8Array(buf); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(bin); }
  W.enBase64 = enBase64;
  window.__loadPdf = () => loadPdf();
  window.__server = {
    available: () => true,
    cleFds: f => cleLu('fds', f),
    async listFDS() {
      if (!W.jeton) throw new Error('Connecte-toi pour lire les FDS');
      const rep = await call('listeFds', { force: FDS.force }); FDS.force = false;
      FDS.dossier = rep.dossier; FDS.nom = rep.nom || 'FDS'; FDS.pdt = rep.pdt || null;
      const files = (rep.files || []).map(f => { FDS.maj[f.id] = f.maj; return { id: f.id, name: f.name, updated: f.updated, url: f.url }; });
      rangerLus('fds', files); if (FDS.pdt) rangerLus('pdt', FDS.pdt.files || []);
      // lectures déjà gardées sur le Drive (une seule requête) pour celles que l'appareil n'a pas encore
      const manque = (rep.files || []).filter(f => dejaLu('fds', f) && !lsGet(cleLu('fds', f))).map(f => ({ id: f.id, maj: f.maj }));
      let parsed = {};
      if (manque.length) { try { parsed = (await call('fdsLues', { ids: manque, lecteur: LECTEUR.fds })).lues || {}; } catch (e) { log('lectures de FDS : ' + e.message); } }
      return { files, parsed };
    },
    async getFDS(id) { return (await call('fdsPdf', { id })).base64; },
    async saveParsedFDS(id, updated, json) { if (W.peut('enregistrerLecture') && FDS.maj[id]) return call('enregistrerFds', { id, maj: FDS.maj[id], json, lecteur: LECTEUR.fds }); },
    // version 18 : plan de travail (administrateurs) ; le PDF est lu dans l'app, une seule fois pour tous
    pdtRecus: () => FDS.pdt,
    async deposerPdt(nom, base64) { const rep = await enchainer(() => call('deposerPdt', { nom, base64 })); FDS.pdt = rep.pdt; return (rep.pdt.files || []).find(f => f.id === rep.id); },
    async pdtPdf(f) { return (await call('pdtPdf', { id: f.id })).base64; },
    async pdtLu(f) {
      let t = lsGet(cleLu('pdt', f));
      if (!t && dejaLu('pdt', f)) { t = ((await call('pdtLus', { ids: [{ id: f.id, maj: f.maj }], lecteur: LECTEUR.pdt })).lus || {})[f.id]; if (t) lsSet(cleLu('pdt', f), t); }
      try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
    },
    garderPdtLu(f, lu) {
      const json = JSON.stringify(lu); lsSet(cleLu('pdt', f), json);
      call('enregistrerPdt', { id: f.id, maj: f.maj, json, lecteur: LECTEUR.pdt }).catch(e => log('lecture du PDT non gardée sur le Drive : ' + e.message));
    },
    async appliquerPdt(f, version, lignes) { const rep = await enchainer(() => call('appliquerPdt', { id: f.id, maj: f.maj, version, lignes })); W.payload.pdt = rep.pdt; majLocale(); },
    async garderPdt(f) { const rep = await enchainer(() => call('garderPdt', { id: f.id, maj: f.maj })); FDS.pdt = rep.pdt; },
    async getDecors() { return decorInfo(); },
    // version 18 : seuls les champs modifiés partent ; un champ changé entre-temps par quelqu'un d'autre n'est pas remis en arrière
    async saveDecor(key, fields) {
      const champs = {}; ['adresse', 'contact', 'acces', 'parking', 'horaires', 'notes'].forEach(k => { if (fields[k] != null) champs[k] = fields[k]; });
      const rep = await envoi('ficheDecor', { decor: fields._decor, lieu: fields._ville || '', sansLieu: !avecLieux(), champs }, { type: 'texte', titre: 'Fiche décor · ' + fields._decor, lignes: CHAMPS_FICHE.filter(([k]) => champs[k] != null).map(([k, l]) => [l, champs[k]]) });
      if (W.payload && rep.decors) { W.payload.decors = rep.decors; majLocale(); }
      return { ok: true, record: decorInfo()[key] || Object.assign({}, champs) };
    },
    async addRemark(who, about, msg) { return envoi('remarque', { nom: who, concerne: about, message: msg }, { type: 'texte', titre: 'Remarque', lignes: [['Remarque', msg]] }); }
  };
  // FDS : relire le Drive après « Actualiser » ; relecture après chaque lecture du Sheet
  document.addEventListener('click', e => { if (e.target.closest('[data-act=fdsReload]')) FDS.force = true; }, true);
  let fdsLance = 0;
  function chargerFds() {
    const A = W.app; if (!A || !A.loadFDS || !W.jeton) return;
    if (Date.now() - fdsLance < 60000) return;
    fdsLance = Date.now(); A.loadFDS();
  }
  W.fdsBtns = function () {
    if (!W.peut('deposerFds')) return '';
    return `<button class="btn primary fdsdep" type="button" data-act="webFdsDepot">Déposer une FDS</button><input type="file" id="fdsFile" accept="application/pdf,.pdf" multiple hidden aria-label="PDF des feuilles de service">`;
  };
  W.fdsInfo = function () {
    return `${FDS.depot ? `<p class="log${FDS.depotKo ? ' err' : ''}" id="fdsDepot">${esc(FDS.depot)}</p>` : ''}<p class="hint tinfo">Dossier ${esc(FDS.nom || 'FDS')} du Drive${FDS.dossier === false ? ' : introuvable à côté du dépouillement (créé au premier dépôt)' : ''}. Les PDF déposés dans ce dossier apparaissent ici tout seuls, rangés par date.</p>`;
  };
  async function deposerFds(files) {
    const refus = []; FDS.depotKo = false;
    for (const f of files) {
      if (!/\.pdf$/i.test(f.name)) { refus.push(f.name + ' : seul un PDF peut être déposé.'); continue; }
      FDS.depot = 'Envoi de ' + f.name + '…'; rerenderFds();
      try {
        const base64 = enBase64(await f.arrayBuffer());
        await enchainer(() => call('deposerFds', { nom: f.name, base64 }));
        FDS.depot = f.name + ' déposée dans le dossier FDS.';
        toast('✓ <b>FDS déposée</b> · ' + esc(f.name));
      } catch (e) { if (refusal(e)) return; refus.push(f.name + ' : ' + e.message); }
    }
    if (refus.length) { FDS.depotKo = true; FDS.depot = refus.join(' '); }   // plusieurs PDF : aucun refus n'est caché par le suivant
    FDS.force = true; fdsLance = 0; chargerFds(); rerenderFds();
  }
  const rerenderFds = () => { const A = W.app; if (A && A.view() === 'fds') A.render(); };
  document.addEventListener('click', e => { if (e.target.closest('[data-act=webFdsDepot]')) document.getElementById('fdsFile').click(); });
  document.addEventListener('change', e => { if (e.target.id === 'fdsFile' && e.target.files.length) { const L = [...e.target.files]; e.target.value = ''; deposerFds(L); } });

  // ---------- événements du jalon 4 ----------
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.mod != null && MOD) { MOD.vals[t.dataset.mod] = t.value; modMaj(t.dataset.mod); }
    else if (t.id === 'qmTexte') QM.texte = t.value;
    else if (t.id === 'qmSeq') { QM.seq = t.value; document.getElementById('qmSeqNom').textContent = nomSeqChoisie(); }
    else if (t.id === 'infoTitre') INFO.titre = t.value;
    else if (t.dataset && t.dataset.il != null) { INFO.lignes[+t.dataset.il].label = t.value; }
    else if (t.dataset && t.dataset.iv != null) { INFO.lignes[+t.dataset.iv].value = t.value; }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'qmMes') QM.pour.MES = e.target.checked;
    else if (e.target.id === 'qmDeco') QM.pour.DECO = e.target.checked;
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webMod"],[data-act^="webQ"],[data-act^="webInfo"]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'webModOn') modOuvrir(seqCourante());
    else if (a === 'webModCancel' || a === 'webQClose') quitterFenetre();
    else if (a === 'webAttFermer') fermerModal();
    else if (a === 'webModSend') modEnvoyer();
    else if (a === 'webQPoser') { const s = seqCourante(); if (!s) return; Object.assign(QM, { mode: 'poser', seq: seqText(s) || s.label, id: '', col: null, libre: false, texte: '', pour: { MES: false, DECO: false }, avant: '', err: '' }); dessinerModal(); }
    else if (a === 'webQNouvelle') { Object.assign(QM, { mode: 'poser', seq: '', id: '', col: null, libre: true, texte: '', pour: { MES: false, DECO: false }, avant: '', err: '' }); dessinerModal(); }
    else if (a === 'webQRep') { const col = b.dataset.sid, q = col ? colQs(W.app.seqs().filter(s => s.id === col)).find(x => x.colonne === b.dataset.col) : questions().find(x => x.id === b.dataset.id); if (!q) return; Object.assign(QM, { mode: 'repondre', seq: q.seq, id: q.id || '', col: col ? q : null, libre: false, texte: q.reponse || '', avant: q.reponse || '', err: '' }); dessinerModal(); }
    else if (a === 'webQEnvoyer') qEnvoyer();
    else if (a === 'webQF') { QF[b.dataset.k] = b.dataset.val; const A = W.app; if (A) A.render(); }
    else if (a === 'webInfoEdit') infoOuvrir();
    else if (a === 'webInfoCancel') { INFO.edit = false; INFO.err = ''; rerender(); }
    else if (a === 'webInfoAdd') { INFO.lignes.push({ label: '', value: '' }); rerender(); setTimeout(() => { const i = document.querySelector(`[data-il="${INFO.lignes.length - 1}"]`); if (i) i.focus(); }, 0); }
    else if (a === 'webInfoDel') { INFO.lignes.splice(+b.dataset.i, 1); rerender(); }
    else if (a === 'webInfoSave') infoEnregistrer();
  });

  // =====================================================================================
  // Jalon 4b
  // =====================================================================================

  // ---------- nettoyage des espaces (validé : partout, rien d'autre n'est corrigé) ----------
  const nettoyer = t => propre(t).split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).join('\n').replace(/^\n+|\n+$/g, '');
  W.nettoyer = nettoyer;

  // ---------- suggestions et alerte « nom proche » : DÉCOR, SOUS-DÉCOR, EFFET, LIEU, RÉGION ----------
  // Les noms déjà écrits dans le dépouillement sont proposés ; un nom proche d'un nom existant est signalé, jamais corrigé.
  const SUGG_ROLES = ['decor', 'sousDecor', 'effet', 'ville', 'region'];
  const estSugg = c => !!c && SUGG_ROLES.indexOf(c.role) >= 0;
  const cleNom = t => P.fold(String(t || '')).toUpperCase().replace(/[^A-Z0-9]+/g, '');
  let suggCache = { rev: -1, map: {} };
  function valeursDe(c) {
    const d = dep(); if (!d || !c) return [];
    const k = (W.payload && W.payload.empreinte) + '.' + W.rev;
    if (suggCache.rev !== k) suggCache = { rev: k, map: {} };
    if (suggCache.map[c.key]) return suggCache.map[c.key];
    const vu = {};
    d.rows.forEach(r => { const v = nettoyer(r.cells && r.cells[c.key]); if (v && v.indexOf('\n') < 0) vu[v] = (vu[v] || 0) + 1; });
    return (suggCache.map[c.key] = Object.keys(vu).sort((a, b) => a.localeCompare(b, 'fr')));
  }
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function procheDe(c, v) {
    const t = nettoyer(v); if (!t || !estSugg(c)) return null;
    const vals = valeursDe(c); if (vals.indexOf(t) >= 0) return null;
    const k = cleNom(t); if (!k) return null;
    const meme = vals.find(x => cleNom(x) === k);
    if (meme) return { type: 'autrement', val: meme };
    const max = k.length >= 8 ? 2 : k.length >= 4 ? 1 : 0;
    const pres = max ? vals.filter(x => distance(cleNom(x), k, max) <= max).slice(0, 3) : [];
    return pres.length ? { type: 'proche', vals: pres } : null;
  }
  function alerteTexte(c, v) {
    const p = procheDe(c, v); if (!p) return '';
    return p.type === 'autrement' ? `⚠ Déjà écrit autrement dans le dépouillement : « ${esc(p.val)} ». Vérifie que c’est bien un autre ${esc(c.name.toLowerCase())}.`
      : `⚠ Nom proche déjà utilisé : ${p.vals.map(x => '« ' + esc(x) + ' »').join(', ')}. Vérifie que ce n’est pas le même (rien n’est corrigé).`;
  }
  const alerteHTML = (c, v, attr) => `<div class="nomproche" ${attr}${alerteTexte(c, v) ? '' : ' hidden'}>${alerteTexte(c, v)}</div>`;
  const datalist = c => `<datalist id="sg-${esc(c.key)}">${valeursDe(c).map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>`;
  W.sugg = { estSugg, procheDe, valeursDe, alerteTexte };
  function majAlerte(sel, c, v) { const el = document.querySelector(sel); if (!el) return; const t = alerteTexte(c, v); el.innerHTML = t; el.hidden = !t; }

  // ---------- questions comptées : seulement l'onglet QUESTIONS (les colonnes du tableau restent visibles, non comptées) ----------
  // retours du 07/12/2026 : questions ouvertes = onglet QUESTIONS sans réponse + colonnes QUESTIONS remplies (même niveau)
  const qOuvertesDe = L => { const set = new Set((L || []).map(s => normSeq(seqText(s) || s.label))); return questionsAPart().filter(q => !q.reponse && set.has(normSeq(q.seq))).concat(colQs(L || []).filter(q => !q.reponse)); };
  W.qOuvertes = L => qOuvertesDe(L).length;
  // saisies qui ne survivraient pas à un rechargement de la page (celles des fenêtres sont gardées sur l'appareil)
  W.saisieOuverte = () => !!(Object.keys(PROP.edits).length || PROP.open || EM.form || INFO.edit || PERS.form.email || (IMP.etape && IMP.etape !== 'fait') || (W.pdtSaisie && W.pdtSaisie()));
  // filtre « Questions ouvertes » du tableau : séquences qui en ont une, et le texte de ces questions
  W.seqsAQuestion = L => { const m = new Map(), num = new Map(L.map(s => [normSeq(seqText(s) || s.label), s])); qOuvertesDe(L).forEach(q => { const s = q.s || num.get(normSeq(q.seq)); if (s) m.set(s, (m.get(s) || []).concat(q.question)); }); return m; };
  W.questionsBtn = (n, actif) => (n || actif ? `<button class="btn qfbtn" type="button" data-act="qF" id="fQuestions" aria-pressed="${actif}">Questions ouvertes${n ? ' · ' + n : ''}</button>` : '');
  Object.assign(W, { questionsDe: qOuvertesDe, pourTags, lienSeq: seqLink });   // page décor (fiche.js)

  // ---------- retours du 07/12/2026 : plan de tournage (Chiffres) replié ----------
  // Le jour même (ou, à défaut, le prochain jour de tournage) est ouvert ; les jours passés et à venir sont repliés.
  // Une date sans année est comparée au jour et au mois d'aujourd'hui ; une date illisible est rangée « à venir ».
  W.planJours = function (tgs, ligne) {
    const t = new Date(), p2 = n => String(n).padStart(2, '0');
    const auj = t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate());
    const cmp = k => /^\d{4}-\d\d-\d\d$/.test(k) ? (k.slice(0, 4) === '0000' ? k.slice(5) < auj.slice(5) ? -1 : k.slice(5) > auj.slice(5) ? 1 : 0 : k < auj ? -1 : k > auj ? 1 : 0) : 1;
    const passes = tgs.filter(g => cmp(g.key) < 0), suite = tgs.filter(g => cmp(g.key) >= 0);
    const jour = suite.length && /^\d/.test(suite[0].key) ? suite[0] : null, avenir = jour ? suite.slice(1) : suite;
    const repli = (id, lab, L) => L.length ? `<details class="pjrs" id="${id}"><summary><span class="label">${lab} · ${L.length} jour${L.length > 1 ? 's' : ''}</span></summary><div class="plan">${L.map(ligne).join('')}</div></details>` : '';
    return `<div class="pjour" id="planJour"><span class="label">${jour ? (cmp(jour.key) === 0 ? 'Aujourd’hui' : 'Prochain jour de tournage') : 'Aucun jour de tournage à venir'}</span>${jour ? `<div class="plan">${ligne(jour)}</div>` : ''}</div>`
      + repli('planPasses', 'Jours passés', passes) + repli('planAvenir', 'À venir', avenir);
  };
  W.nAttente = () => W.peut('valider') && W.payload && W.payload.attente ? W.payload.attente.length : 0;

  // ---------- fiche d'intervention : un PDF par décor dans le dossier FICHES INTERVENTION, nommé « LIEU - DÉCOR.pdf » ----------
  const ficheCle = t => P.fold(String(t || '')).replace(/\.pdf$/i, '').replace(/\s*[-–—]\s*/g, ' - ').replace(/\s+/g, ' ').trim().toUpperCase();
  W.fichesDe = d => {
    const F = W.payload && W.payload.fiches; if (!F || !d) return null;
    const cle = ficheCle((d.ville ? d.ville + ' - ' : '') + (d.name || d.decor || ''));
    return { dossier: F.dossier, liste: (F.fichiers || []).filter(f => ficheCle(f.nom) === cle) };
  };
  async function ouvrirFiche(id) {
    const w = window.open('', '_blank');
    try { if (w) w.document.write('<p style="font-family:sans-serif">Chargement de la fiche d’intervention…</p>'); } catch (e) {}
    try {
      const rep = await call('ficheInterventionPdf', { id });
      const bin = atob(rep.base64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([u], { type: 'application/pdf' }));
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { try { if (w) w.close(); } catch (x) {} if (!refusal(e)) toast('⚠ ' + esc(e.message), 'ko'); }
  }

  // ---------- crayon du tableau (retours du 07/12/2026 : un seul, à côté du bouton Excel) ----------
  // « Modifier une cellule » (admin, écrit tout de suite) / « Demander une modification » (contributeur, validée par un admin) :
  // on choisit la séquence, puis la colonne. Version 19 : un clic sur une case du tableau ouvre la même fenêtre, séquence et colonne déjà choisies (deCase).
  const CM = { open: false, deCase: false, s: null, seqTxt: '', col: '', texte: '', actuel: null, busy: false, err: '' };
  W.cm = CM;
  // version 19 : à côté du titre « Dépouillement », Écrans et animations, Excel et le crayon (ordinateur), Filtres et le crayon (téléphone, où
  // Écrans et animations est dans la feuille des filtres) ; la barre du haut est la même dans tous les onglets
  W.crayonTab = function () {
    if (!dep() || !modCols().length) return '';
    const lab = estAdmin() ? 'Modifier une cellule' : 'Demander une modification';
    return `<button class="btn modbtn tabpen" type="button" data-act="webCrayon" id="crOpen" aria-label="${esc(lab)}" title="${esc(lab)}">${crayon}</button>`;
  };
  W.ecransBtn = (actif, tel) => `<button class="btn ecrbtn ${tel ? 'smonly' : 'nosm'}" type="button" data-act="ecrF" id="${tel ? 'fEcrTel' : 'fEcr'}" aria-pressed="${actif}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>Écrans et animations</button>`;
  const seqsAvecLigne = () => ((W.app && W.app.seqs()) || []).filter(x => x.cells);
  function crayonOuvrir(hash, col) {
    const s = hash ? seqsAvecLigne().find(x => x.hash === hash) || null : null, deCase = !!(s && col);
    Object.assign(CM, { open: true, deCase, s, seqTxt: s ? seqText(s) || s.label : '', col: deCase ? col : '', texte: deCase ? String(s.cells[col] || '') : '', actuel: null, busy: false, err: '' });
    dessinerCrayon();
    if (deCase) setTimeout(() => { const t = document.getElementById('crTexte'); if (t && document.activeElement === t) t.setSelectionRange(t.value.length, t.value.length); }, 40);   // curseur à la fin du texte
  }
  W.modifierCase = crayonOuvrir;
  function choisirSeq(t) {
    const v = normSeq(t), s = v ? seqsAvecLigne().find(x => normSeq(seqText(x) || x.label) === v) || null : null;
    if (s === CM.s) return;
    CM.s = s; CM.actuel = null; CM.err = '';
    if (s && CM.col) CM.texte = String(s.cells[CM.col] || '');
    dessinerCrayon();
    setTimeout(() => { const el = document.getElementById(s && !CM.col ? 'crCol' : 'crSeq'); if (el && document.activeElement !== el) el.focus(); }, 30);
  }
  function dessinerCrayon() {
    if (!CM.open) return modal('');
    const s = CM.s, cols = modCols(), c = cols.find(x => x.key === CM.col);
    const actuel = !s || !c ? '' : CM.actuel != null ? CM.actuel : String(s.cells[c.key] || '');
    const dis = CM.busy ? ' disabled' : '', admin = estAdmin();
    const saisie = c && estSugg(c) ? `<input id="crTexte" list="sg-${esc(c.key)}" value="${esc(CM.texte)}" autocomplete="off"${dis}>${datalist(c)}` : `<textarea id="crTexte" rows="${Math.min(12, Math.max(4, Math.ceil(CM.texte.length / 60), CM.texte.split('\n').length))}"${dis}>${esc(CM.texte)}</textarea>`;
    const lie = (vide, plus) => CM.err ? ` aria-describedby="crErr"${vide ? ' aria-invalid="true"' : ''}` : plus ? ` aria-describedby="${plus}"` : '';
    const choix = CM.deCase ? '' : `<label class="pl"><span class="label">Séquence</span><input id="crSeq"${lie(!s, CM.seqTxt && !s ? 'crSeqKo' : '')} list="crSeqs" value="${esc(CM.seqTxt)}" placeholder="N° de séquence" autocomplete="off" inputmode="text"${dis}><datalist id="crSeqs">${seqsAvecLigne().map(x => `<option value="${esc(seqText(x) || x.label)}">${esc(x.decor || '')}</option>`).join('')}</datalist></label>
      ${CM.seqTxt && !s ? `<p class="hint" id="crSeqKo" style="margin:0">Aucune séquence « ${esc(CM.seqTxt)} » dans le dépouillement.</p>` : ''}
      <label class="pl"><span class="label">Colonne</span><select id="crCol"${lie(!!s && !c)}${dis}><option value=""${c ? '' : ' selected'} disabled>Choisir une colonne…</option>${cols.map(x => `<option value="${esc(x.key)}"${x.key === CM.col ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
    const quoi = s ? `Séq. ${esc(seqText(s) || s.label)}${s.decor ? ' · ' + esc(s.decor) + (s.sous ? ' · ' + esc(s.sous) : '') : ''}` : 'Choisis la séquence et la colonne';
    modal(`${fenTete(CM.deCase ? `${admin ? 'Modifier' : 'Demander une modification'} · ${esc(c.name)}` : admin ? 'Modifier une cellule' : 'Demander une modification', quoi, 'webCrClose')}
      ${choix}
      ${c && s ? `${CM.deCase && CM.actuel == null ? '' : `<div class="pl"><span class="label">Aujourd’hui :</span>${bloc(actuel)}</div>`}
      <label class="pl"><span class="label">Nouveau texte</span>${saisie}</label>${alerteHTML(c, CM.texte, 'id="crWarn"')}` : ''}
      <p class="hint">${admin ? 'Tu es administrateur : le changement est effectif immédiatement.' : 'Ta demande part aux administrateurs : elle est écrite dans le dépouillement une fois validée. La date de tournage vient des FDS et du PDT : elle ne se modifie pas.'}</p>
      ${CM.err ? `<p class="log err" id="crErr">${esc(CM.err)}</p>` : ''}
      <div class="row wmfoot">${CM.deCase ? `<button class="btn wmgauche" type="button" data-act="webCrSeq"${dis}>Ouvrir la séquence</button>` : ''}<button class="btn" type="button" data-act="webCrClose"${dis}>Annuler</button><button class="btn primary" type="button" data-act="webCrEnvoyer" id="crSend"${dis}>${CM.busy ? 'Envoi…' : admin ? 'Écrire dans le dépouillement' : 'Envoyer la demande'}</button></div>`, CM.deCase ? '#crTexte' : s ? '#crCol' : '#crSeq');
  }
  async function crayonEnvoyer() {
    const s = CM.s, c = modCols().find(x => x.key === CM.col);
    if (CM.busy) return;
    if (!s) { CM.err = 'Choisis la séquence (son numéro).'; dessinerCrayon(); document.getElementById('crSeq').focus(); return; }
    if (!c) { CM.err = 'Choisis la colonne à modifier.'; dessinerCrayon(); document.getElementById('crCol').focus(); return; }
    const actuel = CM.actuel != null ? CM.actuel : String(s.cells[c.key] || ''), texte = nettoyer(CM.texte);
    if (texte === nettoyer(actuel)) { CM.err = 'Le nouveau texte est identique à celui d’aujourd’hui.'; return dessinerCrayon(); }
    CM.busy = true; CM.err = ''; dessinerCrayon(); garderSaisies();
    const admin = estAdmin(), seq = seqText(s);
    const ess = admin ? essayer(s.row, colIdx(c.key), texte) : null;
    try {
      const rep = await envoi('proposer', { type: 'cellule', seqColonne: seqColName(), seq, ligne: s.row, colonne: c.name, champ: champ(c), avant: actuel, texte }, { type: 'mod', seq, champs: { [c.name]: { avant: actuel, texte } } });
      if (setWho(rep)) publish();
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      CM.busy = false; fermerModal(); renderMsg();
      if (rep.fait === 'ecrit') { if (!appliquer(rep) && !ess) refresh(true); toast(`✓ <b>Écrit dans le dépouillement</b> · Séq. ${esc(seq)} · ${esc(c.name)} · noté dans l’historique`); }
      else { PROP.liste = null; toast(`✓ <b>Demande envoyée</b> · Séq. ${esc(seq)} · ${esc(c.name)} · un administrateur va la valider`); }
    } catch (e) {
      revenir(ess, e.code === 'CONFLIT' && e.rep && e.rep.actuel != null ? e.rep.actuel : null);
      CM.busy = false;
      const expire = refusal(e); if (expire && !W.payload) return;
      CM.err = expire ? 'Ta connexion a expiré. Copie ton texte, puis reconnecte-toi.' : e.message;
      if (e.code === 'CONFLIT' && e.rep && e.rep.actuel != null) { CM.actuel = e.rep.actuel; CM.err += ' Le texte d’aujourd’hui est mis à jour ; ta saisie est gardée.'; }
      dessinerCrayon(); garderSaisies();
    }
  }
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'crTexte' && CM.open) { CM.texte = t.value; const c = modCols().find(x => x.key === CM.col); if (c) majAlerte('#crWarn', c, t.value); }
    else if (t.id === 'crSeq' && CM.open) {
      // numéro complet et sans suite possible (ou choisi dans la liste) : la séquence est prise tout de suite
      CM.seqTxt = t.value; const v = normSeq(t.value), L = seqsAvecLigne().map(x => normSeq(seqText(x) || x.label)).filter(k => v && k.indexOf(v) === 0);
      if (L.length === 1 && L[0] === v) choisirSeq(t.value);
    }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'crSeq' && CM.open) { CM.seqTxt = e.target.value; choisirSeq(e.target.value); if (!CM.s) dessinerCrayon(); return; }
    if (e.target.id !== 'crCol' || !CM.open) return;
    CM.col = e.target.value; CM.actuel = null; CM.err = '';
    CM.texte = CM.s ? String(CM.s.cells[CM.col] || '') : '';
    dessinerCrayon();
    setTimeout(() => { const t = document.getElementById('crTexte'); if (t) t.focus(); }, 30);
  });

  // nouveau texte d'une case, sans fenêtre : écrit et affiché tout de suite (administrateur), ou demandé (contributeur). dit : message une fois
  // écrit. Une seule écriture à la fois ; renvoie vrai si elle est faite ou demandée
  let ecritCase = false;
  async function ecrireCase(s, c, texte, dit) {
    if (ecritCase) return false;
    ecritCase = true;
    const seq = seqText(s), actuel = String(s.cells[c.key] || ''), ess = estAdmin() ? essayer(s.row, colIdx(c.key), texte) : null;
    try {
      const rep = await envoi('proposer', { type: 'cellule', seqColonne: seqColName(), seq, ligne: s.row, colonne: c.name, champ: champ(c), avant: actuel, texte }, { type: 'mod', seq, champs: { [c.name]: { avant: actuel, texte } } });
      if (setWho(rep)) publish();
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      renderMsg();
      if (rep.fait === 'ecrit') { if (!appliquer(rep) && !ess) refresh(true); toast(dit); }
      else { PROP.liste = null; toast(`✓ <b>Demande envoyée</b> · Séq. ${esc(seq)} · ${esc(c.name)} · un administrateur va la valider`); }
      return true;
    } catch (e) {
      revenir(ess, e.code === 'CONFLIT' && e.rep && e.rep.actuel != null ? e.rep.actuel : null);
      if (!refusal(e)) toast('⚠ ' + esc(e.message) + (e.code === 'CONFLIT' ? ' Rafraîchis puis recommence.' : ''), 'ko');
      return false;
    } finally { ecritCase = false; }
  }
  // pour les écrans placés dans l'app (ecrans.js, tournage.js)
  Object.assign(W, { ecrireCase, peutCol, caseEnAttente: (s, c) => (caseEnAttente(s, c) ? EN_ATTENTE : ''), estAdmin,
    // reperage.js : appels, copie de l'appareil, cases du dépouillement
    outils: { rafraichir, esc, ls, log, enchainer, garderSaisies, garderCopie: () => garderCopie(), attendre: () => chaine, rerender: () => rerender(), call: (a, x) => call(a, x), refresh, refusal, relire, seqText, seqColName, params, hasard, quand, lireCase: (s, c) => propre(lireCellule(s.row, colIdx(c.key))).trim(), garder: put, relireCopie: get,
      oublier: async k => { await dbReady; try { await kv('delete', k); } catch (e) {} }, rerenderXl: () => rerenderXl(), journalChange: () => { PROP.journal = null; } },
    fenetre: { ouvrir: modal, tete: fenTete, fermer: fermerModal } });

  // ---------- version 16 : passage du scénario → case du tableau (page séquence) ----------
  // On sélectionne un passage du scénario ; clic droit (ordinateur) ou bouton « Ajouter au tableau » (téléphone) ; on choisit la
  // colonne. Le texte sélectionné, tel quel (espaces du début et de la fin retirés), s'ajoute à la suite de la case, sur une
  // nouvelle ligne. Administrateur : écrit tout de suite ; contributeur : proposition à valider. L'app ne découpe ni n'interprète rien.
  const SEL = { texte: '', s: null, menu: false, sheet: false, avantClic: false, pointeur: 'mouse' };
  W.sel = SEL;
  const tactile = () => SEL.pointeur === 'touch' || SEL.pointeur === 'pen';
  const seqAffichee = () => { const s = W.app && W.app.seq ? W.app.seq() : null; return s && s.cells && s.scene ? s : null; };
  // texte sélectionné dans le scénario de la séquence affichée ('' sinon)
  function selScenario() {
    const g = window.getSelection(); if (!g || g.isCollapsed || !g.rangeCount) return '';
    const r = g.getRangeAt(0), box = document.querySelector('#main .scriptpanel .script');
    if (!box || !box.contains(r.commonAncestorContainer)) return '';
    return String(g.toString()).replace(/\r/g, '').replace(/\u00a0/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  function selFermer() {
    SEL.menu = false;
    const m = document.getElementById('selMenu'); if (m) m.remove();
    const b = document.getElementById('selBg'); if (b) b.remove();
  }
  function selBouton(afficher) {
    let b = document.getElementById('selAdd');
    if (!afficher) { if (b) b.hidden = true; return; }
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = 'selAdd'; b.className = 'seladd'; b.textContent = '＋ Ajouter au tableau';
      b.addEventListener('pointerdown', e => e.preventDefault());   // garde la sélection
      b.addEventListener('click', () => { if (SEL.texte) { b.hidden = true; selOuvrir(0, 0, true); } });
      document.body.appendChild(b);
    }
    const rs = window.getSelection().getRangeAt(0).getClientRects(), r = rs[rs.length - 1];
    if (!r) { b.hidden = true; return; }
    b.hidden = false;
    const w = b.offsetWidth;
    b.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px';
    b.style.top = Math.min(r.bottom + 34, innerHeight - 70) + 'px';
  }
  function selOuvrir(x, y, sheet) {
    const s = seqAffichee(), cols = modCols();
    if (!s || !cols.length || !SEL.texte) return;
    SEL.s = s; SEL.menu = true; SEL.sheet = !!sheet;
    selFermer(); SEL.menu = true;
    const t = SEL.texte, apercu = t.length > 90 ? t.slice(0, 90) + '…' : t, admin = estAdmin();
    const m = document.createElement('div');
    m.id = 'selMenu'; m.className = 'selmenu' + (sheet ? ' sheet' : ''); m.setAttribute('role', 'menu'); m.setAttribute('aria-label', 'Choisir la colonne');
    m.innerHTML = `<div class="selprev">Ajouter « <b>${esc(apercu)}</b> » à :</div>`
      + cols.map(c => `<button type="button" role="menuitem" data-selcol="${esc(c.key)}">${esc(c.name)}${String(s.cells[c.key] || '').trim() ? '<small>à la suite</small>' : ''}</button>`).join('')
      + `<div class="selpied">${admin ? 'Écrit tout de suite dans le dépouillement (séq. ' + esc(seqText(s) || s.label) + ').' : 'Envoyé en demande : un administrateur la valide.'}</div>`
      + '<button type="button" role="menuitem" data-selcol="" class="selannuler">Annuler</button>';
    if (sheet) { const bg = document.createElement('div'); bg.id = 'selBg'; bg.className = 'selbg'; bg.addEventListener('click', selFermer); document.body.appendChild(bg); }
    document.body.appendChild(m);
    if (!sheet) {
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
      m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
      const b = m.querySelector('button'); if (b) b.focus({ preventScroll: true });
    }
  }
  async function selAjouter(key) {
    const s = SEL.s, c = modCols().find(x => x.key === key), ajout = SEL.texte;
    selFermer(); selBouton(false);
    if (!s || !c || !ajout) return;
    const actuel = nettoyer(String(s.cells[c.key] || ''));
    if (await ecrireCase(s, c, actuel ? actuel + '\n' + ajout : ajout, `✓ <b>Ajouté à ${esc(c.name)}</b> · Séq. ${esc(seqText(s))} · noté dans l’historique`)) try { window.getSelection().removeAllRanges(); } catch (e) {}
  }
  W.selAjouter = selAjouter;
  addEventListener('pointerdown', e => {
    SEL.pointeur = e.pointerType || 'mouse';
    if (e.button === 2) SEL.avantClic = !!selScenario();
    const m = document.getElementById('selMenu');
    if (m && !m.contains(e.target) && e.target.id !== 'selAdd') selFermer();
  }, true);
  document.addEventListener('contextmenu', e => {
    const t = selScenario();
    // Safari sélectionne le mot sous la souris au clic droit : notre menu ne s'ouvre que si une sélection existait avant le clic
    if (!t || tactile() || !seqAffichee() || !modCols().length || (!SEL.avantClic && e.button === 2 && !e.ctrlKey)) return;
    e.preventDefault(); SEL.texte = t; selOuvrir(e.clientX, e.clientY, false);
  });
  let selMinuteur = 0;
  document.addEventListener('selectionchange', () => {
    clearTimeout(selMinuteur);
    selMinuteur = setTimeout(() => {
      const t = selScenario();
      if (!t || !tactile() || !seqAffichee() || !modCols().length) return selBouton(false);
      SEL.texte = t; selBouton(true);
    }, 250);
  });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-selcol]'); if (!b) return;
    if (!b.dataset.selcol) return selFermer();
    selAjouter(b.dataset.selcol);
  });
  document.addEventListener('keydown', e => {
    const m = document.getElementById('selMenu'); if (!m) return;
    const bs = [...m.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); selFermer(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus(); }
  });
  addEventListener('scroll', () => { if (document.getElementById('selMenu') && !SEL.sheet) selFermer(); }, { passive: true });
  addEventListener('hashchange', () => { selFermer(); selBouton(false); });

  // ---------- « Mes e-mails » (onglet Projet) : chacun choisit les siens ----------
  const EM = { prefs: null, quota: null, perdus: 0, busy: false, err: '', ok: '', form: null, lu: 0 };
  W.em = EM;
  async function chargerEmails(force) {
    if (EM.busy || !W.jeton || !W.role) return;
    if (!force && EM.prefs && Date.now() - EM.lu < 60000) return;
    EM.busy = true;
    try { const rep = await call('mesEmails'); EM.prefs = rep.emails; EM.quota = rep.quota; EM.perdus = rep.perdus || 0; EM.lu = Date.now(); EM.err = ''; }
    catch (e) { if (!refusal(e)) EM.err = e.code === 'ACTION_INCONNUE' ? 'Le script Google n’est pas encore à jour (jalon 4b).' : e.message; }
    finally { EM.busy = false; rerender(); }
  }
  // version 17 : connexion et e-mails dans une seule carte, une ligne par choix
  function compteHTML() {
    const roleLab = ROLE_LAB[W.role] || '';
    return `<section class="panel webpanel" id="emPanel"><h2>Mon compte et mes e-mails</h2>
      <p style="margin:0">${W.email ? `<b>${esc(W.email)}</b>${roleLab ? ` · ${esc(roleLab.toLowerCase())}` : ''}` : 'Non connecté'}</p>
      ${W.role ? `<details class="roletxt"><summary class="hint">Ce que je peux faire</summary><p class="hint" id="webRoleTxt">${esc(ROLE_TXT[W.role] || '')}</p></details>` : ''}
      ${emailsHTML()}
      <div class="row">${W.email ? '<button class="btn small" type="button" data-act="webLogout">Se déconnecter</button>' : '<button class="btn small primary" type="button" data-act="webLogin">Se connecter</button>'}</div></section>`;
  }
  const EM_TXT = { toutes: 'Tout ce qui change dans le dépouillement, sauf tes propres actions.',
    concerne: 'Les changements sur tes décors suivis, les réponses à tes questions, tes propositions refusées.', aucune: 'Rien dans la foulée.' };
  const EM_TOUJOURS = { administrateur: 'Les propositions à valider et les demandes d’accès.', chef: 'Les propositions en attente, comme chef déco.' };
  function emailsHTML() {
    if (!W.role) return '';
    if (!EM.prefs) { if (!EM.err) setTimeout(() => chargerEmails(false), 0); return `<p class="hint" style="margin:10px 0 0">${esc(EM.err || 'Lecture de tes choix d’e-mails…')}</p>`; }
    const f = EM.form || EM.prefs, dis = EM.busy ? ' disabled' : '';
    const memeDecors = (a, b) => (a || []).slice().sort().join('\n') === (b || []).slice().sort().join('\n');
    const change = EM.form && (EM.form.recap !== EM.prefs.recap || EM.form.alertes !== EM.prefs.alertes || (EM.form.heure != null && EM.form.heure !== EM.prefs.heure) || !memeDecors(EM.form.decors, EM.prefs.decors));
    const heure = f.heure != null ? f.heure : 7, toujours = EM_TOUJOURS[W.role === 'administrateur' ? W.role : EM.prefs.chef ? 'chef' : ''], suivis = f.decors || [], tous = decorsDep();
    suivis.forEach(d => { if (tous.indexOf(d) < 0) tous.push(d); });
    const opt = (v, lab, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${lab}</option>`;
    return `<div class="emrow"><label for="emHeure"><b>Récap quotidien</b><span class="hint">Tout le monde y est inscrit au départ. Ce qui a changé depuis la veille, sur tes décors suivis si tu en as. Rien ne part s’il n’y a rien de nouveau.</span></label>
        <select class="sel" id="emHeure"${dis}>${opt('', 'Pas de récap', f.recap ? String(heure) : '')}${Array.from({ length: 24 }, (_, i) => opt(String(i), 'Chaque jour à ' + i + ' h', f.recap ? String(heure) : '')).join('')}</select></div>
      <div class="emrow"><label for="emAlertes"><b>Alertes</b><span class="hint">Dans la foulée, 10 à 30 minutes après un changement.</span><span class="hint" id="emAlTxt">${EM_TXT[f.alertes] || ''}</span></label>
        <select class="sel" id="emAlertes"${dis}>${opt('toutes', 'Toutes les nouveautés', f.alertes)}${opt('concerne', 'Ce qui me concerne', f.alertes)}${opt('aucune', 'Aucune', f.alertes)}</select></div>
      <details class="emdec" id="emDecors"${EM.decOuvert ? ' open' : ''}><summary><span><b>Mes décors suivis</b><span class="hint">${suivis.length ? esc(suivis.slice(0, 3).join(', ')) + (suivis.length > 3 ? '…' : '') : 'Pour « Ce qui me concerne ».'}</span></span><span class="emn">${suivis.length || 'Aucun'}</span></summary>
        ${tous.length ? `<div class="emdeclist">${tous.map(d => `<label class="emdecl"><input type="checkbox" data-emdec="${esc(d)}"${suivis.indexOf(d) >= 0 ? ' checked' : ''}${dis}><span>${esc(d)}</span></label>`).join('')}</div>` : '<p class="hint">Aucun décor dans la colonne DÉCOR du dépouillement.</p>'}</details>${toujours ? `
      <div class="emrow emtoujours"><span><b>Toujours envoyés</b><span class="hint">${toujours}</span></span></div>` : ''}
      ${EM.perdus && W.peut('personnes') ? `<p class="hint warnline" style="margin:8px 0 0">⚠ ${EM.perdus} e-mail${EM.perdus > 1 ? 's' : ''} non envoyé${EM.perdus > 1 ? 's' : ''} aujourd’hui (limite de Google atteinte). Les propositions à valider, les accès et le récap passent en premier.</p>` : ''}
      ${EM.err ? `<p class="log err" id="emErr" style="margin:8px 0 0">${esc(EM.err)}</p>` : ''}${EM.ok ? `<p class="log" id="emOk" style="margin:8px 0 0">${esc(EM.ok)}</p>` : ''}
      ${change ? `<div class="row"><button class="btn primary" type="button" data-act="webEmSave" id="emSave"${dis}>${EM.busy ? 'Enregistrement…' : 'Enregistrer mes choix'}</button><button class="btn" type="button" data-act="webEmCancel"${dis}>Annuler</button></div>` : ''}`;
  }
  // version 14 : décors du dépouillement (colonne DÉCOR, texte écrit tel quel), pour « Mes décors »
  function decorsDep() {
    const g = grille(); if (!g) return [];
    const h = ligneTete(g, seqColName()); if (h < 0) return [];
    const i = (g[h] || []).findIndex(t => cleCol(t) === 'DECOR'); if (i < 0) return [];
    const vus = new Set();
    for (let r = h + 1; r < g.length; r++) { const v = ntx((g[r] || [])[i]); if (v) vus.add(v); }
    return [...vus].sort((a, b) => a.localeCompare(b, 'fr'));
  }
  async function emailsEnregistrer() {
    if (EM.busy || !EM.form) return;
    EM.busy = true; EM.err = ''; EM.ok = ''; rerender();
    try { const rep = await call('mesEmails', { recap: EM.form.recap, alertes: EM.form.alertes, heure: EM.form.heure != null ? EM.form.heure : EM.prefs.heure, decors: EM.form.decors || EM.prefs.decors || [] }); EM.prefs = rep.emails; EM.form = null; EM.lu = Date.now(); EM.ok = 'Choix enregistrés (onglet UTILISATEURS du dépouillement).'; }
    catch (e) { if (!refusal(e)) EM.err = e.message; }
    finally { EM.busy = false; rerender(); }
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'emHeure' && EM.prefs) { const f = EM.form || EM.prefs; EM.form = Object.assign({}, f, { recap: t.value !== '', heure: t.value !== '' ? +t.value : f.heure }); EM.ok = ''; rerender(); }
    else if (t.id === 'emAlertes' && EM.prefs) { EM.form = Object.assign({}, EM.form || EM.prefs, { alertes: t.value }); EM.ok = ''; rerender(); }
    else if (t.dataset && t.dataset.emdec != null && EM.prefs) {
      const f = EM.form || EM.prefs, L = (f.decors || []).filter(d => d !== t.dataset.emdec);
      if (t.checked) L.push(t.dataset.emdec);
      EM.form = Object.assign({}, f, { decors: L }); EM.ok = ''; EM.decOuvert = true; rerender();
    }
  });

  // ---------- Excel : télécharger l'onglet DEPOUILLEMENT (tout le monde), réimporter un fichier modifié (contributeurs, admins) ----------
  // Le fichier porte une feuille cachée APP_ORIGINE avec la version téléchargée : au réimport, l'app compare le fichier
  // à cette version (pas au Sheet actuel), pour ne proposer que ce que la personne a vraiment changé.
  const XL = { busy: false, err: '', ok: '', okIgn: [], fichier: '', analyse: null, coches: {} };
  W.xl = XL;
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zipStocke(files) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    for (const f of files) {
      const nom = enc.encode(f.nom), d = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(d);
      const tete = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(d.length), ...u32(d.length), ...u16(nom.length), ...u16(0)]);
      parts.push(tete, nom, d);
      central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(d.length), ...u32(d.length), ...u16(nom.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nom);
      off += tete.length + nom.length + d.length;
    }
    const lc = central.reduce((a, x) => a + x.length, 0);
    const fin = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(lc), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...central, fin], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xesc = t => String(t == null ? '' : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lettre = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  // grille (texte affiché), fonds {"ligne:colonne": "#rrggbb"}, ligne d'en-tête h ; toutes les cellules en texte (format @)
  function fichierXlsx(grille, fonds, h, origine, fusions) {
    const larg = grille.reduce((m, r) => Math.max(m, r.length), 0);
    const coul = [...new Set(Object.values(fonds || {}).map(c => String(c).replace('#', '').toUpperCase()).filter(c => /^[0-9A-F]{6}$/.test(c)))];
    const iCoul = {}; coul.forEach((c, i) => { iCoul[c] = i; });
    const xf = (font, fill) => `<xf numFmtId="49" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts>`
      + `<fills count="${2 + coul.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${coul.map(c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>`
      + `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
      + `<cellXfs count="${3 + 2 * coul.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(0, 0)}${xf(1, 0)}${coul.map((c, i) => xf(0, 2 + i) + xf(1, 2 + i)).join('')}</cellXfs>`
      + `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const style = (r, c) => { const k = fonds && fonds[r + ':' + c] ? String(fonds[r + ':' + c]).replace('#', '').toUpperCase() : ''; const tete = r <= h; return k in iCoul ? 3 + 2 * iCoul[k] + (tete ? 1 : 0) : tete ? 2 : 1; };
    const largeurs = Array.from({ length: larg }, (_, c) => Math.max(8, Math.min(50, ...grille.slice(0, 200).map(r => String(r[c] == null ? '' : r[c]).split('\n').reduce((m, l) => Math.max(m, l.length), 0) + 2))));
    let rows = '';
    grille.forEach((r, i) => {
      let cells = '';
      for (let c = 0; c < larg; c++) {
        const v = r[c] == null ? '' : String(r[c]), st = style(i, c);
        if (!v && st === 1) continue;
        cells += v ? `<c r="${lettre(c)}${i + 1}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>` : `<c r="${lettre(c)}${i + 1}" s="${st}"/>`;
      }
      rows += `<row r="${i + 1}">${cells}</row>`;
    });
    const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}><sheetViews><sheetView workbookViewId="0">${h >= 0 ? `<pane ySplit="${h + 1}" topLeftCell="A${h + 2}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews>`
      + `<cols>${largeurs.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${fusionsXml(fusions)}</worksheet>`;
    const json = JSON.stringify(origine), morceaux = [];
    for (let i = 0; i < json.length; i += 30000) morceaux.push(json.slice(i, i + 30000));
    const cachee = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}><sheetData>${morceaux.map((m, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t xml:space="preserve">${xesc(m)}</t></is></c></row>`).join('')}</sheetData></worksheet>`;
    return zipStocke([
      { nom: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { nom: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { nom: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook ${NS}><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="DEPOUILLEMENT" sheetId="1" r:id="rId1"/><sheet name="APP_ORIGINE" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>` },
      { nom: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { nom: 'xl/styles.xml', data: styles },
      { nom: 'xl/worksheets/sheet1.xml', data: feuille },
      { nom: 'xl/worksheets/sheet2.xml', data: cachee }]);
  }
  // retours du 07/12/2026 : cellules fusionnées du dépouillement reprises dans le fichier Excel
  function fusionsXml(fusions) {
    const L = (fusions || []).map(x => String(x).split(':').map(Number)).filter(m => m.length === 4 && m.every(n => n >= 0) && (m[2] > 1 || m[3] > 1));
    return L.length ? `<mergeCells count="${L.length}">${L.map(([r, c, nr, nc]) => `<mergeCell ref="${lettre(c)}${r + 1}:${lettre(c + nc - 1)}${r + nr}"/>`).join('')}</mergeCells>` : '';
  }
  const ntx = v => String(v == null ? '' : v).replace(/\r/g, '').trim();
  const cleCol = t => P.fold(ntx(t)).toUpperCase().replace(/\s+/g, ' ').trim();
  const nomCol = t => ntx(t).replace(/\s+/g, ' ');
  const ligneTete = (g, sc) => { const k = cleCol(sc); for (let r = 0; r < Math.min(g.length, 10); r++) if ((g[r] || []).some(x => cleCol(x) === k)) return r; return -1; };
  function telechargerExcel() {
    const p = W.payload; if (!p || !p.dep) return;
    const grille = p.dep.valeurs, sc = seqColName(), h = ligneTete(grille, sc), maintenant = new Date();
    const origine = { app: 'depouillement-deco', v: 1, telecharge: maintenant.toISOString(), sheet: (p.sheet && p.sheet.nom) || '', lu: p.lu, seqColonne: sc, grille };
    const blob = fichierXlsx(grille, p.dep.fonds, h, origine, p.dep.fusions);
    const titre = (params().title || (p.sheet && p.sheet.nom) || 'Depouillement').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const nom = 'Depouillement ' + titre + ' ' + maintenant.toISOString().slice(0, 10) + '.xlsx';
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    log('Excel téléchargé : ' + nom);
    toast('✓ <b>Excel téléchargé</b> · ' + esc(nom));
  }
  W.fichierXlsx = fichierXlsx;
  let xlsxP = null;
  function chargerSheetJs() {
    if (window.XLSX) return Promise.resolve();
    if (!xlsxP) xlsxP = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js?v=' + APPV;
      s.onload = () => res(); s.onerror = () => { xlsxP = null; rej(new Error('lecteur Excel indisponible')); };
      document.head.appendChild(s);
    });
    return xlsxP;
  }
  // compare le fichier (grille F) à la version téléchargée (origine.grille), clé = n° de séquence, colonnes par leur titre
  function comparer(origine, F) {
    const p = W.payload, d = dep();
    const O = origine && Array.isArray(origine.grille) ? origine.grille : p.dep.valeurs;
    const sc = (origine && origine.seqColonne) || seqColName(), kSc = cleCol(sc);
    const hO = ligneTete(O, sc), hF = ligneTete(F, sc);
    if (hO < 0) return { err: 'Colonne « ' + sc + ' » introuvable dans la version téléchargée.' };
    if (hF < 0) return { err: 'Colonne « ' + sc + ' » introuvable dans le fichier : la ligne des titres a-t-elle été modifiée ?' };
    const ignores = [], cO = {}, cF = {};
    O[hO].forEach((t, i) => { const k = cleCol(t); if (k && !(k in cO)) cO[k] = i; });
    F[hF].forEach((t, i) => { const k = cleCol(t); if (!k) return; if (k in cF) ignores.push('Colonne « ' + nomCol(t) + ' » en double dans le fichier : seule la première est lue.'); else cF[k] = i; });
    Object.keys(cF).forEach(k => { if (!(k in cO)) ignores.push('Colonne « ' + nomCol(F[hF][cF[k]]) + ' » inconnue (renommée ou ajoutée dans le fichier) : ignorée.'); });
    Object.keys(cO).forEach(k => { if (!(k in cF)) ignores.push('Colonne « ' + nomCol(O[hO][cO[k]]) + ' » absente du fichier : rien n’est changé dans cette colonne.'); });
    const communes = Object.keys(cO).filter(k => k in cF && k !== kSc);
    const colDep = k => d ? d.columns.find(c => cleCol(c.name) === k) : null;
    const estTourn = k => { const c = colDep(k); return !!c && c.role === 'tournage'; };
    const lignesO = new Map(), lignesF = new Map(), ordreF = [], doublesF = new Set(), sansNumO = new Set();
    for (let r = hO + 1; r < O.length; r++) { const s = ntx((O[r] || [])[cO[kSc]]); if (!s) { sansNumO.add(O[hO].map((t, i) => cleCol(t) in cF ? ntx((O[r] || [])[i]) : '').join('\u0001')); continue; } if (!lignesO.has(s)) lignesO.set(s, r); }
    let sansNum = 0;
    for (let r = hF + 1; r < F.length; r++) {
      const row = F[r] || [], s = ntx(row[cF[kSc]]);
      if (!s) {
        // ligne sans numéro (CUT-TO…) : ignorée ; signalée seulement si elle n'existait pas telle quelle au téléchargement
        if (row.some(x => ntx(x))) { const cle = O[hO].map(t => { const k = cleCol(t); return k in cF ? ntx(row[cF[k]]) : ''; }).join('\u0001'); if (!sansNumO.has(cle)) sansNum++; }
        continue;
      }
      if (lignesF.has(s)) { if (!doublesF.has(s)) ignores.push('Séq. ' + s + ' en double dans le fichier : ignorée.'); doublesF.add(s); continue; }
      lignesF.set(s, r); ordreF.push(s);
    }
    if (sansNum) ignores.push(sansNum + ' ligne' + (sansNum > 1 ? 's' : '') + ' sans numéro de séquence dans le fichier : ignorée' + (sansNum > 1 ? 's' : '') + ' (le numéro de séquence est la clé).');
    const ch = [];
    ordreF.forEach((s, idx) => {
      if (doublesF.has(s)) return;
      const rF = F[lignesF.get(s)] || [];
      if (lignesO.has(s)) {
        const rO = O[lignesO.get(s)] || [];
        communes.forEach(k => {
          const a = ntx(rO[cO[k]]), b = ntx(rF[cF[k]]);
          if (a === b) return;
          if (estTourn(k)) { ignores.push('Séq. ' + s + ' · ' + nomCol(O[hO][cO[k]]) + ' : la date de tournage vient des FDS et du PDT, changement ignoré.'); return; }
          const c = colDep(k);
          ch.push({ type: 'cellule', seq: s, colonne: nomCol(O[hO][cO[k]]), champ: c && c.role ? 'contexte' : 'cellule', avant: a, texte: b });
        });
      } else {
        const valeurs = {};
        communes.forEach(k => { const v = ntx(rF[cF[k]]); if (!v) return; if (estTourn(k)) { ignores.push('Séq. ' + s + ' (ajoutée) · ' + nomCol(O[hO][cO[k]]) + ' : la date de tournage vient des FDS et du PDT, ignorée.'); return; } valeurs[nomCol(O[hO][cO[k]])] = v; });
        let apres = ''; for (let j = idx - 1; j >= 0; j--) if (!doublesF.has(ordreF[j])) { apres = ordreF[j]; break; }
        ch.push({ type: 'ajout', seq: s, apres, valeurs });
      }
    });
    for (const [s, r] of lignesO) if (!lignesF.has(s) && !doublesF.has(s)) {
      const contenu = {};
      O[hO].forEach((t, i) => { if (ntx(t)) contenu[nomCol(t)] = ntx((O[r] || [])[i]); });
      ch.push({ type: 'suppression', seq: s, contenu });
    }
    return { changements: ch, ignores, seqColonne: sc, telecharge: origine ? origine.telecharge || '' : '', sansOrigine: !origine };
  }
  W.comparerExcel = comparer;
  async function lireExcel(file, wb0) {
    Object.assign(XL, { busy: true, err: '', ok: '', okIgn: [], analyse: null, coches: {}, fichier: file.name });
    rerenderXl();
    try {
      await chargerSheetJs();
      const wb = wb0 || window.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
      const nom = wb.SheetNames.find(n => cleCol(n) === 'DEPOUILLEMENT') || wb.SheetNames.find(n => n !== 'APP_ORIGINE');
      if (!nom) throw new Error('aucune feuille lisible dans ce fichier');
      const F = window.XLSX.utils.sheet_to_json(wb.Sheets[nom], { header: 1, raw: false, defval: '', blankrows: true });
      let origine = null;
      if (wb.Sheets.APP_ORIGINE) {
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets.APP_ORIGINE, { header: 1, raw: true, defval: '' });
        try { origine = JSON.parse(rows.map(r => String(r[0] || '')).join('')); } catch (e) { origine = null; }
      }
      const a = comparer(origine, F);
      if (a.err) throw new Error(a.err);
      const L = estAdmin() ? impLiens() : { err: true }, T = L.err ? null : impLignes(L); a.decalees = T ? impDecalees(T.A, T.B) : [];
      XL.analyse = a; a.changements.forEach((c, i) => { XL.coches[i] = true; });
    } catch (e) { XL.err = 'Fichier illisible : ' + e.message; }
    finally { XL.busy = false; rerenderXl(); }
  }
  async function envoyerExcel() {
    const a = XL.analyse; if (!a || XL.busy) return;
    const choisis = a.changements.filter((c, i) => XL.coches[i]);
    if (!choisis.length) { XL.err = 'Aucun changement coché.'; return rerenderXl(); }
    XL.busy = true; XL.err = ''; rerenderXl();
    try {
      const rep = await enchainer(() => call('importer', { fichier: XL.fichier, telecharge: a.telecharge, seqColonne: a.seqColonne, changements: choisis }));
      if (setWho(rep)) publish();
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      PROP.liste = null;
      XL.ok = rep.n + ' changement' + (rep.n > 1 ? 's' : '') + ' envoyé' + (rep.n > 1 ? 's' : '') + ' en propositions' + (estAdmin() ? ' : à valider dans Propositions (« Tout valider » possible).' : ' : un administrateur va les valider.');
      XL.okIgn = rep.ignores || []; XL.analyse = null;
      renderMsg();
      toast('✓ <b>Fichier réimporté</b> · ' + rep.n + ' proposition' + (rep.n > 1 ? 's' : ''));
    } catch (e) { if (!refusal(e)) XL.err = e.message + (e.rep && e.rep.ignores && e.rep.ignores.length ? ' · ' + e.rep.ignores.join(' · ') : ''); }
    finally { XL.busy = false; rerenderXl(); }
  }
  const dessinerXl = () => { const A = W.app; if (A && A.view() === 'excel') A.render(); }, rerenderXl = () => quandLibre(dessinerXl);
  W.excelLien = () => W.payload ? '<a class="btn xlbtn nosm" href="#excel" id="xlLien">Excel</a>' : '';
  // réimport d'un fichier téléchargé depuis l'app (feuille cachée APP_ORIGINE) : changements cochés, envoyés en propositions
  function reimportHTML(dis) {
    const a = XL.analyse; let h = '';
    {
      const n = a.changements.filter((c, i) => XL.coches[i]).length;
      const dec = a.decalees.length > 0, couleurs = impAvecCouleurs() ? `<button class="btn" type="button" data-act="webImpTelecharge" data-mode="couleurs" id="xlCouleurs"${dis}>Reprendre seulement les couleurs</button>` : '';
      const tout = estAdmin() ? `<button class="btn${dec ? ' primary' : ''}" type="button" data-act="webImpTelecharge" id="xlTout"${dis}>Remplacer tout le dépouillement</button>${couleurs}` : '';
      const lig = (c, i) => {
        const cb = `<input type="checkbox" data-xlc="${i}"${XL.coches[i] ? ' checked' : ''}${dis} aria-label="Garder ce changement">`;
        if (c.type === 'cellule') return `<label class="xlch">${cb}<span><b>Séq. ${esc(c.seq)} · ${esc(c.colonne)}</b><span class="pcols"><span><span class="label">Téléchargée</span>${bloc(c.avant)}</span><span><span class="label">Importée</span>${bloc(c.texte, 'new')}</span></span></span></label>`;
        if (c.type === 'ajout') return `<label class="xlch">${cb}<span><b>Séq. ${esc(c.seq)} · séquence ajoutée</b> <span class="hint">${c.apres ? 'après la séq. ' + esc(c.apres) : 'en tête'}</span>${bloc(Object.keys(c.valeurs).map(k => k + ' : ' + c.valeurs[k]).join('\n'), 'new')}</span></label>`;
        return `<label class="xlch">${cb}<span><b>Séq. ${esc(c.seq)} · séquence supprimée</b>${bloc(Object.keys(c.contenu).filter(k => c.contenu[k]).map(k => k + ' : ' + c.contenu[k]).join('\n'))}</span></label>`;
      };
      h += `<div class="xlres"><h3>${esc(XL.fichier)} · ${a.changements.length} changement${a.changements.length > 1 ? 's' : ''}</h3>
        ${a.sansOrigine ? '<p class="log err" style="margin:0 0 8px">Ce fichier ne vient pas de l’app (ou sa feuille cachée APP_ORIGINE a été supprimée) : il est comparé au dépouillement tel qu’il est maintenant. Vérifie chaque ligne.</p>' : `<p class="hint" style="margin:0 0 8px">Comparé à la version téléchargée le ${esc(quand(a.telecharge))}.</p>`}
        ${impDecaleesHTML(a.decalees)}
        ${a.ignores.length ? `<details class="xlign"${a.ignores.length < 5 ? ' open' : ''}><summary class="hint">${a.ignores.length} élément${a.ignores.length > 1 ? 's' : ''} ignoré${a.ignores.length > 1 ? 's' : ''}</summary><ul>${a.ignores.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}
        ${a.changements.length ? `<div class="xllist" id="xlList">${a.changements.slice(0, 400).map(lig).join('')}</div>${a.changements.length > 400 ? `<p class="hint">… et ${a.changements.length - 400} autres (tous envoyés s’ils restent cochés).</p>` : ''}
          <div class="row"><button class="btn${dec ? '' : ' primary'}" type="button" data-act="webXlSend" id="xlSend"${dis || (!n ? ' disabled' : '')}>${XL.busy ? 'Envoi…' : 'Envoyer ' + n + ' changement' + (n > 1 ? 's' : '') + ' en propositions'}</button>${tout}<button class="btn" type="button" data-act="webXlCancel"${dis}>Annuler</button></div>`
          : `<p class="hint">Aucun texte n’a changé par rapport à la version téléchargée.</p>${tout ? `<div class="row">${tout}</div>` : ''}`}</div>`;
    }
    return h;
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.xlc != null) { XL.coches[+t.dataset.xlc] = t.checked; const b = document.getElementById('xlSend'); const n = XL.analyse ? XL.analyse.changements.filter((c, i) => XL.coches[i]).length : 0; if (b) { b.textContent = 'Envoyer ' + n + ' changement' + (n > 1 ? 's' : '') + ' en propositions'; b.disabled = !n; } }
  });
  // =====================================================================================
  // Version 14 : import d'un tableau (Excel ou Google Sheets, depuis l'ordinateur ou Drive), correspondance des colonnes
  // faite à la main par un administrateur (mémorisée par membre), aperçu, garder / remplacer / ajouter / ignorer, annulation
  // en un clic ; un contributeur envoie son tableau tel quel (proposition « tableau à importer »).
  // =====================================================================================
  const IMP = { etape: '', busy: false, err: '', ok: '', nom: '', type: '', wb: null, onglets: [], onglet: '', lien: '', grille: null, titres: 0, ep: 0,
    membre: '', soumission: '', corr: {}, creer: {}, origine: {}, memo: null, choix: {}, version: null, apercu: null, resultat: null, coupe: false, armed: false,
    mode: '', tout: null, choixTout: null, interrompu: '',     // version 19 : mode 'tout' = remplacer tout le dépouillement
    telecharge: false,                                         // fichier téléchargé depuis l'app : ses titres sont ceux du dépouillement
    fonds: {}, regles: false, couleurs: null };                // version 20 : couleurs du tableau ; mode 'couleurs' = elles seules
  W.imp = IMP;
  const TYPE_TABLEAU = 'tableau à importer';
  const NON_REPRISE = '(non reprise)';
  const IMPORT_MAX = 5000, TEXTE_MAX = 5000;   // limites du script : changements par import, caractères par case
  const pl = (n, un, des) => n.toLocaleString('fr-FR') + ' ' + (n > 1 ? des || un + 's' : un);
  const impReset = () => Object.assign(IMP, { etape: '', busy: false, err: '', ok: '', laisses: null, nom: '', type: '', wb: null, onglets: [], onglet: '', lien: '', grille: null, titres: 0, ep: 0,
    membre: '', soumission: '', corr: {}, creer: {}, origine: {}, choix: {}, version: null, apercu: null, resultat: null, coupe: false, armed: false,
    mode: '', tout: null, choixTout: null, interrompu: '', telecharge: false, fonds: {}, regles: false, couleurs: null });
  // grille d'une feuille SheetJS : texte affiché, lignes et colonnes vides de la fin retirées
  function grilleFeuille(ws) {
    const g = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }).map(r => r.map(x => String(x == null ? '' : x).replace(/\r/g, '')));
    while (g.length && !g[g.length - 1].some(x => x.trim())) g.pop();
    return g;
  }
  // classeur gardé avec ses fichiers : couleurs.js y lit les couleurs
  const lireClasseur = octets => window.XLSX.read(octets, { type: 'array', bookFiles: true });
  // couleurs de fond de l'onglet ouvert ; un fichier où elles ne se lisent pas s'importe quand même, sans elles
  function impLireCouleurs() {
    let lu = null;
    try { lu = window.COULEURS.lire(IMP.wb, IMP.onglet, { lignes: IMP.grille.length, colonnes: Math.max(0, ...IMP.grille.map(r => r.length)) }); }
    catch (e) { log('Couleurs illisibles dans ' + IMP.nom + ' : ' + e.message); }
    IMP.fonds = lu ? lu.fonds : {}; IMP.regles = !!lu && lu.regles;
  }
  // première ligne non vide : simple point de départ, modifiable (l'outil ne devine pas la ligne des titres)
  const premiereLigne = g => { for (let r = 0; r < g.length; r++) if ((g[r] || []).some(x => ntx(x))) return r; return 0; };
  function impOuvrirClasseur(wb, nom, type) {
    const feuilles = wb.SheetNames.filter(n => n !== 'APP_ORIGINE');
    if (!feuilles.length) throw new Error('aucune feuille lisible dans ce fichier');
    Object.assign(IMP, { wb, nom, type, onglets: feuilles });
    impChoisirOnglet(feuilles[0]);
  }
  function impChoisirOnglet(o) {
    IMP.onglet = o; IMP.grille = grilleFeuille(IMP.wb.Sheets[o]); IMP.titres = premiereLigne(IMP.grille); IMP.apercu = null; impLireCouleurs();
    IMP.etape = 'colonnes'; impPreremplir();
  }
  // le tableau est de la personne qui l'importe, sauf si elle en choisit une autre : ses colonnes sont pré-remplies comme la dernière fois
  const impMoi = () => { if (estAdmin() && !IMP.membre) IMP.membre = W.email; };
  // fichier choisi sur l'ordinateur ; téléchargé depuis l'app (feuille APP_ORIGINE), il est comparé à la version téléchargée (lireExcel), et
  // un administrateur peut lui faire prendre la place de tout le dépouillement : il est déjà ouvert pour ça (webImpTelecharge)
  async function impFichier(file) {
    impReset(); XL.analyse = null; XL.err = ''; XL.ok = '';
    IMP.busy = true; IMP.nom = file.name; rerenderXl();
    try {
      await chargerSheetJs();
      const wb = lireClasseur(new Uint8Array(await file.arrayBuffer()));
      IMP.telecharge = !!wb.Sheets.APP_ORIGINE; impMoi();
      if (!IMP.telecharge || estAdmin()) impOuvrirClasseur(wb, file.name, 'fichier');
      if (IMP.telecharge) {
        const h = ligneTete(IMP.grille || [], seqColName()); if (h > 0) { IMP.titres = h; impPreremplir(); }
        IMP.busy = false; IMP.etape = ''; return lireExcel(file, wb);
      }
    } catch (e) { IMP.err = 'Fichier illisible : ' + e.message; IMP.etape = ''; }
    finally { IMP.busy = false; rerenderXl(); }
  }
  // fichier du Drive (lien collé) : lu par le script (Google Sheet : texte affiché ; Excel : fichier lu ici)
  async function impDrive(onglet) {
    const lien = (IMP.lien || '').trim();
    if (!lien) { IMP.err = 'Colle le lien du fichier Drive.'; return rerenderXl(); }
    const garde = { lien, membre: IMP.membre, soumission: IMP.soumission };
    if (!onglet) { impReset(); Object.assign(IMP, garde); }
    IMP.busy = true; IMP.err = ''; rerenderXl();
    try {
      const rep = await call('lireDrive', { lien, onglet: onglet || '' }); impMoi();
      if (rep.type === 'sheet') {
        Object.assign(IMP, { wb: null, nom: rep.nom, type: 'sheet', onglets: rep.onglets || [], onglet: rep.onglet, grille: rep.grille || [], fonds: rep.fonds || {}, apercu: null, corr: {}, etape: 'colonnes' });
        IMP.titres = premiereLigne(IMP.grille); impPreremplir();
      } else {
        await chargerSheetJs();
        const bin = atob(rep.base64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        impOuvrirClasseur(lireClasseur(u), rep.nom, 'fichier');
      }
    } catch (e) { if (!refusal(e)) IMP.err = e.code === 'ACTION_INCONNUE' ? 'Le script Google n’est pas encore à jour (version 14).' : e.message; }
    finally { IMP.busy = false; rerenderXl(); }
  }
  // colonnes du dépouillement (titres de l'onglet DEPOUILLEMENT) ; DATE TOURNAGE exclue (elle vient des FDS et du PDT)
  function colonnesDep() {
    const g = grille(), sc = seqColName(), h = g ? ligneTete(g, sc) : -1, d = dep();
    if (h < 0) return { h, cols: [] };
    const vus = {}, cols = [];
    g[h].forEach((t, i) => {
      const n = nomCol(t), k = cleCol(t); if (!n || vus[k]) return; vus[k] = 1;
      const c = d && d.columns.find(x => cleCol(x.name) === k);
      cols.push({ nom: n, cle: k, i, tournage: !!(c && c.role === 'tournage'), seq: k === cleCol(sc) });
    });
    return { h, cols };
  }
  const titresFichier = () => { const r = (IMP.grille || [])[IMP.titres] || []; const out = []; r.forEach((t, i) => { if (nomCol(t)) out.push({ i, nom: nomCol(t), cle: cleCol(t), brut: ntx(t) }); }); return out; };
  // même règle que le script : une date de tournage n'est jamais importée, ni sa colonne créée
  const estTournage = cle => /^(DATE (DE )?TOURNAGE|JOUR (DE )?TOURNAGE|TOURNAGE|DATE TOURN|DATE$|DATES$)/.test(cle);
  // correspondance pré-remplie : celle mémorisée pour ce membre, sinon le même titre exactement ; tout reste modifiable
  function impPreremplir() {
    if (!estAdmin()) return;
    const memo = !IMP.telecharge && (IMP.memo || {})[String(IMP.membre || '').trim().toLowerCase()] || {};
    const dc = colonnesDep().cols;
    IMP.corr = {}; IMP.creer = {}; IMP.origine = {};
    titresFichier().forEach(t => {
      const m = Object.keys(memo).find(k => P.fold(k).toUpperCase().replace(/\s+/g, ' ').trim() === t.cle);
      if (m != null) {
        const v = memo[m], c = dc.find(x => cleCol(x.nom) === cleCol(v) && !x.tournage);
        IMP.corr[t.i] = c ? c.nom : ''; IMP.origine[t.i] = 'mémorisée';
      } else {
        const c = dc.find(x => x.cle === t.cle && !x.tournage);
        IMP.corr[t.i] = c ? c.nom : ''; IMP.origine[t.i] = c ? 'même titre' : '';
      }
    });
  }
  async function impChargerMemo() {
    if (IMP.memo || !estAdmin() || !W.jeton) return;
    try { const rep = await call('correspondances'); IMP.memo = rep.correspondances || {}; } catch (e) { IMP.memo = {}; if (refusal(e)) return; }
    if (IMP.grille) { impPreremplir(); rerenderXl(); }
  }
  // les colonnes du tableau qui vont dans le dépouillement (liens : f = celle du tableau, d = celle du dépouillement) et celles qui restent
  // de côté, ou {err}
  function impLiens() {
    const D = colonnesDep(), F = IMP.grille || [], T = titresFichier();
    if (D.h < 0) return { err: 'Colonne « ' + seqColName() + ' » introuvable dans le dépouillement.' };
    const seqDep = D.cols.find(c => c.seq);
    const fSeq = T.find(t => cleCol(IMP.corr[t.i] || '') === seqDep.cle);
    if (!fSeq) return { err: 'Indique quelle colonne du tableau contient les numéros de séquence (à relier à « ' + seqDep.nom + ' »).' };
    // colonne à créer : celle du dépouillement si elle existe entre-temps (import relancé après une coupure)
    const versDep = t => IMP.creer[t.i] ? D.cols.find(c => c.cle === t.cle) || { nom: t.nom, i: -1, neuve: true, brut: t.brut, n: 0 } : D.cols.find(c => c.nom === IMP.corr[t.i]);
    const liens = T.filter(t => t !== fSeq && (IMP.creer[t.i] || IMP.corr[t.i])).map(t => ({ f: t, d: versDep(t) })).filter(l => l.d && !l.d.tournage && !l.d.seq);
    const vers = {}; liens.forEach(l => { (vers[cleCol(l.d.nom)] = vers[cleCol(l.d.nom)] || []).push(l); });
    const doubles = Object.values(vers).filter(L => L.length > 1);
    if (doubles.length) return { err: 'Une colonne du dépouillement ne peut recevoir qu’une colonne du tableau : ' + doubles.map(L => '« ' + L[0].d.nom + ' » ← ' + L.map(l => '« ' + l.f.nom + ' »').join(' et ')).join(' ; ') + '.' };
    const largeur = Math.max(0, ...F.slice(IMP.titres).map(r => (r || []).length));
    let sansTitre = 0;
    for (let i = 0; i < largeur; i++) if (!nomCol((F[IMP.titres] || [])[i])) sansTitre += F.slice(IMP.titres + 1).filter(r => ntx((r || [])[i])).length;
    // colonnes dont la couleur suit : celles que le tableau remplit, les numéros et, pour sa couleur seulement, la DATE TOURNAGE
    const date = D.cols.find(c => c.tournage), fDate = date && T.find(t => t.cle === date.cle);
    const couleurs = liens.concat({ f: fSeq, d: seqDep }, fDate ? { f: fDate, d: date } : []);
    return { h: D.h, seqDep, fSeq, liens, couleurs, neuves: liens.filter(l => l.d.neuve).map(l => l.d), notes: sansTitre ? [pl(sansTitre, 'texte') + ' dans des colonnes sans titre du tableau : pas lu' + (sansTitre > 1 ? 's' : '') + '. Donne-leur un titre dans le fichier pour les importer.'] : [],
      absentes: D.cols.filter(c => !c.seq && !c.tournage && !liens.some(l => l.d === c)).map(c => c.nom), nonReprises: T.filter(t => t !== fSeq && !IMP.corr[t.i] && !IMP.creer[t.i]).map(t => t.nom) };
  }
  // aperçu : chaque ligne du tableau (clé : numéro de séquence) comparée au dépouillement tel qu'il est maintenant. Version 18 : les
  // numéros sont comparés sans les espaces (« 4B » = « 4 B ») ; tout ce qui n'est pas lu est dit (doublons, textes trop longs, colonnes
  // sans titre) ; une séquence ajoutée va à sa place d'après son numéro.
  function impCalculer() {
    const g = grille(), F = IMP.grille || [], L0 = impLiens(); if (L0.err) return L0;
    const { h, seqDep, fSeq, liens } = L0, cleNum = t => P.normId(t) || normSeq(t), lignesDep = new Map();
    for (let r = h + 1; r < g.length; r++) {
      const s = ntx((g[r] || [])[seqDep.i]), k = cleNum(s); if (!s) continue;
      if (lignesDep.has(k)) lignesDep.get(k).push({ s, r }); else lignesDep.set(k, [{ s, r }]);
    }
    const ranges = [...lignesDep].filter(([k]) => /^\d/.test(k)).map(([k, L]) => ({ k, s: L[0].s })).sort((a, b) => P.cmpId(a.k, b.k));
    const placeDe = k => {
      if (!/^\d/.test(k)) return 'en bas du dépouillement';
      let avant = null; for (const x of ranges) { if (P.cmpId(x.k, k) >= 0) break; avant = x; }
      return avant ? 'après la séq. ' + avant.s : 'en premier';
    };
    const vus = new Set(), changements = [], notes = [], longs = [], autrement = [];
    let identiques = 0, vides = 0, sansNum = 0;
    const tropLong = (s, col, t) => { if (t.length <= TEXTE_MAX) return false; longs.push('séq. ' + s + ' · ' + col + ' (' + pl(t.length, 'caractère') + ')'); return true; };
    for (let r = IMP.titres + 1; r < F.length; r++) {
      const row = F[r] || [], s = decaler(ntx(row[fSeq.i]), IMP.ep);   // version 15 : épisode choisi (1 → 701 pour l'ép. 7)
      if (!s) { if (row.some(x => ntx(x))) sansNum++; continue; }
      const k = cleNum(s);
      if (vus.has(k)) { notes.push('Séq. ' + s + ' en double dans le tableau : seule la première ligne est lue.'); continue; }
      vus.add(k);
      if (lignesDep.has(k)) {
        const L = lignesDep.get(k), exactes = L.filter(x => x.s === s), l0 = L.length === 1 ? L[0] : exactes.length === 1 ? exactes[0] : null;
        if (!l0) { notes.push('Séq. ' + s + ' : sur ' + L.length + ' lignes dans le dépouillement (' + L.map(x => x.r + 1).join(', ') + '). Rien n’y est écrit : corrige d’abord un des deux numéros.'); continue; }
        if (l0.s !== s) autrement.push('« ' + s + ' » = « ' + l0.s + ' »');
        const rd = g[l0.r] || [];
        liens.forEach(l => {
          const b = propre(row[l.f.i]), a = l.d.neuve ? '' : ntx(rd[l.d.i]);
          if (!ntx(b)) { if (a) vides++; return; }
          if (ntx(b) === a) { identiques++; return; }
          if (tropLong(l0.s, l.d.nom, b)) return;
          if (l.d.neuve) l.d.n++;
          changements.push({ type: 'cellule', seq: l0.s, colonne: l.d.nom, avant: a, texte: b, neuve: !!l.d.neuve });
        });
      } else {
        const valeurs = {};
        liens.forEach(l => { const v = propre(row[l.f.i]); if (!ntx(v) || tropLong(s, l.d.nom, v)) return; valeurs[l.d.nom] = v; if (l.d.neuve) l.d.n++; });
        changements.push({ type: 'ajout', seq: s, valeurs, place: placeDe(k) });
      }
    }
    if (longs.length) notes.unshift((longs.length > 1 ? 'Textes trop longs, pas importés' : 'Texte trop long, pas importé') + ' (' + pl(TEXTE_MAX, 'caractère') + ' au plus par case) : ' + longs.join(' ; ') + '.');
    notes.push(...L0.notes);
    if (sansNum) notes.push(pl(sansNum, 'ligne') + ' sans numéro de séquence : ignorée' + (sansNum > 1 ? 's' : '') + '.');
    if (autrement.length) notes.push((autrement.length > 1 ? 'Numéros écrits' : 'Numéro écrit') + ' autrement dans le tableau, reconnu' + (autrement.length > 1 ? 's' : '') + ' : ' + autrement.join(', ') + '.');
    return { changements, notes, identiques, vides, absentes: L0.absentes, nonReprises: L0.nonReprises, neuves: L0.neuves, seqFichier: fSeq.nom, liens: liens.length };
  }
  // version 19 : séquences que le tableau écrit sous un autre numéro ; comparées case par case, leurs textes iraient à d'autres
  const impDecalees = (A, B) => window.REMPLACER.preparer(A, B).renumerotees.map(([i, j]) => A[i].seq + ' → ' + B[j].seq);
  function impApercu(choixAvant) {
    const a = impCalculer();
    if (a.err) { IMP.err = a.err; return rerenderXl(); }
    IMP.err = ''; IMP.apercu = a; IMP.choix = {}; IMP.coupe = false; IMP.mode = '';
    const { A, B } = impLignes(impLiens()); a.decalees = impDecalees(A, B); a.numeros = W.decalesDe(B);
    if (IMP.version == null) IMP.version = versionDuNom(IMP.nom);   // écrite dans le nom du fichier, sinon laissée à remplir
    // jamais d'écrasement sans choix ; une colonne à créer est vide, ses textes n'écrasent rien
    a.changements.forEach((c, i) => { IMP.choix[i] = choixAvant && choixAvant[cleChange(c)] || (c.type === 'ajout' ? 'ajouter' : c.neuve ? 'remplacer' : 'garder'); });
    IMP.etape = 'apercu'; rerenderXl();
  }
  // une étape commence, ou s'arrête sur une erreur : l'écran se place à son début, pas là où était le bouton
  function impMontrer() {
    const el = ['impErr', 'impApercuBox', 'impRes'].map(id => document.getElementById(id)).find(Boolean); if (!el) return;
    viserTitre(el.querySelector('h3') || el); el.scrollIntoView({ block: 'start' });
  }
  const cleChange = c => c.type + '|' + normSeq(c.seq) + '|' + cleCol(c.colonne || '');
  const impChoisi = (c, i) => c.type === 'ajout' ? IMP.choix[i] === 'ajouter' : IMP.choix[i] === 'remplacer';
  function impBouton() {
    const a = IMP.apercu, C = a.changements.filter(impChoisi), r = C.filter(c => c.type === 'cellule' && !c.neuve).length, n = C.filter(c => c.type === 'ajout').length;
    return { vide: !C.length && !a.neuves.length, texte: `Importer : ${pl(r, 'remplacement')}, ${pl(n, 'ajout')}${a.neuves.length ? ', ' + pl(a.neuves.length, 'colonne créée', 'colonnes créées') : ''}` };
  }
  // les choix de colonnes gardés pour ce membre ; laisser de côté une colonne que le dépouillement n'a pas n'en est pas un
  const impGardes = () => {
    const D = colonnesDep().cols;
    return titresFichier().filter(t => IMP.creer[t.i] || IMP.corr[t.i] || D.some(c => c.cle === t.cle)).map(t => ({ fichier: t.nom, colonne: IMP.creer[t.i] ? t.nom : IMP.corr[t.i] || '' }));
  };
  // d'où vient le tableau et où vont ses colonnes : ce que le script reçoit pour tout import
  const impDemande = a => ({ fichier: IMP.nom + (IMP.onglet && IMP.onglets.length > 1 ? ' › ' + IMP.onglet : ''), membre: IMP.membre, soumission: IMP.soumission, seqColonne: seqColName(),
    correspondance: IMP.telecharge ? null : impGardes(), colonnesCreees: a.neuves.map(c => c.brut) });
  async function impImporter() {
    const a = IMP.apercu; if (!a || IMP.busy) return;
    const changements = a.changements.filter(impChoisi).map(c => c.type === 'ajout' ? { type: 'ajout', seq: c.seq, valeurs: c.valeurs } : { type: 'cellule', seq: c.seq, colonne: c.colonne, avant: c.avant, texte: c.texte });
    if (!changements.length && !a.neuves.length) { IMP.err = 'Rien à écrire : choisis « Remplacer » ou « Ajouter » sur au moins une ligne.'; return rerenderXl(); }
    if (changements.length > IMPORT_MAX) { IMP.err = pl(changements.length, 'changement') + ' choisis : ' + IMPORT_MAX.toLocaleString('fr-FR') + ' au plus par import. Reviens aux colonnes, relie-en moins, puis importe les autres dans un second import.'; return rerenderXl(); }
    const version = versionTapee(IMP.version);
    IMP.busy = true; IMP.err = ''; IMP.coupe = false; rerenderXl();
    try {
      const rep = await enchainer(() => call('importerTableau', Object.assign(impDemande(a), { changements }, version ? { version } : {})));
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      IMP.memo = null; PROP.liste = null; PROP.journal = null;
      IMP.resultat = Object.assign(rep, { le: Date.now() }); IMP.etape = 'fait'; IMP.armed = false;
      renderMsg(); refresh(true);
      toast(rep.restees ? '<b>Import à finir</b> · reste ' + pl(rep.restees, 'écriture') : '✓ <b>Import écrit</b> · ' + pl(rep.ecrits, 'écriture'));
    } catch (e) { if (!refusal(e)) { IMP.err = e.message; IMP.coupe = e.code === 'IMPORT_COUPE'; if (IMP.coupe) { PROP.journal = null; refresh(true); } } }
    finally { IMP.busy = false; rerenderXl(); impMontrer(); }
  }
  // import coupé en route, ou trop long pour Google : le dépouillement est relu, puis l'aperçu ne montre plus que ce qui reste, avec les
  // mêmes choix. Rien n'est écrit deux fois.
  async function impReste() {
    if (IMP.busy || !IMP.apercu) return;
    const choix = {}; IMP.apercu.changements.forEach((c, i) => { choix[cleChange(c)] = IMP.choix[i]; });
    IMP.busy = true; IMP.err = ''; rerenderXl();
    try { await relire(); } catch (e) { IMP.err = e.message; }
    IMP.busy = false; IMP.resultat = null;
    if (IMP.err) { IMP.etape = 'apercu'; return rerenderXl(); }
    impApercu(choix);
  }
  async function impEnvoyer() {
    if (IMP.busy || !IMP.grille) return;
    IMP.busy = true; IMP.err = ''; rerenderXl();
    try {
      const rep = await enchainer(() => call('envoyerTableau', { fichier: IMP.nom, onglet: IMP.onglets.length > 1 ? IMP.onglet : '', titres: IMP.titres, grille: IMP.grille, fonds: IMP.fonds }));
      if (setWho(rep)) publish();
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      const nom = IMP.nom; impReset(); IMP.etape = 'envoye'; IMP.ok = 'Tableau « ' + nom + ' » envoyé : un administrateur va relier ses colonnes au dépouillement, vérifier l’aperçu puis l’importer.';
      renderMsg(); toast('✓ <b>Tableau envoyé</b> à un administrateur');
    } catch (e) { if (!refusal(e)) IMP.err = e.message; }
    finally { IMP.busy = false; rerenderXl(); }
  }
  // annuler tout un import (depuis le résultat ou l'Historique). Un gros import se défait en plusieurs demandes : l'app les enchaîne.
  // Un remplacement se défait d'un bloc ; si le dépouillement a changé depuis, la liste de ce qui serait perdu est montrée d'abord (force).
  async function annulerImport(id, ou, force) {
    const st = ou === 'journal' ? PROP : IMP, dire = t => { if (ou === 'journal') PROP.jmsg = t; else IMP.ok = t; rerenderXl(); rerenderSeq(); };
    if (PROP.impBusy) return;
    PROP.impBusy = true; IMP.err = ''; st.laisses = null; PROP.impConf = null; dire('Annulation de l’import ' + id + '…');
    let defaits = 0, dejaFaits = 0;
    try {
      let rep;
      for (;;) {
        rep = await enchainer(() => call('annulerImport', { import: id, seqColonne: seqColName(), force: !!force }));
        defaits += rep.defaits || 0; dejaFaits += rep.dejaFaits || 0;
        if (!rep.restees || !rep.defaits) break;
        dire('Annulation de l’import ' + id + ' : ' + pl(defaits, 'écriture défaite', 'écritures défaites') + ', reste ' + rep.restees.toLocaleString('fr-FR') + '…');
      }
      journalRecu(rep);
      if (rep.parametres && W.payload) W.payload.parametres = rep.parametres;
      if (rep.attente && W.payload) W.payload.attente = rep.attente;
      PROP.liste = null; st.laisses = rep.laisses || [];
      const n = st.laisses.length, sansEffet = dejaFaits ? ' · ' + pl(dejaFaits, 'écriture n’avait rien changé', 'écritures n’avaient rien changé') : '';
      if (ou !== 'journal') { IMP.resultat = null; if (IMP.interrompu) IMP.tout = null; else IMP.etape = ''; IMP.interrompu = ''; }
      if (rep.remplace) dire('Remplacement annulé : le dépouillement est revenu comme avant.');
      else if (rep.couleurs != null) dire('Reprise des couleurs annulée : ' + pl(rep.couleurs, 'case a repris sa couleur', 'cases ont repris leur couleur') + ' d’avant.');
      else dire('Import ' + id + (rep.restees ? ' annulé en partie : ' : ' annulé : ') + pl(defaits, 'écriture défaite', 'écritures défaites') + sansEffet + (n ? ' · ' + pl(n, 'laissée') + ' en place :' : '.'));
      refresh(true);
    } catch (e) {
      if (!refusal(e)) {
        if (ou === 'journal') PROP.jmsg = '⚠ ' + e.message; else { IMP.ok = ''; IMP.err = e.message; }
        if (e.code === 'CONFLIT' && e.rep && e.rep.actuel) PROP.impConf = { id, perdu: e.rep.actuel };
      }
    } finally { PROP.impBusy = false; delete PROP.impArmed; IMP.armed = false; rerenderXl(); rerenderSeq(); }
  }
  // ce que l'annulation n'a pas pu remettre (cases modifiées depuis…) : la liste, courte d'emblée, repliée sinon
  const confImport = (id, act) => (!PROP.impConf || PROP.impConf.id !== id ? '' : `<div class="ecartbox" data-impconf="${esc(id)}" role="note"><b>Serait perdu</b><ul>${PROP.impConf.perdu.split('\n').map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    <button class="btn small" type="button" data-act="${act}" data-imp="${esc(id)}"${PROP.impBusy ? ' disabled' : ''}>Annuler quand même</button></div>`);
  const listeDite = L => !L || !L.length ? '' : L.length < 9 ? `<ul class="xlign">${L.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : `<details class="xlign"><summary>Voir les ${L.length}</summary><ul>${L.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>`;
  W.annulerImport = annulerImport;
  // carte Propositions « tableau à importer » : l'administrateur prépare l'import (colonnes, aperçu) dans l'écran Excel
  async function preparerTableau(id) {
    impReset(); XL.analyse = null; XL.ok = ''; XL.err = '';
    IMP.busy = true; IMP.soumission = id; location.hash = '#excel'; rerenderXl();
    try {
      const rep = await call('tableauImport', { id });
      Object.assign(IMP, { nom: rep.fichier, type: 'tableau', wb: null, onglets: rep.onglet ? [rep.onglet] : [], onglet: rep.onglet || '', grille: rep.grille, fonds: rep.fonds || {}, titres: rep.titres || 0, membre: rep.membre, soumission: rep.id, etape: 'colonnes' });
      IMP.memo = Object.assign({}, IMP.memo || {}, { [String(rep.membre).toLowerCase()]: rep.correspondance || {} });
      impPreremplir();
    } catch (e) { if (!refusal(e)) { IMP.err = e.message; IMP.soumission = ''; } }
    finally { IMP.busy = false; rerenderXl(); }
  }
  W.preparerTableau = preparerTableau;

  // ---------- version 19 : remplacer tout le dépouillement ----------
  // Le tableau prend la place du dépouillement (calcul : src/remplacer.js ; écriture et retour en arrière : le script). L'aperçu montre
  // d'abord ce qui se perdrait : séquences disparues, textes écrits dans l'app ou dans le Sheet que le tableau n'a pas, cases qu'il vide.
  const choixVides = () => ({ garder: {}, tableau: {}, absents: true, vides: false, couleurs: true });   // rangés par séquence : ils restent si l'aperçu est relancé
  // couleurs de la ligne r du tableau, dans l'ordre des colonnes C ('' : aucune) ; ce que le script reçoit avec elles : les colonnes et leurs titres
  const impFonds = (C, r) => C.map(l => IMP.fonds[r + ':' + l.f.i] || '');
  const impColonnesCouleur = C => ({ colonnes: C.map(l => l.d.nom), titres: impFonds(C, IMP.titres) });
  const impAvecCouleurs = () => Object.keys(IMP.fonds).length > 0 && !W.scriptVieux;
  // les lignes du dépouillement et celles du tableau, sur les mêmes colonnes : celles que le tableau remplit
  function impLignes(L) {
    const g = grille(), F = IMP.grille || [], d = dep(), mode = modeEp(params(), d), iDe = r => (d.roles[r] ? colIdx(d.roles[r]) : -1);
    const rang = r => { const i = iDe(r); return i < 0 ? -1 : L.liens.findIndex(l => l.d.i === i); };
    const LIEU = ['ville', 'decor', 'sousDecor'].map(rang), ACTION = rang('action'), EP = rang('episode');
    const ligne = (n, seq, textes, lire) => ({ ligne: n, seq, textes, nom: ['decor', 'sousDecor', 'effet'].map(r => nomCol(lire(r))).filter(Boolean).join(' · '),
      lieu: LIEU.map(k => textes[k] || '').join(' '), texte: textes[ACTION] || '', ep: mode === 'FILM' ? 1 : mode === 'COLONNE' ? +(/\d+/.exec(textes[EP] || '') || [1])[0] : P.epOf(P.normId(seq)) });
    const A = [], B = [];
    for (let r = L.h + 1; r < g.length; r++) {
      const row = g[r] || []; if (row.some(x => ntx(x))) A.push(ligne(r + 1, ntx(row[L.seqDep.i]), L.liens.map(l => (l.d.neuve ? '' : ntx(row[l.d.i]))), x => row[iDe(x)]));
    }
    for (let r = IMP.titres + 1; r < F.length; r++) {
      const row = F[r] || [], seq = decaler(ntx(row[L.fSeq.i]), IMP.ep), textes = L.liens.map(l => ntx(row[l.f.i]));
      if (seq || textes.some(Boolean)) B.push(Object.assign(ligne(0, seq, textes, x => textes[rang(x)]), { fonds: impFonds(L.couleurs, r) }));
    }
    return { A, B };
  }
  // ecrits : ce que le script a retrouvé de la main de quelqu'un (ecritDansApp)
  function impPlan(ecrits) {
    const L = impLiens(); if (L.err) return L;
    const { A, B } = impLignes(L), cases = new Map(), dits = new Map(), vus = {};
    ecrits.cases.forEach(x => {
      const c = L.liens.findIndex(l => cleCol(l.d.nom) === cleCol(x.colonne));
      if (c >= 0) cases.set(x.ligne + ':' + c, x);
      if (x.texte) dits.set(x.ligne, (dits.get(x.ligne) || []).concat(x));
    });
    const plan = window.REMPLACER.preparer(A, B, new Set(cases.keys()));
    if (!plan.B.some(l => l.num)) return { err: 'Aucun numéro de séquence dans la colonne « ' + L.fSeq.nom + ' » du tableau.' };
    plan.A.forEach(l => { const k = l.num || P.fold(l.seq + ' ' + l.textes.join(' ')); vus[k] = (vus[k] || 0) + 1; l.cle = k + (vus[k] > 1 ? '~' + vus[k] : ''); });
    return Object.assign(L, { plan, cases, dits, ajoutees: new Set(ecrits.ajoutees), empreinte: ecrits.empreinte, numeros: W.decalesDe(B) });
  }
  // une séquence ajoutée à la main dans l'app est gardée d'office : le tableau ne pouvait pas la connaître
  const toutGarde = x => { const l = IMP.tout.plan.A[x.i], v = IMP.choixTout.garder[l.cle]; return x.libre && (v == null ? IMP.tout.ajoutees.has(l.ligne) : v); };
  const cleCase = x => IMP.tout.plan.A[x.i].cle + '|' + cleCol(IMP.tout.liens[x.c].d.nom), toutPris = x => !!IMP.choixTout.tableau[cleCase(x)];
  function toutChoix() {
    const p = IMP.tout.plan, c = IMP.choixTout;
    return { absents: c.absents, vides: c.vides, couleurs: c.couleurs && impAvecCouleurs(), garder: new Set(p.retirees.filter(toutGarde).map(x => x.i)),
      tableau: new Set(p.cases.filter(x => x.genre === 'main' && toutPris(x)).map(x => p.A[x.i].ligne + ':' + x.c)) };
  }
  // séquences aujourd'hui, et après
  function toutCompte() {
    const p = IMP.tout.plan, n = L => L.filter(l => l.seq).length, gardees = p.retirees.filter(toutGarde).map(x => x.i).concat(IMP.choixTout.absents ? p.absents.flatMap(x => x.L) : []);
    return { avant: n(p.A), apres: n(p.B) + n(gardees.map(i => p.A[i])) };
  }
  // l'aperçu part d'un dépouillement tout juste relu, et de ce qui y a été écrit à la main depuis le tableau d'avant
  async function impTout() {
    if (IMP.busy || !IMP.grille) return;
    const L = impLiens(); if (L.err) { IMP.mode = ''; IMP.err = L.err; return rerenderXl(); }
    Object.assign(IMP, { mode: 'tout', etape: 'apercu', tout: null, choixTout: IMP.choixTout || choixVides(), busy: true, err: '', armed: false, interrompu: '' });
    if (IMP.version == null) IMP.version = versionDuNom(IMP.nom);
    rerenderXl();
    try {
      for (let essai = 1; !IMP.tout; essai++) {
        await relire();
        const ecrits = await call('ecritDansApp', { seqColonne: seqColName() });
        if (ecrits.empreinte === W.payload.dep.empreinte) IMP.tout = impPlan(ecrits);
        else if (essai > 2) throw panne('CONFLIT', 'Le dépouillement change en ce moment même. Relance l’aperçu dans un instant.');
      }
      if (IMP.tout.err) throw panne('INVALIDE', IMP.tout.err);
    } catch (e) { IMP.tout = null; if (!refusal(e)) IMP.err = e.message; }
    finally { IMP.busy = false; rerenderXl(); }
  }
  async function impRemplacer() {
    const T = IMP.tout; if (!T || IMP.busy) return;
    if (!IMP.armed) { IMP.armed = true; return rerenderXl(); }
    Object.assign(IMP, { busy: true, err: '', armed: false }); rerenderXl();
    try {
      const choix = toutChoix(), rep = await enchainer(() => call('remplacerDepouillement', Object.assign(impDemande(T), { empreinte: T.empreinte, version: versionTapee(IMP.version),
        colonnes: T.liens.map(l => l.d.nom), lignes: window.REMPLACER.composer(T.plan, choix) }, choix.couleurs ? { couleurs: impColonnesCouleur(T.couleurs) } : {})));
      if (W.payload && rep.attente) W.payload.attente = rep.attente;
      Object.assign(IMP, { memo: null, resultat: Object.assign(rep, { le: Date.now() }), etape: 'fait' }); PROP.liste = null; PROP.journal = null;
      renderMsg(); refresh(true);
      toast('✓ <b>Dépouillement remplacé</b> · ' + pl(rep.lignes, 'séquence'));
    } catch (e) {
      if (!refusal(e)) {
        IMP.err = e.message;
        if (e.code === 'CONFLIT') IMP.tout = null;                                       // le dépouillement a changé : l'aperçu est à relancer
        if (e.code === 'IMPORT_COUPE') { IMP.interrompu = e.rep.import; PROP.journal = null; refresh(true); }
      }
    } finally { IMP.busy = false; rerenderXl(); impMontrer(); }
  }

  // ---------- version 20 : reprendre seulement les couleurs ----------
  // Le tableau est relié au dépouillement comme pour un remplacement (une séquence renumérotée est retrouvée), mais seules les couleurs de fond
  // sont écrites. Le tableau fait foi : une case qui n'y a pas de couleur perd la sienne.
  function impPlanCouleurs() {
    const L = impLiens(); if (L.err) return L;
    L.couleurs = L.couleurs.filter(l => !l.d.neuve);     // une colonne que le dépouillement n'a pas n'est pas créée pour sa couleur
    L.nonReprises = titresFichier().filter(t => !L.couleurs.some(l => l.f.i === t.i)).map(t => t.nom);
    const { A, B } = impLignes(L), de = window.REMPLACER.preparer(A, B).de, ici = W.payload.dep.fonds, n = { prend: 0, change: 0, perd: 0 }, lignes = [];
    const compter = (r, l, apres) => { const avant = ici[r + ':' + l.d.i] || ''; if (avant !== apres) n[!avant ? 'prend' : apres ? 'change' : 'perd']++; };
    impFonds(L.couleurs, IMP.titres).forEach((x, c) => { if (x) compter(L.h, L.couleurs[c], x); });     // un titre sans couleur garde la sienne
    B.forEach((b, j) => {
      const a = A[de[j]]; if (!a) return;
      b.fonds.forEach((x, c) => compter(a.ligne - 1, L.couleurs[c], x)); lignes.push({ ligne: a.ligne, fonds: b.fonds });
    });
    return Object.assign(L, { n, lignes, inconnues: B.filter((b, j) => de[j] < 0), gardees: A.filter((a, i) => !de.includes(i)), empreinte: W.payload.dep.empreinte });
  }
  // l'aperçu part d'un dépouillement tout juste relu
  async function impVoirCouleurs() {
    if (IMP.busy || !IMP.grille) return;
    Object.assign(IMP, { mode: 'couleurs', etape: 'apercu', couleurs: null, tout: null, busy: true, err: '', armed: false, interrompu: '' }); rerenderXl();
    try { await relire(); const K = impPlanCouleurs(); if (K.err) throw panne('INVALIDE', K.err); IMP.couleurs = K; }
    catch (e) { if (!refusal(e)) IMP.err = e.message; }
    finally { IMP.busy = false; rerenderXl(); }
  }
  async function impReprendreCouleurs() {
    if (IMP.busy || !IMP.couleurs) return;
    Object.assign(IMP, { busy: true, err: '' }); rerenderXl();
    try {
      let rep = null;
      for (let essai = 1; !rep; essai++) {
        const K = impPlanCouleurs(); if (K.err) throw panne('INVALIDE', K.err);
        try { rep = await enchainer(() => call('reprendreCouleurs', Object.assign(impDemande(K), { empreinte: K.empreinte, couleurs: impColonnesCouleur(K.couleurs), lignes: K.lignes }))); }
        catch (e) { if (e.code !== 'CONFLIT' || essai > 2) throw e; await relire(); }     // quelqu'un vient d'écrire : aucun choix à refaire, l'app relie de nouveau
      }
      Object.assign(IMP, { memo: null, resultat: Object.assign(rep, { le: Date.now() }), etape: 'fait' }); PROP.journal = null;
      renderMsg(); refresh(true);
      toast('✓ <b>Couleurs reprises</b> · ' + pl(rep.couleurs, 'case'));
    } catch (e) {
      if (!refusal(e)) { IMP.err = e.message; if (e.code === 'IMPORT_COUPE') { IMP.interrompu = e.rep.import; PROP.journal = null; refresh(true); } }
    } finally { IMP.busy = false; rerenderXl(); impMontrer(); }
  }

  // ---------- écran Excel (sous l'onglet Dépouillement) ----------
  const cellCourte = t => { t = ntx(t).replace(/\s+/g, ' '); return t.length > 40 ? t.slice(0, 40) + '…' : t; };
  function impSourceHTML(dis) {
    return `<div class="impsrc"><div class="impopt"><span class="label">Depuis l’ordinateur</span><label class="btn${IMP.etape ? '' : ' primary'}"><input type="file" id="xlFile" accept=".xlsx,.xls,.xlsm,.csv,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden${dis}>Choisir un fichier…</label><span class="hint">Excel (.xlsx, .xls), CSV ou OpenDocument (.ods)</span></div>
      <div class="impopt"><span class="label">Depuis Drive</span><span class="implien"><input id="impLien" value="${esc(IMP.lien)}" placeholder="Lien du fichier (Google Sheet ou Excel)" autocomplete="off" spellcheck="false"${dis}><button class="btn" type="button" data-act="webImpDrive" id="impDriveBtn"${dis}>Lire</button></span><span class="hint">Dans Drive : clic droit sur le fichier › Partager › Copier le lien.</span></div></div>`;
  }
  const impOrigine = t => IMP.creer[t.i] ? 'Ajoutée à la fin du dépouillement, avec ce titre.' : estTournage(t.cle) ? 'La date de tournage vient des FDS et du PDT.' : IMP.corr[t.i] ? IMP.origine[t.i] || '' : '';
  function impColonnesHTML(dis) {
    const F = IMP.grille || [], admin = estAdmin();
    const n = F.length - IMP.titres - 1, T = titresFichier();
    let h = `<div class="impstep"><h3>${esc(IMP.nom)}${IMP.soumission ? ' <span class="chip warn">envoyé par ' + esc(IMP.membre) + '</span>' : ''}</h3>
      <div class="impgrid">${IMP.onglets.length > 1 ? `<label class="pl"><span class="label">Onglet</span><select id="impOnglet"${dis}>${IMP.onglets.map(o => `<option${o === IMP.onglet ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>` : ''}
        <label class="pl"><span class="label">Ligne des titres</span><select id="impTitres"${dis || (IMP.soumission ? ' disabled' : '')}>${F.slice(0, 15).map((r, i) => `<option value="${i}"${i === IMP.titres ? ' selected' : ''}>Ligne ${i + 1} : ${esc((r || []).filter(x => ntx(x)).slice(0, 4).map(cellCourte).join(' · ') || '(vide)')}</option>`).join('')}</select></label>
        ${admin && !IMP.soumission ? `<label class="pl"><span class="label">Tableau de${IMP.telecharge ? '' : ' (correspondance mémorisée pour ce membre)'}</span><input id="impMembre" list="impMembres" value="${esc(IMP.membre)}" autocomplete="off"${dis}><datalist id="impMembres">${(PERS.liste || []).map(p => `<option value="${esc(p.email)}">${esc(p.nom || '')}</option>`).join('')}</datalist></label>` : ''}</div>
      <p class="hint" style="margin:6px 0 0">${n} ligne${n > 1 ? 's' : ''} sous les titres · ${T.length} colonne${T.length > 1 ? 's' : ''} avec un titre.</p>`;
    if (!admin) {
      h += `<div class="impraw">${tableBrute(F, IMP.titres)}</div>${impRegles()}
        <p class="hint">Le tableau part tel quel, avec ses couleurs : un administrateur relie ses colonnes à celles du dépouillement, regarde l’aperçu, puis choisit ce qui est écrit. Rien n’est écrit avant.</p>
        <div class="row"><button class="btn primary" type="button" data-act="webImpEnvoyer" id="impEnvoyer"${dis || (n < 1 ? ' disabled' : '')}>${IMP.busy ? 'Envoi…' : 'Envoyer à un administrateur'}</button><button class="btn" type="button" data-act="webImpReset"${dis}>Annuler</button></div></div>`;
      return h;
    }
    const D = colonnesDep().cols.filter(c => !c.tournage), seqNom = (D.find(c => c.seq) || {}).nom;
    // version 15 : épisode du tableau (règle des centaines) : un tableau numéroté 1, 2… pour l'ép. 7 est relié aux séquences 701, 702…
    const prE = params(), centaines = modeEp(prE, dep()) === 'CENTAINES', nbE = Math.max(parseInt(prE.nbEpisodes, 10) || 0, IMP.ep || 0, 2);
    const epHTML = centaines ? `<label class="pl"><span class="label">Numéros du tableau</span><select id="impEp"${dis}><option value="0"${IMP.ep ? '' : ' selected'}>Tels quels (201 = ép. 2…)</option>${Array.from({ length: nbE - 1 }, (_, k) => k + 2).map(e => `<option value="${e}"${IMP.ep === e ? ' selected' : ''}>Ép. ${e} : 1, 2… = ${e}01, ${e}02…</option>`).join('')}</select></label>` : '';
    const rows = T.map(t => {
      const v = IMP.corr[t.i] || '', absente = !estTournage(t.cle) && !D.some(c => c.cle === t.cle);
      const ex = F.slice(IMP.titres + 1).map(r => ntx((r || [])[t.i])).find(x => x) || '';
      return `<tr data-icol="${t.i}"><td><b>${esc(t.nom)}</b>${absente ? ' <span class="chip warn" title="Aucune colonne du dépouillement ne porte ce titre">absente du dépouillement</span>' : ''}${ex ? `<br><span class="hint">ex. : ${esc(cellCourte(ex))}</span>` : ''}</td>
        <td><select data-impcol="${t.i}" aria-label="Colonne du dépouillement pour ${esc(t.nom)}"${dis}><option value=""${v || IMP.creer[t.i] ? '' : ' selected'}>${NON_REPRISE}</option>${absente ? `<option value="" data-creer${IMP.creer[t.i] ? ' selected' : ''}>Créer cette colonne</option>` : ''}${D.map(c => `<option value="${esc(c.nom)}"${c.nom === v ? ' selected' : ''}>${esc(c.nom)}${c.seq ? ' (numéro de séquence)' : ''}</option>`).join('')}</select><span class="hint impori">${esc(impOrigine(t))}</span></td></tr>`;
    }).join('');
    h += `<h3 style="margin-top:14px">Colonnes : tableau → dépouillement</h3>
      <p class="hint" style="margin:0 0 6px">Relie chaque colonne du tableau à une colonne du dépouillement, crée-la, ou laisse « ${NON_REPRISE} ». La colonne des numéros va sur « ${esc(seqNom || seqColName())} ». ${IMP.membre && !IMP.telecharge ? 'Ces choix sont gardés pour les prochains tableaux de ' + esc(IMP.membre) + '.' : ''}</p>
      ${epHTML ? `<div class="impgrid">${epHTML}</div><p class="hint" style="margin:4px 0 8px">Si le tableau d’un épisode repart à 1, choisis son épisode : ses numéros 1 à 99 sont reliés aux séquences de cet épisode (règle des centaines). Les numéros déjà en centaines ne changent pas.</p>` : ''}
      <div class="tablewrap"><table class="impmap" id="impMap"><thead><tr><th>Colonne du tableau</th><th>Colonne du dépouillement</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="row"><button class="btn primary" type="button" data-act="webImpApercu" id="impApercu"${dis}>Voir l’aperçu</button><button class="btn" type="button" data-act="webImpReset"${dis}>Annuler</button></div></div>`;
    return h;
  }
  function tableBrute(F, h) {
    const larg = Math.min(12, (F[h] || []).length);
    const ligne = (n, b) => `<tr>${Array.from({ length: larg }, (_, i) => `<${b}${W.app.cellStyle(IMP.fonds[n + ':' + i])}>${esc(cellCourte((F[n] || [])[i]))}</${b}>`).join('')}</tr>`;
    return `<table class="impraw"><thead>${ligne(h, 'th')}</thead><tbody>${F.slice(h + 1, h + 6).map((r, k) => ligne(h + 1 + k, 'td')).join('')}</tbody></table>${F.length - h - 1 > 5 ? `<p class="hint">… ${F.length - h - 6} autres lignes.</p>` : ''}`;
  }
  function impModesHTML(dis) {
    const un = (v, titre, dit, non) => `<label class="impmode${IMP.mode === v ? ' on' : ''}${non ? ' off' : ''}"><input type="radio" name="impmode" value="${v}"${IMP.mode === v ? ' checked' : ''}${dis || (non ? ' disabled' : '')}><span><b>${titre}</b><span class="hint">${non || dit}</span></span></label>`;
    return `<fieldset class="impmodes" id="impModes"><legend class="label">Que faire de ce tableau ?</legend>${un('', 'Comparer case par case', 'Tu choisis, case par case, ce qui est écrit.' + (impAvecCouleurs() ? ' Les couleurs se reprennent ensuite.' : ''))}${un('tout', 'Remplacer tout le dépouillement', 'Le tableau prend sa place. L’état d’avant est gardé et revient en un clic.')}${un('couleurs', 'Reprendre seulement les couleurs', 'Aucun texte ne change. Les couleurs d’avant reviennent en un clic.', impSansCouleurs())}</fieldset>`;
  }
  // pourquoi les couleurs ne peuvent pas être reprises ; '' si elles le peuvent
  const impSansCouleurs = () => W.scriptVieux ? 'Publie d’abord le nouveau script Google (Projet, À vérifier).' : Object.keys(IMP.fonds).length ? ''
    : 'Aucune couleur de fond lue dans ce tableau.' + (/\.(xls|ods|csv)$/i.test(IMP.nom) ? ' Elles se lisent dans un fichier .xlsx ou un Google Sheet.' : '');
  const impRegles = () => !IMP.regles ? '' : '<p class="ecartbox" id="impRegles" role="note">Dans ce tableau, des couleurs viennent d’une règle (mise en forme conditionnelle). Elles ne sont pas reprises : seules les couleurs posées sur les cases le sont.</p>';
  const nomLigne = l => (l.seq ? 'Séq. ' + esc(l.seq) : 'Ligne sans numéro') + (l.nom ? ' · ' + esc(l.nom) : '');
  const MAX_LISTE = 400;
  const repli = (id, titre, L, dire) => (!L.length ? '' : `<details id="${id}"><summary>${titre}</summary><ul class="xlign">${L.slice(0, MAX_LISTE).map(dire).join('')}${L.length > MAX_LISTE ? `<li>… et ${(L.length - MAX_LISTE).toLocaleString('fr-FR')} autres</li>` : ''}</ul></details>`);
  const ouEcrit = x => (x.ou === 'app' ? 'écrit dans l’app par ' + esc(x.qui) + (x.date ? ', le ' + esc(quand(x.date)) : '') : 'changé directement dans le Sheet');
  const toutBouton = () => { const n = toutCompte(); return IMP.armed ? `Confirmer : ${pl(n.apres, 'séquence')} à la place de ${n.avant.toLocaleString('fr-FR')}` : 'Remplacer tout le dépouillement'; };
  const toutResume = () => { const n = toutCompte(); return `<b>${pl(n.apres, 'séquence')}</b> après le remplacement, <b>${n.avant.toLocaleString('fr-FR')}</b> aujourd’hui`; };
  // numéros sous lesquels le scénario (ou le PDT) n'a pas la même séquence (decales.js) : ceux du tableau dans l'aperçu ; ceux du dépouillement relu, après
  const impNumeros = L => (!L.length ? '' : `<div class="ecartbox" id="impNumeros" role="note"><b>${pl(L.length, 'numéro')} de ce tableau à vérifier.</b> <span>Sous ${L.length > 1 ? 'ces numéros' : 'ce numéro'}, ${W.nomRefs(L)} n’a pas la même séquence. Après l’import, l’app te proposera ${L.length > 1 ? 'les nouveaux' : 'le nouveau'}.</span>${listeDite(L.map(x => x.dit))}</div>`);
  function impNumerosApres(r) {
    const n = W.lastFetch > r.le ? W.decales().length : 0;
    return n ? `<div class="ecartbox" id="impNumeros" role="note"><b>${pl(n, 'numéro')} à vérifier.</b> <span>Sous ${n > 1 ? 'ces numéros' : 'ce numéro'}, ${W.nomRefs(W.decales())} n’a pas la même séquence que le dépouillement.</span><a class="btn small" href="#numeros">Voir les numéros</a></div>` : '';
  }
  function impToutHTML(dis) {
    const T = IMP.tout, tete = `<div class="impstep" id="impApercuBox"><h3>Aperçu · ${esc(IMP.nom)}</h3>${impModesHTML(dis)}`;
    const bas = go => `<div class="row">${go}<button class="btn" type="button" data-act="webImpRetour"${dis}>‹ Colonnes</button><button class="btn" type="button" data-act="webImpReset"${dis}>Annuler</button></div></div>`;
    if (IMP.interrompu) return tete + `<div class="row"><button class="btn primary" type="button" data-act="webImpUndo" data-imp="${esc(IMP.interrompu)}" id="impUndo"${dis}>Remettre le dépouillement comme avant</button></div></div>`;
    if (!T) return tete + (IMP.busy ? '<p class="hint" role="status">Lecture du dépouillement, et de ce qui y a été écrit à la main…</p>' : '') + bas(IMP.busy ? '' : '<button class="btn primary" type="button" data-act="webImpRelance" id="impRelance">Relancer l’aperçu</button>');
    const p = T.plan, c = IMP.choixTout, genre = g => p.cases.filter(x => x.genre === g), main = genre('main'), vides = genre('vide'), change = genre('change'), libres = p.retirees.filter(x => x.libre);
    const colDe = x => esc(T.liens[x.c].d.nom);
    const tous = (quoi, oui, non) => `<div class="row"><button class="btn small" type="button" data-act="webImpTous" data-quoi="${quoi}" data-v="1"${dis}>${oui}</button><button class="btn small" type="button" data-act="webImpTous" data-quoi="${quoi}" data-v=""${dis}>${non}</button></div>`;
    const retiree = x => {
      const l = p.A[x.i], Q = l.num ? questions().filter(q => P.normId(q.seq) === l.num).length : 0, E = T.ajoutees.has(l.ligne) ? [] : T.dits.get(l.ligne) || [];
      return `<div class="impli" data-impr="${esc(l.cle)}"><b>${nomLigne(l)}</b>${l.texte || !l.seq ? `<span>${esc(court(l.texte || l.textes.filter(Boolean).join(' · ')))}</span>` : ''}
        ${Q ? `<span class="hint">${pl(Q, 'question')} : ${Q > 1 ? 'elles resteront' : 'elle restera'} dans l’onglet Questions, sans séquence</span>` : ''}
        ${E.length ? `<ul class="xlign">${E.map(y => `<li>${esc(y.colonne)} : ${esc(court(y.texte))} (${ouEcrit(y)})</li>`).join('')}</ul>` : ''}
        ${x.libre ? `<label class="impch"><input type="checkbox" data-impgarde="${esc(l.cle)}"${toutGarde(x) ? ' checked' : ''}${dis}><span>Garder${T.ajoutees.has(l.ligne) ? ' (ajoutée dans l’app)' : ''}</span></label>` : '<span class="hint">Son numéro est pris par une autre séquence du tableau : elle ne peut pas être gardée.</span>'}</div>`;
    };
    const caseMain = x => {
      const l = p.A[x.i], b = p.B[x.j], k = esc(cleCase(x)), choix = (v, dit) => `<label class="impch"><input type="radio" name="impm-${x.j}-${x.c}" data-impmain="${k}" value="${v}"${!!v === toutPris(x) ? ' checked' : ''}${dis}><span>${dit}</span></label>`;
      return `<div class="impli" data-impm="${k}"><b>${b.seq ? 'Séq. ' + esc(b.seq) : 'Ligne sans numéro'} · ${colDe(x)}</b><span class="hint">${l.num !== b.num ? 'aujourd’hui ' + esc(l.seq) + ', ' : ''}${ouEcrit(T.cases.get(l.ligne + ':' + x.c))}</span>
        <span class="pcols"><span><span class="label">Dans le dépouillement</span>${bloc(x.avant)}</span><span><span class="label">Dans le tableau</span>${bloc(x.apres, 'new')}</span></span><span class="impchs">${choix('', 'Garder ce texte')}${choix('1', 'Prendre celui du tableau')}</span></div>`;
    };
    const doubles = [...new Set(p.B.filter((l, j) => l.num && p.B.findIndex(x => x.num === l.num) !== j).map(l => l.seq))], sansNum = p.B.filter(l => !l.seq).length;
    const notes = T.notes.concat(doubles.length ? 'En double dans le tableau, toutes les lignes sont gardées : ' + doubles.join(', ') + '.' : [], sansNum ? pl(sansNum, 'ligne') + ' sans numéro de séquence, ' + (sansNum > 1 ? 'gardées à leur place.' : 'gardée à sa place.') : []);
    const bilan = [[p.nouvelles, 'nouvelle', 'nouvelles'], [p.retirees, 'disparue', 'disparues'], [p.renumerotees, 'change de numéro', 'changent de numéro'], [p.cases, 'case différente', 'cases différentes']]
      .filter(([L]) => L.length).map(([L, un, des]) => pl(L.length, un, des)).join(', ');
    const nAbsents = p.absents.reduce((t, x) => t + x.L.length, 0), eps = p.absents.map(x => x.ep);
    return tete + `<ul class="impsum"><li id="impCompte">${toutResume()}</li>
        ${bilan ? `<li>${bilan}</li>` : ''}</ul>
      ${p.retirees.length * 2 > p.A.length ? '<p class="ecartbox" role="note"><b>Plus de la moitié des séquences d’aujourd’hui ne sont pas dans ce tableau.</b> Vérifie que c’est le bon fichier et le bon onglet.</p>' : ''}
      ${impNumeros(T.numeros)}
      ${eps.length ? `<div class="ecartbox" id="impEps" role="note"><b>${eps.length > 1 ? 'Épisodes absents' : 'Épisode absent'} du tableau : ${eps.join(', ')}</b><label class="impch"><input type="checkbox" id="impAbsents"${c.absents ? ' checked' : ''}${dis}><span>Garder ${nAbsents > 1 ? 'leurs ' + nAbsents.toLocaleString('fr-FR') + ' lignes telles quelles' : 'leur ligne telle quelle'}</span></label></div>` : ''}
      ${p.retirees.length ? `<section class="impgrp" id="impRetirees"><h4>Séquences disparues · ${p.retirees.length}</h4><p class="hint">Elles sont dans le dépouillement, pas dans le tableau. Sans rien cocher, elles sont retirées.</p>
        ${libres.length > 1 ? tous('garder', 'Tout garder', 'Ne rien garder') : ''}<div class="xllist">${p.retirees.map(retiree).join('')}</div></section>` : ''}
      ${main.length ? `<section class="impgrp" id="impMain"><h4>Écrit dans l’app ou dans le Sheet, différent dans le tableau · ${main.length}</h4><p class="hint">Sans rien changer ici, ${main.length > 1 ? 'ces textes sont gardés' : 'ce texte est gardé'}.</p>
        ${main.length > 1 ? tous('tableau', 'Tout prendre dans le tableau', 'Tout garder') : ''}<div class="xllist">${main.map(caseMain).join('')}</div></section>` : ''}
      ${vides.length ? `<section class="impgrp" id="impVidees"><h4>Cases vides dans le tableau · ${vides.length}</h4><p class="hint">Elles ont un texte aujourd’hui. Le tableau les vide.</p>
        <label class="impch"><input type="checkbox" id="impVides"${c.vides ? ' checked' : ''}${dis}><span>Garder ${vides.length > 1 ? 'ces textes' : 'ce texte'}</span></label>${repli('impVidesL', 'Voir ' + (vides.length > 1 ? 'les ' + vides.length + ' textes' : 'le texte'), vides, x => `<li>Séq. ${esc(p.B[x.j].seq)} · ${colDe(x)} : ${esc(court(x.avant))}</li>`)}</section>` : ''}
      ${p.nouvelles.length || p.renumerotees.length || change.length ? `<section class="impgrp" id="impReste">
        ${repli('impNouv', pl(p.nouvelles.length, 'nouvelle séquence', 'nouvelles séquences'), p.nouvelles, j => `<li>${nomLigne(p.B[j])}</li>`)}
        ${repli('impRenum', pl(p.renumerotees.length, 'séquence change', 'séquences changent') + ' de numéro (questions, propositions et couleurs suivent)', p.renumerotees, ([i, j]) => `<li>${esc(p.A[i].seq || 'sans numéro')} → ${esc(p.B[j].seq || 'sans numéro')}${p.B[j].nom ? ' · ' + esc(p.B[j].nom) : ''}</li>`)}
        ${repli('impChange', pl(change.length, 'case change', 'cases changent') + ' de texte', change, x => `<li>Séq. ${esc(p.B[x.j].seq)} · ${colDe(x)} : <span class="jdiff">${x.avant ? `<del>${esc(court(x.avant))}</del> ` : ''}<ins>${esc(court(x.apres))}</ins></span></li>`)}</section>` : ''}
      ${T.neuves.length ? `<p class="ecartbox" role="note"><b>${T.neuves.length > 1 ? 'Colonnes créées' : 'Colonne créée'} à la fin du dépouillement :</b> ${T.neuves.map(d => esc(d.nom)).join(', ')}</p>` : ''}
      ${T.absentes.length ? `<p class="ecartbox" id="impAbsentes" role="note"><b>Colonnes du dépouillement absentes du tableau :</b> ${T.absentes.map(esc).join(', ')}. Leurs textes restent, chacun avec sa séquence.</p>` : ''}
      ${T.nonReprises.length ? `<p class="ecartbox" id="impNonRep" role="note"><b>Colonnes du tableau non reprises :</b> ${T.nonReprises.map(esc).join(', ')}</p>` : ''}
      ${notes.length ? `<ul class="xlign">${notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <section class="impgrp" id="impCouleurs"><h4>Couleurs des cases</h4>${impAvecCouleurs() ? `<label class="impch"><input type="checkbox" id="impAvecCouleurs"${c.couleurs ? ' checked' : ''}${dis}><span>Reprendre les couleurs du tableau</span></label><p class="hint">Sans cocher, chaque séquence garde ses couleurs d’aujourd’hui.</p>${impRegles()}` : `<p class="hint">${impSansCouleurs()} Chaque séquence garde ses couleurs d’aujourd’hui.</p>`}</section>
      <div class="impgrid"><label class="pl"><span class="label">Version du dépouillement</span><input id="impVersion" value="${esc(IMP.version || '')}" placeholder="3.1" autocomplete="off" maxlength="20" aria-describedby="impVersionAide"${dis}><span class="hint" id="impVersionAide">Affichée en haut de l’app. Vide, elle sera à préciser (« V? »).</span></label></div>`
      + bas(`<button class="btn primary" type="button" data-act="webImpRemplacer" id="impRemplacer"${dis}>${IMP.busy ? 'Remplacement… (une minute environ)' : toutBouton()}</button>`);
  }
  function impCouleursHTML(dis) {
    const K = IMP.couleurs, tete = `<div class="impstep" id="impApercuBox"><h3>Aperçu · ${esc(IMP.nom)}</h3>${impModesHTML(dis)}`;
    const bas = go => `<div class="row">${go}<button class="btn" type="button" data-act="webImpRetour"${dis}>‹ Colonnes</button><button class="btn" type="button" data-act="webImpReset"${dis}>Annuler</button></div></div>`;
    if (IMP.interrompu) return tete + `<div class="row"><button class="btn primary" type="button" data-act="webImpUndo" data-imp="${esc(IMP.interrompu)}" id="impUndo"${dis}>Remettre les couleurs d’avant</button></div></div>`;
    if (!K) return tete + (IMP.busy ? '<p class="hint" role="status">Lecture du dépouillement…</p>' : '') + bas(IMP.busy ? '' : '<button class="btn primary" type="button" data-act="webImpCouleurs">Relancer l’aperçu</button>');
    const { prend, change, perd } = K.n, s = (n, un, des) => `<b>${pl(n, 'case')}</b> ${n > 1 ? des : un}`;
    const bilan = [prend && s(prend, 'prend une couleur', 'prennent une couleur'), change && s(change, 'change de couleur', 'changent de couleur'), perd && s(perd, 'perd sa couleur : le tableau n’en a pas à cet endroit', 'perdent leur couleur : le tableau n’en a pas à ces endroits')].filter(Boolean);
    return tete + `<ul class="impsum" id="impCompte">${bilan.concat(bilan.length ? [] : 'Rien à changer : les couleurs sont déjà celles du tableau.', pl(K.lignes.length, 'séquence reliée', 'séquences reliées') + ' au dépouillement').map(t => `<li>${t}</li>`).join('')}</ul>
      <div class="impraw">${tableBrute(IMP.grille, IMP.titres)}</div>
      ${repli('impInconnues', pl(K.inconnues.length, 'ligne du tableau n’est pas', 'lignes du tableau ne sont pas') + ' dans le dépouillement : couleurs non reprises', K.inconnues, l => `<li>${nomLigne(l)}</li>`)}
      ${repli('impGardees', pl(K.gardees.length, 'ligne du dépouillement n’est pas dans le tableau : elle garde sa couleur', 'lignes du dépouillement ne sont pas dans le tableau : elles gardent leur couleur'), K.gardees, l => `<li>${nomLigne(l)}</li>`)}
      ${K.nonReprises.length ? `<p class="ecartbox" id="impNonRep" role="note"><b>Colonnes du tableau non reprises :</b> ${K.nonReprises.map(esc).join(', ')}</p>` : ''}${impRegles()}`
      + bas(`<button class="btn primary" type="button" data-act="webImpColorer" id="impColorer"${dis || (bilan.length ? '' : ' disabled')}>${IMP.busy ? 'Écriture des couleurs…' : 'Reprendre les couleurs'}</button>`);
  }
  const impDecaleesHTML = L => (!L.length ? '' : `<div class="ecartbox" id="impDecalees" role="note"><b>${L.length > 1 ? L.length + ' séquences ont changé' : 'Une séquence a changé'} de numéro dans ce tableau</b> (${esc(L.slice(0, 6).join(', '))}${L.length > 6 ? '…' : ''}). Comparer case par case mettrait leurs textes sur d’autres séquences : choisis plutôt « Remplacer tout le dépouillement ».</div>`);
  function impApercuHTML(dis) {
    if (IMP.mode === 'tout') return impToutHTML(dis);
    if (IMP.mode === 'couleurs') return impCouleursHTML(dis);
    const a = IMP.apercu, C = a.changements;
    const nCel = C.filter(c => c.type === 'cellule' && !c.neuve).length, nAj = C.filter(c => c.type === 'ajout').length, go = impBouton();
    const L = C.map((c, i) => [c, i]).filter(([c]) => !c.neuve);   // les textes d'une colonne à créer sont regroupés sous son titre
    const radio = (i, v, lab) => `<label class="impch"><input type="radio" name="impc${i}" value="${v}" data-impch="${i}"${IMP.choix[i] === v ? ' checked' : ''}${dis}><span>${lab}</span></label>`;
    const lig = (c, i) => c.type === 'cellule'
      ? `<div class="impli" data-impi="${i}"><b>Séq. ${esc(c.seq)} · ${esc(c.colonne)}</b><span class="pcols"><span><span class="label">Dans le dépouillement</span>${bloc(c.avant)}</span><span><span class="label">Dans le tableau</span>${bloc(c.texte, 'new')}</span></span><span class="impchs">${radio(i, 'garder', 'Garder l’actuel')}${radio(i, 'remplacer', 'Remplacer')}</span></div>`
      : `<div class="impli" data-impi="${i}"><b>Séq. ${esc(c.seq)} · nouvelle séquence</b> <span class="hint">${esc(c.place)}</span>${bloc(Object.keys(c.valeurs).map(k => k + ' : ' + c.valeurs[k]).join('\n'), 'new')}<span class="impchs">${radio(i, 'ajouter', 'Ajouter')}${radio(i, 'ignorer', 'Ignorer')}</span></div>`;
    return `<div class="impstep" id="impApercuBox"><h3>Aperçu · ${esc(IMP.nom)}</h3>${impModesHTML(dis)}
      ${impDecaleesHTML(a.decalees)}
      ${impNumeros(a.numeros)}
      <p class="hint" style="margin:0">Comparé au dépouillement tel qu’il est maintenant (clé : ${esc(a.seqFichier)} → numéro de séquence${IMP.ep ? ', ép. ' + IMP.ep + ' : 1 = ' + IMP.ep + '01' : ''}) · ${pl(a.liens, 'colonne reprise', 'colonnes reprises')}${IMP.membre ? ' · tableau de ' + esc(IMP.membre) : ''}.</p>
      <ul class="impsum"><li><b>${nCel}</b> case${nCel > 1 ? 's' : ''} différente${nCel > 1 ? 's' : ''} (séquences déjà présentes)</li><li><b>${nAj}</b> séquence${nAj > 1 ? 's' : ''} absente${nAj > 1 ? 's' : ''} du dépouillement</li>
        <li>${a.identiques} case${a.identiques > 1 ? 's' : ''} identique${a.identiques > 1 ? 's' : ''} · ${a.vides} case${a.vides > 1 ? 's' : ''} vide${a.vides > 1 ? 's' : ''} dans le tableau (une case vide n’efface jamais rien)</li></ul>
      ${a.neuves.length ? `<div class="ecartbox" id="impNeuves" role="note"><b>${a.neuves.length > 1 ? 'Colonnes créées' : 'Colonne créée'} à la fin du dépouillement</b>${a.neuves.map(d => { const X = C.filter(c => c.neuve && c.colonne === d.nom); return X.length ? `<details><summary>${esc(d.nom)} : ${pl(d.n, 'texte')}</summary><ul class="xlign">${X.slice(0, 400).map(c => `<li>Séq. ${esc(c.seq)} : ${esc(c.texte)}</li>`).join('')}${X.length > 400 ? `<li>… et ${X.length - 400} autres</li>` : ''}</ul></details>` : `<p>${esc(d.nom)} : ${pl(d.n, 'texte')}</p>`; }).join('')}</div>` : ''}
      ${a.absentes.length ? `<p class="ecartbox" id="impAbsentes" role="note"><b>Colonnes du dépouillement absentes du tableau</b> (rien n’y change) : ${a.absentes.map(esc).join(', ')}</p>` : ''}
      ${a.nonReprises.length ? `<p class="ecartbox" id="impNonRep" role="note"><b>Colonnes du tableau non reprises :</b> ${a.nonReprises.map(esc).join(', ')}</p>` : ''}
      ${a.notes.length ? `<ul class="xlign">${a.notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${L.length ? `<div class="row">${nCel ? `<button class="btn small" type="button" data-act="webImpTout" data-v="remplacer"${dis}>Tout remplacer</button><button class="btn small" type="button" data-act="webImpTout" data-v="garder"${dis}>Tout garder</button>` : ''}${nAj ? `<button class="btn small" type="button" data-act="webImpTout" data-v="ajouter"${dis}>Tout ajouter</button><button class="btn small" type="button" data-act="webImpTout" data-v="ignorer"${dis}>Tout ignorer</button>` : ''}</div>
        <div class="xllist" id="impList">${L.slice(0, 400).map(([c, i]) => lig(c, i)).join('')}</div>${L.length > 400 ? `<p class="hint">… et ${L.length - 400} autres (les boutons « Tout… » s’y appliquent aussi).</p>` : ''}`
        : a.neuves.length ? '' : '<p class="hint">Rien à changer : le tableau dit la même chose que le dépouillement.</p>'}
      ${L.length || a.neuves.length ? `<div class="impgrid"><label class="pl"><span class="label">Version du dépouillement (facultatif)</span><input id="impVersion" value="${esc(IMP.version || '')}" placeholder="${esc(versionTapee(params().versionDep) || '3.1')}" autocomplete="off" maxlength="20" aria-describedby="impVersionAide"${dis}><span class="hint" id="impVersionAide">Affichée en haut de l’app. Vide, elle ne change pas.</span></label></div>` : ''}
      <p class="hint warnline" id="impSheet">⚠ Pendant l’import, ne touche pas au dépouillement dans Google Sheets (lignes, tri, colonnes). Si une ligne bouge, l’import s’arrête et te propose le reste.</p>
      <div class="row">${IMP.coupe ? `<button class="btn primary" type="button" data-act="webImpReste"${dis}>Importer le reste</button>` : `<button class="btn primary" type="button" data-act="webImpGo" id="impGo"${dis || (go.vide ? ' disabled' : '')}>${IMP.busy ? 'Écriture…' : go.texte}</button>`}<button class="btn" type="button" data-act="webImpRetour"${dis}>‹ Colonnes</button><button class="btn" type="button" data-act="webImpReset"${dis}>Annuler</button></div></div>`;
  }
  function impResultatHTML() {
    const r = IMP.resultat, dis = PROP.impBusy || IMP.busy ? ' disabled' : '', cols = r.colonnes || [];
    if (r.fait === 'couleurs') return `<div class="impstep" id="impRes"><p class="log">Couleurs du tableau reprises : ${pl(r.couleurs, 'case a', 'cases ont')} changé de couleur, aucun texte n’a changé. Les couleurs d’avant sont gardées dans l’Historique.</p>
      <div class="row"><a class="btn primary" href="#sequences">Voir le dépouillement</a><button class="btn" type="button" data-act="webImpUndo" data-imp="${esc(r.import)}" id="impUndo"${dis}>${IMP.armed ? 'Confirmer : remettre les couleurs d’avant' : 'Annuler la reprise des couleurs'}</button><button class="btn" type="button" data-act="webImpReset"${dis}>Importer un autre tableau</button></div></div>`;
    if (r.fait === 'remplace') {
      const compte = [r.nouvelles ? pl(r.nouvelles, 'nouvelle') : '', r.retirees ? pl(r.retirees, 'retirée') : '', r.renumerotees ? pl(r.renumerotees, 'a changé', 'ont changé') + ' de numéro' : ''].filter(Boolean).join(', ');
      return `<div class="impstep" id="impRes"><p class="log">Dépouillement remplacé : ${pl(r.lignes, 'séquence')} (${r.avant.toLocaleString('fr-FR')} avant)${compte ? '. ' + compte : ''}. ${r.couleurs == null ? '' : 'Les couleurs sont celles du tableau. '}L’état d’avant est gardé dans l’Historique.</p>${impNumerosApres(r)}
        ${W.aRemettreHTML ? W.aRemettreHTML() : ''}${r.conflits && r.conflits.length ? `<div class="ecartbox" role="note">${listeDite(r.conflits)}</div>` : ''}${confImport(r.import, 'webImpForcer')}
        <div class="row"><a class="btn primary" href="#sequences">Voir le dépouillement</a>${PROP.impConf ? '' : `<button class="btn" type="button" data-act="webImpUndo" data-imp="${esc(r.import)}" id="impUndo"${dis}>${IMP.armed ? 'Confirmer : remettre l’état d’avant' : 'Annuler le remplacement'}</button>`}<button class="btn" type="button" data-act="webImpReset"${dis}>Importer un autre tableau</button></div></div>`;
    }
    const dont = [r.ajoutees ? pl(r.ajoutees, 'séquence ajoutée', 'séquences ajoutées') : '', cols.length ? pl(cols.length, 'colonne créée', 'colonnes créées') + ' (' + cols.map(c => '« ' + c + ' »').join(', ') + ')' : ''].filter(Boolean).join(' et ');
    return `<div class="impstep" id="impRes"><p class="log">Import ${esc(r.import || '')} : ${pl(r.ecrits, 'écriture')} dans le dépouillement${dont ? ', dont ' + esc(dont) : ''}. Chaque écriture est notée dans l’Historique.</p>${impNumerosApres(r)}
      ${r.conflits && r.conflits.length ? `<div class="ecartbox" role="note"><b>${r.restees ? 'Pas encore écrit' : 'Non écrit'}</b>${listeDite(r.conflits)}</div>` : ''}
      <div class="row">${r.restees ? `<button class="btn primary" type="button" data-act="webImpReste"${dis}>Importer le reste</button>` : ''}${r.ecrits ? `<button class="btn" type="button" data-act="webImpUndo" data-imp="${esc(r.import)}" id="impUndo"${dis}>${IMP.armed ? 'Confirmer : annuler tout l’import' : 'Annuler cet import'}</button>` : ''}${impAvecCouleurs() && !r.restees ? `<button class="btn" type="button" data-act="webImpCouleurs" id="impAussiCouleurs"${dis}>Reprendre aussi les couleurs du tableau</button>` : ''}<button class="btn" type="button" data-act="webImpReset"${dis}>Importer un autre tableau</button></div></div>`;
  }
  W.excelHTML = function () {
    const head = `<div class="view-title"><h1>Excel</h1><span class="vtbtns"><a class="btn small" href="#sequences">‹ Dépouillement</a></span></div>`;
    if (!W.payload || !W.payload.dep) return head + '<div class="empty"><h2>Aucune donnée</h2><p>Connecte-toi pour lire le dépouillement.</p></div>';
    const peutImp = W.peut('proposerCellule'), dis = XL.busy || IMP.busy ? ' disabled' : '';
    if (estAdmin() && !IMP.memo) setTimeout(impChargerMemo, 0);
    if (estAdmin() && !PERS.liste && !PERS.err && W.peut('personnes')) setTimeout(() => chargerPersonnes(false), 0);
    let h = head + `<div class="grid2" style="grid-template-columns:1fr"><section class="panel webpanel"><h2>Télécharger le dépouillement</h2>
      <p class="hint" style="margin:0">L’onglet DEPOUILLEMENT, avec ses couleurs, en fichier Excel (.xlsx) · lu le ${esc(luLabel())}.</p>
      <div class="row"><button class="btn primary" type="button" data-act="webXlDown" id="xlDown">Télécharger (.xlsx)</button></div></section>`;
    if (!peutImp) return h + '</div>';
    h += `<section class="panel webpanel" id="xlImp"><h2>Importer un tableau</h2>
      <p class="hint" style="margin:0">Un tableau Excel ou Google Sheets, depuis l’ordinateur ou Drive. ${estAdmin() ? 'Tu relies ses colonnes à celles du dépouillement, tu vois l’aperçu, puis tu choisis ce qui est écrit : rien n’est écrasé sans ton choix, et l’import s’annule en un clic.' : 'Il part tel quel à un administrateur, qui relie les colonnes et choisit ce qui est écrit.'} Un fichier téléchargé ici puis modifié est comparé à la version téléchargée${estAdmin() ? ', ou remplace tout le dépouillement si tu le choisis' : ''}.</p>
      ${IMP.etape === 'colonnes' || IMP.etape === 'apercu' ? '' : impSourceHTML(dis)}
      ${IMP.busy && !IMP.grille ? '<p class="hint">Lecture du tableau…</p>' : ''}
      ${IMP.err ? `<p class="log err" id="impErr" style="margin:10px 0 0">${esc(IMP.err)}</p>` : ''}
      ${IMP.ok ? `<p class="log" id="impOk" style="margin:10px 0 0">${esc(IMP.ok)}</p>${listeDite(IMP.laisses)}` : ''}
      ${IMP.etape === 'colonnes' ? impColonnesHTML(dis) : IMP.etape === 'apercu' ? impApercuHTML(dis) : IMP.etape === 'fait' && IMP.resultat ? impResultatHTML() : ''}
      ${XL.busy && !XL.analyse ? '<span class="hint">Lecture du fichier…</span>' : ''}
      ${XL.err ? `<p class="log err" id="xlErr" style="margin:10px 0 0">${esc(XL.err)}</p>` : ''}
      ${XL.ok ? `<p class="log" id="xlOk" style="margin:10px 0 0">${esc(XL.ok)} <a href="#propositions">Propositions ›</a></p>${XL.okIgn.length ? `<ul class="xlign">${XL.okIgn.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}` : ''}`;
    if (XL.analyse) h += reimportHTML(XL.busy ? ' disabled' : '');
    return h + '</section></div>';
  };
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'xlFile' && t.files && t.files[0]) impFichier(t.files[0]);
    // un menu qui vient de changer garde le curseur, mais il est refermé : l'écran suit tout de suite
    else if (t.id === 'impOnglet') { if (IMP.wb) { impChoisirOnglet(t.value); dessinerXl(); } else { t.blur(); impDrive(t.value); } }
    else if (t.id === 'impTitres') { IMP.titres = +t.value; impPreremplir(); dessinerXl(); }
    else if (t.id === 'impEp') { IMP.ep = +t.value || 0; IMP.apercu = null; dessinerXl(); }
    else if (t.id === 'impMembre') { IMP.membre = t.value.trim(); impPreremplir(); rerenderXl(); }
    else if (t.dataset && t.dataset.impcol != null) {
      const i = +t.dataset.impcol, o = t.selectedOptions[0], col = titresFichier().find(x => x.i === i);
      IMP.creer[i] = !!o && o.dataset.creer != null; IMP.corr[i] = t.value; IMP.origine[i] = '';
      const dit = t.parentElement.querySelector('.impori'); if (dit && col) dit.textContent = impOrigine(col);
    }
    else if (t.dataset && t.dataset.impch != null) { IMP.choix[+t.dataset.impch] = t.value; majImpGo(); }
    else if (t.name === 'impmode') { if (t.value === 'tout') impTout(); else if (t.value) impVoirCouleurs(); else impApercu(); }
    else if (IMP.tout && t.dataset && t.dataset.impgarde != null) { IMP.choixTout.garder[t.dataset.impgarde] = t.checked; majTout(); }
    else if (IMP.tout && t.dataset && t.dataset.impmain != null) { IMP.choixTout.tableau[t.dataset.impmain] = !!t.value; majTout(); }
    else if (t.id === 'impAbsents' || t.id === 'impVides') { IMP.choixTout[t.id === 'impVides' ? 'vides' : 'absents'] = t.checked; majTout(); }
    else if (t.id === 'impAvecCouleurs') { IMP.choixTout.couleurs = t.checked; majTout(); }
  });
  // un choix a changé : la confirmation demandée avant ne vaut plus
  function majTout() {
    IMP.armed = false;
    const n = document.getElementById('impCompte'), b = document.getElementById('impRemplacer'); if (n) n.innerHTML = toutResume(); if (b) b.textContent = toutBouton();
  }
  document.addEventListener('input', e => { if (e.target.id === 'impLien') IMP.lien = e.target.value; else if (e.target.id === 'impVersion') IMP.version = e.target.value; });
  function majImpGo() {
    const b = document.getElementById('impGo'); if (!b || !IMP.apercu) return;
    const go = impBouton(); b.textContent = go.texte; b.disabled = go.vide;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webImp"],[data-act="webPTableau"],[data-act^="webJImp"]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'webImpDrive') impDrive();
    else if (a === 'webImpReset') { impReset(); rerenderXl(); }
    else if (a === 'webImpApercu') { if (IMP.mode === 'tout') impTout(); else if (IMP.mode) impVoirCouleurs(); else impApercu(); impMontrer(); }
    else if (a === 'webImpRetour') { Object.assign(IMP, { etape: 'colonnes', apercu: null, tout: null, couleurs: null, armed: false, err: '' }); rerenderXl(); }
    else if (a === 'webImpCouleurs') { impVoirCouleurs(); impMontrer(); }
    else if (a === 'webImpColorer') impReprendreCouleurs();
    else if (a === 'webImpRelance') impTout();
    else if (a === 'webImpTelecharge') { XL.analyse = null; IMP.etape = 'colonnes'; if (b.dataset.mode) impVoirCouleurs(); else impTout(); impMontrer(); }
    else if (a === 'webImpRemplacer') impRemplacer();
    else if (a === 'webImpTous' && IMP.tout) {
      const p = IMP.tout.plan, oui = !!b.dataset.v; IMP.armed = false;
      if (b.dataset.quoi === 'garder') p.retirees.forEach(x => { IMP.choixTout.garder[p.A[x.i].cle] = oui; });
      else p.cases.filter(x => x.genre === 'main').forEach(x => { IMP.choixTout.tableau[cleCase(x)] = oui; });
      rerenderXl();
    }
    else if (a === 'webImpGo') impImporter();
    else if (a === 'webImpReste') impReste();
    else if (a === 'webImpEnvoyer') impEnvoyer();
    else if (a === 'webImpTout' && IMP.apercu) { IMP.apercu.changements.forEach((c, i) => { if (!c.neuve && (c.type === 'cellule') === (b.dataset.v === 'remplacer' || b.dataset.v === 'garder')) IMP.choix[i] = b.dataset.v; }); rerenderXl(); }
    else if (a === 'webImpForcer') annulerImport(b.dataset.imp, 'imp', true);
    else if (a === 'webImpUndo') { if (!IMP.armed && !IMP.interrompu) { IMP.armed = true; rerenderXl(); return; } annulerImport(b.dataset.imp, 'imp'); }
    else if (a === 'webPTableau') preparerTableau(b.dataset.id);
    else if (a === 'webJImpForcer') annulerImport(b.dataset.imp, 'journal', true);
    else if (a === 'webJImport') { const id = b.dataset.imp; if (PROP.impArmed !== id) { PROP.impArmed = id; rerenderSeq(); return; } annulerImport(id, 'journal'); }
  });

  // ---------- bouton Drive (dossiers racine du projet) et barre fixe en haut (version 14) ----------
  const DOSSIER = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  let driveOuvert = false;
  function driveMenuHTML() {
    const dv = W.payload && W.payload.drive; if (!dv || !dv.dossier) return '';
    const lien = (f, cls) => `<a class="dmi${cls ? ' ' + cls : ''}" href="${esc(f.url)}" target="_blank" rel="noopener">${DOSSIER}<span>${esc(f.nom)}</span><span class="dmx" aria-hidden="true">↗</span></a>`;
    return `<div class="drivebg" data-act="webDriveClose"></div><div class="drivemenu" id="driveMenu" role="group" aria-label="Dossiers du projet dans Drive"><div class="dmhead"><b>Dossiers du projet</b><span class="hint">Un clic ouvre Drive dans ce dossier.</span></div>
      ${lien(dv.dossier, 'dmroot')}${(dv.dossiers || []).map(f => lien(f)).join('')}${(dv.dossiers || []).length ? '' : '<p class="hint" style="margin:6px 12px">Aucun sous-dossier.</p>'}${W.payload.consultation ? lien({ url: W.payload.consultation.url, nom: 'Tableau de consultation' }, 'dmconsult') : ''}</div>`;
  }
  function majBarre() {
    let el = document.getElementById('webHBtns');
    const sb = document.querySelector('header.top .searchbar'); if (!sb) return;
    if (!el) { el = document.createElement('span'); el.id = 'webHBtns'; el.className = 'hbtns'; sb.appendChild(el); }
    const dv = W.payload && W.payload.drive && W.payload.drive.dossier;
    const html = dv ? `<span class="hdrive"><button class="btn drivebtn" type="button" data-act="webDrive" id="driveBtn" aria-expanded="${driveOuvert}" aria-controls="driveMenu" aria-label="Dossiers Drive du projet" title="Dossiers Drive du projet">${DOSSIER}<span class="nosm">Drive ▾</span></button>${driveOuvert ? driveMenuHTML() : ''}</span>` : '';
    if (majBarre.html !== html) { const tenu = tenir(el); el.innerHTML = majBarre.html = html; if (tenu) tenu(); }
    document.body.classList.toggle('drive-open', driveOuvert);
    // version 17 : texte d'aide court sur téléphone (il était coupé)
    const q = document.getElementById('q'); if (q) q.placeholder = window.matchMedia('(max-width: 760px)').matches ? 'Rechercher' : 'N° de séquence, décor, objet, personnage…';
    majOngletProp();
  }
  W.majBarre = majBarre;
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act="webDrive"],[data-act="webDriveClose"],.dmi'); if (!b) { if (driveOuvert && !e.target.closest('#driveMenu')) { driveOuvert = false; majBarre(); } return; }
    if (b.dataset.act === 'webDrive') { driveOuvert = !driveOuvert; majBarre(); }
    else { driveOuvert = false; setTimeout(majBarre, 0); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !driveOuvert) return;
    driveOuvert = false; majBarre(); const b = document.getElementById('driveBtn'); if (b) b.focus();
  });

  // ---------- événements du jalon 4b ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="webCr"],[data-act^="webEm"],[data-act^="webXl"],[data-act="webFicheInt"]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'webCrayon') { e.preventDefault(); e.stopPropagation(); crayonOuvrir(b.dataset.h); }
    else if (a === 'webCrClose') quitterFenetre();
    else if (a === 'webCrSeq') { const h = CM.s.hash; quitterFenetre(() => { location.hash = h; }); }
    else if (a === 'webCrEnvoyer') crayonEnvoyer();
    else if (a === 'webEmSave') emailsEnregistrer();
    else if (a === 'webEmCancel') { EM.form = null; rerender(); }
    else if (a === 'webXlDown') telechargerExcel();
    else if (a === 'webXlSend') envoyerExcel();
    else if (a === 'webXlCancel') { XL.analyse = null; XL.err = ''; impReset(); rerenderXl(); }
    else if (a === 'webFicheInt') ouvrirFiche(b.dataset.id);
  }, true);

  // ---------- démarrage ----------
  W.getSnapshot = async assetId => {
    if (String(assetId || '').indexOf('photo:') === 0) return photoSnap(assetId.slice(6));
    lastSnap = snapshot(); return lastSnap;
  };
  W.decorInfo = decorInfo;
  W.isReady = () => !!W.payload;
  (async () => {
    log('page chargée' + (W.jeton ? ', jeton gardé' : ''));
    const saved = await get('projet');
    if (saved && saved.dep) {
      W.payload = saved;
      try { const who = JSON.parse(ls.get('who') || 'null'); if (who) { W.role = who.role; W.droits = who.droits || []; if (!W.email) W.email = who.email; } } catch (e) {}
      const ids = JSON.parse(ls.get('scen-ids') || '{}');
      for (const [id, cle] of Object.entries(ids)) { const lu = await get('scen:' + cle); const f = (saved.scenarios && saved.scenarios.fichiers || []).find(x => x.id === id); if (lu && f) W.scen[id] = Object.assign({ cle, id, maj: f.maj }, lu); }
      log('copie de l’appareil affichée (lue le ' + luLabel() + ')');
      publish();
    } else W.premiere = true;
    renderMsg();
    refresh(true);
  })();
  setInterval(() => { if (!document.hidden) refresh(false); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
})();
