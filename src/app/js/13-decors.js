function decorStats(list) {
  const map = {};
  for (const s of (list || S.seqs)) {
    const k = s.dk || '(sans décor)';
    const d = map[k] || (map[k] = { name: s.decor || '(sans décor)', ville: s.decor ? s.ville : '', dk: k, seqs: [], subs: {}, subMap: {}, e: 0, eff: {} });
    d.seqs.push(s); d.e += s.scene ? s.scene.eighths || 0 : 0;
    const sk = s.sk || '';
    const sub = d.subMap[sk] || (d.subMap[sk] = { key: sk, name: s.sous ? s.sous.toUpperCase() : '', seqs: [], e: 0 });
    sub.seqs.push(s); sub.e += s.scene ? s.scene.eighths || 0 : 0;
    if (s.sous) d.subs[sub.name] = (d.subs[sub.name] || 0) + 1;
    if (s.cls) d.eff[s.cls] = (d.eff[s.cls] || 0) + 1;
  }
  const out = Object.values(map).sort((a, b) => b.seqs.length - a.seqs.length || a.name.localeCompare(b.name, 'fr'));
  // même nom de décor dans plusieurs villes : on précise la ville dans les listes
  const names = {}; out.forEach(d => { const n = normKey(d.name); names[n] = (names[n] || 0) + 1; });
  out.forEach(d => {
    d.subList = Object.values(d.subMap).sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.seqs.length - a.seqs.length || a.name.localeCompare(b.name, 'fr'));
    d.label = d.name + (d.ville && names[normKey(d.name)] > 1 ? ' · ' + d.ville : '');
  });
  return out;
}
const lieuVal = v => v.key || '_none';
const lieuMatch = (vk, f) => !f || (f === '_none' ? !vk : vk === f);
function villeStats(list) {
  const ds = decorStats(list), map = {};
  for (const d of ds) {
    const vk = d.ville ? normKey(d.ville) : '';
    const v = map[vk] || (map[vk] = { key: vk, name: d.ville || 'Lieu non renseigné', decors: [], n: 0, e: 0, rc: {} });
    v.decors.push(d); v.n += d.seqs.length; v.e += d.e;
    d.seqs.forEach(s => { if (s.rk) (v.rc[s.rk] = v.rc[s.rk] || [s.region, 0])[1]++; });
  }
  // région d'un lieu : celle de la majorité de ses séquences
  Object.values(map).forEach(v => { const top = Object.entries(v.rc).sort((a, b) => b[1][1] - a[1][1])[0]; v.rk = top ? top[0] : ''; v.region = top ? top[1][0] : ''; });
  return Object.values(map).sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.n - a.n || a.name.localeCompare(b.name, 'fr'));
}
const regionVal = g => g.key || '_none';
const regionMatch = (rk, f) => !f || (f === '_none' ? !rk : rk === f);
const hasRegion = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.region);
function regionStats(list) {
  const map = {};
  for (const v of villeStats(list)) {
    const g = map[v.rk] || (map[v.rk] = { key: v.rk, name: v.region || 'Région non renseignée', lieux: [], n: 0, e: 0, nd: 0 });
    g.lieux.push(v); g.n += v.n; g.e += v.e; g.nd += v.decors.filter(d => d.name !== '(sans décor)').length;
  }
  return Object.values(map).sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.n - a.n || a.name.localeCompare(b.name, 'fr'));
}
// filtre « nom du décor » de l'onglet Décors : le texte tapé est contenu dans le nom du décor ou d'un de ses sous-décors
const decQMatch = d => !S.decQ || d.name !== '(sans décor)' && [d.name, ...d.subList.map(x => x.name)].some(n => P.fold(n).includes(P.fold(S.decQ)));
function decQLieu(v) {
  if (!S.decQ) return v;
  const decors = v.decors.filter(decQMatch);
  return Object.assign({}, v, { decors, n: decors.reduce((a, d) => a + d.seqs.length, 0), e: decors.reduce((a, d) => a + d.e, 0) });
}
// lieux à afficher dans l'onglet Décors selon les filtres région, lieu et nom, précédés de leur région
function scopedLieux(list) {
  if (!hasVille()) return [];
  const out = [];
  if (hasRegion()) {
    for (const g of regionStats(list).filter(g => regionMatch(g.key, S.decRegion))) {
      const lx = g.lieux.filter(v => lieuMatch(v.key, S.decLieu)).map(decQLieu).filter(v => v.decors.length);
      if (!lx.length) continue;
      out.push({ type: 'region', g, n: lx.reduce((a, v) => a + v.n, 0), nd: lx.reduce((a, v) => a + v.decors.filter(d => d.name !== '(sans décor)').length, 0), nl: lx.length, lx });
      lx.forEach(v => out.push({ type: 'lieu', v }));
    }
  } else villeStats(list).filter(v => lieuMatch(v.key, S.decLieu)).map(decQLieu).filter(v => v.decors.length).forEach(v => out.push({ type: 'lieu', v }));
  return out;
}
const hasVille = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.ville);
// sous-décors d'un décor : une ligne par sous-décor, avec ses séquences
function subBlock(d) {
  const named = d.subList.filter(x => x.key);
  if (!named.length) return `<div class="seqs">${d.seqs.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</div>`;
  return `<div class="sublist">${d.subList.map(x => `<div class="subrow${x.key ? '' : ' none'}"><span class="sn">${x.key ? esc(x.name) : 'Sans sous-décor'}</span><b class="num">${x.seqs.length}</b><span class="seqs">${x.seqs.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</span></div>`).join('')}</div>`;
}
function topDecors(n) { return decorStats().filter(d => d.name !== '(sans décor)').slice(0, n); }

function decorCard(d) {
  return `<section class="decor">
      <div class="top"><h3><a href="#${decorHash(d)}">${esc(d.name)}</a></h3><span class="count num">${d.seqs.length}</span></div>
      ${decorAddrLine(d)}
      <div class="hint num">${d.seqs.length} séquence${d.seqs.length > 1 ? 's' : ''}${d.e ? ' · ' + estLabel(d.e) : ''}${Object.keys(d.subs).length ? ' · ' + Object.keys(d.subs).length + ' sous-décor' + (Object.keys(d.subs).length > 1 ? 's' : '') : ''}</div>
      ${multiEp() && S.ep === '' ? `<div class="epsplit">${[...new Set(d.seqs.map(s => s.ep))].sort((a, b) => a - b).map(e => `<span>${esc(epName(e))} <b class="num">${d.seqs.filter(s => s.ep === e).length}</b></span>`).join('')}</div>` : ''}
      ${subBlock(d)}
      <p style="margin:10px 0 0"><a href="#${decorHash(d)}">Fiche décor${S.srv ? ' : adresse, accès, contact' : ''} →</a></p>
    </section>`;
}
// une ligne par décor, dépliable : sous-décors et séquences
function decorRow(d) {
  const nsub = d.subList.filter(x => x.key).length;
  const eps = multiEp() && S.ep === '' ? [...new Set(d.seqs.map(s => s.ep))].sort((a, b) => a - b) : [];
  const effs = ['sq-ij', 'sq-in', 'sq-ej', 'sq-en'].filter(k => d.eff[k]);
  return `<details class="drow2"${S.openAll ? ' open' : ''}><summary>
      <span class="dn">${esc(d.name)}</span>
      <span class="dm">${nsub ? `<span>${nsub} sous-décor${nsub > 1 ? 's' : ''}</span>` : ''}${eps.length ? `<span class="deps">${eps.map(e => `<i>${e || '?'}</i>`).join('')}</span>` : ''}<span class="deff">${effs.map(k => `<i class="${k}" title="${({ 'sq-ij': 'INT · JOUR', 'sq-in': 'INT · NUIT', 'sq-ej': 'EXT · JOUR', 'sq-en': 'EXT · NUIT' })[k]} : ${d.eff[k]}"></i>`).join('')}</span></span>
      <b class="dc num">${d.seqs.length}</b>
    </summary>
    <div class="dbody">${decorAddrLine(d)}${subBlock(d)}<p style="margin:10px 0 0"><a href="#${decorHash(d)}">Fiche décor et besoins déco →</a></p></div></details>`;
}
function viewDecors() {
  const modes = [['ville', hasVille() ? 'Par lieu' : 'Cartes'], ['liste', 'Décors et sous-décors'], ...(multiEp() ? [['ep', 'Par épisode']] : [])];
  let mode = S.decMode || store.get('decMode') || 'ville';
  if (!modes.some(m => m[0] === mode)) mode = 'ville';
  // téléphone : pas de tableau « Décors et sous-décors » (illisible en 390 px)
  const mob = window.matchMedia('(max-width: 760px)').matches;
  if (mob && mode === 'liste') mode = 'ville';
  const rs = hasRegion() ? regionStats() : [];
  if (S.decRegion && !rs.some(g => regionVal(g) === S.decRegion)) S.decRegion = '';
  const vsAll = hasVille() ? villeStats() : [];
  const vs = vsAll.filter(v => !hasRegion() || regionMatch(v.rk, S.decRegion));
  if (S.decLieu && !vs.some(v => lieuVal(v) === S.decLieu)) S.decLieu = '';
  const scope = scopedLieux();
  // tant qu'aucune région n'est choisie, les lieux passent dans un menu (moins de place) ; une région choisie : boutons de ses lieux
  const lieuMenu = hasVille() && hasRegion() && rs.length > 1 && !S.decRegion && vs.length > 1;
  const nfd = (S.decRegion ? 1 : 0) + (S.decLieu ? 1 : 0);
  const regionName = S.decRegion ? ((rs.find(g => regionVal(g) === S.decRegion) || {}).name || '') : '';
  const lieuName = S.decLieu ? ((vs.find(v => lieuVal(v) === S.decLieu) || {}).name || '') : '';
  const nd = hasVille() ? scope.filter(x => x.type === 'lieu').reduce((a, x) => a + x.v.decors.filter(d => d.name !== '(sans décor)').length, 0) : decorStats().filter(d => d.name !== '(sans décor)' && decQMatch(d)).length;
  const nl = scope.filter(x => x.type === 'lieu' && x.v.key).length;
  const hint = [regionName, lieuName, !lieuName && hasVille() ? nl + ' lieu' + (nl > 1 ? 'x' : '') : '', nd + ' décor' + (nd > 1 ? 's' : ''), S.ep !== '' ? epName(+S.ep) : ''].filter(Boolean).map(esc).join(' · ');
  const head = `<div class="view-title"><h1>Décors</h1><span class="hint num">${hint}</span></div>
    <div class="filters"><div class="seg" role="group" aria-label="Présentation">${modes.map(([v, l]) => `<button data-act="decMode" data-val="${v}" aria-pressed="${mode === v}"${v === 'liste' ? ' class="nosm"' : ''}>${l}</button>`).join('')}</div>
      <label class="decq"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="decQ" type="search" placeholder="Filtrer les décors…" aria-label="Filtrer les décors par nom" value="${esc(S.decQ || '')}" autocomplete="off"></label>
      ${lieuMenu ? `<select class="sel nosm" id="decLieuSel" aria-label="Filtrer par lieu"><option value="">Tous les lieux</option>${vs.map(v => `<option value="${esc(lieuVal(v))}" ${S.decLieu === lieuVal(v) ? 'selected' : ''}>${esc(v.name)} · ${v.n} séq.</option>`).join('')}</select>` : ''}</div>
    ${S.sheet === 'decors' ? '<div class="sheetbg smonly" data-act="sheet" data-val=""></div>' : ''}
    <div class="mtools smonly">${rs.length > 1 || vs.length > 1 ? `<button class="btn${nfd ? ' on' : ''}" type="button" data-act="sheet" data-val="decors">Filtres${nfd ? ' · ' + nfd : ''}</button>` : ''}</div>
    <div class="dfilt fsheet${S.sheet === 'decors' ? ' open' : ''}">${sheetHead('Filtres', nfd ? 'clearDec' : '')}
    ${rs.length > 1 ? `<div class="vjump rjump" role="group" aria-label="Filtrer par région"><span class="lvl reg">Région</span><button type="button" data-act="region" data-val="" aria-pressed="${!S.decRegion}">Toutes</button>${rs.map(g => `<button type="button" data-act="region" data-val="${esc(regionVal(g))}" aria-pressed="${S.decRegion === regionVal(g)}">${esc(g.name)} <b class="num">${g.n}</b></button>`).join('')}</div>` : ''}
    ${lieuMenu ? `<label class="fl smonly"><span>Lieu</span><select class="sel" id="decLieuSel2" aria-label="Filtrer par lieu"><option value="">Tous les lieux</option>${vs.map(v => `<option value="${esc(lieuVal(v))}" ${S.decLieu === lieuVal(v) ? 'selected' : ''}>${esc(v.name)} · ${v.n} séq.</option>`).join('')}</select></label>` : ''}
    ${hasVille() && vs.length > 1 && !lieuMenu ? `<div class="vjump" role="group" aria-label="Filtrer par lieu"><span class="lvl">Lieu</span><button type="button" data-act="lieu" data-val="" aria-pressed="${!S.decLieu}">Tous</button>${vs.map(v => `<button type="button" data-act="lieu" data-val="${esc(lieuVal(v))}" aria-pressed="${S.decLieu === lieuVal(v)}">${esc(v.name)} <b class="num">${v.n}</b></button>`).join('')}</div>` : ''}
    ${sheetFoot('Voir ' + nd + ' décor' + (nd > 1 ? 's' : ''))}</div>
    ${mode !== 'ep' ? decLegend(mode) : ''}`;
  const noHit = S.decQ && !nd ? `<div class="empty" style="padding:28px 0"><h2>Aucun décor ne contient « ${esc(S.decQ)} »</h2><p>Le filtre cherche dans les noms des décors et des sous-décors${S.decRegion || S.decLieu ? ', dans la région ou le lieu choisi' : ''}.</p></div>` : '';
  if (noHit) return head + noHit;
  if (mode === 'ville' && hasVille()) S.openAll = !!S.openAll;
  const tools = mode === 'ville' && hasVille() ? `<div class="dtools"><button class="btn small" type="button" data-act="openAll" data-val="${S.openAll ? '' : '1'}">${S.openAll ? 'Tout replier' : 'Tout déplier'}</button></div>` : '';
  if (mode === 'liste') return head + decorTable();
  if (mode === 'ep') return head + (mob ? decorEpList() : decorMatrix());
  if (!hasVille()) return head + `<div class="grid2">${decorStats().filter(decQMatch).map(decorCard).join('')}</div>`;
  const epSplit = l => multiEp() && S.ep === '' ? `<span class="epsplit">${S.eps.filter(e => l.some(s => s.ep === e)).map(e => `<span>${esc(epName(e))} <b class="num">${l.filter(s => s.ep === e).length}</b></span>`).join('')}</span>` : '';
  return head + tools + scope.map(x => x.type === 'region'
    ? `<div class="rhead"><span class="lvl reg">Région</span><h2>${esc(x.g.name)}</h2><span class="num">${x.nl} lieu${x.nl > 1 ? 'x' : ''} · ${x.nd} décor${x.nd > 1 ? 's' : ''} · ${x.n} séq.</span>${epSplit(x.lx.flatMap(v => v.decors.flatMap(d => d.seqs)))}</div>`
    : `<section class="ville${hasRegion() ? ' inreg' : ''}" id="v-${esc(slugify(x.v.name))}">
      <div class="vhead"><span class="lvl">Lieu</span><h2>${esc(x.v.name)}</h2><span class="num">${x.v.decors.filter(d => d.name !== '(sans décor)').length} décor${x.v.decors.length > 1 ? 's' : ''} · ${x.v.n} séq.${x.v.e ? ' · ' + estLabel(x.v.e) : ''}</span>
        ${epSplit(x.v.decors.flatMap(d => d.seqs))}</div>
      <div class="dlist">${x.v.decors.map(decorRow).join('')}</div></section>`).join('');
}
// légende des petits repères de la liste
function decLegend(mode) {
  const fx = [['sq-ij', 'INT · JOUR'], ['sq-in', 'INT · NUIT'], ['sq-ej', 'EXT · JOUR'], ['sq-en', 'EXT · NUIT']];
  const eps = multiEp() && S.ep === '';
  return `<div class="dlegend"><span class="lt">Légende</span>${mode === 'liste'
    ? fx.map(([k, l]) => `<span><a class="seqlink ${k}" tabindex="-1">12</a>${l}</span>`).join('') + '<span>numéro de séquence, couleur de l’effet</span>'
    : fx.map(([k, l]) => `<span><i class="fx ${k}"></i>${l}</span>`).join('') + '<span>effets présents dans le décor</span>'}${eps ? `<span><i class="epb">2</i>épisodes où le décor apparaît</span>` : ''}</div>`;
}
// toutes les villes, décors et sous-décors dans un seul tableau
function decorTable() {
  const groups = hasVille() ? scopedLieux() : [{ type: 'lieu', v: { key: '', name: '', decors: decorStats().filter(decQMatch) } }];
  const multi = multiEp() && S.ep === '';
  const pg = !!(S.snap && S.snap.scen);
  const epCell = l => multi ? `<td class="eps">${[...new Set(l.map(s => s.ep))].sort((a, b) => a - b).map(e => `<span>${e || '?'}</span>`).join('')}</td>` : '';
  const chips = l => `<td class="chipcell">${l.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</td>`;
  let h = `<div class="tablewrap"><table class="dep dtable"><thead><tr><th class="first">${hasRegion() ? 'Région › ' : ''}Lieu › Décor › Sous-décor</th><th>Séq.</th>${pg ? '<th title="Estimé d’après la position des intitulés dans le PDF">Pages (estimé)</th>' : ''}${multi ? '<th>Épisodes</th>' : ''}<th>Séquences</th></tr></thead><tbody>`;
  const cols = 3 + (pg ? 1 : 0) + (multi ? 1 : 0);
  for (const x of groups) {
    if (x.type === 'region') { h += `<tr class="rrow"><td colspan="${cols}"><span class="lvl reg">Région</span><span class="vn">${esc(x.g.name)}</span> <span class="num">${x.nl} lieu${x.nl > 1 ? 'x' : ''} · ${x.nd} décor${x.nd > 1 ? 's' : ''} · ${x.n} séq.</span></td></tr>`; continue; }
    const g = x.v;
    if (g.name) h += `<tr class="vrow"><td colspan="${cols}"><span class="lvl">Lieu</span><span class="vn">${esc(g.name)}</span> <span class="num">${g.decors.length} décor${g.decors.length > 1 ? 's' : ''} · ${g.n} séq.</span></td></tr>`;
    for (const d of g.decors) {
      const named = d.subList.filter(x => x.key);
      h += `<tr class="drow"><td class="first"><a href="#${decorHash(d)}">${esc(d.name)}</a></td><td class="num">${d.seqs.length}</td>${pg ? `<td class="num">${d.e ? esc(eighthsLabel(d.e)) : '—'}</td>` : ''}${epCell(d.seqs)}${named.length ? '<td></td>' : chips(d.seqs)}</tr>`;
      if (named.length) for (const x of d.subList) h += `<tr class="srow"><td class="first">${x.key ? esc(x.name) : '<i>Sans sous-décor</i>'}</td><td class="num">${x.seqs.length}</td>${pg ? `<td class="num">${x.e ? esc(eighthsLabel(x.e)) : '—'}</td>` : ''}${epCell(x.seqs)}${chips(x.seqs)}</tr>`;
    }
  }
  return h + '</tbody></table></div>';
}
// décors et sous-décors (lignes) x épisodes (colonnes) : nombre de séquences, toujours sur toute la série
function decorMatrix() {
  const groups = hasVille() ? scopedLieux(S.all) : [{ type: 'lieu', v: { key: '', name: '', decors: decorStats(S.all).filter(decQMatch) } }];
  const eps = S.eps;
  const cell = (l, dk, sk) => eps.map(e => { const n = l.filter(s => s.ep === e).length; return `<td class="mc${n ? ' on' : ''}${String(e) === String(S.ep) ? ' sel' : ''}"${n ? ` data-act="mcell" data-ep="${e}" data-dk="${esc(dk)}" data-sk="${esc(sk)}" title="${esc(l.filter(s => s.ep === e).map(s => s.label).join(', '))}"` : ''}>${n || '·'}</td>`; }).join('');
  let h = `<p class="hint" style="margin:0 0 10px">Nombre de séquences par épisode, sur toute la série. Clic sur un nombre pour voir ces séquences dans le tableau.</p>
    <div class="tablewrap"><table class="dep mtable"><thead><tr><th class="first">${hasRegion() ? 'Région › ' : ''}Lieu › Décor › Sous-décor</th>${eps.map(e => `<th class="mc${String(e) === String(S.ep) ? ' sel' : ''}">${esc(epName(e))}</th>`).join('')}<th class="mc">Total</th></tr></thead><tbody>`;
  for (const x of groups) {
    if (x.type === 'region') { h += `<tr class="rrow"><td class="first"><span class="lvl reg">Région</span>${esc(x.g.name)}</td>${eps.map(e => { const n = x.lx.reduce((a, v) => a + v.decors.reduce((b, d) => b + d.seqs.filter(s => s.ep === e).length, 0), 0); return `<td class="mc">${n || ''}</td>`; }).join('')}<td class="mc">${x.n}</td></tr>`; continue; }
    const g = x.v;
    if (g.name) h += `<tr class="vrow"><td class="first"><span class="lvl">Lieu</span>${esc(g.name)}</td>${eps.map(e => { const n = g.decors.reduce((a, d) => a + d.seqs.filter(s => s.ep === e).length, 0); return `<td class="mc">${n || ''}</td>`; }).join('')}<td class="mc">${g.n}</td></tr>`;
    for (const d of g.decors) {
      const named = d.subList.filter(x => x.key);
      h += `<tr class="drow"><td class="first"><a href="#${decorHash(d)}">${esc(d.name)}</a></td>${cell(d.seqs, d.dk, '*')}<td class="mc tot">${d.seqs.length}</td></tr>`;
      if (named.length) for (const x of d.subList) h += `<tr class="srow"><td class="first">${x.key ? esc(x.name) : '<i>Sans sous-décor</i>'}</td>${cell(x.seqs, d.dk, x.key)}<td class="mc tot">${x.seqs.length}</td></tr>`;
    }
  }
  return h + '</tbody></table></div>';
}


// téléphone, mode « Par épisode » : une liste par épisode (le tableau croisé ne tient pas en 390 px)
function decorEpList() {
  const decs = (hasVille() ? scopedLieux(S.all).filter(x => x.type === 'lieu').flatMap(x => x.v.decors) : decorStats(S.all).filter(decQMatch)).filter(d => d.name !== '(sans décor)');
  return S.eps.filter(e => S.ep === '' || String(e) === String(S.ep)).map(e => {
    const ds = decs.filter(d => d.seqs.some(s => s.ep === e)).sort((a, b) => b.seqs.filter(s => s.ep === e).length - a.seqs.filter(s => s.ep === e).length);
    return ds.length ? `<section class="ville"><div class="vhead"><h2>${esc(epName(e).replace('Ép.', 'Épisode'))}</h2><span class="num">${ds.length} décor${ds.length > 1 ? 's' : ''}</span></div><div class="dlist">${ds.map(decorRow).join('')}</div></section>` : '';
  }).join('');
}
