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
// adresse lue sur une FDS : elle seule est écrite, sur la fiche du décor tel qu'il est nommé dans le dépouillement
function useFdsAddress(key, addr) {
  const d = decorStats(S.all).find(x => ficheKey(x.name, x.ville) === key); if (!d) return;
  saveDecorRecord(key, { _decor: d.name, _ville: d.ville || '', adresse: addr });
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
