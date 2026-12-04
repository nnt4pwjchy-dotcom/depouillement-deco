// ---------- chargement ----------
const diag = m => { try { if (window.__diagStep) window.__diagStep(m); } catch (e) {} };
async function boot() {
  diag('démarrage de la page');
  route();
  window.addEventListener('hashchange', route);
  bindUI();
  if (!window.claude || !window.claude.use) { S.status = 'nodb'; render(); return; }
  diag('attente du déverrouillage');
  const db = await claude.use('db');
  diag('données déverrouillées');
  S.user = await claude.use('user');
  if (!db) { S.status = 'nodb'; render(); return; }
  S.db = db;
  S.owner = S.user ? !!(await S.user.isOwner()) : false;
  S.assets = S.owner ? await claude.use('assets') : null;
  $('#btnImport').hidden = !(S.owner && S.assets);
  if (window.__server && window.__server.available()) {
    S.srv = window.__server;
    initRemarks();
    $('#tabFds').hidden = false;
    loadDecorInfo(); loadFDS();
  }
  db.doc('meta/project').onSnapshot(snap => { S.project = snap.exists ? snap.data() : null; renderHeader(); if (S.view === 'projet') render(); }, () => {});
  db.collection('versions').orderBy('createdAt', 'desc').limit(100).onSnapshot(qs => { S.versions = qs.docs.map(d => Object.assign({ id: d.id }, d.data())); if (S.view === 'projet') render(); }, () => {});
  db.doc('meta/current').onSnapshot(async snap => {
    const cur = snap.exists ? snap.data() : null;
    if (!cur || !cur.assetId) { S.status = 'empty'; S.current = null; S.snap = null; S.all = []; applyEp(); render(); renderHeader(); return; }
    if (S.current && S.current.assetId === cur.assetId) return;
    S.current = cur; S.status = 'loading'; render();
    diag('lecture du dépouillement');
    try {
      S.snap = await fetchSnap(cur.assetId);
      diag('dépouillement lu');
      S.all = enrich(S.snap); S.byId = {}; S.all.forEach(s => { S.byId[s.hash] = s; }); applyEp();
      S.status = 'ready';
      diag('prêt');
    } catch (e) { diag('erreur : ' + (e && e.message || e)); S.status = 'error'; S.error = 'Impossible de charger la version publiée (' + (e.message || e) + ').'; }
    renderHeader(); render();
  }, () => { S.status = 'error'; S.error = "La base partagée ne répond pas. Recharge la page."; render(); });
}
const snapCache = {};
async function fetchSnap(assetId) {
  if (snapCache[assetId]) return snapCache[assetId];
  const r = await fetch('/_blob/' + assetId);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (snapCache[assetId] = await r.json());
}

