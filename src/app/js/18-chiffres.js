// ---------- onglet Chiffres ----------
// Maquette validée le 26/11/2026 : tuiles, tableau par épisode (ligne dépliable), où on tourne,
// décors les plus utilisés, décors récurrents, taux de remplissage des colonnes.
const REG_COLORS = ['#E0875B', '#5B7BE0', '#4FAE85', '#D9B53A', '#C761B5', '#5BB5D9', '#9A6BE0', '#E05B6E'];
const FR_REGIONS = ['auvergne-rhone-alpes', 'bourgogne-franche-comte', 'bretagne', 'centre-val de loire', 'corse', 'grand est', 'hauts-de-france', 'ile-de-france', 'normandie', 'nouvelle-aquitaine', 'occitanie', 'pays de la loire', "provence-alpes-cote d'azur", 'guadeloupe', 'martinique', 'guyane', 'la reunion', 'mayotte', 'paca', 'idf', 'aura'];
const FX4 = [['sq-ij', 'INT · JOUR', '#FFFFFF'], ['sq-in', 'INT · NUIT', '#6F98F0'], ['sq-ej', 'EXT · JOUR', '#F6CF3F'], ['sq-en', 'EXT · NUIT', '#59B884']];
function chScope() {
  return S.seqs.filter(s => (!hasRegion() || regionMatch(s.rk, S.chRegion)) && (!hasVille() || lieuMatch(s.vk, S.chLieu)));
}
function chStack(parts) {
  const tot = parts.reduce((a, p) => a + p.n, 0);
  return tot ? `<div class="chstack">${parts.filter(p => p.n).map(p => `<i title="${esc(p.label)} : ${p.v}" style="flex:${p.n};background:${p.c}"></i>`).join('')}</div>
    <div class="chleg">${parts.filter(p => p.n).map(p => `<span><i style="background:${p.c}"></i>${esc(p.label)} <b class="num">${p.v}</b></span>`).join('')}</div>` : '<p class="hint">Rien à afficher.</p>';
}
function chPips(list) {
  if (!multiEp()) return '';
  const on = new Set(list.map(s => s.ep));
  return `<span class="pips" aria-label="Épisodes ${[...on].sort((a, b) => a - b).join(', ')}">${S.eps.filter(e => e).map(e => `<i class="${on.has(e) ? 'on' : ''}">${e}</i>`).join('')}</span>`;
}
function viewChiffres() {
  const hasScen = !!S.snap.scen && S.all.some(s => s.scene && s.scene.eighths);
  if (!hasScen) S.chUnit = 'seq';
  const pages = S.chUnit === 'pages';
  const W = s => pages ? (s.scene ? s.scene.eighths || 0 : 0) : 1;
  const sum = l => l.reduce((a, s) => a + W(s), 0);
  const fmt = n => pages ? (eighthsLabel(n) || '0 p.') : String(n);
  const unit = pages ? 'Pages (estimé)' : 'Séq.';
  const L = chScope();
  const cols = depCols(), r = roles();
  // couleurs des régions, dans l'ordre de leur poids sur toute la série
  const rsAll = hasRegion() ? regionStats(S.all) : [];
  const rColor = {}; rsAll.forEach((g, i) => { rColor[g.key] = g.key ? REG_COLORS[i % REG_COLORS.length] : '#C9CDD4'; });
  // décors : première apparition dans la série (ordre des épisodes)
  const first = {}; S.all.slice().sort((a, b) => (a.ep || 99) - (b.ep || 99)).forEach(s => { if (s.dk && !(s.dk in first)) first[s.dk] = s.ep; });
  const ds = decorStats(L).filter(d => d.name !== '(sans décor)');
  const rec = multiEp() ? ds.filter(d => new Set(d.seqs.map(s => s.ep)).size >= 3).sort((a, b) => new Set(b.seqs.map(s => s.ep)).size - new Set(a.seqs.map(s => s.ep)).size || sum(b.seqs) - sum(a.seqs)) : [];
  const regs = hasRegion() ? [...new Set(L.map(s => s.rk).filter(Boolean))] : [];
  const nFr = regs.filter(k => FR_REGIONS.includes(k.replace(/’/g, "'"))).length;
  const qs = L.reduce((a, s) => a + s.questions.length, 0);
  const lieux = new Set(L.map(s => s.vk).filter(Boolean)).size;
  const tile = (v, t, sub, href, act) => `<${href ? `a href="${href}"${act || ''}` : 'div'} class="tile"${href ? ' style="text-decoration:none;color:inherit"' : ''}><div class="n num">${v}</div><div class="t">${t}</div>${sub ? `<div class="ts">${sub}</div>` : ''}</${href ? 'a' : 'div'}>`;
  // ---- filtres
  const rsL = hasRegion() ? regionStats(S.seqs) : [];
  const vsL = hasVille() ? villeStats(S.seqs).filter(v => !hasRegion() || regionMatch(v.rk, S.chRegion)) : [];
  if (S.chLieu && !vsL.some(v => lieuVal(v) === S.chLieu)) S.chLieu = '';
  const filt = `<div class="filters chfilters">
      ${rsL.length > 1 ? `<select class="sel" id="chRegion" aria-label="Région"><option value="">Toutes les régions</option>${rsL.map(g => `<option value="${esc(regionVal(g))}" ${S.chRegion === regionVal(g) ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` : ''}
      ${vsL.length > 1 ? `<select class="sel" id="chLieu" aria-label="Lieu"><option value="">Tous les lieux</option>${vsL.map(v => `<option value="${esc(lieuVal(v))}" ${S.chLieu === lieuVal(v) ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : ''}
      <span class="chunit"><span class="label">Compter en</span><span class="seg" role="group" aria-label="Unité"><button data-act="chUnit" data-val="seq" aria-pressed="${!pages}">Séquences</button><button data-act="chUnit" data-val="pages" aria-pressed="${pages}" ${hasScen ? 'title="Durées estimées d’après la position des intitulés dans le PDF"' : 'disabled title="Disponible après l’import des PDF"'}>Pages (estimé)</button></span></span>
    </div>`;
  // ---- tuiles
  const tiles = `<div class="tiles">
      ${tile(L.length, 'séquences', multiEp() && S.ep === '' ? new Set(L.map(s => s.ep)).size + ' épisodes' : pages ? estLabel(sum(L)) : '')}
      ${tile(ds.length, 'décors', hasVille() ? 'dans ' + lieux + ' lieu' + (lieux > 1 ? 'x' : '') : '')}
      ${hasRegion() ? tile(regs.length, 'régions et pays', nFr + ' région' + (nFr > 1 ? 's' : '') + ' française' + (nFr > 1 ? 's' : '') + ', ' + (regs.length - nFr) + ' pays') : ''}
      ${multiEp() ? tile(rec.length, 'décors récurrents', 'dans 3 épisodes et plus') : ''}
      ${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'colonnes Questions vides', '#questions')}
    </div>`;
  // ---- par épisode
  let epHTML = '';
  if (multiEp()) {
    const epsIn = [...new Set(L.map(s => s.ep))].sort((a, b) => (a || 99) - (b || 99));
    const decoCols = cols.filter(c => !c.role && !/question|notes?$/i.test(P.fold(c.name)));
    const row = e => {
      const l = L.filter(s => s.ep === e), dk = new Set(l.map(s => s.dk).filter(Boolean));
      const nouveaux = [...dk].filter(k => first[k] === e).length;
      const villes = new Set(l.map(s => s.vk).filter(Boolean)).size;
      const ext = l.filter(s => s.ie === 'EXT').length;
      const rem = l.filter(s => s.cells && decoCols.some(c => s.cells[c.key])).length;
      const open = S.chOpen === e || (S.ep !== '' && epsIn.length === 1);
      return { e, l, open, html: `<tr class="chrow${open ? ' open' : ''}" data-act="chOpen" data-val="${e}"><td class="first"><span class="car" aria-hidden="true">${open ? '▾' : '▸'}</span>${esc(epName(e))}</td><td class="num"><b>${esc(fmt(sum(l)))}</b></td><td class="num">${dk.size}</td><td class="num">${nouveaux}</td>${hasVille() ? `<td class="num">${villes}</td>` : ''}<td class="num">${l.length ? Math.round(ext / l.length * 100) : 0} %</td><td class="remc"><span class="rem"><span class="track"><i style="width:${l.length ? rem / l.length * 100 : 0}%"></i></span><span class="num">${rem}/${l.length}</span></span></td></tr>`,
        card: `<button type="button" class="chcard${open ? ' open' : ''}" data-act="chOpen" data-val="${e}"><span class="ct"><b>${esc(epName(e))}</b><span class="num">${esc(fmt(sum(l)))} ${pages ? '' : 'séq.'}</span></span><span class="cg num"><span><b>${dk.size}</b> décors</span><span><b>${nouveaux}</b> nouveaux</span>${hasVille() ? `<span><b>${villes}</b> villes</span>` : ''}<span><b>${l.length ? Math.round(ext / l.length * 100) : 0} %</b> ext.</span></span><span class="rem"><span class="track"><i style="width:${l.length ? rem / l.length * 100 : 0}%"></i></span><span class="num">dépouillé ${rem}/${l.length}</span></span></button>` };
    };
    const detail = x => {
      const rg = hasRegion() ? regionStats(x.l).map(g => ({ label: g.name, n: sum(g.lieux.flatMap(v => v.decors.flatMap(d => d.seqs))), v: fmt(sum(g.lieux.flatMap(v => v.decors.flatMap(d => d.seqs)))), c: rColor[g.key] || '#C9CDD4' })) : [];
      const fx = FX4.map(([k, lab, c]) => { const ll = x.l.filter(s => s.cls === k); return { label: lab, n: sum(ll), v: fmt(sum(ll)), c }; });
      return `<div class="chdetail">${rg.length ? `<div><div class="label">Régions</div>${chStack(rg)}</div>` : ''}<div><div class="label">Effets</div>${chStack(fx)}</div>
        ${S.ep === '' ? `<p><a href="#chiffres" data-act="ep" data-val="${x.e}">Afficher l’${esc(epName(x.e).replace('Ép.', 'épisode'))} dans tous les onglets →</a></p>` : ''}</div>`;
    };
    const rows = epsIn.map(row);
    const nc = 6 + (hasVille() ? 1 : 0);
    epHTML = `<section class="panel"><h2>Par épisode</h2>
      <div class="tablewrap chtablewrap"><table class="dep chtable"><thead><tr><th class="first">Épisode</th><th>${unit}</th><th>Décors</th><th>Nouveaux</th>${hasVille() ? '<th>Villes</th>' : ''}<th>Ext.</th><th>Dépouillement rempli</th></tr></thead><tbody>
      ${rows.map(x => x.html + (x.open ? `<tr class="chdet"><td colspan="${nc}">${detail(x)}</td></tr>` : '')).join('')}</tbody></table></div>
      <div class="chcards">${rows.map(x => x.card + (x.open ? detail(x) : '')).join('')}</div>
      <p class="hint" style="margin:10px 0 0">Nouveaux = décors qui apparaissent pour la première fois dans la série. Rempli = lignes avec au moins une colonne déco. Clic sur un épisode pour le détail.${hasScen ? '' : ' Les pages seront disponibles après l’import des PDF.'}</p></section>`;
  } else {
    const fx = FX4.map(([k, lab, c]) => { const ll = L.filter(s => s.cls === k); return { label: lab, n: sum(ll), v: fmt(sum(ll)), c }; });
    epHTML = `<section class="panel"><h2>Effets</h2>${chStack(fx)}</section>`;
  }
  // ---- où on tourne
  let whereHTML = '';
  const groups = hasRegion() ? regionStats(L).map(g => ({ name: g.name, key: g.key, color: rColor[g.key] || '#C9CDD4', seqs: g.lieux.flatMap(v => v.decors.flatMap(d => d.seqs)), villes: g.lieux.filter(v => v.key).length, decors: g.nd, act: `data-act="goRegion" data-val="${esc(regionVal(g))}"` }))
    : hasVille() ? villeStats(L).map((v, i) => ({ name: v.name, key: v.key, color: REG_COLORS[i % REG_COLORS.length], seqs: v.decors.flatMap(d => d.seqs), villes: null, decors: v.decors.filter(d => d.name !== '(sans décor)').length, act: '' })) : [];
  if (groups.length) {
    groups.sort((a, b) => sum(b.seqs) - sum(a.seqs));
    const mx = Math.max(1, ...groups.map(g => sum(g.seqs)));
    whereHTML = `<section class="panel"><h2>Où on tourne · ${hasRegion() ? 'régions et pays' : 'lieux'}</h2><p class="hint" style="margin:0 0 10px">Poids de chaque ${hasRegion() ? 'région' : 'lieu'}, et sa part d’extérieur.</p>
      <div class="where"><div class="wh"><span>${hasRegion() ? 'Région' : 'Lieu'}</span><span>${unit}</span>${hasRegion() ? '<span>Villes</span>' : ''}<span>Décors</span><span>Ext.</span></div>
      ${groups.map(g => `<div class="wr${hasRegion() ? '' : ' nov'}"><span class="wn"><a href="#decors" ${g.act}><i style="background:${g.color}"></i>${esc(g.name)}</a><span class="track"><i style="width:${sum(g.seqs) / mx * 100}%;background:${g.color}"></i></span></span><b class="num">${esc(fmt(sum(g.seqs)))}</b>${hasRegion() ? `<span class="num">${g.villes || '—'}</span>` : ''}<span class="num">${g.decors}</span><span class="num">${g.seqs.length ? Math.round(g.seqs.filter(s => s.ie === 'EXT').length / g.seqs.length * 100) : 0} %</span><span class="wm num">${g.villes != null ? (g.villes || '—') + ' villes · ' : ''}${g.decors} décors · ext. ${g.seqs.length ? Math.round(g.seqs.filter(s => s.ie === 'EXT').length / g.seqs.length * 100) : 0} %</span></div>`).join('')}</div></section>`;
  }
  // ---- décors les plus utilisés
  const top = ds.slice().sort((a, b) => sum(b.seqs) - sum(a.seqs) || b.seqs.length - a.seqs.length).slice(0, 10);
  const mxT = top.length ? Math.max(1, sum(top[0].seqs)) : 1;
  const topHTML = top.length ? `<section class="panel"><h2>Décors les plus utilisés · top ${top.length}</h2>${hasVille() || multiEp() ? `<p class="hint" style="margin:0 0 10px">${[hasVille() ? 'Lieu précisé' : '', multiEp() ? 'épisodes en pastilles' : ''].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase())}.</p>` : ''}
    ${top.map(d => `<div class="trow"><span class="tn"><a href="#${decorHash(d)}">${esc(d.name)}</a>${d.ville ? ` <span class="tl">· ${esc(d.ville)}</span>` : ''}<span class="track"><i style="width:${sum(d.seqs) / mxT * 100}%"></i></span></span>${chPips(d.seqs)}<b class="tc num">${esc(fmt(sum(d.seqs)))}</b></div>`).join('')}
    <p style="margin:10px 0 0;font-size:13px"><a href="#decors">Voir les ${ds.length} décors dans l’onglet Décors →</a></p></section>` : '';
  // ---- décors récurrents
  const recHTML = multiEp() ? `<section class="panel"><h2>Décors récurrents · 3 épisodes et plus</h2>
    ${rec.length ? rec.map(d => `<div class="trow rec"><span class="tn"><a href="#${decorHash(d)}">${esc(d.name)}</a>${d.ville ? ` <span class="tl">· ${esc(d.ville)}</span>` : ''}</span>${chPips(d.seqs)}<span class="tc num">${esc(fmt(sum(d.seqs)))}${pages ? '' : ' séq.'}</span></div>`).join('') : '<p class="hint">Aucun décor n’apparaît dans 3 épisodes ou plus.</p>'}</section>` : '';
  // ---- taux de remplissage
  const withDep = L.filter(s => s.cells);
  const comp = cols.filter(c => !c.role && !/question|notes?$/i.test(P.fold(c.name))).map(c => ({ name: c.name, v: withDep.filter(s => s.cells[c.key]).length })).sort((a, b) => b.v - a.v);
  const fillHTML = `<section class="panel"><h2>Taux de remplissage des colonnes</h2><div class="fill">
    ${comp.map(c => `<div class="frow"><span class="fn">${esc(c.name)}</span><span class="track"><i style="width:${withDep.length ? c.v / withDep.length * 100 : 0}%"></i></span><span class="num">${c.v}/${withDep.length}</span></div>`).join('')}</div></section>`;
  // ---- plan de tournage (si la colonne DATE TOURNAGE est remplie) et personnages (film avec scénario)
  const tgs = r.tournage ? tourGroups() : [];
  const nTour = S.seqs.filter(s => s.tour).length;
  const mxP = tgs.reduce((a, g) => Math.max(a, g.seqs.length), 1);
  const plan = tgs.length ? `<section class="panel"><h2>Plan de tournage · d’après la colonne ${esc((depCols().find(c => c.key === r.tournage) || {}).name || 'DATE TOURNAGE')}</h2>
      <div class="plan">${tgs.map(g => `<div class="pday"><span class="pd num">${esc(g.label)}</span><span class="pbar"><i style="width:${(g.seqs.length / mxP * 100).toFixed(0)}%"></i></span><span class="pn num">${g.seqs.length} séq.${g.e ? ' · ' + estLabel(g.e) : ''}</span><span class="seqs">${g.seqs.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</span></div>`).join('')}</div>
      <p class="hint" style="margin:10px 0 0"><b class="num">${nTour}</b> séquence${nTour > 1 ? 's' : ''} datée${nTour > 1 ? 's' : ''} sur ${S.seqs.length}.${S.seqs.length - nTour ? ` <a href="#sequences" data-act="tourNone">Voir les ${S.seqs.length - nTour} sans date</a>` : ''}</p></section>` : '';
  const chars = {}; L.forEach(s => s.chars.forEach(c => { chars[c] = (chars[c] || 0) + 1; }));
  const charList = Object.entries(chars).sort((a, b) => b[1] - a[1]);
  const charHTML = !multiEp() && charList.length ? `<section class="panel"><h2>Personnages (estimé) · séquences</h2><p class="hint" style="margin:0 0 8px">Noms en capitales repérés avant les dialogues du PDF.</p><div style="display:grid;gap:8px">${charList.slice(0, 12).map(([c, v]) => `<div class="bar"><span class="name">${esc(c)}</span><span class="num">${v}</span><span class="track"><i style="width:${(v / charList[0][1] * 100).toFixed(0)}%"></i></span></div>`).join('')}</div></section>` : '';
  // ---- v4.1 : écarts INT/EXT, JOUR/NUIT entre le dépouillement (affiché) et le scénario
  const ecarts = L.filter(s => s.ecart && s.ecart.length);
  const ecartHTML = !S.snap.scen ? '' : `<section class="panel ecartpanel"><h2>Écarts avec le scénario${ecarts.length ? ' · ' + ecarts.length : ''}</h2>${ecarts.length
    ? `<p class="hint" style="margin:0 0 8px">INT/EXT ou JOUR/NUIT différent entre le dépouillement et le PDF. Les chiffres suivent le dépouillement.</p>${ecarts.map(s => `<div class="trow"><span class="tn"><a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a> ${esc(s.decor)}</span><span class="tl">${esc(ecartText(s))}</span></div>`).join('')}`
    : '<p class="hint" style="margin:0">Aucun écart : INT/EXT et JOUR/NUIT du dépouillement concordent avec le scénario.</p>'}</section>`;
  // ---- jalon 1 : séquences hors de la règle des épisodes (sur toute la série, quel que soit le filtre)
  const epAl = (S.all || []).filter(s => s.epAlert && s.epAlert.length);
  const epRuleHTML = epAl.length ? `<section class="panel ecartpanel eppanel"><h2>Règle des épisodes · ${epAl.length}</h2><p class="hint" style="margin:0 0 8px">Séquences qui sortent de la règle des épisodes. Leur rattachement n’est pas corrigé : vérifie le numéro ou la règle (onglet PARAMETRES du Sheet, ou colonne ÉPISODE).</p>${epAl.map(s => `<div class="trow"><span class="tn"><a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a> ${esc(epName(s.ep))}</span><span class="tl">${esc(s.epAlert.join(' · '))}</span></div>`).join('')}</section>` : '';
  const scope = [S.ep !== '' ? epName(+S.ep) : multiEp() ? 'Tous les épisodes' : '', S.chRegion ? (rsL.find(g => regionVal(g) === S.chRegion) || {}).name : '', S.chLieu ? (vsL.find(v => lieuVal(v) === S.chLieu) || {}).name : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="view-title"><h1>Chiffres</h1><span class="hint">${scope ? scope + ' · ' : ''}Calculés sur la version publiée</span></div>
    ${filt}
    ${tiles}
    <div class="chgrid">
      ${epRuleHTML}${ecartHTML}
      ${epHTML}
      ${plan}
      ${whereHTML || topHTML ? `<div class="grid2">${whereHTML}${topHTML}</div>` : ''}
      <div class="grid2">${recHTML}${fillHTML}${charHTML}</div>
    </div>`;
}

