// ---------- onglet Écrans & animations (maquette du 26/11/2026) ----------
// Lecture seule : colonnes TELEPHONES et ANIMATIONS du dépouillement, recopiées telles quelles.
// Seule règle : la cellule TELEPHONES est coupée aux virgules et aux retours à la ligne (une carte par entrée).
// Pas de type d'animation deviné, pas de rattachement d'une animation à un appareil.
function ecrCols() {
  const cols = depCols();
  const tel = cols.find(c => /^t[ée]l[ée]phones?$/i.test(P.fold(c.name).trim()) || /t[ée]l[ée]phone/i.test(P.fold(c.name)));
  const anim = cols.find(c => /animation/i.test(P.fold(c.name)));
  return { tel: tel ? tel.key : '', telName: tel ? tel.name : 'TELEPHONES', anim: anim ? anim.key : '', animName: anim ? anim.name : 'ANIMATIONS' };
}
function viewEcrans() {
  const ec = ecrCols();
  if (!ec.tel && !ec.anim) return `<div class="empty"><h2>Pas de colonne téléphones ni animations</h2><p>Cet onglet lit les colonnes TELEPHONES et ANIMATIONS du dépouillement.</p></div>`;
  const cell = (s, k) => k && s.cells ? String(s.cells[k] || '').trim() : '';
  const split = v => v.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
  const rows = S.seqs.filter(s => cell(s, ec.tel) || cell(s, ec.anim));
  const dev = {};
  for (const s of rows) {
    const names = split(cell(s, ec.tel));
    for (const n of names) { const k = normKey(n); (dev[k] || (dev[k] = { name: n, seqs: [] })).seqs.push({ s, others: names.filter(x => normKey(x) !== k) }); }
  }
  const devs = Object.values(dev).sort((a, b) => b.seqs.length - a.seqs.length || a.name.localeCompare(b.name, 'fr'));
  const mode = S.ecrMode || store.get('ecrMode') || 'app';
  const nAnim = rows.filter(s => cell(s, ec.anim)).length;
  const where = s => `<div class="where">${esc([effLabel(s), s.ville, s.decor + (s.sous ? ' / ' + s.sous : '')].filter(Boolean).join(' · '))}</div>`;
  const anim = s => cell(s, ec.anim) ? `<div class="an">${esc(cell(s, ec.anim))}</div>` : `<div class="none">${esc(ec.animName)} vide</div>`;
  const head = `<div class="view-title"><h1>Écrans &amp; animations</h1><span class="hint num">${ec.tel ? devs.length + ' entrée' + (devs.length > 1 ? 's' : '') + ' ' + esc(ec.telName) + ' · ' : ''}${rows.length} séquence${rows.length > 1 ? 's' : ''} · ${nAnim} avec animation${S.ep !== '' ? ' · ' + esc(epName(+S.ep)) : ''}</span></div>
    <div class="filters"><div class="seg" role="group" aria-label="Rangement">${ec.tel ? `<button data-act="ecrMode" data-val="app" aria-pressed="${mode !== 'seq'}">Par appareil</button>` : ''}<button data-act="ecrMode" data-val="seq" aria-pressed="${mode === 'seq' || !ec.tel}">Par séquence</button></div></div>`;
  const note = `<p class="hint" style="margin:14px 0 0">Lecture seule : colonnes ${esc(ec.telName)} et ${esc(ec.animName)} du dépouillement, recopiées telles quelles. Une carte par entrée de ${esc(ec.telName)} (cellule coupée aux virgules) ; sous chaque séquence, toute la cellule ${esc(ec.animName)}.</p>`;
  if (!rows.length) return head + `<div class="empty"><h2>Rien de noté</h2><p>Aucune séquence n’a ${esc(ec.telName)} ou ${esc(ec.animName)} rempli${S.ep !== '' ? ' dans cet épisode' : ''}.</p></div>`;
  if (mode === 'seq' || !ec.tel) {
    return head + `<div class="tablewrap"><table class="dep ecrtable"><thead><tr><th class="first">Séq.</th><th>Effet</th><th>Lieu · décor</th><th>${esc(ec.animName)}</th>${ec.tel ? `<th>${esc(ec.telName)}</th>` : ''}</tr></thead><tbody>${rows.map(s => `<tr><td class="first"><a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a></td><td class="e">${esc([s.ie, s.mo].filter(Boolean).join(' / '))}</td><td class="e">${esc([s.ville, s.decor].filter(Boolean).join(' · '))}</td><td>${anim(s)}</td>${ec.tel ? `<td><span class="devs">${split(cell(s, ec.tel)).map(n => `<span class="dv">${esc(n)}</span>`).join('')}</span></td>` : ''}</tr>`).join('')}</tbody></table></div>` + note;
  }
  return head + `<div class="ecrgrid">${devs.map(d => {
    const lieux = [...new Set(d.seqs.map(x => x.s.ville).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    return `<article class="ecr"><header><h3>${esc(d.name)}</h3><span class="m num">${d.seqs.length} séq.${lieux.length ? ' · ' + esc(lieux.join(', ')) : ''}</span></header>${d.seqs.map(x => `<div class="er"><a class="seqlink ${x.s.cls}" href="#${x.s.hash}">${esc(x.s.label)}</a><div>${where(x.s)}${anim(x.s)}${x.others.length ? `<div class="also">Avec ${esc(x.others.join(', '))}</div>` : ''}</div></div>`).join('')}</article>`;
  }).join('')}</div>` + note;
}

