// ---------- numéros décalés (version 19) ----------
// Placé par build/build_web.py dans le script de l'app, comme tournage.js. Quand le scénario ou le PDT a été renuméroté sans le dépouillement (ou
// l'inverse), la 307 de l'un n'est plus celle de l'autre : la date et la scène affichées sous ce numéro sont celles d'une autre séquence.
// À chaque lecture, l'app compare décors et actions, épisode par épisode (src/numeros.js) :
//   - elle signale ces séquences, et leurs dates sont marquées « à vérifier » ;
//   - elle propose un nouveau numéro, qu'un administrateur valide ligne par ligne (écran #numeros). Rien ne change tout seul.
// Le scénario fait foi ; le PDT, seulement pour un épisode sans scénario. Un PDT qui contredit à la fois le dépouillement et le scénario est
// signalé sans nouveau numéro : ce n'est pas au dépouillement de changer.
const DECALES = { refs: {}, cache: {}, all: null, liste: [] };
const RENUM = { coche: {}, tape: {}, busy: false, err: '' };   // écran #numeros : lignes cochées et numéros tapés, par séquence (s.id)
const NOM_REF = { scen: 'le scénario', pdt: 'le PDT' };
const nomRefs = L => sansDoublon(L.map(d => NOM_REF[d.ref])).join(' ou ');
const A_VERIFIER = '<span class="chip warn">à vérifier</span>';
/** Ce que la référence écrit sous ce numéro ; à défaut, sous le même nombre (la 308 pour une ligne 308 B). */
const memeNumero = (L, num) => L.find(x => x.num === num) || L.find(x => window.NUMEROS.nombre(x.num) === window.NUMEROS.nombre(num)) || null;
function oublierNumeros() { Object.assign(DECALES, { refs: {}, cache: {}, all: null, liste: [] }); Object.assign(RENUM, { coche: {}, tape: {}, err: '' }); }

/**
 * Ce que le scénario et ces lignes de PDT écrivent, par épisode : { 3: { scen: [{num, lieu, texte, nom}], pdt: [...], cle } }.
 * scen : dans l'ordre du PDF. pdt : une entrée par numéro, dans l'ordre des numéros. cle : change quand le PDF du scénario change.
 */
function referencesNumeros(lignes) {
  const R = {}, ep = e => R[e] || (R[e] = { scen: [], pdt: [], cle: '' }), sc = S.snap.scen || { scenes: [], parts: [] }, mode = episodeRule(S.snap.params || {}, roles(), depCols()).mode;
  sc.parts.forEach(p => { ep(p.ep).cle = p.cle + (p.decalage ? ' décalé' : ''); });
  sc.scenes.forEach(x => ep(x.ep).scen.push({ num: x.id.replace(/~\d+$/, ''), lieu: x.heading, texte: x.text, nom: [x.decor, x.sousDecor].filter(Boolean).join(', ') || x.heading }));
  const un = Object.keys(epUnDuPdt(lignes)).length > 0, vus = {};
  for (const l of lignes) {
    const n = P.normId(l.numero), num = un && entre(n, 100, 199) ? sansCent(n) : n, decor = (l.decor || '').trim(); if (P.leadNum(num) === Infinity) continue;
    if (!vus[num]) ep(mode === 'FILM' ? 1 : mode === 'CENTAINES' ? P.epOf(num) : (seqNumero(num) || {}).ep).pdt.push(vus[num] = { num, lieu: '', texte: '', decors: [] });
    if (!decor || vus[num].decors.includes(decor)) continue;
    vus[num].decors.push(decor); vus[num].lieu += ` ${l.ville || ''} ${decor}`;
  }
  Object.values(R).forEach(r => { r.pdt.forEach(x => { x.nom = x.decors.join(' / ') || 'sans décor'; }); r.pdt.sort((a, b) => P.cmpId(a.num, b.num)); });
  return R;
}
// deux versions d'un épisode : comparées une fois, tant que leurs textes ne changent pas (corriger une case ne recalcule que son épisode)
function comparerEpisode(nom, A, B, cleB) {
  const cle = JSON.stringify([A.map(x => [x.num, x.lieu, x.texte]), cleB]), vu = DECALES.cache[nom];
  return (vu && vu.cle === cle ? vu : DECALES.cache[nom] = { cle, r: window.NUMEROS.comparer(A, B) }).r;
}
/**
 * @param {Array<{ep, num, lieu, texte}>} T  lignes numérotées d'un dépouillement
 * @param {object} R  referencesNumeros()
 * @returns {Array} pour chaque ligne, null si son numéro est bon, sinon { ref: 'scen' ou 'pdt', la: ce que la référence écrit sous ce numéro (ou
 *   null), ici: ce qui, dans la référence, ressemble à cette ligne (ou null), renum: un nouveau numéro peut-il lui être proposé ? }
 */
function numerosDecales(T, R) {
  const out = T.map(() => null);
  for (const ep in R) {
    const { scen, pdt, cle } = R[ep], rangs = T.map((t, i) => i).filter(i => T[i].ep === +ep).sort((a, b) => P.cmpId(T[a].num, T[b].num) || a - b), L = rangs.map(i => T[i]);
    const parScen = scen.length ? comparerEpisode('scen' + ep, L, scen, cle) : [], parPdt = pdt.length ? comparerEpisode('pdt' + ep, L, pdt, pdt) : [];
    const pdtSeul = num => { const x = memeNumero(pdt, num); return !!x && comparerEpisode('pdt-scen' + ep, pdt, scen, cle)[pdt.indexOf(x)].decale; };
    rangs.forEach((i, k) => {
      const c = parScen[k], p = parPdt[k], num = T[i].num;
      if (c && c.decale) out[i] = { ref: 'scen', la: memeNumero(scen, num), ici: scen[c.j] || null, renum: true };
      else if (p && p.decale && (!c || pdtSeul(num))) out[i] = { ref: 'pdt', la: memeNumero(pdt, num), ici: pdt[p.j] || null, renum: !c };
    });
  }
  return out;
}
// lignes du dépouillement affiché qui ont un numéro
function lignesNumerotees() {
  const r = roles(), c = (s, k) => (r[k] && s.cells[r[k]]) || '';
  return S.all.filter(s => s.cells && P.leadNum(s.id) !== Infinity).map(s => ({ s, ep: s.ep, num: P.normId(s.label), lieu: ['ville', 'decor', 'sousDecor'].map(k => c(s, k)).join(' '), texte: c(s, 'action') }));
}
// la scène de ce numéro est celle d'une autre séquence : elle ne remplit plus les cases vides, et ce qui l'en sépare n'est pas un écart
function sansScenario(s) {
  const r = roles(), vide = k => !(r[k] && (s.cells[r[k]] || '').trim());
  if (s.ieSrc === 'scen') s.ie = s.ieSrc = '';
  if (s.moSrc === 'scen') s.mo = s.moSrc = '';
  if (vide('decor')) s.decor = s.dk = '';
  if (vide('sousDecor')) s.sous = s.sk = '';
  s.cls = stripClass(s.ie, s.mo); s.ecart = [];
}
/** Appelé à chaque lecture du dépouillement (src/app/js/03-chargement.js) : pose s.decale. Une panne ici n'empêche pas de le lire. */
function marquerDecales() {
  try {
    const p = pdtEnPlace(), T = lignesNumerotees();
    DECALES.refs = referencesNumeros(p ? p.lignes : []);
    numerosDecales(T, DECALES.refs).forEach((d, i) => { if (!d) return; T[i].s.decale = d; if (d.ref === 'scen') sansScenario(T[i].s); });
  } catch (e) { console.error('numéros décalés : ' + ((e && e.stack) || e)); }
}
// pour web.js : séquences affichées au numéro décalé ; lignes d'un tableau à importer ({ep, seq, nom, lieu, texte}) qui le seraient, avec la phrase qui le dit
Object.assign(WEB, {
  decales: () => S.all.filter(s => s.decale),
  nomRefs: L => nomRefs(L.map(s => s.decale)),
  decalesDe(lignes) {
    const L = lignes.map(l => Object.assign({}, l, { num: P.normId(l.seq) })).filter(l => P.leadNum(l.num) !== Infinity), D = numerosDecales(L, DECALES.refs);
    return L.map((l, i) => ({ decale: D[i], dit: D[i] && `Séq. ${l.seq}${l.nom ? ' · ' + l.nom : ''} : ${D[i].la ? `dans ${NOM_REF[D[i].ref]}, ${D[i].la.nom}` : `pas dans ${NOM_REF[D[i].ref]}`}` })).filter(x => x.decale && x.decale.renum);
  },
});

// ---------- où c'est dit : page séquence, onglet Tournage, FDS, relecture d'un PDT, Chiffres ----------
const lienNumeros = cls => (WEB.peut('valider') ? `<a class="btn${cls || ''}" href="#numeros">Voir les numéros</a>` : '');
/** Cette date d'une séquence est-elle peut-être celle d'une autre ? Non si elle vient de sa ligne, ou d'un lien fait à la main (d.sur). */
const douteuse = (s, d) => !!s.decale && !(d && d.sur);
// « 307 ? »
const doute = (s, d) => (douteuse(s, d) ? '<span aria-hidden="true"> ?</span><span class="sr"> (numéro à vérifier)</span>' : '');
function avisNumero(s) {
  const d = s.decale; if (!d) return '';
  return `<div class="ecartbox" role="note"><b>⚠ Numéro à vérifier</b> <span>Dans ${NOM_REF[d.ref]}, ${d.la ? `la ${esc(s.label)} est <b>${esc(d.la.nom)}</b>.` : `il n’y a pas de ${esc(s.label)}.`}${d.ici ? ` Cette séquence y ressemble à la ${esc(d.ici.num)}, <b>${esc(d.ici.nom)}</b>.` : ''}</span> ${lienNumeros(' small')}</div>`;
}
// la ville du PDT est alors aussi peut-être celle d'une autre, sauf si une ligne reliée à la main l'écrit
const villeDouteuse = (s, key) => !!key && douteuse(s, { sur: infoTour(s).lignes.some(x => normKey(x.l.ville || '') === key && lieeMain(x.l)) });
// en haut de l'onglet Tournage (date) et de Décors « Par lieu tournage » (ville) : seulement s'il y a de quoi douter
function annonceDecales(quoi = 'date') {
  const L = S.seqs.filter(s => (quoi === 'ville' ? clesVille(s).some(k => villeDouteuse(s, k)) : infoTour(s).dates.some(d => douteuse(s, d)))), n = L.length; if (!n) return '';
  return `<div class="tavis"><p><b>${pluriel(n, 'séquence')} ${n > 1 ? 'ont' : 'a'} une ${quoi} à vérifier.</b> Sous ${n > 1 ? 'leur' : 'son'} numéro, ${nomRefs(L.map(s => s.decale))} n’a pas la même séquence que le dépouillement : la ${quoi} est peut-être celle d’une autre.</p>${lienNumeros()}</div>`;
}
// un PDT à relire : séquences au numéro décalé qu'il daterait, alors qu'il écrit un autre décor
function decalesDuPdt(lignes) {
  const T = lignesNumerotees(), D = numerosDecales(T, referencesNumeros(lignes)), U = epUnDuPdt(lignes), decors = new Map();
  lignes.filter(l => !lieeMain(l)).forEach(l => seqsPdt(l, U).forEach(s => decors.set(s, sansDoublon((decors.get(s) || []).concat((l.decor || '').trim() || [])))));
  return T.filter(({ s }, i) => D[i] && decors.has(s) && decorsEtrangers(decors.get(s).join(' '), s.decor + ' ' + s.sous)).map(({ s }) => ({ s, decor: decors.get(s).join(' / ') }));
}

// ---------- écran #numeros : « ancien numéro, nouveau numéro », validés ligne par ligne ----------
// Rien n'est coché au départ. Le numéro proposé est celui de la séquence qui ressemble à la ligne ; un numéro tapé passe avant.
const nomDecor = s => [s.decor, s.sous].filter(Boolean).join(', ');
function aRenumeroter() {
  if (DECALES.all === S.all) return DECALES.liste;
  const num = s => P.normId(s.label), change = s => !!s.decale && s.decale.renum, L = S.all.filter(change), fixes = S.all.filter(s => s.cells && !change(s)).map(num);
  // « 308 B » ou « 308B » : comme le dépouillement écrit déjà ses lettres
  const lettres = S.all.filter(s => s.cells && /^\d+\s*[a-z]/i.test(s.label)), espace = lettres.filter(s => /^\d+\s/.test(s.label)).length * 2 > lettres.length ? ' ' : '';
  const N = window.NUMEROS.proposer(L.map(s => ({ num: num(s), vers: s.decale.ici ? s.decale.ici.num : '' })), fixes);
  Object.assign(DECALES, { all: S.all, liste: L.map((s, i) => ({ s, propose: N[i].replace(/^(\d+)(?=\D)/, '$1' + espace) })) });
  return DECALES.liste;
}
const saisi = x => (x.s.id in RENUM.tape ? RENUM.tape[x.s.id] : x.propose), nouveau = x => saisi(x).replace(/\s+/g, ' ').trim();
const coches = () => aRenumeroter().filter(x => RENUM.coche[x.s.id]);
/** Ce qui empêche d'écrire une ligne cochée : { id de séquence : phrase }. Un numéro déjà en double aujourd'hui, sans ligne cochée, n'y est pas. */
function erreursNumeros() {
  const err = {}, porte = {}, change = new Map(coches().map(x => [x.s, x])), listees = new Set(aRenumeroter().map(x => x.s));
  S.all.filter(s => s.cells).forEach(s => { const n = P.normId(change.has(s) ? nouveau(change.get(s)) : s.label); if (n) (porte[n] = porte[n] || []).push(s); });
  change.forEach((x, s) => {
    const n = nouveau(x), autre = (porte[P.normId(n)] || []).find(y => y !== s), dit = autre && [autre.label, nomDecor(autre)].filter(Boolean).map(esc).join(', ');
    if (!n) err[s.id] = 'Tape le nouveau numéro, ou décoche cette séquence.';
    else if (!/^\d/.test(n)) err[s.id] = 'Un numéro de séquence commence par un chiffre.';
    else if (P.normId(n) === P.normId(s.label)) err[s.id] = 'C’est déjà son numéro.';
    else if (autre) err[s.id] = change.has(autre) ? `Même nouveau numéro que la ${esc(autre.label)}.` : `C’est aujourd’hui le numéro de la ${dit}. ${listees.has(autre) ? 'Coche-la aussi, ou change celui-ci' : 'Change celui-ci'}.`;
  });
  return err;
}
// à côté du nouveau numéro : ce que la référence y écrit, et ce qui empêche de le prendre
function etatNumero(x, err) {
  const d = x.s.decale, n = nouveau(x), ref = NOM_REF[d.ref], r = n && memeNumero([].concat(...Object.values(DECALES.refs).map(R => R[d.ref])), P.normId(n)), e = err[x.s.id];
  return (r ? `<span class="smonly">Dans ${ref} : </span>${esc(r.nom)}` : `<span class="vide">${n ? `Pas dans ${ref}` : d.ici ? '' : `Rien ne lui ressemble dans ${ref}. Tape son numéro, ou laisse-la ainsi.`}</span>`) + (e ? `<span class="nuerr">⚠ ${e}</span>` : '');
}
const boutonNumeros = n => (RENUM.busy ? 'Renumérotation…' : 'Renuméroter' + (n ? ' ' + pluriel(n, 'séquence') : ''));
const bloquesNumeros = n => (n ? pluriel(n, 'numéro') + ' à corriger' : '');
function ligneNumero(x, i, err) {
  const { s } = x, d = s.decale, r = roles(), c = s.colors && r.decor ? s.colors[r.decor] : null, num = esc(s.label), dis = RENUM.busy ? ' disabled' : '', action = (s.cells[r.action] || '').replace(/\s+/g, ' ').trim();
  return `<tr role="row" id="nu-${s.hash}"${c ? ` style="--dc:${esc(c)}"` : ''}><td role="cell" class="nc"><label><input type="checkbox" data-nuc="${esc(s.id)}"${RENUM.coche[s.id] ? ' checked' : ''}${dis} aria-label="Renuméroter la séquence ${num}"></label></td>
    <th scope="row" role="rowheader" class="ns"><div><a class="seqlink ${s.cls}" href="#${s.hash}">${num}</a><span><span class="tdec">${esc(s.decor || 'Décor non renseigné')}</span>${s.sous ? ` <span class="tsous">↳ ${esc(s.sous)}</span>` : ''}${action ? `<span class="na">${esc(action.length > 120 ? action.slice(0, 120) + '…' : action)}</span>` : ''}</span></div></th>
    <td role="cell" class="nl"><span class="smonly">${d.la ? `La ${num} dans` : 'Dans'} ${NOM_REF[d.ref]} : </span>${d.la ? esc(d.la.nom) : `<span class="vide">Pas de ${num}</span>`}</td>
    <td role="cell" class="nn"><label class="smonly" for="nun${i}">Nouveau numéro</label><input id="nun${i}" data-nun="${esc(s.id)}" value="${esc(saisi(x))}" aria-label="Nouveau numéro de la séquence ${num}" aria-describedby="nui${i}" autocomplete="off" spellcheck="false" maxlength="20"${err[s.id] ? ' aria-invalid="true"' : ''}${dis}></td>
    <td role="cell" class="ni" id="nui${i}">${etatNumero(x, err)}</td></tr>`;
}
function sectionNumeros(ep, err) {
  const L = aRenumeroter(), l = L.filter(x => x.s.ep === ep), ref = NOM_REF[l[0].s.decale.ref], nom = esc((multiEp() ? epName(ep).replace('Ép.', 'Épisode') + ' · ' : '') + pluriel(l.length, 'séquence'));
  const tous = (v, t) => `<button class="btn small" type="button" data-act="nuTout" data-ep="${ep}" data-v="${v}"${RENUM.busy ? ' disabled' : ''}>${t}</button>`;
  return `<section aria-label="${nom}"><div class="nutete"><h2 class="ph">${nom}</h2>${l.length > 1 ? tous(1, 'Tout cocher') + tous('', 'Tout décocher') : ''}</div><div class="tablewrap tjw"><table class="tj tn" role="table" aria-label="${nom}">
    <thead role="rowgroup"><tr role="row">${['<span class="sr">À renuméroter</span>', 'Dans le dépouillement', `Même numéro dans ${ref}`, 'Nouveau numéro', `Ce numéro dans ${ref}`].map(t => `<th scope="col" role="columnheader">${t}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${l.map(x => ligneNumero(x, L.indexOf(x), err)).join('')}</tbody></table></div></section>`;
}
function viewNumeros() {
  const tete = boutons => `<p class="pretour"><a href="#projet">‹ Projet</a></p><div class="view-title vtfixe stk"><h1 id="nuT">Numéros à vérifier</h1>${boutons || ''}</div>`;
  if (!WEB.peut('valider')) return tete() + '<div class="empty"><h2>Réservé aux administrateurs</h2><p>Seul un administrateur change les numéros des séquences.</p></div>';
  const L = aRenumeroter(), pdt = S.all.filter(s => s.decale && !s.decale.renum), err = erreursNumeros(), n = coches().length, faux = Object.keys(err).length;
  if (!L.length && !pdt.length) return tete() + `<div class="empty"><h2>Rien à vérifier</h2><p>${S.snap.scen || pdtEnPlace() ? 'Chaque numéro mène à la même séquence dans le dépouillement et dans le scénario.' : 'Les numéros sont comparés dès qu’il y a un scénario ou un PDT.'}</p></div>`;
  return `<div class="nupage">${tete(L.length ? `<span class="vtbtns"><button class="btn primary" type="button" data-act="nuEcrire" id="nuGo"${!n || faux || RENUM.busy ? ' disabled' : ''}>${boutonNumeros(n)}</button><span class="nudit" id="nuDit" role="status">${bloquesNumeros(faux)}</span></span>` : '')}
    ${RENUM.err ? `<p class="log err" role="alert">${esc(RENUM.err)}</p>` : ''}
    ${L.length ? `<p class="pfich">Sous ces numéros, ${nomRefs(L.map(x => x.s.decale))} n’a pas la même séquence que le dépouillement. Coche les séquences à renuméroter, et corrige le nouveau numéro s’il le faut. Seul le numéro change : besoins déco, notes et questions suivent leur séquence.</p>` : ''}
    ${sansDoublon(L.map(x => x.s.ep)).map(ep => sectionNumeros(ep, err)).join('')}
    ${pdt.length ? `<section aria-labelledby="nuP"><div class="nutete"><h2 class="ph" id="nuP">Seulement dans le PDT · ${pluriel(pdt.length, 'séquence')}</h2></div><p class="pfich">Le dépouillement et le scénario sont d’accord, il n’y a rien à renuméroter. C’est le PDT qui écrit autre chose sous ${pdt.length > 1 ? 'ces numéros : leurs dates restent' : 'ce numéro : sa date reste'} « à vérifier ».</p>
      <ul class="panel pvers">${pdt.map(s => `<li class="pver"><div><b><a class="seqlink ${s.cls}" href="#${s.hash}">${esc(s.label)}</a> ${esc(nomDecor(s))}</b><span>Dans le PDT : ${s.decale.la ? esc(s.decale.la.nom) : 'pas de ' + esc(s.label)}</span></div></li>`).join('')}</ul></section>` : ''}</div>`;
}
// une case cochée, un numéro tapé : seuls le bouton et les phrases changent, la page n'est pas redessinée sous les doigts
function majNumeros() {
  const b = document.getElementById('nuGo'), err = erreursNumeros(), n = coches().length, faux = Object.keys(err).length; if (!b) return;
  aRenumeroter().forEach((x, i) => {
    const champ = document.getElementById('nun' + i), etat = document.getElementById('nui' + i), html = etatNumero(x, err);
    if (etat.dataset.html !== html) { etat.innerHTML = html; etat.dataset.html = html; }
    if (err[x.s.id]) champ.setAttribute('aria-invalid', 'true'); else champ.removeAttribute('aria-invalid');
    champ.closest('tr').querySelector('[data-nuc]').checked = !!RENUM.coche[x.s.id];
  });
  b.textContent = boutonNumeros(n); b.disabled = !n || !!faux; document.getElementById('nuDit').textContent = bloquesNumeros(faux);
}
async function renumeroter() {
  const L = coches(); if (RENUM.busy || !L.length || Object.keys(erreursNumeros()).length) return;
  Object.assign(RENUM, { busy: true, err: '' }); render();
  const r = await WEB.renumeroter(L.map(x => ({ s: x.s, a: nouveau(x) })));
  Object.assign(RENUM, { busy: false, err: r.err || '' }, r.fait ? { coche: {}, tape: {} } : {});
  if (S.view === 'numeros') render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act="nuTout"], [data-act="nuEcrire"]'); if (!b) return;
  if (b.dataset.act === 'nuEcrire') return renumeroter();
  aRenumeroter().filter(x => x.s.ep === +b.dataset.ep).forEach(x => { RENUM.coche[x.s.id] = !!b.dataset.v && !!nouveau(x); }); majNumeros();
});
document.addEventListener('change', e => { const k = e.target.dataset.nuc; if (k != null) { RENUM.coche[k] = e.target.checked; majNumeros(); } });
// taper un numéro, c'est vouloir ce changement : la ligne se coche
document.addEventListener('input', e => { const k = e.target.dataset.nun; if (k != null) { RENUM.tape[k] = e.target.value; RENUM.coche[k] = true; majNumeros(); } });
