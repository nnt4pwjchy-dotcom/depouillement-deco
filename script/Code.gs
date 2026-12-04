/**
 * Dépouillement déco · Jalon 0 (preuve technique)
 * Porte d'accès aux données : ce script est attaché au Sheet de test
 * (Extensions > Apps Script) et s'exécute sous le compte propriétaire.
 *
 * À chaque appel :
 *   1. vérifie le jeton de connexion Google envoyé par l'app (signature
 *      contrôlée par Google, destinataire = notre identifiant client,
 *      adresse e-mail vérifiée, jeton non expiré) ;
 *   2. cherche l'adresse dans l'onglet UTILISATEURS ;
 *   3. renvoie les lignes de l'onglet DEPOUILLEMENT telles qu'écrites,
 *      ou refuse.
 *
 * Seule chose à remplir : CLIENT_ID ci-dessous (voir le guide, étape 2).
 */

var CLIENT_ID = 'COLLER_ICI_L_IDENTIFIANT_CLIENT.apps.googleusercontent.com';

var VERSION = 'jalon0-2';
var ONGLET_DONNEES = 'DEPOUILLEMENT';
var ONGLET_UTILISATEURS = 'UTILISATEURS';
var ROLES = ['administrateur', 'contributeur', 'lecteur'];

/** Ouvrir l'URL du script dans un navigateur : répond si le déploiement marche. */
function doGet() {
  return json_({ ok: true, service: 'depouillement-deco', version: VERSION, heure: new Date().toISOString() });
}

/** L'app envoie {action, idToken} en texte brut (évite la pré-vérification CORS). */
function doPost(e) {
  var t0 = Date.now();
  var rep;
  try {
    var corps = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    rep = traiter_(corps);
  } catch (err) {
    rep = { ok: false, code: 'ERREUR', message: String(err && err.message || err) };
  }
  rep.version = VERSION;
  rep.dureeScriptMs = Date.now() - t0;
  return json_(rep);
}

function traiter_(corps) {
  var id = verifierJeton_(corps.idToken);
  if (!id.ok) return id;

  var role = roleDe_(id.email);
  if (!role) {
    return { ok: false, code: 'NON_AUTORISE', email: id.email,
             message: "Cette adresse n'est pas dans la liste des personnes autorisées." };
  }

  if (corps.action === 'moi') return { ok: true, email: id.email, role: role };
  if (corps.action === 'lignes') {
    var d = lireDonnees_();
    return { ok: true, email: id.email, role: role, colonnes: d.colonnes, lignes: d.lignes };
  }
  return { ok: false, code: 'ACTION_INCONNUE', message: 'Action inconnue : ' + corps.action };
}

/** Vérifie un jeton d'identité Google (JWT) auprès de Google. */
function verifierJeton_(jeton) {
  if (!jeton || typeof jeton !== 'string') {
    return { ok: false, code: 'NON_CONNECTE', message: 'Aucun jeton de connexion reçu.' };
  }
  if (CLIENT_ID.indexOf('COLLER_ICI') === 0) {
    return { ok: false, code: 'CONFIG', message: 'CLIENT_ID non renseigné dans le script.' };
  }
  var cache = CacheService.getScriptCache();
  var cle = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, jeton));
  var enCache = cache.get(cle);
  var info;
  if (enCache) {
    info = JSON.parse(enCache);
  } else {
    var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(jeton),
                              { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) {
      return { ok: false, code: 'JETON_INVALIDE', message: 'Jeton refusé par Google (connexion expirée ?).' };
    }
    info = JSON.parse(r.getContentText());
  }
  var maintenant = Math.floor(Date.now() / 1000);
  var attendu = String(CLIENT_ID).trim();
  if (info.aud !== attendu) {
    return { ok: false, code: 'JETON_INVALIDE', message: 'Jeton émis pour une autre application. Script : …' +
             attendu.slice(-30) + ' ; app : …' + String(info.aud).slice(-30) };
  }
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
    return { ok: false, code: 'JETON_INVALIDE', message: 'Émetteur du jeton inconnu.' };
  }
  if (String(info.email_verified) !== 'true') return { ok: false, code: 'JETON_INVALIDE', message: 'Adresse e-mail non vérifiée par Google.' };
  if (!(Number(info.exp) > maintenant)) return { ok: false, code: 'JETON_EXPIRE', message: 'Connexion expirée, reconnecte-toi.' };

  if (!enCache) {
    var reste = Math.min(Number(info.exp) - maintenant, 3000);
    if (reste > 30) cache.put(cle, JSON.stringify({ aud: info.aud, iss: info.iss, email: info.email,
                                                     email_verified: info.email_verified, exp: info.exp }), reste);
  }
  return { ok: true, email: String(info.email).trim().toLowerCase() };
}

/** Rôle écrit dans UTILISATEURS (colonne A = e-mail, B = rôle), ou null. */
function roleDe_(email) {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLET_UTILISATEURS);
  if (!f) return null;
  var v = f.getDataRange().getDisplayValues();
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim().toLowerCase() === email) {
      var role = String(v[i][1]).trim().toLowerCase();
      return ROLES.indexOf(role) >= 0 ? role : null;
    }
  }
  return null;
}

/** Lignes de DEPOUILLEMENT telles qu'affichées dans le Sheet (texte, sans interprétation). */
function lireDonnees_() {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLET_DONNEES);
  if (!f) return { colonnes: [], lignes: [] };
  var v = f.getDataRange().getDisplayValues();
  var colonnes = v.length ? v[0] : [];
  var lignes = [];
  for (var i = 1; i < v.length; i++) {
    if (v[i].join('') === '') continue;
    lignes.push({ ligne: i + 1, cellules: v[i] });
  }
  return { colonnes: colonnes, lignes: lignes };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * À lancer une fois depuis l'éditeur (bouton Exécuter) pour donner les
 * autorisations au script. Affiche ce que le script lit, sans jeton.
 */
function testerDepuisEditeur() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) { Logger.log("ERREUR : ce script n'est attaché à aucun Sheet. Ouvre le Sheet de test, puis Extensions > Apps Script."); return; }
  Logger.log('Sheet attaché : ' + ss.getName());
  Logger.log('Onglets : ' + ss.getSheets().map(function (f) { return '[' + f.getName() + ']'; }).join(' '));
  if (!ss.getSheetByName(ONGLET_DONNEES)) Logger.log('ERREUR : aucun onglet nommé exactement ' + ONGLET_DONNEES);
  var d = lireDonnees_();
  Logger.log('Colonnes : ' + d.colonnes.join(' | '));
  Logger.log('Lignes lues : ' + d.lignes.length);
  Logger.log('Rôle de ' + Session.getEffectiveUser().getEmail() + ' : ' + roleDe_(Session.getEffectiveUser().getEmail().toLowerCase()));
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  Logger.log('Accès à Google pour vérifier les jetons : OK');
}
