// ---------- projet & versions ----------
const DEFAULT_FIELDS = ['Réalisation', 'Chef·fe décorateur·ice', 'Production', 'Direction de production', 'Ensemblier·e', 'Accessoiriste', 'Prépa', 'Tournage', 'Version du scénario'];
function projFieldsHTML(p, pre) {
  const fields = (p.fields && p.fields.length) ? p.fields : DEFAULT_FIELDS.map(l => ({ label: l, value: '' }));
  return `<div class="f"><span class="label">Titre du projet</span><input id="${pre}Title" class="ptitle" value="${esc(p.title || '')}" placeholder="Titre du film"><span></span></div>
    ${fields.map((f, i) => `<div class="f pf"><input class="lab" id="${pre}l${i}" value="${esc(f.label)}" aria-label="Intitulé"><input id="${pre}v${i}" value="${esc(f.value)}" aria-label="${esc(f.label)}"><button class="btn small" data-act="delField" type="button" aria-label="Supprimer la ligne">×</button></div>`).join('')}`;
}
function readProjForm(form) {
  const fields = [...form.querySelectorAll('.f.pf')].map(f => { const ins = f.querySelectorAll('input'); return { label: ins[0].value.trim(), value: ins[1].value.trim() }; }).filter(f => f.label);
  return { title: form.querySelector('.ptitle').value.trim(), fields, updatedAt: new Date().toISOString() };
}
function viewProjet() {
  const p = S.project || {};
  const fields = (p.fields && p.fields.length) ? p.fields : DEFAULT_FIELDS.map(l => ({ label: l, value: '' }));
  let h = `<div class="view-title"><h1>Projet</h1>${S.owner ? '<span class="hint">Toi seul peux modifier ces informations</span>' : ''}</div><div class="grid2" style="grid-template-columns:1fr">`;
  if (S.owner && S.db) {
    h += `<section class="panel"><h2>Informations</h2><div class="form" id="projForm">
      ${projFieldsHTML(p, 'p')}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-act="addField" type="button">Ajouter une ligne</button><span style="flex:1"></span><span class="hint" id="projMsg"></span><button class="btn primary" data-act="saveProj" type="button">Enregistrer</button></div>
    </div></section>`;
  } else {
    const fl = fields.filter(f => f.value);
    h += `<section class="panel"><h2>Informations</h2>${p.title || fl.length ? `<div class="form ro">${p.title ? `<div class="f"><span class="label">Titre</span><span class="val"><b>${esc(p.title)}</b></span></div>` : ''}${fl.map(f => `<div class="f"><span class="label">${esc(f.label)}</span><span class="val">${esc(f.value)}</span></div>`).join('')}</div>` : '<p class="hint">Les informations du projet n’ont pas encore été renseignées.</p>'}</section>`;
  }
  h += `<section class="panel"><h2>Version de l’outil</h2><p style="margin:0"><b class="num">${esc(appVersionLabel())}</b></p><p class="hint" style="margin:6px 0 0">Le même numéro s’affiche en bas de chaque page, ici et sur la page équipe. S’il diffère entre les deux, la page équipe n’a pas reçu le dernier export.</p></section>`;
  h += `<section class="panel"><h2>Versions publiées</h2>${S.versions.length ? S.versions.map(v => {
    const cur = S.current && S.current.versionId === v.id;
    return `<div class="ver"><div><b>${new Date(v.createdAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</b>${cur ? ' <span class="chip ink">Actuelle</span>' : ''}<div class="hint">${[v.note, v.depName && 'Dépouillement : ' + v.depName, v.pdfName && 'Scénario : ' + v.pdfName, v.count != null && v.count + ' séquences'].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${!cur && S.current ? `<button class="btn small" data-act="compare" data-id="${esc(v.id)}">Comparer</button>` : ''}${!cur && S.owner ? `<button class="btn small" data-act="restore" data-id="${esc(v.id)}">Rétablir</button>` : ''}</div></div>`;
  }).join('') : '<p class="hint">Aucune version pour l’instant.</p>'}<div id="cmp"></div></section></div>`;
  return h;
}
function addField() {
  const form = $('#projForm'); if (!form) return;
  const i = Date.now();
  const div = document.createElement('div'); div.className = 'f';
  div.className = 'f pf';
  div.innerHTML = `<input class="lab" id="pl${i}" placeholder="Intitulé" aria-label="Intitulé"><input id="pv${i}" aria-label="Valeur"><button class="btn small" data-act="delField" type="button" aria-label="Supprimer la ligne">×</button>`;
  form.insertBefore(div, form.lastElementChild);
  div.querySelector('input').focus();
}
async function saveProject() {
  const form = $('#projForm'); if (!form) return;
  const msg = $('#projMsg');
  try { await S.db.doc('meta/project').set(readProjForm(form)); msg.textContent = 'Enregistré'; }
  catch (e) { msg.textContent = e.code === 'invalid_argument' ? 'Seul le propriétaire peut modifier.' : 'Échec de l’enregistrement, réessaie.'; }
}
async function restoreVersion(id) {
  const v = S.versions.find(x => x.id === id); if (!v) return;
  try { await S.db.doc('meta/current').set({ versionId: v.id, assetId: v.assetId, createdAt: v.createdAt }); } catch (e) {}
}

function wordDiff(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
  if (A.length * B.length > 4e6) return null;
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, h = '';
  while (i < n && j < m) {
    if (A[i] === B[j]) { h += esc(A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { h += `<del>${esc(A[i])}</del>`; i++; }
    else { h += `<ins>${esc(B[j])}</ins>`; j++; }
  }
  while (i < n) h += `<del>${esc(A[i++])}</del>`;
  while (j < m) h += `<ins>${esc(B[j++])}</ins>`;
  return h;
}
async function compareVersion(id) {
  const v = S.versions.find(x => x.id === id); const box = $('#cmp'); if (!v || !box) return;
  box.innerHTML = '<p class="hint">Comparaison en cours…</p>';
  try {
    const old = enrich(await fetchSnap(v.assetId));
    const oldBy = {}; old.forEach(s => { oldBy[s.id] = s; });
    const nowBy = {}; S.all.forEach(s => { nowBy[s.id] = s; });
    const added = S.all.filter(s => !oldBy[s.id]), removed = old.filter(s => !nowBy[s.id]);
    const changed = [];
    for (const s of S.all) {
      const o = oldBy[s.id]; if (!o) continue;
      const ta = (o.scene && o.scene.text) || '', tb = (s.scene && s.scene.text) || '';
      const ha = (o.scene && o.scene.heading) || '', hb = (s.scene && s.scene.heading) || '';
      const depA = JSON.stringify(o.cells || {}), depB = JSON.stringify(s.cells || {});
      const sc = ta.replace(/\s+/g, ' ') !== tb.replace(/\s+/g, ' ') || ha !== hb, dc = depA !== depB;
      if (sc || dc) changed.push({ s, o, sc, dc, ta, tb, ha, hb });
    }
    const when = new Date(v.createdAt).toLocaleDateString('fr-FR', { dateStyle: 'medium' });
    let h = `<h2 style="margin-top:16px">Depuis la version du ${esc(when)}</h2><p class="hint num">${added.length} ajoutée${added.length > 1 ? 's' : ''} · ${removed.length} supprimée${removed.length > 1 ? 's' : ''} · ${changed.length} modifiée${changed.length > 1 ? 's' : ''}</p>`;
    if (added.length) h += `<p><span class="label">Ajoutées</span><br><span class="seqs" style="display:flex;flex-wrap:wrap;gap:4px">${added.map(s => `<a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a>`).join('')}</span></p>`;
    if (removed.length) h += `<p><span class="label">Supprimées</span><br>${removed.map(s => `<span class="seqlink ${s.cls}">${esc(s.label)}</span>`).join(' ')}</p>`;
    for (const c of changed.slice(0, 60)) {
      h += `<details class="charsplit"><summary><a class="seqlink ${c.s.cls}" href="#${c.s.hash}">${esc(c.s.label)}</a> ${c.sc ? '<span class="chip ink">Scénario</span>' : ''} ${c.dc ? '<span class="chip">Dépouillement</span>' : ''}</summary>`;
      if (c.sc) { const d = wordDiff(c.ha + '\n' + c.ta, c.hb + '\n' + c.tb); h += `<div class="diffline" style="margin-top:8px">${d == null ? 'Texte trop long pour afficher le détail.' : d}</div>`; }
      if (c.dc) {
        const cols = depCols();
        const lines = cols.map(col => { const a = (c.o.cells || {})[col.key] || '', b = (c.s.cells || {})[col.key] || ''; return a === b ? '' : `<div class="hit"><span class="k">${esc(col.name)}</span><span class="v diffline">${wordDiff(a, b) || ''}</span></div>`; }).join('');
        h += `<div class="hits" style="padding:8px 0 0">${lines}</div>`;
      }
      h += '</details>';
    }
    box.innerHTML = h;
  } catch (e) { box.innerHTML = `<p class="log err">Impossible de charger cette version.</p>`; }
}


// ---------- Plus (téléphone) : ce qui ne tient pas dans la barre du bas ----------
function viewPlus() {
  const nq = (typeof questionCount === 'function') ? questionCount() : null;
  const fds = !$('#tabFds').hidden;
  const row = (h, t, d) => `<a class="plusrow" href="#${h}"><span><b>${t}</b><span class="hint">${d}</span></span><span aria-hidden="true">›</span></a>`;
  return `<div class="view-title"><h1>Plus</h1></div><div class="pluslist">
    ${row('questions', 'Questions', 'Questions ouvertes du dépouillement')}
    ${fds ? row('fds', 'Feuilles de service', 'Jours de tournage et consignes') : ''}
    ${row('recherche', 'Recherche', 'Chercher dans le scénario et le dépouillement')}
    ${row('projet', 'Projet', 'Informations, versions publiées, version de l’outil')}
    ${S.owner && S.assets ? `<button class="plusrow" type="button" data-act="import"><span><b>Mettre à jour les données</b><span class="hint">Déposer le dépouillement et les scénarios</span></span><span aria-hidden="true">›</span></button>` : ''}
  </div>`;
}
