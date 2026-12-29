// Tests de la version 23 : notes et photos de repérage, passages rangés dans les cases, dossiers réglés depuis l'app, tableau de consultation.
// Lancer : node tests/test_reperage.js
// Le vrai script/Code.gs, dans le faux Google de tests/banc/. Données inventées.
'use strict';
const { petitMonde } = require('./banc/donnees.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700)));
}
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ADMIN = 'admin@test.fr', CONTRIB = 'contrib@test.fr', SC = 'SEQUENCE';
const JPEG = n => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('photo ' + n)]).toString('base64');
const NOTE = 'Garage, le matin\n\nChambre\n- papier peint à refaire, ton beige\n- remplacer les rideaux par des stores\n\nDemander pour la nuit';

/** Le monde inventé, un dossier d'équipe partagé en écriture et une personne « Repérage ». */
function monde(options) {
  const M = petitMonde(options);
  M.equipe = M.dossier('EQUIPE DECO', null); M.equipe.editeurs = [CONTRIB];
  M.photos = M.dossier('Photos repérage à trier', M.equipe);
  M.lien = d => 'https://drive.google.com/drive/u/0/folders/' + d.id + '?usp=sharing';
  M.regler = o => M.appel(ADMIN, 'reglerDossiers', o);
  M.cocher = oui => M.appel(ADMIN, 'modifierPersonne', { email: CONTRIB, role: 'contributeur', reperage: oui });
  M.noter = (qui, o) => M.appel(qui, 'envoyerNote', Object.assign({ cleNote: 'note-' + Math.random().toString(36).slice(2, 12), lieu: 'GRENOBLE', decor: 'GARAGE', jour: '2026-12-24', texte: NOTE }, o));
  M.cas = (seqs, col) => seqs.map(s => ({ seq: s, ligne: M.seq(s)._ligne, avant: M.seq(s)[col] }));
  M.ranger = (note, passage, o) => { const de = NOTE.indexOf(passage); return M.appel(ADMIN, 'rangerPassage', Object.assign({ note, de, a: de + passage.length, texte: passage, seqColonne: SC, cibles: [{ lieu: 'GRENOBLE', decor: 'GARAGE', sous: '' }], colonne: '', cases: [] }, o)); };
  M.projet = qui => M.appel(qui, 'projet');
  return M;
}
const PASSAGE = 'papier peint à refaire, ton beige', COL = 'MEUBLAGE';

{ // la case « Repérage »
  const M = monde();
  test('sans la case : pas de droit, pas de notes, et le script refuse', M.projet(CONTRIB).reperage === null && !M.projet(CONTRIB).droits.includes('reperer') && M.noter(CONTRIB).code === 'REFUSE');
  test('administrateur : toujours le droit', M.projet(ADMIN).droits.includes('reperer') && egal(M.projet(ADMIN).reperage, { notes: [], photos: null }));
  const r = M.cocher(true), T = M.onglets.UTILISATEURS.txt();
  test('case cochée : colonne REPERAGE ajoutée après les autres, OUI sur la bonne ligne', r.ok && T[0][8] === 'REPERAGE' && T[2][8] === 'OUI' && !T[1][8] && r.personnes[1].reperage === true, T);
  test('case cochée : le droit arrive, et les autres droits ne bougent pas', egal(M.projet(CONTRIB).droits.slice(-1), ['reperer']) && !M.projet(CONTRIB).droits.includes('valider'));
  test('changer le nom sans parler de la case (app d’avant) la garde', M.appel(ADMIN, 'modifierPersonne', { email: CONTRIB, role: 'contributeur', nom: 'Cléo' }).personnes[1].reperage === true);
  test('la case est notée dans l’historique', M.appel(ADMIN, 'journal').journal.some(e => e.action === 'repérage modifié' && /oui · contrib/.test(e.apres)));
  test('case décochée : plus de droit', M.cocher(false).ok && M.projet(CONTRIB).reperage === null);
  const a = M.appel(ADMIN, 'ajouterPersonne', { email: 'chef@test.fr', role: 'contributeur', nom: 'Max', reperage: true });
  test('personne ajoutée avec la case', a.personnes.find(p => p.email === 'chef@test.fr').reperage === true && M.projet('chef@test.fr').droits.includes('reperer'));
}
{ // envoyer
  const M = monde(); M.cocher(true);
  const r = M.noter(CONTRIB, { cleNote: 'note-abcdefgh' }), id = r.id;
  test('note envoyée telle quelle', r.ok && r.reperage.notes.length === 1 && r.reperage.notes[0].texte === NOTE && !r.reperage.notes[0].fini && r.reperage.notes[0].jour === '2026-12-24', r);
  M.avancer(7 * 3600e3);
  test('même envoi repris, même des heures après : une seule note', M.noter(CONTRIB, { cleNote: 'note-abcdefgh' }).id === id && M.onglets.REPERAGES.objets().length === 1);
  M.noter(ADMIN, { decor: '', texte: '=1+1' });
  test('texte jamais transformé en formule', M.projet(ADMIN).reperage.notes[0].texte === '=1+1');
  test('chacun ne voit que ses notes ; l’administrateur, toutes', M.projet(CONTRIB).reperage.notes.length === 1 && M.projet(ADMIN).reperage.notes.length === 2);
  test('ni texte ni photo, date absente, note trop longue : refusés', ['', '', 'x'.repeat(20001)].every((texte, i) => M.noter(CONTRIB, { texte: i === 1 ? 'x' : texte, jour: i === 1 ? '' : '2026-12-24' }).code === 'INVALIDE'));
  test('les notes ne sont pas dans ce que reçoit une personne sans la case', M.cocher(false).ok && !JSON.stringify(M.projet(CONTRIB)).includes('Demander pour la nuit'));
  test('un contributeur ne range pas', M.appel(CONTRIB, 'rangerPassage', {}).code === 'REFUSE' && M.appel(CONTRIB, 'terminerNote', { note: id }).code === 'REFUSE');
}
{ // photos
  const M = monde(); M.cocher(true);
  test('photos sans dossier choisi : dit avant d’envoyer quoi que ce soit', M.noter(CONTRIB, { nPhotos: 2 }).code === 'SANS_DOSSIER' && !M.onglets.REPERAGES);
  M.regler({ photos: M.lien(M.photos) });
  const id = M.noter(CONTRIB, { nPhotos: 3 }).id, P = (cle, nom, x) => M.appel(CONTRIB, 'envoyerPhotoReperage', Object.assign({ note: id, photo: cle, nom, base64: JPEG(cle), cle }, x));
  const noms = () => M.photos.fichiers.filter(f => !f.corbeille).map(f => f.nom);
  test('photo rangée sous « date - décor - nom d’origine »', P('photo-0001', 'IMG_0412.JPG').ok && egal(noms(), ['2026-12-24 - GARAGE - IMG_0412.jpg']), noms());
  P('photo-0001', 'IMG_0412.JPG'); M.avancer(7 * 3600e3); P('photo-0001', 'IMG_0412.JPG');
  test('photo renvoyée après une coupure : pas de double', noms().length === 1 && M.projet(CONTRIB).reperage.notes[0].photos.length === 1);
  test('deux photos du même nom (« image.jpg ») : la seconde porte (2)', P('photo-0002', 'IMG_0412.jpg').ok && noms()[1] === '2026-12-24 - GARAGE - IMG_0412 (2).jpg', noms());
  // Google s'arrête entre le fichier et la note : la photo est reconnue par sa clé
  const T = M.onglets.REPERAGES, c = T.txt()[0].indexOf('PHOTOS'); T.v[1][c] = '[]'; M.cache = {};
  P('photo-0002', 'IMG_0412.jpg'); P('photo-0001', 'IMG_0412.JPG');
  test('coupure entre Drive et la note : rien en double, la note retrouve ses photos', noms().length === 2 && M.projet(CONTRIB).reperage.notes[0].photos.length === 2, noms());
  test('un PDF renommé en .jpg est refusé', P('photo-0003', 'x.jpg', { base64: Buffer.from('%PDF-1.4').toString('base64') }).code === 'INVALIDE');
  test('la photo d’une note de quelqu’un d’autre est refusée', M.appel(CONTRIB, 'envoyerPhotoReperage', { note: M.noter(ADMIN).id, photo: 'photo-0009', nom: 'a.jpg', base64: JPEG(1) }).code === 'INTROUVABLE');
  test('les clés des photos ne sortent pas du script', !JSON.stringify(M.projet(ADMIN).reperage).includes('photo-0001'));
  const s = M.noter(CONTRIB, { texte: '', nPhotos: 1 });
  test('photos seules : rien à ranger', s.ok && s.reperage.notes[0].fini === true);
}
{ // ranger, annuler
  const M = monde(), id = M.noter(ADMIN).id, avant = M.seq('1')[COL], avant2 = M.seq('2')[COL], autres = JSON.stringify(M.onglets.DEPOUILLEMENT.txt());
  const r = M.ranger(id, PASSAGE, { colonne: COL, cases: M.cas(['1', '2'], COL) });
  test('passage rangé : ajouté à la suite dans chaque case', r.ok && M.seq('1')[COL] === (avant ? avant + '\n' : '') + PASSAGE && M.seq('2')[COL] === (avant2 ? avant2 + '\n' : '') + PASSAGE && r.cellules.length === 2, r);
  test('l’intention est donnée à toute l’équipe', egal(M.projet(CONTRIB).intentions.map(x => [x.texte, x.colonne, x.seqs, x.cibles[0].decor]), [[PASSAGE, COL, ['1', '2'], 'GARAGE']]));
  test('historique : une ligne pour l’intention, une par case', egal(M.appel(ADMIN, 'journal').journal.slice(0, 3).map(e => e.action), ['modification directe', 'modification directe', 'intention rangée']));
  const c = M.cas(['1', '2'], COL); c[1].avant = 'autre chose';
  const n = M.onglets.JOURNAL.dernR(), x = M.ranger(id, 'remplacer les rideaux par des stores', { colonne: COL, cases: c });
  test('une case a changé entre-temps : rien n’est écrit', x.code === 'CONFLIT' && M.onglets.JOURNAL.dernR() === n && M.projet(ADMIN).intentions.length === 1, x);
  test('la DATE TOURNAGE et la colonne des numéros sont refusées', M.ranger(id, PASSAGE, { colonne: 'DATE TOURNAGE', cases: [{ seq: '1' }] }).code === 'REFUSE' && M.ranger(id, PASSAGE, { colonne: SC, cases: [{ seq: '1' }] }).code === 'INVALIDE');
  const e = M.appel(ADMIN, 'journal').journal.find(y => y.action === 'intention rangée');
  const a = M.appel(ADMIN, 'annuler', { id: e.id, seqColonne: SC });
  test('annulée depuis l’historique : tout est comme avant', a.ok && JSON.stringify(M.onglets.DEPOUILLEMENT.txt()) === autres && !a.intentions.length && !a.laisses.length, a.message);
  test('déjà annulée : dit, rien ne bouge', M.appel(ADMIN, 'annuler', { id: e.id, seqColonne: SC }).code === 'DEJA_DECIDE' && M.appel(ADMIN, 'retirerIntention', { id: r.id, seqColonne: SC }).code === 'DEJA_DECIDE');

  // une autre écriture après l'ajout : seules les lignes de l'intention partent ; une case réécrite n'est pas touchée
  const r2 = M.ranger(id, PASSAGE, { colonne: COL, cases: M.cas(['1', '2'], COL) });
  const ecrire = (s, t) => M.appel(ADMIN, 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: SC, seq: s, ligne: M.seq(s)._ligne, colonne: COL, avant: M.seq(s)[COL], texte: t });
  ecrire('1', M.seq('1')[COL] + '\nune lampe'); ecrire('2', 'papier peint beige clair');
  const p = M.appel(ADMIN, 'retirerIntention', { id: r2.id, seqColonne: SC });
  test('retirée : ce qui a été écrit après reste', p.ok && M.seq('1')[COL] === (avant ? avant + '\n' : '') + 'une lampe', M.seq('1')[COL]);
  test('retirée : une case réécrite à la main n’est pas touchée, et c’est dit', M.seq('2')[COL] === 'papier peint beige clair' && p.laisses.length === 1 && /Séq\. 2/.test(p.laisses[0]), p.laisses);
  const seul = M.ranger(id, PASSAGE);
  test('« Pas dans le tableau » : affichée sur le décor seulement', seul.ok && !seul.cellules.length && M.projet(CONTRIB).intentions.length === 1);
  // terminer, laisser de côté
  M.appel(ADMIN, 'laisserDeCote', { note: id, de: 0, a: 16 });
  test('passage laissé de côté, puis remis', egal(M.projet(ADMIN).reperage.notes[0].laisses, [[0, 16]]) && egal(M.appel(ADMIN, 'laisserDeCote', { note: id, de: 0, a: 16, remettre: true }).reperage.notes[0].laisses, []));
  test('note terminée, puis rouverte', M.appel(ADMIN, 'terminerNote', { note: id }).reperage.notes[0].fini === true && M.appel(ADMIN, 'terminerNote', { note: id, rouvrir: true }).reperage.notes[0].fini === false);
  const t = M.appel(ADMIN, 'rattacherIntention', { id: seul.id, de: { lieu: 'grenoble', decor: 'Garage' }, vers: { lieu: 'LYON', decor: 'BUREAU', sous: '' } });
  test('intention d’un décor renommé : passée à un autre', t.intentions[0].cibles[0].decor === 'BUREAU', t);
}
{ // e-mails
  const M = monde(); M.cocher(true); M.mails.length = 0;
  const mails = q => M.mails.filter(m => m.a === q);
  const id = M.noter(CONTRIB).id;
  test('note envoyée : seuls les administrateurs sont prévenus', M.mails.length > 0 && mails(CONTRIB).length === 0 && /^Note de repérage · GARAGE/.test(mails(ADMIN)[0].sujet), M.mails.map(m => m.a));
  M.mails.length = 0; M.appel(CONTRIB, 'mesEmails', { alertes: 'toutes', recap: 'NON' }); M.ranger(id, PASSAGE, { colonne: COL, cases: M.cas(['1', '2'], COL) });
  test('passage rangé : un seul e-mail, pas un par case', mails(CONTRIB).length <= 1 && (!mails(CONTRIB).length || /INTENTION DÉCO\n« .+ »\nAjoutée aussi dans MEUBLAGE \(2 séquences\)/.test(mails(CONTRIB)[0].corps)), mails(CONTRIB));
}
{ // numéros changés, tableau remplacé
  const M = monde(), id = M.noter(ADMIN).id, r = M.ranger(id, PASSAGE, { colonne: COL, cases: M.cas(['201', '202'], COL) });
  M.appel(ADMIN, 'renumeroter', { seqColonne: SC, lignes: [{ de: '202', ligne: M.seq('202')._ligne, a: '252' }] });
  test('séquence renumérotée : l’intention suit', egal(M.projet(ADMIN).intentions[0].seqs, ['201', '252']));
  const avant = JSON.stringify(M.onglets.DEPOUILLEMENT.txt());
  const remplacer = change => { const O = M.onglets.DEPOUILLEMENT.objets(); return M.appel(ADMIN, 'remplacerDepouillement', { fichier: 'neuf.xlsx', membre: 'prod', seqColonne: SC, correspondance: [], colonnesCreees: [], colonnes: [COL], empreinte: M.projet(ADMIN).dep.empreinte, version: '',
    lignes: O.map(o => { const x = change(o); return x && { de: o._ligne, seq: x.seq || o.SEQUENCE, textes: [x.texte === undefined ? o[COL] : x.texte] }; }).filter(Boolean) }); };
  const q = remplacer(o => (o.SEQUENCE === '201' ? { seq: '251', texte: 'Neuf' } : o.SEQUENCE === '252' ? {} : {}));
  test('tableau remplacé : seule la case qui a perdu le texte est à remettre, sous son nouveau numéro', q.ok && q.aRemettre === 1 && egal(M.projet(ADMIN).intentions[0].remettre, ['251']), q.message || M.projet(ADMIN).intentions);
  const m = M.appel(ADMIN, 'remettreIntentions', { ids: [r.id], seqColonne: SC });
  test('remise : ajoutée à la suite, une seule fois', m.ok && m.n === 1 && M.seq('251')[COL] === 'Neuf\n' + PASSAGE && !m.intentions[0].remettre.length, m);
  test('plus rien à remettre', M.appel(ADMIN, 'remettreIntentions', { ids: [r.id], seqColonne: SC }).code === 'INCHANGE');
  const q2 = remplacer(o => (o.SEQUENCE === '252' ? null : o.SEQUENCE === '251' ? { texte: 'Encore neuf' } : {}));
  test('second remplacement, une séquence disparaît : elle n’est pas proposée', q2.ok && egal(M.projet(ADMIN).intentions[0].remettre, ['251']), M.projet(ADMIN).intentions);
  const etat = M.onglets.INTENTIONS.txt()[1];
  const a = M.appel(ADMIN, 'annulerImport', { import: q2.import, seqColonne: SC });
  test('remplacement annulé : plus rien à remettre, les numéros reviennent', a.ok && !M.projet(ADMIN).intentions[0].remettre.length && egal(M.projet(ADMIN).intentions[0].seqs, ['251', '252']), [a.message, etat, M.projet(ADMIN).intentions]);
  remplacer(o => (o.SEQUENCE === '251' ? { texte: '' } : {}));
  test('« Ne pas remettre » : la question ne revient pas', M.appel(ADMIN, 'remettreIntentions', { ids: [r.id], ignorer: true, seqColonne: SC }).fait === 'ignore' && !M.projet(ADMIN).intentions[0].remettre.length && M.seq('251')[COL] === '');
  const z = M.appel(ADMIN, 'retirerIntention', { id: r.id, seqColonne: SC });
  test('retirée après tout cela : le texte n’est plus dans aucune case', z.ok && !JSON.stringify(M.onglets.DEPOUILLEMENT.txt()).includes(PASSAGE), z);
  void avant;
}
{ // dossiers
  const M = monde(), autre = M.dossier('Fermé', null); autre.lectureSeule = true;
  test('lien d’un fichier, texte quelconque, dossier inconnu : refusés avec leur raison', [['https://docs.google.com/spreadsheets/d/' + 'a'.repeat(30) + '/edit', /fichier, pas/], ['bonjour', /pas le lien/], ['https://drive.google.com/drive/folders/' + 'z'.repeat(30), /ne s’ouvre pas/]].every(([l, m]) => { const r = M.regler({ projet: l }); return r.code === 'INVALIDE' && m.test(r.message); }));
  const r = M.regler({ projet: M.lien(M.equipe) });
  test('dossier de l’équipe réglé : c’est celui du menu Drive', r.ok && r.drive.dossier.nom === 'EQUIPE DECO' && M.projet(CONTRIB).drive.dossier.nom === 'EQUIPE DECO' && r.reglages.projet, r);
  test('dossier en lecture seule : refusé pour les photos', /pas y ranger/.test(M.regler({ photos: M.lien(autre) }).message) && !M.projet(ADMIN).reglages.photos);
  M.regler({ photos: M.lien(M.photos) });
  test('dossier des photos réglé, sans laisser le fichier d’essai', M.projet(ADMIN).reglages.photos.nom === 'Photos repérage à trier' && M.photos.fichiers.every(f => f.corbeille));
  test('les réglages ne deviennent pas des informations du projet', !JSON.stringify(M.projet(ADMIN).parametres).includes('à trier'));
  test('un contributeur ne règle rien et ne voit pas les réglages', M.appel(CONTRIB, 'reglerDossiers', { projet: '' }).code === 'REFUSE' && M.projet(CONTRIB).reglages === null);
  test('réglage retiré : retour au dossier du dépouillement', M.regler({ projet: '' }).drive.dossier.nom === 'TEST (projet inventé)');
}
{ // tableau de consultation
  const M = monde(), D = M.onglets.DEPOUILLEMENT; D.figees = 1; D.largeurs = { 1: 60, 3: 240 }; D.former('FontWeights', 1, 1, 'bold'); D.merges.push([1, 2, 1, 2]);
  M.ajouterOnglet('PERSO', [['x']]); M.regler({ projet: M.lien(M.equipe) });
  M.adressesRefusees = ['fantome@test.fr']; M.appel(ADMIN, 'ajouterPersonne', { email: 'fantome@test.fr', role: 'contributeur' });
  M.lancer('installerAutomatismes');
  const r = M.appel(ADMIN, 'creerConsultation'), id = r.consultation && r.consultation.url.split('/').pop(), F = M.fichiers[id], C = Object.values(M.autresClasseurs[id])[0];
  test('créé dans « Mon Drive », hors du dossier de l’équipe : personne n’y a de droit d’écriture', r.ok && F.parent === M.monDrive && r.reglages.consultation.editeurs === 0, r);
  test('lecture seule pour l’équipe, une par une ; adresse refusée par Google signalée', egal(F.lecteurs, [CONTRIB]) && egal(r.reglages.consultation.refus, ['fantome@test.fr']) && !F.acces, [F.lecteurs, r.reglages]);
  test('un seul onglet, le dépouillement : mêmes textes, couleurs, largeurs, titres figés, fusions', Object.keys(M.autresClasseurs[id]).length === 1 && C.nom === 'DEPOUILLEMENT' && egal(C.txt(), D.txt()) && egal([...C.bg].sort(), [...D.bg].sort()) && C.largeurs[3] === 240 && C.figees === 1 && egal(C.merges, [[1, 2, 1, 2]]) && C.formes.FontWeights.get('1:1') === 'bold');
  test('ni adresse, ni autre onglet', !/@/.test(JSON.stringify(C.txt())));
  test('un raccourci dans le dossier de l’équipe', M.equipe.fichiers.filter(f => f.cible === id).length === 1);
  test('lien donné à tous, détails à l’administrateur seulement', M.projet(CONTRIB).consultation.url === r.consultation.url && !JSON.stringify(M.projet(CONTRIB)).includes('fantome'));
  test('déjà créé : pas de second', M.appel(ADMIN, 'creerConsultation').code === 'EXISTE');
  const tour = () => { M.avancer(300e3); M.lancer('envoyerAlertes'); return M.dernier.compte['sheet.ecrire:cellules'] || 0; };
  tour();
  test('rien n’a changé : rien n’est recopié', tour() === 0);
  M.appel(ADMIN, 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: SC, seq: '1', ligne: M.seq('1')._ligne, colonne: COL, avant: M.seq('1')[COL], texte: 'Établi neuf' });
  M.verrouOccupe = true; M.avancer(300e3); M.lancer('envoyerAlertes'); M.verrouOccupe = false;
  test('pendant une autre écriture : attend le passage suivant', !JSON.stringify(C.txt()).includes('Établi neuf'));
  tour();
  test('le dépouillement change : le tableau suit tout seul', egal(C.txt(), D.txt()));
  M.executer(c => { const f = c.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DEPOUILLEMENT'); f.deleteRows(4, 6); f.getRange(2, 1).setBackground('#ff0000'); }); tour();
  test('tableau plus court, couleur seule changée : suivis aussi, sans reste', egal(C.txt(), D.txt()) && egal([...C.bg].sort(), [...D.bg].sort()));
  M.appel(ADMIN, 'retirerPersonne', { email: CONTRIB }); M.appel(ADMIN, 'ajouterPersonne', { email: 'neuf@test.fr', role: 'contributeur' }); tour();
  test('personne retirée ou ajoutée : ses droits suivent', egal(F.lecteurs, ['neuf@test.fr']), F.lecteurs);
  F.parent = M.equipe; M.appel(ADMIN, 'majConsultation');
  test('rangé dans le dossier partagé : l’app dit que l’équipe peut l’y modifier', M.projet(ADMIN).reglages.consultation.editeurs === 1);
  F.corbeille = true; const x = M.appel(ADMIN, 'majConsultation');
  test('mis à la corbeille : dit, lien retiré, et un nouveau peut être créé', x.reglages.consultation.perdu && M.projet("neuf@test.fr").consultation === null && M.appel(ADMIN, 'creerConsultation').ok);
  test('toute l’équipe garde ses alertes même si le tableau ne répond plus', (() => { M.props.CONSULTATION = JSON.stringify({ id: 'inconnu-inconnu-inconnu', url: 'x' }); M.lancer('envoyerAlertes'); return true; })());
  M.journalExec.length = 0; M.lancer('testerDepuisEditeur');
  test('testerDepuisEditeur va jusqu’au bout et dit les réglages', M.journalExec.some(l => /^Repérage :/.test(l)) && M.journalExec.some(l => /^Tableau de consultation :/.test(l)) && M.journalExec.some(l => /^E-mails/.test(l)), M.journalExec.slice(-3));
}
console.log(`\n${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
