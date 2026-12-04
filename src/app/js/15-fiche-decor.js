// ---------- fiches décors ----------
const DECOR_FIELDS = [['adresse', 'Adresse'], ['contact', 'Contact'], ['acces', 'Accès'], ['parking', 'Parking'], ['horaires', 'Horaires'], ['notes', 'Notes']];
const slugify = s => P.fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'sans-decor';
const decorKey = name => P.fold(name).replace(/\s+/g, ' ').trim();
// fiche d'un décor : clé « ville | décor » s'il y a une colonne LIEU / VILLE, sinon le nom du décor seul
const ficheKey = (name, ville) => (ville ? decorKey(ville) + ' | ' : '') + decorKey(name);
function decorHash(d) { return 'decor-' + slugify((d.ville ? d.ville + ' ' : '') + d.name); }
function infoFor(d) { return (S.decorInfo || {})[ficheKey(d.name || d.decor, d.ville)] || null; }
function mapLinks(addr) {
  if (!addr) return '';
  const q = encodeURIComponent(addr.replace(/\n/g, ' '));
  const web = 'https:' + '/' + '/';
  return `<span class="maplinks"><a class="btn small" target="_blank" rel="noopener" href="${web}maps.apple.com/?q=${q}">Plans</a><a class="btn small" target="_blank" rel="noopener" href="${web}www.google.com/maps/search/?api=1&query=${q}">Google Maps</a></span>`;
}
function decorAddrLine(d) {
  const i = infoFor(d);
  return i && i.adresse ? `<div class="addr">${esc(i.adresse.split('\n')[0])}</div>` : '';
}
async function loadDecorInfo() {
  try { S.decorInfo = await S.srv.getDecors(); } catch (e) { S.decorInfo = S.decorInfo || {}; }
  if (['decors', 'decor', 'seq', 'fdsday'].includes(S.view)) render();
}
// besoins déco d'un décor : chaque colonne du dépouillement, textes identiques regroupés, avec leurs séquences
function decorNeeds(d) {
  const r = roles();
  const cols = depCols().filter(c => !c.role || c.role === 'action');
  const subs = d.subList.filter(x => x.key);
  const sf = S.needSub && (S.needSub === '_none' || subs.some(x => x.key === S.needSub)) ? S.needSub : '';
  const seqs = d.seqs.filter(s => !sf || (sf === '_none' ? !s.sk : s.sk === sf));
  const qcols = cols.filter(c => /question/i.test(c.name)), other = cols.filter(c => !/question/i.test(c.name) && c.role !== 'action');
  const group = c => {
    const map = {};
    for (const s of seqs) {
      const v = s.cells && (s.cells[c.key] || '').trim(); if (!v) continue;
      const k = normKey(v).replace(/[\s.;,]+$/, '');
      (map[k] || (map[k] = { text: v, seqs: [] })).seqs.push(s);
    }
    return Object.values(map);
  };
  const item = it => `<li><span class="nt">${esc(it.text)}</span><span class="ns">${it.seqs.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}" title="${esc([s.sous, s.cells && r.action ? s.cells[r.action] : ''].filter(Boolean).join(' · '))}">${esc(s.label)}</a>`).join('')}${subs.length > 1 && !sf ? [...new Set(it.seqs.map(s => s.sous ? s.sous.toUpperCase() : ''))].filter(Boolean).map(n => `<span class="nsub" title="${esc(n)}">${esc(n)}</span>`).join('') : ''}</span></li>`;
  const qs = qcols.flatMap(c => group(c).map(it => Object.assign(it, { col: c.name })));
  const blocks = other.map(c => ({ c, items: group(c) }));
  const filled = blocks.filter(b => b.items.length), empty = blocks.filter(b => !b.items.length);
  const subBtns = subs.length > 1 || (subs.length && d.subList.some(x => !x.key))
    ? `<div class="seg" role="group" aria-label="Sous-décor"><button data-act="needSub" data-val="" aria-pressed="${!sf}">Tout le décor</button>${d.subList.map(x => `<button data-act="needSub" data-val="${x.key ? esc(x.key) : '_none'}" aria-pressed="${sf === (x.key || '_none')}">${x.key ? esc(x.name) : 'Sans sous-décor'} · ${x.seqs.length}</button>`).join('')}</div>` : '';
  return `<section class="needs">
      <div class="needs-head"><h2>Besoins déco</h2><span class="hint">D’après ton dépouillement · ${seqs.length} séquence${seqs.length > 1 ? 's' : ''}${S.ep !== '' ? ' · ' + esc(epName(+S.ep)) : ''}. Les textes identiques sont regroupés.</span></div>
      ${subBtns ? `<div class="filters subseg">${subBtns}</div>` : ''}
      ${qs.length ? `<div class="needq"><h3>Questions ouvertes · ${qs.length}</h3><ul>${qs.map(it => item(Object.assign({}, it, { text: it.col + ' : ' + it.text }))).join('')}</ul></div>` : ''}
      ${filled.length ? `<div class="needgrid">${filled.map(b => `<div class="need"><h3>${esc(b.c.name)} <span class="num">${b.items.length} texte${b.items.length > 1 ? 's' : ''}</span></h3><ul>${b.items.map(item).join('')}</ul></div>`).join('')}</div>` : '<p class="hint">Aucune colonne déco remplie pour ces séquences.</p>'}
      ${empty.length ? `<p class="hint" style="margin:10px 0 0">Rien de noté : ${empty.map(b => esc(b.c.name)).join(', ')}</p>` : ''}
    </section>`;
}
// décors dans l'ordre de la liste de l'onglet Décors (mêmes filtres), pour précédent / suivant
function decorOrder() {
  const flat = l => l.filter(x => x.type === 'lieu').flatMap(x => x.v.decors).filter(d => d.name !== '(sans décor)');
  if (!hasVille()) return decorStats().filter(d => d.name !== '(sans décor)' && decQMatch(d));
  return flat(scopedLieux());
}
function viewDecor() {
  const d = decorStats().find(x => decorHash(x) === 'decor-' + S.decorSlug) || decorStats(S.all).find(x => decorHash(x) === 'decor-' + S.decorSlug);
  if (!d) return `<div class="empty"><h2>Décor introuvable</h2><p>Il n’existe pas dans la version actuelle du dépouillement.</p><div class="tips"><a class="btn" href="#decors">Tous les décors</a></div></div>`;
  const r = roles();
  addRecent(d.name, decorHash(d));
  const info = infoFor(d) || {};
  let infoHTML;
  if (S.editDecor && S.srv) {
    let me = ''; try { me = localStorage.getItem('depouillement-prenom') || ''; } catch (e) {}
    infoHTML = `<div class="dform" id="decorForm" data-key="${esc(ficheKey(d.name, d.ville))}" data-base="${esc(info.updatedAt || '')}">
      ${DECOR_FIELDS.map(([k, l]) => `<label><span class="label">${l}</span>${k === 'notes' || k === 'acces' ? `<textarea id="df-${k}">${esc(info[k] || '')}</textarea>` : `<input id="df-${k}" value="${esc(info[k] || '')}">`}</label>`).join('')}
      <label><span class="label">Ton prénom (pour l’historique)</span><input id="df-author" value="${esc(me)}" autocomplete="given-name"></label>
      ${S.decorMsg ? `<p class="log err" style="margin:0">${esc(S.decorMsg)}</p>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" type="button" data-act="cancelDecor">Annuler</button><button class="btn primary" type="button" data-act="saveDecor" id="dfSave">Enregistrer</button></div></div>`;
  } else {
    const rows = DECOR_FIELDS.filter(([k]) => info[k]).map(([k, l]) => `<dt>${l}</dt><dd>${esc(info[k])}${k === 'adresse' ? '<br>' + mapLinks(info[k]) : ''}</dd>`).join('');
    infoHTML = rows
      ? `<dl class="fields">${rows}</dl>${info.updatedAt ? `<p class="meta">Modifié${info.updatedBy ? ' par ' + esc(info.updatedBy) : ''} le ${new Date(info.updatedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</p>` : ''}${S.decorMsg ? `<p class="log" style="margin:10px 0 0">${esc(S.decorMsg)}</p>` : ''}${S.srv ? `<p style="margin:12px 0 0"><button class="btn primary small" type="button" data-act="editDecor">Modifier</button></p>` : ''}`
      : '';
  }
  // ligne compacte quand la fiche est vide
  const compact = !S.editDecor && !infoHTML;
  const ficheLine = compact ? `<div class="dfiche"><span class="lt">Fiche décor</span><span>Pas encore d’adresse, d’accès ni de contact.</span>${S.srv ? '<button class="btn small" type="button" data-act="editDecor">Ajouter</button>' : '<span class="hint">À remplir depuis la page équipe.</span>'}${S.decorMsg ? `<span class="log">${esc(S.decorMsg)}</span>` : ''}</div>` : '';
  // précédent / suivant dans l'ordre de la liste
  const order = decorOrder(); let k = order.findIndex(x => x.dk === d.dk);
  const ord = k >= 0 ? order : decorStats().filter(x => x.name !== '(sans décor)'); if (k < 0) k = ord.findIndex(x => x.dk === d.dk);
  const prev = k > 0 ? ord[k - 1] : null, next = k >= 0 && k < ord.length - 1 ? ord[k + 1] : null;
  const nb = (x, dir) => x ? `<a class="btn small" href="#${decorHash(x)}" title="Décor ${dir === 'p' ? 'précédent' : 'suivant'} dans la liste">${dir === 'p' ? '‹ ' : ''}${esc(x.name)}${x.ville && x.ville !== d.ville ? ' · ' + esc(x.ville) : ''}${dir === 'n' ? ' ›' : ''}</a>` : '';
  // infos du bandeau : seulement ce qui est écrit dans le dépouillement
  const regions = [...new Set(d.seqs.map(s => (s.region || '').trim()).filter(Boolean))];
  const eps = [...new Set(d.seqs.map(s => s.ep))].sort((a, b) => a - b);
  const nsub = d.subList.filter(x => x.key).length;
  const ieCount = {}; d.seqs.forEach(s => { const v = (s.ie || '').trim() + (s.ie && s.ieSrc === 'scen' ? ' (scénario)' : ''); if (v) ieCount[v] = (ieCount[v] || 0) + 1; });
  const nEcart = d.seqs.filter(s => s.ecart && s.ecart.length).length;
  const meta = [d.ville ? `<b>${esc(d.ville)}</b>` : '', ...regions.map(esc), multiEp() ? eps.map(e => esc(epName(e).toUpperCase())).join(' ') : '',
    d.seqs.length + ' séquence' + (d.seqs.length > 1 ? 's' : ''), nsub ? nsub + ' sous-décor' + (nsub > 1 ? 's' : '') : '',
    Object.entries(ieCount).map(([k2, n]) => esc(k2) + ' ' + n).join(' · '), d.e ? esc(estLabel(d.e)) : '',
    nEcart ? `<span class="ecart">⚠ ${nEcart} écart${nEcart > 1 ? 's' : ''} avec le scénario</span>` : ''].filter(Boolean);
  // séquences : une ligne par séquence, groupées par épisode
  const days = S.fds && S.fds.days ? S.fds.days.filter(day => day.items.some(it => it.s && it.s.dk === d.seqs[0].dk)) : [];
  const anyTour = d.seqs.some(s => s.tour);
  const srow = s => `<div class="dsrow${anyTour ? ' t' : ''}"><a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a><span class="e">${esc(effLabel(s))}${ecartBadge(s)}</span><span class="sd">${s.sous ? esc(s.sous.toUpperCase()) : '<i>sans sous-décor</i>'}</span><span class="act">${s.cells && r.action ? esc(s.cells[r.action] || '') : ''}</span>${anyTour ? `<span class="e tr">${s.tour ? esc(tourLabel(s)) : ''}</span>` : ''}</div>`;
  const byEp = eps.map(e => ({ e, l: d.seqs.filter(s => s.ep === e) }));
  const seqHTML = byEp.map(g => `${multiEp() ? `<div class="dsep"><span>${esc(epName(g.e).replace('Ép.', 'Épisode'))}</span><span class="num">${g.l.length} séq.</span></div>` : ''}${g.l.map(srow).join('')}`).join('');
  return `<div class="pager dpager"><a class="btn small" href="#decors">← Décors</a><span class="dnav">${nb(prev, 'p')}${nb(next, 'n')}</span></div>
    <div class="dband frame"><h1>${esc(d.name)}</h1>${meta.length ? `<div class="bmeta">${meta.map(m => `<span>${m}</span>`).join('')}</div>` : ''}${ficheLine}</div>
    ${compact ? '' : `<section class="panel decorinfo" style="margin-top:14px"><h2>Fiche décor</h2>${infoHTML}</section>`}
    <div class="mtabs smonly"><button type="button" data-act="ficheTab" data-val="seq" aria-pressed="${S.ficheTab !== 'need'}">Séquences · ${d.seqs.length}</button><button type="button" data-act="ficheTab" data-val="need" aria-pressed="${S.ficheTab === 'need'}">Besoins déco</button></div>
    <div class="fbody ft-${S.ficheTab === 'need' ? 'need' : 'seq'}">
    <section class="panel dseqs" style="margin-top:14px"><h2>Séquences</h2>${seqHTML}
      ${days.length ? `<h2 style="margin-top:16px">Jours de tournage</h2><div class="seqchips">${days.map(day => `<a class="chip ink" href="#fds-${day.key}">${esc(dayShort(day))}</a>`).join('')}</div>` : ''}
    </section>
    ${decorNeeds(d)}</div>`;
}
async function saveDecorForm() {
  const f = document.getElementById('decorForm'); if (!f) return;
  const fields = {}; DECOR_FIELDS.forEach(([k]) => { fields[k] = document.getElementById('df-' + k).value.trim(); });
  const author = document.getElementById('df-author').value.trim();
  try { localStorage.setItem('depouillement-prenom', author); } catch (e) {}
  const btn = document.getElementById('dfSave'); btn.disabled = true; btn.textContent = 'Enregistrement…';
  await saveDecorRecord(f.dataset.key, fields, author, f.dataset.base);
}
async function saveDecorRecord(key, fields, author, base) {
  try {
    const r = await S.srv.saveDecor(key, fields, author, base || '');
    S.decorInfo = S.decorInfo || {};
    if (r && r.conflict) {
      if (r.current) S.decorInfo[key] = r.current; else delete S.decorInfo[key];
      S.decorMsg = (r.current && r.current.updatedBy ? r.current.updatedBy : 'Quelqu’un') + ' a modifié cette fiche entre-temps. Voici sa version : refais ta modification si besoin.';
      S.editDecor = true;
    } else if (r && r.ok) { S.decorInfo[key] = r.record; S.editDecor = false; S.decorMsg = 'Enregistré. Toute l’équipe voit la fiche à jour.'; }
  } catch (e) { S.decorMsg = 'Enregistrement impossible (' + (e && e.message || e) + '). Vérifie ta connexion et réessaie.'; }
  render();
}
function useFdsAddress(key, addr) {
  const cur = (S.decorInfo || {})[key] || {};
  const fields = {}; DECOR_FIELDS.forEach(([k]) => { fields[k] = cur[k] || ''; });
  fields.adresse = addr;
  let me = ''; try { me = localStorage.getItem('depouillement-prenom') || ''; } catch (e) {}
  saveDecorRecord(key, fields, me || 'FDS', cur.updatedAt || '');
}

