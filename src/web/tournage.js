// ---------- onglet Tournage (version 18) : FDS, plan de travail (PDT), dates de tournage ----------
// Ce fichier est placé par build/build_web.py dans le script de l'app (mêmes fonctions, mêmes données S que src/app/js).
// Un jour n'a qu'une source, la plus sûre de celles qui le donnent :
//   1. la FDS : ce qui est tourné ce jour-là ; dès qu'elle arrive, elle remplace le PDT ;
//   2. le PDT appliqué par un administrateur ;
//   3. la prévision écrite dans la dernière FDS ;
//   4. la colonne DATE TOURNAGE du dépouillement, pour les séquences que rien d'autre ne date.
// Rien n'est corrigé ni deviné : numéros, décors et villes sont affichés tels qu'écrits ; un désaccord entre deux sources est signalé.
const WEB = window.__web;
const isoDe = t => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
const jmaDe = iso => (iso ? iso.split('-').reverse().join('/') : '');
function jourCourt(iso) { const d = dateObj(iso); return WEEKDAYS[d.getDay()].slice(0, 3) + '. ' + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + MONTHS_AB[d.getMonth()]; }
const pluriel = (n, un, des) => n + ' ' + (n > 1 ? des || un + 's' : un);
const sansDoublon = l => l.filter((x, i) => l.indexOf(x) === i);
const SOURCES = { fds: ['FDS', 'feuille de service'], pdt: ['PDT', 'plan de travail'], prev: ['FDS, prévision', 'prévision écrite dans la dernière feuille de service'], dep: ['Tableau', 'colonne DATE TOURNAGE du dépouillement'] };
const badge = (src, h) => { const [t, long] = SOURCES[src], a = `<abbr class="src-b ${src}" title="${long}">${t}</abbr>`; return h ? `<a class="src-a" href="#${h}">${a}</a>` : a; };

// ---------- lecture des FDS du Drive ----------
let fdsEnCours = null;
function loadFDS() {
  if (fdsEnCours) { S.fds.encore = true; return fdsEnCours; }
  fdsEnCours = lireFDS().then(() => { fdsEnCours = null; if (S.fds && S.fds.encore) { S.fds.encore = false; return loadFDS(); } });
  return fdsEnCours;
}
const VUES_DATES = ['tournage', 'tournage-decor', 'fds', 'fdsday', 'pdt', 'seq', 'decor', 'sequences', 'recherche', 'chiffres'];
const dessinerDates = () => { if (VUES_DATES.includes(S.view)) render(); };
const octets = b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
async function lireFDS() {
  const F = S.fds = S.fds || {}, premiere = !F.days;
  Object.assign(F, { relit: true, error: '', progress: null, status: premiere ? 'loading' : F.status });
  if (premiere) dessinerDates();
  try {
    const r = await S.srv.listFDS(), results = [], todo = [];
    for (const f of r.files) {
      const cle = S.srv.cleFds(f), txt = (r.parsed && r.parsed[f.id]) || lsGet(cle);
      if (txt) { try { results.push({ file: f, fds: JSON.parse(txt) }); lsSet(cle, txt); continue; } catch (e) {} }
      todo.push(f);
    }
    F.progress = { done: 0, total: todo.length };
    if (todo.length && premiere) dessinerDates();
    for (const f of todo) {
      try {
        await loadPdfOnly();
        const fds = window.FDS.parseFDS(await P.pdfToLines(window.pdfjsLib, octets(await S.srv.getFDS(f.id)), null, { morceaux: true })), json = JSON.stringify(fds);
        lsSet(S.srv.cleFds(f), json);
        S.srv.saveParsedFDS(f.id, f.updated, json).catch(() => {});
        results.push({ file: f, fds });
      } catch (e) { results.push({ file: f, fds: null, error: (e && e.message) || String(e) }); }
      F.progress.done++;
      if (premiere) dessinerDates();
    }
    const sign = results.map(x => x.file.id + x.file.updated + (x.fds ? 1 : 0)).sort().join();
    if (sign !== F.sign || !F.days) { buildDays(results); F.sign = sign; }
    F.status = 'ready';
  } catch (e) {
    F.error = (e && e.message) || String(e);
    if (!F.days) F.status = 'error';
  }
  F.relit = false; F.progress = null;
  if (S.fds !== F) return;   // déconnexion pendant la lecture
  dessinerDates();
  await voirPdt();
}
// plusieurs FDS le même jour (deux équipes, ou une version corrigée) : toutes sont gardées ; la plus récente a l'adresse #fds-<date>, les autres #fds-<date>-2…
function buildDays(results) {
  const parDate = {}, days = [], failed = results.filter(r => !r.fds);
  results.filter(r => r.fds).sort((a, b) => String(b.file.updated).localeCompare(String(a.file.updated))).forEach(r => {
    if (r.fds.date) (parDate[r.fds.date] = parDate[r.fds.date] || []).push(r);
    else days.push({ key: 'x' + r.file.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 20), date: null, jour: r.fds.jour, kind: 'fds', fds: r.fds, file: r.file, title: r.file.name });
  });
  Object.keys(parDate).forEach(date => parDate[date].forEach((r, i, l) => days.push({ key: date + (i ? '-' + (i + 1) : ''), date, jour: r.fds.jour, kind: 'fds', fds: r.fds, file: r.file, title: r.fds.title, plusieurs: l.length > 1 })));
  // prévisions de la FDS la plus récente, pour les jours sans FDS
  const derniere = days.filter(d => d.date).sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))[0];
  if (derniere) for (const p of derniere.fds.previsions || []) {
    if (!p.date || parDate[p.date] || p.date <= derniere.date || days.some(d => d.key === p.date)) continue;
    days.push({ key: p.date, date: p.date, jour: p.jour, kind: 'prev', prev: p, from: derniere, title: p.title });
  }
  days.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.key.localeCompare(b.key));
  Object.assign(S.fds, { days, failed });
}
// séquences d'une FDS, retrouvées dans le dépouillement affiché (refait quand il change)
function itemsDu(day) {
  if (day.all !== S.all) {
    const un = epUnEn100(), trouver = t => { const r = matchSeq(t); return r.s || !un ? r : matchSeq(sansCent(t)); };
    day.all = S.all; day.items = (day.kind === 'fds' ? day.fds.sequences : day.prev.sequences).map(t => Object.assign({ tok: t }, trouver(t)));
  }
  return day.items;
}

// ---------- dates de chaque séquence ----------
let NUMS = { all: null, map: {} };
// séquence qui porte ce numéro, espaces et majuscules ignorés (la première si le numéro est écrit deux fois : signalé dans Projet)
function seqNumero(t) {
  if (NUMS.all !== S.all) { NUMS = { all: S.all, map: {} }; S.all.forEach(s => { if (!(s.id in NUMS.map)) NUMS.map[s.id] = s; }); }
  return NUMS.map[P.normId(t)] || null;
}
const pdtEnPlace = () => (WEB.payload && WEB.payload.pdt) || null;
// Version 19, épisode 1 : la production écrit 101, 102… (PDT, FDS) ce que le scénario et le dépouillement écrivent 1, 2… Seulement avec la
// règle des centaines, et si le dépouillement n'a aucune séquence 100 à 199 : 110 ne peut alors être que la 10. Les numéros restent tels quels.
const sansCent = t => P.normId(t).replace(/^1(\d\d)(?!\d)/, (m, n) => String(+n));
const entre = (id, de, a) => P.leadNum(id) >= de && P.leadNum(id) <= a;
const epUnEn100 = () => episodeRule(S.snap.params || {}, roles(), depCols()).mode === 'CENTAINES' && !S.all.some(s => entre(s.id, 100, 199));
// deux décors sans aucun mot en commun (un mot coupé par la largeur de la colonne du PDT compte) ; un décor vide ne contredit rien
function decorsEtrangers(a, b) {
  const mots = t => P.fold(t).split(/[^a-z0-9]+/).filter(m => m.length > 2), A = mots(a), B = mots(b);
  return A.length > 0 && B.length > 0 && !A.some(x => B.some(y => x === y || (Math.min(x.length, y.length) > 3 && (x.startsWith(y) || y.startsWith(x)))));
}
/**
 * Numéros 101, 102… d'un PDT qui sont les séquences 1, 2… : { « 110 » : { s, doute } }. doute : le décor du PDT n'est pas celui de la séquence,
 * elle n'est alors pas reliée toute seule. Rien si ce PDT écrit aussi des séquences 1 à 99 : les deux façons d'écrire seraient mélangées.
 */
function epUnDuPdt(lignes) {
  const U = {};
  if (!lignes.length || !epUnEn100() || lignes.some(l => entre(P.normId(l.numero), 1, 99) && seqNumero(l.numero))) return U;
  for (const l of lignes) {
    const k = P.normId(l.numero), s = entre(k, 100, 199) ? seqNumero(sansCent(k)) : null; if (!s) continue;
    U[k] = { s, doute: !!(U[k] && U[k].doute) || decorsEtrangers(l.decor || '', s.decor + ' ' + s.sous) };
  }
  return U;
}
// séquences d'une ligne du PDT : celles choisies à l'import (« - » : laissée de côté), sinon celle du même numéro, sinon celle de l'épisode 1
function seqsPdt(l, U) {
  if (l.seq === '-') return [];
  const choisies = String(l.seq || '').split(',').map(seqNumero).filter(Boolean); if (choisies.length) return sansDoublon(choisies);
  const u = U[P.normId(l.numero)], s = seqNumero(l.numero) || (u && !u.doute ? u.s : null);
  return s ? [s] : [];
}
// reliée à la main à une séquence qui n'a pas son numéro : ce lien est sûr, même quand les numéros sont décalés (decales.js)
const lieeMain = l => !!l.seq && l.seq !== '-' && ![P.normId(l.numero), sansCent(l.numero)].includes(P.normId(l.seq));
/**
 * Jours et dates, d'après les lignes d'un PDT (null : aucun PDT) et les FDS lues.
 * infos[id de séquence] = { dates: [{iso, jour, src, ville, ecrits, J, sur}], villes, absentes, remplacees, colonne }
 *   sur : la date vient de la ligne de la séquence ou d'un lien fait à la main, pas seulement de son numéro ;
 *   absentes : jours du PDT dont la FDS ne la cite pas ; remplacees : jours du PDT déplacés par une FDS ; colonne : DATE TOURNAGE qui dit autre chose.
 * jours = [{ iso, jour, src, fds: [jours de FDS], items: [{s, ecrit, approx, decor, ville, sur}] }], dans l'ordre ; perdus = lignes sans date ni séquence
 */
function calculer(lignes) {
  const infos = {}, jours = {}, perdus = [];
  const info = s => infos[s.id] || (infos[s.id] = { dates: [], villes: [], lignes: [], absentes: [], remplacees: [], colonne: '' });
  const jour = (iso, src) => jours[iso] || (jours[iso] = { iso, src, jour: '', fds: [], items: [] });
  const F = (S.fds && S.fds.days) || [];
  for (const d of F) {
    if (d.kind !== 'fds' || !d.date) continue;
    const J = jour(d.date, 'fds'); J.jour = J.jour || d.jour || ''; J.fds.push(d);
    itemsDu(d).forEach(it => { if (!J.items.some(x => (it.s ? x.s === it.s : x.ecrit === it.tok))) J.items.push({ s: it.s, ecrit: it.tok, approx: it.approx, decor: '', ville: '' }); });
  }
  // PDT : relié séquence par séquence, puis comparé aux FDS
  const U = epUnDuPdt(lignes || []), plan = (lignes || []).filter(l => l.seq !== '-').map(l => ({ l, iso: isoDe(l.date), seqs: seqsPdt(l, U) }));
  plan.forEach(x => x.seqs.forEach(s => info(s).lignes.push(x)));
  Object.keys(infos).forEach(id => {
    const i = infos[id], tournee = iso => jours[iso].items.some(x => x.s && x.s.id === id);
    const D = sansDoublon(i.lignes.map(x => x.iso).filter(Boolean)).sort(), libres = D.filter(iso => !jours[iso]);
    const autres = Object.keys(jours).filter(iso => !D.includes(iso) && tournee(iso)).length;
    i.villes = sansDoublon(i.lignes.map(x => x.l.ville).filter(Boolean));
    i.absentes = D.filter(iso => jours[iso] && !tournee(iso));
    // tournée un jour que le PDT ne prévoyait pas : ce jour prend la place d'un jour prévu, le premier
    i.remplacees = libres.slice(0, Math.max(0, autres - i.absentes.length));
  });
  const avecFds = Object.keys(jours);
  for (const x of plan) {
    if (!x.iso) { if (!x.seqs.length) perdus.push(x.l); continue; }
    if (avecFds.includes(x.iso)) continue;
    const ligne = { ecrit: x.l.numero, approx: false, decor: x.l.decor || '', ville: x.l.ville || '', sur: lieeMain(x.l) }, seqs = x.seqs.filter(s => !infos[s.id].remplacees.includes(x.iso));
    if (x.seqs.length && !seqs.length) continue;
    const J = jour(x.iso, 'pdt'); J.jour = J.jour || x.l.jour || '';
    (seqs.length ? seqs : [null]).forEach(s => J.items.push(Object.assign({ s }, ligne)));
  }
  for (const d of F) {
    if (d.kind !== 'prev' || jours[d.date]) continue;
    const J = jour(d.date, 'prev'); J.jour = d.jour || ''; J.fds.push(d);
    itemsDu(d).forEach(it => J.items.push({ s: it.s, ecrit: it.tok, approx: it.approx, decor: '', ville: '' }));
  }
  const datees = new Set(); Object.values(jours).forEach(J => J.items.forEach(x => { if (x.s) datees.add(x.s.id); }));
  // colonne DATE TOURNAGE : seulement pour ce que rien d'autre ne date, et pas sur un jour déjà donné par une autre source
  for (const s of S.all) if (!datees.has(s.id) && tourDate(s.tourKey) && (!jours[s.tourKey] || jours[s.tourKey].src === 'dep')) jour(s.tourKey, 'dep').items.push({ s, ecrit: s.label, approx: false, decor: '', ville: '', sur: true });
  const liste = Object.values(jours).sort((a, b) => a.iso.localeCompare(b.iso));
  for (const J of liste) for (const x of J.items) {
    if (!x.s) continue;
    const i = info(x.s), duJour = i.lignes.filter(y => y.iso === J.iso).map(y => y.l.ville).filter(Boolean);
    if (J.src !== 'pdt') x.ville = sansDoublon(duJour.length ? duJour : i.villes).join(' / ');
    const deja = i.dates.find(d => d.iso === J.iso);
    if (!deja) i.dates.push({ iso: J.iso, jour: J.jour, src: J.src, ville: x.ville, ecrits: [x.ecrit], J, sur: !!x.sur });
    else { deja.sur = deja.sur || !!x.sur; if (!deja.ecrits.includes(x.ecrit)) deja.ecrits.push(x.ecrit); if (x.ville && !deja.ville.split(' / ').includes(x.ville)) deja.ville += (deja.ville ? ' / ' : '') + x.ville; }
  }
  for (const s of S.all) {
    const k = String(s.tourKey || ''), i = infos[s.id];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || (i && i.dates.some(d => (k.startsWith('0000') ? d.iso.slice(5) === k.slice(5) : d.iso === k)))) continue;
    if ((i && i.dates.length) || tourDate(k)) info(s).colonne = tourLabel(s);
  }
  return { pdt: !!lignes, infos, jours: liste, perdus };
}
let CALC = {};
function tournage() {
  const pdt = pdtEnPlace(), days = S.fds && S.fds.days;
  if (CALC.all !== S.all || CALC.days !== days || CALC.pdt !== pdt) CALC = { all: S.all, days, pdt, r: calculer(pdt ? pdt.lignes : null) };
  return CALC.r;
}
const SANS_INFO = { dates: [], villes: [], lignes: [], absentes: [], remplacees: [], colonne: '' };
const infoTour = s => tournage().infos[s.id] || SANS_INFO;
// date courte d'une séquence (listes, recherche) : la première à venir, sinon la dernière ; le texte de la colonne si ce n'est pas une date
function tourCourt(s) {
  const D = infoTour(s).dates, auj = todayISO(), d = D.find(x => x.iso >= auj) || D[D.length - 1];
  return d ? jourCourt(d.iso) + (D.length > 1 ? ' +' + (D.length - 1) : '') + (douteuse(s, d) ? ' (à vérifier)' : '') : s.tour ? tourLabel(s) : '';
}
// dates d'une séquence pour les filtres : jours, ou texte de la colonne s'il ne se lit pas comme une date
const tourCles = s => { const D = infoTour(s).dates; return D.length ? D.map(d => d.iso) : s.tour ? ['~' + P.fold(s.tour)] : []; };
function tourGroups() {
  const map = {};
  for (const s of S.seqs) for (const k of tourCles(s)) (map[k] || (map[k] = { key: k, label: k[0] === '~' ? tourLabel(s) : jourCourt(k), raw: s.tour, seqs: [] })).seqs.push(s);
  return Object.values(map).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ---------- villes de tournage (version 22) : vue « Par lieu tournage » de Décors, filtre du tableau ----------
// Celles que le PDT écrit pour une séquence, et rien d'autre. « Grenoble » et « GRENOBLE » n'en font qu'une, au nom écrit le premier.
const clesVille = s => sansDoublon(infoTour(s).villes.map(normKey).filter(Boolean));
const villesConnues = () => S.all.some(s => clesVille(s).length);
/**
 * @returns {Array<{key, name, seqs, n}>} une entrée par ville, celle qui a le plus de séquences d'abord. Une séquence tournée dans deux villes est
 *   dans les deux ; à la fin, celles dont le PDT n'écrit pas la ville (key '').
 */
function villesTournage(list) {
  const map = {}, ranger = (key, name, s) => (map[key] || (map[key] = { key, name, seqs: [] })).seqs.push(s);
  for (const s of list) {
    const K = clesVille(s); if (!K.length) ranger('', 'Ville non renseignée', s);
    K.forEach(k => ranger(k, infoTour(s).villes.find(v => normKey(v) === k).trim(), s));
  }
  return Object.values(map).map(v => Object.assign(v, { n: v.seqs.length })).sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.n - a.n || a.name.localeCompare(b.name, 'fr'));
}

// Filtre « Ville de tournage » du tableau. S.villeTour : une clé, « _none » pour les séquences sans ville ; il tombe si le nouveau PDT n'a plus
// cette ville. Comme les autres menus, il ne propose que ce qui reste après la région et le lieu, et le menu des décors se limite à la ville choisie.
const dansVille = (s, choix) => { const K = clesVille(s); return choix === '_none' ? !K.length : K.includes(choix); };
const decorsDeVille = L => L.filter(d => d.name !== '(sans décor)' && (!S.villeTour || d.seqs.some(s => dansVille(s, S.villeTour))));
/** La ville choisie ({key, name}), ou null. */
function villeTourChoisie() {
  const v = (S.villeTour && villesConnues() && villesTournage(S.all).find(x => lieuVal(x) === S.villeTour)) || null;
  if (!v) S.villeTour = '';
  return v;
}
function menuVilleTour(rows, choisie) {
  if (!choisie && villesTournage(S.seqs).length < 2) return '';   // pas de PDT, ou une seule ville : rien à trier
  const V = villesTournage(rows); if (choisie && !V.some(v => v.key === choisie.key)) V.push({ key: choisie.key, name: choisie.name, n: 0 });
  return `<label class="fl"><span class="smonly">Ville de tournage</span><select class="sel" id="fVilleTour" aria-label="Filtrer par ville de tournage">${optionsLieu('Toutes les villes de tournage', V, lieuVal, S.villeTour)}</select></label>`;
}
function choisirVilleTour(v) {
  S.villeTour = v;
  if (v && S.decorFilter && !S.all.some(s => s.dk === S.decorFilter && dansVille(s, v))) { S.decorFilter = ''; S.subFilter = null; }   // ce décor n'y est pas tourné
  render();
}

// ---------- page séquence et page décor ----------
// « lun. 18 janv. » finit déjà par un point : la phrase n'en a pas deux
const finPhrase = t => t.replace(/\.?$/, '.');
const adresseJour = J => (J.fds.length ? 'fds-' + J.fds[0].key : '');
// lignes du contexte d'une séquence : « GRENOBLE · ven. 15 janv. · J4 PDT » encadré, une par jour ; '' si aucune source n'en parle
function tournageSeqHTML(s) {
  const T = tournage(), i = infoTour(s), P0 = pdtEnPlace(), nom = P0 ? 'Le PDT ' + WEB.nomV(P0.version) : 'Le PDT';
  const jours = i.dates.map(d => {
    const quand = esc(jourCourt(d.iso)) + (d.jour ? ' · ' + esc(d.jour) : ''), h = adresseJour(d.J), autre = d.ecrits.filter(e => P.normId(e) !== s.id);
    return `<li><span class="tourb ${d.src}">${d.ville ? `<b>${esc(d.ville)}</b><span class="sep"> · </span>` : ''}<span class="nw">${h ? `<a href="#${h}">${quand}</a>` : quand} ${badge(d.src)}</span></span>${douteuse(s, d) ? ' ' + A_VERIFIER : ''}${autre.length ? ` <span class="hint">écrit ${autre.map(e => '« ' + esc(e) + ' »').join(', ')}</span>` : ''}</li>`;
  });
  if (!jours.length && s.tour) jours.push(`<li><span class="tourb dep">${esc(tourLabel(s))} ${badge('dep')}</span></li>`);
  if (!jours.length && T.pdt) jours.push('<li><span class="sansd">Sans date</span></li>');
  const notes = i.absentes.map(iso => `${nom} la prévoit ${esc(jourCourt(iso))}, mais la FDS de ce jour ne la cite pas.`)
    .concat(i.remplacees.map(iso => `${nom} la prévoyait ${finPhrase(esc(jourCourt(iso)))}`), i.colonne && jours.length ? [`La colonne ${esc(colTournage())} indique ${finPhrase(esc(i.colonne))}`] : []);
  return jours.length || notes.length ? `<ul class="tourl">${jours.join('')}</ul>${notes.map(n => `<p class="tournote">${n}</p>`).join('')}` : '';
}
const colTournage = () => (depCols().find(c => c.key === roles().tournage) || {}).name || 'DATE TOURNAGE';
// jours de tournage d'un décor : un par ligne, avec ses séquences
function tournageDecor(seqs) {
  const T = tournage(), ids = new Set(seqs.map(s => s.id));
  const jours = T.jours.map(J => ({ J, l: J.items.filter(x => x.s && ids.has(x.s.id)) })).filter(x => x.l.length);
  const sans = T.pdt ? seqs.filter(s => !infoTour(s).dates.length && !s.tour) : [];
  if (!jours.length && !sans.length) return null;
  const incertain = l => l.every(x => douteuse(x.s, x));
  return { jours: jours.map(({ J, l }) => jourCourt(J.iso) + (incertain(l) ? ' (à vérifier)' : '')), html: `<ul class="tdjours">${jours.map(({ J, l }) => {
    const villes = sansDoublon(l.map(x => x.ville).filter(Boolean)), quand = `${esc(jourCourt(J.iso))}${J.jour ? ' · ' + esc(J.jour) : ''}`, h = adresseJour(J);
    return `<li><span class="nw">${h ? `<a href="#${h}">${quand}</a>` : quand}</span> ${badge(J.src)} ${incertain(l) ? A_VERIFIER + ' ' : ''}${villes.length ? `<b>${esc(villes.join(' / '))}</b>` : ''}<span class="pils">${l.map(pilule).join('')}</span></li>`;
  }).join('')}${sans.length ? `<li><span class="sansd">Sans date</span><span class="pils">${sans.map(s => pilule({ s, ecrit: s.label })).join('')}</span></li>` : ''}</ul>` };
}

// ---------- onglet Tournage : vues « Par jour » et « Par décor » ----------
// numéro de séquence, dans la couleur INT/EXT et JOUR/NUIT comme partout dans l'app (version 24) ; en pointillés s'il n'est pas dans le dépouillement.
// La couleur du décor reste au bord des lignes de « Par décor ».
function pilule(x) {
  if (!x.s) return `<span class="pil unk" title="Pas dans le dépouillement">${esc(x.ecrit)}<span class="sr"> (pas dans le dépouillement)</span></span>`;
  return `<a class="pil ${x.s.cls}" href="#${x.s.hash}"><span class="sr">Séquence </span>${esc(x.approx ? x.ecrit + ' ≈' + x.s.label : x.s.label)}${doute(x.s, x)}</a>`;
}
const legendeNumeros = () => `<div class="dlegend"><span class="lt">Numéros</span>${[['sq-ij', 'INT · JOUR'], ['sq-in', 'INT · NUIT'], ['sq-ej', 'EXT · JOUR'], ['sq-en', 'EXT · NUIT']].map(([k, l]) => `<span><i class="fx ${k}"></i>${l}</span>`).join('')}</div>`;
const lienDecor = s => (s.decor ? `<a class="tdec" href="#${decorHash({ name: s.decor, ville: s.ville })}">${esc(s.decor)}</a>` : '<span class="tdec vide">Décor non renseigné</span>');
const villeHTML = (ville, pdt) => (ville ? `<b>${esc(ville)}</b>` : pdt ? '<span class="vide">Ville absente du PDT</span>' : '');
// lignes d'un jour : une par décor et par ville, dans l'ordre du plan ; à part (doute), les séquences dont la date est à vérifier, avec le décor du PDT
function decorsDuJour(items) {
  const m = new Map();
  for (const x of items) {
    const s = x.s, d = !!s && douteuse(s, x), k = (s ? s.dk || '-' : '?' + normKey(x.decor)) + ' | ' + normKey(x.ville) + (d ? ' | ?' + normKey(x.decor) : '');
    let g = m.get(k); if (!g) m.set(k, g = { s, decor: x.decor, ville: x.ville, sous: [], items: [], doute: d });
    if (s && s.sous && s.sk !== normKey(s.decor) && !g.sous.some(t => normKey(t) === s.sk)) g.sous.push(s.sous);
    g.items.push(x);
  }
  return [...m.values()];
}
const duFiltre = x => S.ep === '' || !!(x.s && x.s.ep === +S.ep);
function vuesTournage(v) {
  return `<nav class="tvues" aria-label="Affichage">${[['tournage', 'Par jour'], ['tournage-decor', 'Par décor'], ['fds', 'FDS']].map(([h, t]) => `<a href="#${h}"${v === h ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
}
const boutonPdt = (classe, texte) => (WEB.peut('deposerFds') ? `<button class="btn${classe ? ' ' + classe : ''}" type="button" data-act="pdtDeposer">${texte || 'Déposer un PDT'}</button>` : '');
const champPdt = () => (WEB.peut('deposerFds') ? '<input type="file" id="pdtFile" accept="application/pdf,.pdf" hidden aria-label="PDF du plan de travail">' : '');
function teteTournage(v, sans) {
  return `<h1 class="sr">Tournage</h1><div class="tbar">${vuesTournage(v)}${sans ? `<a class="tsans" href="#sans-date" data-act="sansDate">${pluriel(sans, 'séquence')} sans date</a>` : ''}<span class="tbtns">${boutonPdt()}</span></div>${champPdt()}
    ${annoncePdt()}${annonceDecales()}${S.ep !== '' ? `<p class="hint tep">${esc(epName(+S.ep).replace('Ép.', 'Épisode'))} seulement. <a href="#${v}" data-act="ep" data-val="">Voir tous les épisodes</a></p>` : ''}`;
}
// ce que l'administrateur doit savoir : un nouveau PDT attend, des numéros ne sont pas reliés ; pour tous : les FDS n'ont pas pu être relues
function annoncePdt() {
  const F = S.fds || {}, out = [];
  if (F.error) out.push(`<div class="tavis"><p><b>Les FDS n’ont pas pu être ${F.days ? 'relues' : 'lues'}.</b> ${esc(F.error)}</p><button class="btn" type="button" data-act="fdsReload">Réessayer</button></div>`);
  if (WEB.peut('deposerFds')) {
    if (PLAN.recu && PLAN.lu && !PLAN.etat) {
      const n = pdtEnPlace() ? quiBouge().length : 0;
      out.push(`<div class="tavis"><p><b>Nouveau PDT${PLAN.version ? ' ' + WEB.nomV(PLAN.version) : ''} reçu.</b> ${pdtEnPlace() ? (n ? pluriel(n, 'séquence') + (n > 1 ? ' ont' : ' a') + ' bougé.' : 'Aucune date ne change.') : 'Il n’est pas encore appliqué.'}</p><a class="btn" href="#pdt">${pdtEnPlace() ? 'Voir les changements' : 'Le relire'}</a></div>`);
    } else if (PLAN.recu && PLAN.etat) out.push(`<div class="tavis"><p><b>Un PDF du dossier PDT ne peut pas être lu.</b> ${esc(PLAN.nom)}</p><a class="btn" href="#pdt">Voir pourquoi</a></div>`);
    else {
      const L = [...new Map(nonReliees().map(l => [cleNum(l.numero), l.numero])).values()], n = L.length, noms = L.slice(0, n > 8 ? 6 : 8).map(esc);
      const dits = n > 8 ? `${noms.join(', ')} et ${n - 6} autres` : n > 1 ? noms.slice(0, -1).join(', ') + ' et ' + noms[n - 1] : noms[0];
      if (n) out.push(`<div class="tavis"><p><b>${dits} ${n > 1 ? 'ne sont' : 'n’est'} pas dans le dépouillement.</b> ${n > 1 ? 'Ces numéros viennent' : 'Ce numéro vient'} du PDT.</p><a class="btn" href="#pdt">Relier</a></div>`);
    }
  }
  return out.join('');
}
const nonReliees = () => { const p = pdtEnPlace(), U = epUnDuPdt(p ? p.lignes : []); return p ? p.lignes.filter(l => l.seq !== '-' && !seqsPdt(l, U).length) : []; };

function tableauJours(T, jours) {
  const auj = todayISO(), avecVille = T.pdt;
  const tete = ['Jour', 'Décor', 'Lieu'].concat(avecVille ? 'Ville de tournage' : [], 'Séquences');
  return `<div class="tablewrap tjw"><table class="tj${avecVille ? '' : ' sansv'}" role="table" aria-label="Jours de tournage"><thead role="rowgroup"><tr role="row">${tete.map(t => `<th scope="col" role="columnheader">${t}</th>`).join('')}</tr></thead>${jours.map(J => {
    const G = decorsDuJour(J.items.filter(duFiltre));
    const h = adresseJour(J), quand = esc(jourCourt(J.iso)), autres = J.fds.slice(1);
    const jourHTML = `<span class="jd">${h ? `<a href="#${h}">${quand}</a>` : quand}</span><span class="jb">${J.jour ? `<b>${esc(J.jour)}</b>` : ''}${J.src === 'fds' && J.fds.length > 1 ? J.fds.map(d => badge('fds', 'fds-' + d.key)).join('') : badge(J.src)}${J.iso === auj ? '<span class="chip ink">Aujourd’hui</span>' : ''}</span>${autres.length ? `<span class="hint">${pluriel(J.fds.length, 'FDS', 'FDS')} pour ce jour</span>` : ''}`;
    return `<tbody role="rowgroup"${J.iso === auj ? ' class="auj"' : ''}>${G.map((g, i) => `<tr role="row">${i ? '' : `<th scope="rowgroup" role="rowheader" rowspan="${G.length}">${jourHTML}</th>`}
      <td role="cell" class="cd">${g.s ? lienDecor(g.s) : `<span class="tdec vide">${esc(g.decor || 'Pas dans le dépouillement')}</span>`}${g.sous.length ? ` <span class="tsous">↳ ${g.sous.map(esc).join(', ')}</span>` : ''}${g.doute ? A_VERIFIER + (g.decor ? `<span class="hint">${esc(g.decor)} dans le PDT</span>` : '') : ''}</td>
      <td role="cell" class="cl">${g.s && g.s.ville ? `<span class="smonly">Lieu : </span>${esc(g.s.ville)}` : ''}</td>${avecVille ? `<td role="cell" class="cv">${villeHTML(g.ville, true)}</td>` : ''}
      <td role="cell" class="cs"><span class="pils">${g.items.map(pilule).join('')}</span></td></tr>`).join('')}</tbody>`;
  }).join('')}</table></div>`;
}
// séquences sans aucune date, quand un PDT est en place (sans PDT, ce serait presque tout le dépouillement)
function sansDates(T) { return T.pdt ? S.seqs.filter(s => !infoTour(s).dates.length && !s.tour) : []; }
function sansDatesHTML(T, sans) {
  const perdus = S.ep === '' ? T.perdus : [];
  if (!sans.length && !perdus.length) return '';
  const G = decorsDuJour(sans.map(s => ({ s, ecrit: s.label, decor: '', ville: '' })).concat(perdus.map(l => ({ s: null, ecrit: l.numero, decor: l.decor || '', ville: l.ville || '' }))));
  const absentes = sans.filter(s => infoTour(s).absentes.length);
  return `<section class="tsd" id="sans-date" tabindex="-1" aria-labelledby="sdT"><h2 id="sdT">Sans date</h2><ul>${G.map(g => `<li>${g.s ? lienDecor(g.s) : `<span class="tdec vide">${esc(g.decor || 'Pas dans le dépouillement')}</span>`}<span class="pils">${g.items.map(pilule).join('')}</span></li>`).join('')}</ul>${
    absentes.map(s => `<p class="tournote">Séq. ${esc(s.label)} : prévue ${infoTour(s).absentes.map(iso => esc(jourCourt(iso))).join(', ')} dans le PDT, absente de la FDS.</p>`).join('')}</section>`;
}
function aucunPdt(T) {
  if (T.pdt || PLAN.recu) return '';
  const colonne = S.all.some(s => s.tour), suite = colonne ? 'En attendant, les dates viennent des FDS et de la colonne ' + esc(colTournage()) + '.' : 'En attendant, seules les FDS donnent des dates.';
  return `<section class="panel tvide"><h2>Aucun PDT importé</h2><p>${WEB.peut('deposerFds') ? 'Dépose le PDF du plan de travail pour voir les jours et les villes de tournage.' : 'Un administrateur peut déposer le PDF du plan de travail : les jours et les villes de tournage s’affichent ici.'} ${suite}</p>${boutonPdt('primary')}</section>`;
}
function attenteFds() {
  const F = S.fds || {}, pr = F.progress;
  if (F.status !== 'loading') return '';
  return `<div class="empty"><h2>Lecture des FDS…</h2>${pr && pr.total ? `<p><b class="num">${pr.done} sur ${pr.total}</b>. Chaque FDS n’est lue qu’une fois pour toute l’équipe.</p>` : '<p>Recherche des feuilles de service dans le Drive.</p>'}</div>`;
}
function viewTournage() {
  const T = tournage(), auj = todayISO(), sans = sansDates(T);
  const jours = T.jours.filter(J => J.items.some(duFiltre)), avant = jours.filter(J => J.iso < auj), suite = jours.filter(J => J.iso >= auj);
  const passes = avant.length ? `<details class="tpasses"${suite.length ? '' : ' open'}><summary>${pluriel(avant.length, 'jour')} déjà tourné${avant.length > 1 ? 's' : ''}</summary><ul>${avant.map(J => {
    const h = adresseJour(J), quand = (J.jour ? esc(J.jour) + ', ' : '') + esc(jourCourt(J.iso)), G = decorsDuJour(J.items.filter(duFiltre));
    return `<li>${h ? `<a href="#${h}">${quand}</a>` : quand} : ${sansDoublon(G.map(g => (g.s ? lienDecor(g.s) : esc(g.decor || g.items[0].ecrit)) + (g.doute ? ' (à vérifier)' : ''))).join(', ')}</li>`;
  }).join('')}</ul></details>` : '';
  const rien = !jours.length && T.pdt && S.ep !== '' ? '<div class="empty"><h2>Aucun jour pour cet épisode</h2><p>Le PDT et les FDS ne citent aucune de ses séquences.</p></div>' : '';
  return teteTournage('tournage', sans.length) + (T.pdt || jours.length ? '' : attenteFds()) + aucunPdt(T) + passes + (suite.length ? tableauJours(T, suite) : '') + rien + sansDatesHTML(T, sans) + (jours.length || sans.length ? legendeNumeros() : '');
}
function viewTournageDecor() {
  const T = tournage(), auj = todayISO(), sans = sansDates(T);
  const D = decorStats().filter(d => d.name !== '(sans décor)').map(d => {
    const dates = {}; let nu = 0;
    d.seqs.forEach(s => { const i = infoTour(s); if (!i.dates.length && !s.tour) nu++; i.dates.forEach(x => { const d = dates[x.iso] = dates[x.iso] || { src: x.src, J: x.J, doute: true }; d.doute = d.doute && douteuse(s, x); }); });
    const isos = Object.keys(dates).sort(), villes = sansDoublon([].concat(...d.seqs.map(s => infoTour(s).villes)));
    return { d, dates, isos, nu: T.pdt ? nu : 0, villes };
  }).filter(x => x.isos.length || x.nu);
  const cle = x => (x.isos.find(i => i >= auj) ? x.isos[0] : '9999');
  const passes = D.filter(x => x.isos.length && !x.nu && x.isos.every(i => i < auj)), suite = D.filter(x => !passes.includes(x)).sort((a, b) => cle(a).localeCompare(cle(b)) || a.d.name.localeCompare(b.d.name, 'fr'));
  const quand = (x, iso) => { const h = adresseJour(x.dates[iso].J), t = esc(jourCourt(iso)); return `<span class="nw">${h ? `<a href="#${h}">${t}</a>` : t} ${badge(x.dates[iso].src)}${x.dates[iso].doute ? ' ' + A_VERIFIER : ''}</span>`; };
  const premierSans = suite.find(x => x.nu);
  const lignes = suite.map(x => {
    const c = roles().decor ? (x.d.seqs.find(s => s.colors && s.colors[roles().decor]) || { colors: {} }).colors[roles().decor] : null, manque = x.nu ? `<span class="sansd">${x.isos.length ? pluriel(x.nu, 'séquence') + ' sans date' : 'Sans date'}</span>` : '';
    return `<tr role="row"${x === premierSans ? ' id="sans-date" tabindex="-1"' : ''}${c ? ` style="--dc:${esc(c)}"` : ''}><th scope="row" role="rowheader" class="cd"><a class="tdec" href="#${decorHash(x.d)}">${esc(x.d.name)}</a></th>
      <td role="cell" class="cl">${x.d.ville ? `<span class="smonly">Lieu : </span>${esc(x.d.ville)}` : ''}</td>${T.pdt ? `<td role="cell" class="cv">${villeHTML(x.villes.join(' / '), true)}</td>` : ''}
      <td role="cell" class="cp">${x.isos.length ? `<span class="smonly">Premier jour : </span><b>${quand(x, x.isos[0])}</b>` : manque}</td>
      <td role="cell" class="ca">${(x.isos.length > 1 ? '<span class="smonly">Autres jours : </span>' : '') + x.isos.slice(1).map(i => quand(x, i)).join(' ') + (x.isos.length && manque ? ' ' + manque : '')}</td>
      <td role="cell" class="cs"><span class="pils">${x.d.seqs.map(s => pilule({ s, ecrit: s.label })).join('')}</span></td></tr>`;
  }).join('');
  const tete = ['Décor', 'Lieu'].concat(T.pdt ? 'Ville de tournage' : [], 'Premier jour', 'Autres jours', 'Séquences');
  return teteTournage('tournage-decor', sans.length) + (T.pdt || D.length ? '' : attenteFds()) + aucunPdt(T)
    + (suite.length ? `<div class="tablewrap tjw"><table class="tj td" role="table" aria-label="Décors à tourner"><thead role="rowgroup"><tr role="row">${tete.map(t => `<th scope="col" role="columnheader">${t}</th>`).join('')}</tr></thead><tbody role="rowgroup">${lignes}</tbody></table></div>` : '')
    + (passes.length ? `<details class="tpasses"${suite.length ? '' : ' open'}><summary>${pluriel(passes.length, 'décor')} déjà tourné${passes.length > 1 ? 's' : ''}</summary><ul>${passes.map(x => `<li><a href="#${decorHash(x.d)}">${esc(x.d.name)}</a> : ${x.isos.map(i => esc(jourCourt(i)) + (x.dates[i].doute ? ' (à vérifier)' : '')).join(', ')}</li>`).join('')}</ul></details>` : '') + (D.length ? legendeNumeros() : '');
}

// ---------- onglet Tournage : vue « FDS » ----------
function viewFDS() {
  const F = S.fds || {}, today = todayISO();
  let h = `<h1 class="sr">Feuilles de service</h1><div class="tbar">${vuesTournage('fds')}<span class="tbtns"><button class="btn" type="button" data-act="fdsReload"${F.relit ? ' disabled' : ''}>${F.relit ? 'Lecture…' : 'Actualiser'}</button>${WEB.fdsBtns()}</span></div>${WEB.fdsInfo()}${annoncePdt()}${annonceDecales()}`;
  if (!F.days) return h + attenteFds();
  if (!F.days.length) return h + '<div class="empty"><h2>Aucune FDS</h2><p>Dépose les feuilles de service (PDF) dans le dossier FDS du Drive : elles apparaissent ici toutes seules.</p></div>';
  const groupe = (titre, l) => (l.length ? `<h2 class="label tgr">${titre}</h2><div class="days">${l.map(d => dayCard(d, today)).join('')}</div>` : '');
  const now = F.days.filter(d => d.date === today), next = F.days.filter(d => d.date && d.date > today), past = F.days.filter(d => d.date && d.date < today).reverse();
  h += groupe('Aujourd’hui', now) + groupe('À venir', next);
  if (past.length) h += `<details class="tpasses cartes"${now.length || next.length ? '' : ' open'}><summary>Jours passés · ${past.length}</summary><div class="days">${past.map(d => dayCard(d, today)).join('')}</div></details>`;
  h += groupe('Date non reconnue', F.days.filter(d => !d.date));
  if (F.failed && F.failed.length) h += `<p class="log err" style="margin-top:14px">Illisible : ${F.failed.map(r => esc(r.file.name)).join(', ')}. Vérifie que le PDF vient du logiciel (pas un scan), puis dépose-le à nouveau.</p>`;
  return h;
}
// ce que la FDS écrit à la place d'un numéro, et ce que l'app en a lu
function fdsAVerifier(day) {
  const V = (day.kind === 'fds' && day.fds.aVerifier) || [], L = itemsDu(day), inconnus = L.filter(it => !it.s).map(it => it.tok), decales = L.filter(it => it.s && it.s.decale);
  const l = V.map(v => (v.lu ? `« ${esc(v.ecrit)} » est lu comme la séquence ${esc(v.lu)}.` : `« ${esc(v.ecrit)} » n’est pas lu comme un numéro.`)).concat(inconnus.length ? [`Pas dans le dépouillement : ${inconnus.map(esc).join(', ')}.`] : [],
    decales.length ? [`Numéro${decales.length > 1 ? 's' : ''} à vérifier : ${decales.map(it => esc(it.tok)).join(', ')}. Sous ${decales.length > 1 ? 'ces numéros' : 'ce numéro'}, ${nomRefs(decales.map(it => it.s.decale))} n’a pas la même séquence que le dépouillement : les besoins déco affichés ici sont peut-être ceux d’une autre.`] : []);
  return l.length ? `<div class="ecartbox"><b>À vérifier dans cette FDS</b>${l.map(t => `<span>${t}</span>`).join('')}${decales.length ? lienNumeros(' small') : ''}</div>` : '';
}

// ---------- PDT : dépôt, lecture, relecture par un administrateur ----------
// Un PDT ne remplace celui en place qu'après « Appliquer ». L'app lit le PDF une fois, garde la lecture sur le Drive, et montre d'abord
// ce qui est à vérifier, puis ce qui bouge. etat : '' | lecture | version | envoi | image | illisible | erreur
const planNeuf = o => Object.assign({ etat: '', nom: '', page: 0, pages: 0, err: '', version: '', recu: null, lu: null, octets: null, choix: {}, autre: {}, busy: '' }, o);
let PLAN = planNeuf();
const TEXTE_VERSION = v => (v ? ' ' + WEB.nomV(v) : '');
const cleNum = t => P.fold(String(t || '')).toUpperCase().replace(/\s+/g, '');
WEB.oublierPdt = () => { PLAN = planNeuf(); };

const etatLu = lu => (lu.sansTexte ? 'image' : !lu.lignes.length || !lu.jours.length ? 'illisible' : '');
async function lirePdt(u8, plan) {
  await loadPdfOnly();
  const lignes = await P.pdfToLines(window.pdfjsLib, u8, (p, n) => {
    if (plan.stop) throw new Error('arrêté');
    plan.page = p; plan.pages = n; const b = document.getElementById('pdtPage'), pr = document.getElementById('pdtProg');
    if (b) b.textContent = `page ${p} sur ${n}`; if (pr) { pr.max = n; pr.value = p; }
  }, { morceaux: true });
  if (plan.stop) throw new Error('arrêté');
  return Object.assign(window.PDT.parsePDT(lignes), { sansTexte: !lignes.lines.length });
}
// PDF du dossier PDT plus récent que le PDT en place, et que personne n'a choisi de laisser de côté
function pdtCandidat() {
  const r = S.srv && S.srv.pdtRecus && S.srv.pdtRecus(), p = pdtEnPlace(), cle = f => f.id + '-' + f.maj;
  if (!r) return null;
  const maj = p && p.cle ? +p.cle.split('-').pop() || 0 : 0;
  return (r.files || []).filter(f => +f.maj > maj && !(p && p.cle === cle(f)) && !(r.laisses || []).includes(cle(f))).sort((a, b) => b.maj - a.maj)[0] || null;
}
const memePdf = (a, b) => !!(a && b && a.id === b.id && String(a.maj) === String(b.maj));
async function voirPdt() {
  if (!WEB.peut('deposerFds') || PLAN.busy || ['lecture', 'version', 'envoi'].includes(PLAN.etat)) return;
  const f = pdtCandidat();
  if (memePdf(f, PLAN.recu) || (!f && !PLAN.recu)) return;
  const plan = planNeuf(f ? { recu: f, nom: f.name, version: WEB.versionDuNom(f.name, true) } : {});
  if (f) {
    try {
      plan.lu = await S.srv.pdtLu(f);
      if (!plan.lu) { plan.lu = await lirePdt(octets(await S.srv.pdtPdf(f)), plan); S.srv.garderPdtLu(f, plan.lu); }
      plan.etat = etatLu(plan.lu);
    } catch (e) { plan.etat = 'erreur'; plan.err = (e && e.message) || String(e); }
  }
  if (PLAN.busy || ['lecture', 'version', 'envoi'].includes(PLAN.etat)) return;   // un dépôt a commencé entre-temps
  PLAN = plan; dessinerDates();
}
async function deposerPdt(file) {
  if (PLAN.stopper) PLAN.stopper();
  const plan = PLAN = planNeuf({ etat: 'lecture', nom: file.name, version: WEB.versionDuNom(file.name, true) });
  plan.stopper = () => { plan.stop = true; };
  const finir = (etat, err) => { if (PLAN === plan) { plan.etat = etat; plan.err = err || ''; render(); } };
  go('pdt');
  if (!/\.pdf$/i.test(file.name)) return finir('erreur', 'Seul un PDF peut être déposé.');
  if (file.size > 15 * 1024 * 1024) return finir('erreur', 'Ce PDF dépasse 15 Mo.');
  try {
    plan.octets = await file.arrayBuffer();
    plan.lu = await lirePdt(new Uint8Array(plan.octets.slice(0)), plan);
  } catch (e) { return plan.stop ? undefined : finir('erreur', 'Le fichier est peut-être abîmé ou protégé par un mot de passe.'); }
  if (etatLu(plan.lu)) return finir(etatLu(plan.lu));
  if (!plan.version) return finir('version');
  return envoyerPdt(plan);
}
async function envoyerPdt(plan) {
  plan.etat = 'envoi'; plan.err = ''; render();
  try {
    plan.recu = await S.srv.deposerPdt(plan.nom, WEB.enBase64(plan.octets));
    S.srv.garderPdtLu(plan.recu, plan.lu);
    plan.octets = null; plan.etat = '';
  } catch (e) { plan.etat = 'erreur'; plan.err = (e && e.message) || String(e); }
  if (PLAN === plan) render();
}
WEB.pdtSaisie = () => Object.keys(PLAN.choix).length + Object.keys(PLAN.autre).length > 0;
// séquence choisie pour un numéro du PDT, qui n'est plus dans le dépouillement (supprimée, renumérotée) : le numéro est de nouveau à relier
const lienPerdu = l => !!l.seq && l.seq !== '-' && !String(l.seq).split(',').some(seqNumero);
// lien d'une ligne avec le dépouillement : choix fait sur cet écran, même numéro, choix fait pour ce numéro au PDT d'avant, sinon numéro de
// l'épisode 1 (U : epUnDuPdt) ; '' = à relier
function lienPdt(l, U) {
  const k = cleNum(l.numero), p = pdtEnPlace();
  if (PLAN.choix[k] != null) return PLAN.choix[k];
  if (!PLAN.lu && l.seq && !lienPerdu(l)) return l.seq;
  const s = seqNumero(l.numero); if (s) return s.id;
  const a = PLAN.lu && p ? p.lignes.find(x => x.seq && cleNum(x.numero) === k) : null;
  if (a && (a.seq === '-' || seqsPdt(a, {}).length)) return a.seq;
  const u = U[P.normId(l.numero)];
  return u && !u.doute ? u.s.id : '';
}
function lignesPdt() {
  const p = pdtEnPlace();
  const l = PLAN.lu ? PLAN.lu.lignes.map(x => ({ date: jmaDe(x.date), jour: x.jour, ville: x.ville, numero: x.numero, decor: x.decor, pages: x.pages, note: x.note })) : p ? p.lignes : [];
  const U = epUnDuPdt(l);
  return l.map(x => { const seq = lienPdt(x, U); return Object.assign({}, x, { seq }, !seq && x.seq ? { perdu: x.seq } : {}); });
}
// dates d'une séquence en une phrase courte, pour comparer deux PDT : « ven. 15 janv. · GRENOBLE » ; le numéro du PDT devant s'il n'est pas le sien
function datesTexte(i, s) {
  if (!i || !i.dates.length) return ['Sans date'];
  const lettres = i.dates.some(d => d.ecrits.some(e => P.normId(e) !== s.id && sansCent(e) !== s.id));
  return i.dates.map(d => (lettres && d.src === 'pdt' ? d.ecrits.join(', ') + ' : ' : '') + jourCourt(d.iso) + (d.ville ? ' · ' + d.ville : ''));
}
function quiBouge() {
  const lignes = lignesPdt(), cle = JSON.stringify(lignes.map(l => [l.seq, l.date, l.ville, l.numero])), T = tournage();
  if (PLAN.bouge && PLAN.bouge.cle === cle && PLAN.bouge.T === T) return PLAN.bouge.l;
  const apres = calculer(lignes).infos, l = [];
  for (const s of S.all) { const a = datesTexte(T.infos[s.id], s), b = datesTexte(apres[s.id], s); if (a.join() !== b.join()) l.push({ s, a, b, iso: ((apres[s.id] || SANS_INFO).dates[0] || { iso: '9999' }).iso }); }
  PLAN.bouge = { cle, T, l: l.sort((x, y) => x.iso.localeCompare(y.iso)) };
  return PLAN.bouge.l;
}
// ce que le lecteur n'a pas pu tenir pour sûr, et les séquences au numéro décalé : [titre, détail, suite]
function alertesPdt() {
  const D = iso => esc(jourCourt(iso)), quand = a => (a.date ? D(a.date) : esc(a.jour)), out = [];
  const dec = PLAN.lu ? decalesDuPdt(lignesPdt()) : [], n = dec.length;
  if (n) {
    const L = dec.map(({ s, decor }) => `${esc(s.label)} : ${esc(decor)} dans ce PDT, ${esc(nomDecor(s))} dans le dépouillement`), dates = `${n > 1 ? 'Leurs dates seront marquées' : 'Sa date sera marquée'} « à vérifier ».`;
    out.push([`${pluriel(n, 'séquence')} ${n > 1 ? 'n’ont' : 'n’a'} pas le même décor dans ce PDT et dans le dépouillement`, (n > 4 ? '' : L.join('<br>') + '<br>') + dates,
      lienNumeros() + (n > 4 ? `<details class="avscenes"><summary>Voir les ${n} séquences</summary><p class="pfich">${L.join('<br>')}</p></details>` : '')]);
  }
  for (const a of (PLAN.lu && PLAN.lu.alertes) || []) {
    if (a.type === 'pages') out.push([`${quand(a)} : ${a.moins ? 'il manque peut-être une séquence' : 'les pages ne tombent pas juste'}`, `${esc(a.annonce)} pages annoncées, ${esc(a.lu)} lues.`]);
    else if (a.type === 'saut') out.push([a.de === a.a ? `Le jour ${a.de} manque dans ce PDF` : `Les jours ${a.de} à ${a.a} manquent dans ce PDF`, 'Leurs séquences sont sans date si aucune FDS ne les donne.']);
    else if (a.type === 'debut') out.push([`Ce PDT commence au jour ${a.n}`, a.n === 2 ? 'Le jour 1 ne vient plus que des FDS.' : `Les jours 1 à ${a.n - 1} ne viennent plus que des FDS.`]);
    else if (a.type === 'date') out.push([`${esc(a.jour)} : la date n’est pas lisible`, esc(a.texte)]);
    else if (a.type === 'semaine') out.push([`${esc(a.jour)} : le jour de la semaine ne va pas avec la date`, esc(a.texte)]);
    else if (a.type === 'sansDate') out.push([`${pluriel(a.n, 'séquence')} sans date dans ce PDT`, PLAN.lu.lignes.filter(l => !l.date).slice(0, 40).map(l => esc(l.numero)).join(', ')]);
    else if (a.type === 'villes') out.push(['Aucune colonne de villes trouvée dans ce PDT', 'Les villes de tournage ne s’afficheront pas.']);
  }
  return out;
}
function choixLien(num, v, i, lieSeul) {
  const k = cleNum(num), id = 'pdtL' + i;
  if (PLAN.autre[k] != null) return `<form class="plien" data-pdtnum="${esc(k)}"><label for="${id}">Séquence</label><input id="${id}" value="${esc(PLAN.autre[k])}" placeholder="Ex. 431A, 431B" autocomplete="off"${PLAN.errLien === k ? ` aria-invalid="true" aria-describedby="${id}e"` : ''}><button class="btn" type="submit">Relier</button>${PLAN.errLien === k ? `<span class="log err" id="${id}e" role="alert">Aucune séquence du dépouillement ne porte ce numéro.</span>` : ''}</form>`;
  const n = [num].concat(epUnEn100() ? sansCent(num) : []).map(t => P.leadNum(P.normId(t))), proches = S.all.filter(s => n.includes(P.leadNum(s.id))).slice(0, 40), choisi = v && v !== '-' && !proches.some(s => s.id === v) ? v : '';
  return `<label class="plien" for="${id}">Relier à <select class="sel" id="${id}" data-pdtnum="${esc(k)}">${lieSeul ? '' : '<option value="">Choisir une séquence</option>'}${choisi ? `<option value="${esc(choisi)}" selected>Séquence ${esc(choisi)}</option>` : ''}${proches.map(s => `<option value="${esc(s.id)}"${v === s.id ? ' selected' : ''}>Séquence ${esc(s.label)}${s.decor ? ' · ' + esc(s.decor.slice(0, 40)) : ''}</option>`).join('')}<option value="+">Autre séquence…</option><option value="-"${v === '-' ? ' selected' : ''}>Laisser de côté</option></select></label>`;
}
// numéros du PDT absents du dépouillement : à relier (ouverts), reliés au PDT d'avant (faits), ou séquences de l'épisode 1 (un)
function relierHTML() {
  const vus = {}, L = [], lignes = lignesPdt(), U = epUnDuPdt(lignes);
  lignes.forEach(l => {
    if (seqNumero(l.numero)) return;
    const k = cleNum(l.numero), u = U[P.normId(l.numero)];
    if (!vus[k]) L.push(vus[k] = { num: l.numero, seq: l.seq, l: [], u, perdu: l.perdu || '', un: !!u && !u.doute && l.seq === u.s.id, fait: !!l.seq && PLAN.choix[k] == null });   // lien perdu : seq est vide, donc « à relier »
    vus[k].l.push(l);
  });
  const titre = x => (x.un ? `« ${esc(x.num)} » est la séquence ${esc(x.u.s.label)}` : x.u && x.u.doute ? `« ${esc(x.num)} » n’a pas le même décor que la séquence ${esc(x.u.s.label)}` : `« ${esc(x.num)} » n’existe pas dans le dépouillement`);
  const ecrit = x => sansDoublon(x.l.map(l => [l.date ? jourCourt(isoDe(l.date)) : 'sans date', l.ville, l.decor].filter(Boolean).map(esc).join(' · '))).join('<br>');
  const autre = x => (x.u && x.u.doute ? `<br>Séquence ${esc(x.u.s.label)} dans le dépouillement : ${esc([x.u.s.decor, x.u.s.sous].filter(Boolean).join(', '))}` : '');
  const ancien = x => (cleNum(x.perdu) === cleNum(x.num) ? 'Cette séquence était dans le dépouillement quand le PDT a été appliqué. Elle n’y est plus : supprimée, ou renumérotée.' : `Ancien lien : séquence ${esc(x.perdu)}, qui n’est plus dans le dépouillement.`);
  const bloc = (x, i) => `<li class="pver"><div><b>${titre(x)}</b><span>${ecrit(x)}${autre(x)}${x.perdu ? `<br>${ancien(x)}` : ''}</span></div>${choixLien(x.num, x.seq, i, x.un)}</li>`;
  const un = L.filter(x => x.un), autres = L.filter(x => !x.un);
  return { ouverts: autres.filter(x => !x.fait).map(bloc), faits: autres.filter(x => x.fait).map((x, i) => bloc(x, 'f' + i)), un: un.map((x, i) => bloc(x, 'u' + i)), unTitre: un.length ? titreEpUn(un) : '', reste: L.filter(x => !x.seq).length };
}
// « 48 numéros de l'épisode 1 reliés : 101 à 154 dans le PDT = 1 à 54 dans le dépouillement »
function titreEpUn(un) {
  const n = un.map(x => P.leadNum(x.u.s.id)), de = Math.min(...n), a = Math.max(...n), suite = d => (de === a ? d + de : `${d + de} à ${d + a}`);
  return `${pluriel(un.length, 'numéro')} de l’épisode 1 relié${un.length > 1 ? 's' : ''} : ${suite(100)} dans le PDT = ${suite(0)} dans le dépouillement`;
}
const lienPdf = f => (f && f.url ? `<a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener">Ouvrir le PDF</a>` : '');
const panneauPdt = (titre, corps) => `<p class="pretour"><a href="#tournage">‹ Tournage</a></p>${champPdt()}<section class="panel tvide" aria-live="polite"><h1>${titre}</h1>${corps}</section>`;
function viewPdt() {
  const p = pdtEnPlace(), reste = p ? ` Le PDT${TEXTE_VERSION(p.version)} reste en place.` : '';
  if (!WEB.peut('deposerFds')) return panneauPdt('Réservé aux administrateurs', '<p>Seul un administrateur dépose et applique un plan de travail.</p>');
  const cote = PLAN.recu ? `<button class="btn" type="button" data-act="pdtGarder"${PLAN.busy ? ' disabled' : ''}>${p ? 'Garder la ' + WEB.nomV(p.version) : 'Laisser ce PDF de côté'}</button>` : '';
  if (PLAN.etat === 'lecture') return panneauPdt('Lecture du PDT', `<p>${esc(PLAN.nom)}, <span id="pdtPage">${PLAN.pages ? `page ${PLAN.page} sur ${PLAN.pages}` : 'ouverture du fichier'}</span></p><progress id="pdtProg" aria-label="Lecture du PDT"${PLAN.pages ? ` max="${PLAN.pages}" value="${PLAN.page}"` : ''}></progress><button class="btn" type="button" data-act="pdtStop">Annuler</button>`);
  if (PLAN.etat === 'envoi') return panneauPdt('Envoi du PDT', `<p>${esc(PLAN.nom)} est rangé dans le dossier PDT du Drive.</p><progress aria-label="Envoi du PDT"></progress>`);
  if (PLAN.etat === 'version') return panneauPdt('Quelle est la version de ce PDT ?', `<p>Le nom du fichier, « ${esc(PLAN.nom)} », ne l’indique pas.</p>${formVersion('Continuer')}<button class="btn" type="button" data-act="pdtStop">Annuler</button>`);
  if (PLAN.etat === 'image') return panneauPdt('Ce PDF ne peut pas être lu', `<p>C’est une image, sans texte. Demande le PDF exporté du logiciel de planning, pas un scan, puis dépose-le.${reste}</p><div class="row">${boutonPdt('primary', 'Déposer un autre PDF')}${cote}</div>`);
  if (PLAN.etat === 'illisible') return panneauPdt('Ce PDT n’est pas lu', `<p>L’app attend la date de chaque jour sous ses séquences (« END OF DAY 12 » ou « FIN DU JOUR 12 »).${reste}</p><div class="row">${boutonPdt('primary', 'Déposer un autre PDF')}${lienPdf(PLAN.recu)}${cote}</div>`);
  if (PLAN.etat === 'erreur') return panneauPdt('Le PDT n’a pas été importé', `<p>${esc(PLAN.nom)} : ${esc(PLAN.err)}${reste}</p><div class="row">${PLAN.octets && PLAN.lu ? '<button class="btn primary" type="button" data-act="pdtRenvoyer">Réessayer</button>' : ''}${boutonPdt(PLAN.octets && PLAN.lu ? '' : 'primary', 'Déposer un autre PDF')}${cote}</div>`);
  if (!PLAN.lu && !p) return panneauPdt('Aucun PDT importé', `<p>Dépose le PDF du plan de travail pour voir les jours et les villes de tournage.</p>${boutonPdt('primary')}`);
  return relecturePdt(p, cote);
}
const formVersion = bouton => `<form class="pversion" id="pdtVersionForm"><label for="pdtVersion">Version</label><input id="pdtVersion" value="${esc(PLAN.saisie || '')}" placeholder="3.1" autocomplete="off" maxlength="20"><button class="btn primary" type="submit">${bouton}</button></form>`;
function relecturePdt(p, cote) {
  const neuf = !!PLAN.lu, R = relierHTML(), A = alertesPdt(), nouveaux = Object.keys(PLAN.choix).length, manqueVersion = neuf && !PLAN.version;
  const f = neuf ? PLAN.recu : ((S.srv.pdtRecus() || {}).files || []).find(x => p.cle === x.id + '-' + x.maj);
  const points = (manqueVersion ? 1 : 0) + R.reste + A.length;
  const recu = neuf && f ? new Date(f.updated) : null;
  const boutons = neuf ? `${cote}<button class="btn primary" type="button" data-act="pdtAppliquer"${PLAN.busy || manqueVersion ? ' disabled' : ''}>${PLAN.busy === 'appliquer' ? 'Application…' : 'Appliquer'}</button>`
    : `${boutonPdt()}${nouveaux ? `<button class="btn primary" type="button" data-act="pdtAppliquer"${PLAN.busy ? ' disabled' : ''}>${PLAN.busy ? 'Enregistrement…' : 'Enregistrer les liens'}</button>` : ''}`;
  let h = `<p class="pretour"><a href="#tournage">‹ Tournage</a></p>${champPdt()}<div class="view-title"><h1>PDT${TEXTE_VERSION(neuf ? PLAN.version : p.version)}</h1><span class="vtbtns">${boutons}</span></div>
    <p class="pfich">${neuf ? `${esc(PLAN.nom)}${recu && !isNaN(recu) ? `, reçu le ${recu.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${recu.toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' })}` : ''}. Rien ne change tant qu’il n’est pas appliqué.` : `En place : ${esc(p.fichier)}.`}</p>
    ${PLAN.err ? `<p class="log err" role="alert">${esc(PLAN.err)}</p>` : ''}`;
  if (manqueVersion || R.ouverts.length || A.length) h += `<h2 class="ph${points ? ' av' : ''}">À vérifier${points ? ' · ' + pluriel(points, 'point') : ''}</h2><ul class="panel pvers">${manqueVersion ? `<li class="pver"><div><b>La version n’est pas dans le nom du fichier</b><span>Elle s’affiche en haut de l’app.</span></div>${formVersion('Valider')}</li>` : ''}${R.ouverts.join('')}${A.map(([t, d, suite]) => `<li class="pver"><div><b>${t}</b><span>${d}</span></div>${suite == null ? lienPdf(f) : suite}</li>`).join('')}</ul>`;
  else if (!neuf) h += '<div class="empty"><h2>Tout est relié</h2><p>Chaque numéro de ce PDT est relié au dépouillement, ou laissé de côté.</p></div>';
  if (R.un.length) h += `<details class="tpasses"><summary>${R.unTitre}</summary><ul class="pvers">${R.un.join('')}</ul></details>`;
  if (R.faits.length) h += `<details class="tpasses"><summary>${pluriel(R.faits.length, 'numéro')} relié${R.faits.length > 1 ? 's' : ''} comme dans le PDT${TEXTE_VERSION(p && p.version)}</summary><ul class="pvers">${R.faits.join('')}</ul></details>`;
  if (!neuf) return h;
  const T = calculer(lignesPdt());
  if (!p) {
    const js = T.jours.filter(J => J.src === 'pdt'), dans = new Set([].concat(...lignesPdt().map(l => seqsPdt(l, {}).map(s => s.id)))), hors = S.all.filter(s => !dans.has(s.id)).length;
    return h + `<h2 class="ph">Les jours de ce PDT</h2><p class="pfich">${pluriel(PLAN.lu.lignes.length, 'séquence')} sur ${pluriel(PLAN.lu.jours.length, 'jour')}${js.length ? `, du ${esc(jourCourt(js[0].iso))} au ${finPhrase(esc(jourCourt(js[js.length - 1].iso)))}` : '.'}${hors ? ` ${pluriel(hors, 'séquence')} du dépouillement n’y ${hors > 1 ? 'sont' : 'est'} pas.` : ''}</p>${tableauJours(T, js)}`;
  }
  const B = quiBouge(), G = new Map();
  B.forEach(x => { const k = x.s.dk + '|' + x.a.join() + '|' + x.b.join(); if (!G.has(k)) G.set(k, { s: x.s, a: x.a, b: x.b, l: [] }); G.get(k).l.push(x.s); });
  const ligne = l => l.map(esc).join('<br>');
  return h + `<h2 class="ph">Ce qui a bougé${B.length ? ' · ' + pluriel(B.length, 'séquence') : ''}</h2>${B.length ? `<div class="tablewrap tjw"><table class="tj td tb" role="table" aria-label="Séquences dont la date ou la ville change"><thead role="rowgroup"><tr role="row">${['Décor', 'Séquences', 'Avant', 'Après'].map(t => `<th scope="col" role="columnheader">${t}</th>`).join('')}</tr></thead><tbody role="rowgroup">${[...G.values()].map(g => {
    const c = g.s.colors && roles().decor ? g.s.colors[roles().decor] : null;
    return `<tr role="row"${c ? ` style="--dc:${esc(c)}"` : ''}><th scope="row" role="rowheader" class="cd">${lienDecor(g.s)}</th><td role="cell" class="cs"><span class="pils">${g.l.map(s => pilule({ s, ecrit: s.label })).join('')}</span></td><td role="cell" class="cav"><span class="smonly">Avant : </span>${ligne(g.a)}</td><td role="cell" class="cap"><span class="smonly">Après : </span><b>${ligne(g.b)}</b></td></tr>`;
  }).join('')}</tbody></table></div>` : '<p class="pfich">Aucune date et aucune ville ne changent.</p>'}`;
}
async function appliquerPdt() {
  const plan = PLAN, p = pdtEnPlace(), neuf = !!plan.lu, f = neuf ? plan.recu : { id: p.cle.replace(/-\d+$/, ''), maj: p.cle.split('-').pop() }, version = neuf ? plan.version : p.version;
  if (plan.busy) return;
  plan.busy = 'appliquer'; plan.err = ''; render();
  try {
    // un lien perdu, pas encore refait, est gardé tel quel : si la séquence revient dans le dépouillement, il remarche
    await S.srv.appliquerPdt(f, version, lignesPdt().map(({ perdu, ...l }) => (perdu ? Object.assign(l, { seq: perdu }) : l)));
    PLAN = planNeuf(); WEB.toast(neuf ? '✓ <b>PDT ' + WEB.nomV(version) + ' appliqué</b>. Toute l’équipe voit les nouvelles dates.' : '✓ <b>Liens enregistrés</b>');
    if (S.view === 'pdt') go('tournage'); else render();
  } catch (e) { plan.busy = ''; plan.err = (e && e.message) || String(e); render(); }
}
async function garderPdt() {
  const plan = PLAN, p = pdtEnPlace(); if (plan.busy || !plan.recu) return;
  plan.busy = 'garder'; plan.err = ''; render();
  try {
    await S.srv.garderPdt(plan.recu);
    PLAN = planNeuf(); WEB.toast(p ? 'Le PDT ' + WEB.nomV(p.version) + ' reste en place.' : 'Ce PDF est laissé de côté.');
    if (S.view === 'pdt') go('tournage'); else render();
  } catch (e) { plan.busy = ''; plan.err = (e && e.message) || String(e); render(); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act^="pdt"], [data-act="sansDate"]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'pdtDeposer') { const i = document.getElementById('pdtFile'); if (i) i.click(); }
  else if (a === 'pdtStop') { if (PLAN.stopper) PLAN.stopper(); PLAN = planNeuf(); go('tournage'); voirPdt(); }
  else if (a === 'pdtRenvoyer') envoyerPdt(PLAN);
  else if (a === 'pdtAppliquer') appliquerPdt();
  else if (a === 'pdtGarder') garderPdt();
  else if (a === 'sansDate') { e.preventDefault(); const el = document.getElementById('sans-date'); if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'pdtFile') { const f = t.files[0]; t.value = ''; if (f) deposerPdt(f); }
  else if (t.tagName === 'SELECT' && t.dataset.pdtnum != null) {
    const k = t.dataset.pdtnum;
    if (t.value === '+') { PLAN.autre[k] = ''; render(); const i = document.getElementById(t.id); if (i) i.focus(); }
    else { PLAN.choix[k] = t.value; render(); }
  }
});
document.addEventListener('input', e => { if (e.target.id === 'pdtVersion') PLAN.saisie = e.target.value; else { const f = e.target.closest('form[data-pdtnum]'); if (f) PLAN.autre[f.dataset.pdtnum] = e.target.value; } });
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'pdtVersionForm') {
    e.preventDefault(); const v = WEB.versionTapee(PLAN.saisie); if (!v) return document.getElementById('pdtVersion').focus();
    PLAN.version = v;
    // le nom du fichier rangé dans le Drive garde la version tapée
    if (PLAN.etat === 'version') { PLAN.nom = PLAN.nom.replace(/(\.pdf)?$/i, ' V' + v + '.pdf'); envoyerPdt(PLAN); } else render();
  } else if (f.dataset.pdtnum != null) {
    e.preventDefault(); const k = f.dataset.pdtnum, ids = String(PLAN.autre[k] || '').split(/[,;+]/).map(x => x.trim()).filter(Boolean).map(seqNumero);
    if (!ids.length || ids.includes(null)) { PLAN.errLien = k; render(); return; }
    PLAN.errLien = ''; delete PLAN.autre[k]; PLAN.choix[k] = ids.map(s => s.id).join(', '); render();
  }
});
