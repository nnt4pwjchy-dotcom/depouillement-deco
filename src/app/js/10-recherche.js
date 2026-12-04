function viewSearch() {
  const q = S.q;
  if (!q) {
    const decs = topDecors(4).map(d => d.name);
    const samples = [S.seqs[0] && S.seqs[0].label, ...decs.slice(0, 2), (S.seqs.find(s => s.chars.length) || {}).chars?.[0]].filter(Boolean).slice(0, 5);
    return `<div class="view-title"><h1>Recherche</h1><span class="hint">${S.seqs.length} séquences · ${S.snap.scen ? 'scénario et dépouillement' : 'dépouillement seul'}</span></div>
      <div class="empty"><h2>Cherche dans le scénario et le dépouillement à la fois</h2><p>Tape un numéro de séquence (Entrée pour l’ouvrir directement), un décor, un objet ou un personnage. Plusieurs mots : les séquences qui contiennent tous les mots.</p><p>Le nom d’une colonne (${esc(depCols().filter(c => !c.role).slice(0, 4).map(c => c.name.toLowerCase()).join(', '))}…) affiche toutes les séquences où elle est remplie.</p>
      <div class="tips">${samples.map(v => `<button data-act="try" data-val="${esc(v)}">${esc(v)}</button>`).join('')}</div></div>${recentHTML()}`;
  }
  // « ép 2 », « épisode 2 », « E2 » : raccourci vers le filtre d'épisode
  const em = /^(?:[ée]p(?:isode)?|e)\.?\s*(\d{1,2})$/i.exec(q.trim());
  if (em && multiEp() && S.eps.includes(+em[1])) {
    const e = +em[1], n = S.all.filter(x => x.ep === e).length;
    return `<div class="view-title"><h1>Recherche</h1></div><div class="results"><a class="result epjump" href="#sequences" data-act="ep" data-val="${e}" data-go="sequences" data-clear="1"><div class="strip"><span class="sw"></span><span class="seqnum num">${esc(epName(e).toUpperCase())}</span><span class="slug"><span class="where">Afficher l’épisode ${e} dans tous les onglets</span><span class="meta">${n} séquences</span></span></div></a></div>`;
  }
  const ts = terms(q);
  const ex = exactSeq(q);
  const looksNum = /^\d{1,4}\s*[a-z]{0,2}$/i.test(q) || /^\d{1,4}\s*(bis|ter)$/i.test(q);
  if (looksNum && ex) {
    return `<div class="view-title"><h1>Recherche</h1></div><div class="summary">Séquence <b>${esc(ex.label)}</b> · Entrée pour l’ouvrir</div><div class="results"><a class="result" href="#${ex.hash}">${stripHTML(ex, '<span class="chip ink">N° exact</span>')}${ex.cells && roles().action && ex.cells[roles().action] ? `<div class="hits"><div class="hit"><span class="k">Action</span><span class="v">${esc(ex.cells[roles().action])}</span></div></div>` : ''}</a></div>`;
  }
  // nom de colonne tapé : toutes les séquences où cette colonne est remplie, en premier
  const cmatch = S.scope !== 'scene' ? columnsMatching(q) : [];
  const colRes = cmatch.length ? S.seqs.filter(s => s.cells && cmatch.some(c => s.cells[c.key])) : [];
  const inCol = new Set(colRes);
  const res = [];
  let nScene = 0, nDep = 0;
  for (const s of S.seqs) {
    if (inCol.has(s)) continue;
    const inScene = s.scene && ts.every(t => s.fScene.includes(t) || s.fHead.includes(t) || s.fChars.includes(t));
    const inDep = !!s.cells && ts.every(t => s.fDep.includes(t));
    const any = ts.every(t => s.fScene.includes(t) || s.fDep.includes(t) || s.fHead.includes(t) || s.fChars.includes(t));
    const ok = S.scope === 'scene' ? inScene : S.scope === 'dep' ? inDep : (any || s === ex);
    if (!ok) continue;
    if (inScene) nScene++; if (inDep) nDep++;
    res.push({ s, inScene, inDep });
  }
  if (ex && !res.some(r => r.s === ex) && S.scope === 'all') res.unshift({ s: ex, inScene: !!ex.scene, inDep: !!ex.cells });
  if (ex) { const i = res.findIndex(r => r.s === ex); if (i > 0) res.unshift(res.splice(i, 1)[0]); }
  const hasScen = !!S.snap.scen;
  const scopeBtns = [['all', 'Partout'], ['scene', 'Scénario'], ['dep', 'Dépouillement']].map(([v, l]) => `<button data-act="scope" data-val="${v}" aria-pressed="${S.scope === v}">${l}</button>`).join('');
  const colNames = cmatch.map(c => c.name).join(' / ');
  const epNote = S.ep !== '' ? `<span class="hint">Dans l’${esc(epName(+S.ep).replace('Ép.', 'épisode'))} seulement · <a href="#recherche" data-act="ep" data-val="">chercher dans tous les épisodes</a></span>` : '';
  let out = `<div class="view-title"><h1>Recherche</h1></div>
    <div class="filters"><div class="seg" role="group" aria-label="Où chercher">${scopeBtns}</div>${epNote}</div>
    <div class="summary">${cmatch.length ? `<b class="num">${colRes.length}</b> séquence${colRes.length > 1 ? 's' : ''} avec la colonne <b>${esc(colNames)}</b> remplie${res.length ? ` · <span class="num">${res.length}</span> autre${res.length > 1 ? 's' : ''} où « ${esc(q)} » apparaît` : ''}`
      : `<b class="num">${res.length}</b> séquence${res.length > 1 ? 's' : ''} pour « ${esc(q)} »${hasScen ? ` · <span class="num">${nScene}</span> au scénario · <span class="num">${nDep}</span> au dépouillement` : ''}`}</div>`;
  // répartition par personnage (suivi d'objet)
  if (hasScen && res.length > 1 && !ex) {
    const cc = {};
    res.forEach(r => r.s.chars.forEach(c => { cc[c] = (cc[c] || 0) + 1; }));
    const list = Object.entries(cc).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (list.length) {
      const mx = list[0][1];
      out += `<details class="charsplit"><summary>Personnages présents dans ces séquences (estimé d’après le PDF)</summary><div class="bars">${list.map(([n, v]) => `<div class="bar"><span class="name">${esc(n)}</span><span class="num">${v} séq.</span><span class="track"><i style="width:${(v / mx * 100).toFixed(0)}%"></i></span></div>`).join('')}</div></details>`;
    }
  }
  if (cmatch.length) {
    out += colRes.length ? `<div class="results">${colRes.slice(0, 200).map(s => `<a class="result" href="#${s.hash}">${stripHTML(s)}<div class="hits">${cmatch.filter(c => s.cells[c.key]).map(c => `<div class="hit"><span class="k"><mark>${esc(c.name)}</mark></span><span class="v">${esc(s.cells[c.key])}</span></div>`).join('')}${roles().action && s.cells[roles().action] ? `<div class="hit"><span class="k">Action</span><span class="v">${esc(s.cells[roles().action])}</span></div>` : ''}</div></a>`).join('')}</div>`
      : `<div class="empty"><h2>Colonne ${esc(colNames)} vide</h2><p>Aucune séquence n’a encore cette colonne remplie dans le dépouillement.</p></div>`;
    if (!res.length) return out;
    out += `<h2 class="label" style="margin:18px 0 8px">Autres séquences où « ${esc(q)} » apparaît</h2>`;
  }
  if (!res.length && S.ep !== '') {
    const elsewhere = S.all.filter(x => x.ep !== +S.ep && ts.every(t => x.fScene.includes(t) || x.fDep.includes(t) || x.fHead.includes(t) || x.fChars.includes(t)));
    if (elsewhere.length) {
      const by = {}; elsewhere.forEach(x => { by[x.ep] = (by[x.ep] || 0) + 1; });
      return out + `<div class="empty"><h2>Rien dans l’${esc(epName(+S.ep).replace('Ép.', 'épisode'))}</h2><p>« ${esc(q)} » apparaît dans d’autres épisodes : ${Object.entries(by).map(([e, n]) => `${esc(epName(+e))} (${n})`).join(', ')}.</p><div class="tips"><button class="btn primary" data-act="ep" data-val="">Chercher dans tous les épisodes</button></div></div>`;
    }
  }
  if (!res.length) return out + `<div class="empty"><h2>Aucun résultat</h2><p>Vérifie l’orthographe ou essaie un mot plus court (« télé » trouve aussi « téléphone »). Les accents et majuscules sont ignorés.</p></div>`;
  out += '<div class="results">';
  for (const { s, inScene, inDep } of res.slice(0, 150)) {
    const hits = [];
    if (s.cells) for (const c of depCols()) {
      const v = s.cells[c.key];
      if (v && ts.some(t => P.fold(v).includes(t))) hits.push(`<div class="hit"><span class="k">${esc(c.name)}</span><span class="v">${hl(v, ts)}</span></div>`);
    }
    if (s.scene && s.scene.text && S.scope !== 'dep') {
      const sn = snippets(s.scene.text, ts);
      if (sn.html.length) hits.push(`<div class="hit script"><span class="k">Scénario${sn.count > 1 ? ' · ' + sn.count : ''}</span><span class="v">${sn.html.join('<br>')}</span></div>`);
    }
    const flags = [];
    if (hasScen && s.cells && inScene && !inDep && S.scope !== 'dep') flags.push('<span class="chip warn">Au scénario, absent du dépouillement</span>');
    if (hasScen && !s.scene) flags.push(hasPdf(s.ep) ? '<span class="chip">Pas dans le scénario</span>' : `<span class="chip">Pas de PDF pour l’${esc(epName(s.ep).replace('Ép.', 'épisode'))}</span>`);
    if (!s.cells) flags.push('<span class="chip warn">Pas de ligne au dépouillement</span>');
    out += `<a class="result" href="#${s.hash}">${stripHTML(s, s === ex ? '<span class="chip ink">N° exact</span>' : '')}${hits.length ? `<div class="hits">${hits.join('')}</div>` : ''}${flags.length ? `<div class="flags">${flags.join('')}</div>` : ''}</a>`;
  }
  if (res.length > 150) out += `<p class="hint">150 premiers résultats affichés. Ajoute un mot pour affiner.</p>`;
  return out + '</div>';
}

function scriptHTML(text, ts) {
  const paras = String(text || '').split('\n');
  let out = '', prevCue = false;
  for (const p of paras) {
    const core = p.replace(/\s*\(.*?\)\s*/g, ' ').trim();
    const cue = core.length > 1 && core.length <= 30 && /^[A-ZÀ-ÖØ-Þ0-9' .\-]+$/.test(core) && /[A-ZÀ-ÖØ-Þ]{2}/.test(core) && core.split(/\s+/).length <= 4;
    if (cue) out += `<p class="cue">${hl(p, ts)}</p>`;
    else if (prevCue || /^\(.*\)$/.test(p.trim())) out += `<p class="dlg">${hl(p, ts)}</p>`;
    else out += `<p>${hl(p, ts)}</p>`;
    prevCue = cue || (prevCue && /^\(.*\)$/.test(p.trim()));
  }
  return out;
}

