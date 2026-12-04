// ---------- routes ----------
function route() {
  const h = (location.hash || '#recherche').slice(1);
  S.view = h.startsWith('seq-') ? 'seq' : h.startsWith('fds-') ? 'fdsday' : h.startsWith('decor-') ? 'decor' : (['recherche', 'sequences', 'decors', 'chiffres', 'ecrans', 'questions', 'fds', 'projet', 'plus'].includes(h) ? h : 'recherche');
  S.seqHash = S.view === 'seq' ? h : null;
  S.dayKey = S.view === 'fdsday' ? h.slice(4) : null;
  const slug = S.view === 'decor' ? h.slice(6) : null;
  if (slug !== S.decorSlug) { S.needSub = ''; S.ficheTab = 'seq'; }
  S.decorSlug = slug;
  if (S.view !== 'decor') S.editDecor = false;
  const active = S.view === 'seq' ? (S.q ? 'recherche' : 'sequences') : S.view === 'fdsday' ? 'fds' : S.view === 'decor' ? 'decors' : S.view;
  // sur téléphone, Questions, Projet et FDS sont rangés sous « Plus »
  const inPlus = ['questions', 'projet', 'fds', 'plus'].includes(active);
  document.querySelectorAll('#tabs a').forEach(a => { if (a.dataset.v === active || (a.dataset.v === 'plus' && inPlus)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  S.sheet = ''; document.body.classList.remove('hhide');
  render();
  if (S.view !== 'sequences' || !S.flashId) window.scrollTo(0, 0);
}
function go(v) { if (location.hash !== '#' + v) location.hash = v; else route(); }

function bindUI() {
  const q = $('#q');
  let t;
  q.addEventListener('input', () => {
    clearTimeout(t);
    $('#qclear').hidden = !q.value;
    t = setTimeout(() => { S.q = q.value.trim(); if (S.view !== 'recherche') go('recherche'); else render(); }, 120);
  });
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      clearTimeout(t);
      S.q = q.value.trim();
      const ex = exactSeq(S.q);
      if (ex) { q.blur(); go(ex.hash); } else if (S.view !== 'recherche') go('recherche'); else render();
    }
  });
  $('#qclear').addEventListener('click', () => { q.value = ''; S.q = ''; $('#qclear').hidden = true; q.focus(); if (S.view === 'recherche') render(); });
  $('#main').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'scope') { S.scope = b.dataset.val; store.set('scope', S.scope); render(); }
    else if (act === 'try') { q.value = b.dataset.val; S.q = b.dataset.val; $('#qclear').hidden = false; render(); }
    else if (act === 'row') { go(b.dataset.h); }
    else if (act === 'intable') { e.preventDefault(); S.flashId = b.dataset.h; go('sequences'); }
    else if (act === 'saveProj') saveProject();
    else if (act === 'addField') addField();
    else if (act === 'delField') { const f = b.closest('.f'); if (f) f.remove(); }
    else if (act === 'restore') restoreVersion(b.dataset.id);
    else if (act === 'compare') compareVersion(b.dataset.id);
    else if (act === 'import') openImport();
    else if (act === 'qf') { S.qFilter = b.dataset.val; render(); }
    else if (act === 'ep') { e.preventDefault(); S.decorFilter = ''; S.tourFilter = ''; setEp(b.dataset.val); if (b.dataset.go) go(b.dataset.go); if (b.dataset.clear) { q.value = ''; S.q = ''; $('#qclear').hidden = true; render(); } }
    else if (act === 'clearFilters') { S.regionFilter = ''; S.villeFilter = ''; S.decorFilter = ''; S.subFilter = null; S.effFilter = ''; S.tourFilter = ''; render(); }
    else if (act === 'clearSub') { e.preventDefault(); S.subFilter = null; render(); }
    else if (act === 'sheet') { S.sheet = b.dataset.val || ''; render(); }
    else if (act === 'dense') { S.dense = S.dense === 'detail' ? '' : 'detail'; store.set('dense', S.dense); document.body.classList.toggle('dense-detail', S.dense === 'detail'); render(); }
    else if (act === 'clearDec') { S.decRegion = ''; S.decLieu = ''; render(); }
    else if (act === 'ficheTab') { S.ficheTab = b.dataset.val; render(); }
    else if (act === 'seqTab') { S.seqTab = b.dataset.val; render(); }
    else if (act === 'ecrMode') { S.ecrMode = b.dataset.val; store.set('ecrMode', S.ecrMode); render(); }
    else if (act === 'decMode') { S.decMode = b.dataset.val; store.set('decMode', S.decMode); render(); }
    else if (act === 'openAll') { S.openAll = !!b.dataset.val; render(); }
    else if (act === 'needSub') { S.needSub = b.dataset.val; render(); }
    else if (act === 'lieu') { S.decLieu = b.dataset.val || ''; render(); }
    else if (act === 'chUnit') { if (!b.disabled) { S.chUnit = b.dataset.val; render(); } }
    else if (act === 'chOpen') { const e2 = +b.dataset.val; S.chOpen = S.chOpen === e2 ? null : e2; render(); }
    else if (act === 'goRegion') { e.preventDefault(); S.decRegion = b.dataset.val || ''; S.decLieu = ''; go('decors'); }
    else if (act === 'region') { S.decRegion = b.dataset.val || ''; S.decLieu = ''; render(); }
    else if (act === 'vjump') { e.preventDefault(); const el = document.getElementById(b.dataset.val); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    else if (act === 'mcell') { S.decorFilter = b.dataset.dk; S.subFilter = b.dataset.sk === '*' ? null : b.dataset.sk; S.tourFilter = ''; S.effFilter = ''; setEp(b.dataset.ep); go('sequences'); }
    else if (act === 'tourNone') { e.preventDefault(); S.tourFilter = '_none'; S.decorFilter = ''; S.effFilter = ''; go('sequences'); }
    else if (act === 'fdsReload') loadFDS();
    else if (act === 'editDecor') { S.editDecor = true; S.decorMsg = ''; render(); const f = document.getElementById('df-adresse'); if (f) f.focus(); }
    else if (act === 'cancelDecor') { S.editDecor = false; S.decorMsg = ''; render(); }
    else if (act === 'saveDecor') saveDecorForm();
    else if (act === 'useAddr') useFdsAddress(b.dataset.key, b.dataset.addr);
    else if (act === 'decor') { S.decorFilter = b.dataset.val || ''; S.subFilter = null; if (S.decorFilter && S.villeFilter && !S.decorFilter.startsWith(S.villeFilter === '_none' ? '' : S.villeFilter + ' | ')) setLieu(''); go(b.dataset.val ? 'sequences' : 'decors'); }
  });
  $('#main').addEventListener('change', e => {
    if (e.target.id === 'fDecor') { S.decorFilter = e.target.value; S.subFilter = null; render(); }
    if (e.target.id === 'chRegion') { S.chRegion = e.target.value; S.chLieu = ''; render(); }
    if (e.target.id === 'chLieu') { S.chLieu = e.target.value; render(); }
    if (e.target.id === 'fRegion') { S.regionFilter = e.target.value; setLieu(''); S.decorFilter = ''; S.subFilter = null; render(); }
    if (e.target.id === 'fVille') { setLieu(e.target.value); S.decorFilter = ''; S.subFilter = null; render(); }
    if (e.target.id === 'fEff') { S.effFilter = e.target.value; render(); }
    if (e.target.id === 'fTour') { S.tourFilter = e.target.value; render(); }
    if (e.target.id === 'decLieuSel' || e.target.id === 'decLieuSel2') { S.decLieu = e.target.value; render(); }
  });
  let tq;
  $('#main').addEventListener('input', e => {
    if (e.target.id !== 'decQ') return;
    clearTimeout(tq);
    const v = e.target.value;
    tq = setTimeout(() => {
      S.decQ = v.trim(); render();
      const f = document.getElementById('decQ');
      if (f) { f.focus(); const n = f.value.length; try { f.setSelectionRange(n, n); } catch (x) {} }
    }, 150);
  });
  // téléphone : l'en-tête se replie quand on descend, revient quand on remonte.
  // Rien dans les zones de rebond (haut et bas de page) ni pendant l'animation, pour éviter les va-et-vient.
  let lastY = 0, lockUntil = 0;
  window.addEventListener('scroll', () => {
    const b = document.body;
    if (!window.matchMedia('(max-width: 760px)').matches || S.sheet) { b.classList.remove('hhide'); return; }
    const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
    if (y <= 0) { b.classList.remove('hhide'); lastY = 0; return; }
    if (y >= max - 2 || Date.now() < lockUntil) return;
    const hidden = b.classList.contains('hhide');
    if (y > lastY + 12 && y > 80 && !hidden) { b.classList.add('hhide'); lockUntil = Date.now() + 300; lastY = y; }
    else if (y < lastY - 12 && hidden) { b.classList.remove('hhide'); lockUntil = Date.now() + 300; lastY = y; }
    else if (Math.abs(y - lastY) > 12) lastY = y;
  }, { passive: true });
  $('#epSel').addEventListener('change', e => { S.decorFilter = ''; S.tourFilter = ''; setEp(e.target.value); });
  $('#btnImport').addEventListener('click', openImport);
  initImport();
}

function exactSeq(v) {
  const id = P.normId(v);
  if (!id) return null;
  return S.all.find(s => s.id === id) || null;
}

