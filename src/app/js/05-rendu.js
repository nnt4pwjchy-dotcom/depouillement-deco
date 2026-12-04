// ---------- rendu ----------
function renderHeader() {
  const p = S.project || {};
  const title = (p.title || '').trim();
  $('#projTitle').innerHTML = esc(title || 'Dépouillement').replace(/\./g, '<span class="dot">.</span>');
  const bits = [];
  const f = (p.fields || []);
  const real = f.find(x => /r[ée]al/i.test(x.label) && x.value);
  if (real) bits.push(real.value);
  if (S.current) bits.push((S.ep !== '' ? epName(+S.ep) + ' · ' : multiEp() ? S.eps.filter(e => e).length + ' épisodes · ' : '') + S.seqs.length + ' séquence' + (S.seqs.length > 1 ? 's' : ''));
  if (S.current && S.current.createdAt) bits.push('màj ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));
  $('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée publiée' : '');
  document.title = title ? title + ' · Dépouillement' : 'Dépouillement déco';
}

function render() {
  const m = $('#main');
  if (S.dense === undefined) S.dense = store.get('dense') || '';
  document.body.classList.toggle('dense-detail', S.dense === 'detail');
  const av = document.getElementById('appVer'); if (av && !av.textContent) av.textContent = 'Outil ' + appVersionLabel();
  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }
  if (S.status === 'nodb') { m.innerHTML = `<div class="empty"><h2>Connecte-toi pour voir le dépouillement</h2><p>Les données du projet sont réservées aux personnes invitées. Ouvre ce lien en étant connecté à ton compte Claude.</p></div>`; return; }
  if (S.status === 'loading') { m.innerHTML = `<div class="empty"><h2>Chargement du dépouillement</h2><p>Les séquences, décors et chiffres apparaissent ici dès que les données sont chargées.</p></div>`; return; }
  if (S.status === 'error') { m.innerHTML = `<div class="empty"><h2>Données indisponibles</h2><p>${esc(S.error)}</p></div>`; return; }
  if (S.status === 'empty') {
    m.innerHTML = `<div class="empty"><h2>Aucune version publiée</h2><p>${S.owner ? 'Dépose ton dépouillement (.numbers) et le scénario (PDF) pour lancer le projet. L’équipe verra la version dès sa publication.' : 'Le dépouillement n’a pas encore été publié. Il apparaîtra ici automatiquement.'}</p>${S.owner && S.assets ? '<div class="tips"><button class="btn primary" data-act="import">Importer les fichiers</button></div>' : ''}</div>`;
    return;
  }
  if (S.view === 'seq') m.innerHTML = viewSeq();
  else if (S.view === 'sequences') { m.innerHTML = viewTable(); flashRow(); }
  else if (S.view === 'decors') m.innerHTML = viewDecors();
  else if (S.view === 'chiffres') m.innerHTML = viewChiffres();
  else if (S.view === 'ecrans') m.innerHTML = viewEcrans();
  else if (S.view === 'plus') m.innerHTML = viewPlus();
  else if (S.view === 'questions') m.innerHTML = viewQuestions();
  else if (S.view === 'fds') m.innerHTML = viewFDS();
  else if (S.view === 'fdsday') m.innerHTML = viewFDSDay();
  else if (S.view === 'decor') m.innerHTML = viewDecor();
  else m.innerHTML = viewSearch();
  const te = document.getElementById('tabEcr'); if (te) te.hidden = !(ecrCols().tel || ecrCols().anim);
  const hd = document.querySelector('header.top');
  if (hd) document.documentElement.style.setProperty('--hdrh', hd.offsetHeight + 'px');
  document.body.classList.toggle('has-seqbar', S.view === 'seq' && !!m.querySelector('.seqbar'));
  document.body.classList.toggle('sheet-open', !!S.sheet);
  if (hd) document.documentElement.style.setProperty('--headh', (window.matchMedia('(max-width: 760px)').matches ? 0 : hd.offsetHeight) + 'px');
}

function stripHTML(s, extra = '') {
  const meta = [multiEp() && S.ep === '' ? epName(s.ep) : '', s.ville, s.ie || s.mo ? effLabel(s, ' · ') : '', s.scene && s.scene.eighths ? estLabel(s.scene.eighths) : '', s.scene && s.scene.page ? 'p. ' + s.scene.page : ''].filter(Boolean);
  const dcol = s.colors && S.snap && S.snap.dep ? s.colors[roles().decor] : null;
  const tour = s.tour ? `<span class="chip tour" title="Date de tournage (dépouillement)">Tournage ${esc(tourLabel(s))}</span>` : '';
  return `<div class="strip ${s.cls}"><span class="sw"></span><span class="seqnum num"${cellStyle(dcol)}>${esc(s.label)}</span><span class="slug"><span class="where"><span class="wd">${esc(s.decor || 'Décor non renseigné')}</span>${s.sous ? `<span class="ws"><span class="wsep"> / </span>${esc(s.sous)}</span>` : ''}</span><span class="meta">${meta.map(esc).join('<span aria-hidden="true">·</span>')}${ecartBadge(s, true)}${epAlertBadge(s)}${tour}${extra}</span></span></div>`;
}
const DOW = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
function tourDate(key) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || ''); return m && m[1] !== '0000' ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
// "lun. 01/03" si la date est lisible, sinon le texte de la cellule
function tourLabel(s) {
  const d = tourDate(s.tourKey);
  return d ? DOW[d.getDay()] + ' ' + s.tour.replace(/[\/.\-]\d{2,4}\s*$/, '') : s.tour;
}
function tourGroups() {
  const map = {};
  for (const s of S.seqs) {
    if (!s.tour) continue;
    const k = s.tourKey || ('~' + P.fold(s.tour));
    (map[k] || (map[k] = { key: k, label: tourLabel(s), raw: s.tour, seqs: [], e: 0 })).seqs.push(s);
    map[k].e += s.scene ? s.scene.eighths || 0 : 0;
  }
  return Object.values(map).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}
function depCols() { return (S.snap.dep && S.snap.dep.columns) || []; }
function roles() { return (S.snap.dep && S.snap.dep.roles) || {}; }

function columnsMatching(q) {
  const norm = x => P.fold(x).replace(/[^a-z0-9]+/g, ' ').trim();
  const sing = x => x.replace(/s\b/g, '');
  const f = norm(q);
  if (f.length < 3) return [];
  return depCols().filter(c => !c.role || c.role === 'tournage').filter(c => {
    const n = norm(c.name);
    if (!n) return false;
    return n === f || sing(n) === sing(f) || (f.length >= 4 && n.startsWith(f)) || n.split(' ').some(w => w.length >= 4 && (w === f || sing(w) === sing(f)));
  });
}

// ---------- téléphone : récemment ouverts (gardés sur cet appareil) ----------
function addRecent(label, hash) {
  let r = []; try { r = JSON.parse(store.get('dep-recent') || '[]'); } catch (e) {}
  r = [{ l: label, h: hash }].concat(r.filter(x => x.h !== hash)).slice(0, 8);
  store.set('dep-recent', JSON.stringify(r));
}
function recentHTML() {
  let r = []; try { r = JSON.parse(store.get('dep-recent') || '[]'); } catch (e) {}
  r = r.filter(x => x.h.startsWith('decor-') ? true : !!S.byId[x.h]);
  return r.length ? `<div class="recent"><div class="label">Récemment ouverts sur cet appareil</div><div class="tips">${r.map(x => `<a class="btn small" href="#${esc(x.h)}">${esc(x.l)}</a>`).join('')}</div></div>` : '';
}
// ---------- téléphone : volet du bas (filtres) ----------
function sheetHead(title, clearAct) { return `<div class="shead smonly"><b>${esc(title)}</b>${clearAct ? `<button class="linkbtn" type="button" data-act="${clearAct}">Tout effacer</button>` : ''}</div>`; }
function sheetFoot(label) { return `<div class="sfoot smonly"><button class="btn primary" type="button" data-act="sheet" data-val="">${esc(label)}</button></div>`; }
