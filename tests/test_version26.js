// Tests de la version 26 : accusé de réception, e-mail de secours, onglet ENVOIS, notes une par une, pastille, dernières alertes, appareils.
// Lancer : node tests/test_version26.js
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
  M.abonner = (qui, nom, v, hote) => { const a = M.appareil(nom, hote); a.rep = M.appel(qui, 'notifications', { quoi: 'abonner', abonnement: a.abonnement, nom, v: v == null ? 26 : v }); return a; };
  M.file = () => Object.keys(M.props).filter(k => k.startsWith('AL_')).length;
  M.vider();
  return M;
}

const accuser = (M, x) => JSON.parse(M.recevoir(JSON.stringify({ action: 'accuse', jeton: x.j })));
const envois = M => M.onglets.ENVOIS.objets(), notifs = (M, q) => M.appel(q, 'projet').notifs;
const note = (M, texte, qui) => M.appel(qui || CLEO, 'envoyerNote', { cleNote: 'note-' + Math.random().toString(36).slice(2, 12), jour: '2026-12-30', decor: 'GARAGE', lieu: '', texte });
const reste = (M, ...d) => Object.keys(M.props).filter(k => d.some(x => k.startsWith(x)));
const reperer = M => { const r = M.appel(ADMIN, 'modifierPersonne', { email: CLEO, role: 'contributeur', nom: 'Cleo', reperage: true }); if (!r.ok) throw new Error(JSON.stringify(r)); };

// ---------- accusé de réception, journal des envois ----------
{
  const M = monde(), tel = M.abonner(ADMIN, 'iPhone'), mac = M.abonner(ADMIN, 'Mac');
  const p = M.ecrire(CLEO, '1', 'ACCESSOIRES', 'Seau.'); M.passer(11);
  test('à valider : sur les deux appareils, avec un jeton chacun, le nombre, en priorité haute', tel.recus.length === 1 && mac.recus.length === 1 && tel.recus[0].j !== mac.recus[0].j && tel.recus[0].n === 1 && tel.urgences.pop() === 'high', tel.recus);
  let l = envois(M);
  test('ENVOIS : une ligne par appareil, avec la réponse', l.length === 3 && l[2].PAR === 'e-mail' && l[2].POUR === LOU && l[0].PAR === 'iPhone' && l[0].REPONSE === 'acceptée' && l[0].POUR === ADMIN && l[0].ALERTE === 'À valider · GARAGE' && !l[0]['RECU LE'], l);
  test('ENVOIS : les jetons n’y sont pas', !JSON.stringify(l).includes(tel.recus[0].j) && !JSON.stringify(l).includes(mac.recus[0].j));
  test('accusé : accepté sans connexion ; un jeton inventé ne fait rien', accuser(M, tel.recus[0]).ok && !accuser(M, { j: 'a'.repeat(36) }).ok && !accuser(M, { j: 'PUSH_CLES' }).ok && !accuser(M, {}).ok);
  const e = notifs(M, ADMIN).appareils;
  test('état par appareil : reçu par le téléphone, pas par le Mac', e[0].recu >= e[0].envoye && e[0].envoye > 0 && e[1].recu === 0 && e[1].envoye > 0 && e[0].v === 26, e);
  M.passer(5); M.passer(5); M.passer(5); M.passer(5);
  test('un seul appareil qui confirme suffit : pas d’e-mail', M.pour(ADMIN).length === 0, M.mails);
  l = envois(M); test('ENVOIS : l’heure de réception, seulement pour le téléphone', !!l[0]['RECU LE'] && !l[1]['RECU LE'], l);
  accuser(M, mac.recus[0]); M.passer(5);
  test('confirmation en retard : notée aussi', !!envois(M)[1]['RECU LE'] && !reste(M, 'SU_').length);
  M.passer(14 * 60); test('rien ne s’accumule dans les propriétés', !reste(M, 'RX_', 'SU_').length, Object.keys(M.props));

  M.vider(); M.ecrire(CLEO, '3', 'ACCESSOIRES', 'Parasol.'); M.avancer(6 * H); M.passer(11); const nuit = tel.recus.length; if (!nuit) M.passer(60 * 12);
  M.passer(10); test('pas confirmée : rien avant 15 minutes', M.pour(ADMIN).length === 0 && tel.recus.length === 1);
  M.passer(6);
  const s = M.pour(ADMIN)[0];
  test('aucun appareil ne confirme : le même e-mail, qui dit pourquoi', M.pour(ADMIN).length === 1 && s.sujet === 'À valider · ACCESSOIRES : RUE, séq. 3' && s.corps.includes('Parasol.') && s.corps.includes('aucun de tes appareils n’a confirmé la notification'), s);
  M.passer(5); M.passer(5); test('e-mail de secours : une seule fois, noté dans ENVOIS', M.pour(ADMIN).length === 1 && envois(M).filter(x => x.PAR === 'e-mail de secours' && x.REPONSE === 'envoyé').length === 1);

  M.vider(); const q = M.ecrire(CLEO, '1', 'MEUBLAGE', 'Banc.'); M.passer(11); M.appel(ADMIN, 'decider', { id: q.id, decision: 'valider' }); M.passer(16);
  test('déjà décidée : pas d’e-mail de secours', tel.recus.length === 1 && M.pour(ADMIN).length === 0, [tel.recus, M.mails]);
}
// ---------- toutes les alertes ; app pas encore rouverte ; nuit ; quota ; e-mail trop long ----------
{
  const M = monde(); M.appel(ADMIN, 'notifications', { quoi: 'ouvrir', ouvertes: true }); M.suivre(SAM, ['GARAGE', 'RUE']); M.vider();
  const s = M.abonner(SAM, 'Sam'), vieux = M.abonner(CLEO, 'Cleo', 0); M.suivre(CLEO, ['GARAGE']);
  M.ecrire(ADMIN, '1', 'NOTES', 'Ouvert.'); M.ecrire(ADMIN, '3', 'NOTES', 'Fermée.'); M.passer(11);
  test('changement de décor : priorité normale, un numéro par notification', s.recus.map(x => x.n).join() === '1,2' && s.urgences.every(u => u === 'normal'), s.recus);
  accuser(M, s.recus[0]); M.passer(16);
  test('un changement pas confirmé part aussi par e-mail', M.pour(SAM).length === 1, M.mails);
  test('app pas encore rouverte en version 26 : ni jeton, ni e-mail en double', vieux.recus.length === 1 && !vieux.recus[0].j && M.pour(CLEO).length === 0, vieux.recus);
  M.vider(); M.o.quotaMails = 0; M.ecrire(ADMIN, '1', 'NOTES', 'Ouvert le soir.'); M.passer(11); M.passer(16); const avant = M.pour(SAM).length; M.o.quotaMails = 1000; M.passer(5);
  test('limite d’e-mails atteinte : réessayé au passage suivant', avant === 0 && M.pour(SAM).length === 1, M.mails);
}
{
  const M = monde({ heure: 20 }), a = M.abonner(ADMIN, 'iPhone'); M.avancer(45 * MIN); M.ecrire(CLEO, '1', 'NOTES', 'Soir.'); M.passer(11);
  M.passer(20); M.passer(60); test('la nuit : l’e-mail de secours attend', a.recus.length === 1 && M.pour(ADMIN).length === 0, M.mails);
  M.passer(9 * 60 - 10); test('… et part à 7 h', M.pour(ADMIN).filter(m => /À valider/.test(m.sujet)).length === 1, [new Date(M.maintenant()).toString(), M.mails.map(m => m.sujet)]);
}
{
  const M = monde(), a = M.abonner(ADMIN, 'iPhone'), long = 'É'.repeat(400);
  for (const s of ['1', '2', '3', '5', '201', '203']) for (const c of ['NOTES', 'GRAPHISME', 'MEUBLAGE']) if (M.ligne(s)) M.ecrire(CLEO, s, c, long + s + c);
  M.passer(11); const plus = Math.max(...Object.values(M.props).map(v => Buffer.byteLength(v))); M.passer(16);
  test('longue alerte : tient dans une propriété (9 Ko), l’e-mail renvoie à l’app pour la suite', a.recus.length === 1 && plus < 9000 && M.pour(ADMIN).length === 1 && M.pour(ADMIN)[0].corps.includes('La suite est dans l’app.'), [plus, M.pour(ADMIN).length]);
}
// ---------- notes de repérage ----------
{
  const M = monde(), a = M.abonner(ADMIN, 'iPhone'); reperer(M); M.vider();
  M.ecrire(CLEO, '1', 'NOTES', 'Autre chose.'); const r = note(M, 'Première.'); note(M, 'Deuxième.'); note(M, 'Troisième.'); M.passer(5);
  test('notes : une par une, au premier passage (5 minutes au plus)', r.ok && a.recus.length === 3 && a.recus.every(x => /^Note de repérage à ranger/.test(x.titre)) && /Première\.$/.test(a.recus[0].texte), [r, a.recus]);
  test('notes : aucune ne remplace la précédente, priorité haute, pastille 1, 2, 3', new Set(a.recus.map(x => x.tag)).size === 3 && a.urgences.slice(-3).join() === 'high,high,high' && a.recus.map(x => x.n).join() === '1,2,3', a.recus);
  M.passer(6); test('le reste garde son délai de 10 minutes', a.recus.length === 4 && /À valider/.test(a.recus[3].titre), a.recus);
}
{
  const M = monde(); reperer(M); M.vider(); note(M, 'Un.'); note(M, 'Deux.'); M.passer(5);
  test('notes par e-mail (personne sans notifications) : celles du même passage ensemble', M.pour(ADMIN).length === 1 && /Un\.[^]*Deux\./.test(M.pour(ADMIN)[0].corps), M.mails.map(m => m.sujet));
}
// ---------- dernières alertes, pastille ----------
{
  const M = monde(), a = M.abonner(ADMIN, 'iPhone'); reperer(M); M.vider(); note(M, 'Un.'); note(M, 'Deux.'); M.passer(5); accuser(M, a.recus[0]); M.passer(5);
  test('non lues : deux', notifs(M, ADMIN).nonLues === 2);
  const r = M.appel(ADMIN, 'notifications', { quoi: 'vu' }); test('app ouverte : le compte repart de zéro', r.ok && r.notifs.nonLues === 0 && r.notifs.vu > 0);
  note(M, 'Trois.'); M.passer(5); test('… et la suivante est numérotée 1', a.recus[2].n === 1);
  M.appel(ADMIN, 'notifications', { quoi: 'essai' });
  const l = M.appel(ADMIN, 'notifications', { quoi: 'alertes' }).alertes;
  test('dernières alertes : la plus récente d’abord, avec sa page et ses envois, sans les essais', l.length === 3 && /Trois/.test(l[0].texte) && l[0].hash === 'aranger' && l[2].envois[0].recu && l[0].envois[0].par === 'iPhone' && !l[0].envois[0].recu, l);
  test('dernières alertes : seulement les siennes', M.appel(CLEO, 'notifications', { quoi: 'alertes' }).alertes.length === 0);
  const F = M.onglets.ENVOIS, bas = F.v.length; for (let i = 0; i < 1850; i++) F.v.push(F.v[1].slice()); F.maxR = F.v.length; note(M, 'Quatre.'); M.passer(5);
  test('ENVOIS reste court : les plus anciennes lignes sont retirées', F.dernR() === 1501 && /Quatre/.test(F.txt()[1500].join()), [bas, F.v.length]);
}
// ---------- appareils ----------
{
  const M = monde(), a = M.abonner(ADMIN, 'Mac');
  M.appel(ADMIN, 'notifications', { quoi: 'essai' }); const j = a.recus[0]; test('essai : confirmé lui aussi', accuser(M, j).ok && notifs(M, ADMIN).appareils[0].recu > 0);
  const b = M.appareil('Mac2'), r = M.appel(ADMIN, 'notifications', { quoi: 'abonner', abonnement: b.abonnement, nom: 'Mac', v: 26, remplace: a.rep.appareil });
  test('retour sur son compte : l’ancienne adresse du même appareil disparaît', r.ok && r.notifs.appareils.length === 1 && r.notifs.appareils[0].id === r.appareil, r.notifs);
  test('appareil oublié : ses dates partent avec lui', !reste(M, 'EE_', 'ER_').length, Object.keys(M.props));
  M.vider(); b.statut = 403; M.ecrire(CLEO, '1', 'NOTES', 'Refusé.'); M.passer(11);
  test('refusée partout : l’e-mail part tout de suite, la réponse est notée, l’appareil est signalé', M.pour(ADMIN).length === 1 && envois(M).some(x => /^refusée : 403/.test(x.REPONSE)) && notifs(M, ADMIN).appareils[0].refus === 403 && !reste(M, 'SU_').length, envois(M));
  const l = M.appel(ADMIN, 'notifications', { quoi: 'alertes' }).alertes; test('… sur une seule ligne dans « Dernières alertes »', l.length === 1 && l[0].envois.length === 2, l);
}
console.log('\n' + ok + ' / ' + (ok + ko) + ' tests réussis (suivi des notifications)');
process.exit(ko ? 1 : 0);
