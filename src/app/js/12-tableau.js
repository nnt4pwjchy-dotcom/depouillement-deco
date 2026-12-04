function viewTable() {
  const cols = depCols(), r = roles();
  const vsAll = hasVille() ? villeStats() : [];
  let rows = S.seqs;
  const rsAll = hasRegion() ? regionStats() : [];
  if (S.regionFilter) rows = rows.filter(s => regionMatch(s.rk, S.regionFilter));
  if (S.villeFilter) rows = rows.filter(s => lieuMatch(s.vk, S.villeFilter));
  if (S.decorFilter) rows = rows.filter(s => s.dk === S.decorFilter);
  if (S.decorFilter && S.subFilter != null) rows = rows.filter(s => s.sk === S.subFilter);
  if (S.effFilter) rows = rows.filter(s => s.cls === S.effFilter);
  const tgs = r.tournage ? tourGroups() : [];
  if (S.tourFilter === '_none') rows = rows.filter(s => !s.tour);
  else if (S.tourFilter) rows = rows.filter(s => s.tour && (s.tourKey || ('~' + P.fold(s.tour))) === S.tourFilter);
  const hide = new Set([r.seq].filter(Boolean));
  const used = new Set(cols.filter(c => S.seqs.some(s => s.cells && s.cells[c.key])).map(c => c.key));
  const emptyNames = cols.filter(c => !used.has(c.key) && !hide.has(c.key)).map(c => c.name);
  const shown = cols.length ? cols.filter(c => !hide.has(c.key) && used.has(c.key))
    : [{ key: '_d', name: 'Décor' }, { key: '_s', name: 'Sous-décor' }, { key: '_e', name: 'Effet' }, { key: '_c', name: 'Personnages (estimé)' }];
  if (!cols.length) S.seqs.forEach(s => { s.cells0 = { _d: s.decor, _s: s.sous, _e: effLabel(s, ' · '), _c: s.chars.join(', ') }; });
  const hc = (S.snap.dep && S.snap.dep.headerColors) || {};
  const effOpts = [['', 'INT/EXT · JOUR/NUIT'], ['sq-ij', 'INT · JOUR'], ['sq-in', 'INT · NUIT'], ['sq-ej', 'EXT · JOUR'], ['sq-en', 'EXT · NUIT']];
  const af = [];
  if (S.regionFilter) af.push('Région : ' + ((rsAll.find(g => regionVal(g) === S.regionFilter) || {}).name || S.regionFilter));
  if (S.villeFilter) af.push('Lieu : ' + ((vsAll.find(v => lieuVal(v) === S.villeFilter) || {}).name || S.villeFilter));
  if (S.decorFilter) { const d0 = S.seqs.find(x => x.dk === S.decorFilter) || S.all.find(x => x.dk === S.decorFilter); af.push('Décor : ' + (d0 ? d0.decor : S.decorFilter)); }
  if (S.decorFilter && S.subFilter != null) af.push('Sous-décor : ' + (S.subFilter ? ((S.all.find(x => x.dk === S.decorFilter && x.sk === S.subFilter) || {}).sous || S.subFilter) : 'aucun'));
  if (S.effFilter) af.push('Effet : ' + ({ 'sq-ij': 'INT · JOUR', 'sq-in': 'INT · NUIT', 'sq-ej': 'EXT · JOUR', 'sq-en': 'EXT · NUIT' })[S.effFilter]);
  if (S.tourFilter) af.push('Tournage : ' + (S.tourFilter === '_none' ? 'sans date' : ((tgs.find(g => g.key === S.tourFilter) || {}).label || '')));
  const afBar = af.length ? `<div class="activef"><span><b>Filtré</b> · ${af.map(esc).join(' · ')} · <b class="num">${rows.length}</b> séquence${rows.length > 1 ? 's' : ''} sur ${S.seqs.length}</span><button class="btn small primary" type="button" data-act="clearFilters">Tout afficher</button></div>` : '';
  let h = `<div class="view-title"><h1>Dépouillement</h1><span class="hint num">${S.ep !== '' ? esc(epName(+S.ep)) + ' · ' : ''}${rows.length} / ${S.seqs.length} séquences</span></div>
    ${S.sheet === 'table' ? '<div class="sheetbg smonly" data-act="sheet" data-val=""></div>' : ''}
    <div class="mtools smonly"><button class="btn${af.length ? ' on' : ''}" type="button" data-act="sheet" data-val="table">Filtres${af.length ? ' · ' + af.length : ''}</button><button class="btn" type="button" data-act="dense">Affichage : ${S.dense === 'detail' ? 'détaillé' : 'compact'}</button></div>
    <div class="filters fsheet${S.sheet === 'table' ? ' open' : ''}">${sheetHead('Filtres', af.length ? 'clearFilters' : '')}
      ${rsAll.length > 1 ? `<label class="fl"><span class="smonly">Région</span><select class="sel" id="fRegion" aria-label="Filtrer par région"><option value="">Toutes les régions</option>${rsAll.map(g => `<option value="${esc(regionVal(g))}" ${S.regionFilter === regionVal(g) ? 'selected' : ''}>${esc(g.name)} · ${g.n} séq.</option>`).join('')}</select></label>` : ''}
      ${vsAll.length > 1 ? `<label class="fl"><span class="smonly">Lieu</span><select class="sel" id="fVille" aria-label="Filtrer par lieu"><option value="">Tous les lieux</option>${vsAll.filter(v => !hasRegion() || regionMatch(v.rk, S.regionFilter)).map(v => `<option value="${esc(lieuVal(v))}" ${S.villeFilter === lieuVal(v) ? 'selected' : ''}>${esc(v.name)} · ${v.n} séq.</option>`).join('')}</select></label>` : ''}
      <label class="fl"><span class="smonly">Décor</span><select class="sel" id="fDecor" aria-label="Filtrer par décor"><option value="">Tous les décors</option>${(hasVille() ? vsAll.filter(v => lieuMatch(v.key, S.villeFilter)).map(v => `<optgroup label="${esc(v.name)}">${v.decors.filter(d => d.name !== '(sans décor)').map(d => `<option value="${esc(d.dk)}" ${d.dk === S.decorFilter ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</optgroup>`).join('') : decorStats().filter(d => d.name !== '(sans décor)').sort((a, b) => a.name.localeCompare(b.name, 'fr')).map(d => `<option value="${esc(d.dk)}" ${d.dk === S.decorFilter ? 'selected' : ''}>${esc(d.name)}</option>`).join(''))}</select></label>
      <label class="fl"><span class="smonly">Effet</span><select class="sel" id="fEff" aria-label="Filtrer par effet">${effOpts.map(([v, l]) => `<option value="${v}" ${v === S.effFilter ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${tgs.length ? `<label class="fl"><span class="smonly">Date de tournage</span><select class="sel" id="fTour" aria-label="Filtrer par date de tournage"><option value="">Toutes les dates de tournage</option>${tgs.map(g => `<option value="${esc(g.key)}" ${g.key === S.tourFilter ? 'selected' : ''}>${esc(g.label)} · ${g.seqs.length} séq.</option>`).join('')}<option value="_none" ${S.tourFilter === '_none' ? 'selected' : ''}>Sans date de tournage</option></select></label>` : ''}
      ${emptyNames.length ? `<span class="hint nosm">Colonnes vides masquées : ${emptyNames.map(esc).join(', ')}</span>` : ''}
    ${sheetFoot('Voir ' + rows.length + ' séquence' + (rows.length > 1 ? 's' : ''))}</div>
    ${afBar}
    <div class="tablewrap big"><table class="dep"><thead><tr><th class="first${hc[r.seq] ? ' colored' : ''}"${cellStyle(hc[r.seq])}>Séq.</th>${shown.map(c => `<th class="${hc[c.key] ? 'colored' : ''}"${cellStyle(hc[c.key])}>${esc(c.name)}</th>`).join('')}${S.snap.scen ? '<th title="Estimé d’après la position des intitulés dans le PDF">Pages (estimé)</th>' : ''}</tr></thead><tbody>`;
  const sep = multiEp() && S.ep === '';
  const nCols = shown.length + 1 + (S.snap.scen ? 1 : 0);
  let curEp = null;
  for (const s of rows) {
    if (sep && s.ep !== curEp) { curEp = s.ep; const n = rows.filter(x => x.ep === curEp).length; h += `<tr class="epsep" data-act="ep" data-val="${curEp}"><td colspan="${nCols}"><span class="epname">${esc(epName(curEp))}</span> <span class="num">${n} séq.</span> <span class="epgo">Afficher seulement cet épisode →</span></td></tr>`; }
    const rc = s.colors || {};
    h += `<tr id="row-${s.hash}" data-act="row" data-h="${s.hash}" class="${s.cls}"><td class="first${rc[r.seq] ? ' colored' : ''}"${cellStyle(rc[r.seq])}><span class="sw"></span>${esc(s.label)}</td>${shown.map(c => {
      let v = s.cells ? s.cells[c.key] : (s.cells0 ? s.cells0[c.key] || '' : '');
      if (!s.cells && c.key === r.decor) v = s.decor; if (!s.cells && c.key === r.sousDecor) v = s.sous;
      const col = rc[c.key];
      const cl = [/question/i.test(c.name) && v && !col ? 'q' : '', col ? 'colored' : '', c.key === r.action ? 'wide' : '', c.key === r.effet || c.key === r.chrono || c.key === r.tournage ? 'narrow' : ''].join(' ').trim();
      return `<td class="${cl}"${cellStyle(col)}>${esc(v)}${(c.key === r.effet || c.key === '_e') ? ecartBadge(s) : ''}</td>`;
    }).join('')}${S.snap.scen ? `<td class="num">${s.scene ? esc(eighthsLabel(s.scene.eighths)) : '—'}</td>` : ''}</tr>`;
  }
  h += `<tr class="end"><td colspan="${shown.length + 1 + (S.snap.scen ? 1 : 0)}">Fin du dépouillement · ${rows.length} ligne${rows.length > 1 ? 's' : ''}</td></tr>`;
  h += '</tbody></table></div><div class="cards">';
  const act = r.action;
  curEp = null;
  for (const s of rows) h += (sep && s.ep !== curEp ? (curEp = s.ep, `<button class="epcard" type="button" data-act="ep" data-val="${s.ep}"><span>${esc(epName(s.ep))}</span><span class="num">${rows.filter(x => x.ep === s.ep).length} séq. →</span></button>`) : '') + `<a class="result" id="card-${s.hash}" href="#${s.hash}">${stripHTML(s)}${s.cells && act && s.cells[act] ? `<div class="hits"><div class="hit"><span class="v">${esc(s.cells[act])}</span></div></div>` : ''}</a>`;
  return h + '</div>';
}
function flashRow() {
  if (!S.flashId) return;
  const id = S.flashId; S.flashId = null;
  requestAnimationFrame(() => {
    const el = document.getElementById('row-' + id);
    const card = document.getElementById('card-' + id);
    const target = el && el.offsetParent ? el : card;
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); }
  });
}

