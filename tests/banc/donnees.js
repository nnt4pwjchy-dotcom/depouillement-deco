// Banc d'essai : le projet inventé de départ (tests/fixtures), rangé dans le faux Google de google.js.
'use strict';
const fs = require('fs'), path = require('path');
const { creerMonde } = require('./google.js');
const lire = f => fs.readFileSync(path.join(__dirname, '..', 'fixtures', f));
const SHEET = JSON.parse(lire('sheet-test.json').toString('utf8'));
const PDF = 'application/pdf';
const PERSONNES = [
  ['EMAIL', 'ROLE', 'NOM', 'NOTE', 'RECAP', 'ALERTES', 'HEURE RECAP', 'DECORS SUIVIS'],
  ['admin@test.fr', 'administrateur', 'Ada'],
  ['contrib@test.fr', 'contributeur', 'Cleo'],
];

/** tableau de 14 séquences, personnes, paramètres, fiches décors, trois scénarios et une feuille de service ; mêmes options que creerMonde */
function petitMonde(options) {
  const M = creerMonde(options), copie = t => t.map(l => l.slice());
  const D = M.ajouterOnglet('DEPOUILLEMENT', copie(SHEET.tabs.DEPOUILLEMENT));
  for (const [k, couleur] of Object.entries(SHEET.fonds)) { const [r, c] = k.split(':').map(Number); D.fond(r + 1, c + 1, couleur); }
  M.ajouterOnglet('UTILISATEURS', copie(PERSONNES));
  M.ajouterOnglet('PARAMETRES', copie(SHEET.tabs.PARAMETRES));
  M.ajouterOnglet('DECORS', copie(SHEET.tabs.DECORS));
  const scenarios = M.dossier('SCENARIOS', M.racine), fds = M.dossier('FDS', M.racine);
  M.scenarios = [1, 2, 3].map(e => M.fichier('TEST EPISODE' + e + ' V2.pdf', PDF, scenarios, lire('ep' + e + '.pdf'), Date.UTC(2026, 11, 4) + e * 1000));
  M.fds = M.fichier('FDS 14 janvier.pdf', PDF, fds, lire('fds-test.pdf'), Date.UTC(2026, 11, 5));
  M.seq = n => D.objets().find(l => l.SEQUENCE === n);   // la ligne d'une séquence, par titre de colonne
  return M;
}
module.exports = { petitMonde };
