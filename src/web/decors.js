// ---------- onglet Décors (version 22) ----------
// Placé par build/build_web.py dans le script de l'app, comme fiche.js. Trois vues, la dernière choisie est gardée sur l'appareil (decMode) :
//   « Par lieu scénario » : la colonne LIEU du dépouillement, rangée par RÉGION s'il y en a une ;
//   « Par lieu tournage » : la ville écrite dans le PDT (tournage.js), absente tant qu'aucun PDT n'écrit de ville. Un décor tourné dans deux
//      villes est dans les deux, avec les séquences de chacune ; les séquences sans ville vont sous « Ville non renseignée » ;
//   « Par épisode » : un tableau décors x épisodes ; au téléphone, une liste par épisode (decorEpList), avec les seules séquences de l'épisode.
const vuesDecors = () => [['ville', hasVille() ? 'Par lieu scénario' : 'Cartes']].concat(villesConnues() ? [['tour', 'Par lieu tournage']] : [], multiEp() ? [['ep', 'Par épisode']] : []);
function vueDecors() { const v = S.decMode || store.get('decMode'); return vuesDecors().some(x => x[0] === v) ? v : 'ville'; }
const avecNom = L => L.filter(d => d.name !== '(sans décor)');
const optionsLieu = (tous, L, val, choix) => `<option value="">${tous}</option>${L.map(x => `<option value="${esc(val(x))}" ${choix === val(x) ? 'selected' : ''}>${esc(x.name)} · ${x.n} séq.</option>`).join('')}`;
const nomChoisi = (L, val, choix) => (choix ? (L.find(x => val(x) === choix) || {}).name || '' : '');

// Une vue = ses groupes de décors, les mots du sous-titre, le nombre de filtres posés, et ses filtres : à côté des vues (ligne) à l'ordinateur,
// dans la feuille « Filtres » (feuille) au téléphone.
function parLieuScenario() {
  const rs = hasRegion() ? regionStats() : [];
  if (S.decRegion && !rs.some(g => regionVal(g) === S.decRegion)) S.decRegion = '';
  const vs = hasVille() ? villeStats().filter(v => !hasRegion() || regionMatch(v.rk, S.decRegion)) : [];
  if (S.decLieu && !vs.some(v => lieuVal(v) === S.decLieu)) S.decLieu = '';
  const groupes = scopedLieux(), lieux = groupes.filter(x => x.type === 'lieu').map(x => x.v), region = nomChoisi(rs, regionVal, S.decRegion), lieu = nomChoisi(vs, lieuVal, S.decLieu);
  const nl = lieux.filter(v => v.key).length, plusieurs = vs.length > 1, options = optionsLieu('Tous les lieux', vs, lieuVal, S.decLieu);
  const bouton = (act, val, choix, texte) => `<button type="button" data-act="${act}" data-val="${esc(val)}" aria-pressed="${choix === val}">${texte}</button>`, compte = x => `${esc(x.name)} <b class="num">${x.n}</b>`;
  const ligne = (rs.length > 1 ? `<select class="sel nosm" id="decRegSel" aria-label="Filtrer par région">${optionsLieu('Toutes les régions', rs, regionVal, S.decRegion)}</select>` : '')
    + (plusieurs ? `<select class="sel nosm" id="decLieuSel" aria-label="Filtrer par lieu">${options}</select>` : '');
  // les lieux en menu tant qu'aucune région n'est choisie (moins de place), en boutons ensuite
  const feuille = [rs.length > 1 ? `<div class="vjump rjump smonly" role="group" aria-label="Filtrer par région"><span class="lvl reg">Région</span>${bouton('region', '', S.decRegion, 'Toutes')}${rs.map(g => bouton('region', regionVal(g), S.decRegion, compte(g))).join('')}</div>` : '',
    !plusieurs ? '' : rs.length > 1 && !S.decRegion ? `<label class="fl smonly"><span>Lieu</span><select class="sel" id="decLieuSel2" aria-label="Filtrer par lieu">${options}</select></label>`
      : `<div class="vjump smonly" role="group" aria-label="Filtrer par lieu"><span class="lvl">Lieu</span>${bouton('lieu', '', S.decLieu, 'Tous')}${vs.map(v => bouton('lieu', lieuVal(v), S.decLieu, compte(v))).join('')}</div>`].filter(Boolean).join('\n    ');
  return { groupes, decors: hasVille() ? lieux.flatMap(v => v.decors) : decorStats().filter(decQMatch), mots: [region, lieu, !lieu && hasVille() ? nl + ' lieu' + (nl > 1 ? 'x' : '') : ''],
    poses: (S.decRegion ? 1 : 0) + (S.decLieu ? 1 : 0), ligne, feuille, ou: 'dans la région ou le lieu choisi' };
}
// décors de chaque ville, une fois le filtre et le texte tapé appliqués ; villeTour dit à la ligne d'un décor qu'elle est dans cette vue
function decorsParVille() {
  return villesTournage(S.seqs).filter(v => lieuMatch(v.key, S.decVille)).map(v => {
    const decors = decorStats(v.seqs); decors.forEach(d => { d.villeTour = v.key; });
    return decQLieu({ key: v.key, name: v.name, decors, n: v.n });
  }).filter(v => v.decors.length);
}
function parLieuTournage() {
  const V = villesTournage(S.seqs); if (S.decVille && !V.some(v => lieuVal(v) === S.decVille)) S.decVille = '';
  const villes = decorsParVille(), n = villes.filter(v => v.key).length, choisie = nomChoisi(V, lieuVal, S.decVille), options = optionsLieu('Toutes les villes', V, lieuVal, S.decVille);
  return { groupes: villes.map(v => ({ type: 'ville', v })), decors: villes.flatMap(v => v.decors), mots: [choisie, choisie ? '' : pluriel(n, 'ville')], poses: S.decVille ? 1 : 0,
    ligne: V.length > 1 ? `<select class="sel nosm" id="decVilleSel" aria-label="Filtrer par ville de tournage">${options}</select>` : '',
    feuille: V.length > 1 ? `<label class="fl smonly"><span>Ville de tournage</span><select class="sel" id="decVilleSel2" aria-label="Filtrer par ville de tournage">${options}</select></label>` : '', ou: 'dans la ville choisie' };
}

function viewDecors() {
  const vues = vuesDecors(), vue = vueDecors(), V = vue === 'tour' ? parLieuTournage() : parLieuScenario();
  const nd = new Set(avecNom(V.decors).map(d => d.dk)).size, mots = V.mots.concat(pluriel(nd, 'décor'), S.ep !== '' ? epName(+S.ep) : '').filter(Boolean);
  const tete = `<div class="view-title vtserre"><h1>Décors</h1><span class="hint num">${mots.map(esc).join(' · ')}</span>${boutonsReperage()}</div>
    <div class="filters fdecors">${vues.length > 1 ? `<div class="seg dvues" role="group" aria-label="Présentation">${vues.map(([v, nom]) => `<button data-act="decMode" data-val="${v}" aria-pressed="${vue === v}">${nom}</button>`).join('')}</div>` : ''}
      <label class="decq"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="decQ" type="search" placeholder="Filtrer les décors…" aria-label="Filtrer les décors par nom" value="${esc(S.decQ || '')}" autocomplete="off"></label>${V.feuille ? `<button class="btn smonly${V.poses ? ' on' : ''}" type="button" data-act="sheet" data-val="decors">Filtres${V.poses ? ' · ' + V.poses : ''}</button>` : ''}
      ${V.ligne}</div>
    ${S.sheet === 'decors' ? '<div class="sheetbg smonly" data-act="sheet" data-val=""></div>' : ''}
    <div class="dfilt fsheet${S.sheet === 'decors' ? ' open' : ''}">${sheetHead('Filtres', V.poses ? 'clearDec' : '')}
    ${V.feuille}
    ${sheetFoot('Voir ' + pluriel(nd, 'décor'))}</div>
`;
  const legende = vue === 'ep' ? '' : decLegend(vue);
  if (S.decQ && !nd) return `${tete}<div class="empty" style="padding:28px 0"><h2>Aucun décor ne contient « ${esc(S.decQ)} »</h2><p>Le filtre cherche dans les noms des décors et des sous-décors${V.poses ? ', ' + V.ou : ''}.</p></div>${legende}`;
  if (vue === 'ep') return tete + (window.matchMedia('(max-width: 760px)').matches ? decorEpList() : decorMatrix());
  if (vue === 'ville' && !hasVille()) return `${tete}<div class="grid2">${V.decors.map(decorCard).join('')}</div>${legende}`;
  const parEp = L => (multiEp() && S.ep === '' ? `<span class="epsplit nosm">${S.eps.filter(e => L.some(s => s.ep === e)).map(e => `<span>${esc(epName(e))} <b class="num">${L.filter(s => s.ep === e).length}</b></span>`).join('')}</span>` : '');
  const seqs = v => v.decors.flatMap(d => d.seqs);
  return tete + (vue === 'tour' ? annonceDecales('ville') : '') + V.groupes.map(x => (x.type === 'region'
    ? `<div class="rhead"><span class="lvl reg">Région</span><h2>${esc(x.g.name)}</h2><span class="num">${x.nl} lieu${x.nl > 1 ? 'x' : ''} · ${pluriel(x.nd, 'décor')} · ${x.n} séq.</span>${parEp(x.lx.flatMap(seqs))}</div>`
    : `<section class="ville${x.type === 'lieu' && hasRegion() ? ' inreg' : ''}">
      <div class="vhead"><span class="lvl">${x.type === 'ville' ? 'Ville' : 'Lieu'}</span><h2>${esc(x.v.name)}</h2><span class="num">${pluriel(avecNom(x.v.decors).length, 'décor')} · ${x.v.n} séq.</span>
        ${parEp(seqs(x.v))}</div>
      <div class="dlist">${x.v.decors.map(decorRow).join('')}</div></section>`)).join('') + legende;
}
// téléphone, « Par épisode » : une liste par épisode (le tableau ne tient pas), chaque décor avec ses séquences de cet épisode seulement
function decorEpList() {
  return S.eps.filter(e => S.ep === '' || String(e) === String(S.ep)).map(e => {
    const seqs = S.all.filter(s => s.ep === e), ds = avecNom(hasVille() ? scopedLieux(seqs).filter(x => x.type === 'lieu').flatMap(x => x.v.decors) : decorStats(seqs).filter(decQMatch)).sort((a, b) => b.seqs.length - a.seqs.length);
    ds.forEach(d => { d.unEp = true; });
    return ds.length ? `<section class="ville"><div class="vhead"><h2>${esc(epName(e).replace('Ép.', 'Épisode'))}</h2><span class="num">${pluriel(ds.length, 'décor')}</span></div><div class="dlist">${ds.map(decorRow).join('')}</div></section>` : '';
  }).join('');
}
// recherche : pages des décors dont le nom contient tous les mots tapés, avant les séquences
function decorsTrouves(ts) {
  const L = avecNom(decorStats()).filter(d => ts.length && ts.every(t => P.fold(d.name).includes(t))).sort((a, b) => b.seqs.length - a.seqs.length), N = 5;
  const ligne = d => { const n = d.subList.filter(x => x.key).length; return `<a class="rdecor" href="#${decorHash(d)}"><span><b>${hl(d.name, ts)}</b><span class="hint">Page du décor${d.ville ? ' · ' + esc(d.ville) : ''} · ${d.seqs.length} séq.${n ? ' · ' + pluriel(n, 'sous-décor') : ''}</span></span><span aria-hidden="true">›</span></a>`; };
  return L.length ? `<div class="rdecors">${L.slice(0, N).map(ligne).join('')}${L.length > N ? `<details><summary>${pluriel(L.length - N, 'autre')} décor${L.length - N > 1 ? 's' : ''}</summary>${L.slice(N).map(ligne).join('')}</details>` : ''}</div>` : '';
}
// décors dans l'ordre de la vue choisie et de ses filtres : « précédent » et « suivant » d'une fiche décor (un décor de deux villes n'y est qu'une fois)
function decorOrder() {
  const vus = new Set(), L = vueDecors() === 'tour' ? decorsParVille().flatMap(v => v.decors) : hasVille() ? scopedLieux().filter(x => x.type === 'lieu').flatMap(x => x.v.decors) : decorStats().filter(decQMatch);
  return avecNom(L).filter(d => !vus.has(d.dk) && vus.add(d.dk));
}
