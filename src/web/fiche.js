// ---------- page d'un décor : cartes repliables (version 19) ----------
// Placé par build/build_web.py dans le script de l'app, à la place de viewDecor() et decorNeeds() (src/app/js/15-fiche-decor.js : l'outil hors
// ligne et la page équipe gardent les leurs). Une carte fermée montre le début de ce qui est écrit, jamais un résumé. Au départ : les
// questions sont ouvertes jusqu'à 3, et tout est ouvert quand il n'y a que 3 séquences. Ensuite, le choix de la personne passe avant, tant
// qu'elle reste sur ce décor ou qu'elle y revient d'une séquence.
const FICHE = { cartes: {} };
const PEU = 3;
// appelé par route() (src/app/js/04-routes-ui.js) à chaque changement de page ; slug : le décor ouvert, ou null
function ficheArrivee(slug) {
  S.decorMsg = ''; S.decorErr = false;
  if (S.view === 'seq' || slug === S.decorSlug) return;
  Object.assign(S, { decorSlug: slug, needSub: '', ficheTab: 'need' }); FICHE.cartes = {};
}
// k : nom de la carte ; ouvert : son état au départ
function carte(k, titre, { apercu = '', compte = '', corps, ouvert = false, cls = '' }) {
  const o = k in FICHE.cartes ? FICHE.cartes[k] : ouvert;
  return `<details class="fcarte ${cls}" id="fc-${esc(k)}"${ouvert ? ' data-depart' : ''}${o ? ' open' : ''}><summary><h3 class="fct">${esc(titre)}</h3><span class="fca">${esc(apercu)}</span><span class="fcn">${esc(compte)}</span></summary><div class="fcb">${corps}</div></details>`;
}
const lienSeq = s => `<a class="seqlink ${s.cls}" href="#${s.hash}" title="${esc([s.sous, s.cells && s.cells[roles().action]].filter(Boolean).join(' · '))}">${esc(s.label)}</a>`;

// adresse, accès, contact… et fiche d'intervention absente
function ficheLieu(d) {
  const info = infoFor(d) || {}, F = window.__web.fichesDe(d), msg = S.decorMsg ? `<p class="log${S.decorErr ? ' err' : ''}" id="dfMsg">${esc(S.decorMsg)}</p>` : '';
  let corps;
  if (S.editDecor) corps = `<div class="dform" id="decorForm" data-key="${esc(ficheKey(d.name, d.ville))}" data-decor="${esc(d.name)}" data-ville="${esc(d.ville || '')}">
      ${DECOR_FIELDS.map(([k, l]) => `<label><span class="label">${l}</span>${k === 'notes' || k === 'acces' ? `<textarea id="df-${k}"${k === 'notes' && !window.__web.peut('noteFiche') ? ' readonly title="Notes : contributeurs et administrateurs"' : ''}>${esc(info[k] || '')}</textarea>` : `<input id="df-${k}" value="${esc(info[k] || '')}">`}</label>`).join('')}
      <p class="hint">Écrit dans l’onglet DECORS du dépouillement, à ton nom, noté dans l’historique.</p>${msg}
      <div class="row wmfoot"><button class="btn" type="button" data-act="cancelDecor">Annuler</button><button class="btn primary" type="button" data-act="saveDecor" id="dfSave">Enregistrer</button></div></div>`;
  else {
    const champs = DECOR_FIELDS.filter(([k]) => info[k]).map(([k, l]) => `<dt>${l}</dt><dd>${esc(info[k])}${k === 'adresse' ? '<br>' + mapLinks(info[k]) : ''}</dd>`).join('');
    corps = (champs ? `<dl class="fields">${champs}</dl>` : '<p class="hint">Pas encore d’adresse, d’accès ni de contact.</p>')
      + (champs && info.updatedAt ? `<p class="hint">Modifié${info.updatedBy ? ' par ' + esc(info.updatedBy) : ''} le ${new Date(info.updatedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</p>` : '')
      + (F && !F.liste.length ? `<p class="hint">Aucune fiche d’intervention${F.dossier ? '' : ' (pas de dossier FICHES INTERVENTION à côté du dépouillement)'}</p>` : '')
      + `${msg}<p class="fcpied"><button class="btn primary small" type="button" data-act="editDecor">${champs ? 'Modifier' : 'Ajouter'}</button></p>`;
  }
  const apercu = info.adresse ? info.adresse.split('\n')[0] : 'Pas encore d’adresse';
  if (S.editDecor || S.decorMsg) FICHE.cartes.lieu = true;
  return `<div class="fpile">${carte('lieu', 'Fiche décor', { apercu, corps })}</div>`;
}

// ce que dit le dépouillement pour ces séquences : questions sans réponse, puis une carte par colonne, textes identiques réunis
function ficheBesoins(seqs, avecSous) {
  const W = window.__web, qs = W.questionsDe(seqs), vides = [], peu = seqs.length <= PEU;
  const cartes = depCols().filter(c => !c.role && !/question/i.test(c.name)).map(c => {
    const m = new Map();
    for (const s of seqs) {
      const v = s.cells && (s.cells[c.key] || '').trim(); if (!v) continue;
      const k = normKey(v).replace(/[\s.;,]+$/, '');
      if (!m.has(k)) m.set(k, { v, l: [] });
      m.get(k).l.push(s);
    }
    if (!m.size) { vides.push(c.name); return ''; }
    const T = [...m.values()], sous = l => (avecSous ? [...new Set(l.map(s => (s.sous || '').toUpperCase()).filter(Boolean))].map(n => `<span class="nsub">${esc(n)}</span>`).join('') : '');
    return carte('c-' + c.key, c.name, { apercu: T.map(t => t.v.replace(/\s+/g, ' ')).join(' · '), compte: pluriel(T.length, 'texte'), ouvert: peu,
      corps: `<ul class="fl">${T.map(t => `<li><span class="nt">${esc(t.v)}</span><span class="ns">${t.l.map(lienSeq).join('')}${sous(t.l)}</span></li>`).join('')}</ul>` });
  }).join('');
  return (qs.length ? carte('questions', 'Questions ouvertes', { apercu: qs.map(q => q.question).join(' · '), compte: String(qs.length), ouvert: peu || qs.length <= PEU, cls: 'fquest',
    corps: `<ul class="fl">${qs.map(q => `<li>${W.lienSeq(q.seq)}<span class="nt">${q.pour ? W.pourTags(q) + ' ' : ''}${esc(q.question)}</span></li>`).join('')}</ul>` }) : '')
    + (cartes ? `<div class="fpile">${cartes}</div>` : '<p class="hint">Aucune colonne déco remplie pour ces séquences.</p>')
    + (vides.length ? `<p class="hint">Rien de noté : ${vides.map(esc).join(', ')}</p>` : '');
}

// une carte par épisode : les numéros restent cliquables quand elle est fermée
function ficheSequences(seqs) {
  const r = roles(), eps = multiEp() ? [...new Set(seqs.map(s => s.ep))].sort((a, b) => (a || 1e9) - (b || 1e9)) : [null];
  const ligne = s => `<a class="fseq" href="#${s.hash}"><span class="seqlink ${s.cls}">${esc(s.label)}</span><span class="fs1"><b>${s.sous ? esc(s.sous.toUpperCase()) : 'sans sous-décor'}</b><span>${esc(effLabel(s))}</span>${ecartBadge(s, true)}${tourCourt(s) ? `<span class="fsd">${esc(tourCourt(s))}</span>` : ''}</span><span class="fs2">${esc((s.cells && s.cells[r.action]) || '')}</span></a>`;
  const blocs = eps.map(e => {
    const l = e === null ? seqs : seqs.filter(s => s.ep === e);
    return `<div class="fep">${carte('ep-' + e, e === null ? pluriel(l.length, 'séquence') : epName(e).replace('Ép.', 'Épisode'), { compte: e === null ? '' : l.length + ' séq.', corps: l.map(ligne).join(''), ouvert: seqs.length <= PEU })}<div class="fepn">${l.map(lienSeq).join('')}</div></div>`;
  }).join('');
  const t = tournageDecor(seqs);
  return `<div class="fpile">${blocs}</div>` + (t ? `<div class="fpile">${carte('tournage', 'Tournage', { apercu: t.jours.join(', ') || 'Sans date', compte: t.jours.length ? pluriel(t.jours.length, 'jour') : '', corps: t.html, ouvert: seqs.length <= PEU })}</div>` : '');
}

function viewDecor() {
  const est = x => decorHash(x) === 'decor-' + S.decorSlug, d = decorStats().find(est) || decorStats(S.all).find(est);
  if (!d) return `<div class="empty"><h1>Décor introuvable</h1><p>Il n’est plus dans le dépouillement : supprimé, ou renommé.</p><div class="tips"><a class="btn" href="#decors">Tous les décors</a></div></div>`;
  addRecent(d.name, decorHash(d));
  // précédent et suivant, dans l'ordre de l'onglet Décors
  const dans = decorOrder(), ord = dans.some(x => x.dk === d.dk) ? dans : decorStats().filter(x => x.name !== '(sans décor)'), i = ord.findIndex(x => x.dk === d.dk);
  const voisin = (x, sens) => (x ? `<a class="btn small" href="#${decorHash(x)}" title="Décor ${sens < 0 ? 'précédent' : 'suivant'} dans la liste">${sens < 0 ? '‹ ' : ''}${esc(x.name)}${x.ville && x.ville !== d.ville ? ' · ' + esc(x.ville) : ''}${sens > 0 ? ' ›' : ''}</a>` : '');
  // bandeau : seulement ce qui est écrit dans le dépouillement
  const uniques = f => [...new Set(d.seqs.map(f).filter(Boolean))], ie = {}, sous = d.subList.filter(x => x.key), nEcart = d.seqs.filter(s => s.ecart && s.ecart.length).length, nDecales = d.seqs.filter(s => s.decale).length;
  d.seqs.forEach(s => { const v = (s.ie || '').trim(); if (v) { const k = v + (s.ieSrc === 'scen' ? ' (scénario)' : ''); ie[k] = (ie[k] || 0) + 1; } });
  const seulement = S.ep !== '' && S.all.filter(s => s.dk === d.dk).length > d.seqs.length ? ' SEULEMENT' : '';
  const infos = [d.ville ? `<b>${esc(d.ville)}</b>` : '', ...uniques(s => (s.region || '').trim()).map(esc), multiEp() ? uniques(s => s.ep).sort((a, b) => a - b).map(e => esc(epName(e).toUpperCase())).join(' ') + seulement : '',
    pluriel(d.seqs.length, 'séquence'), sous.length ? pluriel(sous.length, 'sous-décor') : '', Object.entries(ie).map(([k, n]) => esc(k) + ' ' + n).join(' · '),
    nEcart ? `<span class="ecart">⚠ ${pluriel(nEcart, 'écart')} avec le scénario</span>` : '', nDecales ? `<span class="ecart">⚠ ${pluriel(nDecales, 'numéro')} à vérifier</span>` : ''].filter(Boolean);
  const F = window.__web.fichesDe(d), pdf = F ? F.liste.map(f => `<button class="btn small" type="button" data-act="webFicheInt" data-id="${esc(f.id)}">${F.liste.length > 1 ? esc(f.nom) : 'Fiche d’intervention (PDF)'}</button>`).join('') : '';
  const note = boutonNote(d.dk);
  // le sous-décor choisi vaut pour toute la page : boutons à l'ordinateur, menu au téléphone
  const choix = d.subList.length > 1 ? [['', 'Tout le décor', d.seqs]].concat(d.subList.map(x => [x.key || '_none', x.key ? x.name : 'Sans sous-décor', x.seqs])) : [];
  const [sf, , seqs] = choix.find(x => x[0] === S.needSub) || ['', '', d.seqs];
  const sousHTML = choix.length ? `<div class="fsous nosm" role="group" aria-label="Sous-décor">${choix.map(([k, n, l]) => `<button type="button" data-act="needSub" data-val="${esc(k)}" aria-pressed="${k === sf}">${esc(n)} <span>${l.length}</span></button>`).join('')}</div>
    <label class="fsoust smonly"><span>Sous-décor</span><select id="fSous">${choix.map(([k, n, l]) => `<option value="${esc(k)}"${k === sf ? ' selected' : ''}>${esc(n)} (${l.length})</option>`).join('')}</select></label>` : '';
  const vue = (v, nom) => `<button type="button" data-act="ficheTab" data-val="${v}" aria-pressed="${S.ficheTab === v}">${nom}</button>`;
  return `<div class="pager dpager"><a class="btn small" href="#decors">← Décors</a><span class="dnav">${voisin(ord[i - 1], -1)}${voisin(ord[i + 1], 1)}</span></div>
    <div class="dband frame"><h1>${esc(d.name)}</h1><div class="bmeta">${infos.map(x => `<span>${x}</span>`).join('')}</div>${pdf || note ? `<div class="fpdf">${pdf}${note}</div>` : ''}</div>
    ${ficheIntentions(d, sf)}
    ${ficheLieu(d)}
    ${sousHTML}
    <div class="mtabs smonly">${vue('need', 'Besoins déco')}${vue('seq', 'Séquences · ' + seqs.length)}</div>
    <div class="fgrid ft-${S.ficheTab}">
      <section class="fneeds"><h2 class="fh">Besoins déco</h2>${ficheBesoins(seqs, choix.length > 0 && !sf)}</section>
      <section class="fseqs"><h2 class="fh">Séquences</h2>${ficheSequences(seqs)}</section>
    </div>`;
}
// carte ouverte ou fermée à la main (« toggle » arrive aussi pour les cartes dessinées ouvertes : elles sont alors dans leur état de départ)
$('#main').addEventListener('toggle', e => {
  const c = e.target; if (!c.classList.contains('fcarte')) return;
  const k = c.id.slice(3); if (c.open === 'depart' in c.dataset) delete FICHE.cartes[k]; else FICHE.cartes[k] = c.open;
}, true);
$('#main').addEventListener('change', e => { if (e.target.id === 'fSous') { S.needSub = e.target.value; render(); } });
