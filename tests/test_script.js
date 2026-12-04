// Tests du script Google (script/Code.gs, jalons 1 et 2) avec des services Google simulés.
// Lancer : node tests/test_script.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CLIENT = 'test-client.apps.googleusercontent.com';
const SRC = fs.readFileSync(path.join(__dirname, '..', 'script', 'Code.gs'), 'utf8');
const code = SRC.replace(/var CLIENT_ID = '[^']*';/, "var CLIENT_ID = '" + CLIENT + "';");
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sheet-test.json'), 'utf8'));

// ---------- Sheet simulé : le jeu de test du jalon 1 ----------
const pad = (rows, w) => rows.map(r => r.concat(Array(Math.max(0, w - r.length)).fill('')));
const SHEETS = {
  DEPOUILLEMENT: pad(FIX.tabs.DEPOUILLEMENT, 20).concat([Array(20).fill('')]),   // + une ligne vide mise en forme en fin d'onglet
  PARAMETRES: FIX.tabs.PARAMETRES,
  DECORS: FIX.tabs.DECORS,
  UTILISATEURS: [['EMAIL', 'ROLE', 'NOM', 'NOTE'], [' Admin@Test.fr ', 'Administrateur', 'Admin'], ['lect@test.fr', 'lecteur'], ['contrib@test.fr', 'contributeur'], ['bizarre@test.fr', 'chef']],
  JOURNAL: [['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES']]
};
const BG = {};
for (const [k, v] of Object.entries(FIX.fonds)) BG[k] = v;
const affiche = x => x instanceof Date ? 'DATE' : String(x);
function sheet(n) {
  const v = () => SHEETS[n];
  const setCell = (r, c, x) => { const t = v(); while (t.length < r) t.push([]); const row = t[r - 1]; while (row.length < c) row.push(''); row[c - 1] = affiche(x); };
  return {
    getDataRange: () => ({ getDisplayValues: () => v().map(r => r.map(String)) }),
    getRange: (r0, c0, nr, nc) => ({
      getBackgrounds: () => Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => BG[r + ':' + c] || '#ffffff')),
      setValue: x => setCell(r0, c0, x),
      setValues: vals => vals.forEach((row, i) => row.forEach((x, j) => setCell(r0 + i, c0 + j, x))),
    }),
    getLastRow: () => v().length,
    appendRow: row => { v().push(row.map(affiche)); },
    deleteRow: r => { v().splice(r - 1, 1); },
  };
}
// ---------- Drive simulé : dossier TEST > (Sheet, SCENARIOS > 3 PDF) ----------
let nid = 0;
function folder(name, parent) {
  const f = { id: 'F' + (++nid) + 'yyyyyyyyyyyyyyyyyyyyyy', name, parent, folders: [], files: [] };
  if (parent) parent.folders.push(f);
  return f;
}
function file(name, mime, parent, bytes, updated) {
  const f = { id: 'D' + (++nid) + 'xxxxxxxxxxxxxxxxxxxxxx', name, mime, parent, bytes, updated: updated || 1733300000000, trashed: false };
  parent.files.push(f);
  return f;
}
const it = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
function fApi(f) {
  return {
    getId: () => f.id, getName: () => f.name, getParents: () => it(f.parent ? [fApi(f.parent)] : []),
    getFoldersByName: n => it(f.folders.filter(x => x.name === n).map(fApi)),
    getFiles: () => it(f.files.filter(x => !x.trashed).map(dApi)),
    getFilesByName: n => it(f.files.filter(x => !x.trashed && x.name === n).map(dApi)),
    createFolder: n => fApi(folder(n, f)),
    createFile: (n, content, mime) => dApi(file(n, mime, f, Buffer.from(content, 'utf8'))),
  };
}
function dApi(d) {
  return {
    getId: () => d.id, getName: () => d.name, getMimeType: () => d.mime, getSize: () => d.bytes.length,
    getLastUpdated: () => new Date(d.updated), isTrashed: () => d.trashed, setTrashed: v => { d.trashed = v; },
    getParents: () => it([fApi(d.parent)]),
    getBlob: () => ({ getBytes: () => Array.from(d.bytes), getDataAsString: () => d.bytes.toString('utf8') }),
  };
}
const ROOT = folder('TEST', null);
const SHEET_FILE = file('TEST Jalon 1', 'application/vnd.google-apps.spreadsheet', ROOT, Buffer.from(''));
const SCEN = folder('SCENARIOS', ROOT);
const PDFS = [1, 2, 3].map(e => file('TEST episode ' + e + '.pdf', 'application/pdf', SCEN, Buffer.from('%PDF-faux ' + e)));
file('notes.txt', 'text/plain', SCEN, Buffer.from('pas un pdf'));
const AILLEURS = file('autre.pdf', 'application/pdf', folder('AILLEURS', null), Buffer.from('%PDF secret'));
const all = () => { const out = []; const walk = f => { out.push(...f.files); f.folders.forEach(walk); }; walk(ROOT); out.push(AILLEURS); return out; };
const allFolders = () => { const out = []; const walk = f => { out.push(f); f.folders.forEach(walk); }; walk(ROOT); return out; };

const now = Math.floor(Date.now() / 1000);
const tok = (email, o) => Object.assign({ aud: CLIENT, iss: 'https://accounts.google.com', email, email_verified: 'true', exp: String(now + 3600) }, o || {});
const TOKENS = {
  admin: tok('admin@test.fr'), nouvelle: tok('nouvelle@test.fr'), lect: tok('LECT@test.fr'), contrib: tok('contrib@test.fr'), inconnu: tok('inconnu@test.fr'), bizarre: tok('bizarre@test.fr'),
  autreAppli: tok('admin@test.fr', { aud: 'autre.apps.googleusercontent.com' }), nonVerifie: tok('admin@test.fr', { email_verified: 'false' }),
  expire: tok('admin@test.fr', { exp: String(now - 10) }), faussaire: tok('admin@test.fr', { iss: 'evil.example' }),
};
let appelsGoogle = 0;
const cacheStore = {};
const ctx = {
  JSON, Math, Date, String, Number, Object, Array, encodeURIComponent,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getName: () => 'TEST Jalon 1', getId: () => SHEET_FILE.id, getSpreadsheetTimeZone: () => 'Europe/Paris',
    getSheets: () => Object.keys(SHEETS).map(n => ({ getName: () => n })), getSheetByName: n => SHEETS[n] ? sheet(n) : null,
    insertSheet: n => { SHEETS[n] = []; return sheet(n); } }), flush: () => {} },
  DriveApp: {
    getFileById: id => { const d = all().find(x => x.id === id); if (!d) throw new Error('introuvable'); return dApi(d); },
    getFolderById: id => { const f = allFolders().find(x => x.id === id); if (!f) throw new Error('introuvable'); return fApi(f); },
  },
  MimeType: { PDF: 'application/pdf' },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  UrlFetchApp: { fetch: url => {
    appelsGoogle++;
    const info = TOKENS[decodeURIComponent(url.split('id_token=')[1])];
    return { getResponseCode: () => info ? 200 : 400, getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
  } },
  CacheService: { getScriptCache: () => ({ get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (a, s) => Array.from(crypto.createHash(a).update(s, 'utf8').digest()),
    base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64Encode: b => Buffer.from(b).toString('base64') },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ texte: t }) }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@test.fr' }) },
  Logger: { log: m => { journal.push(m); } }
};
const journal = [];
vm.createContext(ctx);
vm.runInContext(code, ctx);

const post = corps => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(corps) } }).texte);
let ok = 0, ko = 0;
function test(nom, cond) { if (cond) ok++; else { ko++; console.log('ÉCHEC : ' + nom); } }

let r = JSON.parse(ctx.doGet().texte);
test('doGet répond avec la version jalon 2', r.ok === true && /^jalon2/.test(r.version));

// ---------- connexion et rôles (repris du jalon 0) ----------
r = post({ action: 'moi', idToken: 'admin' });
test('admin reconnu', r.ok && r.role === 'administrateur' && r.email === 'admin@test.fr');
const avant = appelsGoogle;
post({ action: 'moi', idToken: 'admin' });
test('jeton mis en cache (pas de 2e appel à Google)', appelsGoogle === avant);
r = post({ action: 'moi', idToken: 'lect' });
test('lecteur reconnu (majuscules et espaces ignorés)', r.ok && r.role === 'lecteur' && r.email === 'lect@test.fr');
for (const [t, code, nom] of [['inconnu', 'NON_AUTORISE', 'adresse non listée'], ['bizarre', 'NON_AUTORISE', 'rôle inconnu'], ['autreAppli', 'JETON_INVALIDE', 'jeton d’une autre appli'],
  ['nonVerifie', 'JETON_INVALIDE', 'e-mail non vérifié'], ['expire', 'JETON_EXPIRE', 'jeton expiré'], ['faussaire', 'JETON_INVALIDE', 'émetteur inconnu'], ['nimportequoi', 'JETON_INVALIDE', 'jeton rejeté par Google']]) {
  r = post({ action: 'projet', idToken: t });
  test(nom + ' : refusé sans données', !r.ok && r.code === code && !r.dep && !r.scenarios);
}
r = post({ action: 'projet' });
test('sans jeton refusé', !r.ok && r.code === 'NON_CONNECTE');
r = JSON.parse(ctx.doPost({ postData: { contents: 'pas du json' } }).texte);
test('corps illisible : erreur propre', !r.ok && r.code === 'ERREUR');
r = post({ action: 'supprimer', idToken: 'admin' });
test('action inconnue refusée', !r.ok && r.code === 'ACTION_INCONNUE');

// ---------- projet : le Sheet tel qu'écrit ----------
r = post({ action: 'projet', idToken: 'lect' });
test('projet : lu par un lecteur', r.ok && r.role === 'lecteur' && r.dep && r.empreinte);
test('projet : en-tête tel qu’écrit (retour à la ligne compris)', r.dep.valeurs[0][1] === 'CHRONO\n-JOUR' && r.dep.valeurs[0][0] === 'SEQUENCE');
test('projet : ligne vide de fin retirée, 13 séquences', r.dep.valeurs.length === 14);
test('projet : texte affiché non modifié (date, retour à la ligne)', r.dep.valeurs[1][16] === '01/03/2027' && r.dep.valeurs[4][10] === 'SMS de MARC\nNotification banque');
test('projet : couleurs de fond reprises, blanc ignoré', r.dep.fonds['1:4'] === '#f4cccc' && r.dep.fonds['7:8'] === '#ffff00' && !r.dep.fonds['1:0'] && Object.keys(r.dep.fonds).length === Object.keys(FIX.fonds).length);
test('projet : PARAMETRES et DECORS', r.parametres[1][0] === 'TITRE' && r.decors[1][1] === 'GARAGE');
test('projet : 3 PDF du dossier SCENARIOS, sans le fichier texte', r.scenarios.dossier && r.scenarios.fichiers.length === 3 && r.scenarios.fichiers.every(f => /\.pdf$/.test(f.nom) && f.lus.length === 0));
const emp = r.empreinte;
r = post({ action: 'projet', idToken: 'lect', connu: emp });
test('projet : rien renvoyé si l’app a déjà cette version', r.ok && r.inchange === true && !r.dep);
SHEETS.DEPOUILLEMENT[2][8] = 'Agenda rouge.';
r = post({ action: 'projet', idToken: 'lect', connu: emp });
test('projet : une cellule modifiée change l’empreinte et renvoie tout', r.ok && !r.inchange && r.empreinte !== emp && r.dep.valeurs[2][8] === 'Agenda rouge.');
SHEETS.DEPOUILLEMENT[2][8] = 'Agenda.';

// ---------- scénarios ----------
const f1 = PDFS[0];
r = post({ action: 'scenarioPdf', idToken: 'lect', id: f1.id });
test('scenarioPdf : PDF du dossier envoyé en base64', r.ok && Buffer.from(r.base64, 'base64').toString() === '%PDF-faux 1' && r.maj === f1.updated);
r = post({ action: 'scenarioPdf', idToken: 'lect', id: AILLEURS.id });
test('scenarioPdf : un PDF hors du dossier SCENARIOS est refusé', !r.ok && r.code === 'INTROUVABLE' && !r.base64);
r = post({ action: 'scenarioPdf', idToken: 'inconnu', id: f1.id });
test('scenarioPdf : refusé sans autorisation', !r.ok && !r.base64);
const cle = f1.id + '-' + f1.updated + '-abc123';
r = post({ action: 'scenarioLu', idToken: 'lect', id: f1.id, cle });
test('scenarioLu : absent avant la première lecture', !r.ok && r.code === 'ABSENT');
r = post({ action: 'enregistrerLecture', idToken: 'lect', id: f1.id, cle, json: '{"scenes":[]}' });
test('enregistrerLecture : refusé à un lecteur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'enregistrerLecture', idToken: 'contrib', id: f1.id, cle, json: '{"scenes":[]}' });
test('enregistrerLecture : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'enregistrerLecture', idToken: 'admin', id: f1.id, cle: 'autre-' + cle, json: '{}' });
test('enregistrerLecture : clé d’un autre fichier refusée', !r.ok && r.code === 'INTROUVABLE');
r = post({ action: 'enregistrerLecture', idToken: 'admin', id: f1.id, cle, json: 'pas du json' });
test('enregistrerLecture : JSON illisible refusé', !r.ok);
r = post({ action: 'enregistrerLecture', idToken: 'admin', id: f1.id, cle, json: '{"scenes":[1]}' });
const cacheDir = ROOT.folders.find(f => f.name === 'CACHE');
test('enregistrerLecture : admin, dossier CACHE créé à côté de SCENARIOS', r.ok && r.enregistre && cacheDir && cacheDir.files.length === 1);
r = post({ action: 'scenarioLu', idToken: 'lect', id: f1.id, cle });
test('scenarioLu : lecture gardée relue par un lecteur', r.ok && r.json === '{"scenes":[1]}');
r = post({ action: 'projet', idToken: 'lect' });
test('projet : le PDF lu est signalé (clé de lecture)', r.scenarios.fichiers.find(f => f.id === f1.id).lus[0] === cle && r.empreinte !== emp);
f1.updated += 60000;   // le PDF est remplacé sur le Drive
r = post({ action: 'scenarioLu', idToken: 'lect', id: f1.id, cle });
test('scenarioLu : PDF modifié, ancienne lecture refusée', !r.ok);
r = post({ action: 'projet', idToken: 'lect' });
test('projet : PDF modifié, plus marqué comme lu', r.scenarios.fichiers.find(f => f.id === f1.id).lus.length === 0);
const cle2 = f1.id + '-' + f1.updated + '-abc123';
post({ action: 'enregistrerLecture', idToken: 'admin', id: f1.id, cle: cle2, json: '{"v":2}' });
test('enregistrerLecture : l’ancienne lecture du même PDF part à la corbeille', cacheDir.files.filter(f => !f.trashed).length === 1 && cacheDir.files.filter(f => !f.trashed)[0].name === 'scenario-' + cle2 + '.json');

// ---------- dossier indiqué dans PARAMETRES ----------
const AUTRE = folder('SCENARIOS BIS', ROOT);
file('ep9.pdf', 'application/pdf', AUTRE, Buffer.from('%PDF 9'));
SHEETS.PARAMETRES = FIX.tabs.PARAMETRES.map(l => l[0] === 'DOSSIER SCENARIOS' ? [l[0], 'https://drive.google.com/drive/folders/' + AUTRE.id + '?usp=sharing', l[2]] : l);
r = post({ action: 'projet', idToken: 'lect' });
test('PARAMETRES › DOSSIER SCENARIOS (lien collé) : ce dossier est lu', r.scenarios.fichiers.length === 1 && r.scenarios.fichiers[0].nom === 'ep9.pdf');
SHEETS.PARAMETRES = FIX.tabs.PARAMETRES;
SCEN.name = 'SCENARIOS (ancien)';
r = post({ action: 'projet', idToken: 'lect' });
test('sans dossier SCENARIOS : liste vide, pas d’erreur', r.ok && r.scenarios.dossier === false && r.dep);
SCEN.name = 'SCENARIOS';

// ---------- jalon 2 : droits par rôle ----------
r = post({ action: 'moi', idToken: 'lect' });
test('droits envoyés à l’app : lecteur = consulter, fiche décor, remarque', r.ok && JSON.stringify(r.droits) === JSON.stringify(['consulter', 'ficheDecor', 'remarque']));
r = post({ action: 'moi', idToken: 'contrib' });
test('droits contributeur : ceux du lecteur + propositions, sans personnes', r.droits.includes('consulter') && r.droits.includes('proposerCellule') && r.droits.includes('repondreQuestion') && !r.droits.includes('personnes') && !r.droits.includes('valider'));
r = post({ action: 'moi', idToken: 'admin' });
test('droits administrateur : tout, dont personnes et valider', ['consulter', 'proposerCellule', 'personnes', 'valider', 'colonnes', 'deposerFds'].every(d => r.droits.includes(d)));
for (const t of ['lect', 'contrib']) {
  r = post({ action: 'personnes', idToken: t });
  test('personnes : liste refusée à ' + t, !r.ok && r.code === 'REFUSE' && !r.personnes);
  r = post({ action: 'ajouterPersonne', idToken: t, email: 'pirate@test.fr', role: 'administrateur' });
  test('personnes : ' + t + ' ne peut pas s’ajouter un administrateur', !r.ok && r.code === 'REFUSE' && !SHEETS.UTILISATEURS.some(l => l[0] === 'pirate@test.fr'));
  r = post({ action: 'modifierPersonne', idToken: t, email: 'lect@test.fr', role: 'administrateur' });
  test('personnes : ' + t + ' ne peut pas changer un rôle', !r.ok && r.code === 'REFUSE' && SHEETS.UTILISATEURS[2][1] === 'lecteur');
}
r = post({ action: 'personnes', idToken: 'admin' });
test('personnes : liste lue par l’admin, telle qu’écrite (rôle illisible signalé)', r.ok && r.personnes.length === 4 && r.proprietaire === 'admin@test.fr'
  && r.personnes[0].email === 'admin@test.fr' && r.personnes[0].role === 'administrateur' && r.personnes[0].nom === 'Admin'
  && r.personnes[3].role === '' && r.personnes[3].roleEcrit === 'chef');
const J0 = SHEETS.JOURNAL.length;
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: ' Nouvelle@Test.fr ', role: 'Administrateur', nom: 'Nouvelle' });
test('ajouter : un 2e administrateur nommé depuis l’app', r.ok && r.fait === 'ajouter' && r.personnes.some(p => p.email === 'nouvelle@test.fr' && p.role === 'administrateur' && p.nom === 'Nouvelle'));
test('ajouter : écrit dans UTILISATEURS (adresse en minuscules, note « ajouté par »)', SHEETS.UTILISATEURS.some(l => l[0] === 'nouvelle@test.fr' && l[1] === 'administrateur' && /admin@test\.fr/.test(l[3])));
test('ajouter : noté dans JOURNAL', SHEETS.JOURNAL.length === J0 + 1 && SHEETS.JOURNAL[J0][1] === 'admin@test.fr' && SHEETS.JOURNAL[J0][2] === 'personne ajoutée' && SHEETS.JOURNAL[J0][3] === 'UTILISATEURS');
r = post({ action: 'projet', idToken: 'nouvelle' });
test('le nouvel administrateur est reconnu tout de suite', r.ok && r.role === 'administrateur');
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: 'nouvelle@test.fr', role: 'lecteur' });
test('ajouter : doublon refusé', !r.ok && r.code === 'DOUBLON');
for (const [e, ro, nom] of [['pas-une-adresse', 'lecteur', 'adresse invalide'], ['a@b', 'lecteur', 'adresse sans domaine'], ['x@test.fr', 'chef', 'rôle inconnu'], ['x@test.fr', '', 'rôle vide']]) {
  r = post({ action: 'ajouterPersonne', idToken: 'admin', email: e, role: ro });
  test('ajouter : ' + nom + ' refusé', !r.ok && r.code === 'INVALIDE');
}
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: 'formule@test.fr', role: 'lecteur', nom: '=IMPORTXML("x")' });
test('ajouter : un nom commençant par = n’est jamais une formule', SHEETS.UTILISATEURS.some(l => l[0] === 'formule@test.fr' && l[2] === "'=IMPORTXML(\"x\")"));
post({ action: 'retirerPersonne', idToken: 'admin', email: 'formule@test.fr' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'lect@test.fr', role: 'contributeur', nom: 'Lecteur Fictif' });
test('modifier : rôle et nom changés, deux lignes de JOURNAL', r.ok && SHEETS.UTILISATEURS[2][1] === 'contributeur' && SHEETS.UTILISATEURS[2][2] === 'Lecteur Fictif'
  && SHEETS.JOURNAL.slice(-2).map(l => l[2]).join() === 'rôle modifié,nom modifié' && SHEETS.JOURNAL.slice(-2)[0][6] === 'lecteur');
r = post({ action: 'moi', idToken: 'lect' });
test('modifier : le nouveau rôle s’applique à l’appel suivant', r.role === 'contributeur' && r.droits.includes('proposerCellule'));
post({ action: 'modifierPersonne', idToken: 'admin', email: 'lect@test.fr', role: 'lecteur' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'bizarre@test.fr', role: 'lecteur' });
test('modifier : un rôle illisible (« chef ») corrigé depuis l’app', r.ok && SHEETS.UTILISATEURS[4][1] === 'lecteur' && post({ action: 'moi', idToken: 'bizarre' }).role === 'lecteur');
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'absent@test.fr', role: 'lecteur' });
test('modifier : adresse absente refusée', !r.ok && r.code === 'INTROUVABLE');
r = post({ action: 'modifierPersonne', idToken: 'nouvelle', email: 'admin@test.fr', role: 'lecteur' });
test('propriétaire : ne peut pas être rétrogradé', !r.ok && r.code === 'PROTEGE' && SHEETS.UTILISATEURS[1][1] === 'Administrateur');
r = post({ action: 'retirerPersonne', idToken: 'nouvelle', email: 'admin@test.fr' });
test('propriétaire : ne peut pas être retiré', !r.ok && r.code === 'PROTEGE');
// un admin qui se retire lui-même ses droits
r = post({ action: 'modifierPersonne', idToken: 'nouvelle', email: 'nouvelle@test.fr', role: 'lecteur' });
test('un admin peut se rétrograder s’il en reste un autre ; réponse avec son nouveau rôle', r.ok && r.role === 'lecteur' && !r.droits.includes('personnes'));
r = post({ action: 'personnes', idToken: 'nouvelle' });
test('… et perd aussitôt l’écran Personnes', !r.ok && r.code === 'REFUSE');
// dernier administrateur (propriétaire différent)
ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'proprio@ailleurs.fr' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'admin@test.fr', role: 'lecteur' });
test('dernier administrateur : ne peut pas être rétrogradé', !r.ok && r.code === 'DERNIER_ADMIN');
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'admin@test.fr' });
test('dernier administrateur : ne peut pas être retiré', !r.ok && r.code === 'DERNIER_ADMIN');
ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'admin@test.fr' });
const n0 = SHEETS.UTILISATEURS.length;
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'NOUVELLE@test.fr' });
test('retirer : ligne supprimée, notée dans JOURNAL', r.ok && SHEETS.UTILISATEURS.length === n0 - 1 && !SHEETS.UTILISATEURS.some(l => l[0] === 'nouvelle@test.fr') && SHEETS.JOURNAL[SHEETS.JOURNAL.length - 1][2] === 'personne retirée');
r = post({ action: 'projet', idToken: 'nouvelle' });
test('retirer : la personne retirée est refusée', !r.ok && r.code === 'NON_AUTORISE');
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'nouvelle@test.fr' });
test('retirer : deux fois de suite, refus propre', !r.ok && r.code === 'INTROUVABLE');
test('le dépouillement n’est jamais modifié par l’écran Personnes', JSON.stringify(SHEETS.DEPOUILLEMENT.slice(0, 14)) === JSON.stringify(pad(FIX.tabs.DEPOUILLEMENT, 20)));

// ---------- jalon 0 gardé ----------
r = post({ action: 'lignes', idToken: 'admin' });
test('action « lignes » du jalon 0 toujours servie', r.ok && r.lignes.length === 13 && r.lignes[0].ligne === 2);

// ---------- éditeur ----------
ctx.testerDepuisEditeur();
test('testerDepuisEditeur : résumé lisible', journal.some(l => /13 lignes sous l'en-tête/.test(l)) && journal.some(l => /3 PDF/.test(l)));

vm.runInContext(SRC, ctx);
r = post({ action: 'projet', idToken: 'admin' });
test('CLIENT_ID non rempli : refus CONFIG', !r.ok && r.code === 'CONFIG');

console.log('Script : ' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
