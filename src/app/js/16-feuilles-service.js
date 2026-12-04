// ---------- feuilles de service ----------
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_AB = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function dateObj(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function todayISO() { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
function dayLong(day) { if (!day.date) return day.title || 'Date non reconnue'; const d = dateObj(day.date); const w = WEEKDAYS[d.getDay()]; return w[0].toUpperCase() + w.slice(1) + ' ' + d.getDate() + ' ' + MONTHS_FR[d.getMonth()] + ' ' + d.getFullYear(); }
function dayShort(day) { if (!day.date) return day.jour || '?'; const d = dateObj(day.date); return (day.jour ? day.jour + ' · ' : '') + WEEKDAYS[d.getDay()].slice(0, 3) + '. ' + d.getDate() + ' ' + MONTHS_AB[d.getMonth()]; }
function matchSeq(tok) {
  const id = P.normId(tok);
  let s = S.all.find(x => x.id === id);
  if (s) return { s, approx: false };
  const base = id.replace(/[A-Z]+$/, '');
  if (base !== id) { s = S.all.find(x => x.id === base); if (s) return { s, approx: true }; }
  s = S.all.find(x => x.id.startsWith(id) && /^[A-Z]/.test(x.id.slice(id.length)));
  return s ? { s, approx: true } : { s: null, approx: false };
}
let pdfP = null;
function loadPdfOnly() {
  if (window.pdfjsLib) return Promise.resolve();
  if (!pdfP) pdfP = window.__loadPdf ? window.__loadPdf() : loadScript('vendor/pdf.min.js').then(() => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href; });
  return pdfP;
}
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
async function loadFDS() {
  S.fds = Object.assign(S.fds || {}, { status: 'loading', progress: null, error: '' });
  if (S.view === 'fds') render();
  try {
    const r = await S.srv.listFDS();
    const results = [], todo = [];
    for (const f of r.files) {
      const lk = 'fds:' + f.id + ':' + f.updated;
      const txt = (r.parsed && r.parsed[f.id]) || lsGet(lk);
      if (txt) { try { results.push({ file: f, fds: JSON.parse(txt) }); continue; } catch (e) {} }
      todo.push(f);
    }
    S.fds.progress = { done: 0, total: todo.length };
    if (todo.length && S.view === 'fds') render();
    for (const f of todo) {
      try {
        await loadPdfOnly();
        const b64 = await S.srv.getFDS(f.id);
        const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const fds = window.FDS.parseFDS(await P.pdfToLines(window.pdfjsLib, u));
        const json = JSON.stringify(fds);
        lsSet('fds:' + f.id + ':' + f.updated, json);
        S.srv.saveParsedFDS(f.id, f.updated, json).catch(() => {});
        results.push({ file: f, fds });
      } catch (e) { results.push({ file: f, fds: null, error: (e && e.message) || String(e) }); }
      S.fds.progress.done++;
      if (S.view === 'fds') render();
    }
    buildDays(results);
    S.fds.status = 'ready';
  } catch (e) {
    S.fds.status = 'error';
    const msg = String(e && e.message || e);
    S.fds.error = /Accès refusé/.test(msg) ? 'Accès refusé par le script Google : réexporte le fichier équipe depuis ton outil, puis remplace-le sur le Drive.'
      : /introuvable|not found|Unexpected error|Exception|Identifiant|Invalid argument/i.test(msg) ? 'Le script Google ne trouve pas le dossier des FDS : vérifie FDS_FOLDER_ID dans Code.gs, puis redéploie une nouvelle version (' + msg + ').'
      : 'Impossible de lire le dossier des FDS (' + msg + ').';
  }
  if (['fds', 'fdsday', 'seq', 'decor'].includes(S.view)) render();
}
function buildDays(results) {
  const byDate = {}, undated = [], failed = [];
  for (const r of results) {
    if (!r.fds) { failed.push(r); continue; }
    let date = r.fds.date;
    if (!date) { undated.push(r); continue; }
    if (!byDate[date] || byDate[date].file.updated < r.file.updated) byDate[date] = r;
  }
  const days = Object.keys(byDate).map(date => {
    const r = byDate[date];
    return { key: date, date, jour: r.fds.jour, kind: 'fds', fds: r.fds, file: r.file, title: r.fds.title };
  });
  // prévisions de la FDS la plus récente, pour les jours sans FDS
  const last = days.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  if (last) for (const p of last.fds.previsions || []) {
    if (!p.date || byDate[p.date] || p.date <= last.date) continue;
    days.push({ key: p.date, date: p.date, jour: p.jour, kind: 'prev', prev: p, from: last, title: p.title });
  }
  undated.forEach(r => days.push({ key: 'x' + r.file.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 20), date: null, jour: r.fds.jour, kind: 'fds', fds: r.fds, file: r.file, title: r.file.name }));
  days.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const bySeq = {};
  for (const day of days) {
    const toks = day.kind === 'fds' ? day.fds.sequences : day.prev.sequences;
    day.items = toks.map(t => Object.assign({ tok: t }, matchSeq(t)));
    day.items.forEach(it => { if (it.s) (bySeq[it.s.id] = bySeq[it.s.id] || []).push(day); });
  }
  S.fds.days = days; S.fds.bySeq = bySeq; S.fds.failed = failed;
}
function seqChip(it) {
  if (!it.s) return `<span class="seqchip unk" title="Pas dans le dépouillement">${esc(it.tok)}</span>`;
  const c = it.s.colors && roles().decor ? it.s.colors[roles().decor] : null;
  return `<span class="seqchip"${cellStyle(c)} title="${esc(it.s.decor || '')}">${esc(it.tok)}${it.approx ? ' ≈' + esc(it.s.label) : ''}</span>`;
}
function dayCard(day, today) {
  const d = day.date ? dateObj(day.date) : null;
  const addr = day.kind === 'fds' ? day.fds.address : (day.prev.fields['LIEU'] || '');
  const decor = day.kind === 'prev' ? (day.prev.fields['DÉCOR'] || day.prev.fields['DECOR'] || '') : '';
  const hor = day.kind === 'fds' ? day.fds.horaires : (day.prev.fields['HORAIRES'] || '');
  const pdf = day.kind === 'fds' && day.file && day.file.url ? `<a class="dpdf" href="${esc(day.file.url)}" target="_blank" rel="noopener" aria-label="Ouvrir le PDF de la FDS ${esc(day.jour || '')}">${PDF_ICON}PDF</a>` : '';
  return `<div class="daycard${day.kind === 'prev' ? ' prev' : ''}${day.date === today ? ' today' : ''}">
    <a class="dj" href="#fds-${day.key}"><b>${esc(day.jour || '?')}</b>${d ? `<span>${WEEKDAYS[d.getDay()].slice(0, 3)}. ${d.getDate()}</span><span>${MONTHS_AB[d.getMonth()]}</span>` : ''}</a>
    <a class="db" href="#fds-${day.key}"><span class="t">${esc(dayLong(day))} ${day.date === today ? '<span class="chip ink">Aujourd’hui</span>' : ''} ${day.kind === 'prev' ? '<span class="chip">Prévision</span>' : ''}</span>
      ${hor ? `<span class="m">${esc(hor)}</span>` : ''}${decor ? `<span class="m">${esc(decor)}</span>` : ''}${addr ? `<span class="m">${esc(addr)}</span>` : ''}
      <span class="seqchips">${day.items.map(seqChip).join('')}</span></a>${pdf}</div>`;
}
const PDF_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.8h8.5L19 7.3V21.2H6z"/><path d="M14.5 2.8v4.5H19"/><path d="M8.6 12.6h7.8M8.6 15.6h7.8M8.6 18.4h5"/></svg>';
function viewFDS() {
  const F = S.fds || {};
  const head = `<div class="view-title"><h1>Feuilles de service</h1><span class="hint">${F.days ? F.days.filter(d => d.kind === 'fds').length + ' FDS' : ''} <button class="btn small" type="button" data-act="fdsReload" style="margin-left:8px">Actualiser</button></span></div>`;
  if (F.status === 'error') return head + `<div class="empty"><h2>FDS indisponibles</h2><p>${esc(F.error)}</p></div>`;
  if (F.status !== 'ready') {
    const pr = F.progress && F.progress.total ? `<p>Lecture des nouvelles FDS : <b class="num">${F.progress.done} / ${F.progress.total}</b>. Chaque FDS n’est lue qu’une fois pour toute l’équipe.</p>` : '<p>Recherche des feuilles de service dans le Drive…</p>';
    return head + `<div class="empty"><h2>Chargement</h2>${pr}</div>`;
  }
  if (!F.days.length) return head + `<div class="empty"><h2>Aucune FDS</h2><p>Dépose les feuilles de service (PDF) dans le dossier FDS du Drive : elles apparaissent ici automatiquement.</p></div>`;
  const today = todayISO();
  const now = F.days.filter(d => d.date === today), next = F.days.filter(d => d.date && d.date > today), past = F.days.filter(d => d.date && d.date < today).reverse(), und = F.days.filter(d => !d.date);
  let h = head;
  if (now.length) h += `<h2 class="label" style="margin:0 0 8px">Aujourd’hui</h2><div class="days" style="margin-bottom:18px">${now.map(d => dayCard(d, today)).join('')}</div>`;
  if (next.length) h += `<h2 class="label" style="margin:0 0 8px">À venir</h2><div class="days" style="margin-bottom:18px">${next.map(d => dayCard(d, today)).join('')}</div>`;
  if (past.length) h += `<details ${now.length || next.length ? '' : 'open'}><summary class="label" style="cursor:pointer;margin-bottom:8px">Jours passés · ${past.length}</summary><div class="days">${past.map(d => dayCard(d, today)).join('')}</div></details>`;
  if (und.length) h += `<h2 class="label" style="margin:18px 0 8px">Date non reconnue</h2><div class="days">${und.map(d => dayCard(d, today)).join('')}</div>`;
  if (F.failed && F.failed.length) h += `<p class="log err" style="margin-top:14px">Illisible : ${F.failed.map(r => esc(r.file.name)).join(', ')}</p>`;
  return h;
}
function isDecoDept(name) { return /d[ée]cor|accessoir/i.test(P.fold(name)); }
function viewFDSDay() {
  const F = S.fds || {};
  if (F.status !== 'ready') return viewFDS();
  const i = F.days.findIndex(d => d.key === S.dayKey);
  const day = F.days[i];
  if (!day) return `<div class="empty"><h2>Jour introuvable</h2><p>Cette FDS n’est plus dans le dossier.</p><div class="tips"><a class="btn" href="#fds">Toutes les FDS</a></div></div>`;
  const prev = F.days[i - 1], next = F.days[i + 1];
  const cols = depCols(), r = roles();
  const skip = new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.action].filter(Boolean));
  let h = `<div class="pager">${prev ? `<a class="btn small" href="#fds-${prev.key}">← ${esc(dayShort(prev))}</a>` : '<a class="btn small" href="#fds">← FDS</a>'}${next ? `<a class="btn small" href="#fds-${next.key}">${esc(dayShort(next))} →</a>` : '<span></span>'}</div>
    <div class="view-title"><h1>${esc(day.jour || '')} · ${esc(dayLong(day))}</h1>${day.kind === 'prev' ? '<span class="chip">Prévision</span>' : ''}</div>`;
  if (day.kind === 'prev') {
    const p = day.prev;
    h += `<section class="panel" style="margin-bottom:14px"><h2>Prévision</h2><dl class="fields">${Object.entries(p.fields).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <p class="hint" style="margin:10px 0 0">Tirée de la FDS ${esc(dayShort(day.from))}. Elle sera remplacée par la vraie FDS de ce jour dès qu’elle sera déposée.</p></section>`;
  } else {
    const f = day.fds;
    h += `<a class="pdfbig" target="_blank" rel="noopener" href="${esc(day.file.url)}">${PDF_ICON}<span><b>Ouvrir la feuille de service (PDF)</b><span>${esc(day.file.name)} · version du ${new Date(day.file.updated).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span></span></a>
      <div class="infobar">${f.horaires ? `<span class="chip ink">Tournage ${esc(f.horaires)}</span>` : ''}${f.pause ? `<span class="chip">Pause ${esc(f.pause)}</span>` : ''}</div>`;
    if (f.note && f.note.length) h += `<div class="fdsnote" style="margin-top:14px"><b>Note à l’équipe</b>${f.note.map(l => `<span>${esc(l)}</span>`).join('')}</div>`;
    if (f.places && f.places.length) {
      // décor principal du jour pour proposer l'adresse
      const cnt = {}; day.items.forEach(it => { if (it.s && it.s.decor) { const k = ficheKey(it.s.decor, it.s.ville); (cnt[k] = cnt[k] || [it.s.decor, 0, k])[1]++; } });
      const main = Object.values(cnt).sort((a, b) => b[1] - a[1])[0];
      const mainKey = main ? main[2] : null, mainInfo = mainKey ? (S.decorInfo || {})[mainKey] : null;
      h += `<section class="panel" style="margin-top:14px"><h2>Lieux · d’après la FDS</h2><div class="places">${f.places.map(pl => {
        const isAddr = /ADRESSE|CANTINE|BUREAU|PARKING|RDV/.test(pl.label) && /\d/.test(pl.value);
        const offer = /^ADRESSE/.test(pl.label) && S.srv && main && !(mainInfo && mainInfo.adresse);
        return `<div class="pl"><span class="k">${esc(pl.label)}</span><span>${esc(pl.value)}${isAddr ? '<br>' + mapLinks(pl.value) : ''}${offer ? `<br><button class="btn small" type="button" style="margin-top:6px" data-act="useAddr" data-key="${esc(mainKey)}" data-addr="${esc(pl.value)}">Enregistrer comme adresse du décor ${esc(main[0])}</button>` : ''}</span></div>`;
      }).join('')}</div></section>`;
    }
  }
  // séquences du jour
  const depts = day.kind === 'fds' ? day.fds.depts : [];
  const deco = depts.filter(d => isDecoDept(d.name));
  const notesFor = (tok, list) => list.flatMap(d => d.items.filter(it => it.seqs.includes(tok)).map(it => ({ dept: d.name, sub: it.sub, text: it.text })));
  h += `<h2 class="label" style="margin:18px 0 8px">Séquences du jour · ${day.items.length}</h2>
    <div class="srclegend"><span>Origine des infos :</span>${day.kind === 'fds' ? '<span class="src-fds"><span class="srctag">FDS</span></span> feuille de service' : ''}<span class="src-dep"><span class="srctag">Dépouillement</span></span> ton dépouillement</div><div class="days">`;
  day.items.forEach(it => {
    const s = it.s;
    const decoNotes = notesFor(it.tok, deco), other = notesFor(it.tok, depts.filter(d => !isDecoDept(d.name)));
    const filled = s && s.cells ? cols.filter(c => !skip.has(c.key) && s.cells[c.key]).map(c => `<dt>${esc(c.name)}</dt><dd class="${/question/i.test(c.name) ? 'q' : ''}">${esc(s.cells[c.key])}</dd>`).join('') : '';
    h += `<div class="shootseq">${s ? `<a href="#${s.hash}" style="text-decoration:none;color:inherit">${stripHTML(s, it.approx ? `<span class="chip warn">FDS : ${esc(it.tok)}</span>` : '')}</a>` : `<div class="strip"><span class="sw"></span><span class="seqnum num">${esc(it.tok)}</span><span class="slug"><span class="where">Pas dans le dépouillement</span></span></div>`}
      <div class="body">
        ${day.kind === 'fds' ? `<div class="src src-fds"><span class="srctag">FDS · Décoration / accessoires</span>
          ${decoNotes.length ? decoNotes.map(n => `<div class="decoline">${n.sub ? `<span class="sub">${esc(n.sub)}</span><br>` : ''}${esc(n.text)}</div>`).join('') : '<span class="none">Pas de consigne déco pour cette séquence dans la FDS.</span>'}
          ${other.length ? `<details class="depts"><summary>Autres départements de la FDS · ${other.length}</summary><ul>${other.map(n => `<li><b>${esc(n.dept)}</b> : ${esc(n.text)}</li>`).join('')}</ul></details>` : ''}
        </div>` : ''}
        <div class="src src-dep"><span class="srctag">Dépouillement</span>
          ${s && s.cells ? `${r.action && s.cells[r.action] ? `<div>${esc(s.cells[r.action])}</div>` : ''}${filled ? `<dl class="fields">${filled}</dl>` : ''}${!filled && !(r.action && s.cells[r.action]) ? '<span class="none">Ligne vide dans le dépouillement.</span>' : ''}` : '<span class="none">Cette séquence n’a pas de ligne dans le dépouillement.</span>'}
        </div>
      </div></div>`;
    if (day.kind === 'fds' && day.fds.lunchAfter === it.tok) h += `<div class="lunch">Coupure déjeuner${day.fds.pause ? ' · ' + esc(day.fds.pause) : ''}</div>`;
  });
  h += '</div>';
  if (day.kind === 'fds') {
    const gen = deco.flatMap(d => d.items.filter(it => !it.seqs.length));
    if (gen.length) h += `<section class="panel" style="margin-top:14px"><h2><span class="src-fds"><span class="srctag">FDS</span></span> Consignes déco générales</h2><ul style="margin:0;padding-left:18px;display:grid;gap:4px">${gen.map(it => `<li>${it.sub ? `<b>${esc(it.sub)}</b> : ` : ''}${esc(it.text)}</li>`).join('')}</ul></section>`;
    if (depts.length) h += `<section class="panel depts" style="margin-top:14px"><h2><span class="src-fds"><span class="srctag">FDS</span></span> Tous les départements</h2>${depts.map(d => `<details${isDecoDept(d.name) ? ' open' : ''}><summary>${esc(d.name)}${d.pat ? ` <span class="hint">· PAT ${esc(d.pat)}</span>` : ''}</summary><ul>${d.items.map(it => `<li>${it.seqs.length ? `<b>Séq. ${esc(it.seqs.join(', '))}</b> : ` : ''}${it.sub ? `<i>${esc(it.sub)}</i> · ` : ''}${esc(it.text)}</li>`).join('')}</ul></details>`).join('')}</section>`;
  }
  return h;
}

