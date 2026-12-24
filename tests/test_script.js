// Tests du script Google (script/Code.gs, jalons 1 à 3) avec des services Google simulés.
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
  UTILISATEURS: [['EMAIL', 'ROLE', 'NOM', 'NOTE'], [' Admin@Test.fr ', 'Administrateur', 'Admin'], ['lect@test.fr', 'Contributeur '], ['contrib@test.fr', 'contributeur'], ['bizarre@test.fr', 'chef'], ['ancien@test.fr', 'lecteur']],
  JOURNAL: [['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES']]
};
const BG = {};
for (const [k, v] of Object.entries(FIX.fonds)) BG[k] = v;
// comme Google Sheets : la valeur est gardée telle quelle ; à l'affichage, une date est formatée et
// l'apostrophe de tête (« texte forcé ») ne s'affiche pas
const p2 = n => String(n).padStart(2, '0');
const affiche = x => x instanceof Date ? p2(x.getDate()) + '/' + p2(x.getMonth() + 1) + '/' + x.getFullYear() + ' ' + p2(x.getHours()) + ':' + p2(x.getMinutes()) + ':' + p2(x.getSeconds())
  : typeof x === 'string' && x[0] === "'" ? x.slice(1) : String(x == null ? '' : x);
const BGDEP = {};
const MAXCOLS = {};   // colonnes de l'onglet, vides comprises (26 par défaut, comme un Sheet neuf)
const APPELS = { insert: 0, del: 0, flush: 0 };   // version 15 : l'import écrit par blocs
const MERGES = [];   // cellules fusionnées de DEPOUILLEMENT [ligne, colonne, lignes, colonnes] (1 = première)    // couleurs posées par le script sur DEPOUILLEMENT ("ligne:colonne" -> null = effacée)
function sheet(n) {
  const v = () => SHEETS[n];
  const setCell = (r, c, x) => { const t = v(); while (t.length < r) t.push([]); const row = t[r - 1]; while (row.length < c) row.push(''); row[c - 1] = x; };
  const w = () => v().reduce((m, r) => Math.max(m, r.length), 0);
  const plein = () => v().map(r => r.concat(Array(Math.max(0, w() - r.length)).fill('')));
  return {
    getDataRange: () => ({ getDisplayValues: () => plein().map(r => r.map(affiche)), getValues: () => plein() }),
    getRange: (r0, c0, nr, nc) => ({
      getDisplayValues: () => Array.from({ length: nr || 1 }, (_, r) => Array.from({ length: nc || 1 }, (_, c) => affiche((v()[r0 - 1 + r] || [])[c0 - 1 + c]))),
      getMergedRanges: () => (n === 'DEPOUILLEMENT' ? MERGES : []).map(m => ({ getRow: () => m[0], getColumn: () => m[1], getNumRows: () => m[2], getNumColumns: () => m[3] })),
      getBackgrounds: () => Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => BG[(r0 - 1 + r) + ':' + (c0 - 1 + c)] || '#ffffff')),
      setBackgrounds: m => m.forEach((row, i) => row.forEach((col, j) => { BGDEP[n + ':' + (r0 + i) + ':' + (c0 + j)] = col; })),
      setValue: x => setCell(r0, c0, x),
      clearContent: () => { for (let r = 0; r < (nr || 1); r++) for (let c = 0; c < (nc || 1); c++) if (v()[r0 - 1 + r]) setCell(r0 + r, c0 + c, ''); },
      setValues: vals => vals.forEach((row, i) => row.forEach((x, j) => setCell(r0 + i, c0 + j, x))),
      setBackground: col => { for (let r = 0; r < (nr || 1); r++) for (let c = 0; c < (nc || 1); c++) BGDEP[n + ':' + (r0 + r) + ':' + (c0 + c)] = col; },
      setWrap: () => {}, copyTo: (cible, o) => { APPELS.format = (APPELS.format || 0) + (o && o.formatOnly ? 1 : 0); },
    }),
    // comme Google : dernière ligne et dernière colonne remplies ; l'onglet a des lignes et des colonnes vides après elles
    getLastRow: () => v().length,
    getLastColumn: () => v().reduce((m, r) => { let k = r.length; while (k && affiche(r[k - 1]) === '') k--; return Math.max(m, k); }, 0),
    getMaxRows: () => Math.max(v().length, 1000), getMaxColumns: () => Math.max(w(), MAXCOLS[n] || 26),
    insertColumnsAfter: (c, k) => { APPELS.colonnes = (APPELS.colonnes || 0) + k; MAXCOLS[n] = Math.max(w(), MAXCOLS[n] || 26) + k; v().forEach(r => { if (r.length > c) r.splice(c, 0, ...Array(k).fill('')); }); },
    deleteColumn: c => { v().forEach(r => { if (r.length >= c) r.splice(c - 1, 1); }); },
    appendRow: row => { v().push(row.slice()); },
    deleteRow: r => { APPELS.del++; v().splice(r - 1, 1); },
    insertRowAfter: r => { APPELS.insert++; v().splice(r, 0, Array(w()).fill('')); },
    insertRowsAfter: (r, k) => { APPELS.insert++; const l = w(); v().splice(r, 0, ...Array.from({ length: k }, () => Array(l).fill(''))); },
    deleteRows: (r, k) => { APPELS.del++; v().splice(r - 1, k); },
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
    getFolders: () => it(f.folders.map(fApi)), getUrl: () => 'https://drive.test/folders/' + f.id, isTrashed: () => !!f.trashed,
    getFiles: () => it(f.files.filter(x => !x.trashed).map(dApi)),
    getFilesByName: n => it(f.files.filter(x => !x.trashed && x.name === n).map(dApi)),
    createFolder: n => fApi(folder(n, f)),
    createFile: (n, content, mime) => typeof n === 'object' ? dApi(file(n.name, n.mime, f, n.bytes)) : dApi(file(n, mime, f, Buffer.from(content, 'utf8'))),
  };
}
const personne = email => ({ getEmail: () => email });
const folderById = id => allFolders().find(x => x.id === id);
function dApi(d) {
  return {
    getId: () => d.id, getName: () => d.name, getMimeType: () => d.mime, getSize: () => d.bytes.length, getUrl: () => 'https://drive.test/file/' + d.id,
    getLastUpdated: () => new Date(d.updated), isTrashed: () => d.trashed, setTrashed: v => { d.trashed = v; },
    getParents: () => it([fApi(d.parent)]),
    // version 18 : partage du fichier (qui peut l'ouvrir) et copie complète du Sheet
    getOwner: () => personne(d.proprietaire || 'admin@test.fr'), getEditors: () => (d.editeurs || []).map(personne), getViewers: () => (d.lecteurs || []).map(personne),
    getSharingAccess: () => d.lien ? 'ANYONE_WITH_LINK' : 'PRIVATE',
    makeCopy: (nom, dossier) => { const c = folderById(dossier.getId()); return dApi(file(nom, d.mime, c, d.bytes, Date.now())); },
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
  admin: tok('admin@test.fr'), nouvelle: tok('nouvelle@test.fr'), lect: tok('LECT@test.fr'), contrib: tok('contrib@test.fr'), inconnu: tok('inconnu@test.fr'), bizarre: tok('bizarre@test.fr'), ancien: tok('ancien@test.fr'),
  autreAppli: tok('admin@test.fr', { aud: 'autre.apps.googleusercontent.com' }), nonVerifie: tok('admin@test.fr', { email_verified: 'false' }),
  expire: tok('admin@test.fr', { exp: String(now - 10) }), faussaire: tok('admin@test.fr', { iss: 'evil.example' }),
};
let appelsGoogle = 0;
const cacheStore = {};
const ctx = {
  JSON, Math, Date, String, Number, Object, Array, encodeURIComponent,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getName: () => 'TEST Jalon 1', getId: () => SHEET_FILE.id, getSpreadsheetTimeZone: () => 'Europe/Paris',
    getSheets: () => Object.keys(SHEETS).map(n => ({ getName: () => n })), getSheetByName: n => SHEETS[n] ? sheet(n) : null,
    insertSheet: n => { SHEETS[n] = []; return sheet(n); } }), flush: () => { APPELS.flush++; },
    openById: id => {
      const x = AUTRES[id]; if (!x) throw new Error('introuvable');
      const f = n => ({ getName: () => n, getDataRange: () => ({ getDisplayValues: () => x[n], getBackgrounds: () => x[n].map((l, i) => l.map((c, j) => (x[n].fonds || {})[i + ':' + j] || '#ffffff')) }) });
      return { getSheets: () => Object.keys(x).map(f), getSheetByName: n => (x[n] ? f(n) : null) };
    } },
  DriveApp: {
    getFileById: id => { const d = all().find(x => x.id === id); if (!d) throw new Error('introuvable'); return dApi(d); },
    getFolderById: id => { const f = allFolders().find(x => x.id === id); if (!f) throw new Error('introuvable'); return fApi(f); },
  },
  MimeType: { PDF: 'application/pdf', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet', PLAIN_TEXT: 'text/plain' },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  UrlFetchApp: { fetch: url => {
    appelsGoogle++;
    const info = TOKENS[decodeURIComponent(url.split('id_token=')[1])];
    return { getResponseCode: () => info ? 200 : 400, getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
  } },
  CacheService: { getScriptCache: () => ({ get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; }, remove: k => { delete cacheStore[k]; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in PROPS ? PROPS[k] : null), setProperty: (k, v) => { PROPS[k] = String(v); }, deleteProperty: k => { delete PROPS[k]; }, getProperties: () => Object.assign({}, PROPS), getKeys: () => Object.keys(PROPS) }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (a, s) => Array.from(crypto.createHash(a).update(s, 'utf8').digest()),
    base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64Encode: b => Buffer.from(b).toString('base64'),
    base64Decode: t => Array.from(Buffer.from(t, 'base64')),
    base64DecodeWebSafe: t => Array.from(Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v, 'utf8').digest()),
    getUuid: () => crypto.randomUUID(),
    newBlob: (bytes, mime, name) => ({ name, mime, bytes: Buffer.from(bytes), getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
    formatDate: (d, tz, f) => f === 'H' ? String(d.getHours()) : f.replace('yyyy', d.getFullYear()).replace('yy', String(d.getFullYear()).slice(2)).replace('MM', p2(d.getMonth() + 1)).replace('dd', p2(d.getDate()))
      .replace('HH', p2(d.getHours())).replace('mm', p2(d.getMinutes())).replace('ss', p2(d.getSeconds())) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ texte: t }) }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@test.fr' }), getScriptTimeZone: () => 'Europe/Paris' },
  MailApp: { sendEmail: (to, sujet, corps) => { if (QUOTA.n <= 0) throw new Error('quota'); QUOTA.n--; MAILS.push(typeof to === 'object' ? { to: to.to, sujet: to.subject, corps: to.body, html: to.htmlBody, nom: to.name } : { to, sujet, corps }); },
    getRemainingDailyQuota: () => QUOTA.n },
  ScriptApp: { getProjectTriggers: () => TRIGGERS.slice(), deleteTrigger: t => { TRIGGERS.splice(TRIGGERS.indexOf(t), 1); },
    newTrigger: h => { const t = { h, heure: null, getHandlerFunction: () => h }; const b = { timeBased: () => b, everyDays: () => b, everyHours: x => { t.heures = x; return b; }, everyMinutes: x => { t.minutes = x; return b; }, atHour: x => { t.heure = x; return b; }, create: () => { TRIGGERS.push(t); return t; } }; return b; } },
  Logger: { log: m => { journal.push(m); } }
};
const AUTRES = {};   // version 14 : autres Google Sheets du Drive (tableaux d'autres membres), par identifiant
const journal = [], MAILS = [], TRIGGERS = [], PROPS = {}, QUOTA = { n: 1000 };
const expirerListes = () => Object.keys(cacheStore).filter(k => /^liste_/.test(k)).forEach(k => delete cacheStore[k]);
vm.createContext(ctx);
vm.runInContext(code, ctx);

const post = corps => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(corps) } }).texte);
let ok = 0, ko = 0;
function test(nom, cond) { if (cond) ok++; else { ko++; console.log('ÉCHEC : ' + nom); } }

let r = JSON.parse(ctx.doGet().texte);
test('doGet répond avec la version v24', r.ok === true && /^v24/.test(r.version));

// ---------- connexion et rôles (repris du jalon 0) ----------
r = post({ action: 'moi', idToken: 'admin' });
test('admin reconnu', r.ok && r.role === 'administrateur' && r.email === 'admin@test.fr');
const avant = appelsGoogle;
post({ action: 'moi', idToken: 'admin' });
test('jeton mis en cache (pas de 2e appel à Google)', appelsGoogle === avant);
r = post({ action: 'moi', idToken: 'lect' });
test('contributeur reconnu (majuscules et espaces ignorés)', r.ok && r.role === 'contributeur' && r.email === 'lect@test.fr');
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
test('projet : lu par un contributeur', r.ok && r.role === 'contributeur' && r.dep && r.empreinte);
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
test('enregistrerLecture : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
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
test('scenarioLu : lecture gardée relue par un contributeur', r.ok && r.json === '{"scenes":[1]}');
r = post({ action: 'projet', idToken: 'lect' });
test('projet : le PDF lu est signalé (clé de lecture)', r.scenarios.fichiers.find(f => f.id === f1.id).lus[0] === cle && r.empreinte !== emp);
f1.updated += 60000;   // le PDF est remplacé sur le Drive
expirerListes();       // la liste Drive est gardée 5 min en cache : on simule son expiration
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
test('version 14 · droits envoyés à l’app : contributeur = consulter, fiches, remarques, questions, propositions', r.ok && JSON.stringify(r.droits) === JSON.stringify(['consulter', 'ficheDecor', 'remarque', 'poserQuestion', 'proposerCellule', 'proposerContexte', 'proposerSequence', 'repondreQuestion', 'noteFiche', 'commenter']));
r = post({ action: 'moi', idToken: 'ancien' });
test('version 14 · rôle « lecteur » resté dans UTILISATEURS : plus d’accès (rôle illisible)', !r.ok && r.code === 'NON_AUTORISE');
r = post({ action: 'moi', idToken: 'contrib' });
test('droits contributeur : consulter + propositions, sans personnes', r.droits.includes('consulter') && r.droits.includes('proposerCellule') && r.droits.includes('repondreQuestion') && !r.droits.includes('personnes') && !r.droits.includes('valider'));
r = post({ action: 'moi', idToken: 'admin' });
test('droits administrateur : tout, dont personnes et valider', ['consulter', 'proposerCellule', 'personnes', 'valider', 'colonnes', 'deposerFds'].every(d => r.droits.includes(d)));
for (const t of ['lect', 'contrib']) {
  r = post({ action: 'personnes', idToken: t });
  test('personnes : liste refusée à ' + t, !r.ok && r.code === 'REFUSE' && !r.personnes);
  r = post({ action: 'ajouterPersonne', idToken: t, email: 'pirate@test.fr', role: 'administrateur' });
  test('personnes : ' + t + ' ne peut pas s’ajouter un administrateur', !r.ok && r.code === 'REFUSE' && !SHEETS.UTILISATEURS.some(l => l[0] === 'pirate@test.fr'));
  r = post({ action: 'modifierPersonne', idToken: t, email: 'lect@test.fr', role: 'administrateur' });
  test('personnes : ' + t + ' ne peut pas changer un rôle', !r.ok && r.code === 'REFUSE' && SHEETS.UTILISATEURS[2][1] === 'Contributeur ');
}
r = post({ action: 'personnes', idToken: 'admin' });
test('personnes : liste lue par l’admin, telle qu’écrite (rôle illisible signalé)', r.ok && r.personnes.length === 5 && r.proprietaire === 'admin@test.fr'
  && r.personnes[0].email === 'admin@test.fr' && r.personnes[0].role === 'administrateur' && r.personnes[0].nom === 'Admin'
  && r.personnes[3].role === '' && r.personnes[3].roleEcrit === 'chef' && r.personnes[4].role === '' && r.personnes[4].roleEcrit === 'lecteur');
const J0 = SHEETS.JOURNAL.length;
const util = i => (SHEETS.UTILISATEURS[i] || []).map(affiche), users = () => SHEETS.UTILISATEURS.map(l => l.map(affiche));   // version 18 : les textes sont écrits avec l'apostrophe (texte forcé)
const jl = i => (SHEETS.JOURNAL[i < 0 ? SHEETS.JOURNAL.length + i : i] || []).map(affiche);
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: ' Nouvelle@Test.fr ', role: 'Administrateur', nom: 'Nouvelle' });
test('ajouter : un 2e administrateur nommé depuis l’app', r.ok && r.fait === 'ajouter' && r.personnes.some(p => p.email === 'nouvelle@test.fr' && p.role === 'administrateur' && p.nom === 'Nouvelle'));
test('ajouter : écrit dans UTILISATEURS (adresse en minuscules, note « ajouté par »)', users().some(l => l[0] === 'nouvelle@test.fr' && l[1] === 'administrateur' && /admin@test\.fr/.test(l[3])));
test('ajouter : noté dans JOURNAL', SHEETS.JOURNAL.length === J0 + 1 && jl(J0)[1] === 'admin@test.fr' && jl(J0)[2] === 'personne ajoutée' && jl(J0)[3] === 'UTILISATEURS');
r = post({ action: 'projet', idToken: 'nouvelle' });
test('le nouvel administrateur est reconnu tout de suite', r.ok && r.role === 'administrateur');
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: 'nouvelle@test.fr', role: 'contributeur' });
test('version 14 · ajouter : rôle « lecteur » refusé (plus que deux rôles)', (x => !x.ok && x.code === 'INVALIDE' && /administrateur ou contributeur/.test(x.message))(post({ action: 'ajouterPersonne', idToken: 'admin', email: 'lecteur@test.fr', role: 'lecteur' })));
test('ajouter : doublon refusé', !r.ok && r.code === 'DOUBLON');
for (const [e, ro, nom] of [['pas-une-adresse', 'contributeur', 'adresse invalide'], ['a@b', 'contributeur', 'adresse sans domaine'], ['x@test.fr', 'chef', 'rôle inconnu'], ['x@test.fr', '', 'rôle vide']]) {
  r = post({ action: 'ajouterPersonne', idToken: 'admin', email: e, role: ro });
  test('ajouter : ' + nom + ' refusé', !r.ok && r.code === 'INVALIDE');
}
r = post({ action: 'ajouterPersonne', idToken: 'admin', email: 'formule@test.fr', role: 'contributeur', nom: '=IMPORTXML("x")' });
test('ajouter : un nom commençant par = n’est jamais une formule', SHEETS.UTILISATEURS.some(l => affiche(l[0]) === 'formule@test.fr' && l[2] === "'=IMPORTXML(\"x\")"));
post({ action: 'retirerPersonne', idToken: 'admin', email: 'formule@test.fr' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'lect@test.fr', role: 'contributeur', nom: 'Lecteur Fictif' });
test('modifier : rôle et nom changés, deux lignes de JOURNAL', r.ok && util(2)[1] === 'contributeur' && util(2)[2] === 'Lecteur Fictif'
  && [jl(-2)[2], jl(-1)[2]].join() === 'rôle modifié,nom modifié' && jl(-2)[6] === 'Contributeur');
r = post({ action: 'moi', idToken: 'lect' });
test('modifier : le nouveau rôle s’applique à l’appel suivant', r.role === 'contributeur' && r.droits.includes('proposerCellule'));
post({ action: 'modifierPersonne', idToken: 'admin', email: 'lect@test.fr', role: 'contributeur' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'bizarre@test.fr', role: 'contributeur' });
test('modifier : un rôle illisible (« chef ») corrigé depuis l’app', r.ok && util(4)[1] === 'contributeur' && post({ action: 'moi', idToken: 'bizarre' }).role === 'contributeur');
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'absent@test.fr', role: 'contributeur' });
test('modifier : adresse absente refusée', !r.ok && r.code === 'INTROUVABLE');
r = post({ action: 'modifierPersonne', idToken: 'nouvelle', email: 'admin@test.fr', role: 'contributeur' });
test('propriétaire : ne peut pas être rétrogradé', !r.ok && r.code === 'PROTEGE' && SHEETS.UTILISATEURS[1][1] === 'Administrateur');
r = post({ action: 'retirerPersonne', idToken: 'nouvelle', email: 'admin@test.fr' });
test('propriétaire : ne peut pas être retiré', !r.ok && r.code === 'PROTEGE');
// un admin qui se retire lui-même ses droits
r = post({ action: 'modifierPersonne', idToken: 'nouvelle', email: 'nouvelle@test.fr', role: 'contributeur' });
test('un admin peut se rétrograder s’il en reste un autre ; réponse avec son nouveau rôle', r.ok && r.role === 'contributeur' && !r.droits.includes('personnes'));
r = post({ action: 'personnes', idToken: 'nouvelle' });
test('… et perd aussitôt l’écran Personnes', !r.ok && r.code === 'REFUSE');
// dernier administrateur (propriétaire différent)
ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'proprio@ailleurs.fr' });
r = post({ action: 'modifierPersonne', idToken: 'admin', email: 'admin@test.fr', role: 'contributeur' });
test('dernier administrateur : ne peut pas être rétrogradé', !r.ok && r.code === 'DERNIER_ADMIN');
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'admin@test.fr' });
test('dernier administrateur : ne peut pas être retiré', !r.ok && r.code === 'DERNIER_ADMIN');
ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'admin@test.fr' });
const n0 = SHEETS.UTILISATEURS.length;
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'NOUVELLE@test.fr' });
test('retirer : ligne supprimée, notée dans JOURNAL', r.ok && SHEETS.UTILISATEURS.length === n0 - 1 && !users().some(l => l[0] === 'nouvelle@test.fr') && jl(-1)[2] === 'personne retirée');
r = post({ action: 'projet', idToken: 'nouvelle' });
test('retirer : la personne retirée est refusée', !r.ok && r.code === 'NON_AUTORISE');
r = post({ action: 'retirerPersonne', idToken: 'admin', email: 'nouvelle@test.fr' });
test('retirer : deux fois de suite, refus propre', !r.ok && r.code === 'INTROUVABLE');
test('le dépouillement n’est jamais modifié par l’écran Personnes', JSON.stringify(SHEETS.DEPOUILLEMENT.slice(0, 14)) === JSON.stringify(pad(FIX.tabs.DEPOUILLEMENT, 20)));

// ---------- jalon 3 : propositions, validation, conflits, journal, annulation ----------
const DEP0 = JSON.stringify(SHEETS.DEPOUILLEMENT);
const H = SHEETS.DEPOUILLEMENT[0];
const ci = nom => H.indexOf(nom);
const lig = seq => SHEETS.DEPOUILLEMENT.findIndex((r, i) => i > 0 && affiche(r[0]) === seq) + 1;      // numéro de ligne du Sheet
const cel = (seq, col) => affiche(SHEETS.DEPOUILLEMENT[lig(seq) - 1][ci(col)]);
const prop = (t, o) => post(Object.assign({ action: 'proposer', idToken: t, type: 'cellule', seqColonne: 'SEQUENCE', champ: 'cellule' }, o));
const soum = () => { const t = SHEETS.SOUMISSIONS; const h = t[0].map(String); return t.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, affiche(r[i])]))); };
const jrn = () => { const t = SHEETS.JOURNAL; const h = t[0].map(String); return t.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, affiche(r[i])]))); };

r = prop('ancien', { seq: '1', ligne: lig('1'), colonne: 'ACCESSOIRES', avant: 'Clé à molette, chiffon.', texte: 'Clé à molette.' });
test('proposer : refusé à un ancien lecteur (sans accès), rien écrit', !r.ok && r.code === 'NON_AUTORISE' && SHEETS.SOUMISSIONS.length === 1);
r = prop('contrib', { seq: '1', ligne: lig('1'), colonne: 'ACCESSOIRES', avant: 'Clé à molette, chiffon.', texte: 'Clé à molette, chiffon, bidon d’huile.', motif: 'Vu en lecture' });
const P1 = r.id;
test('proposer : contributeur, proposition en attente', r.ok && r.fait === 'propose' && /^P/.test(P1) && r.attente.length === 1 && r.attente[0].colonne === 'ACCESSOIRES');
test('proposer : colonnes TYPE, LIGNE, COMMENTAIRES, DONNEES ajoutées à SOUMISSIONS', ['TYPE', 'LIGNE', 'COMMENTAIRES', 'DONNEES'].every(c => SHEETS.SOUMISSIONS[0].includes(c)) && SHEETS.SOUMISSIONS[0][0] === 'ID');
test('proposer : ligne SOUMISSIONS complète', (s => s.ID === P1 && s.EMAIL === 'contrib@test.fr' && s.SEQUENCE === '1' && s.COLONNE === 'ACCESSOIRES' && s['TEXTE ACTUEL'] === 'Clé à molette, chiffon.'
  && s['NOUVEAU TEXTE'] === 'Clé à molette, chiffon, bidon d’huile.' && s.MOTIF === 'Vu en lecture' && s.STATUT === 'en attente')(soum()[0]));
test('proposer : le dépouillement n’est pas touché avant validation', JSON.stringify(SHEETS.DEPOUILLEMENT) === DEP0);
r = prop('contrib', { seq: '1', ligne: lig('1'), colonne: 'ACCESSOIRES', avant: 'Ancien texte vu sur le téléphone', texte: 'X' });
test('proposer : cellule changée depuis la lecture → conflit, texte actuel renvoyé', !r.ok && r.code === 'CONFLIT' && r.actuel === 'Clé à molette, chiffon.');
r = prop('contrib', { seq: '1', ligne: lig('1'), colonne: 'SEQUENCE', avant: '1', texte: '1 A' });
test('proposer : le numéro de séquence ne se change pas en cellule', !r.ok && r.code === 'INVALIDE');
r = prop('contrib', { seq: '1', ligne: lig('1'), colonne: 'ACCESSOIRES', avant: 'Clé à molette, chiffon.', texte: ' Clé à molette, chiffon.  ' });
test('proposer : texte identique refusé', !r.ok && r.code === 'INCHANGE');
r = prop('contrib', { seq: '999', ligne: 3, colonne: 'ACCESSOIRES', avant: '', texte: 'X' });
test('proposer : séquence absente du Sheet → conflit', !r.ok && r.code === 'CONFLIT' && /999/.test(r.message));
r = prop('contrib', { seq: '1', ligne: lig('1'), colonne: 'COLONNE INVENTEE', avant: '', texte: 'X' });
test('proposer : colonne absente → conflit', !r.ok && r.code === 'CONFLIT');
r = post({ action: 'projet', idToken: 'lect' });
test('version 18 · projet : un contributeur ne reçoit que ses propres propositions en attente', r.ok && r.attente.length === 0);
r = post({ action: 'projet', idToken: 'contrib' });
test('projet : propositions en attente envoyées à part (empreinte inchangée)', r.ok && r.attente.length === 1 && r.empreinte === post({ action: 'projet', idToken: 'lect' }).empreinte);
r = post({ action: 'propositions', idToken: 'lect' });
test('propositions : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'propositions', idToken: 'admin' });
test('propositions : liste lue par un administrateur, texte actuel du Sheet, pas de conflit', r.ok && r.propositions.length === 1 && r.propositions[0].actuel === 'Clé à molette, chiffon.' && !r.propositions[0].conflit && r.limite === 30);

// jalon 4 : une colonne QUESTIONS du dépouillement est une cellule comme les autres (réponse d'un contributeur = proposition)
r = prop('contrib', { seq: '2', ligne: lig('2'), colonne: 'QUESTIONS MES', avant: 'Quel modèle de téléphone ?', texte: 'Quel modèle de téléphone ?\nRéponse : un vieux modèle à clapet.' });
test('jalon 4 · colonne QUESTIONS : la réponse d’un contributeur devient une proposition, rien écrit', r.ok && r.fait === 'propose' && cel('2', 'QUESTIONS MES') === 'Quel modèle de téléphone ?');
post({ action: 'retirerProposition', idToken: 'contrib', id: r.id });
r = prop('admin', { seq: '2', ligne: lig('2'), colonne: 'QUESTIONS MES', avant: 'Quel modèle de téléphone ?', texte: 'Quel modèle de téléphone ?\nRéponse : un vieux modèle à clapet.' });
const JQ = jrn()[jrn().length - 1];
test('jalon 4 · colonne QUESTIONS : un administrateur écrit directement, noté dans JOURNAL', r.ok && r.fait === 'ecrit' && cel('2', 'QUESTIONS MES') === 'Quel modèle de téléphone ?\nRéponse : un vieux modèle à clapet.'
  && JQ.ACTION === 'modification directe' && JQ.ONGLET === 'DEPOUILLEMENT' && JQ.AVANT === 'Quel modèle de téléphone ?' && JQ.SEQUENCE === '2' && JQ.COLONNE === 'QUESTIONS MES' && +JQ.LIGNE === lig('2'));

// validation par l'administrateur
r = post({ action: 'decider', idToken: 'contrib', id: P1, decision: 'valider' });
test('valider : refusé à un contributeur', !r.ok && r.code === 'REFUSE' && cel('1', 'ACCESSOIRES') === 'Clé à molette, chiffon.');
r = post({ action: 'decider', idToken: 'admin', id: P1, decision: 'valider' });
test('valider : texte écrit tel quel dans la bonne cellule', r.ok && r.statut === 'validée' && cel('1', 'ACCESSOIRES') === 'Clé à molette, chiffon, bidon d’huile.');
test('vitesse : la validation renvoie la cellule écrite (l’app n’a pas à tout relire)', r.cellule && r.cellule.ligne === lig('1') && r.cellule.col === ci('ACCESSOIRES') && r.cellule.texte === 'Clé à molette, chiffon, bidon d’huile.' && !r.dep);
test('valider : SOUMISSIONS mise à jour (statut, décidé par, texte écrit)', (s => s.STATUT === 'validée' && s['DECIDE PAR'] === 'admin@test.fr' && s['TEXTE ECRIT'] === 'Clé à molette, chiffon, bidon d’huile.' && s['DECIDE LE'])(soum()[0]));
test('valider : JOURNAL (avant, après, n° de proposition)', (j => j.ACTION === 'proposition validée' && j.AVANT === 'Clé à molette, chiffon.' && j.APRES === 'Clé à molette, chiffon, bidon d’huile.' && j.SOUMISSION === P1)(jrn()[jrn().length - 1]));
r = post({ action: 'decider', idToken: 'admin', id: P1, decision: 'valider' });
test('valider : deux fois de suite refusé proprement', !r.ok && r.code === 'DEJA_DECIDE');

// texte « tel quel » : date, nombre, formule
r = prop('contrib', { seq: '4', ligne: lig('4'), colonne: 'DATE TOURNAGE', champ: 'tournage', avant: '', texte: '01/04/2027' });
test('jalon 4 · DATE TOURNAGE : refusée à un contributeur (elle vient des FDS)', !r.ok && r.code === 'REFUSE' && /feuilles de service/.test(r.message));
r = prop('admin', { seq: '4', ligne: lig('4'), colonne: 'DATE TOURNAGE', avant: '', texte: '01/04/2027' });
test('jalon 4 · DATE TOURNAGE : refusée aussi à un administrateur', !r.ok && r.code === 'REFUSE' && cel('4', 'DATE TOURNAGE') === '');
r = post({ action: 'proposer', idToken: 'admin', type: 'ajout', seqColonne: 'SEQUENCE', apres: '1', apresLigne: lig('1'), valeurs: { SEQUENCE: '1 Z', 'DATE TOURNAGE': '02/02/2027' } });
test('jalon 4 · DATE TOURNAGE : refusée dans une séquence ajoutée', !r.ok && r.code === 'REFUSE' && !lig('1 Z'));
r = prop('contrib', { seq: '4', ligne: lig('4'), colonne: 'NOTES', avant: '', texte: '01/04/2027' });
const P2 = r.id;
post({ action: 'decider', idToken: 'admin', id: P2, decision: 'valider' });
test('date : écrite comme texte (apostrophe), affichée telle que tapée', SHEETS.DEPOUILLEMENT[lig('4') - 1][ci('NOTES')] === "'01/04/2027" && cel('4', 'NOTES') === '01/04/2027');
SHEETS.DEPOUILLEMENT[lig('4') - 1][ci('NOTES')] = '';
r = prop('contrib', { seq: '3', ligne: lig('3'), colonne: 'ACCESSOIRES', avant: '', texte: '=IMPORTXML("http://x")' });
post({ action: 'decider', idToken: 'admin', id: r.id, decision: 'valider' });
test('formule : jamais exécutée, écrite comme texte', SHEETS.DEPOUILLEMENT[lig('3') - 1][ci('ACCESSOIRES')] === "'=IMPORTXML(\"http://x\")" && cel('3', 'ACCESSOIRES') === '=IMPORTXML("http://x")');

// correction par l'administrateur avant validation : le journal garde les deux
r = prop('contrib', { seq: '201', ligne: lig('201'), colonne: 'ACCESSOIRES', avant: 'Pied de biche.', texte: 'Pied de biche, lampe torche' });
r = post({ action: 'decider', idToken: 'admin', id: r.id, decision: 'valider', texte: 'Pied de biche, lampe torche (x2).' });
test('correction : texte corrigé écrit, statut « validée avec correction »', r.ok && r.statut === 'validée avec correction' && cel('201', 'ACCESSOIRES') === 'Pied de biche, lampe torche (x2).');
test('correction : JOURNAL garde le texte proposé et le texte écrit', (j => j.ACTION === 'proposition validée avec correction' && j['TEXTE PROPOSE'] === 'Pied de biche, lampe torche' && j.APRES === 'Pied de biche, lampe torche (x2).')(jrn()[jrn().length - 1]));

// conflit : la cellule change dans le Sheet entre la proposition et la validation
r = prop('contrib', { seq: '4 B', ligne: lig('4 B'), colonne: 'NOTES', avant: 'Raccord 4.', texte: 'Raccord 4 : même enveloppe.' });
const P3 = r.id;
SHEETS.DEPOUILLEMENT[lig('4 B') - 1][ci('NOTES')] = 'Raccord 4. Vu avec la scripte.';        // modifié directement dans le Sheet
r = post({ action: 'propositions', idToken: 'admin' });
test('conflit : signalé dans la file d’attente avec le texte actuel', (p => p.conflit && p.actuel === 'Raccord 4. Vu avec la scripte.')(r.propositions.find(p => p.id === P3)));
r = post({ action: 'decider', idToken: 'admin', id: P3, decision: 'valider' });
test('conflit : validation refusée, rien écrit', !r.ok && r.code === 'CONFLIT' && r.actuel === 'Raccord 4. Vu avec la scripte.' && r.avant === 'Raccord 4.' && cel('4 B', 'NOTES') === 'Raccord 4. Vu avec la scripte.');
test('conflit : la proposition reste en attente', soum().find(s => s.ID === P3).STATUT === 'en attente');
r = post({ action: 'decider', idToken: 'admin', id: P3, decision: 'valider', force: true, texte: 'Raccord 4. Vu avec la scripte. Même enveloppe.' });
test('conflit : l’admin peut écrire en connaissance de cause (texte fusionné)', r.ok && cel('4 B', 'NOTES') === 'Raccord 4. Vu avec la scripte. Même enveloppe.' && jrn()[jrn().length - 1].AVANT === 'Raccord 4. Vu avec la scripte.');

// des lignes ajoutées au-dessus entre-temps : la séquence est retrouvée par son numéro
r = prop('contrib', { seq: '302', ligne: lig('302'), colonne: 'ACCESSOIRES', avant: 'Valise, enveloppe kraft.', texte: 'Valise, enveloppe kraft, passeport.' });
const P4 = r.id;
SHEETS.DEPOUILLEMENT.splice(1, 0, ['0', 'J0', 'INT / JOUR', 'LYON', 'PROLOGUE'].concat(Array(15).fill('')));     // ligne insérée en haut dans le Sheet
r = post({ action: 'decider', idToken: 'admin', id: P4, decision: 'valider' });
test('ligne déplacée : écrit dans la bonne ligne (retrouvée par le numéro de séquence)', r.ok && cel('302', 'ACCESSOIRES') === 'Valise, enveloppe kraft, passeport.' && +jrn()[jrn().length - 1].LIGNE === lig('302'));
SHEETS.DEPOUILLEMENT.splice(1, 1);

// refuser, commenter, retirer
r = prop('contrib', { seq: '202', ligne: lig('202'), colonne: 'ACCESSOIRES', avant: 'Thermos.', texte: 'Thermos rouge.' });
const P5 = r.id;
r = post({ action: 'commenterProposition', idToken: 'ancien', id: P5, texte: 'Je vote pour' });
test('commenter : refusé à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE');
r = post({ action: 'commenterProposition', idToken: 'contrib', id: P5, texte: 'Rouge comme dans l’ép. 1.' });
test('commenter : contributeur, commentaire daté et signé', r.ok && /contrib@test\.fr : Rouge comme dans l’ép\. 1\./.test(soum().find(s => s.ID === P5).COMMENTAIRES));
r = post({ action: 'decider', idToken: 'admin', id: P5, decision: 'refuser', raison: 'Raccord : il est bleu.' });
test('refuser : statut refusée, cellule intacte ; jalon 4b : plus de champ « Raison »', r.ok && (s => s.STATUT === 'refusée' && !/Refus :/.test(s.COMMENTAIRES))(soum().find(s => s.ID === P5)) && cel('202', 'ACCESSOIRES') === 'Thermos.');
r = prop('contrib', { seq: '203', ligne: lig('203'), colonne: 'ACCESSOIRES', avant: 'Dossier.', texte: 'Dossier rouge.' });
const P6 = r.id;
r = post({ action: 'retirerProposition', idToken: 'admin', id: P6 });
test('retirer : seulement par son auteur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'retirerProposition', idToken: 'contrib', id: P6 });
test('retirer : par son auteur, statut retirée', r.ok && soum().find(s => s.ID === P6).STATUT === 'retirée' && !r.attente.some(a => a.id === P6));

// administrateur : écriture directe ou file d'attente
r = prop('admin', { seq: '204', ligne: lig('204'), colonne: 'ACCESSOIRES', avant: '', texte: 'Menottes.' });
test('admin : écrit directement, « modification directe » dans JOURNAL', r.ok && r.fait === 'ecrit' && cel('204', 'ACCESSOIRES') === 'Menottes.' && jrn()[jrn().length - 1].ACTION === 'modification directe');
test('vitesse : l’écriture directe renvoie la cellule écrite et la file d’attente', r.cellule && r.cellule.ligne === lig('204') && r.cellule.col === ci('ACCESSOIRES') && r.cellule.texte === 'Menottes.' && Array.isArray(r.attente));
r = prop('admin', { seq: '204', ligne: lig('204'), colonne: 'NOTES', avant: '', texte: 'Écrit malgré file.', file: true });
test('jalon 4 · file d’attente retirée : un administrateur écrit toujours directement', r.ok && r.fait === 'ecrit' && cel('204', 'NOTES') === 'Écrit malgré file.');
SHEETS.DEPOUILLEMENT[lig('204') - 1][ci('NOTES')] = '';
const P7 = prop('contrib', { seq: '204', ligne: lig('204'), colonne: 'NOTES', avant: '', texte: 'À valider plus tard.' }).id;

// journal et annulation
r = post({ action: 'journal', idToken: 'lect' });
test('journal : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'journal', idToken: 'admin' });
const eQ = r.journal.find(e => e.action === 'modification directe' && e.colonne === 'QUESTIONS MES');
test('journal : lu par un administrateur, le plus récent d’abord, écriture annulable', r.ok && r.journal[0].n > r.journal[1].n && eQ && eQ.annulable && !r.journal.find(e => e.action === 'personne ajoutée').annulable);
r = post({ action: 'annuler', idToken: 'contrib', n: eQ.n, seqColonne: 'SEQUENCE' });
test('annuler : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'annuler', idToken: 'admin', n: eQ.n, seqColonne: 'SEQUENCE' });
test('annuler : l’admin remet le texte d’avant, noté dans JOURNAL', r.ok && cel('2', 'QUESTIONS MES') === 'Quel modèle de téléphone ?' && (j => j.ACTION === 'annulation' && /^E\d/.test(eQ.id) && j.SOUMISSION === eQ.id)(jrn()[jrn().length - 1]));
test('vitesse : l’annulation renvoie la cellule remise', r.cellule && r.cellule.ligne === lig('2') && r.cellule.texte === 'Quel modèle de téléphone ?');
test('annuler : l’écriture annulée n’est plus annulable', !r.journal.find(e => e.n === eQ.n).annulable && r.journal.find(e => e.n === eQ.n).annulePar === 'admin@test.fr');
r = post({ action: 'annuler', idToken: 'admin', n: eQ.n, seqColonne: 'SEQUENCE' });
test('annuler : deux fois refusé', !r.ok && r.code === 'DEJA_DECIDE');
const eA = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'modification directe' && e.colonne === 'ACCESSOIRES');
SHEETS.DEPOUILLEMENT[lig('204') - 1][ci('ACCESSOIRES')] = 'Menottes, gyrophare.';
r = post({ action: 'annuler', idToken: 'admin', n: eA.n, seqColonne: 'SEQUENCE' });
test('annuler : cellule modifiée depuis → conflit, rien changé', !r.ok && r.code === 'CONFLIT' && cel('204', 'ACCESSOIRES') === 'Menottes, gyrophare.');

// ajout et suppression de séquence par proposition
r = post({ action: 'proposer', idToken: 'contrib', type: 'ajout', seqColonne: 'SEQUENCE', apres: '1', apresLigne: lig('1'), valeurs: { SEQUENCE: '1 A', DECOR: 'GARAGE', 'SOUS-DECOR': 'BUREAU', ACTION: 'LEA téléphone.' }, motif: 'Ajout scénario V2' });
const P8 = r.id;
test('ajout : proposition en attente, rien inséré', r.ok && r.fait === 'propose' && !lig('1 A') && (s => s.TYPE === 'ajout de séquence' && s.SEQUENCE === '1 A' && /DECOR : GARAGE/.test(s['NOUVEAU TEXTE']))(soum().find(s => s.ID === P8)));
r = post({ action: 'proposer', idToken: 'contrib', type: 'ajout', seqColonne: 'SEQUENCE', apres: '1', apresLigne: lig('1'), valeurs: { SEQUENCE: '2', DECOR: 'X' } });
test('ajout : numéro déjà dans le Sheet refusé', !r.ok && r.code === 'EXISTE');
r = post({ action: 'proposer', idToken: 'contrib', type: 'ajout', seqColonne: 'SEQUENCE', apres: '1', valeurs: { DECOR: 'X' } });
test('ajout : sans numéro refusé', !r.ok && r.code === 'INVALIDE');
const nAvant = SHEETS.DEPOUILLEMENT.length;
r = post({ action: 'decider', idToken: 'admin', id: P8, decision: 'valider' });
test('ajout validé : ligne insérée juste après la séquence 1, texte tel quel', r.ok && SHEETS.DEPOUILLEMENT.length === nAvant + 1 && lig('1 A') === lig('1') + 1 && cel('1 A', 'SOUS-DECOR') === 'BUREAU' && cel('1 A', 'ACCESSOIRES') === '');
test('vitesse : l’ajout validé renvoie la ligne insérée (après la ligne de la séq. 1, valeurs affichées)', r.ligneAjoutee && r.ligneAjoutee.apres === lig('1') && r.ligneAjoutee.valeurs[ci('SOUS-DECOR')] === 'BUREAU' && r.ligneAjoutee.valeurs.length === SHEETS.DEPOUILLEMENT[0].length);
test('ajout validé : couleur de fond effacée (pas devinée), noté dans JOURNAL', BGDEP['DEPOUILLEMENT:' + lig('1 A') + ':1'] === null && (j => j.ACTION === 'séquence ajoutée' && j.SEQUENCE === '1 A' && j.SOUMISSION === P8)(jrn()[jrn().length - 1]));
r = post({ action: 'proposer', idToken: 'contrib', type: 'suppression', seqColonne: 'SEQUENCE', seq: '1 A', ligne: lig('1 A'), motif: 'Coupée au montage' });
const P9 = r.id;
test('suppression : proposition en attente, contenu de la ligne gardé', r.ok && lig('1 A') && /SOUS-DECOR : BUREAU/.test(soum().find(s => s.ID === P9)['TEXTE ACTUEL']));
SHEETS.DEPOUILLEMENT[lig('1 A') - 1][ci('NOTES')] = 'Finalement gardée ?';
r = post({ action: 'decider', idToken: 'admin', id: P9, decision: 'valider' });
test('suppression : ligne modifiée depuis → conflit, rien supprimé', !r.ok && r.code === 'CONFLIT' && lig('1 A') > 0);
SHEETS.DEPOUILLEMENT[lig('1 A') - 1][ci('NOTES')] = '';
r = post({ action: 'decider', idToken: 'admin', id: P9, decision: 'valider' });
test('suppression validée : ligne retirée, notée dans JOURNAL', r.ok && !lig('1 A') && SHEETS.DEPOUILLEMENT.length === nAvant && jrn()[jrn().length - 1].ACTION === 'séquence supprimée');
test('vitesse : la suppression validée renvoie le numéro de la ligne retirée', r.ligneSupprimee === lig('1') + 1);

// limite d'envois par personne
SHEETS.PARAMETRES = FIX.tabs.PARAMETRES.concat([['LIMITE ENVOIS PAR JOUR', '3', '']]);
r = prop('contrib', { seq: '301', ligne: lig('301'), colonne: 'ACCESSOIRES', avant: 'Valise.', texte: 'Valise cabine.' });
test('limite : atteinte (3 par jour), refus clair', !r.ok && r.code === 'LIMITE' && /3 envois par jour/.test(r.message));
r = prop('admin', { seq: '307', ligne: lig('307'), colonne: 'NOTES', avant: '', texte: 'Admin.' });
test('limite : pas pour un administrateur', r.ok);
Object.keys(cacheStore).filter(k => /^envois_/.test(k)).forEach(k => delete cacheStore[k]);   // compteur en cache expiré
r = prop('contrib', { seq: '305', ligne: lig('305'), colonne: 'ACCESSOIRES', avant: '', texte: 'Encore.' });
test('limite : recomptée depuis SOUMISSIONS et JOURNAL quand le cache a expiré', !r.ok && r.code === 'LIMITE');
post({ action: 'retirerProposition', idToken: 'admin', id: r.id });
test('limite : relue dans PARAMETRES', post({ action: 'propositions', idToken: 'admin' }).limite === 3);

SHEETS.PARAMETRES = FIX.tabs.PARAMETRES;   // limite d'envois remise par défaut
// jalon 4b : alertes selon « Mes e-mails » (défauts : admin Toutes, contributeur Me concerne), groupées
MAILS.length = 0;
r = prop('contrib', { seq: '301', ligne: lig('301'), colonne: 'ACCESSOIRES', avant: 'Valise.', texte: 'Valise cabine.' });
test('alerte : e-mail tout de suite à l’admin (Toutes par défaut), sans automatismes', r.ok && MAILS.length === 1 && MAILS[0].to === 'admin@test.fr' && /Proposition à valider · Séq\. 301/.test(MAILS[0].sujet) && /Valise cabine/.test(MAILS[0].corps));
test('alerte : expéditeur « Dépouillement {PROJET} », « Bonjour {NOM} », pas de rôle cité', /^Dépouillement /.test(MAILS[0].nom) && /^Bonjour Admin,/.test(MAILS[0].corps) && !/administrat|contribut|lecteur/i.test(MAILS[0].corps) && /<br>/.test(MAILS[0].html));
prop('admin', { seq: '301', ligne: lig('301'), colonne: 'NOTES', avant: '', texte: 'x' });
test('alerte : jamais pour ses propres actions ; contributeur « Me concerne » pas prévenu d’une modification', MAILS.length === 1);
SHEETS.DEPOUILLEMENT[lig('301') - 1][ci('NOTES')] = '';
r = post({ action: 'mesEmails', idToken: 'admin' });
test('Mes e-mails : lecture (défaut admin : récap oui, toutes) + quota pour l’admin', r.ok && r.emails.recap === true && r.emails.alertes === 'toutes' && r.emails.defaut === true && typeof r.quota === 'number');
r = post({ action: 'mesEmails', idToken: 'lect' });
test('Mes e-mails : défaut contributeur = pas de récap, « me concerne », récap à 8 h, aucun décor suivi, pas de quota', r.ok && r.emails.recap === false && r.emails.alertes === 'concerne' && r.emails.heure === 8 && r.emails.decors.length === 0 && r.quota === undefined);
r = post({ action: 'mesEmails', idToken: 'admin', alertes: 'aucune' });
test('Mes e-mails : choix écrit dans UTILISATEURS (colonnes RECAP, ALERTES)', r.ok && r.emails.alertes === 'aucune' && SHEETS.UTILISATEURS[0][4] === 'RECAP' && SHEETS.UTILISATEURS[1][4] === 'OUI' && SHEETS.UTILISATEURS[1][5] === 'AUCUNE');
r = post({ action: 'mesEmails', idToken: 'admin', alertes: 'nimporte' });
test('Mes e-mails : choix inconnu refusé', !r.ok && r.code === 'INVALIDE');
prop('contrib', { seq: '307', ligne: lig('307'), colonne: 'ACCESSOIRES', avant: '', texte: 'Poubelle.' });
test('alerte : « Aucune » = aucun e-mail', MAILS.length === 1);
post({ action: 'mesEmails', idToken: 'admin', alertes: 'toutes' });
// alertes groupées (automatismes installés) : envoi après 10 min sans événement, au plus tard 30 min après le premier
const alProps = () => Object.keys(PROPS).filter(k => /^AL_/.test(k));
const vieillir = min => alProps().forEach(k => { const v = PROPS[k]; delete PROPS[k]; const t = Number(k.split('_')[1]) - min * 60000; PROPS['AL_' + t + '_' + k.split('_')[2]] = v; });
PROPS.ALERTES_DIFFEREES = '1'; PROPS.ALERTES = '[]'; MAILS.length = 0;
prop('contrib', { seq: '302', ligne: lig('302'), colonne: 'ACCESSOIRES', avant: cel('302', 'ACCESSOIRES'), texte: 'Sac de sport.' });
prop('contrib', { seq: '311 BIS', ligne: lig('311 BIS'), colonne: 'ACCESSOIRES', avant: cel('311 BIS', 'ACCESSOIRES'), texte: 'Parapluie.' });
test('alerte groupée : rien envoyé pendant l’appel, 2 événements gardés', MAILS.length === 0 && alProps().length === 2);
ctx.envoyerAlertes();
test('alerte groupée : moins de 10 min sans événement → on attend', MAILS.length === 0 && alProps().length === 2 && !PROPS.ALERTES);
vieillir(11);
ctx.envoyerAlertes();
test('alerte groupée : 10 min de calme → un seul e-mail avec les 2 nouveautés, file vidée', MAILS.length === 1 && /2 nouveautés/.test(MAILS[0].sujet) && /Séq|séquence 302/.test(MAILS[0].corps) && /311 BIS/.test(MAILS[0].corps) && alProps().length === 0);
ctx.envoyerAlertes();
test('alerte groupée : déclencheur sans événement, rien envoyé', MAILS.length === 1);
MAILS.length = 0;
for (let i = 0; i < 8; i++) ctx.evenement_({ type: 'remarque', auteur: 'lect@test.fr', texte: 'Remarque ' + i });
vieillir(31);
ctx.evenement_({ type: 'remarque', auteur: 'lect@test.fr', texte: 'Remarque récente' });
ctx.envoyerAlertes();
test('alerte groupée : envoyée au plus tard 30 min après le premier événement, même si ça continue', MAILS.length === 1 && /9 nouveautés/.test(MAILS[0].sujet));
test('alerte groupée : liste limitée à 6 lignes + « et 3 autres »', (MAILS[0].corps.match(/^- /gm) || []).length === 6 && /et 3 autres/.test(MAILS[0].corps));
delete PROPS.ALERTES_DIFFEREES; MAILS.length = 0;
// « Me concerne » : le contributeur est prévenu quand on décide de SA proposition
const PVR = soum().find(s => s.SEQUENCE === '302' && s.STATUT === 'en attente').ID;
post({ action: 'decider', idToken: 'admin', id: PVR, decision: 'refuser' });
test('alerte « Me concerne » : proposition refusée → e-mail à son auteur seulement', MAILS.length === 1 && MAILS[0].to === 'contrib@test.fr' && /Proposition refusée/.test(MAILS[0].sujet) && /ta proposition/.test(MAILS[0].corps));
for (const sq of ['311 BIS']) { const x = soum().find(s => s.SEQUENCE === sq && s.STATUT === 'en attente'); if (x) post({ action: 'retirerProposition', idToken: 'contrib', id: x.ID }); }
// quota Gmail épuisé : rien n'est envoyé, c'est compté
QUOTA.n = 0; MAILS.length = 0;
prop('contrib', { seq: '203', ligne: lig('203'), colonne: 'GRAPHISME', avant: cel('203', 'GRAPHISME'), texte: 'Quota.' });
test('quota Gmail atteint : pas d’e-mail, compté pour l’admin', MAILS.length === 0 && post({ action: 'mesEmails', idToken: 'admin' }).perdus === 1);
QUOTA.n = 1000;
{ const x = soum().find(s => s.SEQUENCE === '203' && s['NOUVEAU TEXTE'] === 'Quota.' && s.STATUT === 'en attente'); if (x) post({ action: 'retirerProposition', idToken: 'contrib', id: x.ID }); }
// récap journalier : à chacun selon son choix, « À valider » seulement pour les administrateurs
MAILS.length = 0;
ctx.recapQuotidien(7);
test('version 14 · récap : rien à 7 h (heure par défaut : 8 h)', MAILS.length === 0);
ctx.recapQuotidien(8);
test('récap : seulement à ceux qui l’ont choisi (admin par défaut)', MAILS.length === 1 && MAILS[0].to === 'admin@test.fr' && /Récap dépouillement du \d\d\/\d\d\/\d{4}/.test(MAILS[0].sujet));
test('récap : À valider, Modifications validées, listes de 6 lignes au plus', /À valider \(\d+\)/.test(MAILS[0].corps) && /Séq\. 301/.test(MAILS[0].corps) && /Modifications validées \(\d+\)/.test(MAILS[0].corps)
  && MAILS[0].corps.split('\n\n').every(b => (b.match(/^- /gm) || []).length <= 6));
post({ action: 'mesEmails', idToken: 'contrib', recap: true });
MAILS.length = 0;
ctx.recapQuotidien(8);
const RC = MAILS.find(m => m.to === 'contrib@test.fr');
test('récap : un contributeur qui l’a choisi le reçoit, sans « À valider »', MAILS.length === 2 && RC && !/À valider/.test(RC.corps) && /Modifications validées/.test(RC.corps));
post({ action: 'mesEmails', idToken: 'contrib', recap: false });

// photos du dépouillement et comparaison
r = post({ action: 'prendrePhoto', idToken: 'contrib' });
test('photo : refusée à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'prendrePhoto', idToken: 'admin' });
const VERS = ROOT.folders.find(f => f.name === 'VERSIONS');
const photos = () => VERS.files.filter(f => /^depouillement-/.test(f.name)), copies = () => VERS.files.filter(f => !f.trashed && /^Copie complète /.test(f.name));
test('photo : prise par un admin dans VERSIONS à côté du Sheet', r.ok && r.photo.prise && VERS && photos().length === 1 && r.photos.length === 1);
ctx.photoQuotidienne();
test('photo quotidienne : rien de nouveau si le dépouillement n’a pas changé', photos().length === 1);
test('version 18 · photo quotidienne : le Sheet entier est copié dans VERSIONS (tous les onglets)', copies().length === 1 && copies()[0].mime === 'application/vnd.google-apps.spreadsheet' && /^Copie complète \d{4}-\d\d-\d\d · TEST Jalon 1$/.test(copies()[0].name));
SHEETS.DEPOUILLEMENT[1][ci('NOTES')] = 'Changé pour la photo.';
VERS.files[0].name = VERS.files[0].name.replace(/\d{4}-(\d{2})-(\d{2})/, '2026-01-01');
ctx.photoQuotidienne();
test('photo quotidienne : nouvelle photo quand le dépouillement change', photos().length === 2);
test('version 18 · copie complète : pas une deuxième dans la même semaine', copies().length === 1);
{ // huit copies plus anciennes : la neuvième est faite au bout d'une semaine, la plus ancienne part à la corbeille
  const jourAvant = n => { const d = new Date(Date.now() - n * 86400000); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  copies()[0].name = 'Copie complète ' + jourAvant(7) + ' · TEST Jalon 1';
  for (let k = 2; k <= 8; k++) file('Copie complète ' + jourAvant(7 * k) + ' · TEST Jalon 1', 'application/vnd.google-apps.spreadsheet', VERS, Buffer.from(''));
  ctx.photoQuotidienne();
  test('version 18 · copie complète : une par semaine, les 8 dernières gardées', copies().length === 8 && copies().some(f => f.name.includes(jourAvant(0))) && !copies().some(f => f.name.includes(jourAvant(56))));
}
r = post({ action: 'projet', idToken: 'lect' });
test('projet : liste des photos, la plus récente d’abord', r.photos.length === 2 && r.photos[0].nom > r.photos[1].nom);
const ph = post({ action: 'photo', idToken: 'lect', id: r.photos[1].id });
test('photo : relue par un contributeur (texte affiché + couleurs)', ph.ok && (j => j.dep.valeurs[0][0] === 'SEQUENCE' && j.dep.valeurs[1][ci('NOTES')] === '' && Object.keys(j.dep.fonds).length > 0)(JSON.parse(ph.json)));
r = post({ action: 'photo', idToken: 'lect', id: copies()[0].id });
test('version 18 · photo : la copie complète du Sheet ne se lit pas par l’app', !r.ok && r.code === 'INTROUVABLE');
r = post({ action: 'photo', idToken: 'lect', id: PDFS[1].id });
test('photo : un fichier hors du dossier VERSIONS est refusé', !r.ok && r.code === 'INTROUVABLE');
SHEETS.DEPOUILLEMENT[1][ci('NOTES')] = '';

// automatismes
ctx.installerAutomatismes(); ctx.installerAutomatismes();
test('automatismes : photo à 3 h, récap vérifié chaque heure (version 14) et alertes vérifiées toutes les 5 min, installés une seule fois', TRIGGERS.length === 3 && TRIGGERS.find(t => t.h === 'envoyerAlertes').minutes === 5 && PROPS.ALERTES_DIFFEREES === '1' && TRIGGERS.find(t => t.h === 'photoQuotidienne').heure === 3 && TRIGGERS.find(t => t.h === 'recapQuotidien').heures === 1 && PROPS.RECAP_HORAIRE === '1');
r = post({ action: 'decider', idToken: 'admin', id: P7, decision: 'refuser' });
test('refuser sans raison : accepté', r.ok);

// ---------- jalon 4 ----------
// mode Modifier : plusieurs champs en un seul appel
r = post({ action: 'proposerLot', idToken: 'contrib', lot: [
  { type: 'cellule', seqColonne: 'SEQUENCE', champ: 'cellule', seq: '203', ligne: lig('203'), colonne: 'MEUBLAGE', avant: cel('203', 'MEUBLAGE'), texte: 'Bureau, lampe.' },
  { type: 'cellule', seqColonne: 'SEQUENCE', champ: 'cellule', seq: '203', ligne: lig('203'), colonne: 'GRAPHISME', avant: 'texte périmé', texte: 'Affiche.' },
  { type: 'cellule', seqColonne: 'SEQUENCE', champ: 'tournage', seq: '203', ligne: lig('203'), colonne: 'DATE TOURNAGE', avant: '', texte: '03/03/2027' }] });
test('lot : un résultat par champ (proposé, conflit, date refusée)', r.ok && r.resultats.length === 3 && r.resultats[0].ok && r.resultats[0].fait === 'propose'
  && r.resultats[1].code === 'CONFLIT' && r.resultats[1].actuel === cel('203', 'GRAPHISME') && r.resultats[2].code === 'REFUSE' && r.attente.some(a => a.id === r.resultats[0].id));
post({ action: 'retirerProposition', idToken: 'contrib', id: r.resultats[0].id });
r = post({ action: 'proposerLot', idToken: 'admin', lot: [
  { type: 'cellule', seqColonne: 'SEQUENCE', seq: '203', ligne: lig('203'), colonne: 'MEUBLAGE', avant: cel('203', 'MEUBLAGE'), texte: 'Bureau métal.' },
  { type: 'cellule', seqColonne: 'SEQUENCE', seq: '203', ligne: lig('203'), colonne: 'ARMES', avant: '', texte: 'Pistolet factice.' }] });
test('lot admin : deux cellules écrites, chacune notée dans JOURNAL et renvoyée', r.ok && r.resultats.every(x => x.ok && x.fait === 'ecrit' && x.cellule) && cel('203', 'MEUBLAGE') === 'Bureau métal.' && cel('203', 'ARMES') === 'Pistolet factice.'
  && jrn().slice(-2).every(j => j.ACTION === 'modification directe' && j.SEQUENCE === '203'));
r = post({ action: 'proposerLot', idToken: 'ancien', lot: [{ type: 'cellule', seqColonne: 'SEQUENCE', seq: '203', ligne: lig('203'), colonne: 'MEUBLAGE', avant: '', texte: 'x' }] });
test('lot : refusé à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE');

// questions : onglet QUESTIONS, une ligne par question
delete SHEETS.QUESTIONS;
r = post({ action: 'poserQuestion', idToken: 'lect', seq: '204', question: 'Le dossier doit-il être lisible ?', pour: [] });
test('question : sans destinataire refusée', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'poserQuestion', idToken: 'lect', seq: '204', question: 'Le dossier doit-il être lisible ?', pour: ['MES', 'déco'] });
const Q1 = r.id;
test('question : posée par un contributeur, sans validation, onglet QUESTIONS créé', r.ok && r.fait === 'posee' && SHEETS.QUESTIONS && SHEETS.QUESTIONS.length === 2 && SHEETS.QUESTIONS[0].join() === 'ID,SEQUENCE,QUESTION,POUR,POSEE PAR,POSEE LE,REPONSE,REPONDU PAR,REPONDU LE,EMAIL,COLONNE');
test('question : ligne complète (séquence, texte, pour, posée par)', (q => q[0] === Q1 && q[1] === '204' && q[2] === 'Le dossier doit-il être lisible ?' && q[3] === 'MES, DÉCO' && q[4] === 'Lecteur Fictif' && q[5] && !q[6])(SHEETS.QUESTIONS[1].map(affiche)));
test('question : notée dans JOURNAL', (j => j.ACTION === 'question posée' && j.ONGLET === 'QUESTIONS' && j.SEQUENCE === '204')(jrn()[jrn().length - 1]));
r = post({ action: 'projet', idToken: 'lect' });
test('projet : questions envoyées à l’app', r.questions.length === 2 && r.questions[1][2] === 'Le dossier doit-il être lisible ?');
r = post({ action: 'repondreQuestion', idToken: 'ancien', id: Q1, reponse: 'Oui', avant: '' });
test('répondre : refusé à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE');
const nSoum = soum().length;
r = post({ action: 'repondreQuestion', idToken: 'contrib', id: Q1, reponse: 'Non, flou.', avant: '' });
const PQ = r.id;
test('répondre (contributeur) : proposition en attente, rien écrit dans QUESTIONS', r.ok && r.fait === 'propose' && soum().length === nSoum + 1 && !affiche(SHEETS.QUESTIONS[1][6])
  && (x => x.TYPE === 'réponse à une question' && x.SEQUENCE === '204' && x['NOUVEAU TEXTE'] === 'Non, flou.')(soum().find(x => x.ID === PQ)));
r = post({ action: 'propositions', idToken: 'admin' });
test('répondre : la proposition montre la question et la réponse actuelle', (p => p && p.question === 'Le dossier doit-il être lisible ?' && p.actuel === '' && !p.conflit)(r.propositions.find(p => p.id === PQ)));
r = post({ action: 'decider', idToken: 'admin', id: PQ, decision: 'valider' });
test('répondre : validée par l’admin, écrite avec le nom du contributeur', r.ok && r.statut === 'validée' && (q => q[6] === 'Non, flou.' && q[7] === 'contrib@test.fr' && q[8])(SHEETS.QUESTIONS[1].map(affiche))
  && (j => j.ACTION === 'réponse validée' && j.ONGLET === 'QUESTIONS' && j.SOUMISSION === PQ)(jrn()[jrn().length - 1]) && r.questions.length === 2);
r = post({ action: 'repondreQuestion', idToken: 'admin', id: Q1, reponse: 'Non, flou (confirmé).', avant: 'ancienne' });
test('répondre : réponse changée entre-temps → conflit, réponse actuelle renvoyée', !r.ok && r.code === 'CONFLIT' && r.actuel === 'Non, flou.');
r = post({ action: 'repondreQuestion', idToken: 'admin', id: Q1, reponse: 'Non, flou (confirmé).', avant: 'Non, flou.' });
test('répondre (admin) : écrit tout de suite, signé de son nom', r.ok && r.fait === 'ecrit' && (q => q[6] === 'Non, flou (confirmé).' && q[7] === 'Admin')(SHEETS.QUESTIONS[1].map(affiche)));
r = post({ action: 'repondreQuestion', idToken: 'admin', id: 'Q000', reponse: 'x', avant: '' });
test('répondre : question inconnue refusée', !r.ok && r.code === 'INTROUVABLE');

// fiches décors : tout le monde, NOTES pour contributeurs et admins, conflit
const D0 = { adresse: '1 rue Inventée, 69000 Lyon', contact: 'Gérant fictif · 00 00 00 00 00', acces: 'Porte latérale', parking: 'Cour', horaires: '8 h - 19 h', notes: 'Adresse inventée pour le test.' };
r = post({ action: 'ficheDecor', idToken: 'lect', decor: 'Garage', lieu: 'lyon', champs: Object.assign({}, D0, { parking: 'Rue, côté pair' }), avant: D0 });
test('fiche décor : complétée par un contributeur, écrite tout de suite dans DECORS', r.ok && r.fait === 'ecrit' && affiche(SHEETS.DECORS[1][5]) === 'Rue, côté pair' && affiche(SHEETS.DECORS[1][9]) === 'Lecteur Fictif' && /^\d\d\/\d\d\/\d{4}/.test(affiche(SHEETS.DECORS[1][8])) && r.decors.length === 2);
test('fiche décor : notée dans JOURNAL (champ, avant, après)', (j => j.ACTION === 'fiche décor' && j.ONGLET === 'DECORS' && j.COLONNE === 'PARKING' && j.AVANT === 'Cour' && j.APRES === 'Rue, côté pair')(jrn()[jrn().length - 1]));
r = post({ action: 'ficheDecor', idToken: 'ancien', decor: 'GARAGE', lieu: 'LYON', champs: Object.assign({}, D0, { parking: 'Rue, côté pair', notes: 'Note de lecteur' }), avant: Object.assign({}, D0, { parking: 'Rue, côté pair' }) });
test('fiche décor : refusée à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE' && affiche(SHEETS.DECORS[1][7]) === 'Adresse inventée pour le test.');
r = post({ action: 'ficheDecor', idToken: 'contrib', decor: 'GARAGE', lieu: 'LYON', champs: { parking: 'Parking public' }, avant: { parking: 'Cour' } });
test('jalon 4b · fiche décor : pas de conflit, la dernière écriture l’emporte', r.ok && affiche(SHEETS.DECORS[1][5]) === 'Parking public');
r = post({ action: 'ficheDecor', idToken: 'contrib', decor: 'GARAGE', lieu: 'LYON', champs: { notes: 'Code portail 1234.', parking: 'Rue, côté pair' }, avant: { notes: 'Adresse inventée pour le test.', parking: 'Rue, côté pair' } });
test('fiche décor : NOTES par un contributeur', r.ok && affiche(SHEETS.DECORS[1][7]) === 'Code portail 1234.');
r = post({ action: 'ficheDecor', idToken: 'lect', decor: 'BRASSERIE', lieu: 'PARIS', champs: { adresse: '=HYPERLINK("x")' }, avant: {} });
test('fiche décor : nouveau décor = nouvelle ligne, texte tel quel (jamais une formule)', r.ok && SHEETS.DECORS.length === 3 && affiche(SHEETS.DECORS[2][1]) === 'BRASSERIE' && SHEETS.DECORS[2][2] === "'=HYPERLINK(\"x\")");

// remarques
r = post({ action: 'remarque', idToken: 'lect', concerne: 'séq. 2', message: 'Les pistolets sont des répliques.' });
test('remarque : envoyée par un contributeur dans l’onglet REMARQUES', r.ok && SHEETS.REMARQUES && (x => x[1] === 'lect@test.fr' && x[3] === 'séq. 2' && x[4] === 'Les pistolets sont des répliques.')(SHEETS.REMARQUES[1].map(affiche)));
r = post({ action: 'remarque', idToken: 'lect', message: '   ' });
test('remarque : vide refusée', !r.ok && r.code === 'INVALIDE');

// informations du projet (carte Projet, administrateurs)
const INFOS0 = { titre: 'TEST JALON 1', lignes: [{ label: 'Réalisation', value: 'Réalisateur Fictif' }, { label: 'Chef·fe décorateur·ice', value: 'Prénom Fictif' }, { label: 'Version du scénario', value: 'Scénario test V1' }] };
r = post({ action: 'modifierInfos', idToken: 'contrib', titre: 'X', lignes: [], avant: INFOS0 });
test('infos projet : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'modifierInfos', idToken: 'admin', titre: 'TEST JALON 1', lignes: [{ label: 'FILIGRANE', value: 'x' }], avant: INFOS0 });
test('infos projet : un réglage (FILIGRANE) ne se change pas par la carte', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'modifierInfos', idToken: 'admin', titre: 'TEST JALON 1', lignes: [], avant: { titre: 'TEST JALON 1', lignes: [] } });
test('infos projet : Sheet changé depuis l’ouverture → conflit, rien écrit, PARAMETRES renvoyé', !r.ok && r.code === 'CONFLIT' && r.parametres.length === FIX.tabs.PARAMETRES.length);
const PARAM0 = JSON.stringify(SHEETS.PARAMETRES);
r = post({ action: 'modifierInfos', idToken: 'admin', titre: 'B.R.I. S3 (test)', lignes: [{ label: 'Réalisation', value: 'Réalisatrice Fictive' }, { label: 'Version du scénario', value: 'V2' }, { label: 'Prépa', value: '01/12/2026' }, { label: 'Tournage', value: 'janvier' }], avant: INFOS0 });
const PV = () => SHEETS.PARAMETRES.map(l => [affiche(l[0]), affiche(l[1])]);
test('infos projet : titre, lignes modifiées, ajoutées, réglages intacts', r.ok && (v => v.find(l => l[0] === 'TITRE')[1] === 'B.R.I. S3 (test)' && v.find(l => l[0] === 'Réalisation')[1] === 'Réalisatrice Fictive'
  && v.find(l => l[0] === 'Version du scénario')[1] === 'V2' && v.find(l => l[0] === 'Prépa')[1] === '01/12/2026' && v.find(l => l[0] === 'Tournage')[1] === 'janvier' && v.find(l => l[0] === 'FILIGRANE')[1] === 'PRENOM FICTIF' && v.find(l => l[0] === 'EPISODES')[1] === 'CENTAINES')(PV()));
test('infos projet : date écrite comme texte, chaque changement noté dans JOURNAL', SHEETS.PARAMETRES.find(l => l[0] === "'Prépa" || l[0] === 'Prépa')[1] === "'01/12/2026" && jrn().filter(j => j.ACTION === 'informations du projet').length === 5);
r = post({ action: 'modifierInfos', idToken: 'admin', titre: 'B.R.I. S3 (test)', lignes: [{ label: 'Réalisation', value: 'Réalisatrice Fictive' }], avant: { titre: 'B.R.I. S3 (test)', lignes: [{ label: 'Réalisation', value: 'Réalisatrice Fictive' }, { label: 'Version du scénario', value: 'V2' }, { label: 'Prépa', value: '01/12/2026' }, { label: 'Tournage', value: 'janvier' }] } });
test('infos projet : lignes retirées effacées du Sheet', r.ok && (v => !v.some(l => ['Version du scénario', 'Prépa', 'Tournage', 'Chef·fe décorateur·ice'].includes(l[0])) && v.some(l => l[0] === 'EPISODES'))(PV()));
SHEETS.PARAMETRES = JSON.parse(PARAM0); delete ctx.MEMO_;

// FDS : dossier FDS à côté du Sheet, dépôt par un administrateur
r = post({ action: 'listeFds', idToken: 'lect' });
test('FDS : dossier absent signalé', r.ok && r.dossier === false && r.files.length === 0);
const pdfB64 = Buffer.from('%PDF-1.4 fausse FDS J3').toString('base64');
r = post({ action: 'deposerFds', idToken: 'contrib', nom: 'FDS J3.pdf', base64: pdfB64 });
test('FDS : dépôt refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'deposerFds', idToken: 'admin', nom: 'notes.txt', base64: pdfB64 });
test('FDS : seul un PDF est accepté (nom)', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'deposerFds', idToken: 'admin', nom: 'faux.pdf', base64: Buffer.from('pas un pdf').toString('base64') });
test('FDS : seul un PDF est accepté (contenu)', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'deposerFds', idToken: 'admin', nom: 'FDS J3.pdf', base64: pdfB64 });
const FDSDIR = ROOT.folders.find(f => f.name === 'FDS');
test('FDS : déposée par un admin, dossier FDS créé à côté du Sheet, liste renvoyée', r.ok && r.fait === 'deposee' && FDSDIR && FDSDIR.files.length === 1 && r.files.length === 1 && r.files[0].name === 'FDS J3.pdf' && r.files[0].url && !r.files[0].lu);
test('FDS : dépôt noté dans JOURNAL', jrn()[jrn().length - 1].ACTION === 'FDS déposée');
file('FDS J4.pdf', 'application/pdf', FDSDIR, Buffer.from('%PDF J4'));
r = post({ action: 'listeFds', idToken: 'lect' });
test('FDS : liste gardée 5 minutes en cache', r.files.length === 1);
r = post({ action: 'listeFds', idToken: 'lect', force: true });
test('FDS : « Actualiser » relit le Drive (PDF posé directement dans le dossier)', r.files.length === 2);
const F3 = r.files.find(f => f.name === 'FDS J3.pdf');
r = post({ action: 'fdsPdf', idToken: 'lect', id: F3.id });
test('FDS : PDF envoyé à un contributeur', r.ok && Buffer.from(r.base64, 'base64').toString() === '%PDF-1.4 fausse FDS J3');
r = post({ action: 'fdsPdf', idToken: 'lect', id: PDFS[0].id });
test('FDS : un PDF hors du dossier FDS est refusé', !r.ok && r.code === 'INTROUVABLE');
r = post({ action: 'enregistrerFds', idToken: 'contrib', id: F3.id, maj: F3.maj, json: '{"date":"2027-01-14"}' });
test('FDS : lecture gardée seulement par un admin', !r.ok && r.code === 'REFUSE');
r = post({ action: 'enregistrerFds', idToken: 'admin', id: F3.id, maj: F3.maj, json: '{"date":"2027-01-14"}' });
test('FDS : lecture gardée dans CACHE par un admin', r.ok && r.enregistre);
r = post({ action: 'listeFds', idToken: 'lect' });
test('FDS : la liste dit quelle FDS est déjà lue', r.files.find(f => f.id === F3.id).lu === true);
r = post({ action: 'fdsLues', idToken: 'lect', ids: [{ id: F3.id, maj: F3.maj }, { id: 'xxx', maj: 1 }] });
test('FDS : lectures gardées renvoyées en une fois', r.ok && r.lues[F3.id] === '{"date":"2027-01-14"}' && Object.keys(r.lues).length === 1);


// ---------- jalon 4b ----------
delete PROPS.ALERTES_DIFFEREES;   // e-mails envoyés tout de suite pour ces tests
// dates avec l'année partout
test('4b · dates avec l’année (question posée le jj/mm/aaaa)', /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/.test(affiche(SHEETS.QUESTIONS[1][5])));
// journal : remarques, commentaires, propositions retirées
test('4b · JOURNAL : remarques, commentaires et propositions retirées notés', ['remarque', 'commentaire', 'proposition retirée'].every(a => jrn().some(j => j.ACTION === a)));
// « on a répondu à ta question » (lecteur qui a choisi « Me concerne »)
r = post({ action: 'mesEmails', idToken: 'lect', alertes: 'concerne', recap: true });
test('4b · Mes e-mails : un contributeur peut activer récap et alertes', r.ok && r.emails.alertes === 'concerne' && r.emails.recap === true);
r = post({ action: 'poserQuestion', idToken: 'lect', seq: '201', question: 'Quelle marque de pied de biche ?', pour: ['DECO'] });
const Q4 = r.id;
test('4b · question : adresse de la personne gardée (colonne EMAIL)', r.ok && affiche(SHEETS.QUESTIONS.find(l => affiche(l[0]) === Q4)[SHEETS.QUESTIONS[0].indexOf('EMAIL')]) === 'lect@test.fr');
MAILS.length = 0;
r = post({ action: 'repondreQuestion', idToken: 'admin', id: Q4, reponse: 'Aucune marque visible.', avant: '' });
const mQ = MAILS.find(m => m.to === 'lect@test.fr');
test('4b · réponse : la personne qui a posé la question est prévenue (« Réponse à ta question »)', r.ok && mQ && /Réponse à ta question/.test(mQ.sujet) && /Aucune marque visible/.test(mQ.corps) && !MAILS.some(m => m.to === 'contrib@test.fr'));
// annuler une réponse depuis le journal (admin)
let eR = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'réponse à une question' && e.donnees.question === Q4);
test('4b · journal : la réponse est annulable', eR && eR.annulable);
r = post({ action: 'annuler', idToken: 'contrib', n: eR.n });
test('4b · annuler une réponse : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'annuler', idToken: 'admin', n: eR.n });
const lQ4 = () => SHEETS.QUESTIONS.find(l => affiche(l[0]) === Q4);
test('4b · annuler une réponse : question de nouveau ouverte (réponse et « répondu par » effacés)', r.ok && Array.isArray(r.questions) && affiche(lQ4()[6]) === '' && affiche(lQ4()[7]) === '' && jrn()[jrn().length - 1].ACTION === 'annulation');
// annuler une question posée : retirée si personne n'y a répondu
let eP = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'question posée' && e.donnees.question === Q4);
r = post({ action: 'annuler', idToken: 'admin', n: eP.n });
test('4b · annuler une question posée (sans réponse) : la ligne est retirée de QUESTIONS', r.ok && !lQ4());
r = post({ action: 'poserQuestion', idToken: 'lect', seq: '201', question: 'Lampe allumée ?', pour: ['MES'] });
const Q5 = r.id;
post({ action: 'repondreQuestion', idToken: 'admin', id: Q5, reponse: 'Oui.', avant: '' });
eP = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'question posée' && e.donnees.question === Q5);
r = post({ action: 'annuler', idToken: 'admin', n: eP.n });
test('4b · annuler une question qui a déjà une réponse : conflit, rien retiré', !r.ok && r.code === 'CONFLIT' && SHEETS.QUESTIONS.some(l => affiche(l[0]) === Q5));
// annuler un champ de fiche décor
const eF = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'fiche décor' && e.colonne === 'PARKING');   // la plus récente : Parking public → Rue, côté pair
test('4b · journal : un champ de fiche décor est annulable', eF && eF.annulable);
r = post({ action: 'annuler', idToken: 'admin', n: eF.n });
test('4b · annuler un champ de fiche décor : texte d’avant remis, fiches renvoyées', r.ok && affiche(SHEETS.DECORS[1][5]) === 'Parking public' && Array.isArray(r.decors));
const eN = post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === 'fiche décor' && e.colonne === 'NOTES');
r = post({ action: 'annuler', idToken: 'admin', n: eN.n });
test('4b · annuler une note de fiche décor', r.ok && affiche(SHEETS.DECORS[1][7]) === 'Adresse inventée pour le test.');

// demandes d'accès
MAILS.length = 0;
r = post({ action: 'projet', idToken: 'inconnu' });
test('4b · accès refusé : aucune demande en cours', !r.ok && r.code === 'NON_AUTORISE' && !r.demande);
r = post({ action: 'demanderAcces', idToken: 'inconnu', message: 'Je suis la nouvelle accessoiriste.' });
test('4b · demande d’accès : notée dans DEMANDES', r.ok && r.code === 'DEMANDE' && SHEETS.DEMANDES && (l => l[1] === 'inconnu@test.fr' && l[2] === 'Je suis la nouvelle accessoiriste.' && l[3] === 'en attente')(SHEETS.DEMANDES[1].map(affiche)));
test('4b · demande d’accès : e-mail aux administrateurs seulement', MAILS.length === 1 && MAILS[0].to === 'admin@test.fr' && /Demande d’accès/.test(MAILS[0].sujet) && /nouvelle accessoiriste/.test(MAILS[0].corps));
r = post({ action: 'demanderAcces', idToken: 'inconnu', message: 'Encore' });
test('4b · demande d’accès : une seule à la fois par adresse', !r.ok && r.code === 'LIMITE' && SHEETS.DEMANDES.length === 2);
r = post({ action: 'projet', idToken: 'inconnu' });
test('4b · accès refusé : la demande en cours est signalée (date)', !r.ok && r.code === 'NON_AUTORISE' && r.demande);
r = post({ action: 'supprimer', idToken: 'inconnu' });
test('4b · compte absent : aucune autre action', !r.ok && r.code === 'NON_AUTORISE');
r = post({ action: 'personnes', idToken: 'admin' });
test('4b · Personnes : demandes en attente listées', r.ok && r.demandes.length === 1 && r.demandes[0].email === 'inconnu@test.fr' && r.demandes[0].message === 'Je suis la nouvelle accessoiriste.');
r = post({ action: 'accepterAcces', idToken: 'contrib', email: 'inconnu@test.fr', role: 'contributeur' });
test('4b · accepter une demande : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
MAILS.length = 0;
r = post({ action: 'accepterAcces', idToken: 'admin', email: 'inconnu@test.fr', role: 'contributeur', nom: 'Camille' });
const INV = MAILS.find(m => m.to === 'inconnu@test.fr');
test('4b · accepter : ajouté avec le rôle choisi, demande « acceptée », plus en attente', r.ok && r.personnes.some(p => p.email === 'inconnu@test.fr' && p.role === 'contributeur') && affiche(SHEETS.DEMANDES[1][3]) === 'acceptée' && r.demandes.length === 0);
test('4b · invitation : envoyée, « Bonjour Camille », nomme l’admin, sans le rôle', r.invitation === 'envoyée' && INV && /^Bonjour Camille,/.test(INV.corps) && /Admin t’a ajouté/.test(INV.corps) && !/lecteur|contribut|administrat/i.test(INV.corps));
test('version 18 · invitation : les 5 onglets de l’app, dans l’ordre du menu', INV && (INV.corps.match(/^- ([^ ]+) :/gm) || []).join() === '- Dépouillement :,- Décors :,- Questions :,- Tournage :,- Projet :', INV && INV.corps);
post({ action: 'retirerPersonne', idToken: 'admin', email: 'inconnu@test.fr' });
post({ action: 'demanderAcces', idToken: 'nouvelle' });
r = post({ action: 'refuserAcces', idToken: 'admin', email: 'nouvelle@test.fr' });
test('4b · refuser une demande : statut « refusée », noté dans JOURNAL', r.ok && affiche(SHEETS.DEMANDES[SHEETS.DEMANDES.length - 1][3]) === 'refusée' && jrn()[jrn().length - 1].ACTION === 'demande d’accès refusée' && r.demandes.length === 0);
r = post({ action: 'refuserAcces', idToken: 'admin', email: 'nouvelle@test.fr' });
test('4b · refuser deux fois : refus propre', !r.ok && r.code === 'INTROUVABLE');

// réimport d'un fichier Excel
const ligneTxt = seq => { const o = {}; H.forEach((h, i) => { if (String(h).trim()) o[String(h).trim().replace(/\s+/g, ' ')] = affiche(SHEETS.DEPOUILLEMENT[lig(seq) - 1][i]).trim(); }); return o; };
Object.keys(cacheStore).filter(k => /^envois_/.test(k)).forEach(k => delete cacheStore[k]);
const envois0 = post({ action: 'propositions', idToken: 'admin' }).propositions.length;
const DEPI = JSON.stringify(SHEETS.DEPOUILLEMENT);
const imp = who => post({ action: 'importer', idToken: who, fichier: 'Depouillement.xlsx', telecharge: '2026-12-05T10:00:00Z', motif: 'Relu en réunion', seqColonne: 'SEQUENCE', changements: [
  { type: 'cellule', seq: '203', colonne: 'NOTES', champ: 'cellule', avant: cel('203', 'NOTES'), texte: 'Bureau en désordre.' },
  { type: 'cellule', seq: '203', colonne: 'DATE TOURNAGE', avant: '', texte: '01/01/2027' },
  { type: 'cellule', seq: '203', colonne: 'COLONNE INVENTEE', avant: '', texte: 'x' },
  { type: 'ajout', seq: '203 A', apres: '203', valeurs: { EFFET: 'INT / NUIT', DECOR: 'BUREAU', 'DATE TOURNAGE': '02/02/2027' } },
  { type: 'suppression', seq: '311 BIS', contenu: ligneTxt('311 BIS') }] });
r = imp('ancien');
test('4b · réimport : refusé à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE');
r = imp('contrib');
const IMP = soum().filter(s => s.DONNEES && JSON.parse(s.DONNEES).import === r.import);
test('4b · réimport : chaque changement devient une proposition (cellule, ajout, suppression), rien écrit', r.ok && r.fait === 'propose' && r.n === 3 && IMP.length === 3 && JSON.stringify(SHEETS.DEPOUILLEMENT) === DEPI
  && IMP.map(s => s.TYPE).join() === 'cellule,ajout de séquence,suppression de séquence' && IMP.every(s => s.MOTIF === 'Relu en réunion' && s.STATUT === 'en attente'));
test('4b · réimport : DATE TOURNAGE et colonne inconnue ignorées avec un message', r.ignores.length === 2 && /FDS/.test(r.ignores[0]) && /introuvable/.test(r.ignores[1]));
test('4b · réimport : la date de tournage n’entre pas dans la séquence ajoutée', !/DATE TOURNAGE/.test(IMP[1]['NOUVEAU TEXTE']) && /BUREAU/.test(IMP[1]['NOUVEAU TEXTE']));
test('4b · réimport : compte pour un seul envoi dans la limite du jour', Number(cacheStore[Object.keys(cacheStore).find(k => /^envois_.*contrib@test\.fr$/.test(k))]) >= 1 && Object.keys(cacheStore).filter(k => /^envois_.*contrib/.test(k)).length === 1);
r = post({ action: 'importer', idToken: 'contrib', seqColonne: 'SEQUENCE', changements: [{ type: 'cellule', seq: '203', colonne: 'NOTES', avant: 'x', texte: ' x ' }] });
test('4b · réimport sans changement réel : rien proposé', !r.ok && r.code === 'INCHANGE');
r = post({ action: 'deciderLot', idToken: 'contrib', ids: IMP.map(s => s.ID), decision: 'valider' });
test('4b · Tout valider : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'deciderLot', idToken: 'admin', ids: IMP.map(s => s.ID), decision: 'valider' });
test('4b · Tout valider : les 3 écrites (cellule, ajout après 203, suppression)', r.ok && r.resultats.every(x => x.ok) && cel('203', 'NOTES') === 'Bureau en désordre.' && lig('203 A') === lig('203') + 1 && !lig('311 BIS') && cel('203 A', 'DATE TOURNAGE') === '');
test('4b · Tout valider : listes renvoyées une seule fois (propositions, file d’attente)', Array.isArray(r.propositions) && Array.isArray(r.attente) && !r.attente.some(a => IMP.some(s => s.ID === a.id)));
r = post({ action: 'importer', idToken: 'admin', seqColonne: 'SEQUENCE', changements: [
  { type: 'cellule', seq: '203', colonne: 'GRAPHISME', avant: cel('203', 'GRAPHISME'), texte: 'Affiche A.' },
  { type: 'cellule', seq: '204', colonne: 'GRAPHISME', avant: cel('204', 'GRAPHISME'), texte: 'Affiche B.' }] });
test('4b · réimport par un administrateur : passe aussi par les propositions', r.ok && r.fait === 'propose' && cel('203', 'GRAPHISME') !== 'Affiche A.');
const IMP2 = soum().filter(s => s.DONNEES && JSON.parse(s.DONNEES).import === r.import);
SHEETS.DEPOUILLEMENT[lig('204') - 1][ci('GRAPHISME')] = 'Changé dans le Sheet.';
r = post({ action: 'deciderLot', idToken: 'admin', ids: IMP2.map(s => s.ID), decision: 'valider', textes: { [IMP2[0].ID]: 'Affiche A corrigée.' } });
test('4b · Tout valider (sauf conflits) : le conflit reste en attente, l’autre est écrit (texte corrigé)', r.ok && r.resultats[0].ok && !r.resultats[1].ok && r.resultats[1].code === 'CONFLIT'
  && cel('203', 'GRAPHISME') === 'Affiche A corrigée.' && cel('204', 'GRAPHISME') === 'Changé dans le Sheet.' && soum().find(s => s.ID === IMP2[1].ID).STATUT === 'en attente');
r = post({ action: 'deciderLot', idToken: 'admin', ids: [IMP2[1].ID], decision: 'refuser' });
test('4b · Tout refuser', r.ok && soum().find(s => s.ID === IMP2[1].ID).STATUT === 'refusée');

// fiches d'intervention : dossier FICHES INTERVENTION à côté du Sheet
r = post({ action: 'projet', idToken: 'lect' });
test('4b · fiches d’intervention : dossier absent signalé', r.ok && r.fiches && r.fiches.dossier === false);
const FI = folder('FICHES INTERVENTION', ROOT);
const FIG = file('LYON - GARAGE.pdf', 'application/pdf', FI, Buffer.from('%PDF fiche garage'));
file('notes.txt', 'text/plain', FI, Buffer.from('x'));
expirerListes();
r = post({ action: 'projet', idToken: 'lect' });
test('4b · fiches d’intervention : PDF listés (nom tel quel)', r.fiches.dossier === true && r.fiches.fichiers.length === 1 && r.fiches.fichiers[0].nom === 'LYON - GARAGE.pdf');
r = post({ action: 'ficheInterventionPdf', idToken: 'lect', id: FIG.id });
test('4b · fiche d’intervention : PDF envoyé à un contributeur', r.ok && Buffer.from(r.base64, 'base64').toString() === '%PDF fiche garage');
r = post({ action: 'ficheInterventionPdf', idToken: 'lect', id: PDFS[0].id });
test('4b · fiche d’intervention : un PDF hors du dossier est refusé', !r.ok && r.code === 'INTROUVABLE');

// ---------- 4b (réponses de Corentin) : annuler depuis le journal un ajout / une suppression de séquence et les informations du projet ----------
const jEntree = (action, pred) => post({ action: 'journal', idToken: 'admin' }).journal.find(e => e.action === action && (!pred || pred(e)));
const nLignes0 = SHEETS.DEPOUILLEMENT.length;
r = post({ action: 'proposer', idToken: 'admin', type: 'ajout', seqColonne: 'SEQUENCE', apres: '4 B', apresLigne: lig('4 B'), valeurs: { SEQUENCE: '4 C', DECOR: 'GARAGE', ACTION: 'LEA ferme le garage.' } });
let eJ = jEntree('séquence ajoutée', e => e.seq === '4 C');
test('4b+ · séquence ajoutée : annulable depuis le journal', r.ok && lig('4 C') === lig('4 B') + 1 && eJ && eJ.annulable);
r = post({ action: 'annuler', idToken: 'admin', n: eJ.n, seqColonne: 'SEQUENCE' });
test('4b+ · annuler un ajout : la ligne est retirée, noté dans JOURNAL', r.ok && !lig('4 C') && SHEETS.DEPOUILLEMENT.length === nLignes0 && (j => j.ACTION === 'annulation' && j.SOUMISSION === eJ.id && j.APRES === '(séquence retirée)')(jrn()[jrn().length - 1]));
r = post({ action: 'proposer', idToken: 'admin', type: 'ajout', seqColonne: 'SEQUENCE', apres: '4 B', apresLigne: lig('4 B'), valeurs: { SEQUENCE: '4 D', DECOR: 'GARAGE' } });
eJ = jEntree('séquence ajoutée', e => e.seq === '4 D');
SHEETS.DEPOUILLEMENT[lig('4 D') - 1][ci('ACCESSOIRES')] = 'Clés.';
r = post({ action: 'annuler', idToken: 'admin', n: eJ.n, seqColonne: 'SEQUENCE' });
test('4b+ · annuler un ajout modifié depuis : conflit, rien retiré', !r.ok && r.code === 'CONFLIT' && lig('4 D') > 0 && /Clés/.test(r.actuel));
r = post({ action: 'annuler', idToken: 'admin', n: eJ.n, seqColonne: 'SEQUENCE', force: true });
test('4b+ · « Annuler quand même » : retirée', r.ok && !lig('4 D'));
// suppression : la ligne revient à sa place, avec ses textes et ses couleurs
const l302 = lig('302'), avant302 = SHEETS.DEPOUILLEMENT[l302 - 1].map(affiche), dessus302 = affiche(SHEETS.DEPOUILLEMENT[l302 - 2][0]);
const fonds302 = Array.from({ length: H.length }, (_, c) => BG[(l302 - 1) + ':' + c] || '#ffffff');
r = post({ action: 'proposer', idToken: 'admin', type: 'suppression', seqColonne: 'SEQUENCE', seq: '302', ligne: l302 });
eJ = jEntree('séquence supprimée', e => e.seq === '302');
test('4b+ · séquence supprimée : annulable (ligne et couleurs gardées dans JOURNAL)', r.ok && !lig('302') && eJ && eJ.annulable && eJ.donnees.cols.some(c => c.c === 'DECOR' && c.i === ci('DECOR') && c.t === avant302[ci('DECOR')]) && eJ.donnees.dessus === dessus302);
SHEETS.DEPOUILLEMENT.splice(1, 0, SHEETS.DEPOUILLEMENT[1].map(() => '')); SHEETS.DEPOUILLEMENT[1][0] = '0';   // une ligne ajoutée plus haut entre-temps
r = post({ action: 'annuler', idToken: 'admin', n: eJ.n, seqColonne: 'SEQUENCE' });
test('4b+ · annuler une suppression : la ligne revient sous sa voisine d’avant, mêmes textes', r.ok && lig('302') === lig(dessus302) + 1 && JSON.stringify(SHEETS.DEPOUILLEMENT[lig('302') - 1].map(affiche).slice(0, avant302.length)) === JSON.stringify(avant302), [lig('302'), lig(dessus302)]);
test('4b+ · annuler une suppression : couleurs remises', fonds302.every((c, j) => (BGDEP['DEPOUILLEMENT:' + lig('302') + ':' + (j + 1)] || '#ffffff') === c));
SHEETS.DEPOUILLEMENT.splice(1, 1);
r = post({ action: 'proposer', idToken: 'admin', type: 'suppression', seqColonne: 'SEQUENCE', seq: '302', ligne: lig('302') });
eJ = jEntree('séquence supprimée', e => e.seq === '302' && !e.annulePar);
r = post({ action: 'proposer', idToken: 'admin', type: 'ajout', seqColonne: 'SEQUENCE', apres: '301', apresLigne: lig('301'), valeurs: { SEQUENCE: '302', DECOR: 'AUTRE' } });
r = post({ action: 'annuler', idToken: 'admin', n: eJ.n, seqColonne: 'SEQUENCE', force: true });
test('4b+ · annuler une suppression : refusé si le numéro existe de nouveau (même en forçant)', !r.ok && r.code === 'EXISTE');
// informations du projet
const PARAM1 = JSON.stringify(SHEETS.PARAMETRES); delete ctx.MEMO_;
const INF = () => ({ titre: affiche((SHEETS.PARAMETRES.find(l => affiche(l[0]) === 'TITRE') || [])[1]), lignes: SHEETS.PARAMETRES.slice(1).filter(l => affiche(l[0]) && !['TITRE', 'EPISODES', "NOMBRE D'EPISODES", 'FILIGRANE', 'DOSSIER SCENARIOS', 'DOSSIER FDS', 'LIMITE ENVOIS PAR JOUR', 'ALERTE A CHAQUE PROPOSITION', 'ADRESSE APP', 'DOSSIER FICHES INTERVENTION'].includes(affiche(l[0]).toUpperCase())).map(l => ({ label: affiche(l[0]), value: affiche(l[1]) })) });
const i0 = INF();
r = post({ action: 'modifierInfos', idToken: 'admin', titre: 'Titre changé', lignes: [{ label: i0.lignes[0].label, value: 'Valeur changée' }].concat(i0.lignes.slice(2)).concat([{ label: 'Ajoutée', value: 'oui' }]), avant: i0 });
const jI = post({ action: 'journal', idToken: 'admin' }).journal.filter(e => e.action === 'informations du projet' && !e.annulePar);
test('4b+ · informations du projet : chaque changement annulable', r.ok && jI.length >= 4 && jI.slice(0, 4).every(e => e.annulable));
for (const e of jI.slice(0, 4)) { r = post({ action: 'annuler', idToken: 'admin', n: e.n }); if (!r.ok) console.log('annuler infos', e.colonne, r); }
delete ctx.MEMO_;
const i1 = INF();
test('4b+ · informations du projet : titre, ligne modifiée, ligne effacée, ligne ajoutée, tout revient', i1.titre === i0.titre && JSON.stringify(i1.lignes.map(l => l.label + '=' + l.value).sort()) === JSON.stringify(i0.lignes.map(l => l.label + '=' + l.value).sort()) && r.parametres, [i0, i1]);
SHEETS.PARAMETRES = JSON.parse(PARAM1); delete ctx.MEMO_;
r = post({ action: 'modifierInfos', idToken: 'admin', titre: i0.titre, lignes: [{ label: i0.lignes[0].label, value: 'V3' }].concat(i0.lignes.slice(1)), avant: i0 });
const jI2 = jEntree('informations du projet', e => !e.annulePar);
SHEETS.PARAMETRES.find(l => affiche(l[0]) === i0.lignes[0].label)[1] = 'V4'; delete ctx.MEMO_;
r = post({ action: 'annuler', idToken: 'admin', n: jI2.n });
test('4b+ · informations du projet : ligne changée depuis → conflit', !r.ok && r.code === 'CONFLIT');
SHEETS.PARAMETRES = JSON.parse(PARAM1); delete ctx.MEMO_;

// ---------- retours du 07/12/2026 : laissez-passer de 30 jours, historique réservé aux admins ----------
r = post({ action: 'moi', idToken: 'lect' });
const sess = r.session;
test('retours · laissez-passer renvoyé après un jeton Google', r.ok && /^S1\.[^.]+\.[^.]+$/.test(sess || ''));
const nG = appelsGoogle;
r = post({ action: 'projet', idToken: sess });
test('retours · laissez-passer accepté, sans appel à Google, sans nouveau laissez-passer', r.ok && r.email === 'lect@test.fr' && r.role === 'contributeur' && appelsGoogle === nG && !r.session);
const dSess = JSON.parse(Buffer.from(sess.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
test('retours · laissez-passer valable 30 jours', Math.abs(dSess.exp - (Date.now() / 1000 + 30 * 86400)) < 120);
const faux = 'S1.' + Buffer.from(JSON.stringify({ email: 'admin@test.fr', exp: dSess.exp })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_') + '.' + sess.split('.')[2];
r = post({ action: 'projet', idToken: faux });
test('retours · laissez-passer modifié (autre adresse) refusé', !r.ok && r.code === 'JETON_INVALIDE');
const vieux = (() => { const d = Buffer.from(JSON.stringify({ email: 'lect@test.fr', exp: Math.floor(Date.now() / 1000) - 10 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'); return 'S1.' + d + '.' + Buffer.from(require('crypto').createHmac('sha256', PROPS.SESSION_SECRET).update(d).digest()).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'); })();
r = post({ action: 'projet', idToken: vieux });
test('retours · laissez-passer de plus de 30 jours : connexion expirée', !r.ok && r.code === 'JETON_EXPIRE');
const usersAvant = JSON.stringify(SHEETS.UTILISATEURS);
SHEETS.UTILISATEURS = SHEETS.UTILISATEURS.filter(l => String(l[0]).trim().toLowerCase() !== 'lect@test.fr'); delete ctx.MEMO_;
r = post({ action: 'projet', idToken: sess });
test('retours · personne retirée de la liste : laissez-passer refusé tout de suite', !r.ok && r.code === 'NON_AUTORISE');
SHEETS.UTILISATEURS = JSON.parse(usersAvant); delete ctx.MEMO_;
r = post({ action: 'journal', idToken: 'contrib' });
test('retours · historique (journal) refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'propositions', idToken: 'contrib' });
test('retours · liste des propositions refusée à un contributeur', !r.ok && r.code === 'REFUSE');

MERGES.push([1, 2, 1, 2]); delete ctx.MEMO_;
r = post({ action: 'projet', idToken: 'admin' });
test('retours · cellules fusionnées envoyées à l’app (export Excel)', r.ok && JSON.stringify(r.dep.fusions) === '["0:1:1:2"]');
MERGES.length = 0; delete ctx.MEMO_;
r = post({ action: 'projet', idToken: 'admin' });
test('retours · pas de fusion : rien de plus dans la réponse', r.ok && !('fusions' in r.dep));

// ---------- version 14 ----------
delete ctx.MEMO_;
// dossiers du projet (bouton Drive) : dossiers de premier niveau du dossier qui contient le dépouillement, triés, avec leur lien
r = post({ action: 'dossiersDrive', idToken: 'contrib', force: true });
test('v14 · Drive : dossiers de premier niveau du projet, triés, liens Drive', r.ok && r.dossier && r.dossier.nom === 'TEST' && /drive\.test\/folders\//.test(r.dossier.url)
  && r.dossiers.map(d => d.nom).join() === [...ROOT.folders.map(f => f.name)].sort((a, b) => a.localeCompare(b, 'fr')).join() && r.dossiers.every(d => /^https:/.test(d.url)), r.dossiers && r.dossiers.map(d => d.nom));
test('v14 · Drive : pas les sous-dossiers', !r.dossiers.some(d => d.nom === 'CACHE' && !ROOT.folders.some(f => f.name === 'CACHE')));
r = post({ action: 'projet', idToken: 'contrib' });
test('v14 · Drive : la liste arrive avec le dépouillement (menu instantané)', r.ok && r.drive && r.drive.dossiers.length === ROOT.folders.length);
// heure du récap et décors suivis
r = post({ action: 'mesEmails', idToken: 'contrib', heure: 6, decors: ['Garage', ' commissariat ', 'GARAGE'], alertes: 'concerne', recap: true });
const ligC = users().find(l => l[0].trim() === 'contrib@test.fr');
test('v14 · Mes e-mails : heure et décors suivis écrits (colonnes HEURE RECAP, DECORS SUIVIS, sans doublon)', r.ok && r.emails.heure === 6 && r.emails.decors.join('|') === 'Garage|commissariat'
  && SHEETS.UTILISATEURS[0][6] === 'HEURE RECAP' && SHEETS.UTILISATEURS[0][7] === 'DECORS SUIVIS' && ligC[6] === '6 h' && ligC[7] === 'Garage\ncommissariat');
r = post({ action: 'mesEmails', idToken: 'contrib', heure: 24 });
test('v14 · Mes e-mails : heure hors 0-23 refusée', !r.ok && r.code === 'INVALIDE');
MAILS.length = 0; ctx.recapQuotidien(8);
test('v14 · récap : pas à 8 h pour qui a choisi 6 h', !MAILS.some(m => m.to === 'contrib@test.fr'));
MAILS.length = 0; ctx.recapQuotidien(6);
test('v14 · récap : envoyé à 6 h à qui l’a choisi', MAILS.some(m => m.to === 'contrib@test.fr') && !MAILS.some(m => m.to === 'admin@test.fr'));
MAILS.length = 0;
ctx.distribuer_([{ type: 'modification', auteur: 'admin@test.fr', seq: '1', colonne: 'NOTES', avant: '', apres: 'x', t: Date.now(), nom: 'Admin' }]);
test('v14 · alerte « me concerne » : une modification sur un décor suivi (décor lu dans la séquence) est envoyée', MAILS.some(m => m.to === 'contrib@test.fr' && /Séq\. 1/.test(m.sujet)));
MAILS.length = 0;
ctx.distribuer_([{ type: 'modification', auteur: 'admin@test.fr', seq: '3', colonne: 'NOTES', avant: '', apres: 'x', t: Date.now(), nom: 'Admin' }]);
test('v14 · alerte « me concerne » : rien pour un décor non suivi (RUE)', !MAILS.some(m => m.to === 'contrib@test.fr'));
post({ action: 'mesEmails', idToken: 'contrib', heure: 8, decors: [], recap: false });

// import du tableau d'un autre membre
const T1 = [['Liste déco de Jacky', '', ''], ['N°', 'Lieu du décor', 'Accessoires (Jacky)', 'Couleur'], ['1', 'GARAGE', 'Clé à molette, chiffon, bidon.', 'rouge'], ['3', 'RUE', '', ''], ['5', 'CAVE', 'Bougies.', 'noir']];
T1.fonds = { '1:0': '#FFD932', '1:1': '#ffd932', '2:1': '#f4cccc' };   // version 20 : ses couleurs de fond
const T1ID = 'S' + 'z'.repeat(24);
AUTRES[T1ID] = { 'Feuille 1': T1, 'Archive': [['vieux']] };
all().push({ id: T1ID, name: 'Tableau Jacky', mime: 'application/vnd.google-apps.spreadsheet', parent: ROOT, bytes: Buffer.from(''), trashed: false });
const JACKY = { id: T1ID, name: 'Tableau Jacky', mime: 'application/vnd.google-apps.spreadsheet', parent: ROOT, bytes: Buffer.from(''), trashed: false };
ctx.DriveApp.getFileById = id => { const d = all().concat(JACKY).find(x => x.id === id); if (!d) throw new Error('introuvable'); return dApi(d); };
r = post({ action: 'lireDrive', idToken: 'contrib', lien: 'https://docs.google.com/spreadsheets/d/' + T1ID + '/edit#gid=0' });
test('version 18 · import depuis Drive : fichier pas partagé avec la personne : refus clair, avec quoi faire', !r.ok && r.code === 'INTROUVABLE' && !r.grille && /contrib@test\.fr/.test(r.message));
r = post({ action: 'lireDrive', idToken: 'admin', lien: T1ID });
test('version 18 · import depuis Drive : l’administrateur lit ce que le compte du script peut ouvrir', r.ok && r.grille.length === 5);
for (const [o, nom] of [[{ proprietaire: 'contrib@test.fr' }, 'son propre fichier'], [{ editeurs: ['Contrib@Test.fr'] }, 'partagé en modification'], [{ lien: true }, 'ouvert à toute personne qui a le lien']]) {
  Object.assign(JACKY, o);
  test('version 18 · import depuis Drive : lu par un contributeur (' + nom + ')', post({ action: 'lireDrive', idToken: 'contrib', lien: T1ID }).ok);
  Object.keys(o).forEach(k => delete JACKY[k]);
}
for (const t of ['contrib', 'admin']) {
  r = post({ action: 'lireDrive', idToken: t, lien: 'https://docs.google.com/spreadsheets/d/' + SHEET_FILE.id + '/edit' });
  test('version 18 · import depuis Drive : jamais le dépouillement lui-même (' + t + ')', !r.ok && r.code === 'INVALIDE' && !r.grille);
}
JACKY.lecteurs = ['contrib@test.fr'];
r = post({ action: 'lireDrive', idToken: 'contrib', lien: 'https://docs.google.com/spreadsheets/d/' + T1ID + '/edit#gid=0' });
test('v14 · import depuis Drive : Google Sheet lu par son lien (onglets, texte affiché)', r.ok && r.type === 'sheet' && r.onglets.join() === 'Feuille 1,Archive' && r.grille.length === 5 && r.grille[2][2] === 'Clé à molette, chiffon, bidon.');
test('version 20 · import depuis Drive : les couleurs du Google Sheet, sauf le blanc', JSON.stringify(r.fonds) === JSON.stringify({ '1:0': '#ffd932', '1:1': '#ffd932', '2:1': '#f4cccc' }));
r = post({ action: 'lireDrive', idToken: 'admin', lien: 'https://drive.google.com/file/d/' + PDFS[0].id + '/view' });
test('v14 · import depuis Drive : un PDF est refusé', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'lireDrive', idToken: 'ancien', lien: T1ID });
test('v14 · import depuis Drive : refusé à un ancien lecteur', !r.ok && r.code === 'NON_AUTORISE');
// le contributeur envoie son tableau tel quel
const nS = SHEETS.SOUMISSIONS.length;
r = post({ action: 'envoyerTableau', idToken: 'contrib', fichier: 'Tableau Jacky', onglet: 'Feuille 1', titres: 1, grille: T1, fonds: { '1:0': '#FFD932', '2:1': '#f4cccc', '2:2': '#ffffff', '3:0': 'red', 'x:y': '#112233', '9:9': { a: 1 } } });
const TB = r.id;
test('v14 · tableau envoyé par un contributeur : proposition « tableau à importer », rien écrit dans le dépouillement', r.ok && r.fait === 'propose' && SHEETS.SOUMISSIONS.length === nS + 1
  && (x => x.TYPE === 'tableau à importer' && x.STATUT === 'en attente' && /Tableau Jacky › Feuille 1 · 3 lignes · 4 colonnes/.test(x['NOUVEAU TEXTE']))(soum().find(x => x.ID === TB)) && affiche(SHEETS.DEPOUILLEMENT[lig('1') - 1][ci('ACCESSOIRES')]) !== 'Clé à molette, chiffon, bidon.');
const IMPD = ROOT.folders.find(f => f.name === 'IMPORTS');
test('v14 · tableau gardé dans le dossier IMPORTS à côté du dépouillement', IMPD && IMPD.files.length === 1 && /^tableau-P/.test(IMPD.files[0].name));
r = post({ action: 'tableauImport', idToken: 'contrib', id: TB });
test('v14 · préparer l’import : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'decider', idToken: 'admin', id: TB, decision: 'valider' });
test('v14 · un tableau ne se valide pas d’un clic (il faut relier les colonnes)', !r.ok && r.code === 'INVALIDE');
r = post({ action: 'tableauImport', idToken: 'admin', id: TB });
test('v14 · préparer l’import : grille, auteur, aucune correspondance mémorisée au premier import', r.ok && r.membre === 'contrib@test.fr' && r.titres === 1 && r.grille.length === 5 && Object.keys(r.correspondance).length === 0);
test('version 20 · préparer l’import : les couleurs du tableau envoyé, et rien d’autre que des couleurs', JSON.stringify(r.fonds) === JSON.stringify({ '1:0': '#ffd932', '2:1': '#f4cccc' }));
// l'administrateur relie les colonnes et importe (garder / remplacer / ajouter décidés dans l'app)
const accAvant = affiche(SHEETS.DEPOUILLEMENT[lig('1') - 1][ci('ACCESSOIRES')]);
SHEETS.DEPOUILLEMENT[lig('3') - 1][ci('ACCESSOIRES')] = 'Poubelle.';
const corr = [{ fichier: 'N°', colonne: 'SEQUENCE' }, { fichier: 'Lieu du décor', colonne: 'DECOR' }, { fichier: 'Accessoires (Jacky)', colonne: 'ACCESSOIRES' }, { fichier: 'Couleur', colonne: '' }];
const nJ = SHEETS.JOURNAL.length;
r = post({ action: 'importerTableau', idToken: 'admin', soumission: TB, fichier: 'Tableau Jacky', membre: 'contrib@test.fr', seqColonne: 'SEQUENCE', correspondance: corr, changements: [
  { type: 'cellule', seq: '1', colonne: 'ACCESSOIRES', avant: accAvant, texte: 'Clé à molette, chiffon, bidon.' },
  { type: 'cellule', seq: '3', colonne: 'ACCESSOIRES', avant: 'Poubelle.', texte: '' },
  { type: 'cellule', seq: '2', colonne: 'ACCESSOIRES', avant: 'pas ce texte', texte: 'Agenda rouge.' },
  { type: 'cellule', seq: '1', colonne: 'DATE TOURNAGE', avant: '', texte: '01/01' },
  { type: 'ajout', seq: '5', apres: '3', valeurs: { DECOR: 'CAVE', ACCESSOIRES: 'Bougies.', 'COLONNE INCONNUE': 'x' } }] });
const IMPV1 = r.import;
test('v14 · import : cellule remplacée, séquence ajoutée, numéro d’import', r.ok && r.fait === 'importe' && /^I\d+/.test(IMPV1) && r.ecrits === 2 && r.ajoutees === 1
  && affiche(SHEETS.DEPOUILLEMENT[lig('1') - 1][ci('ACCESSOIRES')]) === 'Clé à molette, chiffon, bidon.' && lig('5') === lig('3') + 1 && affiche(SHEETS.DEPOUILLEMENT[lig('5') - 1][ci('DECOR')]) === 'CAVE', r);
test('v14 · import : une case vide du fichier ne vide jamais une case', affiche(SHEETS.DEPOUILLEMENT[lig('3') - 1][ci('ACCESSOIRES')]) === 'Poubelle.');
test('v14 · import : case changée depuis l’aperçu = conflit signalé, rien écrit', r.conflits.some(c => /Séq\. 2 · ACCESSOIRES/.test(c)) && affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('ACCESSOIRES')]) === 'Agenda.');
test('v14 · import : DATE TOURNAGE jamais écrite', r.conflits.some(c => /DATE TOURNAGE/.test(c)));
test('v14 · import : chaque écriture notée au JOURNAL avec le numéro d’import', SHEETS.JOURNAL.length === nJ + 3 && jrn().slice(nJ - 1).every(l => l.IMPORT === IMPV1));
test('version 18 · import : une ligne « import d’un tableau » en tête, avec le membre, le fichier et « terminé »', (l => l.ACTION === 'import d’un tableau' && l.APRES === 'Tableau Jacky' && l.SOUMISSION === TB
  && (d => d.membre === 'contrib@test.fr' && d.prevu === 2 && d.etat === 'terminé')(JSON.parse(l.DONNEES)))(jrn()[nJ - 1]));
test('v14 · import : le tableau du contributeur passe « validée »', (x => x.STATUT === 'validée' && /2 écritures · import I/.test(x['TEXTE ECRIT']))(soum().find(x => x.ID === TB)));
test('v14 · correspondance mémorisée pour ce membre (onglet CORRESPONDANCES, colonne non reprise notée)', SHEETS.CORRESPONDANCES && SHEETS.CORRESPONDANCES.length === 5
  && SHEETS.CORRESPONDANCES.slice(1).map(l => l.map(affiche)).some(l => l[0] === 'contrib@test.fr' && l[1] === 'Couleur' && l[2] === '(non reprise)'));
r = post({ action: 'correspondances', idToken: 'admin' });
test('v14 · correspondance relue au prochain import du même membre', r.ok && r.correspondances['contrib@test.fr']['ACCESSOIRES (JACKY)'] === 'ACCESSOIRES' && r.correspondances['contrib@test.fr']['N°'] === 'SEQUENCE');
r = post({ action: 'journal', idToken: 'admin' });
test('v14 · Historique : écritures de l’import repérées (numéro), annulables', r.ok && r.journal.filter(e => e.import === IMPV1 && e.annulable).length === 2 && (i => i && i.n === 2 && i.annulees === 0 && i.fichier === 'Tableau Jacky' && i.membre === 'contrib@test.fr' && i.etat === 'terminé')(r.imports.find(i => i.id === IMPV1)));
// annuler l'import en un clic
SHEETS.DEPOUILLEMENT[lig('5') - 1][ci('NOTES')] = '';
r = post({ action: 'annulerImport', idToken: 'contrib', import: IMPV1, seqColonne: 'SEQUENCE' });
test('v14 · annuler un import : refusé à un contributeur', !r.ok && r.code === 'REFUSE');
r = post({ action: 'annulerImport', idToken: 'admin', import: IMPV1, seqColonne: 'SEQUENCE' });
test('v14 · annuler un import : tout revient comme avant (cellule, séquence ajoutée retirée)', r.ok && r.defaits === 2 && !r.laisses.length && affiche(SHEETS.DEPOUILLEMENT[lig('1') - 1][ci('ACCESSOIRES')]) === accAvant && lig('5') === 0, r);
r = post({ action: 'annulerImport', idToken: 'admin', import: IMPV1, seqColonne: 'SEQUENCE' });
test('v14 · annuler deux fois : rien à annuler', !r.ok && r.code === 'INTROUVABLE');
// import fait directement par un administrateur, puis case modifiée entre-temps : laissée et signalée à l'annulation
r = post({ action: 'importerTableau', idToken: 'admin', fichier: 'Liste.xlsx', membre: 'Jacky (hors app)', seqColonne: 'SEQUENCE', correspondance: [{ fichier: 'Seq', colonne: 'SEQUENCE' }], changements: [
  { type: 'cellule', seq: '201', colonne: 'NOTES', avant: affiche(SHEETS.DEPOUILLEMENT[lig('201') - 1][ci('NOTES')]), texte: 'Note importée.' }] });
const IMPX2 = r.import;
test('v14 · import direct par un admin, membre hors de l’app (nom libre)', r.ok && r.ecrits === 1 && SHEETS.CORRESPONDANCES.slice(1).some(l => affiche(l[0]) === 'jacky (hors app)'));
SHEETS.DEPOUILLEMENT[lig('201') - 1][ci('NOTES')] = 'Retouchée à la main.';
r = post({ action: 'annulerImport', idToken: 'admin', import: IMPX2, seqColonne: 'SEQUENCE' });
test('v14 · annuler un import : une case changée depuis est laissée et signalée', r.ok && r.defaits === 0 && r.laisses.length === 1 && affiche(SHEETS.DEPOUILLEMENT[lig('201') - 1][ci('NOTES')]) === 'Retouchée à la main.');
SHEETS.DEPOUILLEMENT[lig('201') - 1][ci('NOTES')] = '';
r = post({ action: 'importerTableau', idToken: 'contrib', fichier: 'x', membre: 'contrib@test.fr', seqColonne: 'SEQUENCE', changements: [] });
test('v14 · import direct : refusé à un contributeur', !r.ok && r.code === 'REFUSE');

// ---------- version 15 : import et annulation écrits par blocs (plus de relecture ni d'attente après chaque séquence) ----------
{
  const avantLignes = SHEETS.DEPOUILLEMENT.length, nJ15 = SHEETS.JOURNAL.length;
  const ch15 = [];
  for (let k = 0; k < 30; k++) ch15.push({ type: 'ajout', seq: String(10 + k), apres: k ? String(9 + k) : '3', valeurs: { DECOR: 'BLOC A ' + k } });
  for (let k = 0; k < 12; k++) ch15.push({ type: 'ajout', seq: String(260 + k), apres: k ? String(259 + k) : '201', valeurs: { DECOR: 'BLOC B ' + k } });
  ch15.push({ type: 'ajout', seq: '3', apres: '2', valeurs: { DECOR: 'DOUBLON' } });
  ch15.push({ type: 'cellule', seq: '2', colonne: 'ACCESSOIRES', avant: affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('ACCESSOIRES')]), texte: 'Valise.' });
  ch15.push({ type: 'cellule', seq: '2', colonne: 'NOTES', avant: affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('NOTES')]), texte: 'Note v15.' });
  Object.assign(APPELS, { insert: 0, del: 0, flush: 0 });
  r = post({ action: 'importerTableau', idToken: 'admin', fichier: 'Gros tableau.xlsx', membre: 'admin@test.fr', seqColonne: 'SEQUENCE', correspondance: [{ fichier: 'N', colonne: 'SEQUENCE' }], changements: ch15 });
  const I15 = r.import;
  test('v15 · import : 42 séquences ajoutées en 2 insertions (une par bloc), écrit par paquets', r.ok && r.ajoutees === 42 && APPELS.insert === 2 && APPELS.flush <= 6 && SHEETS.DEPOUILLEMENT.length === avantLignes + 42, [r.ajoutees, APPELS]);
  test('v15 · import : chaque séquence sous celle qui la précède dans le fichier, contenu juste', lig('10') === lig('3') + 1 && lig('39') === lig('10') + 29 && lig('260') === lig('201') + 1 && lig('271') === lig('260') + 11
    && affiche(SHEETS.DEPOUILLEMENT[lig('25') - 1][ci('DECOR')]) === 'BLOC A 15' && affiche(SHEETS.DEPOUILLEMENT[lig('265') - 1][ci('DECOR')]) === 'BLOC B 5');
  test('v15 · import : séquence déjà présente pas ajoutée (signalée), cellules écrites', r.conflits.some(c => /Séq\. 3 : déjà/.test(c)) && affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('ACCESSOIRES')]) === 'Valise.' && affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('NOTES')]) === 'Note v15.');
  const j15 = jrn().slice(nJ15 - 1);
  test('v15 · import : 44 lignes de journal (et celle de l’import) avec le numéro d’import et la bonne ligne', j15.length === 45 && j15.every(l => l.IMPORT === I15)
    && j15.filter(l => l.ACTION === 'séquence ajoutée').every(l => lig(l.SEQUENCE) === Number(l.LIGNE)));
  SHEETS.DEPOUILLEMENT[lig('12') - 1][ci('NOTES')] = 'Retouchée.';
  Object.assign(APPELS, { insert: 0, del: 0, flush: 0 });
  r = post({ action: 'annulerImport', idToken: 'admin', import: I15, seqColonne: 'SEQUENCE' });
  test('v15 · annuler l’import : lignes retirées par blocs, séquence retouchée laissée', r.ok && r.defaits === 43 && r.laisses.length === 1 && /Séq\. 12/.test(r.laisses[0]) && APPELS.del <= 3 && APPELS.flush <= 4
    && SHEETS.DEPOUILLEMENT.length === avantLignes + 1 && lig('12') > 0 && lig('13') === 0 && lig('265') === 0, [r.defaits, r.laisses, APPELS]);
  test('v15 · annuler l’import : cellules remises, annulations notées au journal', affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('ACCESSOIRES')]) !== 'Valise.' && affiche(SHEETS.DEPOUILLEMENT[lig('2') - 1][ci('NOTES')]) !== 'Note v15.'
    && jrn().slice(nJ15 + 44).filter(l => l.ACTION === 'annulation' && l.COLONNE !== '(tableau)').length === 43);
  r = post({ action: 'annulerImport', idToken: 'admin', import: I15, seqColonne: 'SEQUENCE' });
  test('v15 · annuler encore : seule la séquence retouchée reste (laissée)', r.ok && r.defaits === 0 && r.laisses.length === 1);
  SHEETS.DEPOUILLEMENT.splice(lig('12') - 1, 1);
}

// ---------- version 18 ----------
{
  Object.keys(cacheStore).filter(k => /^envois_/.test(k)).forEach(k => delete cacheStore[k]);
  MAILS.length = 0;
  const S = SHEETS, adm = o => post(Object.assign({ idToken: 'admin', seqColonne: 'SEQUENCE' }, o)), con = o => post(Object.assign({ idToken: 'contrib', seqColonne: 'SEQUENCE' }, o));
  const tete = () => S.DEPOUILLEMENT[0].map(affiche), col = nom => tete().indexOf(nom), txt = (seq, nom) => affiche(S.DEPOUILLEMENT[lig(seq) - 1][col(nom)]), poser = (seq, nom, x) => { S.DEPOUILLEMENT[lig(seq) - 1][col(nom)] = x; };
  const ecrire = (seq, nom, texte) => adm({ action: 'proposer', type: 'cellule', seq, ligne: lig(seq), colonne: nom, avant: txt(seq, nom).trim(), texte });
  const etatDep = () => JSON.stringify(S.DEPOUILLEMENT.map(l => l.map(affiche)));
  const DEP18 = etatDep();

  // textes que Google transformait : écrits en texte forcé
  for (const t of ['14 JUILLET', '301E2', '3/4', '1.50', '+33 6', 'VRAI', '10%', '=1+1']) {
    ecrire('203', 'NOTES', t);
    test('v18 · « ' + t + ' » : écrit en texte forcé, relu à l’identique', S.DEPOUILLEMENT[lig('203') - 1][col('NOTES')] === "'" + t && txt('203', 'NOTES') === t);
  }
  ecrire('203', 'NOTES', '');
  test('v18 · une case vidée est vraiment vide (pas d’apostrophe seule)', S.DEPOUILLEMENT[lig('203') - 1][col('NOTES')] === '');
  poser('203', 'NOTES', 'Bureau en désordre.');

  // même demande envoyée deux fois (réponse perdue en route)
  const cle = 'cle-de-test-0001';
  let a = con({ action: 'proposer', type: 'cellule', seq: '204', ligne: lig('204'), colonne: 'MEUBLAGE', avant: txt('204', 'MEUBLAGE'), texte: 'Bureau de renvoi.', cle }), n1 = S.SOUMISSIONS.length;
  let b = con({ action: 'proposer', type: 'cellule', seq: '204', ligne: lig('204'), colonne: 'MEUBLAGE', avant: txt('204', 'MEUBLAGE'), texte: 'Bureau de renvoi.', cle });
  test('v18 · demande renvoyée avec la même clé : même réponse, rien écrit deux fois', a.ok && b.ok && b.dejaRecue && b.id === a.id && S.SOUMISSIONS.length === n1);
  b = adm({ action: 'proposer', type: 'cellule', seq: '204', ligne: lig('204'), colonne: 'NOTES', avant: txt('204', 'NOTES'), texte: 'Autre personne.', cle });
  test('v18 · la clé d’une autre personne ne rend pas sa réponse', b.ok && !b.dejaRecue && b.fait === 'ecrit');
  poser('204', 'NOTES', '');
  con({ action: 'retirerProposition', id: a.id });
  cacheStore['cle_cle-de-test-0002'] = 'EN COURS';
  b = con({ action: 'poserQuestion', seq: '204', question: 'Encore ?', pour: ['MES'], cle: 'cle-de-test-0002' });
  test('v18 · demande renvoyée pendant que la première travaille : EN_COURS, rien écrit', !b.ok && b.code === 'EN_COURS' && !S.QUESTIONS.some(l => affiche(l[2]) === 'Encore ?'));
  b = con({ action: 'proposer', type: 'cellule', seq: '204', ligne: lig('204'), colonne: 'MEUBLAGE', avant: 'pas ce texte', texte: 'x', cle: 'cle-de-test-0003' });
  test('v18 · un refus n’est pas gardé : la même demande peut réussir ensuite', !b.ok && b.code === 'CONFLIT' && !('cle_cle-de-test-0003' in cacheStore));

  // verrou occupé, erreur inattendue : une phrase claire
  const verrou = ctx.LockService.getScriptLock;
  ctx.LockService.getScriptLock = () => ({ waitLock: () => { throw new Error('Lock timeout: another process was holding the lock for too long.'); }, releaseLock: () => {} });
  b = ecrire('203', 'NOTES', 'Pendant un import');
  test('v18 · une autre écriture en cours : refus clair, rien écrit', !b.ok && b.code === 'OCCUPE' && /réessaie/.test(b.message) && !/Lock/.test(b.message) && txt('203', 'NOTES') === 'Bureau en désordre.');
  ctx.LockService.getScriptLock = () => { throw new Error('Service Spreadsheets failed while accessing document'); };
  b = ecrire('203', 'NOTES', 'x');
  test('v18 · erreur de Google : phrase en français, détail à part', !b.ok && b.code === 'ERREUR' && /Réessaie/.test(b.message) && /Spreadsheets/.test(b.detail));
  ctx.LockService.getScriptLock = verrou;

  // numéros de séquence comparés sans les espaces ni les majuscules
  b = adm({ action: 'proposer', type: 'ajout', apres: '4 B', apresLigne: lig('4 B'), valeurs: { SEQUENCE: '4b', DECOR: 'X' } });
  test('v18 · « 4b » n’est pas ajoutée quand « 4 B » existe', !b.ok && b.code === 'EXISTE' && /4 B/.test(b.message));
  b = adm({ action: 'proposer', type: 'cellule', seq: '4B', ligne: 0, colonne: 'NOTES', avant: txt('4 B', 'NOTES'), texte: 'Retrouvée.' });
  test('v18 · une séquence est retrouvée aux espaces près', b.ok && b.cellule.seq === '4 B' && b.cellule.colonne === 'NOTES' && txt('4 B', 'NOTES') === 'Retrouvée.');
  adm({ action: 'annuler', n: adm({ action: 'journal' }).journal[0].n });

  // annulation par nom de colonne : une colonne insérée entre la suppression et son annulation
  const l203 = txt('203', 'DECOR'), acc = txt('203', 'MEUBLAGE');
  b = adm({ action: 'proposer', type: 'suppression', seq: '203', ligne: lig('203') });
  let e = adm({ action: 'journal' }).journal.find(x => x.action === 'séquence supprimée' && x.seq === '203' && !x.annulePar);
  S.DEPOUILLEMENT.forEach((l, i) => l.splice(1, 0, i ? '' : 'NOUVELLE'));
  b = adm({ action: 'annuler', id: e.id });
  test('v18 · suppression annulée après l’insertion d’une colonne : chaque texte dans sa colonne', b.ok && txt('203', 'DECOR') === l203 && txt('203', 'MEUBLAGE') === acc && txt('203', 'NOUVELLE') === '');
  adm({ action: 'proposer', type: 'suppression', seq: '203', ligne: lig('203') });
  e = adm({ action: 'journal' }).journal.find(x => x.action === 'séquence supprimée' && x.seq === '203' && !x.annulePar);
  S.DEPOUILLEMENT.forEach(l => l.splice(1, 1));
  const iM = col('MEUBLAGE'), gardeM = S.DEPOUILLEMENT.map(l => l.splice(iM, 1)[0]);
  b = adm({ action: 'annuler', id: e.id });
  test('v18 · suppression annulée alors qu’une colonne a disparu : conflit, le texte perdu est montré', !b.ok && b.code === 'CONFLIT' && b.actuel === 'MEUBLAGE : ' + acc && !lig('203'));
  S.DEPOUILLEMENT.forEach((l, i) => l.splice(iM, 0, gardeM[i]));
  b = adm({ action: 'annuler', id: e.id });
  test('v18 · … la colonne revenue, l’annulation passe', b.ok && txt('203', 'MEUBLAGE') === acc);
  // écriture d'avant la version 18 : ligne gardée par position, sans identifiant
  const vieille = { valeurs: S.DEPOUILLEMENT[lig('203') - 1].map(affiche) };
  const hj = S.JOURNAL[0].map(affiche), ligneJ = Array(hj.length).fill('');
  Object.assign(ligneJ, { [hj.indexOf('DATE')]: new Date(), [hj.indexOf('EMAIL')]: 'admin@test.fr', [hj.indexOf('ACTION')]: 'séquence supprimée', [hj.indexOf('ONGLET')]: 'DEPOUILLEMENT', [hj.indexOf('LIGNE')]: String(lig('203')),
    [hj.indexOf('AVANT')]: tete().map((k, i) => [k.replace(/\s+/g, ' '), vieille.valeurs[i]]).filter(x => x[0] && x[1]).map(x => x.join(' : ')).join('\n'), [hj.indexOf('SEQUENCE')]: '203',
    [hj.indexOf('DONNEES')]: JSON.stringify({ ligne: vieille.valeurs, fonds: vieille.valeurs.map(() => '#ffffff'), dessus: S.DEPOUILLEMENT[lig('203') - 2].map(affiche) }) });
  S.JOURNAL.push(ligneJ); S.DEPOUILLEMENT.splice(lig('203') - 1, 1);
  S.DEPOUILLEMENT.forEach((l, i) => l.splice(1, 0, i ? '' : 'NOUVELLE'));
  e = adm({ action: 'journal' }).journal[0];
  b = adm({ action: 'annuler', n: e.n });
  test('v18 · suppression d’avant la version 18 : remise colonne par colonne aussi, marque « J… » gardée', b.ok && !e.id && txt('203', 'DECOR') === l203 && txt('203', 'MEUBLAGE') === acc && jrn()[jrn().length - 1].SOUMISSION === 'J' + e.n);
  S.DEPOUILLEMENT.forEach(l => l.splice(1, 1));
  test('v18 · le dépouillement est revenu à l’état de départ', etatDep() === DEP18);

  // historique : toutes les pages, et une vieille écriture annulée par son identifiant même si des lignes du JOURNAL ont bougé
  ecrire('203', 'NOTES', 'À retrouver plus tard.');
  const vieux = adm({ action: 'journal' }).journal[0];
  for (let k = 0; k < 320; k++) S.JOURNAL.push([new Date(), 'admin@test.fr', 'remarque', 'REMARQUES', '', '', '', 'Remplissage ' + k]);
  let p1 = adm({ action: 'journal' }), p2j = adm({ action: 'journal', avantLigne: p1.journal[p1.journal.length - 1].n });
  test('v18 · historique : 300 écritures, puis « Voir plus ancien »', p1.journal.length === 300 && p1.plusAncien && !p2j.plusAncien && p2j.journal[0].n === p1.journal[299].n - 1 && p2j.journal.some(x => x.id === vieux.id));
  S.JOURNAL.splice(5, 1);
  b = adm({ action: 'annuler', id: vieux.id });
  test('v18 · une écriture plus ancienne que la page s’annule, même si des lignes du JOURNAL ont été retirées', b.ok && txt('203', 'NOTES') === 'Bureau en désordre.' && jrn()[jrn().length - 1].SOUMISSION === vieux.id);
  S.JOURNAL = S.JOURNAL.filter(l => !/^Remplissage/.test(affiche(l[7])));

  // propositions : toutes celles en attente, même au-delà de 300 ; un gros fichier Excel compte pour un envoi
  const h18 = S.SOUMISSIONS[0].map(affiche), nP = S.SOUMISSIONS.length;
  for (let k = 0; k < 350; k++) { const l = Array(h18.length).fill(''); Object.assign(l, { [h18.indexOf('ID')]: 'PX' + k, [h18.indexOf('DATE')]: new Date(), [h18.indexOf('EMAIL')]: 'bizarre@test.fr', [h18.indexOf('SEQUENCE')]: '203', [h18.indexOf('COLONNE')]: 'NOTES', [h18.indexOf('TEXTE ACTUEL')]: 'Bureau en désordre.', [h18.indexOf('NOUVEAU TEXTE')]: 'v' + k, [h18.indexOf('STATUT')]: 'en attente', [h18.indexOf('TYPE')]: 'cellule', [h18.indexOf('DONNEES')]: JSON.stringify({ seqColonne: 'SEQUENCE', import: 'I1' }) }); S.SOUMISSIONS.push(l); }
  b = adm({ action: 'propositions' });
  test('v18 · toutes les propositions en attente sont listées (350)', b.propositions.filter(p => /^PX/.test(p.id)).length === 350);
  test('v18 · limite : un fichier compte pour un envoi, compteur recalculé de la même façon', ctx.compterEnvoisDansOnglets_('bizarre@test.fr') === 1);
  b = con({ action: 'commenterProposition', id: 'PX3', texte: 'coucou' });
  test('v18 · un contributeur ne commente que ses propres propositions', !b.ok && b.code === 'INTROUVABLE');
  Object.assign(APPELS, { flush: 0 }); MAILS.length = 0;
  b = adm({ action: 'deciderLot', ids: b.ok ? [] : Array.from({ length: 200 }, (_, k) => 'PX' + k), decision: 'refuser', sansListe: true });
  test('v18 · « Tout refuser » : 200 décisions en un appel, sans renvoyer la liste', b.ok && b.resultats.length === 200 && b.resultats.every(x => x.ok) && !b.propositions && APPELS.flush <= 3);
  test('v18 · un clic qui décide 200 lignes : un seul e-mail groupé à son auteur', MAILS.length === 1 && MAILS[0].to === 'bizarre@test.fr' && /refuser 200 cases/.test(MAILS[0].corps), MAILS.map(m => m.sujet));
  S.SOUMISSIONS.length = nP;

  // plusieurs champs d'un clic = un envoi, même quand le compteur en cache a expiré
  Object.keys(cacheStore).filter(k => /^envois_/.test(k)).forEach(k => delete cacheStore[k]);
  const nEnv = ctx.compterEnvoisDansOnglets_('contrib@test.fr'); delete ctx.MEMO_['t:SOUMISSIONS'];
  a = con({ action: 'proposerLot', lot: [['MEUBLAGE', 'M'], ['GRAPHISME', 'G'], ['ACCESSOIRES', 'A']].map(([c, x]) => ({ type: 'cellule', seqColonne: 'SEQUENCE', seq: '201', ligne: lig('201'), colonne: c, avant: txt('201', c), texte: x })) });
  ctx.MEMO_ = {};
  test('v18 · limite : trois champs d’un même clic comptent pour un envoi', a.ok && a.resultats.every(x => x.ok) && ctx.compterEnvoisDansOnglets_('contrib@test.fr') === nEnv + 1);
  a.resultats.forEach(x => con({ action: 'retirerProposition', id: x.id }));

  // ---------- import : colonne créée, place par numéro, textes trop longs, coupure ----------
  const nCol = S.DEPOUILLEMENT[0].length;
  const impo = o => adm(Object.assign({ action: 'importerTableau', fichier: 'Essai V7.xlsx', membre: 'admin@test.fr', correspondance: [{ fichier: 'N', colonne: 'SEQUENCE' }] }, o));
  b = impo({ version: '7', colonnesCreees: ['Véhicules  de jeu', 'DATE TOURNAGE', 'accessoires'], changements: [
    { type: 'cellule', seq: '1', colonne: 'Véhicules de jeu', avant: '', texte: 'Fourgon blanc.' },
    { type: 'cellule', seq: '4B', colonne: 'VEHICULES DE JEU', avant: '', texte: 'Moto.' },
    { type: 'cellule', seq: '1', colonne: 'NOTES', avant: txt('1', 'NOTES'), texte: 'x'.repeat(5001) },
    { type: 'ajout', seq: '2 bis', apres: 'introuvable', valeurs: { DECOR: 'COUR', 'Véhicules de jeu': 'Vélo.', NOTES: 'y'.repeat(5001) } },
    { type: 'ajout', seq: '900', valeurs: { DECOR: 'TOIT' } }, { type: 'ajout', seq: '0 A', valeurs: { DECOR: 'QUAI' } }] });
  const I18 = b.import, iV = S.DEPOUILLEMENT[0].map(affiche).indexOf('Véhicules  de jeu');
  test('v18 · import : colonne créée à la fin, titre tel quel, remplie', b.ok && b.colonnes.join() === 'Véhicules de jeu' && iV === nCol && affiche(S.DEPOUILLEMENT[lig('1') - 1][iV]) === 'Fourgon blanc.' && affiche(S.DEPOUILLEMENT[lig('4 B') - 1][iV]) === 'Moto.', [b, iV, nCol]);
  test('v18 · import : la date de tournage n’est pas créée, une colonne qui existe n’est pas doublée', b.conflits.some(c => /DATE TOURNAGE/.test(c)) && S.DEPOUILLEMENT[0].map(affiche).filter(x => /accessoires/i.test(x)).length === 1);
  test('v18 · import : textes de plus de 5000 caractères signalés, jamais coupés', b.conflits.filter(c => /5001 caractères/.test(c)).length === 2 && affiche(S.DEPOUILLEMENT[lig('2 bis') - 1][col('NOTES')]) === '');
  test('v18 · import : chaque séquence ajoutée à sa place d’après son numéro', lig('2 bis') === lig('2') + 1 && lig('0 A') === 2 && lig('900') === lig('307') + 1, [lig('2 bis'), lig('2'), lig('0 A'), lig('900'), lig('307')]);
  const T12 = [['SEQUENCE'], ['12'], ['12 BIS'], ['12 TER'], ['12 quater'], ['13']];
  test('v18 · place par numéro : 12 A avant 12 BIS, puis TER, QUATER (même ordre que l’app)', ctx.placeParNumero_(T12, 0, 0, '12 A') === 2 && ctx.placeParNumero_(T12, 0, 0, '12 QUINQUIES') === 5 && ctx.placeParNumero_(T12.filter(l => l[0] !== '12 quater'), 0, 0, '12 QUATER') === 4);
  test('v18 · import : version du dépouillement affichée, notée avec l’import', S.PARAMETRES.some(l => affiche(l[0]) === 'VERSION DEPOUILLEMENT' && affiche(l[1]) === '7') && jrn().some(j => j.ACTION === 'version du dépouillement' && j.IMPORT === I18));
  test('v18 · import : colonne créée notée au JOURNAL', jrn().some(j => j.ACTION === 'colonne créée' && j.IMPORT === I18 && j.COLONNE === 'Véhicules de jeu'));
  b = adm({ action: 'journal' });
  test('v18 · historique : la colonne créée est dite dans le résumé de l’import', b.imports[0].id === I18 && b.imports[0].colonnes.join() === 'Véhicules de jeu' && b.imports[0].n === 6 && b.imports[0].etat === 'terminé', b.imports[0]);
  // la colonne est déplacée dans le Sheet, puis l'import est annulé : elle est retrouvée par son titre
  S.DEPOUILLEMENT.forEach(l => l.splice(3, 0, l.splice(iV, 1)[0]));
  b = adm({ action: 'annulerImport', import: I18 });
  test('v18 · annuler l’import : colonne retrouvée après un déplacement et retirée, tout revient', b.ok && b.defaits === 6 && !b.laisses.length && etatDep() === DEP18, [b.defaits, b.laisses]);
  test('v18 · annuler l’import : la version affichée du dépouillement revient aussi', S.PARAMETRES.some(l => affiche(l[0]) === 'VERSION DEPOUILLEMENT' && affiche(l[1]) === ''));
  b = impo({ colonnesCreees: ['Véhicules'], changements: [{ type: 'cellule', seq: '1', colonne: 'Véhicules', avant: '', texte: 'Fourgon.' }] });
  poser('3', 'Véhicules', 'Ajouté à la main.');
  b = adm({ action: 'annulerImport', import: b.import });
  test('v18 · annuler l’import : une colonne remplie depuis reste, et c’est dit', b.ok && b.laisses.length === 1 && /Véhicules/.test(b.laisses[0]) && /remplie depuis/.test(b.laisses[0]) && col('Véhicules') === nCol && txt('1', 'Véhicules') === '');
  S.DEPOUILLEMENT.forEach(l => l.splice(nCol, 1));

  // import coupé en route : noté avant d'être écrit, donc visible et annulable ; relancé, il ne fait que le reste
  const deuxCases = [{ type: 'cellule', seq: '1', colonne: 'NOTES', avant: txt('1', 'NOTES'), texte: 'Coupure 1.' }, { type: 'cellule', seq: '3', colonne: 'NOTES', avant: txt('3', 'NOTES'), texte: 'Coupure 3.' }, { type: 'ajout', seq: '3 C', valeurs: { DECOR: 'COULOIR' } }];
  const ecrireCases = ctx.ecrireCases_;
  ctx.ecrireCases_ = (f, cases) => { if (cases.some(c => /Coupure 1/.test(c.v))) { ecrireCases(f, cases.slice(0, 1)); throw new Error('Service Spreadsheets timed out'); } return ecrireCases(f, cases); };
  b = impo({ changements: deuxCases });
  ctx.ecrireCases_ = ecrireCases;
  test('v18 · import coupé : phrase claire, avec ce qui est fait', !b.ok && b.code === 'IMPORT_COUPE' && /Relance l’aperçu/.test(b.message) && lig('3 C') > 0, b);
  let im = adm({ action: 'journal' }).imports[0];
  test('v18 · import coupé : « incomplet » dans l’historique', im.etat === 'incomplet' && im.n === 3);
  const avantReprise = S.JOURNAL.length;
  b = impo({ changements: deuxCases });
  test('v18 · import relancé : seulement ce qui manquait', b.ok && b.ecrits === 1 && b.ajoutees === 0 && txt('3', 'NOTES') === 'Coupure 3.' && b.conflits.length === 1 && /3 C : déjà/.test(b.conflits[0]) && S.JOURNAL.length === avantReprise + 2, b);
  let u = adm({ action: 'annulerImport', import: b.import });
  test('v18 · le deuxième import s’annule seul', u.ok && u.defaits === 1 && txt('3', 'NOTES') !== 'Coupure 3.' && txt('1', 'NOTES') === 'Coupure 1.');
  u = adm({ action: 'annulerImport', import: im.id });
  test('v18 · l’import coupé s’annule comme un autre (une écriture notée mais jamais faite n’a rien à défaire)', u.ok && u.defaits === 2 && u.dejaFaits === 1 && !u.laisses.length && etatDep() === DEP18, [u.defaits, u.dejaFaits, u.laisses]);

  // import trop long pour Google : il s'arrête proprement et dit ce qui reste
  const temps = ctx.TEMPS_IMPORT_MS; ctx.TEMPS_IMPORT_MS = -1;
  b = impo({ changements: deuxCases }); ctx.TEMPS_IMPORT_MS = temps;
  test('v18 · import trop long : rien de perdu, le reste est annoncé', b.ok && b.ecrits === 0 && b.restees === 3 && b.conflits.some(c => /3 écritures pas faites/.test(c)) && etatDep() === DEP18, b);

  // le tableau d'un contributeur revient en attente quand son import est annulé
  const TC = con({ action: 'envoyerTableau', fichier: 'Liste.xlsx', titres: 0, grille: [['N', 'Notes'], ['1', 'De la liste.']] }).id;
  b = impo({ soumission: TC, membre: 'contrib@test.fr', changements: [{ type: 'cellule', seq: '1', colonne: 'NOTES', avant: txt('1', 'NOTES'), texte: 'De la liste.' }] });
  test('v18 · tableau d’un contributeur importé : validé', b.ok && soum().find(x => x.ID === TC).STATUT === 'validée');
  adm({ action: 'annulerImport', import: b.import });
  test('v18 · import annulé : son tableau revient « en attente »', (x => x.STATUT === 'en attente' && !x['DECIDE PAR'] && !x['TEXTE ECRIT'])(soum().find(x => x.ID === TC)) && etatDep() === DEP18);
  con({ action: 'retirerProposition', id: TC });
  b = con({ action: 'envoyerTableau', fichier: 'Large.xlsx', titres: 0, grille: [Array(101).fill('t'), ['1']] });
  test('v18 · tableau de plus de 100 colonnes : refusé, jamais coupé en silence', !b.ok && b.code === 'TROP_GROS' && /101 colonnes/.test(b.message));

  // ---------- fiches décors et questions détachées ----------
  const D = () => S.DECORS.map(l => l.map(affiche)), nD = S.DECORS.length;
  b = con({ action: 'ficheDecor', decor: 'GARAGE', lieu: '', champs: { parking: 'Sans lieu' } });
  test('v18 · un décor sans LIEU a sa propre fiche, celle de LYON · GARAGE n’est pas touchée', b.ok && S.DECORS.length === nD + 1 && D()[1][5] !== 'Sans lieu' && D()[nD][0] === '' && D()[nD][5] === 'Sans lieu');
  b = con({ action: 'rattacherFiche', lieu: '', decor: 'GARAGE', versLieu: 'LYON', versDecor: 'CAVE' });
  test('v18 · rattacher une fiche : réservé aux administrateurs', !b.ok && b.code === 'REFUSE');
  b = adm({ action: 'rattacherFiche', lieu: '', decor: 'GARAGE', versLieu: 'LYON', versDecor: 'GARAGE' });
  test('v18 · rattacher une fiche à un décor qui en a déjà une : refusé, rien n’est écrasé', !b.ok && b.code === 'EXISTE' && D()[nD][1] === 'GARAGE');
  b = adm({ action: 'rattacherFiche', lieu: '', decor: 'GARAGE', versLieu: 'LYON', versDecor: 'CAVE' });
  test('v18 · fiche rattachée à un autre décor, notée au JOURNAL', b.ok && D()[nD][0] === 'LYON' && D()[nD][1] === 'CAVE' && b.decors.length === nD + 1 && jrn()[jrn().length - 1].ACTION === 'fiche rattachée');
  b = adm({ action: 'annuler', id: adm({ action: 'journal' }).journal[0].id });
  test('v18 · fiche rattachée : annulée depuis l’historique', b.ok && D()[nD][0] === '' && D()[nD][1] === 'GARAGE');
  S.DECORS.splice(nD, 1);
  const QD = con({ action: 'poserQuestion', seq: '999', question: 'Sur une séquence renumérotée ?', pour: ['MES'] }).id, qd = () => S.QUESTIONS.map(l => l.map(affiche)).find(l => l[0] === QD);
  b = adm({ action: 'rattacherQuestion', id: QD, seq: '888' });
  test('v18 · rattacher une question à une séquence absente : refusé', !b.ok && b.code === 'CONFLIT');
  b = adm({ action: 'rattacherQuestion', id: QD, seq: '4b' });
  test('v18 · question rattachée (numéro écrit comme dans le dépouillement)', b.ok && qd()[1] === '4 B' && b.questions.length === S.QUESTIONS.length);
  b = adm({ action: 'annuler', id: adm({ action: 'journal' }).journal[0].id });
  test('v18 · question rattachée : annulée depuis l’historique', b.ok && qd()[1] === '999');

  // ---------- plan de travail (PDT) ----------
  const pdf = x => Buffer.from('%PDF-1.4 ' + x).toString('base64');
  test('v18 · PDT : rien tant qu’aucun PDT n’est appliqué', post({ action: 'projet', idToken: 'lect' }).pdt === null);
  for (const act of ['deposerPdt', 'pdtPdf', 'pdtLus', 'enregistrerPdt', 'appliquerPdt', 'garderPdt']) test('v18 · PDT : ' + act + ' réservé aux administrateurs', (x => !x.ok && x.code === 'REFUSE')(con({ action: act, nom: 'x.pdf', base64: pdf('x') })));
  test('v18 · PDT : la liste des PDT reçus n’est pas envoyée à un contributeur', !('pdt' in post({ action: 'listeFds', idToken: 'lect' })));
  b = adm({ action: 'deposerPdt', nom: 'PDT 3.0.pdf', base64: pdf('trois') });
  const DP = ROOT.folders.find(f => f.name === 'PDT'), F30 = b.pdt && b.pdt.files[0];
  test('v18 · PDT : déposé, dossier PDT créé à côté du Sheet, noté au JOURNAL', b.ok && DP && F30 && F30.name === 'PDT 3.0.pdf' && jrn()[jrn().length - 1].ACTION === 'PDT déposé');
  b = adm({ action: 'pdtPdf', id: F30.id });
  test('v18 · PDT : PDF renvoyé pour être lu', b.ok && Buffer.from(b.base64, 'base64').toString() === '%PDF-1.4 trois' && !adm({ action: 'pdtPdf', id: PDFS[0].id }).ok);
  b = adm({ action: 'enregistrerPdt', id: F30.id, maj: F30.maj, json: '{"lignes":[]}', lecteur: 1 });
  b = adm({ action: 'pdtLus', ids: [{ id: F30.id, maj: F30.maj }], lecteur: 1 });
  test('v18 · PDT : lecture gardée dans CACHE et relue', b.ok && b.lus[F30.id] === '{"lignes":[]}');
  const L30 = [{ seq: '1', numero: '1', date: '14/01/2027', jour: '3', ville: 'GRENOBLE', decor: 'GARAGE', pages: '1 1/8' }, { seq: '', numero: '12pel', date: '15/01/2027', jour: '4', ville: '?', note: 'laissée de côté' }, { seq: '4 B', numero: '4B' }];
  b = adm({ action: 'appliquerPdt', id: F30.id, maj: F30.maj, version: '', lignes: L30 });
  test('v18 · PDT : version demandée', !b.ok && b.code === 'INVALIDE');
  b = adm({ action: 'appliquerPdt', id: F30.id, maj: F30.maj, version: '3.0', lignes: [{ seq: '1', numero: '1', date: 'le 14' }] });
  test('v18 · PDT : date illisible refusée', !b.ok && b.code === 'INVALIDE' && !S.PDT);
  b = adm({ action: 'appliquerPdt', id: F30.id, maj: F30.maj, version: '3.0', lignes: L30 });
  test('v18 · PDT appliqué : onglet PDT écrit, renvoyé à l’app', b.ok && b.fait === 'applique' && b.pdt.version === '3.0' && b.pdt.fichier === 'PDT 3.0.pdf' && b.pdt.lignes.length === 3 && L30.every((l, i) => Object.keys(l).every(k => (b.pdt.lignes[i][k] || '') === l[k])) && S.PDT.length === 4, b.pdt);
  const e30 = post({ action: 'projet', idToken: 'lect' });
  test('v18 · PDT : envoyé avec le dépouillement à toute l’équipe', e30.pdt.version === '3.0' && e30.pdt.lignes.length === 3 && e30.maj);
  test('v18 · PDT : dates et pages écrites en texte forcé (jamais converties par Google)', S.PDT.slice(1).some(l => l.includes("'14/01/2027") && l.includes("'1 1/8")));
  b = adm({ action: 'deposerPdt', nom: 'PDT 3.1.pdf', base64: pdf('trois un') });
  const F31 = b.pdt.files.find(f => f.name === 'PDT 3.1.pdf');
  b = adm({ action: 'garderPdt', id: F31.id, maj: F31.maj });
  test('v18 · « Garder la V3.0 » : le nouveau PDT n’est plus proposé, celui en place reste', b.ok && b.pdt.laisses.includes(F31.id + '-' + F31.maj) && post({ action: 'projet', idToken: 'lect' }).pdt.version === '3.0');
  b = adm({ action: 'appliquerPdt', id: F31.id, maj: F31.maj, version: '3.1', lignes: [{ seq: '1', numero: '1', date: '20/01/2027', jour: '8', ville: 'LYON' }] });
  test('v18 · PDT suivant : remplace tout l’ancien (aucune ligne en trop)', b.ok && b.pdt.version === '3.1' && b.pdt.lignes.length === 1 && post({ action: 'projet', idToken: 'lect' }).empreinte !== e30.empreinte);
  e = adm({ action: 'journal' }).journal.find(x => x.action === 'PDT appliqué');
  test('v18 · PDT : l’historique dit de quelle version à quelle version', e.annulable && e.avant === 'V3.0 · PDT 3.0.pdf' && e.apres === 'V3.1 · PDT 3.1.pdf');
  b = adm({ action: 'annuler', id: e.id });
  test('v18 · PDT : « Annuler » remet la V3.0 en entier', b.ok && b.pdt.version === '3.0' && b.pdt.lignes.length === 3 && b.pdt.lignes[1].note === 'laissée de côté' && b.pdt.lignes[2].seq === '4 B');
  e = adm({ action: 'journal' }).journal.filter(x => x.action === 'PDT appliqué')[1];
  b = adm({ action: 'annuler', id: e.id });
  test('v18 · PDT : annuler le premier vide l’onglet', b.ok && b.pdt === null && S.PDT.slice(1).every(l => l.every(x => x === '')));

  // ---------- FDS : lectures par version du lecteur ----------
  const FD = post({ action: 'listeFds', idToken: 'lect' }).files.find(f => f.name === 'FDS J3.pdf');
  test('v18 · FDS : une lecture d’avant la version 18 reste lisible par l’ancienne app', FD.lu && FD.lus.join() === '1' && post({ action: 'fdsLues', idToken: 'lect', ids: [{ id: FD.id, maj: FD.maj }] }).lues[FD.id]);
  test('v18 · FDS : … mais pas par le nouveau lecteur, qui relit le PDF', !post({ action: 'fdsLues', idToken: 'lect', ids: [{ id: FD.id, maj: FD.maj }], lecteur: 2 }).lues[FD.id]);
  adm({ action: 'enregistrerFds', id: FD.id, maj: FD.maj, json: '{"date":"2027-01-14","v":2}', lecteur: 2 });
  test('v18 · FDS : la nouvelle lecture est gardée pour toute l’équipe', post({ action: 'fdsLues', idToken: 'lect', ids: [{ id: FD.id, maj: FD.maj }], lecteur: 2 }).lues[FD.id] === '{"date":"2027-01-14","v":2}' && post({ action: 'listeFds', idToken: 'lect' }).files.find(f => f.id === FD.id).lus.join() === '2');
  test('v18 · le dépouillement n’a pas bougé pendant ces essais', etatDep() === DEP18);
}

// ---------- jalon 0 gardé ----------
r = post({ action: 'lignes', idToken: 'admin' });
test('action « lignes » du jalon 0 toujours servie', r.ok && r.lignes.length === 13 && r.lignes[0].ligne === 2);

// ---------- éditeur ----------
journal.length = 0; ctx.testerDepuisEditeur(); if (process.env.DBG) console.log(journal.join('\n'));
test('testerDepuisEditeur : résumé lisible', journal.some(l => /13 lignes sous l'en-tête/.test(l)) && journal.some(l => /3 PDF/.test(l)));

vm.runInContext(SRC, ctx);
r = post({ action: 'projet', idToken: 'admin' });
test('CLIENT_ID non rempli : refus CONFIG', !r.ok && r.code === 'CONFIG');

console.log('Script : ' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
