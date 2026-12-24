// ---------- écrans de l'outil refaits pour l'app web (version 18) ----------
// Comme tournage.js, ce fichier est placé par build/build_web.py dans le script de l'app ; build_web.py retire les fonctions
// de src/app/js qu'il remplace (l'outil hors ligne et la page équipe gardent les leurs).

// en-tête : titre du projet, versions des documents (src/web/web.js)
function renderHeader() { window.__web.entete(((S.project || {}).title || '').trim()); }

// ---------- fiche décor : seuls les champs modifiés sont envoyés ----------
// Un champ laissé tel quel ne part pas : si quelqu'un l'a changé entre-temps, son texte reste. Une erreur garde la saisie.
async function saveDecorForm() {
  const f = document.getElementById('decorForm'), btn = document.getElementById('dfSave'); if (!f || btn.disabled) return;
  const fields = { _decor: f.dataset.decor, _ville: f.dataset.ville || '' };
  DECOR_FIELDS.forEach(([k]) => { const el = document.getElementById('df-' + k); if (el.value.trim() !== el.defaultValue.trim()) fields[k] = el.value.trim(); });
  if (Object.keys(fields).length === 2) { S.decorMsg = 'Aucun champ modifié.'; render(); return; }
  btn.disabled = true; btn.textContent = 'Enregistrement…';
  await saveDecorRecord(f.dataset.key, fields);
}
async function saveDecorRecord(key, fields) {
  try {
    S.decorInfo = Object.assign({}, S.decorInfo, { [key]: (await S.srv.saveDecor(key, fields)).record });
    S.editDecor = false; S.decorErr = false; S.decorMsg = 'Écrit dans le dépouillement (onglet DECORS). Toute l’équipe voit la fiche à jour.';
  } catch (e) { S.decorErr = true; S.decorMsg = 'La fiche n’est pas enregistrée. ' + (e && e.message || e); }
  render();
}
// adresse lue sur une FDS : elle seule est écrite, sur la fiche du décor tel qu'il est nommé dans le dépouillement ; la page FDS n'a pas de place
// pour la réponse, elle passe par un message bref
async function useFdsAddress(key, addr) {
  const d = decorStats(S.all).find(x => ficheKey(x.name, x.ville) === key); if (!d) return;
  await saveDecorRecord(key, { _decor: d.name, _ville: d.ville || '', adresse: addr });
  if (S.decorErr) window.__web.toast('⚠ ' + esc(S.decorMsg), 'ko'); else window.__web.toast(`✓ <b>Adresse écrite</b> dans la fiche du décor ${esc(d.name)}.`);
  S.decorMsg = ''; S.decorErr = false;
}

// ---------- écart avec le scénario : la valeur du scénario, d'un clic (version 19) ----------
// Mots de la case EFFET, tels que parseEffet() les lit (src/app/js/02-metier.js). Seul celui qui contredit le scénario est remplacé, dans la même
// casse : « EXT. / NUIT » devient « INT. / NUIT », « Ext jour » devient « Int jour », « J » devient « N ».
const MOTS_EFFET = { 'INT/EXT': /\b(?:int\s*\.?\s*\/\s*ext|ext\s*\.?\s*\/\s*int)\b/i, INT: /\bint\b/i, EXT: /\bext\b/i,
  NUIT: /\bnuit\b|\bn\b/i, JOUR: /\bjour(?:n[ée]e)?|\bj\b|\bmatin(?:[ée]e)?|\bapr[èe]s[\s-]*midi\b|\bmidi\b/i, SOIR: /\bsoir(?:[ée]e)?|\bcr[ée]pusc[a-z]*/i, AUBE: /\baube\b/i };
// x : un écart de la séquence, { k: 'INT/EXT' ou 'JOUR/NUIT', dep, scen }. Rend le nouveau texte, ou '' si la case dit autre chose encore (« JOUR / NUIT ») :
// la remplacer demanderait de deviner, elle se corrige alors avec le crayon
function effetAvec(texte, x) {
  texte = String(texte || '');
  const quoi = x.k === 'INT/EXT' ? 'ie' : 'mo', autre = quoi === 'ie' ? 'mo' : 'ie', m = MOTS_EFFET[x.dep] && MOTS_EFFET[x.dep].exec(texte);
  if (!m) return '';
  const mot = m[0], avant = texte.slice(0, m.index), apres = texte.slice(m.index + mot.length), v = mot.length === 1 ? x.scen[0] : x.scen;
  const neuf = avant + (mot === mot.toUpperCase() ? v : mot === mot.toLowerCase() ? v.toLowerCase() : v.replace(/[^/]+/g, w => w[0] + w.slice(1).toLowerCase())) + apres;
  return !parseEffet(avant + ' ' + apres)[quoi] && parseEffet(neuf)[quoi] === x.scen && parseEffet(neuf)[autre] === parseEffet(texte)[autre] ? neuf : '';
}
window.__web.effetAvec = effetAvec;
const colEffet = () => depCols().find(c => c.key === roles().effet);
function ecartBtn(s, x) {
  const W = window.__web, c = s.cells && colEffet(), admin = W.peut('valider');
  if (!c || !W.peutCol(c) || !effetAvec(s.cells[c.key], x)) return '';
  return !admin && W.caseEnAttente(s, c) || `<button class="btn small ecbtn" type="button" data-act="ecPrendre" data-h="${s.hash}" data-k="${x.k}" aria-label="${esc(`${admin ? 'Mettre' : 'Demander'} ${x.scen} à la place de ${x.dep}, séquence ${s.label}`)}">${admin ? 'Mettre' : 'Demander'} ${esc(x.scen)}</button>`;
}
// dans le tableau, la pastille ⚠ ouvre une petite fenêtre avec le même bouton
function ecartTableau(s) {
  if (!s.ecart.some(x => ecartBtn(s, x))) return ecartBadge(s);
  return `<button class="ecart" type="button" data-act="ecOuvrir" data-h="${s.hash}" aria-haspopup="dialog" title="${esc('Écart avec le scénario · ' + ecartText(s))}">⚠<span class="sr"> écart avec le scénario, séquence ${esc(s.label)}</span></button>`;
}
const ecartPhrase = (s, x) => `<span>${esc(x.k)} : le dépouillement indique <b>${esc(x.dep)}</b>, le scénario <b>${esc(x.scen)}</b>.</span>${ecartBtn(s, x)}`;
function ecartFenetre(s) {
  const F = window.__web.fenetre;
  F.ouvrir(`${F.tete('Écart avec le scénario', `Séq. ${esc(s.label)}${s.decor ? ' · ' + esc(s.decor) : ''}`, 'ecFermer')}<ul class="ecl" data-h="${s.hash}">${s.ecart.map(x => `<li>${ecartPhrase(s, x)}</li>`).join('')}</ul>
    <div class="row wmfoot"><a class="btn" href="#${s.hash}" data-act="ecFermer">Ouvrir la séquence</a></div>`, '[data-act=ecPrendre]');
}
async function ecartPrendre(b) {
  const W = window.__web, s = S.byId[b.dataset.h], x = s && s.ecart.find(e => e.k === b.dataset.k), c = colEffet(), fenetre = !!b.closest('.ecl');
  if (!x || !c) return;
  const fait = await W.ecrireCase(s, c, effetAvec(s.cells[c.key], x), `✓ <b>${esc(x.scen)} à la place de ${esc(x.dep)}</b> · Séq. ${esc(s.label)} · noté dans l’historique`);
  render(); if (!fait || !fenetre || !document.querySelector(`.ecl[data-h="${s.hash}"]`)) return;
  const s2 = S.byId[s.hash]; if (s2 && s2.ecart.length && W.peut('valider')) return ecartFenetre(s2);
  W.fenetre.fermer(); const l = document.querySelector(`#row-${s.hash} .rowl`); if (l) setTimeout(() => l.focus({ preventScroll: true }), 0);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act="ecPrendre"],[data-act="ecOuvrir"],[data-act="ecFermer"]'); if (!b) return;
  if (b.dataset.act === 'ecFermer') window.__web.fenetre.fermer(b.tagName === 'A');
  else if (b.dataset.act === 'ecOuvrir') { const s = S.byId[b.dataset.h]; if (s) ecartFenetre(s); }
  else if (e.detail < 2) ecartPrendre(b);   // le deuxième clic d'un double clic tomberait sur la ligne suivante, remontée entre-temps
});

// ---------- tableau : un clic sur le numéro ouvre la séquence, un clic sur une case la modifie (version 19) ----------
// Une case qu'on ne peut pas modifier (date de tournage, séquence sans ligne) ouvre la séquence, comme avant. Un texte qu'on vient de
// sélectionner pour le copier n'ouvre rien.
const caseModifiable = c => !!S.snap.dep && window.__web.peutCol(c);
function ligneCliquee(e, tr) {
  if (e.target.closest('a') || String(getSelection())) return;
  const td = e.target.closest('td'), s = S.byId[tr.dataset.h], col = td && tr.closest('table').tHead.rows[0].cells[td.cellIndex].dataset.col;
  if (col && s && s.cells) window.__web.modifierCase(s.hash, col); else go(tr.dataset.h);
}

// ---------- comparer avec une photo du dépouillement : colonnes reconnues par leur nom ----------
// Une colonne déplacée ou ajoutée depuis la photo ne fait plus croire que toutes les séquences ont changé.
const nomColonne = c => P.fold(c.name).replace(/\s+/g, ' ').trim();
function textesParNom(s, cols) {
  const out = {};
  cols.forEach(c => { const v = String((s.cells || {})[c.key] || '').trim(), n = nomColonne(c); if (v) out[n] = (out[n] ? out[n] + '\n' : '') + v; });
  return out;
}
async function compareVersion(id) {
  const v = S.versions.find(x => x.id === id), box = $('#cmp'); if (!v || !box) return;
  box.innerHTML = '<p class="hint" role="status">Comparaison en cours…</p>';
  try {
    const photo = await fetchSnap(v.assetId), old = enrich(photo);
    const cols = depCols(), avant = (photo.dep && photo.dep.columns) || [];
    const noms = []; cols.concat(avant).forEach(c => { if (!noms.some(x => x.n === nomColonne(c))) noms.push({ n: nomColonne(c), name: c.name }); });
    const colonnesDe = (a, b) => a.filter(c => !b.some(x => nomColonne(x) === nomColonne(c))).map(c => c.name);
    const oldBy = {}, nowBy = {}; old.forEach(s => { oldBy[s.id] = s; }); S.all.forEach(s => { nowBy[s.id] = s; });
    const added = S.all.filter(s => !oldBy[s.id]), removed = old.filter(s => !nowBy[s.id]), changed = [];
    for (const s of S.all) {
      const o = oldBy[s.id]; if (!o) continue;
      const ta = (o.scene && o.scene.text) || '', tb = (s.scene && s.scene.text) || '', ha = (o.scene && o.scene.heading) || '', hb = (s.scene && s.scene.heading) || '';
      const a = textesParNom(o, avant), b = textesParNom(s, cols), quoi = noms.filter(x => (a[x.n] || '') !== (b[x.n] || ''));
      const sc = ta.replace(/\s+/g, ' ') !== tb.replace(/\s+/g, ' ') || ha !== hb;
      if (sc || quoi.length) changed.push({ s, sc, quoi, a, b, ta, tb, ha, hb });
    }
    const n = (l, mot) => `${l.length} ${mot}${l.length > 1 ? 's' : ''}`, plus = colonnesDe(cols, avant), moins = colonnesDe(avant, cols);
    let h = `<h3 id="cmpT" tabindex="-1">Depuis la version du ${esc(new Date(v.createdAt).toLocaleDateString('fr-FR', { dateStyle: 'medium' }))}</h3><p class="hint num">${n(added, 'ajoutée')} · ${n(removed, 'supprimée')} · ${n(changed, 'modifiée')}</p>`;
    if (plus.length) h += `<p class="hint">Colonne${plus.length > 1 ? 's' : ''} en plus : ${plus.map(esc).join(', ')}</p>`;
    if (moins.length) h += `<p class="hint">Colonne${moins.length > 1 ? 's' : ''} en moins : ${moins.map(esc).join(', ')}</p>`;
    if (added.length) h += `<p><span class="label">Ajoutées</span><br><span class="seqs">${added.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</span></p>`;
    if (removed.length) h += `<p><span class="label">Supprimées</span><br><span class="seqs">${removed.map(s => `<span class="seqlink ${s.cls}">${esc(s.label)}</span>`).join('')}</span></p>`;
    for (const c of changed.slice(0, 60)) {
      const d = c.sc ? wordDiff(c.ha + '\n' + c.ta, c.hb + '\n' + c.tb) : '';
      h += `<details class="charsplit"><summary><a class="seqlink ${c.s.cls}" href="#${c.s.hash}">${esc(c.s.label)}</a> ${c.sc ? '<span class="chip ink">Scénario</span>' : ''} ${c.quoi.length ? '<span class="chip">Dépouillement</span>' : ''}</summary>`
        + (c.sc ? `<div class="diffline" style="margin-top:8px">${d == null ? 'Texte trop long pour afficher le détail.' : d}</div>` : '')
        + (c.quoi.length ? `<div class="hits" style="padding:8px 0 0">${c.quoi.map(x => `<div class="hit"><span class="k">${esc(x.name)}</span><span class="v diffline">${wordDiff(c.a[x.n] || '', c.b[x.n] || '') || ''}</span></div>`).join('')}</div>` : '') + '</details>';
    }
    if (changed.length > 60) h += `<p class="hint">Les 60 premières séquences modifiées sont affichées, sur ${changed.length}.</p>`;
    box.innerHTML = h; document.getElementById('cmpT').focus({ preventScroll: true });
  } catch (e) { box.innerHTML = `<p class="log err" role="alert">Impossible de comparer avec cette version. ${esc((e && e.message) || '')}</p>`; }
}
