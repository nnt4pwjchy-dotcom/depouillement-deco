// Tests de la version 25 : e-mails (qui reçoit quoi, textes, récap, quota), chef déco, notifications (chiffrement, appareils, nuit), onglet Questions.
// Lancer : node tests/test_version25.js
// Le vrai script/Code.gs, dans le faux Google de tests/banc/. Données inventées, aucun envoi réel.
'use strict';
const crypto = require('crypto'), { petitMonde } = require('./banc/donnees.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500)));
}
const ADMIN = 'admin@test.fr', CLEO = 'contrib@test.fr', SAM = 'sam@test.fr', LOU = 'lou@test.fr', SC = 'SEQUENCE', H = 3600000, MIN = 60000;

/** Ada (administratrice, propriétaire), Cleo et Sam (contributeurs), Lou (chef déco). Il est l'heure donnée (heure du script). */
function monde(o) {
  o = o || {};
  const M = petitMonde(o.google), P = M.onglets.PARAMETRES;
  const p = new Date(new Date(M.maintenant()).toLocaleString('en-US', { timeZone: 'Europe/Paris' })), minutes = p.getHours() * 60 + p.getMinutes();
  M.avancer(((o.heure == null ? 10 : o.heure) * 60 - minutes + 1440) % 1440 * MIN);
  P.v.push(['TITRE', 'SÉRIE TEST'], ['ADRESSE APP', 'https://exemple.test/app/']);
  P.v = P.v.filter((l, i) => !(P.txt()[i][0] === 'TITRE' && P.txt()[i][1] !== 'SÉRIE TEST') && !(P.txt()[i][0] === 'ADRESSE APP' && P.txt()[i][1] !== 'https://exemple.test/app/'));
  M.appel(ADMIN, 'ajouterPersonne', { email: SAM, role: 'contributeur', nom: 'Sam' });
  M.appel(ADMIN, 'ajouterPersonne', { email: LOU, role: 'contributeur', nom: 'Lou', chef: true });
  if (!o.sansAuto) M.lancer('installerAutomatismes');
  M.vider = () => { M.mails.length = 0; Object.values(M.pushs).forEach(a => { a.recus.length = 0; }); };
  M.pour = q => M.mails.filter(m => m.a === q);
  M.passer = min => { M.avancer(min * MIN); return M.lancer('envoyerAlertes'); };
  M.ligne = s => M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === s);
  M.ecrire = (qui, s, colonne, texte) => M.appel(qui, 'proposer', { type: 'cellule', seqColonne: SC, seq: s, ligne: M.ligne(s)._ligne, colonne, avant: M.ligne(s)[colonne], texte });
  M.suivre = (qui, decors, plus) => M.appel(qui, 'mesEmails', Object.assign({ decors, alertes: 'concerne', recap: true }, plus));
  M.abonner = (qui, nom, hote) => { const a = M.appareil(nom, hote); a.rep = M.appel(qui, 'notifications', { quoi: 'abonner', abonnement: a.abonnement, nom }); return a; };
  M.file = () => Object.keys(M.props).filter(k => k.startsWith('AL_')).length;
  M.vider();
  return M;
}
const S1 = { seq: '1', col: 'ACCESSOIRES' };

// ---------- à valider, en attente ----------
{
  const M = monde(), avant = M.ligne('1').ACCESSOIRES;
  const p = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Clé à molette, chiffon, seau.');
  test('rien ne part avant 10 minutes', p.ok && M.mails.length === 0 && (M.passer(9), M.mails.length === 0));
  M.passer(5);
  const a = M.pour(ADMIN)[0], l = M.pour(LOU)[0];
  test('à valider : l’administratrice et le chef déco, personne d’autre', M.mails.length === 2 && a && l, M.mails.map(m => [m.a, m.sujet]));
  test('à valider : objet avec la colonne, le décor et la séquence', a.sujet === 'À valider · ACCESSOIRES : GARAGE, séq. 1', a.sujet);
  test('à valider : l’information, puis l’ancien texte, le décor, le nom et la séquence', new RegExp('ACCESSOIRES\nClé à molette, chiffon, seau\\.\nAvant : .+\nGARAGE\nCleo · séq\\. 1\n').test(a.corps) && a.corps.includes('Avant : ' + avant), a.corps);
  test('à valider : bouton vers les propositions, pied de mail', a.corps.includes('Valider ou refuser : https://exemple.test/app/#propositions') && a.corps.includes('Tu reçois ce mail parce que tu es administrateur.\nRéponds dans l’app, pas à ce mail.\nRégler mes e-mails : https://exemple.test/app/#projet') && !/motif/i.test(a.corps));
  test('expéditeur : le nom du projet', a.nom === 'Dépouillement SÉRIE TEST', a.nom);
  test('chef déco : « En attente », lien vers la séquence, il ne décide pas', l.sujet === 'En attente · ACCESSOIRES : GARAGE, séq. 1' && /Voir la séquence 1 : .*#seq-1\n/.test(l.corps) && l.corps.includes('Pour information : un administrateur valide ou refuse.') && !M.appel(LOU, 'decider', { id: p.id, decision: 'valider' }).ok, l.corps);
  test('le texte HTML est échappé', !/<script/.test(a.html) && a.html.includes('Clé à molette, chiffon, seau.'));

  M.vider();
  M.ecrire(CLEO, '1', 'MEUBLAGE', 'Établi.'); M.ecrire(SAM, '3', 'ACCESSOIRES', 'Parasol.'); M.passer(11);
  test('plusieurs à valider : un seul e-mail, les décors dans l’objet', M.pour(ADMIN).length === 1 && M.pour(ADMIN)[0].sujet === '2 propositions à valider : GARAGE, RUE' && /Ouvrir les propositions/.test(M.pour(ADMIN)[0].corps), M.pour(ADMIN).map(m => m.sujet));

  M.vider();
  for (const s of ['1', '2', '3', '5', '201', '203']) for (const c of ['NOTES', 'GRAPHISME']) if (M.ligne(s)) M.ecrire(CLEO, s, c, 'Texte ' + s + c);
  M.passer(11);
  const n = Number(/^(\d+) propositions/.exec(M.pour(ADMIN)[0].sujet)[1]);
  test('défaut 1 : toutes les propositions sont dans l’e-mail, même au-delà de six', n >= 7 && (M.pour(ADMIN)[0].corps.match(/^Texte /gm) || []).length === n, n);

  M.vider();
  const q = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Décidée tout de suite.'); M.appel(ADMIN, 'decider', { id: q.id, decision: 'refuser' }); M.passer(11);
  test('défaut 4 : une proposition déjà décidée n’est plus annoncée « à valider »', M.pour(ADMIN).length === 0 && M.pour(LOU).length === 0, M.mails.map(m => [m.a, m.sujet]));
  test('refus : un message court à la personne qui a proposé', M.pour(CLEO).length === 1 && M.pour(CLEO)[0].sujet === 'Proposition non retenue · ACCESSOIRES, GARAGE' && /Ta proposition pour ACCESSOIRES\nDécidée tout de suite\.\nTexte actuel\n.+/.test(M.pour(CLEO)[0].corps) && M.pour(CLEO)[0].corps.includes('Décidé par Ada · séq. 1'), M.pour(CLEO)[0] && M.pour(CLEO)[0].corps);
  test('refus : le texte actuel est celui du dépouillement', M.pour(CLEO)[0].corps.includes('Texte actuel\n' + M.ligne('1').ACCESSOIRES));
}
// ---------- changements ----------
{
  const M = monde(); M.suivre(CLEO, ['GARAGE']); M.suivre(SAM, ['GARAGE']); M.vider();
  const p = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau.'); M.appel(ADMIN, 'decider', { id: p.id, decision: 'valider' }); M.passer(11);
  test('validée : plus d’e-mail à la personne qui a proposé', M.pour(CLEO).length === 0, M.pour(CLEO));
  test('validée : un changement pour qui suit le décor, au nom de la personne qui a proposé', M.pour(SAM).length === 1 && M.pour(SAM)[0].sujet === 'GARAGE : 1 changement' && /ACCESSOIRES\nSeau\.\nAvant : .+\nCleo · séq\. 1/.test(M.pour(SAM)[0].corps), M.pour(SAM)[0]);
  test('changement : bouton vers la page du décor', new RegExp('Voir le décor : https://exemple\\.test/app/#decor-[a-z-]*garage\n').test(M.pour(SAM)[0].corps), M.pour(SAM)[0].corps);
  test('changement : le chef déco les reçoit tous', M.pour(LOU).length === 1);
  test('changement : pas à l’administratrice qui a validé', M.pour(ADMIN).length === 0);

  M.vider();
  const c = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau et pelle.'); M.appel(ADMIN, 'decider', { id: c.id, decision: 'valider', texte: 'Seau, pelle neuve.' }); M.passer(11);
  test('défaut 3 : une proposition corrigée le dit, à son auteur aussi', M.pour(CLEO).length === 1 && /Seau, pelle neuve\.\nAvant : Seau\.\nCleo, corrigé par Ada · séq\. 1/.test(M.pour(CLEO)[0].corps) && /corrigé par Ada/.test(M.pour(SAM)[0].corps), M.pour(CLEO)[0] && M.pour(CLEO)[0].corps);

  M.vider();
  const T = M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === '1');
  M.appel(SAM, 'ficheDecor', { decor: 'GARAGE', lieu: T.LIEU || 'LYON', champs: { parking: 'Cour, 2 places' } }); M.ecrire(ADMIN, '1', 'NOTES', 'Un.'); M.ecrire(ADMIN, '1', 'NOTES', 'Deux.'); M.passer(11);
  test('défaut 2 : la fiche d’un décor suivi prévient ; la même case changée deux fois compte une fois', M.pour(CLEO).length === 1 && M.pour(CLEO)[0].sujet === 'GARAGE : 2 changements' && /FICHE DÉCOR, PARKING\nCour, 2 places\nAvant : .+\nSam/.test(M.pour(CLEO)[0].corps) && /NOTES\nDeux\./.test(M.pour(CLEO)[0].corps) && !/Un\./.test(M.pour(CLEO)[0].corps), M.pour(CLEO)[0]);
  test('ses propres changements ne reviennent pas', M.pour(SAM).length === 1 && !/PARKING/.test(M.pour(SAM)[0].corps) && M.pour(SAM)[0].sujet === 'GARAGE : 1 changement', M.pour(SAM)[0]);

  M.vider(); M.ecrire(ADMIN, '3', 'NOTES', 'Trottoir.'); M.passer(11);
  test('décor non suivi : rien, sauf pour « Toutes les nouveautés »', M.pour(CLEO).length === 0 && M.pour(LOU).length === 1);
  M.appel(CLEO, 'mesEmails', { alertes: 'aucune' }); M.vider(); M.ecrire(ADMIN, '1', 'NOTES', 'Trois.'); M.passer(11);
  test('« Aucune » : rien', M.pour(CLEO).length === 0 && M.pour(SAM).length === 1);
}
// ---------- questions ----------
{
  const M = monde(); M.suivre(CLEO, []); M.suivre(SAM, ['GARAGE']); M.vider();
  const q = M.appel(CLEO, 'poserQuestion', { seq: '1', question: 'Le seau est-il vu ?', pour: ['MES'] }); M.passer(11);
  const s = M.pour(SAM)[0];
  test('question : objet, titre, bouton Répondre vers la séquence', s && s.sujet === 'Question · GARAGE, séq. 1' && /^Question pour la MES\n\n« Le seau est-il vu \? »\nGARAGE\nCleo · séq\. 1\n/.test(s.corps) && /Répondre : .*#seq-1\n/.test(s.corps) && s.corps.includes('parce que tu suis GARAGE.'), [M.journalExec.slice(-4), M.file(), M.mails.map(m => [m.a, m.corps])]);
  M.vider(); M.appel(ADMIN, 'repondreQuestion', { id: q.id, reponse: 'Oui.', avant: '' }); M.passer(11);
  const c = M.pour(CLEO)[0];
  test('réponse : à la personne qui a demandé, avec sa question', c && c.sujet === 'Réponse · GARAGE, séq. 1' && /^Réponse à ta question\n\nOui\.\nTa question\n« Le seau est-il vu \? »\nGARAGE\nRépondu par Ada · séq\. 1/.test(c.corps), c);
  test('réponse : un changement pour qui suit le décor', M.pour(SAM).length === 1 && /RÉPONSE À UNE QUESTION\nOui\./.test(M.pour(SAM)[0].corps));
  const q2 = M.appel(SAM, 'poserQuestion', { seq: '1', question: 'Et la pelle ?', pour: ['MES'] }); M.passer(11); M.vider();
  const r = M.appel(CLEO, 'repondreQuestion', { id: q2.id, reponse: 'Oui aussi.', avant: '' }); M.passer(11);
  test('réponse proposée : à valider, avec la question', M.pour(ADMIN)[0].sujet === 'À valider · RÉPONSE À UNE QUESTION : GARAGE, séq. 1' && M.pour(ADMIN)[0].corps.includes('Question : « Et la pelle ? »') && M.pour(SAM).length === 0, M.mails.map(m => [m.a, m.sujet]));
  M.vider(); M.appel(ADMIN, 'decider', { id: r.id, decision: 'valider' }); M.passer(11);
  test('réponse validée : une seule nouvelle, au nom de la personne qui a répondu', M.pour(SAM).length === 1 && /Répondu par Cleo/.test(M.pour(SAM)[0].corps) && M.pour(CLEO).length === 0, M.mails.map(m => [m.a, m.sujet]));
}
// ---------- accès, invitation, notes, tableau ----------
{
  const M = monde(), NINA = 'nina@test.fr';
  M.appel(NINA, 'demanderAcces', { message: 'Je suis ensemblière.' }); M.passer(11);
  test('demande d’accès : administrateurs seulement, pas le chef déco', M.mails.length === 1 && M.mails[0].a === ADMIN && M.mails[0].sujet === 'Demande d’accès : nina@test.fr' && /Accepter ou refuser : .*#personnes/.test(M.mails[0].corps) && M.mails[0].corps.includes('« Je suis ensemblière. »'), M.mails);
  M.vider(); let r = M.appel(ADMIN, 'refuserAcces', { email: NINA });
  test('accès refusé : la personne est prévenue tout de suite', r.ok && r.message === 'envoyée' && M.mails.length === 1 && M.mails[0].a === NINA && M.mails[0].sujet === 'Ta demande d’accès au dépouillement de SÉRIE TEST' && !/Régler/.test(M.mails[0].corps), M.mails);
  M.vider(); r = M.appel(ADMIN, 'ajouterPersonne', { email: NINA, role: 'contributeur', nom: 'Nina' });
  test('invitation : textes du canevas', r.invitation === 'envoyée' && M.mails[0].sujet === 'Ada t’invite au dépouillement déco de SÉRIE TEST' && /^Bienvenue Nina\n/.test(M.mails[0].corps) && M.mails[0].corps.includes('parce qu’Ada t’a ouvert l’accès.') && M.mails[0].corps.includes('Connecte-toi avec ce compte Google\nnina@test.fr'), M.mails[0]);
  M.vider(); M.appel(ADMIN, 'modifierPersonne', { email: SAM, role: 'contributeur', reperage: true });
  M.appel(SAM, 'envoyerNote', { cleNote: 'note-0001', lieu: 'LYON', decor: 'GARAGE', jour: '2026-12-26', texte: 'Moquette à changer.' }); M.passer(11);
  test('note de repérage : à ranger, administrateurs seulement', M.mails.length === 1 && M.mails[0].a === ADMIN && M.mails[0].sujet === 'Note de repérage · GARAGE : Moquette à changer.' && /Ranger la note : .*#aranger/.test(M.mails[0].corps), M.mails);
  M.vider(); r = M.appel(CLEO, 'envoyerTableau', { fichier: 'Accessoires.xlsx', onglet: 'A', titres: 0, grille: [['SEQ', 'X'], ['1', 'a']] }); M.passer(11);
  test('tableau à importer', r.ok && M.mails.length === 1 && M.mails[0].sujet === 'Tableau à importer : Accessoires.xlsx' && M.mails[0].corps.includes('Cleo a envoyé un tableau. Relie ses colonnes, puis choisis ce que tu importes.'), [r, M.mails]);
}
// ---------- récap ----------
{
  const M = monde({ heure: 18 }); M.suivre(SAM, ['RUE']); M.vider();
  M.ecrire(ADMIN, '1', 'NOTES', 'Un.'); M.ecrire(ADMIN, '1', 'NOTES', 'Deux.'); M.ecrire(ADMIN, '3', 'NOTES', 'Trottoir.');
  M.appel(CLEO, 'poserQuestion', { seq: '3', question: 'Quelle rue ?', pour: ['MES', 'DECO'] });
  M.ecrire(ADMIN, '1', 'GRAPHISME', 'Annulé.'); const j = M.appel(ADMIN, 'journal').journal[0]; M.appel(ADMIN, 'annuler', { n: j.n, id: j.id, seqColonne: SC });
  M.passer(60); M.vider(); M.avancer(12 * H); M.lancer('recapQuotidien');
  const c = M.pour(CLEO)[0], s = M.pour(SAM)[0];
  test('récap à 7 h, tout le monde inscrit au départ', M.mails.length === 4, M.mails.map(m => m.a));
  test('récap : objet et date en toutes lettres', c && /^Récap du (1er|\d+) [a-zéû]+ : GARAGE, RUE$/.test(c.sujet), c && c.sujet);
  test('récap : une case changée deux fois une seule fois, une écriture annulée absente', /NOTES\n\s*Deux\./.test(c.corps) && !/Un\.\n/.test(c.corps) && !/Annulé/.test(c.corps), c.corps);
  test('récap : la question avec son destinataire', c.corps.includes('QUESTION POUR LA MES ET LA DÉCO\n« Quelle rue ? »\nCleo · séq. 3'), c.corps);
  test('récap : seulement les décors suivis', s.sujet.endsWith(' : RUE') && !/Deux/.test(s.corps) && s.corps.includes('chaque jour à 7 h, pour les décors que tu suis.'), s.corps);
  test('récap sans décor coché : tous les décors, et invitation à choisir', c.corps.includes('pour tous les décors. Coche tes décors'), c.corps.slice(-300));
  M.vider(); M.lancer('recapQuotidien'); M.avancer(25 * H); M.vider(); M.lancer('recapQuotidien');
  test('récap : rien de neuf, rien d’envoyé', M.mails.length === 0);
}
{ // gros récap
  const M = monde(); for (let i = 0; i < 25; i++) M.ecrire(ADMIN, '1', ['NOTES', 'GRAPHISME', 'MEUBLAGE', 'ACCESSOIRES'][i % 4], 'T' + i);
  const T = M.onglets.JOURNAL; const mod = T.objets()[0];
  for (let i = 0; i < 40; i++) M.executer(c => c.ecrireJournal_({ EMAIL: ADMIN, ACTION: 'modification directe', ONGLET: 'DEPOUILLEMENT', COLONNE: 'COL ' + i, AVANT: '', APRES: 'x', SEQUENCE: '1' }));
  M.passer(60); M.vider(); M.executer(c => c.recapQuotidien(7));
  test('récap : dix lignes par décor, le reste compté', /Et 34 autres changements sur ce décor\./.test(M.pour(CLEO)[0].corps) && M.pour(CLEO)[0].html.length < 90000, M.pour(CLEO)[0].corps.slice(-400));
}
// ---------- limite de Google ----------
{
  const M = monde({ google: { quotaMails: 100 } }); M.suivre(SAM, ['GARAGE']); M.vider();
  M.mailsAujourdhui = 90;   // il reste 10, la réserve est plus grande
  const p = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau.'); M.ecrire(ADMIN, '1', 'NOTES', 'Un.'); M.passer(11);
  test('près de la limite : « à valider » part, les changements attendent le récap', M.pour(ADMIN).length === 1 && M.pour(SAM).length === 0 && M.pour(LOU).length === 0, M.mails.map(m => [m.a, m.sujet]));
  M.mailsAujourdhui = 100; M.vider();
  M.ecrire(CLEO, '3', 'ACCESSOIRES', 'Parasol.'); M.passer(11);
  test('défaut 5 : limite atteinte, « à valider » gardé', M.mails.length === 0 && M.file() > 0);
  M.mailsAujourdhui = 0; M.passer(61);
  test('… puis envoyé dès que possible', M.pour(ADMIN).length === 1 && /RUE/.test(M.pour(ADMIN)[0].sujet) && M.pour(LOU).length === 1, M.mails.map(m => [m.a, m.sujet]));
  test('… et la file est vide', M.file() === 0);
  M.mailsAujourdhui = 100; M.vider(); M.ecrire(CLEO, '3', 'NOTES', 'Jamais.'); for (let i = 0; i < 76; i++) M.passer(61);
  test('… abandonné après 3 jours, et compté', M.mails.length === 0 && M.file() === 0 && Object.keys(M.props).some(k => k.startsWith('MAILS_PERDUS_')));
  M.vider(); M.mailsAujourdhui = 100; M.ecrire(ADMIN, '1', 'NOTES', 'Récap.'); M.executer(c => c.recapQuotidien(7));
  M.mailsAujourdhui = 0; M.avancer(H); M.executer(c => c.recapQuotidien(8));
  test('récap refusé faute de quota : renvoyé l’heure d’après, une seule fois', M.mails.length === 4 && (M.executer(c => c.recapQuotidien(9)), M.mails.length === 4), M.mails.length);
}
// ---------- réglages ----------
{
  const M = monde();
  const e = q => M.appel(q, 'mesEmails').emails;
  test('au départ : récap à 7 h pour tous ; toutes les nouveautés pour administrateur et chef déco', [ADMIN, CLEO, LOU].every(q => e(q).recap && e(q).heure === 7) && e(ADMIN).alertes === 'toutes' && e(LOU).alertes === 'toutes' && e(LOU).chef && e(CLEO).alertes === 'concerne' && !e(CLEO).chef);
  M.appel(CLEO, 'mesEmails', { heure: 8 });
  test('une heure choisie est gardée', e(CLEO).heure === 8);
  let r = M.appel(ADMIN, 'modifierPersonne', { email: LOU, role: 'contributeur', chef: false });
  test('chef déco : décoché, noté au journal', !r.personnes.find(p => p.email === LOU).chef && M.appel(ADMIN, 'journal').journal[0].action === 'chef déco modifié');
  test('chef déco : coché par un administrateur seulement', !M.appel(CLEO, 'modifierPersonne', { email: CLEO, role: 'contributeur', chef: true }).ok);
  r = M.appel(CLEO, 'commenterProposition', { id: 'x', texte: 'y' });
  test('commentaire et motif retirés', r.code === 'ACTION_INCONNUE');
  r = M.appel(CLEO, 'reglerMenu', { questions: true });
  test('onglet Questions : réglé par un administrateur seulement', !r.ok);
  r = M.appel(ADMIN, 'reglerMenu', { questions: true });
  test('onglet Questions : écrit dans PARAMETRES, pour tout le monde', r.ok && r.parametres.some(l => l[0] === 'ONGLET QUESTIONS' && l[1] === 'OUI'), r);
  M.appel(ADMIN, 'reglerMenu', { questions: false });
  test('… et retiré, sur la même ligne', M.onglets.PARAMETRES.txt().filter(l => l[0] === 'ONGLET QUESTIONS').map(l => l[1]).join() === 'NON');
}
// ---------- chiffrement ----------
{
  const M = monde({ sansAuto: true });
  M.executer(c => {
    const u = b => Buffer.from(b).toString('base64url');
    const prive = c.b64u_('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), pub = c.octetsPoint_(c.multiplier_(c.grand_(prive), c.P256_().G));
    test('RFC 8291 : clé publique de l’exemple', u(pub) === 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    test('RFC 8291 : message chiffré de l’exemple', u(c.chiffrer_(c.octetsUtf8_('When I grow up, I want to be a watermelon'), { auth: 'BTBZMqHH6r4Tts7J_aSIgg', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4' }, { cles: { prive, pub }, sel: c.b64u_('DGv6ra1nlYgDCS1FRnbzlw') }))
      === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
    let sign = true, gcm = true;
    for (let i = 0; i < 12; i++) {
      const k = c.paireCles_(), jwk = { kty: 'EC', crv: 'P-256', x: u(k.pub.slice(1, 33)), y: u(k.pub.slice(33)) }, m = c.octetsUtf8_('message é ' + i);
      sign = sign && crypto.verify('sha256', Buffer.from(m), { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(c.signerES256_(m, k.prive)));
      for (const n of [0, 1, 15, 16, 17, 300]) { const cle = crypto.randomBytes(16), iv = crypto.randomBytes(12), p = crypto.randomBytes(n), g = crypto.createCipheriv('aes-128-gcm', cle, iv); gcm = gcm && u(c.aesGcm_([...cle], [...iv], [...p])) === u(Buffer.concat([g.update(p), g.final(), g.getAuthTag()])); }
    }
    test('signatures ES256 vérifiées par Node', sign);
    test('AES-128-GCM : mêmes octets que Node, toutes les tailles', gcm);
    let refuse = false; try { c.pointDe_([4].concat(Array(64).fill(1))); } catch (e) { refuse = true; }
    test('clé publique hors de la courbe refusée', refuse);
  });
}
// ---------- notifications ----------
{
  const M = monde(); M.suivre(SAM, ['GARAGE', 'RUE']); M.vider();
  const essai = M.appareil('refus');
  let r = M.appel(CLEO, 'notifications', { quoi: 'abonner', abonnement: essai.abonnement, nom: 'x' });
  test('au départ : réservées au propriétaire', !r.ok && M.appel(CLEO, 'projet').notifs === null && M.appel(ADMIN, 'projet').notifs.proprietaire === true && !M.appel(CLEO, 'notifications', { quoi: 'ouvrir', ouvertes: true }).ok);
  const a = M.abonner(ADMIN, 'iPhone d’Ada');
  test('abonnement : clé publique rendue, appareil listé, la clé privée ne sort pas', a.rep.ok && a.rep.notifs.appareils.length === 1 && Buffer.from(a.rep.clePublique, 'base64url').length === 65 && !JSON.stringify(a.rep).includes(JSON.parse(M.props.PUSH_CLES).prive), a.rep);
  r = M.appel(ADMIN, 'notifications', { quoi: 'essai' });
  test('essai : reçu et déchiffré par l’appareil', r.ok && r.essais[0].ok && a.recus[0].titre === 'Essai réussi', [r, a.recus]);
  test('signature : adresse du serveur, moins de 24 h, adresse de l’app et pas celle d’une personne', a.vapid.aud === 'https://web.push.apple.com' && a.vapid.exp - M.maintenant() / 1000 < 86400 && a.vapid.sub === 'https://exemple.test/app/', a.vapid);
  const j = a.jeton; M.avancer(H); M.appel(ADMIN, 'notifications', { quoi: 'essai' });
  test('le même jeton resservi pendant l’heure (Apple refuse d’en changer trop souvent)', a.jeton === j);
  r = M.appel(ADMIN, 'notifications', { quoi: 'abonner', abonnement: { endpoint: 'https://mechant.test/x', keys: essai.abonnement.keys } });
  test('adresse d’un serveur inconnu refusée', !r.ok);
  r = M.appel(ADMIN, 'notifications', { quoi: 'abonner', abonnement: { endpoint: 'https://web.push.apple.com.mechant.test/x', keys: essai.abonnement.keys } });
  test('… même si elle ressemble à celle d’Apple', !r.ok);

  M.vider(); M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau.'); M.passer(11);
  test('à valider : une notification à la place du mail', M.pour(ADMIN).length === 0 && a.recus.length === 1 && a.recus[0].titre === 'À valider · GARAGE' && a.recus[0].hash === 'propositions' && a.recus[0].texte === 'ACCESSOIRES : Seau. (Cleo · séq. 1)' && M.pour(LOU).length === 1, a.recus);
  M.vider(); M.appel('nina@test.fr', 'demanderAcces', {}); M.passer(11);
  test('demande d’accès : toujours par e-mail', M.pour(ADMIN).length === 1 && a.recus.length === 0);

  r = M.appel(ADMIN, 'notifications', { quoi: 'ouvrir', ouvertes: true });
  const s = M.abonner(SAM, 'Android de Sam', 'fcm.googleapis.com');
  test('ouvertes à l’équipe par le propriétaire', r.ok && s.rep.ok && M.appel(CLEO, 'projet').notifs.ouvertes === true);
  M.vider(); M.ecrire(ADMIN, '1', 'NOTES', 'Un.'); M.ecrire(ADMIN, '1', 'MEUBLAGE', 'Établi.'); M.ecrire(ADMIN, '3', 'NOTES', 'Trottoir.'); M.passer(11);
  test('changements : une notification par décor, pas de mail', M.pour(SAM).length === 0 && s.recus.map(x => x.titre).join() === 'GARAGE : 2 changements,RUE : 1 changement' && /^decor-.*garage$/.test(s.recus[0].hash) && s.recus[0].texte === 'NOTES, MEUBLAGE', s.recus);
  M.vider(); M.avancer(8 * H); M.executer(c => c.recapQuotidien(7));
  test('récap : par e-mail même avec les notifications', M.pour(SAM).length === 1);

  // texte refusé par Google : repli
  M.vider(); s.refuseTexte = true; M.ecrire(ADMIN, '1', 'NOTES', 'Deux.'); M.passer(11);
  test('message chiffré refusé : notification sans texte', s.recus.length === 1 && s.recus[0] === null && M.pour(SAM).length === 0);
  s.refuseTexte = false;
  M.vider(); s.statut = 500; M.ecrire(ADMIN, '1', 'NOTES', 'Trois.'); M.passer(11);
  test('serveur en panne : un e-mail à la place, l’appareil est gardé', M.pour(SAM).length === 1 && M.appel(SAM, 'projet').notifs.appareils.length === 1);
  M.vider(); s.statut = 410; M.ecrire(ADMIN, '1', 'NOTES', 'Quatre.'); M.passer(11);
  test('autorisation retirée sur le téléphone : appareil oublié, e-mail', M.pour(SAM).length === 1 && M.appel(SAM, 'projet').notifs.appareils.length === 0);
  const s2 = M.abonner(SAM, 'B'); M.appel(ADMIN, 'retirerPersonne', { email: SAM }); M.vider(); M.ecrire(ADMIN, '1', 'NOTES', 'Cinq.'); M.passer(11);
  test('personne retirée : plus rien, appareil oublié', s2.recus.length === 0 && !Object.values(M.props).some(v => v.includes(SAM) && v.includes('endpoint')));
  r = M.appel(ADMIN, 'notifications', { quoi: 'desabonner', endpoint: a.abonnement.endpoint });
  M.vider(); M.ecrire(CLEO, '3', 'ACCESSOIRES', 'Retour.'); M.passer(11);
  test('désactivées : les e-mails reviennent', r.notifs.appareils.length === 0 && M.pour(ADMIN).length === 1 && a.recus.length === 0);
}
{ // la nuit, et l'équipe refermée
  const M = monde({ heure: 22 }); M.appel(ADMIN, 'notifications', { quoi: 'ouvrir', ouvertes: true }); M.suivre(SAM, ['GARAGE']); M.suivre(CLEO, ['GARAGE'], { recap: false });
  const a = M.abonner(ADMIN, 'A'), s = M.abonner(SAM, 'S'), c = M.abonner(CLEO, 'C'); M.vider();
  M.ecrire(CLEO, '3', 'ACCESSOIRES', 'Parasol.'); M.ecrire(ADMIN, '1', 'NOTES', 'La nuit.'); M.passer(11);
  test('de 21 h à 7 h : aucune notification', !a.recus.length && !s.recus.length && !c.recus.length && !M.pour(ADMIN).length && !M.pour(SAM).length);
  for (let i = 0; i < 100; i++) M.passer(5);
  test('… encore rien à 6 h 30', !a.recus.length && !c.recus.length, new Date(M.maintenant()).toString());
  for (let i = 0; i < 8; i++) M.passer(5);
  test('à 7 h : « à valider » arrive', a.recus.length === 1 && a.recus[0].titre === 'À valider · RUE', a.recus);
  test('à 7 h : les changements sont dans le récap, ou en notification pour qui n’a pas le récap', s.recus.length === 0 && c.recus.length === 1 && c.recus[0].titre === 'GARAGE : 1 changement', [s.recus, c.recus]);
  M.appel(ADMIN, 'notifications', { quoi: 'ouvrir', ouvertes: false }); M.vider(); M.avancer(3 * H); M.ecrire(ADMIN, '1', 'NOTES', 'Fermé.'); M.passer(11);
  test('refermées par le propriétaire : l’équipe repasse aux e-mails', c.recus.length === 0 && M.pour(CLEO).length === 1);
}
{ // sans automatismes : tout de suite, comme avant
  const M = monde({ sansAuto: true }); M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau.');
  test('automatismes pas installés : envoyé tout de suite', M.pour(ADMIN).length === 1);
}
console.log('Version 25 : ' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
