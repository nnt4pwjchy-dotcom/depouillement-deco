/* App web (jalons 1 et 2) : remplace la base de claude.ai par le Google Sheet du projet, lu par le script Google.
   - Connexion Google (bouton, ou redirection pour l'iPhone), jeton vérifié par le script à chaque appel.
   - Affiche tout de suite la dernière copie gardée sur l'appareil, puis relit le Sheet en arrière-plan.
   - Scénarios : PDF du dossier SCENARIOS, lus une fois (pdf.js) ; le résultat est gardé sur l'appareil et,
     quand un administrateur fait la lecture, dans le dossier CACHE du Drive pour toute l'équipe.
   - Jalon 2 : droits par rôle envoyés par le script (le script les vérifie aussi à chaque appel) ;
     écran « Personnes » (#personnes) pour les administrateurs : ajouter, changer de rôle, retirer.
   Rien n'est deviné : les cellules arrivent telles qu'affichées dans le Sheet. */
(function () {
  'use strict';
  const C = window.DEP_CONFIG || {};
  const APPV = '__APP_VERSION_N__';
  // à changer quand la lecture des PDF change (parser.js) : les scénarios sont alors relus
  const LECTURE_V = 'lecture-1';
  const P = window.DepParser;
  const RESERVED = { 'TITRE': 'title', 'EPISODES': 'episodes', "NOMBRE D'EPISODES": 'nbEpisodes', 'FILIGRANE': 'filigrane', 'DOSSIER SCENARIOS': 'dossier' };
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k) { try { return localStorage.getItem('dep-web:' + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('dep-web:' + k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem('dep-web:' + k); } catch (e) {} } };
  const W = { jeton: null, email: '', role: '', droits: [], payload: null, scen: {}, scenErr: {}, scenBusy: '', lastFetch: 0, fetching: false, msg: '', msgKind: '', refused: null,
    diag: { app: 'v' + APPV, navigateur: navigator.userAgent, evenements: [] } };
  const log = t => { W.diag.evenements.push(new Date().toLocaleTimeString('fr-FR') + ' ' + t); if (W.diag.evenements.length > 60) W.diag.evenements.shift(); };
  window.__web = W;
  // droits du rôle (liste envoyée par le script) : l'app n'affiche que les boutons permis
  W.peut = d => (W.droits || []).indexOf(d) >= 0;
  const ROLE_LAB = { administrateur: 'Administrateur', contributeur: 'Contributeur', lecteur: 'Lecteur' };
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
  let gisInit = false;
  function initGoogle(silent) {
    if (!(window.google && google.accounts && google.accounts.id)) return false;
    if (!gisInit) {
      google.accounts.id.initialize({ client_id: C.CLIENT_ID, callback: r => setJeton(r.credential, 'bouton Google'), auto_select: true, ux_mode: 'popup', itp_support: true });
      gisInit = true;
    }
    const el = document.getElementById('gbtn');
    if (el && !el.firstChild) google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'fr', shape: 'pill' });
    if (silent) { try { google.accounts.id.prompt(); } catch (e) {} }
    return true;
  }
  function whenGoogle(f) { let n = 0; (function w() { if (initGoogle(false)) return f(); if (++n < 60) setTimeout(w, 200); else log('bibliothèque Google non chargée'); })(); }

  // ---------- écran de connexion ----------
  function showLogin(msg) {
    let box = document.getElementById('webLogin');
    if (!box) {
      box = document.createElement('div'); box.id = 'webLogin'; box.className = 'lock';
      box.innerHTML = '<form onsubmit="return false"><h2 id="wlTitle">Dépouillement déco</h2><p class="hint" style="margin:0">Connecte-toi avec ton compte Google. L’app ne demande que ton adresse e-mail.</p>'
        + '<div id="gbtn" style="min-height:44px"></div><p class="hint" style="margin:4px 0 0">Si le bouton ne réagit pas (iPhone notamment) :</p>'
        + '<button class="btn" type="button" id="wlRedir">Connexion par redirection Google</button><p class="err" id="wlErr"></p></form>';
      document.body.appendChild(box);
      box.querySelector('#wlRedir').addEventListener('click', redirection);
    }
    box.hidden = false;
    box.querySelector('#wlErr').textContent = msg || '';
    whenGoogle(() => {});
  }
  function hideLogin() { const b = document.getElementById('webLogin'); if (b) b.hidden = true; }

  // ---------- appels au script ----------
  async function call(action, extra) {
    const t0 = performance.now();
    const r = await fetch(C.SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, idToken: W.jeton }, extra || {})), redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rep = await r.json();
    log(action + ' : ' + (rep.ok ? 'OK' : rep.code) + ' en ' + Math.round(performance.now() - t0) + ' ms (script ' + rep.dureeScriptMs + ' ms, ' + rep.version + ')');
    W.diag.script = rep.version;
    if (!rep.ok) { const e = new Error(rep.message || rep.code); e.code = rep.code; throw e; }
    return rep;
  }
  function refusal(e) {
    if (e.code === 'NON_AUTORISE') {
      // personne retirée de la liste : la copie de l'appareil est effacée
      W.refused = W.email; dropJeton(); wipeLocal();
      W.payload = null; W.scen = {}; publish();
      showLogin((W.email || 'Cette adresse') + ' n’est pas dans la liste des personnes autorisées. Demande à un administrateur de t’ajouter.');
      return true;
    }
    if (e.code === 'JETON_EXPIRE' || e.code === 'JETON_INVALIDE' || e.code === 'NON_CONNECTE') {
      dropJeton();
      if (W.payload) { setMsg('Connexion expirée : reconnecte-toi pour mettre à jour.', 'warn', true); whenGoogle(() => initGoogle(true)); }
      else showLogin(e.code === 'JETON_INVALIDE' ? e.message : '');
      return true;
    }
    return false;
  }

  // ---------- lecture du Sheet ----------
  async function refresh(force) {
    if (!C.SCRIPT_URL || !C.CLIENT_ID) { setMsg('Réglages manquants : CLIENT_ID et SCRIPT_URL dans config.js.', 'ko'); return; }
    if (!W.jeton) { if (W.payload) { setMsg('Connecte-toi pour mettre à jour.', 'warn', true); whenGoogle(() => initGoogle(true)); } else showLogin(W.msg); return; }
    if (W.fetching || (!force && Date.now() - W.lastFetch < 60000)) return;
    W.fetching = true; setMsg(W.payload ? 'Mise à jour depuis le Sheet…' : 'Lecture du Sheet…', 'busy');
    try {
      const rep = await call('projet', { connu: W.payload ? W.payload.empreinte : '' });
      setWho(rep); W.lastFetch = Date.now(); W.refused = null;
      if (rep.inchange && W.payload) { W.payload.lu = rep.lu; await put('projet', W.payload); }
      else { W.payload = rep; await put('projet', rep); }
      setMsg('', '');
      publish();
      await scenarios();
    } catch (e) {
      log('échec : ' + (e.code || '') + ' ' + e.message);
      if (!refusal(e)) setMsg(W.payload ? 'Le Sheet ne répond pas (' + e.message + '). Copie de l’appareil du ' + luLabel() + '.' : 'Le script Google ne répond pas (' + e.message + ').', 'ko', true);
      if (!W.payload) publish();
    } finally { W.fetching = false; }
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
  function decorInfo() {
    const rows = (W.payload && W.payload.decors) || [];
    if (!rows.length) return {};
    const h = rows[0].map(x => P.fold(x).toUpperCase().replace(/\s+/g, ' ').trim());
    const ix = n => h.indexOf(n);
    const key = s => P.fold(s).replace(/\s+/g, ' ').trim();
    const F = { adresse: 'ADRESSE', contact: 'CONTACT', acces: 'ACCES', parking: 'PARKING', horaires: 'HORAIRES', notes: 'NOTES' };
    const out = {};
    for (const r of rows.slice(1)) {
      const name = r[ix('DECOR')] || '', ville = ix('LIEU') >= 0 ? r[ix('LIEU')] || '' : '';
      if (!String(name).trim()) continue;
      const o = {};
      for (const k in F) if (ix(F[k]) >= 0 && String(r[ix(F[k])] || '').trim()) o[k] = String(r[ix(F[k])]).trim();
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(r[ix('MODIFIE LE')] || '');
      if (m) o.updatedAt = new Date(+m[3], +m[2] - 1, +m[1], 12).toISOString();
      if (ix('PAR') >= 0 && r[ix('PAR')]) o.updatedBy = r[ix('PAR')];
      out[key(name)] = out[key(name)] || o;          // dépouillement sans colonne LIEU
      if (ville) out[key(ville) + ' | ' + key(name)] = o;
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
    for (const f of list) {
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

  // ---------- assemblage : Sheet + scénarios -> snapshot de l'outil ----------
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
  function snapshot() {
    const p = W.payload;
    const pr = params();
    const dep = P.parseSheetGrid(p.dep);
    dep.name = 'Google Sheets · ' + ((p.sheet && p.sheet.nom) || 'DEPOUILLEMENT');
    const parts = [], scenes = [];
    const seen = {};
    W.dupes = [];
    const lus = Object.values(W.scen).filter(s => s.scenes && s.scenes.length).sort((a, b) => b.maj - a.maj);
    for (const s of lus) {
      const ep = epOfPdf(s.scenes, pr, dep);
      if (seen[ep]) { W.dupes.push({ ep, garde: seen[ep], ignore: s.nom }); continue; }
      seen[ep] = s.nom;
      parts.push({ ep, name: s.nom, numPages: s.numPages, count: s.scenes.length, removed: s.removed });
      scenes.push(...s.scenes.map(x => Object.assign({}, x, { ep })));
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
    if (W.payload) {
      const pr = params();
      const asset = W.payload.empreinte + '.' + Object.values(W.scen).map(s => s.cle).sort().join('.');
      const names = Object.values(W.scen).map(s => s.nom).sort();
      docs = {
        'meta/project': { title: pr.title || '', fields: pr.fields },
        'meta/current': { versionId: 'sheet', assetId: asset, createdAt: W.payload.lu },
        'versions/sheet': { assetId: asset, createdAt: W.payload.lu, note: 'Lu dans le Google Sheet', depName: (W.payload.sheet && W.payload.sheet.nom) || '', pdfName: names.join(', ') },
      };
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

  // ---------- bandeau d'état (sous l'en-tête) ----------
  function setMsg(t, kind, sticky) { W.msg = t; W.msgKind = kind; W.sticky = !!sticky; renderMsg(); }
  function renderMsg() {
    let el = document.getElementById('webMsg');
    if (!el) {
      const hd = document.querySelector('header.top'); if (!hd) return;
      el = document.createElement('div'); el.id = 'webMsg'; el.setAttribute('role', 'status');
      hd.insertAdjacentElement('afterend', el);
    }
    const t = W.msg || W.scenBusy;
    el.className = 'webmsg ' + (W.msg ? W.msgKind : 'busy');
    el.hidden = !t;
    el.innerHTML = t ? esc(t) + (!W.jeton && W.payload ? ' <button class="btn small" type="button" data-act="webLogin">Se connecter</button>' : '') : '';
  }

  // ---------- onglet Projet : connexion, source, scénarios, appareil ----------
  W.projetHTML = function () {
    const p = W.payload || {}, pr = params(), sc = p.scenarios || { fichiers: [] };
    const roleLab = ROLE_LAB[W.role] || '';
    const rule = /^FILM/i.test(pr.episodes || '') ? 'FILM : un seul épisode' : /^COL/i.test(pr.episodes || '') ? 'COLONNE : épisode écrit dans la colonne ÉPISODE' : 'CENTAINES : 1 à 199 = ép. 1, 200 à 299 = ép. 2…' + (pr.episodes ? '' : ' (par défaut)');
    let h = `<section class="panel webpanel"><h2>Connexion</h2><p style="margin:0">${W.email ? `<b>${esc(W.email)}</b>${roleLab ? ` · <span class="chip ink">${esc(roleLab)}</span>` : ''}` : 'Non connecté'}</p>
      ${W.role ? `<p class="hint" style="margin:8px 0 0" id="webRoleTxt">${esc(ROLE_TXT[W.role] || '')}</p>` : ''}
      ${W.peut('personnes') ? '<div class="row"><a class="btn small primary" href="#personnes" id="webPersLink">Personnes et rôles ›</a></div>' : ''}
      <div class="row"><button class="btn small" type="button" data-act="webReload">Relire le Sheet maintenant</button>${W.email ? '<button class="btn small" type="button" data-act="webLogout">Se déconnecter</button>' : '<button class="btn small primary" type="button" data-act="webLogin">Se connecter</button>'}</div></section>`;
    h += `<section class="panel webpanel"><h2>Source : Google Sheets</h2><div class="form ro">
      <div class="f"><span class="label">Sheet</span><span class="val">${esc((p.sheet && p.sheet.nom) || '?')}</span></div>
      <div class="f"><span class="label">Lu le</span><span class="val">${esc(luLabel())}</span></div>
      <div class="f"><span class="label">Épisodes</span><span class="val">${esc(rule)}${pr.nbEpisodes ? ' · ' + esc(pr.nbEpisodes) + ' épisodes' : ''}</span></div>
      ${pr.filigrane ? '<div class="f"><span class="label">Filigrane</span><span class="val">retiré des PDF à la lecture</span></div>' : ''}</div>
      <p class="hint" style="margin:10px 0 0">L’app affiche ce qui est écrit dans le Sheet. Pour mettre à jour toute l’équipe : modifier le Sheet. L’app relit le Sheet à chaque ouverture et toutes les 5 minutes.</p></section>`;
    const rows = sc.fichiers.map(f => {
      const s = W.scen[f.id], err = W.scenErr[f.id];
      const st = s ? (s.scenes.length ? `${s.scenes.length} séquences · ${s.numPages} pages${s.removed ? ' · filigrane retiré ' + s.removed + ' fois' : ''}` : (s.vide ? 'aucun texte lisible (scan ?)' : 'aucun intitulé de séquence reconnu')) : err ? 'erreur : ' + err : 'pas encore lu';
      const dupe = (W.dupes || []).find(d => d.ignore === f.nom);
      return `<div class="li"><span class="label">${s && s.scenes.length ? esc(epName(s)) : '—'}</span><span><b>${esc(f.nom)}</b><br><span class="hint">${esc(st)}</span>${dupe ? `<br><span class="chip warn">Ignoré : même épisode que ${esc(dupe.garde)}</span>` : ''}${s && s.diag ? `<details><summary class="hint">Diagnostic de lecture (texte masqué)</summary><pre class="log" style="max-height:200px;overflow:auto;font-size:11px">${esc(s.diag.join('\n'))}</pre></details>` : ''}</span></div>`;
    }).join('');
    h += `<section class="panel webpanel"><h2>Scénarios (PDF)</h2>${!sc.dossier ? '<p class="hint" style="margin:0">Dossier SCENARIOS introuvable à côté du Sheet (ou dossier indiqué dans PARAMETRES).</p>' : rows ? `<div class="list">${rows}</div>` : '<p class="hint" style="margin:0">Aucun PDF dans le dossier ' + esc(sc.nom || 'SCENARIOS') + '.</p>'}
      <p class="hint" style="margin:10px 0 0">Un PDF par épisode dans le dossier SCENARIOS. Chaque PDF est lu une fois${W.role === 'administrateur' ? ' ; ta lecture est gardée sur le Drive pour toute l’équipe' : ''}.</p></section>`;
    h += `<section class="panel webpanel"><h2>Sur cet appareil</h2><p class="hint" style="margin:0 0 10px">Une copie du dépouillement est gardée sur cet appareil pour s’afficher tout de suite. Elle est effacée si ton adresse est retirée de la liste.</p>
      <div class="row"><button class="btn small" type="button" data-act="webWipe">Effacer la copie de cet appareil</button><button class="btn small" type="button" data-act="webDiag">Copier le diagnostic</button><span class="hint" id="webDiagMsg"></span></div></section>`;
    return h;
  };
  const ROLE_TXT = {
    lecteur: 'Lecteur : tu consultes tout (dépouillement, scénarios, décors, FDS). À venir : compléter les fiches décors et envoyer des remarques.',
    contributeur: 'Contributeur : tu consultes tout. À venir : proposer des modifications du dépouillement (validées par un administrateur) et répondre aux questions.',
    administrateur: 'Administrateur : tu consultes tout et tu gères les personnes et leurs rôles. À venir : valider les propositions, déposer scénarios et FDS.'
  };

  // ---------- écran « Personnes » (administrateurs) ----------
  // La liste vient de l'onglet UTILISATEURS, lue et modifiée par le script ; chaque changement est noté dans JOURNAL.
  const PERS = { liste: null, proprio: '', lu: 0, busy: false, err: '', ok: '', form: { email: '', nom: '', role: '' }, edits: {} };
  W.pers = PERS;
  const rerender = () => { const A = W.app; if (A && ['personnes', 'projet', 'plus'].indexOf(A.view()) >= 0) A.render(); };
  async function chargerPersonnes(force) {
    if (!W.peut('personnes') || PERS.busy || !W.jeton) return;
    if (!force && PERS.liste && Date.now() - PERS.lu < 30000) return;
    PERS.busy = true; PERS.err = ''; rerender();
    try { const rep = await call('personnes'); PERS.liste = rep.personnes; PERS.proprio = rep.proprietaire || ''; PERS.lu = Date.now(); if (setWho(rep)) publish(); }
    catch (e) { if (!refusal(e)) { PERS.err = e.code === 'REFUSE' ? 'Réservé aux administrateurs.' : 'Liste illisible : ' + e.message; if (e.code === 'REFUSE') refresh(true); } }
    finally { PERS.busy = false; rerender(); }
  }
  async function changerPersonne(action, extra, okMsg) {
    if (PERS.busy) return;
    PERS.busy = true; PERS.err = ''; PERS.ok = ''; rerender();
    try {
      const rep = await call(action, extra);
      PERS.liste = rep.personnes; PERS.proprio = rep.proprietaire || ''; PERS.lu = Date.now(); PERS.ok = okMsg;
      if (action === 'ajouterPersonne') PERS.form = { email: '', nom: '', role: '' };
      delete PERS.edits[extra.email];
      if (setWho(rep)) { publish(); if (!W.peut('personnes')) PERS.ok += ' Tu n’es plus administrateur : cet écran ne t’est plus accessible.'; }
    } catch (e) { if (!refusal(e)) PERS.err = e.message; }
    finally { PERS.busy = false; rerender(); }
  }
  const roleSelect = (id, val, attrs) => `<select id="${id}" ${attrs || ''}><option value=""${val ? '' : ' selected'} disabled>Choisir un rôle…</option>${['lecteur', 'contributeur', 'administrateur'].map(r => `<option value="${r}"${val === r ? ' selected' : ''}>${ROLE_LAB[r]}</option>`).join('')}</select>`;
  W.personnesHTML = function () {
    const head = '<div class="view-title"><h1>Personnes</h1></div>';
    if (!W.peut('personnes')) return head + '<div class="empty"><h2>Réservé aux administrateurs</h2><p>Seul un administrateur peut ajouter des personnes ou changer les rôles. Demande à un administrateur si ton rôle doit changer.</p></div>';
    if (!PERS.liste) { setTimeout(() => chargerPersonnes(false), 0); return head + `<div class="empty"><h2>${PERS.err ? 'Liste indisponible' : 'Lecture de la liste…'}</h2><p>${esc(PERS.err || 'Onglet UTILISATEURS du Sheet.')}</p>${PERS.err ? '<div class="tips"><button class="btn" type="button" data-act="webPReload">Réessayer</button></div>' : ''}</div>`; }
    const L = PERS.liste, F = PERS.form, dis = PERS.busy ? ' disabled' : '';
    const n = r => L.filter(p => p.role === r).length;
    const rows = L.map(p => {
      const moi = p.email === W.email, proprio = p.email === PERS.proprio;
      const val = PERS.edits[p.email] != null ? PERS.edits[p.email] : p.role;
      const lock = proprio || PERS.busy;
      const lab = [moi ? '<span class="chip ink">toi</span>' : '', proprio ? '<span class="chip">propriétaire du Sheet</span>' : '', !p.role ? `<span class="chip warn">rôle illisible : « ${esc(p.roleEcrit || 'vide')} »</span>` : ''].join(' ');
      return `<div class="li pers" data-email="${esc(p.email)}"><span class="pwho"><b>${esc(p.nom || p.email)}</b>${p.nom ? `<br><span class="hint">${esc(p.email)}</span>` : ''}${lab.trim() ? '<br>' + lab : ''}</span>
        <span class="pact">${roleSelect('pr-' + p.ligne, val, `data-pemail="${esc(p.email)}" aria-label="Rôle de ${esc(p.email)}"${lock ? ' disabled' : ''}`)}
        ${!proprio && val && val !== p.role ? `<button class="btn small primary" type="button" data-act="webPSave" data-email="${esc(p.email)}"${dis}>Enregistrer</button>` : ''}
        ${!proprio ? `<button class="btn small" type="button" data-act="webPDel" data-email="${esc(p.email)}"${dis}>Retirer</button>` : ''}</span></div>`;
    }).join('');
    return head + `<div class="grid2" style="grid-template-columns:1fr">
      <section class="panel webpanel"><h2>Ajouter une personne</h2>
        <div class="pform"><label><span class="label">Adresse e-mail Google</span><input id="pEmail" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(F.email)}" placeholder="prenom.nom@gmail.com"></label>
        <label><span class="label">Nom (facultatif)</span><input id="pNom" autocomplete="off" value="${esc(F.nom)}"></label>
        <label><span class="label">Rôle</span>${roleSelect('pRole', F.role)}</label></div>
        <div class="row"><button class="btn primary" type="button" data-act="webPAdd" id="pAdd"${dis}>Ajouter</button>${PERS.busy ? '<span class="hint">Écriture dans le Sheet…</span>' : ''}</div>
        ${PERS.err ? `<p class="log err" id="pErr" style="margin:10px 0 0">${esc(PERS.err)}</p>` : ''}${PERS.ok ? `<p class="log" id="pOk" style="margin:10px 0 0">${esc(PERS.ok)}</p>` : ''}
        <p class="hint" style="margin:10px 0 0">La personne se connecte ensuite avec ce compte Google, sur l’adresse de l’app. Rien n’est envoyé par e-mail : préviens-la toi-même.</p></section>
      <section class="panel webpanel"><h2>Liste · ${L.length} personne${L.length > 1 ? 's' : ''}</h2>
        <p class="hint" style="margin:0 0 10px">${n('administrateur')} administrateur${n('administrateur') > 1 ? 's' : ''} · ${n('contributeur')} contributeur${n('contributeur') > 1 ? 's' : ''} · ${n('lecteur')} lecteur${n('lecteur') > 1 ? 's' : ''}</p>
        <div class="list" id="pList">${rows}</div>
        <div class="row"><button class="btn small" type="button" data-act="webPReload"${dis}>Relire la liste</button></div>
        <p class="hint" style="margin:10px 0 0">Liste écrite dans l’onglet UTILISATEURS du Sheet ; chaque changement est noté dans l’onglet JOURNAL. Un changement de rôle compte dès l’action suivante de la personne. Le propriétaire du Sheet reste toujours administrateur, et il reste toujours au moins un administrateur.</p></section>
      <section class="panel webpanel"><h2>Les trois rôles</h2><div class="form ro">
        <div class="f"><span class="label">Lecteur</span><span class="val">Consulte tout. À venir : compléter les fiches décors, envoyer des remarques.</span></div>
        <div class="f"><span class="label">Contributeur</span><span class="val">Comme lecteur. À venir : proposer des modifications (cellules déco, contexte, date de tournage, séquences), validées par un administrateur ; répondre aux questions, notes de fiches, commentaires, journal.</span></div>
        <div class="f"><span class="label">Administrateur</span><span class="val">Tout, plus : personnes et rôles. À venir : valider les propositions, colonnes, dépôt des scénarios et FDS, projets.</span></div></div></section></div>`;
  };
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'pEmail') PERS.form.email = t.value; else if (t.id === 'pNom') PERS.form.nom = t.value;
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'pRole') PERS.form.role = t.value;
    else if (t.dataset && t.dataset.pemail) { PERS.edits[t.dataset.pemail] = t.value; PERS.ok = ''; rerender(); }
  });
  const epName = s => { const parts = (lastSnap && lastSnap.scen && lastSnap.scen.parts) || []; const p = parts.find(x => x.name === s.nom); return p ? 'Ép. ' + p.ep : '—'; };
  let lastSnap = null;

  async function wipeLocal() { await dbReady; try { await kv('clear'); } catch (e) {} ls.del('who'); ls.del('scen-ids'); }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act^="web"]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'webReload') refresh(true);
    else if (a === 'webLogin') { if (W.payload) showLogin(''); else showLogin(''); }
    else if (a === 'webLogout') { dropJeton(); try { google.accounts.id.disableAutoSelect(); } catch (x) {} W.email = ''; W.role = ''; log('déconnecté'); showLogin('Déconnecté.'); }
    else if (a === 'webWipe') { if (b.dataset.armed) { wipeLocal().then(() => { dropJeton(); location.reload(); }); } else { b.dataset.armed = '1'; b.textContent = 'Confirmer : effacer'; b.classList.add('primary'); } }
    else if (a === 'webPReload') { PERS.ok = ''; chargerPersonnes(true); }
    else if (a === 'webPAdd') {
      const f = PERS.form, email = f.email.trim().toLowerCase();
      PERS.ok = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { PERS.err = 'Indique une adresse e-mail valide.'; rerender(); return; }
      if (!f.role) { PERS.err = 'Choisis un rôle.'; rerender(); return; }
      changerPersonne('ajouterPersonne', { email, role: f.role, nom: f.nom.trim() }, email + ' ajouté(e) : ' + ROLE_LAB[f.role].toLowerCase() + '.');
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

  // ---------- démarrage ----------
  W.getSnapshot = async () => { lastSnap = snapshot(); return lastSnap; };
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
    }
    renderMsg();
    refresh(true);
  })();
  setInterval(() => { if (!document.hidden) refresh(false); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
})();
