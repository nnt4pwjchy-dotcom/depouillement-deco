// ---------- notes et photos de repérage (version 23) ----------
// Placé par build/build_web.py dans le script de l'app, comme fiche.js. Trois choses :
//   - « ＋ Note » (onglet Décors, page d'un décor) : une personne dont la case « Repérage » est cochée envoie une note et des photos. Le brouillon et
//     les photos pas encore parties restent sur l'appareil ; l'envoi reprend après une coupure, rien ne part deux fois ;
//   - « À ranger » (#aranger, #note-…), administrateurs : un passage sélectionné dans la note devient une intention déco, affichée sur les décors
//     choisis et ajoutée à la suite des cases cochées. L'app ne découpe pas la note et ne propose ni passage, ni colonne ;
//   - page Projet : dossiers de l'équipe et tableau de consultation.
// Avec un script d'avant la version 23, le droit « reperer » et ces données n'existent pas : rien de tout cela ne s'affiche.
const O = WEB.outils;
const ESPACE = /\s/, MAX_PHOTOS = 60, MAX_PHOTO = 15 * 1048576;
const RANGE = { note: '', cur: null, voir: null, coches: {}, cibles: [], filtre: '', col: '', feuille: false, busy: '', err: '', arme: '' };   // écran d'une note
const ENVOI = { ouvert: false, lu: false, enCours: false, err: '', refus: '', d: null };   // fenêtre « ＋ Note » ; d : le brouillon
const DOSSIERS = { edit: '', lien: '', busy: '', err: '' };

const reperage = () => (WEB.payload && WEB.payload.reperage) || null;
const notesReperage = () => (reperage() && WEB.peut('reperer') ? reperage().notes : []);
const intentionsDeco = () => (WEB.payload && WEB.payload.intentions) || [];
const noteReperage = id => notesReperage().find(n => n.id === id) || null;
const peutRanger = () => WEB.estAdmin() && !!reperage();
const petitEcran = () => window.matchMedia('(max-width: 900px)').matches;
const jourRep = j => { const [a, m, d] = String(j).split('-').map(Number); return a && m && d ? new Date(a, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : String(j || ''); };
const nomLieu = (decor, lieu) => decor + (lieu ? ' · ' + lieu : '');
const nomNote = n => (n.decor ? nomLieu(n.decor, n.lieu) : 'Plusieurs décors');
const cleDecor = (decor, lieu) => (lieu ? normKey(lieu) + ' | ' : '') + normKey(decor);
const cleDe = c => cleDecor(c.decor, c.lieu);
const nomCible = c => c.decor + (c.sous ? ' › ' + c.sous : '');
const tousDecors = () => avecNom(decorStats(S.all)).sort((a, b) => a.name.localeCompare(b.name, 'fr') || String(a.ville).localeCompare(String(b.ville), 'fr'));
const colonnesBesoins = () => depCols().filter(c => !c.role && !/question/i.test(c.name));
const memeTitre = (a, b) => normKey(a) === normKey(b);
/** Le texte est-il dans la case, seul sur ses lignes ? */
const dansLaCase = (cas, texte) => ('\n' + cas + '\n').includes('\n' + texte + '\n');
function prendreReperage(rep) {
  if (!WEB.payload) return;
  if (rep.reperage !== undefined) WEB.payload.reperage = rep.reperage;
  if (rep.intentions) WEB.payload.intentions = rep.intentions;
  if (!WEB.vitesse.appliquer(rep)) WEB.majLocale();
}

// ---------- ce qui reste à faire (administrateurs) ----------
/** Morceaux de la note déjà rangés ou laissés de côté : [{de, a, i: intention ou null}]. */
const morceaux = n => intentionsDeco().filter(i => i.note === n.id).map(i => ({ de: i.de, a: i.a, i })).concat((n.laisses || []).map(l => ({ de: l[0], a: l[1], i: null })));
/** Lignes écrites de la note qu'aucun morceau ne touche. */
function resteNote(n) {
  const M = morceaux(n); let p = 0, r = 0;
  for (const l of n.texte.split('\n')) { const a = p, b = p + l.length; p = b + 1; if (l.trim() && !M.some(x => x.de < b && x.a > a)) r++; }
  return r;
}
const noteFinie = n => n.fini || !resteNote(n);
const notesARanger = () => notesReperage().filter(n => !noteFinie(n));
const aRemettre = () => intentionsDeco().filter(i => (i.remettre || []).length);
// décors d'une intention qui n'existent plus sous ce nom dans le dépouillement
function sansDecor() {
  if (!S.all.length) return [];
  const connus = new Set(S.all.map(s => s.dk)), out = [];
  intentionsDeco().forEach(i => { const vus = {}; i.cibles.forEach(c => { const k = cleDe(c); if (!connus.has(k) && !vus[k]) { vus[k] = 1; out.push({ i, c }); } }); });
  return out;
}
const nARanger = () => (peutRanger() ? notesARanger().length + aRemettre().length + sansDecor().length : 0);

// ---------- boutons, encadré vert de la page d'un décor ----------
/** « ＋ Note » : le même bouton dit où en est un envoi. dk : le décor de la page. */
function boutonNote(dk = '') {
  if (!reperage() || !WEB.peut('reperer')) return '';
  lireBrouillon();
  const d = ENVOI.d, fait = d && d.parti ? d.photos.filter(p => p.ok).length : 0;
  return `<button class="btn primary" type="button" data-act="repNote" data-dk="${esc(dk)}">${!d || !d.parti ? '＋ Note' : ENVOI.enCours ? `Envoi… ${d.photos.length ? fait + '/' + d.photos.length : ''}` : 'Reprendre l’envoi'}</button>`;
}
function boutonsReperage() {
  const n = nARanger(), note = boutonNote();
  return n || note ? `<span class="vtbtns">${n ? `<a class="btn" href="#aranger" id="btnRanger">À ranger · ${n}</a>` : ''}${note}</span>` : '';
}
/** Intentions déco de ce décor ; sf : sous-décor choisi (« _none » : aucun). Une intention sur tout le décor y est toujours. */
function ficheIntentions(d, sf) {
  const L = intentionsDeco().map(i => ({ i, ici: i.cibles.filter(c => cleDe(c) === d.dk) })).filter(x => x.ici.some(c => !sf || !c.sous || normKey(c.sous) === sf)); if (!L.length) return '';
  const corps = L.map(({ i, ici }) => {
    const ailleurs = i.cibles.filter(c => !ici.includes(c)), n = noteReperage(i.note), col = i.colonne && depCols().find(c => memeTitre(c.name, i.colonne));
    // seulement les cases où le texte est vraiment écrit
    const nums = i.seqs.map(normKey), seqs = col ? S.all.filter(s => s.cells && nums.includes(normKey(O.seqText(s))) && dansLaCase(O.lireCase(s, col), i.texte)) : [];
    return `<li><span class="nt">${esc(i.texte)}</span><span class="ns">${ici.map(c => `<span class="nsub">${c.sous ? esc(c.sous) : 'Tout le décor'}</span>`).join('')}</span>
      ${seqs.length ? `<span class="aussi">Dans le tableau, ${esc(col.name)} : ${seqs.map(lienSeq).join(' ')}</span>` : ''}
      ${ailleurs.length ? `<span class="aussi">Aussi sur : ${ailleurs.map(c => `<a href="#${decorHash({ name: c.decor, ville: c.lieu })}">${esc(nomCible(c))}</a>`).join(', ')}</span>` : ''}
      ${n || peutRanger() ? `<span class="aussi rppied">${n ? `<a href="#note-${esc(n.id)}">Note du ${esc(jourRep(n.jour))}</a>` : ''}${peutRanger() ? boutonRetirer(i) : ''}</span>` : ''}</li>`;
  }).join('');
  return `<div class="finzone">${carte('intentions', 'Intentions déco', { apercu: L.map(x => x.i.texte.replace(/\s+/g, ' ')).join(' · '), compte: String(L.length), ouvert: true, cls: 'fquest finten', corps: `<ul class="fl">${corps}</ul>` })}</div>`;
}
const boutonRetirer = i => `<button class="lien" type="button" data-act="repRetirer" data-id="${esc(i.id)}"${RANGE.busy ? ' disabled' : ''}>${RANGE.arme === i.id ? 'Confirmer : retirer partout' : 'Retirer'}</button>`;

// ---------- écran #aranger ----------
function ligneNote(n) {
  const fin = noteFinie(n), r = resteNote(n), k = n.photos.length;
  return `<a class="nligne" href="#note-${esc(n.id)}"><b>${esc(nomNote(n))}</b>${!n.texte ? '<span class="etat gris">Photos</span>' : !peutRanger() ? '<span class="etat ok">✓ Envoyée</span>' : fin ? '<span class="etat ok">✓ Rangée</span>' : `<span class="etat">${pluriel(r, 'ligne')} à ranger</span>`}<span class="deb">${esc([jourRep(n.jour), peutRanger() ? n.nom : '', k ? pluriel(k, 'photo') : '', n.texte.replace(/\s+/g, ' ').slice(0, 90)].filter(Boolean).join(' · '))}</span></a>`;
}
function viewARanger() {
  const tete = `<div class="pager"><a class="btn small" href="#decors">← Décors</a></div><div class="view-title"><h1>${peutRanger() ? 'À ranger' : 'Mes notes de repérage'}</h1><span class="vtbtns">${boutonNote()}</span></div>`;
  if (!reperage() || !WEB.peut('reperer')) return `${tete}<div class="empty"><h2>Pas de notes de repérage ici</h2><p>Elles sont visibles des personnes dont la case « Repérage » est cochée (page Projet, Personnes).</p></div>`;
  const N = notesReperage().slice().sort((a, b) => b.date.localeCompare(a.date)), admin = peutRanger(), pile = L => `<div class="fpile">${L.map(ligneNote).join('')}</div>`;
  if (!admin) return tete + (N.length ? pile(N) + '<p class="hint">Tu vois ici tes envois. Un administrateur range tes notes sur les pages décors.</p>' : '<div class="empty"><h2>Aucune note envoyée</h2><p>« ＋ Note » envoie une note, des photos, ou les deux.</p></div>');
  const L = N.filter(n => !noteFinie(n)), finies = N.filter(noteFinie), err = RANGE.err ? `<p class="log err" role="alert">${esc(RANGE.err)}</p>` : '', perdus = sansDecor();
  const options = tousDecors().map(d => `<option value="${esc(JSON.stringify([d.ville || '', d.name, '']))}">${esc(nomLieu(d.name, d.ville))}</option>` + d.subList.filter(x => x.key).map(x => `<option value="${esc(JSON.stringify([d.ville || '', d.name, x.seqs[0].sous]))}">${esc(d.name)} › ${esc(x.seqs[0].sous)}</option>`).join('')).join('');
  return tete + err + (L.length ? pile(L) : '') + aRemettreHTML(true)
    + (perdus.length ? `<section aria-labelledby="rpPerdus"><h2 class="ph" id="rpPerdus">Décor introuvable · ${perdus.length}</h2><p class="pfich">Ces intentions portent sur un décor qui n’est plus dans le dépouillement sous ce nom. Choisis le décor où les afficher.</p>
      <ul class="panel pvers">${perdus.map(({ i, c }, k) => `<li class="pver"><div><b>${esc(nomLieu(nomCible(c), c.lieu))}</b><span>${esc(i.texte)}</span></div><div class="plien"><label for="rpv${k}">Afficher sur</label><select id="rpv${k}"${RANGE.busy ? ' disabled' : ''}><option value="">Choisir un décor</option>${options}</select>
        <button class="btn" type="button" data-act="repRattacher" data-id="${esc(i.id)}" data-lieu="${esc(c.lieu)}" data-decor="${esc(c.decor)}" data-k="${k}"${RANGE.busy ? ' disabled' : ''}>Rattacher</button></div></li>`).join('')}</ul></section>` : '')
    + (!L.length && !perdus.length && !aRemettre().length ? '<div class="empty"><h2>Tout est rangé</h2><p>Les prochaines notes de repérage arriveront ici.</p></div>' : '')
    + (finies.length ? `<details class="rpfinies" id="rpFinies"><summary>Déjà rangées · ${finies.length}</summary>${pile(finies)}</details>` : '');
}
/** Intentions sorties des cases par un remplacement du dépouillement ; vide s'il n'y en a pas. Montré ici et après l'import. */
function aRemettreHTML(detail) {
  const L = peutRanger() ? aRemettre() : [], n = L.reduce((t, i) => t + i.remettre.length, 0); if (!L.length) return '';
  const dis = RANGE.busy ? ' disabled' : '';
  return `<div class="ecartbox rpremettre" role="note"><b>${pluriel(n, 'case')} ${n > 1 ? 'ont' : 'a'} perdu ${n > 1 ? 'leur' : 'son'} intention déco.</b> <span>Le tableau importé ne ${L.length > 1 ? 'les' : 'la'} contient pas. L’app peut ${L.length > 1 ? 'les' : 'la'} remettre à la suite de ces cases.</span>
    ${detail ? `<ul class="xlign">${L.map(i => `<li>${esc(i.colonne)}, séq. ${i.remettre.map(esc).join(', ')} : ${esc(i.texte.length > 90 ? i.texte.slice(0, 90) + '…' : i.texte)}</li>`).join('')}</ul>` : ''}${!detail && RANGE.err ? `<p class="log err">${esc(RANGE.err)}</p>` : ''}
    <span class="row"><button class="btn primary" type="button" data-act="repRemettre"${dis}>${RANGE.busy === 'remettre' ? 'Écriture…' : 'Remettre dans les cases'}</button><button class="btn" type="button" data-act="repIgnorer"${dis}>Laisser ainsi</button></span></div>`;
}

// ---------- écran d'une note (#note-…) : ranger un passage ----------
/** La note coupée au bord des passages. Les étiquettes sont en CSS (data-d) : la position d'une sélection se compte sur le texte seul. */
function noteHTML(n) {
  const M = morceaux(n), c = RANGE.cur, bords = new Set([0, n.texte.length]);
  M.forEach(x => bords.add(x.de).add(x.a)); if (c) bords.add(c.de).add(c.a);
  const p = [...bords].filter(x => x >= 0 && x <= n.texte.length).sort((x, y) => x - y);
  return p.slice(0, -1).map((a, i) => {
    const b = p[i + 1], t = esc(n.texte.slice(a, b)), sur = M.filter(x => x.de <= a && x.a >= b);
    if (c && c.de <= a && c.a >= b) return `<span class="choisi">${t}</span>`;
    if (!sur.length) return t;
    const lab = sur.filter(x => x.a === b).map(x => (x.i ? x.i.cibles.map(k => k.sous || k.decor).join(', ') : 'laissé de côté')).join(' + '), cls = sur.some(x => x.i) ? 'rang' : 'cote';
    return `<span class="${cls}"${peutRanger() ? ` data-act="repVoir" data-de="${a}"` : ''}${lab ? ` data-d="${esc(lab)}"` : ''}>${t}</span>`;
  }).join('');
}
const cibleOui = (dk, sk) => RANGE.cibles.some(c => c.dk === dk && c.sk === sk);
const seqsCibles = () => S.all.filter(s => s.cells && O.seqText(s) && RANGE.cibles.some(c => c.dk === s.dk && (!c.sk || c.sk === s.sk)));
const seqsCochees = () => seqsCibles().filter(s => RANGE.coches[s.id]);
const colChoisie = () => colonnesBesoins().find(c => c.key === RANGE.col);
function ciblesHTML(n) {
  const f = P.fold(RANGE.filtre), prop = cleDecor(n.decor, n.lieu), poses = new Set(RANGE.cibles.map(c => c.dk));
  const L = tousDecors().sort((a, b) => (b.dk === prop) - (a.dk === prop)).filter(d => !f || poses.has(d.dk) || [d.name, d.ville || '', ...d.subList.map(x => x.name)].some(t => P.fold(t).includes(f)));
  const b = (d, sk, nom, cls) => `<button type="button" class="${cls}" data-act="repCible" data-dk="${esc(d.dk)}" data-sk="${esc(sk)}" aria-pressed="${cibleOui(d.dk, sk)}">${esc(nom)}</button>`;
  return L.map(d => `<div>${b(d, '', nomLieu(d.name, d.ville), 'gd')}${d.subList.filter(x => x.key).map(x => b(d, x.key, x.seqs[0].sous, '')).join('')}</div>`).join('') || '<p class="hint">Aucun décor à ce nom.</p>';
}
/** Ce qui manque avant de valider, ou ''. */
function manqueRanger() {
  return !RANGE.cur ? '' : !RANGE.cur.texte.trim() ? 'Le passage est vide.' : !RANGE.cibles.length ? 'Choisis un décor ou un sous-décor.' : !seqsCibles().length || RANGE.col === '-' ? '' : !colChoisie() ? 'Choisis la colonne.' : !seqsCochees().length ? 'Coche au moins une séquence.' : '';
}
function piedRanger() {
  const nc = colChoisie() ? seqsCochees().length : 0, m = manqueRanger(), dis = RANGE.busy ? ' disabled' : '';
  return `${m ? `<p class="hint">${m}</p>` : ''}${RANGE.err ? `<p class="log err" role="alert">${esc(RANGE.err)}</p>` : ''}
    <p class="npied"><button class="btn primary" type="button" data-act="repRanger" id="rpValider"${!RANGE.cur || m || RANGE.busy ? ' disabled' : ''}>${RANGE.busy === 'ranger' ? 'Écriture…' : nc ? 'Valider : décor + ' + pluriel(nc, 'case') : 'Valider'}</button><button class="btn" type="button" data-act="repCote"${RANGE.cur ? dis : ' disabled'}>Laisser de côté</button>${petitEcran() ? '<button class="btn" type="button" data-act="repFermer">Fermer</button>' : ''}</p>`;
}
function rangerHTML(n) {
  const c = RANGE.cur;
  if (RANGE.voir != null) {
    const M = morceaux(n).filter(x => x.de <= RANGE.voir && x.a > RANGE.voir);
    if (M.length) return `<h2 id="rpT">Passage déjà rangé</h2>${M.map(x => `<p class="rpvu">${esc(x.i ? x.i.texte : n.texte.slice(x.de, x.a))}</p><p class="hint">${x.i ? `Affiché sur <b>${x.i.cibles.map(k => esc(nomCible(k))).join(', ')}</b>${x.i.colonne ? `<br>Ajouté dans <b>${esc(x.i.colonne)}</b>, séq. ${x.i.seqs.map(esc).join(', ')}` : ''}` : 'Laissé de côté.'}</p>
      <p><button class="btn" type="button" ${x.i ? `data-act="repRetirer" data-id="${esc(x.i.id)}"` : `data-act="repReprendre" data-de="${x.de}" data-a="${x.a}"`}${RANGE.busy ? ' disabled' : ''}>${!x.i ? 'Remettre à ranger' : RANGE.arme === x.i.id ? 'Confirmer : retirer partout' : 'Retirer partout'}</button></p>`).join('')}<p class="hint">Pour corriger un texte rangé : retire-le, puis range à nouveau le passage.</p>${RANGE.err ? `<p class="log err" role="alert">${esc(RANGE.err)}</p>` : ''}<p class="npied"><button class="btn" type="button" data-act="repFermer">Fermer</button></p>`;
  }
  const sq = seqsCibles(), col = colChoisie(), ch = col ? seqsCochees() : [], action = roles().action;
  return `<h2 id="rpT">1. Le passage</h2>${c ? `<textarea id="rpTexte" aria-label="Texte à ranger" rows="3">${esc(c.texte)}</textarea><p class="hint">Tu peux le reformuler ici. La note d’origine ne change pas.</p>` : '<p class="vide">Sélectionne un passage dans la note, ou <button type="button" class="lien" data-act="repToute">prends toute la note</button>.</p>'}
    <h3>2. Les décors et sous-décors</h3><input type="search" id="rpFiltre" placeholder="Filtrer les décors…" aria-label="Filtrer les décors" value="${esc(RANGE.filtre)}" autocomplete="off">
    <div class="cibles rpdecors">${ciblesHTML(n)}</div>
    ${sq.length ? `<h3>3. La colonne</h3><div class="cibles"><div>${colonnesBesoins().map(k => `<button type="button" class="gd" data-act="repCol" data-val="${esc(k.key)}" aria-pressed="${RANGE.col === k.key}">${esc(k.name)}</button>`).join('')}<button type="button" data-act="repCol" data-val="-" aria-pressed="${RANGE.col === '-'}">Pas dans le tableau</button></div></div>` : ''}
    ${sq.length && RANGE.col !== '-' ? `<h3>4. Les séquences</h3>${sq.length > 1 ? '<p class="rptout"><button class="btn small" type="button" data-act="repTout" data-v="1">Tout cocher</button><button class="btn small" type="button" data-act="repTout" data-v="">Tout décocher</button></p>' : ''}<div>${sq.map((s, i) => `<label class="sq"><input type="checkbox" data-rpsq="${esc(s.id)}" id="rpsq${i}"${RANGE.coches[s.id] ? ' checked' : ''}><span class="seqlink ${s.cls}">${esc(s.label)}</span><span><b>${esc((s.sous || '').toUpperCase())}</b> ${esc((action && s.cells[action]) || '')}
      ${col && RANGE.coches[s.id] && c ? `<span class="apercu">${esc(O.lireCase(s, col))}${O.lireCase(s, col) ? '\n' : ''}<span class="neuf" data-neuf>${esc(c.texte.trim())}</span></span>` : ''}</span></label>`).join('')}</div>` : ''}
    <div id="rpPied">${piedRanger()}</div>`;
}
function viewNote() {
  const n = noteReperage(S.noteId), retour = `<div class="pager"><a class="btn small" href="#aranger">← ${peutRanger() ? 'À ranger' : 'Mes notes'}</a>${n && n.decor && tousDecors().some(d => d.dk === cleDecor(n.decor, n.lieu)) ? `<a class="btn small" href="#${decorHash({ name: n.decor, ville: n.lieu })}">Voir le décor</a>` : ''}</div>`;
  if (!n) return `${retour}<div class="empty"><h1>Note introuvable</h1><p>Elle n’est plus là, ou elle n’est visible que de la personne qui l’a envoyée et des administrateurs.</p></div>`;
  if (RANGE.note !== n.id) Object.assign(RANGE, { note: n.id, cur: null, voir: null, coches: {}, cibles: [], filtre: '', col: '', feuille: false, err: '', arme: '' });
  const admin = peutRanger(), r = resteNote(n), k = n.photos.length, dossier = reperage().photos;
  const photos = k ? `<details class="rpphotos" id="rpPhotos"><summary>${pluriel(k, 'photo')} dans Drive</summary><ul>${n.photos.map(p => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.nom)}</a></li>`).join('')}</ul>${dossier ? `<p><a class="btn small" href="${esc(dossier.url)}" target="_blank" rel="noopener">Ouvrir le dossier ↗</a></p>` : ''}</details>` : '';
  const texte = n.texte ? `<div class="ntexte" id="ntexte">${noteHTML(n)}</div>` : '<p class="hint">Des photos seules, sans note.</p>';
  return `${retour}<div class="view-title"><h1>${esc(nomNote(n))}</h1><span class="hint">${esc(jourRep(n.jour))} · ${esc(n.nom)}</span></div>
    <div class="rg${admin && n.texte ? '' : ' seule'}"><section class="rcarte" aria-label="La note"><h2>La note</h2>${texte}${photos}
      ${admin && n.texte ? `<div class="npied"><p class="hint">${n.fini ? 'Note terminée.' : r ? `<b>${pluriel(r, 'ligne')}</b> à ranger` : 'Tout est rangé.'}</p>${n.fini || r ? `<button class="btn" type="button" data-act="repFinir"${RANGE.busy ? ' disabled' : ''}>${n.fini ? 'Rouvrir' : 'Terminer sans ranger le reste'}</button>` : '<a class="btn primary" href="#aranger">Note suivante</a>'}</div>` : ''}</section>
      ${admin && n.texte ? `<aside class="rcarte compo${RANGE.feuille ? ' ouverte' : ''}" aria-labelledby="rpT">${rangerHTML(n)}</aside>` : ''}</div>
    ${admin && RANGE.feuille ? '<div class="fond" data-act="repFermer"></div>' : ''}${admin && RANGE.cur && !RANGE.feuille ? BOUTON_FEUILLE : ''}`;
}
const BOUTON_FEUILLE = '<button class="bfeuille" type="button" data-act="repFeuille">Ranger ce passage</button>';

/** Passage sélectionné dans la note : ses positions dans le texte, blancs du début et de la fin retirés ; null sinon. */
function passageChoisi() {
  const g = window.getSelection(), boite = document.getElementById('ntexte'), n = S.view === 'note' && peutRanger() ? noteReperage(S.noteId) : null;
  if (!n || !boite || !g.rangeCount || g.isCollapsed) return null;
  const r = g.getRangeAt(0), avant = document.createRange(); if (!boite.contains(r.startContainer) || !boite.contains(r.endContainer)) return null;
  avant.selectNodeContents(boite); avant.setEnd(r.startContainer, r.startOffset);
  let de = avant.toString().length, a = de + r.toString().length;
  while (de < a && ESPACE.test(n.texte[de])) de++;
  while (a > de && ESPACE.test(n.texte[a - 1])) a--;
  return de < a ? { de, a, texte: n.texte.slice(de, a) } : null;
}
function prendrePassage(c, garder) {
  if (!c) return;
  const deja = RANGE.cur; Object.assign(RANGE, { cur: deja && deja.de === c.de && deja.a === c.a ? deja : c, voir: null, err: '', arme: '' });
  if (garder) return;
  window.getSelection().removeAllRanges(); render();
}
document.addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && S.view === 'note' && !e.target.closest('.compo, button, a')) setTimeout(() => prendrePassage(passageChoisi()), 0); });
document.addEventListener('keyup', e => { if (S.view === 'note' && (e.shiftKey || e.key === 'Shift')) prendrePassage(passageChoisi()); });
// au doigt : la sélection reste réglable, le bouton « Ranger ce passage » apparaît sans redessiner la page
let choixT = 0;
document.addEventListener('selectionchange', () => {
  if (S.view !== 'note' || !window.matchMedia('(pointer: coarse)').matches) return;
  clearTimeout(choixT); choixT = setTimeout(() => {
    const c = passageChoisi(); if (!c) return;
    prendrePassage(c, true);
    if (!document.querySelector('#main .bfeuille')) document.getElementById('main').insertAdjacentHTML('beforeend', BOUTON_FEUILLE);
  }, 250);
});

/** Une écriture de ces écrans : le bouton attend, l'erreur se dit sur place. fait(rep) après. */
async function ecrireReperage(quoi, action, corps, fait) {
  if (RANGE.busy) return;
  Object.assign(RANGE, { busy: quoi, err: '' }); render();
  let rep = null;
  try { rep = await WEB.vitesse.enchainer(() => O.call(action, corps)); O.journalChange(); prendreReperage(rep); }
  catch (e) { if (!O.refusal(e)) RANGE.err = e.message; if (e.code === 'CONFLIT') O.refresh(true); }
  RANGE.busy = ''; RANGE.arme = '';
  if (rep) fait(rep);
  render(); if (rep && document.querySelector('.compo')) document.querySelector('.compo').scrollTop = 0; if (S.view === 'excel') O.rerenderXl();
}
function rangerPassage() {
  const n = noteReperage(S.noteId), c = RANGE.cur, col = RANGE.col === '-' ? null : colChoisie(); if (!n || !c || manqueRanger()) return;
  const D = tousDecors(), cibles = RANGE.cibles.map(x => { const d = D.find(y => y.dk === x.dk), so = d && x.sk && d.subList.find(y => y.key === x.sk); return d && { lieu: d.ville || '', decor: d.name, sous: so ? so.seqs[0].sous : '' }; }).filter(Boolean);
  const cases = col ? seqsCochees().map(s => ({ seq: O.seqText(s), ligne: s.row, avant: O.lireCase(s, col) })) : [];
  ecrireReperage('ranger', 'rangerPassage', { note: n.id, de: c.de, a: c.a, texte: c.texte, cibles, seqColonne: O.seqColName(), colonne: col ? col.name : '', cases }, rep => {
    Object.assign(RANGE, { cur: null, feuille: false, col: '' });
    WEB.toast(`✓ <b>Affiché sur ${esc(cibles.map(nomCible).join(', '))}</b>${col ? ` et ajouté dans ${esc(col.name)}, séq. ${cases.map(x => esc(x.seq)).join(', ')}` : ''} <button class="tannul" type="button" data-act="repDefaire" data-id="${esc(rep.id)}">Annuler</button>`);
  });
}
function retirerIntention(id) {
  ecrireReperage('retirer', 'retirerIntention', { id, seqColonne: O.seqColName() }, rep => {
    Object.assign(RANGE, { voir: null, feuille: false }); const n = (rep.cellules || []).length, L = rep.laisses || [];
    WEB.toast(L.length ? `<b>Retiré</b>, sauf : ${L.map(esc).join(' ')}` : `✓ <b>Retiré</b> des pages décors${n ? ' et de ' + pluriel(n, 'case') : ''}`, L.length ? 'ko' : '');
  });
}
function remettre(ignorer) {
  ecrireReperage('remettre', 'remettreIntentions', { ids: aRemettre().map(i => i.id), seqColonne: O.seqColName(), ignorer }, rep => {
    const L = rep.conflits || []; WEB.toast(ignorer ? 'Les cases restent ainsi. Les pages décors gardent leurs intentions.' : `✓ <b>Intentions remises dans ${pluriel(rep.n, 'case')}</b>${L.length ? ', sauf : ' + L.map(esc).join(' ') : ''}`, L.length ? 'ko' : '');
  });
}

// ---------- « ＋ Note » : fenêtre, brouillon, envoi ----------
const aujourdhui = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
const brouillonNeuf = () => ({ email: WEB.email, dk: '', lieu: '', decor: '', jour: aujourdhui(), texte: '', photos: [], cle: O.hasard(), id: '', parti: false });
const brouillonVide = () => !ENVOI.d || (!ENVOI.d.texte.trim() && !ENVOI.d.photos.length);
const mo = o => (o / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
const garderBrouillon = () => O.garder('rep-brouillon', Object.assign({}, ENVOI.d, { photos: ENVOI.d.photos.map(({ cle, nom, taille, ok, refus }) => ({ cle, nom, taille, ok, refus })) }));
// au premier affichage : ce qui était resté sur l'appareil
async function lireBrouillon() {
  if (ENVOI.lu) return;
  ENVOI.lu = true;
  const d = await O.relireCopie('rep-brouillon'); if (!d || d.email !== WEB.email || ENVOI.d) return;
  for (const p of d.photos) if (!p.ok) { p.fichier = await O.relireCopie('rep-photo:' + p.cle); if (p.fichier) p.url = URL.createObjectURL(p.fichier); }
  if (ENVOI.d && !brouillonVide()) return;
  ENVOI.d = d; if (d.parti) render(); dessinerNote();
}
async function oublierBrouillon() {
  const d = ENVOI.d; Object.assign(ENVOI, { d: null, err: '', refus: '' }); if (!d) return;
  await O.oublier('rep-brouillon');
  for (const p of d.photos) { if (p.url) URL.revokeObjectURL(p.url); await O.oublier('rep-photo:' + p.cle); }
}
async function ouvrirNote(dk) {
  await lireBrouillon();
  if (!ENVOI.d) ENVOI.d = brouillonNeuf();
  if (brouillonVide()) { const d = dk && tousDecors().find(x => x.dk === dk); Object.assign(ENVOI.d, { dk: d ? dk : '', lieu: d ? d.ville || '' : '', decor: d ? d.name : '', jour: aujourdhui() }); }
  ENVOI.ouvert = true; ENVOI.err = ''; dessinerNote();
}
function dessinerNote() {
  if (!ENVOI.ouvert || !ENVOI.d) return;
  const d = ENVOI.d, F = WEB.fenetre;
  if (d.parti) {
    const n = d.photos.length, ok = d.photos.filter(p => p.ok).length, reste = !d.id || d.photos.some(p => !p.ok && !p.refus);
    F.ouvrir(`${F.tete(ENVOI.enCours ? 'Envoi en cours' : reste ? 'Envoi en pause' : 'Envoi terminé, sauf', esc([d.decor || 'Plusieurs décors', jourRep(d.jour)].join(' · ')), 'repFermerNote')}
      <p class="env" role="status">${d.texte.trim() ? (d.id ? '✓ Note envoyée<br>' : 'Envoi de la note…<br>') : ''}${n ? `<b>${ok} photo${ok > 1 ? 's' : ''} sur ${n}</b> dans Drive` : ''}</p>${n ? `<progress max="${n}" value="${ok}" aria-label="Photos envoyées"></progress>` : ''}
      ${ENVOI.enCours ? '<p class="hint">Garde l’app ouverte pendant l’envoi. Tu peux fermer cette fenêtre.</p>' : reste ? `<p class="coupe">${ENVOI.err ? esc(ENVOI.err) + '<br>' : ''}Ce qui reste à envoyer est gardé sur cet appareil. Rien ne partira deux fois.</p>` : ''}
      ${n ? `<ul class="phl">${d.photos.map(p => `<li>${p.url ? `<img src="${p.url}" alt="" loading="lazy" decoding="async">` : '<i></i>'}<span>${esc(p.nom)}${p.refus ? `<small>${esc(p.refus)}</small>` : ''}</span><b class="${p.ok ? 'ok' : ''}">${p.ok ? '✓' : p.refus ? 'Pas envoyée' : p.enCours ? 'Envoi…' : 'En attente'}</b></li>`).join('')}</ul>` : ''}
      ${ENVOI.enCours ? '' : `<div class="row wmfoot">${reste ? '<button class="btn primary" type="button" data-act="repEnvoyer" id="rpReprendre">Reprendre l’envoi</button>' : '<button class="btn primary" type="button" data-act="repOublier">Fermer</button>'}</div>`}`, '#rpReprendre');
    return;
  }
  const n = d.photos.length, dossier = reperage() && reperage().photos, total = d.photos.reduce((t, p) => t + p.taille, 0), mes = notesReperage().length;
  F.ouvrir(`${F.tete('Repérage', 'Une note, des photos, ou les deux', 'repFermerNote')}<div class="rform">
    <label>Décor<select id="rpDecor"><option value="">Plusieurs décors</option>${tousDecors().map(x => `<option value="${esc(x.dk)}"${x.dk === d.dk ? ' selected' : ''}>${esc(nomLieu(x.name, x.ville))}</option>`).join('')}</select></label>
    <label>Date du repérage<input type="date" id="rpJour" value="${esc(d.jour)}"></label>
    <label>Notes<textarea id="rpNote" rows="8" maxlength="20000" placeholder="Écris ta note, ou colle-la depuis une autre app.">${esc(d.texte)}</textarea></label>
    <div class="phz"><b>Photos</b>${dossier ? `<label class="btn choix">＋ Choisir des photos<input type="file" id="rpFichiers" accept="image/jpeg,image/png" multiple></label>` : `<p class="hint">Le dossier Drive des photos n’est pas encore choisi. ${WEB.peut('infosProjet') ? 'Choisis-le dans la page Projet, « Dossiers de l’équipe ».' : 'Un administrateur le choisit dans la page Projet.'} La note peut déjà partir.</p>`}
      ${n ? `<ul class="phg">${d.photos.map(p => `<li>${p.url ? `<img src="${p.url}" alt="${esc(p.nom)}" loading="lazy" decoding="async">` : `<span>${esc(p.nom)}</span>`}<button type="button" data-act="repOter" data-cle="${esc(p.cle)}" aria-label="Retirer ${esc(p.nom)}">×</button></li>`).join('')}</ul>` : ''}
      ${dossier ? `<p class="hint">${n ? `${pluriel(n, 'photo')}, ${mo(total)}. ` : ''}Elles vont dans Drive, dossier « ${esc(dossier.nom)} ».</p>` : ''}</div>
    ${ENVOI.err ? `<p class="log err" role="alert">${esc(ENVOI.err)}</p>` : ''}
    <div class="row wmfoot"><button class="btn" type="button" data-act="repEffacer" id="rpEffacer"${brouillonVide() ? ' hidden' : ''}>Effacer</button><button class="btn primary" type="button" data-act="repEnvoyer" id="rpEnvoyer"${brouillonVide() ? ' disabled' : ''}>Envoyer</button></div>
    <p class="hint">Tant que ce n’est pas envoyé, le brouillon reste sur cet appareil.${mes ? ` <a href="#aranger">${peutRanger() ? 'Toutes les notes' : 'Mes notes envoyées'} · ${mes}</a>` : ''}</p></div>`, '#rpNote');
}
async function ajouterPhotos(liste) {
  const d = ENVOI.d; if (!d || d.parti) return;
  const refus = [];
  for (const f of liste) {
    if (d.photos.length >= MAX_PHOTOS) { refus.push(`${MAX_PHOTOS} photos au plus par envoi : les suivantes ne sont pas prises.`); break; }
    if (f.size > MAX_PHOTO) { refus.push(`${f.name} : trop lourde (${mo(f.size)}, 15 Mo au plus).`); continue; }
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|heic|heif)$/i.test(f.name)) { refus.push(`${f.name} : ce n’est pas une photo.`); continue; }
    d.photos.push({ cle: O.hasard(), nom: f.name, taille: f.size, fichier: f, url: URL.createObjectURL(f), ok: false });
  }
  ENVOI.err = refus.join(' '); dessinerNote();
  for (const p of d.photos.slice()) if (!p.garde && p.fichier) { p.garde = true; await O.garder('rep-photo:' + p.cle, p.fichier); }
  if (ENVOI.d === d) garderBrouillon();
}
const octetsPhoto = async p => { try { return await p.fichier.arrayBuffer(); } catch (e) { const f = await O.relireCopie('rep-photo:' + p.cle); return f ? f.arrayBuffer() : null; } };
/** La note d'abord, puis les photos une par une. Repris où il en était : les clés sont les mêmes, le script reconnaît ce qu'il a déjà. */
async function envoyerNote() {
  const d = ENVOI.d; if (!d || ENVOI.enCours || brouillonVide()) return;
  if (!d.jour) { ENVOI.err = 'Indique la date du repérage.'; return dessinerNote(); }
  if (!WEB.jeton) { ENVOI.err = 'Tu n’es plus connecté : reconnecte-toi, ton brouillon est gardé.'; return dessinerNote(); }
  Object.assign(ENVOI, { enCours: true, err: '' }); d.parti = true; garderBrouillon(); dessinerNote(); render();
  try {
    if (!d.id) {
      const rep = await WEB.vitesse.enchainer(() => O.call('envoyerNote', { cleNote: d.cle, lieu: d.lieu, decor: d.decor, jour: d.jour, texte: d.texte, nPhotos: d.photos.length }));
      d.id = rep.id; prendreReperage(rep); await garderBrouillon();
    }
    for (const p of d.photos) {
      if (p.ok || p.refus) continue;
      p.enCours = true; dessinerNote(); render();
      try {
        const o = await octetsPhoto(p); if (!o) throw Object.assign(new Error('Cette photo n’est plus sur l’appareil : choisis-la à nouveau.'), { code: 'INVALIDE' });
        await O.call('envoyerPhotoReperage', { note: d.id, photo: p.cle, nom: p.nom, base64: WEB.enBase64(o) });
        p.ok = true; O.oublier('rep-photo:' + p.cle);
      } catch (e) { if (['INVALIDE', 'TROP_GROS'].includes(e.code)) p.refus = e.message; else throw e; }
      finally { p.enCours = false; }
      await garderBrouillon();
    }
  } catch (e) {
    // la note elle-même est refusée (trop longue, dossier retiré…) : retour au formulaire
    if (!d.id && ['INVALIDE', 'SANS_DOSSIER', 'REFUSE'].includes(e.code)) d.parti = false;
    ENVOI.err = O.refusal(e) ? 'Ta connexion a expiré. Reconnecte-toi, puis reprends l’envoi.' : e.message;
    if (ENVOI.d === d) garderBrouillon();
  }
  ENVOI.enCours = false; if (ENVOI.d !== d) return;
  const n = d.photos.filter(p => p.ok).length;
  if (!ENVOI.err && !d.photos.some(p => p.refus)) {
    await oublierBrouillon(); if (ENVOI.ouvert) WEB.fenetre.fermer();
    WEB.toast(`✓ <b>${[d.texte.trim() ? 'Note envoyée' : '', n ? pluriel(n, 'photo') + (d.texte.trim() ? '' : n > 1 ? ' envoyées' : ' envoyée') + ' dans Drive' : ''].filter(Boolean).join(', ')}</b>`);
  } else dessinerNote();
  render(); if (n) O.refresh(true);
}
window.addEventListener('online', () => { if (ENVOI.d && ENVOI.d.parti && ENVOI.err && !ENVOI.enCours) envoyerNote(); });

// ---------- page Projet : dossiers de l'équipe, tableau de consultation (administrateurs) ----------
function dossiersHTML() {
  const R = WEB.payload && WEB.payload.reglages; if (!R || !WEB.peut('infosProjet')) return '';
  const dv = WEB.payload.drive && WEB.payload.drive.dossier, C = R.consultation, dis = DOSSIERS.busy ? ' disabled' : '', lien = (x, t) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(t || x.nom)} ↗</a>`;
  const ligne = (k, titre, aide, val, choisi) => `<div class="rpdos"><div><b>${titre}</b><span class="hint">${aide}</span></div>
    ${DOSSIERS.edit === k ? `<div class="rpdose"><label for="rpLien">Lien du dossier dans Drive</label><input id="rpLien" type="url" value="${esc(DOSSIERS.lien)}" placeholder="https://drive.google.com/drive/folders/…" autocomplete="off" spellcheck="false"${dis}>
      ${DOSSIERS.err ? `<p class="log err" role="alert">${esc(DOSSIERS.err)}</p>` : ''}<span class="row"><button class="btn primary" type="button" data-act="repDosOk"${dis}>${DOSSIERS.busy ? 'Vérification…' : 'Enregistrer'}</button><button class="btn" type="button" data-act="repDosNon"${dis}>Annuler</button>${choisi ? `<button class="btn" type="button" data-act="repDosRetirer"${dis}>Retirer</button>` : ''}</span></div>`
      : `<div class="rpdosv"><span>${val}</span><button class="btn small" type="button" data-act="repDos" data-val="${k}" aria-label="${choisi ? 'Changer' : 'Choisir'} : ${titre}"${dis}>${choisi ? 'Changer' : 'Choisir'}</button></div>`}</div>`;
  const heure = C && C.ecrit ? O.quand(C.ecrit) : '';
  const consult = !C ? `<div class="rpdosv"><span class="hint">Pas encore créé</span><button class="btn small" type="button" data-act="repConsult" data-val="creer"${dis}>${DOSSIERS.busy === 'consult' ? 'Création…' : 'Créer'}</button></div>`
    : C.perdu ? `<p class="log err">Le tableau est introuvable ou à la corbeille de Drive.</p><div class="rpdosv"><span></span><button class="btn small" type="button" data-act="repConsult" data-val="creer"${dis}>${DOSSIERS.busy === 'consult' ? 'Création…' : 'En créer un nouveau'}</button></div>`
    : `<div class="rpdosv"><span>${lien(C, 'Ouvrir le tableau')}<span class="hint">${[heure ? 'Mis à jour : ' + esc(heure) : '', C.lecteurs ? 'lu par ' + pluriel(C.lecteurs, 'personne') : 'partagé avec personne pour l’instant'].filter(Boolean).join(' · ')}</span></span><button class="btn small" type="button" data-act="repConsult" data-val="maj"${dis}>${DOSSIERS.busy === 'consult' ? 'Mise à jour…' : 'Mettre à jour'}</button></div>
      ${C.erreur ? `<p class="log err">Dernière mise à jour ratée : ${esc(C.erreur)}${C.prochain ? ' Nouvel essai après ' + esc(O.quand(C.prochain)) + ', ou tout de suite avec « Mettre à jour ».' : ''}</p>` : ''}${C.auto ? '' : '<p class="hint warnline">⚠ La mise à jour automatique n’est pas en marche : dans l’éditeur du script, lance installerAutomatismes.</p>'}
      ${C.refus.length ? `<p class="hint warnline">⚠ Google a refusé de le partager avec ${C.refus.map(esc).join(', ')}.</p>` : ''}${C.editeurs ? `<p class="hint warnline">⚠ ${pluriel(C.editeurs, 'personne')} ${C.editeurs > 1 ? 'peuvent' : 'peut'} le modifier : regarde son partage dans Drive. Ce qui y est tapé ne revient pas dans l’app et s’efface à la mise à jour.</p>` : ''}`;
  return `<section class="panel" id="dosCard"><h2>Dossiers de l’équipe</h2>
    ${ligne('projet', 'Dossier racine', 'Celui qu’ouvre le bouton Drive. Ce lien ne donne aucun droit : chacun doit déjà avoir accès au dossier.', dv ? lien(dv) + (R.projet ? '' : '<span class="hint">Par défaut : là où est le dépouillement</span>') : '<span class="hint">Pas encore choisi</span>', R.projet)}
    ${ligne('photos', 'Dossier des photos de repérage', 'Les photos envoyées avec « ＋ Note » y arrivent.', R.photos ? lien(R.photos) : '<span class="hint">Pas encore choisi</span>', !!R.photos)}
    <div class="rpdos"><div><b>Tableau de consultation</b><span class="hint">Une copie du dépouillement, avec ses couleurs, que l’équipe lit sans pouvoir la modifier. Remise à jour toute seule, environ toutes les 5 minutes.</span></div>${consult}${DOSSIERS.err && !DOSSIERS.edit ? `<p class="log err" role="alert">${esc(DOSSIERS.err)}</p>` : ''}</div></section>`;
}
async function ecrireDossiers(quoi, action, corps, dit) {
  if (DOSSIERS.busy) return;
  Object.assign(DOSSIERS, { busy: quoi, err: '' }); render();
  try {
    const rep = await WEB.vitesse.enchainer(() => O.call(action, corps));
    ['reglages', 'drive', 'parametres', 'consultation'].forEach(k => { if (rep[k] !== undefined) WEB.payload[k] = rep[k]; });
    DOSSIERS.edit = ''; O.journalChange(); prendreReperage(rep); WEB.toast(dit);
  } catch (e) { if (!O.refusal(e)) DOSSIERS.err = e.message; }
  DOSSIERS.busy = ''; render();
}
function reglerDossier(lien) {
  const k = DOSSIERS.edit; if (lien === '' && !DOSSIERS.edit) return;
  ecrireDossiers('dossier', 'reglerDossiers', { [k]: lien }, lien ? '✓ <b>Dossier enregistré</b>' : 'Réglage retiré');
}

// ---------- clics et saisies ----------
const ACTIONS_REP = {
  repNote: b => ouvrirNote(b.dataset.dk), repEnvoyer: () => envoyerNote(),
  repFermerNote: () => WEB.fenetre.fermer(),
  repOublier: async () => { await oublierBrouillon(); WEB.fenetre.fermer(); render(); },
  repEffacer: async b => { if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirmer : effacer'; return; } await oublierBrouillon(); WEB.fenetre.fermer(); },
  repOter: b => { const d = ENVOI.d, p = d.photos.find(x => x.cle === b.dataset.cle); if (!p) return; d.photos = d.photos.filter(x => x !== p); if (p.url) URL.revokeObjectURL(p.url); O.oublier('rep-photo:' + p.cle); garderBrouillon(); dessinerNote(); },
  repVoir: b => { if (!window.getSelection().isCollapsed) return; Object.assign(RANGE, { voir: +b.dataset.de, cur: null, feuille: true, err: '', arme: '' }); render(); },
  repFermer: () => { Object.assign(RANGE, { feuille: false, voir: null, err: '', arme: '' }, petitEcran() ? { cur: null } : {}); render(); },
  repFeuille: () => { RANGE.feuille = true; window.getSelection().removeAllRanges(); render(); },
  repToute: () => { const n = noteReperage(S.noteId); RANGE.cur = { de: 0, a: n.texte.length, texte: n.texte }; render(); },
  // tout le décor et ses sous-décors s'excluent ; les séquences rattachées au choix par le dépouillement sont cochées d'avance
  repCible: b => {
    const { dk, sk } = b.dataset, avant = new Set(seqsCibles().map(s => s.id));
    RANGE.cibles = cibleOui(dk, sk) ? RANGE.cibles.filter(c => c.dk !== dk || c.sk !== sk) : RANGE.cibles.filter(c => c.dk !== dk || (sk && c.sk)).concat({ dk, sk });
    seqsCibles().forEach(s => { if (!avant.has(s.id)) RANGE.coches[s.id] = true; }); render();
  },
  repCol: b => { RANGE.col = b.dataset.val; render(); },
  repTout: b => { seqsCibles().forEach(s => { RANGE.coches[s.id] = !!b.dataset.v; }); render(); },
  repRanger: () => rangerPassage(),
  repCote: () => { const c = RANGE.cur; if (c) ecrireReperage('cote', 'laisserDeCote', { note: S.noteId, de: c.de, a: c.a }, () => { Object.assign(RANGE, { cur: null, feuille: false }); WEB.toast('Passage laissé de côté'); }); },
  repReprendre: b => ecrireReperage('cote', 'laisserDeCote', { note: S.noteId, de: +b.dataset.de, a: +b.dataset.a, remettre: true }, () => Object.assign(RANGE, { voir: null, feuille: false })),
  repRetirer: b => { if (RANGE.arme !== b.dataset.id) { RANGE.arme = b.dataset.id; return render(); } retirerIntention(b.dataset.id); },
  repDefaire: b => { b.disabled = true; retirerIntention(b.dataset.id); },
  repFinir: () => { const n = noteReperage(S.noteId); ecrireReperage('finir', 'terminerNote', { note: n.id, rouvrir: n.fini }, () => { if (!n.fini) { WEB.toast('Note terminée. Elle reste dans « Déjà rangées ».'); go('aranger'); } }); },
  repRemettre: () => remettre(false), repIgnorer: () => remettre(true),
  repRattacher: b => { const v = document.getElementById('rpv' + b.dataset.k).value; if (!v) { RANGE.err = 'Choisis d’abord un décor.'; return render(); } const [lieu, decor, sous] = JSON.parse(v); ecrireReperage('rattacher', 'rattacherIntention', { id: b.dataset.id, de: { lieu: b.dataset.lieu, decor: b.dataset.decor }, vers: { lieu, decor, sous } }, () => WEB.toast(`✓ <b>Affichée sur ${esc(decor)}</b>`)); },
  repDos: b => { Object.assign(DOSSIERS, { edit: b.dataset.val, lien: '', err: '' }); render(); const i = document.getElementById('rpLien'); if (i) i.focus(); },
  repDosNon: () => { Object.assign(DOSSIERS, { edit: '', err: '' }); render(); },
  repDosOk: () => { if (!DOSSIERS.lien.trim()) { DOSSIERS.err = 'Colle le lien du dossier.'; return render(); } reglerDossier(DOSSIERS.lien.trim()); },
  repDosRetirer: () => reglerDossier(''),
  repConsult: b => (b.dataset.val === 'creer' ? ecrireDossiers('consult', 'creerConsultation', {}, '✓ <b>Tableau de consultation créé</b>') : ecrireDossiers('consult', 'majConsultation', {}, '✓ <b>Tableau de consultation à jour</b>')),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act^="rep"]'), f = b && !b.disabled && ACTIONS_REP[b.dataset.act]; if (f) f(b); });
document.addEventListener('input', e => {
  const t = e.target, d = ENVOI.d;
  if (t.id === 'rpNote' && d) { d.texte = t.value; document.getElementById('rpEnvoyer').disabled = brouillonVide(); document.getElementById('rpEffacer').hidden = brouillonVide(); clearTimeout(ENVOI.t); ENVOI.t = setTimeout(() => { if (ENVOI.d === d) garderBrouillon(); }, 300); }
  else if (t.id === 'rpTexte' && RANGE.cur) { RANGE.cur.texte = t.value; document.querySelectorAll('[data-neuf]').forEach(x => { x.textContent = t.value.trim(); }); document.getElementById('rpPied').innerHTML = piedRanger(); }
  else if (t.id === 'rpFiltre') { RANGE.filtre = t.value; const n = noteReperage(S.noteId); if (n) document.querySelector('.rpdecors').innerHTML = ciblesHTML(n); }
  else if (t.id === 'rpLien') DOSSIERS.lien = t.value;
});
document.addEventListener('change', e => {
  const t = e.target, d = ENVOI.d;
  if (t.id === 'rpDecor' && d) { const x = tousDecors().find(y => y.dk === t.value); Object.assign(d, { dk: t.value, decor: x ? x.name : '', lieu: x ? x.ville || '' : '' }); garderBrouillon(); }
  else if (t.id === 'rpJour' && d) { d.jour = t.value; garderBrouillon(); }
  else if (t.id === 'rpFichiers' && d) { const L = [...t.files]; t.value = ''; ajouterPhotos(L); }
  else if (t.dataset && t.dataset.rpsq != null) { RANGE.coches[t.dataset.rpsq] = t.checked; render(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.view === 'note' && (RANGE.feuille || RANGE.voir != null) && !document.querySelector('#webModal:not([hidden])')) ACTIONS_REP.repFermer(); });
Object.assign(WEB, {
  dossiersHTML, aRemettreHTML: () => aRemettreHTML(false),
  noteFermee: () => { ENVOI.ouvert = false; },
  // déconnexion : ce qui n'est pas parti serait perdu
  noteEnAttente: () => { const d = ENVOI.d; if (!d || brouillonVide()) return ''; const n = d.photos.filter(p => !p.ok).length; return n || !d.id ? 'effacer aussi ' + [d.id || !d.texte.trim() ? '' : 'la note', n ? pluriel(n, 'photo') : ''].filter(Boolean).join(' et ') + ' pas encore envoyée' + (n > 1 || (n && !d.id && d.texte.trim()) ? 's' : '') : ''; },
  oublierReperage: () => { if (ENVOI.d) ENVOI.d.photos.forEach(p => p.url && URL.revokeObjectURL(p.url)); Object.assign(ENVOI, { d: null, lu: false, err: '', ouvert: false }); Object.assign(RANGE, { note: '', cur: null, voir: null, coches: {}, cibles: [], err: '', arme: '' }); Object.assign(DOSSIERS, { edit: '', lien: '', err: '' }); },
});
