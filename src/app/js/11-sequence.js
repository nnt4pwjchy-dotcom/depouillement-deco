// page séquence (maquette validée le 26/11/2026) : bandeau décor / sous-décor avec navigation,
// lien fiche décor et autres séquences du décor, dépouillement en deux volets (contexte, besoins déco),
// champs vides repliés, scénario collant à côté
function seqBand(s, prev, next) {
  const r = roles();
  const dcol = s.colors && S.snap && S.snap.dep ? s.colors[r.decor] : null;
  const chrono = r.chrono && s.cells ? (s.cells[r.chrono] || '').trim() : '';
  const meta = [multiEp() ? `<b>${esc(epName(s.ep).toUpperCase())}</b>` : '', s.ie || s.mo ? esc(effLabel(s, ' · ')) : '', chrono ? 'Chrono ' + esc(chrono) : '',
    s.tour ? 'Tournage ' + esc(tourLabel(s)) : '', s.scene && s.scene.eighths ? 'Durée ' + esc(estLabel(s.scene.eighths)) : '', s.scene && s.scene.page ? 'p. ' + s.scene.page : ''].filter(Boolean);
  const days = S.fds && S.fds.bySeq ? (S.fds.bySeq[s.id] || []) : [];
  const chips = (s.chars.length ? '<span class="estl" title="Noms en capitales repérés avant les dialogues du PDF">Personnages (estimé)</span>' : '') + s.chars.map(c => `<a class="chip ink" href="#recherche" data-act="try" data-val="${esc(c)}">${esc(c)}</a>`).join('')
    + days.map(day => `<a class="chip" href="#fds-${day.key}">${day.kind === 'prev' ? 'Prévu ' : 'Tournage '}${esc(dayShort(day))}</a>`).join('');
  const nav = `<div class="bnav">${prev ? `<a class="btn small" href="#${prev.hash}" title="Séquence précédente">← <span class="lg">Séq. </span>${esc(prev.label)}</a>` : ''}${next ? `<a class="btn small" href="#${next.hash}" title="Séquence suivante"><span class="lg">Séq. </span>${esc(next.label)} →</a>` : ''}</div>`;
  let foot = '';
  const d = s.decor ? decorStats(S.all).find(x => x.dk === s.dk) : null;
  if (s.decor) {
    const info = infoFor(s);
    const others = d ? d.seqs.filter(x => x !== s) : [];
    foot = `<div class="bfoot">${d ? `<a href="#${decorHash(d)}" class="bdecor">Fiche décor ${esc(s.decor)}${info && info.adresse ? ' · ' + esc(info.adresse.split('\n')[0]) : ''} →</a>` : ''}
      <span>${others.length ? `${others.length} autre${others.length > 1 ? 's' : ''} séquence${others.length > 1 ? 's' : ''} dans ce décor : <span class="seqs">${others.map(x => `<a class="seqlink ${x.cls}" href="#${x.hash}">${esc(x.label)}</a>`).join('')}</span>` : 'Seule séquence dans ce décor.'}</span></div>`;
  }
  return `<div class="sband frame">
      <div class="brow"><span class="seqnum num"${cellStyle(dcol)}>${esc(s.label)}</span>
        <div class="bmain"><h1 class="bdec">${d ? `<a href="#${decorHash(d)}">${esc(s.decor)}<span class="smonly" aria-hidden="true"> ›</span></a>` : esc(s.decor || 'Décor non renseigné')}</h1>${s.sous ? `<div class="bsub">↳ ${esc(s.sous)}</div>` : ''}
          ${meta.length ? `<div class="bmeta">${meta.map(m => `<span>${m}</span>`).join('')}</div>` : ''}
          ${s.ecart && s.ecart.length ? `<div class="ecartbox" role="note"><b>⚠ Écart avec le scénario</b> ${s.ecart.map(x => `<span>${esc(x.k)} : le dépouillement indique <b>${esc(x.dep)}</b>, le scénario <b>${esc(x.scen)}</b>.</span>`).join(' ')} <span class="hint">L’outil affiche le dépouillement.</span></div>` : ''}
          ${s.epAlert && s.epAlert.length ? `<div class="ecartbox epbox" role="note"><b>⚠ Règle des épisodes</b> ${s.epAlert.map(t => `<span>${esc(t)}.</span>`).join(' ')} <span class="hint">Rattachée à l’${esc(epName(s.ep).replace('Ép.', 'épisode'))}. Vérifie le numéro ou la règle dans PARAMETRES.</span></div>` : ''}
          ${chips ? `<div class="chars">${chips}</div>` : ''}</div>
        ${nav}</div>
      ${foot}</div>`;
}
function viewSeq() {
  const s = S.byId[S.seqHash];
  if (!s) return `<div class="empty"><h2>Séquence introuvable</h2><p>Elle n’existe pas dans la version actuelle. Elle a peut-être été renumérotée.</p><div class="tips"><a class="btn" href="#sequences">Voir le dépouillement</a></div></div>`;
  const ts = S.q && exactSeq(S.q) !== s ? terms(S.q).filter(t => t.length > 1) : [];
  const lst = S.seqs.includes(s) ? S.seqs : S.all, k = lst.indexOf(s);
  const prev = lst[k - 1], next = lst[k + 1];
  const cols = depCols(), r = roles();
  // déjà dans le bandeau : numéro, décor, sous-décor, effet, chrono, date de tournage
  const skip = new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage].filter(Boolean));
  const ctxKeys = [r.ville, r.region, r.action].filter(Boolean);
  const dd = c => `<dt>${esc(c.name)}</dt><dd class="${/question/i.test(c.name) ? 'q' : ''}">${hl(s.cells[c.key], ts)}</dd>`;
  const ctx = [], needs = [], emptyCols = [];
  if (s.cells) {
    for (const key of ctxKeys) { const c = cols.find(x => x.key === key); if (!c) continue; if (s.cells[key]) ctx.push(dd(c)); else emptyCols.push(c.name); }
    for (const c of cols) {
      if (skip.has(c.key) || ctxKeys.includes(c.key)) continue;
      if (s.cells[c.key]) needs.push(dd(c)); else emptyCols.push(c.name);
    }
  }
  const body = !s.cells ? '<p class="hint">Cette séquence n’a pas de ligne dans le dépouillement.</p>'
    : !ctx.length && !needs.length ? '<p class="hint">Ligne présente, aucune colonne remplie.</p>'
    : `<dl class="fields">${ctx.join('')}${needs.length ? `<div class="fsep"><i></i>Besoins déco</div>${needs.join('')}` : ''}</dl>`;
  const foot = s.cells ? `<div class="pfoot">${emptyCols.length ? `<details class="empties"><summary>${emptyCols.length} champ${emptyCols.length > 1 ? 's' : ''} vide${emptyCols.length > 1 ? 's' : ''} ▸</summary><p>${emptyCols.map(esc).join(', ')}</p></details>` : '<span></span>'}
      <span class="rowref num">${s.row ? 'Ligne ' + s.row + ' · ' : ''}<a href="#sequences" data-act="intable" data-h="${s.hash}">voir dans le tableau</a></span></div>` : '';
  addRecent('Séq. ' + s.label, s.hash);
  const tab = S.seqTab === 'scn' ? 'scn' : 'dep';
  const tabs = `<div class="mtabs smonly"><button type="button" data-act="seqTab" data-val="dep" aria-pressed="${tab === 'dep'}">Dépouillement</button><button type="button" data-act="seqTab" data-val="scn" aria-pressed="${tab === 'scn'}">Scénario${s.scene ? ' · p. ' + s.scene.page : ''}</button></div>`;
  const sb = x => x ? `<span class="sbn num">Séq. ${esc(x.label)}</span><span class="sbd">${esc(x.decor || '')}</span>` : '<span class="sbd">—</span>';
  const seqbar = `<nav class="seqbar smonly" aria-label="Séquence précédente et suivante">${prev ? `<a href="#${prev.hash}" class="sbp"><b aria-hidden="true">‹</b><span>${sb(prev)}</span></a>` : '<span class="sbp off"><span class="sbd">Début</span></span>'}${next ? `<a href="#${next.hash}" class="sbx"><span>${sb(next)}</span><b aria-hidden="true">›</b></a>` : '<span class="sbx off"><span class="sbd">Fin</span></span>'}</nav>`;
  return `${seqBand(s, prev, next)}${tabs}
    <div class="detail st-${tab}" style="margin-top:14px">
      <section class="panel deppanel"><h2>Dépouillement</h2>${body}${foot}</section>
      <section class="panel scriptpanel"><h2>Scénario${s.scene ? ' · page ' + s.scene.page : ''}</h2>
        ${s.scene ? `<div class="script"><p class="slugline">${hl(s.scene.heading, ts)}</p>${scriptHTML(s.scene.text, ts)}</div>` : `<p class="hint">${S.snap.scen && !hasPdf(s.ep) ? 'Pas encore de scénario importé pour l’' + esc(epName(s.ep).replace('Ép.', 'épisode')) + '.' : S.snap.scen ? 'Séquence absente du scénario publié.' : 'Aucun scénario publié pour l’instant.'}</p>`}
      </section>
    </div>${seqbar}`;
}

