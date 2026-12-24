// Tests de la version 24 : réponse aux questions écrites dans une colonne du dépouillement, import pendant que quelqu'un travaille dans le
// Sheet, mise à jour du tableau de consultation qui échoue.
// Lancer : node tests/test_version24.js
// Le vrai script/Code.gs, dans le faux Google de tests/banc/. Données inventées.
'use strict';
const { petitMonde } = require('./banc/donnees.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700)));
}
const ADMIN = 'admin@test.fr', CONTRIB = 'contrib@test.fr', SC = 'SEQUENCE';

// ---------- questions écrites dans le dépouillement ----------
{
  const M = petitMonde(), T = M.onglets.DEPOUILLEMENT.txt(), col = T[0].find((c, i) => /QUESTION/.test(c) && T.slice(1).some(l => l[i])), iCol = T[0].indexOf(col);
  const seq = T.slice(1).find(l => l[iCol])[0], texte = M.seq(seq)[col], avant = JSON.stringify(T);
  const rep = (qui, o) => M.appel(qui, 'repondreQuestion', Object.assign({ seq, seqColonne: SC, colonne: { nom: col, texte }, reponse: 'Oui, bleu', avant: '' }, o));
  const lignes = () => (M.onglets.QUESTIONS ? M.onglets.QUESTIONS.objets() : []);

  let r = rep(CONTRIB);
  test('question d’une colonne : la réponse d’un contributeur est une proposition', r.ok && r.fait === 'propose' && lignes().length === 0, r);
  const a = r.attente.find(x => x.type === 'réponse à une question');
  test('… avec le prénom et la question visée', a && a.nom === 'Cleo' && a.surColonne && a.surColonne.nom === col && a.surColonne.texte === texte, a);
  r = M.appel(ADMIN, 'propositions'); const P = r.propositions.find(p => p.id === a.id);
  test('… et le prénom dans la liste de l’administrateur', P && P.nom === 'Cleo', P);
  r = M.appel(ADMIN, 'decider', { id: a.id, decision: 'valider' });
  test('… validée : une ligne de QUESTIONS qui nomme la colonne', r.ok && lignes().length === 1 && lignes()[0].COLONNE === col && lignes()[0].QUESTION === texte && lignes()[0].REPONSE === 'Oui, bleu', [r, lignes()]);
  r = rep(ADMIN, { reponse: 'Non, vert', avant: 'Oui, bleu' });
  test('une seule réponse par case : l’administrateur la modifie', r.ok && r.fait === 'ecrit' && lignes().length === 1 && lignes()[0].REPONSE === 'Non, vert', [r, lignes()]);
  r = rep(ADMIN, { reponse: 'Autre', avant: 'Oui, bleu' });
  test('réponse changée entre-temps : conflit, rien d’écrit', r.code === 'CONFLIT' && lignes()[0].REPONSE === 'Non, vert', r);
  test('le dépouillement n’a pas bougé', JSON.stringify(M.onglets.DEPOUILLEMENT.txt()) === avant);
  r = rep(ADMIN, { colonne: { nom: 'NOTES', texte: '' } });
  test('une colonne qui n’est pas une colonne QUESTIONS est refusée', !r.ok, r);
  r = rep(ADMIN, { colonne: { nom: col, texte: 'un autre texte' } });
  test('question changée dans le Sheet : refus, rien d’écrit', r.code === 'QUESTION_CHANGEE' && lignes().length === 1, r);
  const J = M.appel(ADMIN, 'journal').journal;
  test('Historique : prénom de l’auteur', J[0].nom === 'Ada', J[0]);
  r = M.appel(ADMIN, 'annuler', { n: J[0].n, id: J[0].id, seqColonne: SC });
  test('annuler rend la réponse d’avant', r.ok && lignes()[0].REPONSE === 'Oui, bleu', [r, lignes()]);
}
{
  const M = petitMonde(), T = M.onglets.DEPOUILLEMENT.txt(), i = T[0].findIndex((c, k) => /QUESTION/.test(c) && T.slice(1).some(l => l[k])), l = T.slice(1).find(x => x[i]);
  M.appel(ADMIN, 'repondreQuestion', { seq: l[0], seqColonne: SC, colonne: { nom: T[0][i], texte: l[i] }, reponse: 'Oui', avant: '' });
  const J = M.appel(ADMIN, 'journal').journal, r = M.appel(ADMIN, 'annuler', { n: J[0].n, id: J[0].id, seqColonne: SC });
  test('annuler la première réponse retire sa ligne de QUESTIONS', r.ok && !M.onglets.QUESTIONS.objets().some(x => x.REPONSE || x.QUESTION), [r, M.onglets.QUESTIONS.objets()]);
}

// ---------- import case par case, pendant que quelqu'un travaille dans le Sheet ----------
{
  const gestes = {
    'ligne insérée': D => D.v.splice(1, 0, D.v[1].map(() => '')),
    'ligne supprimée': D => D.v.splice(1, 1),
    'tri à la main': D => { const t = D.v.splice(1); D.v.push(...t.reverse()); },
    'colonne déplacée': D => D.v.forEach(x => { const c = x.splice(1, 1)[0]; x.push(c); }),
  };
  for (const nom in gestes) {
    let actif = false, n = 0;
    const M = petitMonde({ couts: { get 'sheet.flush'() { if (actif && ++n === 1) gestes[nom](M.onglets.DEPOUILLEMENT); return null; } } });
    const S = ['202', '203', '204'], ch = S.map(s => ({ type: 'cellule', seq: s, colonne: 'NOTES', avant: M.seq(s).NOTES, texte: 'NOTE DE ' + s }));
    const importer = c => M.appel(ADMIN, 'importerTableau', { fichier: 't.xlsx', membre: ADMIN, seqColonne: SC, colonnesCreees: [], changements: c });
    actif = true; let r = importer(ch); actif = false;
    const faux = () => M.onglets.DEPOUILLEMENT.objets().filter(l => /NOTE DE/.test(JSON.stringify(l)) && l.NOTES !== 'NOTE DE ' + l.SEQUENCE).length;
    test(`${nom} pendant l’import : rien sur une mauvaise séquence, arrêt dit à l’écran`, n > 0 && r.ok && r.ecrits === 0 && r.restees === 3 && faux() === 0 && r.conflits.some(c => /modifié dans Google Sheets/.test(c)), [n, r, faux()]);
    test(`${nom} : l’Historique ne note pas ce qui n’est pas écrit`, !M.onglets.JOURNAL.objets().some(l => /NOTE DE/.test(l.APRES)), M.onglets.JOURNAL.objets());
    r = importer(ch);
    test(`${nom} : relancé, l’import va au bout`, r.ok && r.restees === 0 && faux() === 0 && S.every(s => M.seq(s).NOTES === 'NOTE DE ' + s), r);
  }
  let actif = false, n = 0;
  const M = petitMonde({ couts: { get 'sheet.flush'() { if (actif && ++n === 1) M.onglets.DEPOUILLEMENT.v.splice(1, 1); return null; } } }), avant = M.onglets.DEPOUILLEMENT.objets().length;
  actif = true; const r = M.appel(ADMIN, 'importerTableau', { fichier: 't.xlsx', membre: ADMIN, seqColonne: SC, colonnesCreees: [], changements: [{ type: 'ajout', seq: '205', apres: '204', valeurs: { NOTES: 'neuve' } }, { type: 'cellule', seq: '203', colonne: 'NOTES', avant: M.seq('203').NOTES, texte: 'X' }] }); actif = false;
  test('même contrôle pour les séquences ajoutées', r.ok && r.ecrits === 0 && !M.seq('205') && M.onglets.DEPOUILLEMENT.objets().length === avant - 1, r);
}
{
  const M = petitMonde(), r = M.appel(ADMIN, 'importerTableau', { fichier: 't.xlsx', membre: ADMIN, seqColonne: SC, colonnesCreees: ['MACHINERIE'], changements: [
    { type: 'ajout', seq: '204A', apres: '204', valeurs: { NOTES: 'a' } }, { type: 'ajout', seq: '999', apres: '2', valeurs: { MACHINERIE: 'b' } }, { type: 'cellule', seq: '204', colonne: 'NOTES', avant: M.seq('204').NOTES, texte: 'c' }] });
  test('personne ne touche au Sheet : ajouts, colonne créée et cases arrivent à leur place', r.ok && r.restees === 0 && M.seq('204A').NOTES === 'a' && M.seq('999').MACHINERIE === 'b' && M.seq('204').NOTES === 'c', r);
}

// ---------- tableau de consultation ----------
{
  let panne = false;
  const M = petitMonde({ couts: { get 'sheet.ouvrir'() { if (panne) throw new Error('Service error: Spreadsheets'); return null; } } }), C = () => JSON.parse(M.props.CONSULTATION);
  M.appel(ADMIN, 'creerConsultation', {});
  const modifier = t => M.appel(ADMIN, 'proposer', { type: 'cellule', seqColonne: SC, seq: '203', colonne: 'NOTES', avant: M.seq('203').NOTES, texte: t });
  modifier('un'); panne = true;
  let essais = 0;
  const passages = n => { for (let i = 0; i < n; i++) { M.avancer(300000); const e = C().echecs || 0; M.executer(c => c.envoyerAlertes()); if ((C().echecs || 0) > e) essais++; } };
  passages(288);   // une journée de passages, toutes les 5 minutes
  test('mise à jour en échec toute une journée : 7 essais au plus au lieu de 288', essais >= 4 && essais <= 7, essais);
  const R = M.appel(ADMIN, 'projet').reglages.consultation;
  test('l’échec et l’heure du prochain essai sont dits à l’administrateur', /Service error/.test(R.erreur) && !!R.prochain, R);
  panne = false;
  test('« Mettre à jour » n’attend pas le prochain essai', M.appel(ADMIN, 'majConsultation', {}).ok && !C().erreur && !C().echecs && !C().prochain, C());
  const ecrit = C().ecrit; modifier('deux'); passages(1);
  test('réparé : la mise à jour automatique reprend dès le passage suivant', C().ecrit !== ecrit && !C().erreur, C());
}

console.log('\n' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
