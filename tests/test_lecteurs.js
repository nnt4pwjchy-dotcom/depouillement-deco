// Tests des lecteurs (version 18) : numéros de séquence, colonnes du tableau, feuilles de service (FDS), plans de travail (PDT) ;
// et de la comparaison de deux versions aux numéros décalés (version 19).
// Lancer : node tests/test_lecteurs.js
// Tout est inventé : tests/fixtures/fds-test.pdf, pdt-3.0.pdf et pdt-3.1.pdf, plus des lignes écrites ici.
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const P = require(path.join(R, 'src/parser.js')), F = require(path.join(R, 'src/fds.js')), T = require(path.join(R, 'src/pdt.js')), N = require(path.join(R, 'src/numeros.js'));
const pdfjs = require(path.join(R, 'src/vendor/pdf.min.js'));
pdfjs.GlobalWorkerOptions.workerSrc = path.join(R, 'src/vendor/pdf.worker.min.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)));
}
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lire = f => P.pdfToLines(pdfjs, new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', f))), null, { morceaux: true });
// une ligne de PDF inventée : ligne(y, [x, texte], [x, texte]…)
const ligne = (y, ...c) => ({ page: 1, x: c[0][0], y, h: 10, text: c.map(x => x[1]).join(' '), parts: c.map(x => ({ x: x[0], fin: x[0] + x[1].length * 5, s: x[1] })) });

// ---------- numéros de séquence ----------
{
  const lu = t => P.numeros(t);
  test('numéros lus en entier : « 4 B », « 311 BIS », « 431ABC », « 12-13 », « 347pel »', egal(lu('4 B, 311 BIS / 431ABC + 12-13 et 347pel'), ['4 B', '311 BIS', '431ABC', '12-13', '347pel']), lu('4 B, 311 BIS / 431ABC + 12-13 et 347pel'));
  test('numéros : liste avec espaces, « Séq. » et « N° » devant', egal(lu('Séq. 59B 60 B N°61'), ['59B', '60 B', '61']), lu('Séq. 59B 60 B N°61'));
  test('numéros : une heure n’est pas une séquence', egal(lu('PAT 09:30, séq. 12'), ['12']), lu('PAT 09:30, séq. 12'));
  test('même numéro écrit autrement : « 4 b » = « 4B », « 12.0 » = « 12 », « 311 bis » = « 311BIS »', P.normId('4 b') === '4B' && P.normId('12.0') === '12' && P.normId('311 bis') === '311BIS');
  test('« 12-13 » et « 12.5 » restent entiers, « 12- » est 12', P.normId('12-13') === '12-13' && P.normId('12.5') === '12.5' && P.normId('12-') === '12', [P.normId('12-13'), P.normId('12.5'), P.normId('12-')]);
  test('ordre des numéros : 12, 12A, 12B, 12BIS, 12TER, 13', egal(['13', '12TER', '12B', '12BIS', '12', '12A'].sort(P.cmpId), ['12', '12A', '12B', '12BIS', '12TER', '13']), ['13', '12TER', '12B', '12BIS', '12', '12A'].sort(P.cmpId));
}

// ---------- colonnes du tableau ----------
{
  const dep = (...lignes) => P.parseSheetGrid({ onglet: 'DEPOUILLEMENT', valeurs: lignes, fonds: {} });
  const role = (d, r) => (d.columns.find(c => c.key === d.roles[r]) || {}).name;
  let d = dep(['N° DE PLAN', 'SCÈNE DE CRIME', 'SEQUENCE', 'ACTION DÉCO', 'EFFET', 'DECOR', 'ACTION'], ['9', 'oui', '1', 'Repeindre', 'INT JOUR', 'GARAGE', 'LEA répare']);
  test('colonnes : le titre exact l’emporte sur « N° DE PLAN », « SCÈNE DE CRIME » et « ACTION DÉCO » placés avant', role(d, 'seq') === 'SEQUENCE' && role(d, 'action') === 'ACTION' && d.rows[0].id === '1', [role(d, 'seq'), role(d, 'action')]);
  d = dep(['SEQUENCE', 'EFFET', 'DECOR', '', 'NOTES'], ['1', 'INT JOUR', 'GARAGE', 'texte perdu', 'n'], ['2', 'INT JOUR', 'GARAGE', '', '']);
  test('colonnes : un texte dans une colonne sans titre est compté pour être signalé', egal(d.sansTitre, [{ idx: 3, n: 1 }]), d.sansTitre);
  d = dep(['SEQUENCE', 'EFFET', 'DECOR'], ['1', 'INT JOUR', 'GARAGE'], ['1', 'INT NUIT', 'GARAGE']);
  test('numéro en double : les deux lignes restent, distinctes', egal(d.rows.map(r => r.id), ['1', '1~2']), d.rows.map(r => r.id));
}

// ---------- numéros décalés ----------
{
  // une histoire inventée : numéro, décor, action
  const HISTOIRE = [['1', 'GARAGE', 'LEA répare la moto rouge pendant que SAM fait le guet'], ['2', 'BAR DU PORT', 'SAM commande un café et cherche son briquet'],
    ['3', 'RUE DES LILAS', 'Une camionnette blanche suit LEA jusqu’au carrefour'], ['4', 'APPARTEMENT LEA', 'LEA cache une enveloppe derrière le radiateur'],
    ['5', 'COMMISSARIAT', 'SAM interroge un témoin qui refuse de parler'], ['6', 'PARKING SOUTERRAIN', 'Échange de mallettes, les phares s’éteignent'],
    ['7', 'APPARTEMENT LEA', 'La porte est fracturée, l’enveloppe a disparu'], ['8', 'QUAI DE GARE', 'LEA monte dans le dernier train avec un chien']];
  const suite = L => L.map(x => ({ num: P.normId(x[0]), lieu: x[1], texte: x[2] }));
  // le scénario raconte la même chose avec d'autres mots autour
  const scenario = L => suite(L.map(x => [x[0], x[1], x[2] + '. Un long silence. On entend la pluie contre les vitres.']));
  const decalees = (T, R) => N.comparer(T, R).map((x, i) => (x.decale ? T[i].num + '→' + (x.j < 0 ? '?' : R[x.j].num) : '')).filter(Boolean);
  const T = suite(HISTOIRE);
  test('numéros décalés : mêmes numéros partout, rien à signaler', egal(decalees(T, scenario(HISTOIRE)), []), decalees(T, scenario(HISTOIRE)));
  const ajout = HISTOIRE.slice(0, 2).concat([['3', 'HÔPITAL', 'Un médecin range des radios dans une armoire']], HISTOIRE.slice(2).map(x => [String(+x[0] + 1), x[1], x[2]]));
  test('numéros décalés : une séquence ajoutée dans le scénario décale toutes les suivantes, une par une', egal(decalees(T, scenario(ajout)), ['3→4', '4→5', '5→6', '6→7', '7→8', '8→9']), decalees(T, scenario(ajout)));
  test('numéros décalés : la séquence du scénario absente du tableau n’est donnée à aucune ligne', !N.comparer(T, scenario(ajout)).some(x => x.j === 2));
  const morceaux = suite([...HISTOIRE.slice(0, 4), ['4 A', 'APPARTEMENT LEA', 'LEA cherche une cachette'], ['4 B', 'APPARTEMENT LEA - CUISINE', 'LEA fait couler de l’eau'], ...HISTOIRE.slice(4)]);
  test('numéros décalés : 4, 4 A et 4 B dans le tableau pour la séquence 4 du scénario, rien à signaler', egal(decalees(morceaux, scenario(HISTOIRE)), []), decalees(morceaux, scenario(HISTOIRE)));
  const reecrite = HISTOIRE.map(x => (x[0] === '5' ? ['5', 'CAFÉ DE LA PLACE', 'Une serveuse retrouve un gant noir sous la banquette'] : x));
  test('numéros décalés : une séquence réécrite qui garde son numéro et sa place n’est pas signalée', egal(decalees(T, scenario(reecrite)), []), decalees(T, scenario(reecrite)));
  const retiree = HISTOIRE.filter(x => x[0] !== '4').map(x => (+x[0] > 4 ? [String(+x[0] - 1), x[1], x[2]] : x));
  test('numéros décalés : une séquence retirée du scénario reste sans correspondance, les suivantes sont décalées', egal(decalees(T, scenario(retiree)).filter(x => !/^4/.test(x)), ['5→4', '6→5', '7→6', '8→7']) && N.comparer(T, scenario(retiree))[3].j === -1, decalees(T, scenario(retiree)));
  const deplacee = [0, 1, 6, 2, 3, 4, 5, 7].map((i, k) => [String(k + 1), HISTOIRE[i][1], HISTOIRE[i][2]]);
  test('numéros décalés : une séquence déplacée dans l’histoire est retrouvée à sa nouvelle place', egal(N.rapprocher(T, suite(deplacee)), [0, 1, 3, 4, 5, 6, 2, 7]), N.rapprocher(T, suite(deplacee)));
  test('numéros décalés : une liste vide ne signale rien', egal(decalees(T, []), []) && egal(N.rapprocher([], T), []) && N.comparer(T, []).every(x => x.j === -1));
  // nouveaux numéros proposés : [numéro actuel, numéro de la séquence du scénario qui lui ressemble]
  const proposes = (L, pris) => N.proposer(L.map(([num, vers]) => ({ num, vers })), pris || []).join(' ');
  test('nouveaux numéros : une suite décalée prend ceux du scénario', proposes([['307', '308'], ['308', '309'], ['309', '310']], ['306', '311']) === '308 309 310');
  test('nouveaux numéros : 307, 307 A et 307 B gardent leurs lettres', proposes([['307', '308'], ['307A', '308'], ['307B', '308']]) === '308 308A 308B' && proposes([['307A', '308']]) === '308');
  test('nouveaux numéros : jamais deux fois le même, ni un numéro déjà pris', proposes([['12', '14'], ['13', '14']]) === '14 14B' && proposes([['12', '14'], ['13', '14']], ['14', '14B']) === '14C 14D', proposes([['12', '14'], ['13', '14']], ['14', '14B']));
  test('nouveaux numéros : la lettre du scénario est reprise, « 24CD » (deux séquences d’un tenant) donne 24, rien ne ressemble : rien', proposes([['310BIS', '311BIS'], ['25', '24CD'], ['20', '']]) === '311BIS 24 ', proposes([['310BIS', '311BIS'], ['25', '24CD'], ['20', '']]));
}

// ---------- FDS ----------
async function fds() {
  const a = F.parseFDS(await lire('fds-test.pdf'));
  test('FDS d’essai : date, jour, adresse, séquences', a.date === '2027-01-14' && a.jour === 'J3' && a.address === '1 rue Inventée, 69000 Lyon' && egal(a.sequences, ['1', '2', '201', '4B', '999']), [a.date, a.jour, a.address, a.sequences]);
  test('FDS d’essai : version du lecteur notée, pour relire les FDS déjà lues par une version d’avant', a.lecteur === F.LECTEUR && F.LECTEUR >= 2);
  const lignes = [ligne(800, [60, 'FEUILLE DE SERVICE DU LUNDI 4 JANVIER 2027']), ligne(780, [60, 'N°SÉQ'], [120, 'EFFET'], [200, 'DÉCOR'])];
  ['4 B', '311 BIS', '853bis', '431ABC', '12-13', '360 Vid', '12, 13', '8H30', '7', '7'].forEach((n, i) => lignes.push(ligne(760 - i * 15, [60, n], [120, 'INT J'], [200, 'BAR'])));
  lignes.push(ligne(600, [60, 'TOTAL 9']), ligne(580, [60, 'DÉCORATION / ACCESSOIRES : PAT : 09H30']), ligne(560, [60, 'Séq. 4 B, 311 bis + 7 : une lampe']));
  const b = F.parseFDS({ lines: lignes });
  test('FDS en colonnes : chaque numéro est lu en entier, sans doublon', ['4B', '311BIS', '853BIS', '431ABC', '12-13', '12', '13', '7'].every(n => b.sequences.includes(n)) && b.sequences.filter(n => n === '7').length === 1, b.sequences);
  test('FDS en colonnes : « 360 Vid » est signalé (lu 360), une heure ne devient pas une séquence', b.aVerifier.some(x => x.ecrit === '360 Vid' && x.lu === '360') && !b.sequences.includes('8') && !b.sequences.includes('8H30'), [b.aVerifier, b.sequences]);
  const simples = ['12/13 BAR INT JOUR', '20 et 21 A BAR EXT NUIT', '4 J BAR', '5 B BAR', '311 BIS HOTEL'].map((x, i) => ligne(760 - i * 15, [60, x]));
  const c = F.parseFDS({ lines: [lignes[0], ligne(780, [60, 'N°SÉQ EFFET DÉCOR']), ...simples, ligne(600, [60, 'TOTAL 7'])] });
  test('FDS sans colonnes séparées : tous les numéros du début de ligne (« 12/13 BAR »), sans l’effet (« 4 J BAR »)', egal(c.sequences, ['12', '13', '20', '21A', '4', '5B', '311BIS']), c.sequences);
  test('FDS : besoins par séquence dans les blocs déco, numéros en entier', b.depts.length === 1 && egal(b.depts[0].items[0].seqs, ['4B', '311BIS', '7']), b.depts);
}

// ---------- PDT ----------
async function pdt() {
  const a = T.parsePDT(await lire('pdt-3.0.pdf')), l = n => a.lignes.find(x => x.numero === n) || {};
  test('PDT 3.0 : une ligne par séquence, dans l’ordre du plan', egal(a.lignes.map(x => x.numero), ['1', '2', '3', '201', '4', '4 B', '202', '203', '12pel', '301', '307A', '302', '307C', '311 BIS']), a.lignes.map(x => x.numero));
  test('PDT : le jour vient de la bande SOUS les séquences, pas du jour de l’histoire', l('1').date === '2027-01-14' && l('1').jour === 'J3' && l('4 B').date === '2027-01-18' && l('4 B').jour === 'J5' && l('302').jour === 'J10', [l('1'), l('4 B'), l('302')]);
  test('PDT : décor et effet tels qu’écrits', l('1').decor === 'GARAGE - ATELIER' && l('202').effet === 'EXT NUIT', [l('1').decor, l('202').effet]);
  test('PDT : villes telles qu’écrites (« LYON ? », « XXX (Suisse) », vide)', l('4').ville === 'LYON ?' && l('301').ville === 'XXX (Suisse)' && l('203').ville === '', [l('4').ville, l('301').ville, l('203').ville]);
  test('PDT : une note seule dans sa colonne n’est pas prise pour des pages ou une ville', l('3').pages === '4/8' && l('3').note === 'Voiture' && l('3').ville === 'GRENOBLE', l('3'));
  test('PDT : « Poursuite, fin J6 » est une séquence, pas une fin de journée', l('307C').date === '2027-01-25' && a.jours.length === 6, [l('307C'), a.jours.length]);
  test('PDT : une séquence après la dernière bande reste sans date et c’est signalé', l('311 BIS').date === '' && a.alertes.some(x => x.type === 'sansDate' && x.n === 1), a.alertes);
  test('PDT : jours manquants signalés (7 et 8), comme le début au jour 3', a.alertes.some(x => x.type === 'saut' && x.de === 7 && x.a === 8) && a.alertes.some(x => x.type === 'debut' && x.n === 3), a.alertes);
  test('PDT : total de pages qui ne tombe pas juste signalé (jour 6)', egal(a.alertes.filter(x => x.type === 'pages').map(x => [x.jour, x.annonce, x.lu]), [['J6', '2 4/8', '2 1/8']]), a.alertes.filter(x => x.type === 'pages'));
  const b = T.parsePDT(await lire('pdt-3.1.pdf')), m = n => b.lignes.find(x => x.numero === n) || {};
  test('PDT 3.1 : mêmes séquences, nouvelles dates, rien sans date', b.lignes.length === a.lignes.length && m('4').date === '2027-01-20' && m('4').ville === 'LYON' && m('311 BIS').date === '2027-01-21' && !b.alertes.some(x => /saut|pages|sansDate/.test(x.type)), b.alertes);

  // dates et bandes écrites autrement
  test('PDT : dates en français, en anglais, en chiffres', T.lireDate('mercredi 28 avril 2027') === '2027-04-28' && T.lireDate('Wednesday, April 28, 2027') === '2027-04-28' && T.lireDate('28/04/2027') === '2027-04-28' && T.lireDate('1er août 2027') === '2027-08-01' && T.lireDate('31/02/2027') === '');
  test('PDT : huitièmes de page', T.huitiemes('1 1/8') === 9 && T.huitiemes('7/8') === 7 && T.huitiemes('2') === 16 && T.pagesTexte(9) === '1 1/8' && T.pagesTexte(16) === '2');
  const seq = (y, n, decor, pages, ville) => ligne(y, [30, n], [75, 'INT'], [105, 'JOUR'], [165, decor], [560, pages], [700, ville]);
  const plan = bande => ({ lines: [seq(500, '1', 'BAR', '1', 'LYON'), seq(485, '2', 'BAR', '2/8', 'LYON'), seq(470, '3', 'RUE', '3/8', 'PARIS'), ligne(455, [30, bande])] });
  let c = T.parsePDT(plan('--- FIN DU JOUR 1 -- mercredi 28 avril 2027 ---- 1 5/8p'));
  test('PDT : bande « Fin du jour » en français', c.lignes.every(x => x.date === '2027-04-28' && x.jour === 'J1') && !c.alertes.length, [c.lignes.map(x => x.date), c.alertes]);
  c = T.parsePDT(plan('--- END OF DAY 1 -- lundi 28 avril 2027 ---- 1 5/8p'));
  test('PDT : jour de la semaine qui ne correspond pas à la date, signalé', c.alertes.some(x => x.type === 'semaine'), c.alertes);
  c = T.parsePDT(plan('--- END OF DAY 1 ---- 1 5/8p'));
  test('PDT : bande sans date, signalée, et aucune date inventée', c.lignes.every(x => x.date === '') && c.alertes.some(x => x.type === 'date'), c.alertes);
  c = T.parsePDT({ lines: [ligne(500, [30, 'Bonjour']), ligne(480, [30, 'Ceci n’est pas un plan de travail'])] });
  test('PDT : un PDF qui n’est pas un plan de travail ne donne rien', c.lignes.length === 0 && c.jours.length === 0);
}

(async () => {
  await fds(); await pdt();
  console.log('Lecteurs : ' + ok + ' réussis, ' + ko + ' échoués');
  process.exit(ko ? 1 : 0);
})();
