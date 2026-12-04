// Tests du script Google (Code.gs) avec des services Google simulés.
// Lancer : node tests/test_script.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CLIENT = 'test-client.apps.googleusercontent.com';
const code = fs.readFileSync(path.join(__dirname, '..', 'script', 'Code.gs'), 'utf8')
  .replace(/var CLIENT_ID = '[^']*';/, "var CLIENT_ID = '" + CLIENT + "';");

const SHEETS = {
  DEPOUILLEMENT: [['SEQUENCE', 'DECOR', 'ACCESSOIRES'], ['101', 'COMMISSARIAT FICTIF', 'Dossiers, tampon'],
                  ['', '', ''], ['102', 'PARKING IMAGINAIRE', '']],
  UTILISATEURS: [['EMAIL', 'ROLE'], [' Admin@Test.fr ', 'Administrateur'], ['lect@test.fr', 'lecteur'],
                 ['bizarre@test.fr', 'chef']]
};
const now = Math.floor(Date.now() / 1000);
const TOKENS = {
  admin: { aud: CLIENT, iss: 'https://accounts.google.com', email: 'admin@test.fr', email_verified: 'true', exp: String(now + 3600) },
  lect: { aud: CLIENT, iss: 'accounts.google.com', email: 'LECT@test.fr', email_verified: 'true', exp: String(now + 3600) },
  inconnu: { aud: CLIENT, iss: 'accounts.google.com', email: 'inconnu@test.fr', email_verified: 'true', exp: String(now + 3600) },
  bizarre: { aud: CLIENT, iss: 'accounts.google.com', email: 'bizarre@test.fr', email_verified: 'true', exp: String(now + 3600) },
  autreAppli: { aud: 'autre.apps.googleusercontent.com', iss: 'accounts.google.com', email: 'admin@test.fr', email_verified: 'true', exp: String(now + 3600) },
  nonVerifie: { aud: CLIENT, iss: 'accounts.google.com', email: 'admin@test.fr', email_verified: 'false', exp: String(now + 3600) },
  expire: { aud: CLIENT, iss: 'accounts.google.com', email: 'admin@test.fr', email_verified: 'true', exp: String(now - 10) },
  faussaire: { aud: CLIENT, iss: 'evil.example', email: 'admin@test.fr', email_verified: 'true', exp: String(now + 3600) }
};
let appelsGoogle = 0;
const cacheStore = {};
const ctx = {
  JSON, Math, Date, String, Number, encodeURIComponent,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => SHEETS[n] ? { getDataRange: () => ({ getDisplayValues: () => SHEETS[n] }) } : null }) },
  UrlFetchApp: { fetch: url => {
    appelsGoogle++;
    const t = decodeURIComponent(url.split('id_token=')[1]);
    const info = TOKENS[t];
    return { getResponseCode: () => info ? 200 : 400, getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
  } },
  CacheService: { getScriptCache: () => ({ get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; } }) },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s).digest()),
    base64EncodeWebSafe: b => Buffer.from(b).toString('base64url') },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ texte: t }) }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@test.fr' }) },
  Logger: { log: () => {} }
};
vm.createContext(ctx);
vm.runInContext(code, ctx);

function post(corps) {
  return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(corps) } }).texte);
}
let ok = 0, ko = 0;
function test(nom, cond) { if (cond) { ok++; } else { ko++; console.log('ÉCHEC : ' + nom); } }

let r = JSON.parse(ctx.doGet().texte);
test('doGet répond', r.ok === true && r.version);

r = post({ action: 'lignes', idToken: 'admin' });
test('admin lit les lignes', r.ok && r.role === 'administrateur' && r.email === 'admin@test.fr');
test('colonnes telles qu\'écrites', JSON.stringify(r.colonnes) === JSON.stringify(SHEETS.DEPOUILLEMENT[0]));
test('ligne vide ignorée, numéros de ligne du Sheet gardés', r.lignes.length === 2 && r.lignes[0].ligne === 2 && r.lignes[1].ligne === 4);
test('cellules non modifiées', r.lignes[0].cellules[2] === 'Dossiers, tampon');
test('durée mesurée', typeof r.dureeScriptMs === 'number');

const avant = appelsGoogle;
post({ action: 'lignes', idToken: 'admin' });
test('jeton mis en cache (pas de 2e appel à Google)', appelsGoogle === avant);

r = post({ action: 'moi', idToken: 'lect' });
test('lecteur reconnu (majuscules et espaces ignorés)', r.ok && r.role === 'lecteur' && r.email === 'lect@test.fr');

r = post({ action: 'lignes', idToken: 'inconnu' });
test('adresse non listée refusée', !r.ok && r.code === 'NON_AUTORISE' && !r.lignes);
r = post({ action: 'lignes', idToken: 'bizarre' });
test('rôle inconnu refusé', !r.ok && r.code === 'NON_AUTORISE' && !r.lignes);
r = post({ action: 'lignes', idToken: 'autreAppli' });
test('jeton d\'une autre appli refusé', !r.ok && r.code === 'JETON_INVALIDE');
r = post({ action: 'lignes', idToken: 'nonVerifie' });
test('e-mail non vérifié refusé', !r.ok && r.code === 'JETON_INVALIDE');
r = post({ action: 'lignes', idToken: 'expire' });
test('jeton expiré refusé', !r.ok && r.code === 'JETON_EXPIRE');
r = post({ action: 'lignes', idToken: 'faussaire' });
test('émetteur inconnu refusé', !r.ok && r.code === 'JETON_INVALIDE');
r = post({ action: 'lignes', idToken: 'nimportequoi' });
test('jeton rejeté par Google refusé', !r.ok && r.code === 'JETON_INVALIDE');
r = post({ action: 'lignes' });
test('sans jeton refusé', !r.ok && r.code === 'NON_CONNECTE');
r = JSON.parse(ctx.doPost({ postData: { contents: 'pas du json' } }).texte);
test('corps illisible : erreur propre', !r.ok && r.code === 'ERREUR');
r = post({ action: 'supprimer', idToken: 'admin' });
test('action inconnue refusée', !r.ok && r.code === 'ACTION_INCONNUE');

const brut = fs.readFileSync(path.join(__dirname, '..', 'script', 'Code.gs'), 'utf8');
vm.runInContext(brut, ctx);
r = post({ action: 'lignes', idToken: 'admin' });
test('CLIENT_ID non rempli : refus CONFIG', !r.ok && r.code === 'CONFIG');

console.log('Script : ' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
