function viewQuestions() {
  const cols = depCols();
  const qcols = cols.filter(c => /question/i.test(c.name));
  const hc = (S.snap.dep && S.snap.dep.headerColors) || {};
  if (!qcols.length) return `<div class="view-title"><h1>Questions</h1></div><div class="empty"><h2>Pas de colonne « Questions »</h2><p>Les questions sont lues dans les colonnes du dépouillement dont le nom contient « question » (par exemple QUESTIONS MES).</p></div>`;
  const f = S.qFilter && qcols.some(c => c.key === S.qFilter) ? S.qFilter : '';
  const list = S.seqs.filter(s => s.cells && qcols.some(c => s.cells[c.key] && (!f || c.key === f)));
  const count = c => S.seqs.filter(s => s.cells && s.cells[c.key]).length;
  const total = S.seqs.reduce((a, s) => a + (s.cells ? qcols.filter(c => s.cells[c.key]).length : 0), 0);
  const btns = [['', 'Toutes · ' + total], ...qcols.map(c => [c.key, c.name + ' · ' + count(c)])].map(([v, l]) => `<button data-act="qf" data-val="${v}" aria-pressed="${f === v}">${esc(l)}</button>`).join('');
  return `<div class="view-title"><h1>Questions</h1><span class="hint num">${list.length} séquence${list.length > 1 ? 's' : ''} concernée${list.length > 1 ? 's' : ''}</span></div>
    <div class="filters"><div class="seg" role="group" aria-label="Filtrer par colonne">${btns}</div></div>
    ${list.length ? `<div class="results">${list.map(s => `<a class="qcard" href="#${s.hash}">${stripHTML(s)}<div class="qs">${qcols.filter(c => s.cells[c.key] && (!f || c.key === f)).map(c => `<div class="q"><span class="k"${cellStyle(hc[c.key] || '')}>${esc(c.name)}</span><span class="v">${esc(s.cells[c.key])}</span></div>`).join('')}</div></a>`).join('')}</div>`
      : '<div class="empty"><h2>Aucune question ouverte</h2><p>Les colonnes « Questions » du dépouillement sont vides.</p></div>'}`;
}

