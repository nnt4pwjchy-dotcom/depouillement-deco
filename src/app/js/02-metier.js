// ---------- helpers métier ----------
function foldMap(str) {
  // texte replié (sans accents, minuscules) + correspondance index replié -> index original
  let out = '', map = [];
  for (let i = 0; i < str.length; i++) {
    const f = P.fold(str[i]);
    for (let k = 0; k < f.length; k++) { out += f[k]; map.push(i); }
  }
  map.push(str.length);
  return { out, map };
}
function terms(q) {
  return P.fold(q).split(/\s+/).map(t => t.replace(/^["']|["']$/g, '')).filter(t => t.length > 0);
}
function hl(text, ts) {
  text = String(text || '');
  if (!ts.length) return esc(text);
  const { out, map } = foldMap(text);
  const ranges = [];
  for (const t of ts) { let i = 0; while ((i = out.indexOf(t, i)) !== -1) { ranges.push([map[i], map[i + t.length]]); i += t.length; } }
  if (!ranges.length) return esc(text);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push(r.slice()); }
  let h = '', p = 0;
  for (const [a, b] of merged) { h += esc(text.slice(p, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>'; p = b; }
  return h + esc(text.slice(p));
}
function snippets(text, ts, max = 2, rad = 90) {
  const { out, map } = foldMap(text);
  const hits = [];
  for (const t of ts) { let i = 0; while ((i = out.indexOf(t, i)) !== -1) { hits.push(map[i]); i += t.length; } }
  hits.sort((a, b) => a - b);
  const res = []; let lastEnd = -1;
  for (const h of hits) {
    if (h < lastEnd) continue;
    const a = Math.max(0, h - rad), b = Math.min(text.length, h + rad);
    res.push((a > 0 ? '…' : '') + hl(text.slice(a, b).replace(/\n/g, ' / '), ts) + (b < text.length ? '…' : ''));
    lastEnd = b;
    if (res.length >= max) break;
  }
  return { html: res, count: hits.length };
}
function parseEffet(v) {
  const f = P.fold(v);
  let ie = '', mo = '';
  if (/int\s*\.?\s*\/\s*ext|ext\s*\.?\s*\/\s*int/.test(f)) ie = 'INT/EXT'; else if (/\bint\b/.test(f)) ie = 'INT'; else if (/\bext\b/.test(f)) ie = 'EXT';
  if (/nuit|\bn\b/.test(f)) mo = 'NUIT'; else if (/jour|\bj\b|matin|midi|apres/.test(f)) mo = 'JOUR'; else if (/soir|crepus|aube/.test(f)) mo = /aube/.test(f) ? 'AUBE' : 'SOIR';
  return { ie, mo };
}
function stripClass(ie, mo) {
  const ext = ie === 'EXT', night = mo === 'NUIT' || mo === 'SOIR';
  if (!ie && !mo) return '';
  return ext ? (night ? 'sq-en' : 'sq-ej') : (night ? 'sq-in' : 'sq-ij');
}
// INT/EXT · JOUR/NUIT pour l'affichage : une valeur reprise du scénario (cellule EFFET vide) est marquée
function effLabel(s, sep = ' / ') {
  const scen = (s.ieSrc === 'scen' && s.ie) || (s.moSrc === 'scen' && s.mo);
  return [s.ie, s.mo].filter(Boolean).join(sep) + (scen ? ' (scénario)' : '');
}
function ecartText(s) { return (s.ecart || []).map(x => x.k + ' : dépouillement ' + x.dep + ', scénario ' + x.scen).join(' · '); }
// pastille « écart avec le scénario » (vide s'il n'y en a pas)
function ecartBadge(s, long) {
  if (!s.ecart || !s.ecart.length) return '';
  const t = 'Écart avec le scénario · ' + ecartText(s);
  return `<span class="ecart" title="${esc(t)}">⚠${long ? ' Écart scénario' : '<span class="sr"> écart avec le scénario</span>'}</span>`;
}
// durée en huitièmes : estimée d'après la position des intitulés dans le PDF
function estLabel(e) { return e ? eighthsLabel(e) + ' (estimé)' : ''; }
function eighthsLabel(e) {
  if (!e) return '';
  const w = Math.floor(e / 8), r = e % 8;
  return (w ? w + (r ? ' ' : '') : '') + (r ? r + '/8' : '') + ' p.';
}
function textOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '';
  const n = parseInt(m[1], 16), lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const L = .2126 * lin(n >> 16) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255);
  return L > .28 ? '#15171C' : '#FFFFFF';
}
function cellStyle(hex) { return hex ? ` style="background:${esc(hex)};color:${textOn(hex)}"` : ''; }
const hashId = id => 'seq-' + id.replace(/~/g, '-v').replace(/[^A-Za-z0-9-]/g, '');

function enrich(snap) {
  if (snap.dep) P.refreshRoles(snap.dep);
  const built = P.buildSnapshot(snap.dep, snap.scen);
  const roles = (snap.dep && snap.dep.roles) || {};
  const cols = (snap.dep && snap.dep.columns) || [];
  const qcols = cols.filter(c => /question/i.test(c.name)).map(c => c.key);
  const epRule = episodeRule(snap.params || {}, roles, cols);
  const out = built.sequences.map((s, i) => {
    const c = s.cells || {};
    const eff = parseEffet(c[roles.effet] || '');
    const sc = s.scene || null;
    // v4.1 : INT/EXT et JOUR/NUIT tels qu'écrits dans le dépouillement (colonne EFFET). Le scénario ne sert
    // que si la cellule ne dit rien (marqué « scénario » à l'affichage) ; s'il dit autre chose, écart signalé.
    const scIe = sc && sc.intExt ? sc.intExt : '';
    const scMo = sc && sc.moment ? (sc.moment === 'JOUR' || sc.moment === 'NUIT' ? sc.moment : parseEffet(sc.moment).mo || sc.moment) : '';
    const ie = eff.ie || scIe, mo = eff.mo || scMo;
    const ieSrc = eff.ie ? 'dep' : scIe ? 'scen' : '', moSrc = eff.mo ? 'dep' : scMo ? 'scen' : '';
    const ecart = [];
    if (eff.ie && scIe && eff.ie !== scIe) ecart.push({ k: 'INT/EXT', dep: eff.ie, scen: scIe });
    if (eff.mo && scMo && eff.mo !== scMo) ecart.push({ k: 'JOUR/NUIT', dep: eff.mo, scen: scMo });
    const decor = (c[roles.decor] || (sc && sc.decor) || '').trim();
    const sous = (c[roles.sousDecor] || (sc && sc.sousDecor) || '').trim();
    const ville = roles.ville ? (c[roles.ville] || '').replace(/\s+/g, ' ').trim() : '';
    const region = roles.region ? (c[roles.region] || '').replace(/\s+/g, ' ').trim() : '';
    const searchDep = cols.map(col => c[col.key] || '').join('\n');
    return Object.assign(s, {
      idx: i, hash: hashId(s.id), ie, mo, ieSrc, moSrc, ecart, decor, sous, ville, vk: normKey(ville), region, rk: normKey(region),
      dk: decor ? (ville ? normKey(ville) + ' | ' : '') + normKey(decor) : '', sk: normKey(sous),
      cls: stripClass(ie, mo), chars: sc ? sc.characters || [] : [],
      fDep: P.fold(searchDep), fScene: sc ? P.fold(sc.text || '') : '', fHead: P.fold([s.label, decor, sous, sc && sc.heading].join(' ')),
      fChars: P.fold((sc ? sc.characters || [] : []).join(' ')),
      questions: qcols.map(k => ({ k, v: c[k] })).filter(x => x.v),
      tour: roles.tournage ? (c[roles.tournage] || '').trim() : '',
      tourKey: roles.tournage ? P.dateKey(c[roles.tournage]) : '',
      ep: epRule.of(s, c),
    });
  });
  // lignes sans numéro (CUT-TO…) : épisode de la ligne qui les précède dans le dépouillement
  const byRow = out.filter(s => s.row).sort((a, b) => a.row - b.row);
  let last = 0;
  for (const s of byRow) { if (s.ep) last = s.ep; else s.ep = last; }
  epRule.check(out);
  return out;
}
// ---------- règle des épisodes (jalon 1) ----------
// PARAMETRES › EPISODES : CENTAINES (série, par défaut : 1 à 199 = ép. 1, 200 à 299 = ép. 2…), FILM (un seul épisode)
// ou COLONNE (épisode écrit dans la colonne ÉPISODE). Sans réglage : COLONNE s'il y a une colonne ÉPISODE, sinon CENTAINES.
// Rien n'est corrigé : une séquence hors règle garde son rattachement et reçoit une alerte (s.epAlert).
function episodeRule(params, roles, cols) {
  const raw = P.fold(params.episodes || '').toUpperCase().trim();
  const mode = /^FILM/.test(raw) ? 'FILM' : /^COL/.test(raw) ? 'COLONNE' : /^CENT/.test(raw) ? 'CENTAINES' : roles.episode ? 'COLONNE' : 'CENTAINES';
  const nb = parseInt(params.nbEpisodes, 10) || 0;
  const of = (s, c) => {
    if (mode === 'FILM') return 1;
    if (mode === 'COLONNE') {
      if (s.cells && roles.episode) { const m = /\d+/.exec(c[roles.episode] || ''); return m ? parseInt(m[0], 10) : 0; }
      return s.scene && s.scene.ep ? s.scene.ep : 0;
    }
    return P.epOf(s.id);
  };
  const check = list => {
    const numbered = list.filter(s => P.leadNum(s.id) !== Infinity);
    const low = numbered.some(s => P.leadNum(s.id) < 100);
    for (const s of list) {
      const n = P.leadNum(s.id), al = [];
      if (mode === 'CENTAINES' && low && n >= 100 && n < 200) al.push('numéro entre 100 et 199 : rattachée à l’ép. 1 par la règle des centaines (épisode de plus de 99 séquences ?)');
      if (mode === 'COLONNE' && s.cells && n !== Infinity && roles.episode && !/\d/.test(s.cells[roles.episode] || '')) al.push('colonne ' + (colName(roles.episode) || 'ÉPISODE') + ' vide ou sans numéro');
      if (nb && s.ep > nb) al.push('ép. ' + s.ep + ' au-delà du nombre d’épisodes indiqué dans PARAMETRES (' + nb + ')');
      s.epAlert = al;
    }
  };
  const colName = k => { const c = (cols || []).find(x => x.key === k); return c ? c.name : ''; };
  return { mode, nb, of, check };
}
function epAlertBadge(s) { return s.epAlert && s.epAlert.length ? `<span class="ecart" title="${esc('Règle des épisodes · ' + s.epAlert.join(' · '))}">⚠<span class="sr"> règle des épisodes</span></span>` : ''; }
function normKey(v) { return P.fold(v).replace(/\s+/g, ' ').trim(); }
function epName(ep) { return ep ? 'Ép. ' + ep : 'Sans n°'; }
// filtre d'épisode commun à tous les onglets : S.all = toutes les séquences, S.seqs = celles affichées
function applyEp() {
  const all = S.all || [];
  S.eps = [...new Set(all.map(s => s.ep))].sort((a, b) => (a || 1e9) - (b || 1e9));
  if (S.ep !== '' && !S.eps.includes(+S.ep)) S.ep = '';
  S.seqs = S.ep === '' ? all : all.filter(s => s.ep === +S.ep);
  if (S.subFilter === undefined) S.subFilter = null;
  if (S.villeFilter && S.villeFilter !== '_none' && !all.some(s => s.vk === S.villeFilter)) S.villeFilter = '';
  if (S.decLieu && S.decLieu !== '_none' && !all.some(s => s.vk === S.decLieu)) S.decLieu = '';
  const sel = document.getElementById('epSel');
  if (sel) {
    const multi = S.eps.length > 1;
    sel.hidden = !multi;
    sel.innerHTML = `<option value="">Tous épisodes</option>` + S.eps.map(e => `<option value="${e}" ${String(e) === String(S.ep) ? 'selected' : ''}>${esc(epName(e))} · ${all.filter(s => s.ep === e).length} séq.</option>`).join('');
    sel.value = String(S.ep);
    document.body.classList.toggle('ep-on', S.ep !== '');
  }
}
function setLieu(v) { S.villeFilter = v || ''; }
function setEp(v) { S.ep = v === '' || v == null ? '' : String(v); store.set('dep-ep', S.ep); applyEp(); renderHeader(); render(); }
const multiEp = () => (S.eps || []).length > 1;
// un PDF de scénario a-t-il été importé pour cet épisode ?
function hasPdf(ep) { const sc = S.snap && S.snap.scen; if (!sc) return false; return sc.parts ? sc.parts.some(p => p.ep === ep) : true; }

