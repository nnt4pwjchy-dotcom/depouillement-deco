// ---------- import (propriétaire) ----------
const IMP = { dep: null, pdfs: [], result: null, diags: [] };
let libsP = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('chargement de ' + src)); document.head.appendChild(s); }); }
function loadLibs() {
  if (!libsP) libsP = Promise.all([loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'), loadScript('vendor/pdf.min.js')]).then(() => {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href;
  });
  return libsP;
}
function openImport() {
  const p = S.project || {};
  $('#impProj').innerHTML = projFieldsHTML(p, 'ip');
  $('#impProjBox').open = !p.title;
  IMP.projDirty = false;
  $('#impStrip').value = store.get('dep-strip') || '';
  $('#importSheet').hidden = false; loadLibs().catch(() => {});
}
function initImport() {
  $('#impClose').addEventListener('click', () => { $('#importSheet').hidden = true; });
  $('#importSheet').addEventListener('click', e => { if (e.target.id === 'importSheet') $('#importSheet').hidden = true; });
  for (const [inp, drop, fn, key] of [['#fileDep', '#dropDep', '#fnDep', 'dep'], ['#filePdf', '#dropPdf', '#fnPdf', 'pdf']]) {
    const i = $(inp), d = $(drop);
    i.addEventListener('change', () => {
      if (key === 'pdf') { IMP.pdfs = [...i.files]; $(fn).innerHTML = IMP.pdfs.length ? (IMP.pdfs.length > 1 ? IMP.pdfs.length + ' PDF<div class="impfiles">' + IMP.pdfs.map(f => '<span>' + esc(f.name) + '</span>').join('') + '</div>' : esc(IMP.pdfs[0].name)) : 'Aucun fichier'; $(fn).classList.toggle('ok', !!IMP.pdfs.length); }
      else { IMP[key] = i.files[0] || null; $(fn).textContent = IMP[key] ? IMP[key].name : 'Aucun fichier'; $(fn).classList.toggle('ok', !!IMP[key]); }
      IMP.result = null; $('#impPublish').disabled = true; $('#impPreview').innerHTML = '';
    });
    i.addEventListener('dragenter', () => d.classList.add('over'));
    i.addEventListener('dragleave', () => d.classList.remove('over'));
    i.addEventListener('drop', () => d.classList.remove('over'));
  }
  $('#impAnalyse').addEventListener('click', analyse);
  $('#impPreview').addEventListener('click', e => {
    if (e.target.id !== 'diagCopy') return;
    const t = $('#diagTxt').textContent;
    const done = () => { e.target.textContent = 'Copié'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => { const r = document.createRange(); r.selectNodeContents($('#diagTxt')); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); });
    else { const r = document.createRange(); r.selectNodeContents($('#diagTxt')); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); }
  });
  $('#impProj').addEventListener('input', () => { IMP.projDirty = true; });
  $('#impProj').addEventListener('click', e => { const b = e.target.closest('[data-act="delField"]'); if (b) { b.closest('.f').remove(); IMP.projDirty = true; } });
  $('#impPublish').addEventListener('click', publish);
}
function log(msg, err) { const l = $('#impLog'); l.hidden = false; l.textContent = msg; l.classList.toggle('err', !!err); }
function diagHTML(list, open) {
  if (!list.length) return '';
  const txt = list.map(d => '== ' + d.name + '\n' + (d.lines.length ? d.lines.join('\n') : '(aucune ligne candidate)')).join('\n\n');
  return `<details class="projbox diag"${open ? ' open' : ''} style="margin-top:10px"><summary>Diagnostic de lecture du PDF</summary>
    <p class="hint">Lignes qui ressemblent à des intitulés, texte masqué (les lettres deviennent A / a, sauf INT, EXT, JOUR, NUIT…) : tu peux l’envoyer sans dévoiler le scénario. [INTITULÉ] = reconnu comme intitulé.</p>
    <pre class="log" id="diagTxt" style="max-height:260px;overflow:auto;font-family:var(--f-mono);font-size:11.5px">${esc(txt)}</pre>
    <button class="btn small" type="button" id="diagCopy">Copier le diagnostic</button></details>`;
}
async function analyse() {
  if (!IMP.dep && !IMP.pdfs.length) { log('Ajoute au moins un fichier.', true); return; }
  $('#impAnalyse').disabled = true; $('#impPublish').disabled = true;
  try {
    log('Chargement des outils de lecture…');
    await loadLibs();
    let dep = S.snap && S.snap.dep || null, scen = S.snap && S.snap.scen || null;
    if (IMP.dep) {
      log('Lecture du dépouillement…');
      let buf = new Uint8Array(await IMP.dep.arrayBuffer());
      if (/\.csv$/i.test(IMP.dep.name)) buf = new TextEncoder().encode(new TextDecoder('utf-8').decode(buf));
      const isNumbers = /\.numbers$/i.test(IMP.dep.name);
      dep = P.parseDepouillement(window.XLSX, buf, isNumbers && window.NumbersColors ? { numbersColors: (r, c) => { const t = window.NumbersColors.tableColors(window.XLSX, buf, { rows: r, cols: c }); return t ? t.colors : null; } } : {});
      dep.name = IMP.dep.name;
    }
    let newParts = [], keptParts = [];
    const stripTxt = $('#impStrip').value.trim(); store.set('dep-strip', stripTxt);
    const strip = stripTxt.split(/\n+/).map(t => t.trim()).filter(Boolean);
    if (IMP.pdfs.length) {
      // un PDF par épisode : l'épisode est celui de la majorité des numéros de séquence du PDF.
      // Les épisodes déposés remplacent ceux de la version actuelle, les autres sont conservés.
      const newScenes = [];
      IMP.diags = [];
      for (const [fi, f] of IMP.pdfs.entries()) {
        const tag = IMP.pdfs.length > 1 ? ` (${fi + 1}/${IMP.pdfs.length}, ${f.name})` : '';
        const parsed = await P.pdfToLines(window.pdfjsLib, new Uint8Array(await f.arrayBuffer()), (p, n) => log(`Lecture du scénario${tag} : page ${p} / ${n}`), { strip });
        if (!parsed.lines.length) throw new Error(f.name + " : le PDF ne contient pas de texte lisible (scan ou image ?). Exporte-le depuis le logiciel d'écriture.");
        const sc = P.splitScenes(parsed);
        if (!sc.scenes.length) {
          IMP.diag = { name: f.name, lines: P.diagLines(parsed, 150) };
          throw new Error(f.name + ' : aucun intitulé de séquence reconnu dans le PDF. Copie le « Diagnostic de lecture » ci-dessous (texte masqué, sans le contenu du scénario) et envoie-le.');
        }
        const cnt = {};
        sc.scenes.forEach(x => { const e = P.epOf(x.id); cnt[e] = (cnt[e] || 0) + 1; });
        const ep = +Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
        const dup = newParts.find(p => p.ep === ep);
        if (dup) throw new Error(`Deux PDF pour l’épisode ${ep} : « ${dup.name} » et « ${f.name} ». Garde un seul PDF par épisode.`);
        sc.scenes.forEach(x => { x.ep = ep; });
        IMP.diags.push({ name: f.name, lines: P.diagLines(parsed, 150) });
        newParts.push({ ep, name: f.name, numPages: parsed.numPages, removed: parsed.removed || 0, count: sc.scenes.length, first: sc.scenes[0].heading, last: sc.scenes[sc.scenes.length - 1].heading, others: sc.scenes.filter(x => P.epOf(x.id) !== ep).map(x => x.label) });
        newScenes.push(...sc.scenes);
      }
      const newEps = new Set(newParts.map(p => p.ep));
      let oldParts = [], oldScenes = [];
      if (scen) {
        oldScenes = scen.scenes.map(x => Object.assign({}, x, { ep: x.ep != null ? x.ep : P.epOf(x.id) }));
        // ancienne version sans épisodes : un seul PDF, réparti par numéro
        oldParts = scen.parts ? scen.parts.slice() : [...new Set(oldScenes.map(x => x.ep))].map(e => ({ ep: e, name: scen.name, numPages: null, count: oldScenes.filter(x => x.ep === e).length }));
      }
      keptParts = oldParts.filter(p => !newEps.has(p.ep));
      const parts = keptParts.concat(newParts.map(({ ep, name, numPages, count }) => ({ ep, name, numPages, count }))).sort((a, b) => a.ep - b.ep);
      const scenes = oldScenes.filter(x => !newEps.has(x.ep)).concat(newScenes);
      scen = { name: parts.map(p => p.name).filter((v, k, a) => a.indexOf(v) === k).join(' + '), numPages: parts.reduce((a, p) => a + (p.numPages || 0), 0), scenes, parts };
    }
    const snap = { schema: 1, createdAt: new Date().toISOString(), note: $('#impNote').value.trim(), dep, scen };
    const seqs = enrich(JSON.parse(JSON.stringify(snap)));
    const pdfEp = e => !scen ? false : scen.parts ? scen.parts.some(p => p.ep === e) : true;
    const both = seqs.filter(s => s.cells && s.scene).length, onlyS = seqs.filter(s => s.scene && !s.cells), onlyD = scen ? seqs.filter(s => s.cells && !s.scene && pdfEp(s.ep)) : [];
    const depEps = dep ? [...new Set(seqs.filter(s => s.cells).map(s => s.ep))].sort((a, b) => a - b) : [];
    IMP.result = { snap, count: seqs.length };
    log('Analyse terminée. Vérifie le résumé puis publie.');
    $('#impPreview').innerHTML = `<div class="panel"><div class="list">
      ${dep ? `<div class="li"><span class="label">Dép.</span><span><b>${dep.rows.length}</b> lignes, ${dep.columns.length} colonnes${dep.rows.some(r => r.colors) ? ', couleurs reprises' : ''}${IMP.dep ? '' : ' (version actuelle)'}${depEps.length > 1 ? `<br>${depEps.map(e => `${esc(epName(e))} <b class="num">${seqs.filter(s => s.cells && s.ep === e).length}</b>`).join(' · ')}` : ''}<br><span class="hint">${dep.columns.map(c => esc(c.name)).join(' · ')}</span></span></div>` : ''}
      ${newParts.map(p => `<div class="li"><span class="label">${esc(epName(p.ep))}</span><span><b>${p.count}</b> séquences sur ${p.numPages} pages · ${esc(p.name)}<br><span class="hint">De « ${esc(p.first)} » à « ${esc(p.last)} »</span>${strip.length ? `<br><span class="hint">Filigrane retiré : ${p.removed} fois</span>` : ''}${p.others.length ? `<br><span class="chip warn">${p.others.length} séq. numérotée${p.others.length > 1 ? 's' : ''} hors de l’épisode ${p.ep}</span> ${p.others.slice(0, 10).map(esc).join(', ')}` : ''}</span></div>`).join('')}
      ${scen && !newParts.length ? `<div class="li"><span class="label">Scén.</span><span><b>${scen.scenes.length}</b> séquences (version actuelle)${scen.parts ? ' · ' + scen.parts.map(p => esc(epName(p.ep))).join(', ') : ''}</span></div>` : ''}
      ${newParts.length && keptParts.length ? `<div class="li"><span class="label">Gardés</span><span>Scénario conservé de la version actuelle : ${keptParts.map(p => `${esc(epName(p.ep))} <span class="hint">(${esc(p.name)})</span>`).join(', ')}</span></div>` : ''}
      ${depEps.length && scen && scen.parts ? (() => { const miss = depEps.filter(e => e && !pdfEp(e)); return miss.length ? `<div class="li"><span class="label">Sans PDF</span><span>${miss.map(e => esc(epName(e))).join(', ')} : pas encore de scénario importé.</span></div>` : ''; })() : ''}
      ${dep && scen ? `<div class="li"><span class="label">Lien</span><span><b>${both}</b> séquences rattachées${onlyS.length ? `<br><span class="chip warn">${onlyS.length} seulement au scénario</span> ${onlyS.slice(0, 12).map(s => esc(s.label)).join(', ')}` : ''}${onlyD.length ? `<br><span class="chip">${onlyD.length} seulement au dépouillement</span> ${onlyD.slice(0, 12).map(s => esc(s.label)).join(', ')}` : ''}</span></div>` : ''}
    </div></div>`;
    $('#impPreview').insertAdjacentHTML('beforeend', diagHTML(IMP.diags || []));
    $('#impPublish').disabled = false;
  } catch (e) { log(e.message || String(e), true); $('#impPreview').innerHTML = IMP.diag ? diagHTML([IMP.diag], true) : ''; IMP.diag = null; }
  $('#impAnalyse').disabled = false;
}
async function publish() {
  if (!IMP.result) return;
  $('#impPublish').disabled = true;
  try {
    log('Envoi de la version…');
    const blob = new Blob([JSON.stringify(IMP.result.snap)], { type: 'application/json' });
    const up = await S.assets.upload(blob, { type: 'application/json' });
    const snap = IMP.result.snap;
    const vref = S.db.collection('versions').doc();
    await vref.set({ assetId: up.id, createdAt: snap.createdAt, note: snap.note || '', depName: snap.dep ? snap.dep.name || '' : '', pdfName: snap.scen ? snap.scen.name || '' : '', count: IMP.result.count, sizeBytes: up.sizeBytes });
    await S.db.doc('meta/current').set({ versionId: vref.id, assetId: up.id, createdAt: snap.createdAt });
    if (IMP.projDirty) await S.db.doc('meta/project').set(readProjForm($('#impProj')));
    log('Publié. L’équipe voit la nouvelle version.');
    setTimeout(() => { $('#importSheet').hidden = true; }, 900);
  } catch (e) {
    const c = e && e.code;
    log(c === 'too_large' ? 'Fichier trop volumineux pour être publié (20 Mo max).' : c === 'quota_or_state' ? 'Espace de stockage plein : supprime d’anciennes versions.' : c === 'invalid_argument' ? 'Seul le propriétaire peut publier.' : 'La publication a échoué (' + (e.message || c || e) + '). Réessaie.', true);
    $('#impPublish').disabled = false;
  }
}

boot();
