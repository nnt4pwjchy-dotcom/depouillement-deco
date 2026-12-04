// ---------- habillage : polices intégrées ----------
(function loadFonts() {
  if (!window.FontFace || !document.fonts) return;
  document.querySelectorAll('script.fontdata').forEach(el => {
    try {
      const bin = atob(el.textContent.replace(/\s+/g, '')), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const f = new FontFace(el.dataset.family, u.buffer, { weight: el.dataset.weight, style: 'normal' });
      f.load().then(x => document.fonts.add(x)).catch(() => {});
    } catch (e) {}
  });
})();

const S = {
  db: null, user: null, assets: null, owner: false,
  project: null, current: null, versions: [], snap: null, seqs: [], byId: {},
  all: [], eps: [], ep: store.get('dep-ep') || '', villeFilter: '', decLieu: '', regionFilter: '', decRegion: '', chRegion: '', chLieu: '', chUnit: 'seq', chOpen: null,
  q: '', scope: store.get('scope') || 'all', decorFilter: '', effFilter: '', tourFilter: '', view: 'recherche',
  status: 'loading', error: '',
};

