// Tests de la version 19 : un tableau remplace tout le dépouillement, des séquences changent de numéro, et tout s'annule.
// Lancer : node tests/test_numeros.js
// Le vrai script/Code.gs, dans le faux Google de tests/banc/, et le calcul de l'aperçu (src/remplacer.js). Données inventées.
'use strict';
const { petitMonde } = require('./banc/donnees.js'), P = require('../src/parser.js'), { preparer, composer } = require('../src/remplacer.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700)));
}
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ADMIN = 'admin@test.fr', CONTRIB = 'contrib@test.fr', SC = 'SEQUENCE';
const triees = m => Object.fromEntries([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)));

/** Tout ce que l'annulation doit remettre : textes, couleurs, ce qui suit les séquences. */
function etat(M) {
  const D = M.onglets.DEPOUILLEMENT, o = n => (M.onglets[n] ? M.onglets[n].txt() : []);
  return { dep: D.txt(), fonds: triees(D.bg), fusions: D.merges.slice().sort(), questions: o('QUESTIONS'), propositions: o('SOUMISSIONS').map(l => l.slice(0, 10).concat(l[15])), pdt: o('PDT'), parametres: o('PARAMETRES') };
}
/** Le tableau du monde inventé, avec des questions, des propositions et un PDT. */
function monde(options) {
  const M = petitMonde(options), D = M.onglets.DEPOUILLEMENT, col = (M.titres = D.txt()[0]);
  M.appel(ADMIN, 'poserQuestion', { seq: '202', question: 'Quelle voiture pour MARC ?', pour: ['DECO'] });
  M.appel(ADMIN, 'poserQuestion', { seq: '301', question: 'Quel quai ?', pour: ['MES'] });
  M.appel(ADMIN, 'poserQuestion', { seq: '4 b', question: 'Couleur de l’enveloppe ?', pour: ['MES'] });
  const cel = (seq, colonne, texte) => ({ type: 'cellule', champ: 'cellule', seqColonne: SC, seq, ligne: M.seq(seq)._ligne, colonne, avant: M.seq(seq)[colonne], texte });
  M.appel(CONTRIB, 'proposer', cel('203', 'MEUBLAGE', 'Bureau, trois chaises.'));
  M.appel(CONTRIB, 'proposer', { type: 'ajout', seqColonne: SC, apres: '301', apresLigne: M.seq('301')._ligne, valeurs: { [SC]: '301 B', DECOR: 'QUAI', ACTION: 'LEA revient.' } });
  M.appel(CONTRIB, 'proposer', { type: 'suppression', seqColonne: SC, seq: '204', ligne: M.seq('204')._ligne });
  const PDT = ['SEQUENCE', 'DATE', 'JOUR', 'VILLE', 'NUMERO PDT', 'DECOR PDT', 'PAGES', 'NOTE', 'VERSION', 'FICHIER', 'CLE FICHIER'];
  M.ajouterOnglet('PDT', [PDT].concat([['201', '201'], ['202', '202 AB'], ['202, 203', '299'], ['-', '998'], ['', '999'], ['10', '110'], ['204', '203']]
    .map(([seq, num]) => [seq, '15/01/2027', 'J4', 'GRENOBLE', num, 'DECOR', '', '', '3.0', 'PDT 3.0.pdf', 'cle-1'])));
  M.pdt = () => M.onglets.PDT.objets().map(l => l.SEQUENCE);
  M.col = nom => col.findIndex(t => t.replace(/\s+/g, ' ') === nom);
  M.empreinte = () => M.appel(ADMIN, 'projet').dep.empreinte;
  M.imports = () => M.appel(ADMIN, 'journal').imports;
  M.annulerImport = (id, plus) => M.appel(ADMIN, 'annulerImport', Object.assign({ import: id, seqColonne: SC }, plus));
  return M;
}

// ---------- un tableau plus récent : numéros décalés, séquence retirée, séquence nouvelle, ordre changé, colonne créée ----------
const COLS = ['EFFET', 'LIEU', 'DECOR', 'SOUS-DECOR', 'ACTION', 'MEUBLAGE', 'ACCESSOIRES', 'PATINE'];
/** [ancien numéro ou '', nouveau numéro, textes à changer], dans l'ordre du nouveau tableau ; 301 n'y est plus */
const NOUVEAU = [['1', '1', { PATINE: 'Cambouis sur l’établi.' }], ['2', '2', { MEUBLAGE: '' }], ['3', '3'], ['4', '4'], ['4 B', '4B'], ['201', '201'],
  ['', '202', { EFFET: 'INT / JOUR', LIEU: 'PARIS', DECOR: 'CAFE', ACTION: 'MARC boit un café.' }], ['202', '203'], ['203', '204', { MEUBLAGE: 'Bureau, quatre chaises.' }], ['204', '205'],
  ['307', '301'], ['302', '302'], ['311 BIS', '312']];
function demande(M, plus) {
  const D = M.onglets.DEPOUILLEMENT.objets(), lignes = NOUVEAU.map(([de, seq, change]) => {
    const l = D.find(x => x.SEQUENCE === de) || {};
    return { de: l._ligne || 0, seq, textes: COLS.map(c => (change && change[c] != null ? change[c] : l[c] || '')) };
  });
  return Object.assign({ fichier: 'Dépouillement V4.xlsx', membre: 'prod', seqColonne: SC, correspondance: [], colonnesCreees: ['PATINE'], colonnes: COLS, empreinte: M.empreinte(), version: '4', lignes }, plus);
}
/** ce que doit être le dépouillement après ce tableau : le tableau, plus les colonnes qu'il n'a pas */
function attendu(M) {
  const D = M.onglets.DEPOUILLEMENT.txt(), t = D[0].concat('PATINE'), i = t.indexOf(SC);
  return [t].concat(NOUVEAU.map(([de, seq, change]) => { const l = (D.find(x => x[i] === de) || t.map(() => '')).concat('').slice(0, t.length); l[i] = seq; for (const c in change || {}) l[t.indexOf(c)] = change[c]; return l; }));
}
{
  const M = monde(), D = M.onglets.DEPOUILLEMENT, avant = etat(M), veut = attendu(M), L = n => M.seq(n)._ligne;
  D.notes.set(L('203') + ':5', 'vu avec la régie'); D.gras.set(L('203') + ':9', 'Dossier'); D.notes.set(L('307') + ':5', 'repérage fait'); D.gras.set(L('307') + ':7', 'Poursuite');
  const r = M.appel(ADMIN, 'remplacerDepouillement', demande(M)), id = r.import;
  test('remplacer : le dépouillement est le tableau, dans son ordre, et les colonnes qu’il n’a pas gardent leurs textes', r.ok && egal(D.txt(), veut), r.ok ? D.txt().map((l, i) => egal(l, veut[i]) ? '' : [l, veut[i]]).filter(Boolean) : r);
  test('remplacer : le compte est juste (avant, après, nouvelles, retirées, renumérotées, colonnes)', egal([r.avant, r.lignes, r.nouvelles, r.retirees, r.renumerotees, r.colonnes], [13, 13, 1, 1, 5, ['PATINE']]), r);
  test('remplacer : la couleur suit sa séquence ; une séquence nouvelle n’en a pas', D.bg.get(L('204') + ':5') === '#d9d2e9' && D.bg.get(L('301') + ':5') === '#d9ead3' && ![...D.bg.keys()].some(k => k.startsWith(L('202') + ':')), triees(D.bg));
  test('remplacer : notes et mots en gras suivent, même quand la séquence change de place', D.notes.get(L('204') + ':5') === 'vu avec la régie' && D.gras.get(L('204') + ':9') === 'Dossier' && D.notes.get(L('301') + ':5') === 'repérage fait' && D.gras.get(L('301') + ':7') === 'Poursuite', [triees(D.notes), triees(D.gras)]);
  const Q = M.onglets.QUESTIONS.objets().map(q => q.SEQUENCE);
  test('remplacer : les questions suivent leur séquence ; celle d’une séquence retirée ne passe à aucune autre', egal(Q, ['203', '301 (retirée)', '4 b']), Q);
  const S = M.onglets.SOUMISSIONS.objets(), dn = S.map(s => JSON.parse(s.DONNEES));
  test('remplacer : les propositions en attente suivent (case, suppression) ; un ajout reste demandé sous le même numéro', egal(S.map(s => s.SEQUENCE), ['204', '301 B', '205']) && dn[1].apres === '301 (retirée)' && dn[2].contenu.SEQUENCE === '205', S.map(s => [s.SEQUENCE, s.DONNEES]));
  test('remplacer : au PDT, seuls les liens faits à la main suivent', egal(M.pdt(), ['201', '203', '203, 204', '-', '', '10', '205']), M.pdt());
  const P = M.appel(ADMIN, 'propositions').propositions.reverse();
  test('remplacer : la suppression proposée n’est pas en conflit ; l’ajout sous une séquence retirée reste possible', P[2].conflit === undefined && P[1].conflit === undefined && /a changé depuis/.test(P[0].conflit), P.map(p => p.conflit));
  const J = M.appel(ADMIN, 'journal'), posee = J.journal.filter(e => e.action === 'question posée').reverse(), im = J.imports[0];
  test('historique : une seule ligne ; les écritures d’avant disent le numéro d’aujourd’hui et celui d’alors', J.journal.filter(e => e.onglet === 'DEPOUILLEMENT').length === 1 && egal(posee.map(e => [e.seq, e.seqAlors]), [['203', '202'], ['301 (retirée)', '301'], ['4 b', undefined]]), J.journal.map(e => [e.action, e.seq, e.seqAlors]));
  test('historique : le remplacement est dans les imports, terminé, avec ses séquences', im.id === id && im.etat === 'terminé' && egal(im.remplace, { avant: 13, lignes: 13 }) && im.fichier === 'Dépouillement V4.xlsx' && !('donnees' in J.journal.find(e => e.import === id && e.onglet === 'DEPOUILLEMENT')), im);
  test('version du dépouillement écrite', M.onglets.PARAMETRES.objets().some(l => l.PARAMETRE === 'VERSION DEPOUILLEMENT' && l.VALEUR === '4'));

  // question posée après, sur la séquence nouvelle (202) et sur l'ancienne 202 (203 aujourd'hui) : au retour, chacune reste sur la sienne
  M.appel(ADMIN, 'poserQuestion', { seq: '202', question: 'Quel café ?', pour: ['DECO'] }); M.appel(ADMIN, 'poserQuestion', { seq: '203', question: 'Et la place du mort ?', pour: ['DECO'] });
  const a = M.annulerImport(id), apres = etat(M);
  const posees = apres.questions.splice(4).map(q => q[1]);
  test('annuler : en un clic, tout revient comme avant (textes, couleurs, ordre, colonnes, questions, propositions, PDT)', a.ok && ['dep', 'fonds', 'questions', 'propositions', 'pdt'].every(k => egal(apres[k], avant[k])), a.ok ? ['dep', 'fonds', 'questions', 'propositions', 'pdt'].filter(k => !egal(apres[k], avant[k])).map(k => [k, apres[k], avant[k]]) : a);
  test('annuler : une question posée entre-temps suit aussi ; celle de la séquence nouvelle ne passe pas à l’ancienne 202', egal(posees, ['202 (retirée)', '202']), posees);
  test('annuler : la version d’avant revient, l’import est marqué annulé', a.imports[0].etat === 'annulé' && M.onglets.PARAMETRES.objets().find(l => l.PARAMETRE === 'VERSION DEPOUILLEMENT').VALEUR === '', a.imports[0]);
  test('annuler : notes gardées sur les séquences retrouvées', D.notes.get(L('203') + ':5') === 'vu avec la régie' && D.notes.get(L('307') + ':5') === 'repérage fait', triees(D.notes));
  test('annuler deux fois : refusé', M.annulerImport(id).code === 'INTROUVABLE');
}
// ---------- le dépouillement a changé ----------
{
  const M = monde(), avant = etat(M), d = demande(M);
  const c = { type: 'cellule', champ: 'cellule', seqColonne: SC, seq: '3', ligne: M.seq('3')._ligne, colonne: 'NOTES', avant: '', texte: 'Raccord pluie.' };
  M.appel(ADMIN, 'proposer', c);
  let r = M.appel(ADMIN, 'remplacerDepouillement', d);
  test('remplacer : refusé si le dépouillement a changé depuis l’aperçu, rien n’est écrit', r.code === 'CONFLIT' && /a changé depuis l’aperçu/.test(r.message) && !M.imports().length, r);
  r = M.appel(ADMIN, 'remplacerDepouillement', demande(M)); const id = r.import;
  M.appel(ADMIN, 'proposer', Object.assign({}, c, { seq: '203', ligne: M.seq('203')._ligne, texte: 'Voiture noire.' })); M.onglets.DEPOUILLEMENT.ecrire(M.seq('205')._ligne, M.col('MEUBLAGE') + 1, 'Un banc');
  let a = M.annulerImport(id);
  test('annuler : prévient si des cases ont été écrites depuis, dans l’app ou dans le Sheet, et dit lesquelles', a.code === 'CONFLIT' && /^Séq\. 203 · NOTES · Ada, .+\nSéq\. 205 · MEUBLAGE · directement dans le Sheet$/.test(a.actuel) && M.seq('203').NOTES === 'Voiture noire.', a);
  a = M.annulerImport(id, { force: true });
  test('annuler quand même : l’état d’avant revient', a.ok && egal(M.seq('3').NOTES, 'Raccord pluie.') && egal(etat(M).dep.map((l, i) => (i === M.seq('3')._ligne - 1 ? '' : l)), avant.dep.map((l, i) => (i === M.seq('3')._ligne - 1 ? '' : l))), a);
  M.onglets.DEPOUILLEMENT.ecrire(M.seq('4')._ligne, M.col('NOTES') + 1, 'Tapé dans le Sheet');
  test('empreinte : une case tapée dans le Sheet la change', M.empreinte() !== d.empreinte);
}
// ---------- refus : rien n'est écrit ----------
{
  const M = monde(), avant = etat(M), d = demande(M), refus = plus => { const r = M.appel(ADMIN, 'remplacerDepouillement', Object.assign({}, d, plus)); return !r.ok && egal(etat(M), avant) && !M.imports().length && r; };
  const l = d.lignes;
  const R = [refus({ lignes: [] }), refus({ membre: '' }), refus({ colonnes: ['DATE TOURNAGE'].concat(COLS.slice(1)) }), refus({ colonnes: [SC].concat(COLS.slice(1)) }), refus({ colonnes: ['INCONNUE'].concat(COLS.slice(1)) }),
    refus({ lignes: l.concat(l[0]) }), refus({ lignes: l.concat({ de: 99, seq: '9', textes: COLS.map(() => '') }) }), refus({ lignes: [{ de: 0, seq: '9', textes: ['un'] }] }), refus({ lignes: [{ de: 0, seq: '9' }] }),
    refus({ lignes: [{ de: 0, seq: '9', textes: COLS.map(() => 'x'.repeat(46000)) }] })];
  test('remplacer : une demande fausse est refusée, rien n’est écrit', R.every(Boolean), R.map(x => x && x.message));
  test('remplacer : réservé aux administrateurs', ['remplacerDepouillement', 'renumeroter', 'ecritDansApp'].every(a => M.appel(CONTRIB, a, d).code === 'REFUSE'));
  M.dossiers[M.racine.id].dossiers = []; const cf = M.dossier; M.dossier = () => { throw new Error('Drive ne répond pas'); };
  const r = M.appel(ADMIN, 'remplacerDepouillement', d); M.dossier = cf;
  test('remplacer : sans copie de l’état d’avant, rien n’est remplacé', !r.ok && /VERSIONS/.test(r.message) && egal(M.onglets.DEPOUILLEMENT.txt(), avant.dep), r);
}
// ---------- Google s'arrête en route : où qu'il s'arrête, l'annulation remet tout ----------
{
  const faux = [], vus = {}, TOUT = ['dep', 'fonds', 'questions', 'propositions', 'pdt']; let n = 0, coupee = true;
  while (coupee) {
    const M = monde(), avant = etat(M), d = demande(M);
    M.couperAuBloc = ++n; const r = M.appel(ADMIN, 'remplacerDepouillement', d); coupee = M.dernier.coupee; M.couperAuBloc = 0;
    const im = M.imports()[0];
    if (!im) { if (!egal(etat(M), avant)) faux.push([n, 'écrit sans être noté']); continue; }
    vus[im.etat] = (vus[im.etat] || 0) + 1; M.avancer(10 * 60000);
    const a = M.annulerImport(im.id), e = etat(M), k = a.ok ? TOUT.find(x => !egal(e[x], avant[x])) : a.message;
    if (k) faux.push([n, im.etat, k, e[k], r]);
  }
  test('coupure de Google pendant le remplacement (' + n + ' moments) : rien n’est écrit, ou l’annulation remet tout', !faux.length && n > 10, faux);
  test('coupure de Google : l’import reste visible, « en cours »', vus['en cours'] > 5, vus);
}
{
  const faux = [], TOUT = ['dep', 'fonds', 'questions', 'propositions', 'pdt']; let n = 0, coupee = true;
  while (coupee) {
    const M = monde(), avant = etat(M), id = M.appel(ADMIN, 'remplacerDepouillement', demande(M)).import;
    M.appel(ADMIN, 'poserQuestion', { seq: '203', question: 'Et la place du mort ?', pour: ['DECO'] });
    M.couperAuBloc = ++n; M.annulerImport(id); coupee = M.dernier.coupee; M.couperAuBloc = 0;
    const a = M.imports().find(x => x.id === id).etat === 'annulé' ? { ok: true } : M.annulerImport(id), e = etat(M), q = e.questions.pop();
    const k = a.ok ? TOUT.find(x => !egal(e[x], avant[x])) || (q[1] !== '202' && 'question posée entre-temps') : a.message;
    if (k) faux.push([n, k, e[k], q]);
  }
  test('annulation coupée (' + n + ' moments) : relancée, elle finit', !faux.length && n > 6, faux);
}
// ---------- n'importe quel nouvel ordre : comparé à un modèle simple ----------
{
  const alea = (g => () => (g = (g * 1103515245 + 12345) % 2147483648) / 2147483648)(7), faux = [];
  for (let essai = 0; essai < 60; essai++) {
    const M = petitMonde(), D = M.onglets.DEPOUILLEMENT, lignes = D.txt().slice(1), n = lignes.length, W = D.txt()[0].length;
    lignes.forEach((l, i) => { D.notes.set((i + 2) + ':3', 'note ' + l[0]); D.fond(i + 2, 2, '#0000' + (10 + i)); });
    if (essai % 3 === 0) D.merges.push([3, 4, 2, 1]);
    const melange = lignes.map((l, i) => i + 2).filter(() => alea() < .8); if (essai % 2) for (let k = 0; k < 3; k++) melange.splice(Math.floor(alea() * melange.length), 0, melange.splice(Math.floor(alea() * melange.length), 1)[0]);
    if (essai % 5 === 4) melange.sort(() => alea() - .5);
    const cible = []; melange.forEach(de => { while (alea() < .2) cible.push({ de: 0, textes: Array.from({ length: W }, (_, c) => (c < 3 ? 'neuf ' + cible.length : '')) }); cible.push({ de, textes: lignes[de - 2].map(t => (alea() < .1 ? 'changé' : t)) }); });
    if (!cible.length) cible.push({ de: 0, textes: Array(W).fill('x') });
    M.executer(c => { c.refaireLignes_(c.lignesDep_(SC), cible); });
    const T = D.txt(), bien = egal(T.slice(1), cible.map(l => l.textes)) && cible.every((l, i) => (D.notes.get((i + 2) + ':3') || '') === (l.de ? 'note ' + lignes[l.de - 2][0] : '') && (D.bg.get((i + 2) + ':2') || '') === (l.de ? '#0000' + (8 + l.de) : '')) && D.notes.size === cible.filter(l => l.de).length && !D.merges.length;
    if (!bien) faux.push([essai, cible.map(l => l.de)]);
  }
  test('refaire les lignes : 60 ordres tirés au hasard, chaque séquence garde sa note et sa couleur', !faux.length, faux);
  const M = petitMonde({ maxR: 14 }), c = [{ de: 0, textes: M.onglets.DEPOUILLEMENT.txt()[0].map(() => 'seul') }];
  M.executer(x => { x.refaireLignes_(x.lignesDep_(SC), c); });
  test('refaire les lignes : un Sheet sans ligne libre, tout est remplacé', egal(M.onglets.DEPOUILLEMENT.txt().slice(1), [c[0].textes]), M.onglets.DEPOUILLEMENT.txt());
  const G = petitMonde({ maxR: 3000 }), g = G.onglets.DEPOUILLEMENT, N = 1200; for (let i = 14; i < N; i++) g.ecrire(i + 1, 1, String(400 + i));
  const beaucoup = g.txt().slice(1).map((l, i) => ({ de: i + 2, textes: l.map((t, k) => (k % 2 && (i + k) % 3 ? 'n' + i + '-' + k : t)) }));
  const compte = (G.executer(x => { x.refaireLignes_(x.lignesDep_(SC), beaucoup); }), G.dernier.compte['sheet.ecrire']);
  test('refaire les lignes : des milliers de cases qui changent partent en quelques écritures', egal(g.txt().slice(1), beaucoup.map(l => l.textes)) && compte < 30, compte);
}
// ---------- plusieurs tableaux de suite ----------
{
  const M = monde(), avant = etat(M), cas = { seqColonne: SC, fichier: 'Correctif.xlsx', membre: 'prod', correspondance: [], changements: [{ type: 'cellule', seq: '3', colonne: 'NOTES', avant: '', texte: 'Pluie' }] };
  const i0 = M.appel(ADMIN, 'importerTableau', cas).import, r1 = M.appel(ADMIN, 'remplacerDepouillement', demande(M)).import;
  let I = M.imports();
  test('un import d’avant le remplacement ne s’annule plus seul', I.find(x => x.id === i0).etat === 'remplacé' && M.annulerImport(i0).code === 'CONFLIT' && M.seq('3').NOTES === 'Pluie', I);
  const n = M.appel(ADMIN, 'renumeroter', { seqColonne: SC, lignes: [{ de: '204', ligne: M.seq('204')._ligne, a: '204 A' }] });
  const a = M.annulerImport(r1); test('annuler un remplacement suivi d’une renumérotation : prévenu', n.ok && a.code === 'CONFLIT' && /séquences renumérotées · Ada/.test(a.actuel), a);
  const f = M.annulerImport(r1, { force: true }), e = etat(M); I = M.imports();
  test('annuler quand même : questions, propositions et PDT reviennent en passant par les deux', f.ok && ['fonds', 'questions', 'propositions', 'pdt'].every(k => egal(e[k], avant[k])) && M.seq('203') && !M.seq('204 A'), ['questions', 'propositions', 'pdt'].map(k => [e[k], avant[k]]));
  test('l’import d’avant redevient annulable', I.find(x => x.id === i0).etat === 'terminé' && M.annulerImport(i0).ok && egal(etat(M).dep, avant.dep), I);
}
// ---------- ce qui a été écrit à la main ----------
{
  const M = monde(), cel = (seq, colonne, texte) => M.appel(ADMIN, 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: SC, seq, ligne: M.seq(seq)._ligne, colonne, avant: M.seq(seq)[colonne], texte });
  const ecrits = () => { const r = M.appel(ADMIN, 'ecritDansApp', { seqColonne: SC }); return { cases: r.cases.map(c => [c.seq, c.colonne, c.texte, c.ou, c.qui]).sort(), ajoutees: r.ajoutees.map(n => M.onglets.DEPOUILLEMENT.objets()[n - 2].SEQUENCE) }; };
  test('écrit à la main : rien au départ', egal(ecrits(), { cases: [], ajoutees: [] }), ecrits());
  M.appel(ADMIN, 'importerTableau', { seqColonne: SC, fichier: 'Un.xlsx', membre: 'prod', correspondance: [], changements: [{ type: 'cellule', seq: '1', colonne: 'NOTES', avant: '', texte: 'du tableau' }, { type: 'cellule', seq: '2', colonne: 'NOTES', avant: '', texte: 'du tableau' }, { type: 'ajout', seq: '5', valeurs: { DECOR: 'CAVE' } }] });
  cel('203', 'ACCESSOIRES', 'Dossier, lampe.'); cel('4', 'NOTES', 'avant'); cel('4', 'NOTES', 'Bougies.'); cel('307', 'ACTION', '');
  M.appel(ADMIN, 'proposer', { type: 'ajout', seqColonne: SC, apres: '204', apresLigne: M.seq('204')._ligne, valeurs: { [SC]: '204 B', DECOR: 'COMMISSARIAT' } });
  const p = M.appel(ADMIN, 'propositions').propositions.find(x => x.seq === '203'); M.appel(ADMIN, 'decider', { id: p.id, decision: 'valider' });
  const D = M.onglets.DEPOUILLEMENT; D.ecrire(M.seq('2')._ligne, M.col('NOTES') + 1, 'corrigé dans le Sheet'); D.ecrire(M.seq('5')._ligne, M.col('MEUBLAGE') + 1, 'Étagères');
  let e = ecrits(); const veut = [['2', 'NOTES', 'corrigé dans le Sheet', 'sheet', ''], ['203', 'ACCESSOIRES', 'Dossier, lampe.', 'app', ADMIN], ['203', 'MEUBLAGE', 'Bureau, trois chaises.', 'app', CONTRIB], ['204 B', 'DECOR', 'COMMISSARIAT', 'app', ADMIN], ['307', 'ACTION', '', 'app', ADMIN], ['4', 'NOTES', 'Bougies.', 'app', ADMIN], ['5', 'MEUBLAGE', 'Étagères', 'sheet', '']].sort();
  test('écrit à la main : dans l’app (avec son auteur), ou tapé dans le Sheet ; pas ce qui vient d’un tableau', egal(e.cases, veut) && egal(e.ajoutees, ['204 B']), e);

  // le tableau suivant garde un de ces textes : il reste « écrit dans l'app », les autres viennent maintenant du tableau
  const d = demande(M); d.lignes.find(l => l.seq === '204').textes = COLS.map(c => (c === 'PATINE' ? '' : M.seq('203')[c])); d.lignes.push({ de: M.seq('204 B')._ligne });
  const r = M.appel(ADMIN, 'remplacerDepouillement', d); e = ecrits();
  test('après un remplacement : les textes gardés sont toujours connus, sous leur nouveau numéro', r.ok && egal(e.cases.filter(c => c[0] === '204'), [['204', 'ACCESSOIRES', 'Dossier, lampe.', 'app', ADMIN], ['204', 'MEUBLAGE', 'Bureau, trois chaises.', 'app', CONTRIB]]) && !e.cases.some(c => c[3] === 'sheet') && egal(e.ajoutees, ['204 B']), [r.message, e]);
  D.ecrire(M.seq('201')._ligne, M.col('MEUBLAGE') + 1, 'Tapé après');
  test('après un remplacement : une case tapée dans le Sheet est retrouvée', egal(ecrits().cases.filter(c => c[3] === 'sheet'), [['201', 'MEUBLAGE', 'Tapé après', 'sheet', '']]), ecrits().cases);
  D.ecrire(M.seq('201')._ligne, M.col('MEUBLAGE') + 1, 'Bureau métal.'); M.annulerImport(r.import, { force: true });
  test('remplacement annulé : on retrouve la liste d’avant', egal(ecrits().cases, veut), ecrits().cases);
}
// ---------- corriger des numéros ligne par ligne ----------
{
  const M = monde(), avant = etat(M), ren = L => M.appel(ADMIN, 'renumeroter', { seqColonne: SC, lignes: L.map(([de, a]) => ({ de, a, ligne: (M.seq(de) || {})._ligne })) });
  const R = [ren([]), ren([['202', '203']]), ren([['202', '4b']]), ren([['999', '1000']]), ren([['202', 'LA FIN']]), ren([['202', '205'], ['203', '205']]), ren([['202', '205'], ['202', '206']])];
  test('renuméroter : numéro déjà pris, absent, illisible ou en double : refusé, rien n’est écrit', R.every(r => !r.ok && /Coche|Rien n’a été/.test(r.message)) && egal(etat(M), avant), R.map(r => r.message));
  const r = ren([['202', '203'], ['203', '204'], ['204', '205'], ['307', '308']]), D = M.onglets.DEPOUILLEMENT;
  test('renuméroter : une suite décalée passe en une fois, seule la colonne des numéros change', r.ok && r.n === 4 && egal(D.txt().map(l => l.slice(1)), avant.dep.map(l => l.slice(1))) && egal(D.txt().map(l => l[0]).slice(6), ['201', '203', '204', '205', '301', '302', '308', '311 BIS']), [r, D.txt().map(l => l[0])]);
  test('renuméroter : questions, propositions et liens du PDT suivent', egal(M.onglets.QUESTIONS.objets().map(q => q.SEQUENCE), ['203', '301', '4 b']) && egal(M.onglets.SOUMISSIONS.objets().map(s => s.SEQUENCE), ['204', '301 B', '205']) && egal(M.pdt(), ['201', '203', '203, 204', '-', '', '10', '205']), [M.pdt()]);
  const J = M.appel(ADMIN, 'journal').journal, e = J[0];
  test('renuméroter : une ligne dans l’Historique, avec les numéros, annulable', e.action === 'séquences renumérotées' && e.annulable && /202 → 203, 203 → 204/.test(e.apres), e);
  const x = M.appel(ADMIN, 'annuler', { id: e.id, seqColonne: SC }), y = etat(M);
  test('renuméroter : annulé en un clic', x.ok && ['dep', 'fonds', 'questions', 'propositions', 'pdt'].every(k => egal(y[k], avant[k])), [x.message, y.pdt]);
  test('renuméroter : pas annulé deux fois', M.appel(ADMIN, 'annuler', { id: e.id, seqColonne: SC }).code === 'DEJA_DECIDE');

  // une écriture d'avant la renumérotation s'annule sur la bonne séquence
  M.appel(ADMIN, 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: SC, seq: '302', ligne: M.seq('302')._ligne, colonne: 'NOTES', avant: '', texte: 'Lit défait.' });
  ren([['301', '300'], ['302', '301']]); ren([['301', '303']]);
  const j = M.appel(ADMIN, 'journal').journal, ecrite = j.find(z => z.action === 'modification directe');
  const z = M.appel(ADMIN, 'annuler', { id: ecrite.id, seqColonne: SC });
  test('une écriture d’avant deux renumérotations s’annule toujours sur la bonne séquence', ecrite.seq === '303' && ecrite.seqAlors === '302' && z.ok && M.seq('303').NOTES === '', [ecrite, z.message]);
  const premier = j.filter(q => q.action === 'séquences renumérotées')[1];
  test('renuméroter : la plus récente s’annule d’abord', M.appel(ADMIN, 'annuler', { id: premier.id, seqColonne: SC }).code === 'CONFLIT');
}

// ---------- l'aperçu de l'app : ce qui change, puis la liste envoyée au script (src/remplacer.js) ----------
{
  // colonnes : décor, action, meublage ; ligne : celle du Sheet, sous les titres
  const lignes = L => L.map(([seq, lieu, texte, meuble], i) => ({ ligne: i + 2, seq, ep: P.epOf(P.normId(seq)), lieu, texte, textes: [lieu, texte, meuble || ''] }));
  const DEP = [['1', 'GARAGE', 'LEA répare la moto pendant que MARC attend.', 'Établi'], ['2', 'GARAGE', 'SAMIR trouve un agenda caché sous les pneus.', 'Pneus'], ['4 B', 'APPARTEMENT', 'LEA range l’enveloppe dans le tiroir.', ''],
    ['CUT-TO', '', '', ''], ['201', 'GARAGE', 'MARC force la porte du bureau.', 'Bureau'], ['202', 'PARKING', 'Une voiture démarre dans la nuit.', ''], ['203', 'COMMISSARIAT', 'LEA est interrogée par deux policiers.', 'Table'],
    ['204', 'COULOIR', 'SAMIR attend devant la porte fermée.', 'Banc'], ['301', 'QUAI', 'MARC rate le dernier train.', 'Valises'], ['302', 'HOTEL', 'LEA compte les billets sur le lit.', 'Lit'], ['401', 'PLAGE', 'Tout le monde se retrouve au soleil.', 'Parasol'], ['402', 'PLAGE', 'Le bateau part sans MARC.', '']];
  const TAB = [['1', 'GARAGE', 'LEA répare la moto pendant que MARC attend.', 'Établi neuf'], ['2', 'GARAGE', 'SAMIR trouve un agenda caché sous les pneus.', ''], ['4B', 'APPARTEMENT', 'LEA range l’enveloppe dans le tiroir.', 'Tiroir'],
    ['CUT-TO', '', '', ''], ['201', 'GARAGE', 'MARC force la porte du bureau.', 'Bureau'], ['202', 'CAFE', 'MARC boit un café et regarde la rue.', 'Zinc'], ['203', 'PARKING', 'Une voiture démarre dans la nuit.', ''],
    ['204', 'COMMISSARIAT', 'LEA est interrogée par deux policiers.', 'Table, deux chaises'], ['205', 'COULOIR', 'SAMIR attend devant la porte fermée.', 'Banc'], ['302', 'HOTEL', 'LEA compte les billets sur le lit.', 'Lit']];
  const RIEN = { garder: new Set(), absents: true, vides: false, tableau: new Set() }, avec = plus => Object.assign({}, RIEN, plus);
  // la liste envoyée, en clair : « ancien numéro > nouveau », et le meublage écrit
  const dit = (p, L) => L.map(x => { const l = p.A.find(y => y.ligne === x.de); return (l ? l.seq : '') + '>' + (x.textes ? x.seq + ' ' + x.textes[2] : '='); });
  const A = lignes(DEP), B = lignes(TAB), p = preparer(A, B, new Set(['2:2', '8:2'])), seqA = i => p.A[i].seq, seqB = j => p.B[j].seq;
  test('aperçu : séquences nouvelles, disparues, qui changent de numéro ; « 4 B » et « 4B » sont le même', egal(p.nouvelles.map(seqB), ['202']) && egal(p.retirees.map(x => [seqA(x.i), x.libre]), [['301', true]]) && egal(p.renumerotees.map(([i, j]) => seqA(i) + '>' + seqB(j)), ['202>203', '203>204', '204>205']), p);
  test('aperçu : un épisode sans aucune séquence dans le tableau est annoncé à part', egal(p.absents.map(x => [x.ep, x.L.map(seqA)]), [[4, ['401', '402']]]), p.absents);
  test('aperçu : cases écrites à la main, vidées, changées', egal(p.cases.map(x => [seqA(x.i), x.c, x.genre]), [['1', 2, 'main'], ['2', 2, 'vide'], ['4 B', 2, 'change'], ['203', 2, 'main']]), p.cases);
  const parDefaut = ['1>1 Établi', '2>2 ', '4 B>4B Tiroir', 'CUT-TO>CUT-TO ', '201>201 Bureau', '>202 Zinc', '202>203 ', '203>204 Table', '204>205 Banc', '302>302 Lit', '401>=', '402>='];
  test('sans rien choisir : le tableau, les textes écrits à la main, l’épisode qu’il n’a pas', egal(dit(p, composer(p, RIEN)), parDefaut), dit(p, composer(p, RIEN)));
  const autre = dit(p, composer(p, avec({ garder: new Set([8]), vides: true, tableau: new Set(['2:2', '8:2']) })));
  test('choix suivis : séquence gardée à sa place, texte vidé gardé, textes du tableau préférés', egal(autre, ['1>1 Établi neuf', '2>2 Pneus', '4 B>4B Tiroir', 'CUT-TO>CUT-TO ', '201>201 Bureau', '>202 Zinc', '202>203 ', '203>204 Table, deux chaises', '204>205 Banc', '301>=', '302>302 Lit', '401>=', '402>=']), autre);
  test('épisode absent : retiré si c’est le choix', egal(dit(p, composer(p, avec({ absents: false }))), parDefaut.slice(0, -2)));

  // un tableau trié autrement (par jour de tournage) : mêmes liens, dans son ordre à lui
  const melange = [9, 5, 0, 7, 2, 4, 8, 1, 6, 3], q = preparer(A, lignes(melange.map(k => TAB[k])));
  test('tableau dans un autre ordre : les mêmes séquences sont reliées', melange.every((k, j) => q.de[j] === p.de[k]), q.de);
  test('tableau dans un autre ordre : écrit dans son ordre', egal(dit(q, composer(q, RIEN)), melange.map(k => ['1>1 Établi neuf', '2>2 ', '4 B>4B Tiroir', 'CUT-TO>CUT-TO ', '201>201 Bureau', '>202 Zinc', '202>203 ', '203>204 Table, deux chaises', '204>205 Banc', '302>302 Lit'][k]).concat(['401>=', '402>='])), dit(q, composer(q, RIEN)));

  // l'épisode 2 manque : ses lignes, et le titre qui les suit, restent entre l'épisode 1 et l'épisode 3
  const r = preparer(lignes(DEP.slice(0, 8).concat([['FIN DU 2', '', '', '']], DEP.slice(8))), lignes(TAB.filter(l => P.epOf(P.normId(l[0])) !== 2)));
  test('épisode absent du milieu : gardé entre ses voisins, avec ses lignes sans numéro', egal(r.absents.map(x => x.L.length), [5, 2]) && egal(dit(r, composer(r, RIEN)), ['1>1 Établi neuf', '2>2 ', '4 B>4B Tiroir', 'CUT-TO>CUT-TO ', '201>=', '202>=', '203>=', '204>=', 'FIN DU 2>=', '302>302 Lit', '401>=', '402>=']), dit(r, composer(r, RIEN)));

  // numéro repris par la suivante, lignes sans numéro, doublons
  const tout = avec({ garder: new Set([0, 1, 2, 3]) }), u = preparer(lignes([['10', 'GARE', 'LEA prend un billet.', 'Banc'], ['NOTE', '', 'Voir la régie.', ''], ['11', 'PONT', 'MARC traverse à pied.', ''], ['12', 'ECOLE', 'Les enfants sortent en courant.', '']]),
    lignes([['10', 'PONT', 'MARC traverse à pied.', ''], ['11', 'ECOLE', 'Les enfants sortent en courant.', '']]));
  test('le numéro d’une séquence disparue est repris par une autre : elle ne peut pas être gardée', egal(u.retirees, [{ i: 0, libre: false }, { i: 1, libre: true }]) && egal(dit(u, composer(u, tout)), ['NOTE>=', '11>10 ', '12>11 ']), dit(u, composer(u, tout)));
  const v = preparer(lignes([['5', 'GARE', 'LEA prend un billet.', ''], ['CUT-TO', '', '', ''], ['6', 'PONT', 'MARC traverse à pied.', '']]), lignes([['5', 'GARE', 'LEA prend un billet.', ''], ['CUT-TO', '', '', ''], ['5', 'GARE', 'LEA prend un billet.', '']]));
  test('séquence gardée : après la ligne sans numéro qui la précédait', egal(dit(v, composer(v, tout)).slice(-1), ['6>=']), dit(v, composer(v, tout)));
  test('numéro en double dans le tableau : les deux lignes sont écrites, une seule est reliée', v.nouvelles.length === 1 && composer(v, tout).filter(x => x.seq === '5').length === 2, v.de);
}
{
  // au hasard : aucune ligne écrite deux fois, aucun texte perdu quand on garde tout, et le script écrit exactement la liste composée
  const alea = (g => () => (g = (g * 1103515245 + 12345) % 2147483648) / 2147483648)(11), faux = [];
  for (let essai = 0; essai < 40; essai++) {
    const M = petitMonde(), D = M.onglets.DEPOUILLEMENT, objets = D.objets(), C = ['EFFET', 'LIEU', 'DECOR', 'SOUS-DECOR', 'ACTION', 'MEUBLAGE', 'ACCESSOIRES'];
    const ligne = (o, n) => { const textes = C.map(c => o[c] || ''); return { ligne: n, seq: o.SEQUENCE, ep: P.epOf(P.normId(o.SEQUENCE)), lieu: textes.slice(1, 4).join(' '), texte: textes[4], textes }; };
    const tableau = objets.filter(() => alea() < .85).map(o => { const x = Object.assign({}, o); if (alea() < .3) x.MEUBLAGE = alea() < .5 ? '' : 'Meuble ' + essai; if (alea() < .15) x.SEQUENCE = String(P.leadNum(x.SEQUENCE) + 50); return x; });
    if (essai % 3 === 0) tableau.sort(() => alea() - .5);
    if (essai % 4 === 0) tableau.splice(Math.floor(alea() * tableau.length), 0, { SEQUENCE: '250', DECOR: 'CIRQUE', ACTION: 'Un clown entre en piste.' });
    const p = preparer(objets.map(o => ligne(o, o._ligne)), tableau.map(o => ligne(o, 0)), new Set(objets.filter(() => alea() < .2).map(o => o._ligne + ':5')));
    const garde = composer(p, { garder: new Set(p.A.keys()), absents: true, vides: true, tableau: new Set() }), de = garde.map(x => x.de).filter(Boolean), dits = L => L.flatMap(x => x.textes || p.A.find(l => l.ligne === x.de).textes);
    if (new Set(de).size !== de.length) faux.push([essai, 'ligne écrite deux fois', de]);
    p.retirees.forEach(x => { if (garde.some(y => y.de === p.A[x.i].ligne) !== x.libre) faux.push([essai, 'séquence à garder', p.A[x.i].seq]); });
    p.cases.filter(x => x.genre !== 'change').forEach(x => { if (!dits(garde).includes(x.avant)) faux.push([essai, 'texte perdu', x.avant]); });
    const L = composer(p, { garder: new Set(p.retirees.filter(() => alea() < .5).map(x => x.i)), absents: alea() < .5, vides: alea() < .5, tableau: new Set() });
    const veut = L.map(x => (x.textes ? [x.seq].concat(x.textes) : [SC].concat(C).map(c => objets.find(o => o._ligne === x.de)[c] || '')));
    const r = M.appel(ADMIN, 'remplacerDepouillement', { fichier: 'x.xlsx', membre: 'prod', seqColonne: SC, correspondance: [], colonnesCreees: [], colonnes: C, empreinte: M.appel(ADMIN, 'projet').dep.empreinte, version: '', lignes: L });
    if (!r.ok || !egal(D.objets().map(o => [SC].concat(C).map(c => o[c] || '')), veut)) faux.push([essai, r.message || 'écrit autre chose que la liste']);
  }
  test('quarante tableaux au hasard : rien en double, rien de perdu, et le script écrit la liste telle quelle', !faux.length, faux.slice(0, 4));
}
console.log(`\n${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
