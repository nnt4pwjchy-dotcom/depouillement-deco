/**
 * Dépouillement déco · Jalon 2 (connexion et rôles)
 * Porte d'accès aux données : ce script est attaché au Sheet du projet
 * (Extensions > Apps Script) et s'exécute sous le compte propriétaire.
 *
 * À chaque appel :
 *   1. vérifie le jeton de connexion Google envoyé par l'app (signature
 *      contrôlée par Google, destinataire = notre identifiant client,
 *      adresse e-mail vérifiée, jeton non expiré) ;
 *   2. cherche l'adresse dans l'onglet UTILISATEURS (rôle relu à chaque appel) ;
 *   3. vérifie que le rôle a le droit demandé (tableau DROITS ci-dessous) ;
 *   4. renvoie ce qui est écrit dans le Sheet (texte affiché et couleurs
 *      de fond), la liste des scénarios PDF du dossier SCENARIOS, ou refuse.
 *
 * Le script ne modifie jamais le dépouillement. Il écrit seulement :
 *   - dans le dossier CACHE (résultat de lecture des PDF, par un administrateur) ;
 *   - dans l'onglet UTILISATEURS (écran « Personnes », administrateurs seulement),
 *     chaque changement étant noté dans l'onglet JOURNAL.
 *
 * Seule chose à remplir : CLIENT_ID ci-dessous (déjà fait au jalon 0 : recopier la même valeur).
 */

var CLIENT_ID = 'COLLER_ICI_L_IDENTIFIANT_CLIENT.apps.googleusercontent.com';

var VERSION = 'jalon2-1';
var ONGLETS = { dep: 'DEPOUILLEMENT', users: 'UTILISATEURS', params: 'PARAMETRES', decors: 'DECORS', journal: 'JOURNAL' };
var ROLES = ['administrateur', 'contributeur', 'lecteur'];

/**
 * Droits par rôle (grille validée le 4 décembre 2026). Chaque rôle a les droits du rôle du dessous.
 * Seuls « consulter », « enregistrerLecture » et « personnes » servent déjà (jalon 2) ;
 * les autres sont envoyés à l'app pour préparer les jalons 3 et 4 (propositions, fiches, remarques).
 */
var DROITS_LECTEUR = ['consulter', 'ficheDecor', 'remarque'];
var DROITS_CONTRIBUTEUR = DROITS_LECTEUR.concat(['journal', 'proposerCellule', 'proposerContexte', 'proposerDateTournage',
  'proposerSequence', 'repondreQuestion', 'noteFiche', 'commenter']);
var DROITS = {
  lecteur: DROITS_LECTEUR,
  contributeur: DROITS_CONTRIBUTEUR,
  administrateur: DROITS_CONTRIBUTEUR.concat(['valider', 'colonnes', 'deposerScenario', 'deposerFds', 'personnes', 'projets', 'enregistrerLecture'])
};
/** Droit demandé par chaque action. Une action absente de ce tableau est refusée. */
var ACTIONS = {
  moi: 'consulter', lignes: 'consulter', projet: 'consulter', scenarioPdf: 'consulter', scenarioLu: 'consulter',
  enregistrerLecture: 'enregistrerLecture',
  personnes: 'personnes', ajouterPersonne: 'personnes', modifierPersonne: 'personnes', retirerPersonne: 'personnes'
};
var DOSSIER_SCENARIOS = 'SCENARIOS';
var DOSSIER_CACHE = 'CACHE';
var MAX_LECTURE = 5 * 1024 * 1024;     // taille maximale d'un résultat de lecture de PDF (JSON)
var MAX_PDF = 30 * 1024 * 1024;        // taille maximale d'un PDF envoyé à l'app

/** Ouvrir l'URL du script dans un navigateur : répond si le déploiement marche. */
function doGet() {
  return json_({ ok: true, service: 'depouillement-deco', version: VERSION, heure: new Date().toISOString() });
}

/** L'app envoie {action, idToken, ...} en texte brut (évite la pré-vérification CORS). */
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
  var base = { ok: true, email: id.email, role: role, droits: DROITS[role] };

  var requis = ACTIONS[corps.action];
  if (!requis) return { ok: false, code: 'ACTION_INCONNUE', message: 'Action inconnue : ' + corps.action };
  if (DROITS[role].indexOf(requis) < 0) {
    return { ok: false, code: 'REFUSE', role: role, message: 'Ton rôle (' + role + ') ne permet pas cette action.' };
  }

  switch (corps.action) {
    case 'moi': return base;
    case 'lignes': {                           // jalon 0, gardé pour compatibilité
      var g = lireOnglet_(ONGLETS.dep, false);
      return extend_(base, { colonnes: g.valeurs[0] || [], lignes: g.valeurs.slice(1).map(function (v, i) { return { ligne: i + 2, cellules: v }; })
        .filter(function (l) { return l.cellules.join('') !== ''; }) });
    }
    case 'projet': return extend_(base, projet_(corps.connu));
    case 'scenarioPdf': return extend_(base, scenarioPdf_(corps.id));
    case 'scenarioLu': return extend_(base, scenarioLu_(corps.id, corps.cle));
    case 'enregistrerLecture': return extend_(base, enregistrerLecture_(corps.id, corps.cle, corps.json));
    case 'personnes': return extend_(base, listePersonnes_());
    case 'ajouterPersonne': return modifierPersonnes_(base, 'ajouter', corps);
    case 'modifierPersonne': return modifierPersonnes_(base, 'modifier', corps);
    case 'retirerPersonne': return modifierPersonnes_(base, 'retirer', corps);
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
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.users);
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

/* ---------- Personnes (onglet UTILISATEURS : A = e-mail, B = rôle, C = nom, D = note) ---------- */

/** Adresse du compte propriétaire (celui qui exécute le script) : il ne peut être ni retiré ni rétrogradé. */
function proprietaire_() {
  try { return String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { return ''; }
}
function ongletPersonnes_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var f = ss.getSheetByName(ONGLETS.users);
  if (!f) {
    f = ss.insertSheet(ONGLETS.users);
    f.getRange(1, 1, 1, 4).setValues([['EMAIL', 'ROLE', 'NOM', 'NOTE']]);
  }
  return f;
}
/** Toutes les lignes de UTILISATEURS, telles qu'écrites (rôle inconnu signalé, pas corrigé). */
function lirePersonnes_() {
  var v = ongletPersonnes_().getDataRange().getDisplayValues();
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var email = String(v[i][0] || '').trim();
    if (!email) continue;
    var roleEcrit = String(v[i][1] || '').trim();
    var role = roleEcrit.toLowerCase();
    out.push({ ligne: i + 1, email: email.toLowerCase(), role: ROLES.indexOf(role) >= 0 ? role : '', roleEcrit: roleEcrit,
               nom: String(v[i][2] || '').trim(), note: String(v[i][3] || '').trim() });
  }
  return out;
}
function listePersonnes_() {
  return { personnes: lirePersonnes_(), proprietaire: proprietaire_() };
}
/** Texte écrit tel quel dans le Sheet : jamais interprété comme une formule. */
function texte_(v) { v = String(v == null ? '' : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
var EMAIL_RE = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/;

/**
 * Ajouter, changer le rôle (et le nom) ou retirer une personne. Règles :
 *   - adresse valide, rôle parmi les trois ;
 *   - pas de doublon ;
 *   - le propriétaire du script reste administrateur ;
 *   - il reste toujours au moins un administrateur.
 * Chaque changement est noté dans JOURNAL. Renvoie la liste à jour.
 */
function modifierPersonnes_(base, quoi, corps) {
  var email = String(corps.email || '').trim().toLowerCase();
  var role = String(corps.role || '').trim().toLowerCase();
  var nom = String(corps.nom == null ? '' : corps.nom).trim().slice(0, 80);
  var refus = function (code, message) { return { ok: false, code: code, message: message }; };
  if (!EMAIL_RE.test(email) || email.length > 200) return refus('INVALIDE', 'Adresse e-mail invalide : ' + (email || '(vide)') + '.');
  if (quoi !== 'retirer' && ROLES.indexOf(role) < 0) return refus('INVALIDE', 'Rôle inconnu. Choisir administrateur, contributeur ou lecteur.');

  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var f = ongletPersonnes_();
    var liste = lirePersonnes_();
    var p = null;
    for (var i = 0; i < liste.length; i++) if (liste[i].email === email) { p = liste[i]; break; }
    var proprio = proprietaire_();
    var admins = liste.filter(function (x) { return x.role === 'administrateur'; });
    var dernierAdmin = p && p.role === 'administrateur' && admins.length <= 1;

    if (quoi === 'ajouter') {
      if (p) return refus('DOUBLON', email + ' est déjà dans la liste (' + (p.roleEcrit || 'sans rôle') + ').');
      var n = f.getLastRow() + 1;
      f.getRange(n, 1, 1, 4).setValues([[texte_(email), role, texte_(nom), texte_('Ajouté depuis l\'app par ' + base.email)]]);
      journal_(base.email, 'personne ajoutée', n, 'ROLE', '', role + (nom ? ' (' + nom + ')' : '') + ' · ' + email);
    } else if (!p) {
      return refus('INTROUVABLE', email + " n'est pas dans la liste (déjà retiré ?).");
    } else if (quoi === 'modifier') {
      if (role !== 'administrateur' && email === proprio) return refus('PROTEGE', 'Le propriétaire du Sheet reste administrateur.');
      if (role !== 'administrateur' && dernierAdmin) return refus('DERNIER_ADMIN', 'Il faut au moins un administrateur : nomme quelqu\'un d\'autre avant.');
      if (role !== p.role || p.roleEcrit !== role) {
        f.getRange(p.ligne, 2).setValue(role);
        journal_(base.email, 'rôle modifié', p.ligne, 'ROLE', p.roleEcrit, role + ' · ' + email);
      }
      if (corps.nom != null && nom !== p.nom) {
        f.getRange(p.ligne, 3).setValue(texte_(nom));
        journal_(base.email, 'nom modifié', p.ligne, 'NOM', p.nom, nom + ' · ' + email);
      }
    } else if (quoi === 'retirer') {
      if (email === proprio) return refus('PROTEGE', 'Le propriétaire du Sheet ne peut pas être retiré.');
      if (dernierAdmin) return refus('DERNIER_ADMIN', 'Il faut au moins un administrateur : nomme quelqu\'un d\'autre avant.');
      f.deleteRow(p.ligne);
      journal_(base.email, 'personne retirée', p.ligne, 'ROLE', p.roleEcrit + (p.nom ? ' (' + p.nom + ')' : '') + ' · ' + email, '');
    }
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  // le rôle de la personne connectée a pu changer (elle s'est retirée ses droits) : relu
  var moi = roleDe_(base.email);
  var rep = extend_({ ok: true, email: base.email, role: moi, droits: moi ? DROITS[moi] : [], fait: quoi }, listePersonnes_());
  return rep;
}
/** Une ligne dans JOURNAL : DATE, EMAIL, ACTION, ONGLET, LIGNE, COLONNE, AVANT, APRES. */
function journal_(qui, action, ligne, colonne, avant, apres) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var f = ss.getSheetByName(ONGLETS.journal);
  if (!f) {
    f = ss.insertSheet(ONGLETS.journal);
    f.getRange(1, 1, 1, 8).setValues([['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES']]);
  }
  f.appendRow([new Date(), texte_(qui), action, ONGLETS.users, ligne, colonne, texte_(avant), texte_(apres)]);
}

/**
 * Un onglet tel qu'affiché : valeurs = texte affiché (dates, nombres comme dans le Sheet),
 * fonds = couleurs de fond autres que le blanc, {"ligne:colonne": "#rrggbb"} (0 = première ligne).
 */
function lireOnglet_(nom, avecFonds) {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom);
  if (!f) return { onglet: nom, absent: true, valeurs: [], fonds: {} };
  var plage = f.getDataRange();
  var valeurs = plage.getDisplayValues();
  // retire les lignes vides en fin d'onglet (mise en forme sans texte)
  while (valeurs.length && valeurs[valeurs.length - 1].join('') === '') valeurs.pop();
  var fonds = {};
  if (avecFonds && valeurs.length) {
    var bg = f.getRange(1, 1, valeurs.length, valeurs[0].length).getBackgrounds();
    for (var r = 0; r < bg.length; r++) for (var c = 0; c < bg[r].length; c++) {
      var h = String(bg[r][c] || '').toLowerCase();
      if (h && h !== '#ffffff' && h !== 'white') fonds[r + ':' + c] = h;
    }
  }
  return { onglet: nom, valeurs: valeurs, fonds: fonds };
}

/** Tout ce qu'il faut à l'app, avec une empreinte : si l'app a déjà cette version, rien n'est renvoyé. */
function projet_(connu) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var donnees = {
    sheet: { nom: ss.getName(), fuseau: ss.getSpreadsheetTimeZone() },
    dep: lireOnglet_(ONGLETS.dep, true),
    parametres: lireOnglet_(ONGLETS.params, false).valeurs,
    decors: lireOnglet_(ONGLETS.decors, false).valeurs,
    scenarios: listerScenarios_(ss)
  };
  var empreinte = Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5, JSON.stringify(donnees), Utilities.Charset.UTF_8)).replace(/=+$/, '');
  if (connu && connu === empreinte) return { inchange: true, empreinte: empreinte, lu: new Date().toISOString() };
  donnees.empreinte = empreinte;
  donnees.lu = new Date().toISOString();
  return donnees;
}

/** Valeur d'un paramètre (colonne A = nom, B = valeur), en ignorant majuscules et accents. */
function parametre_(nom) {
  var v = lireOnglet_(ONGLETS.params, false).valeurs;
  var cle = plier_(nom);
  for (var i = 1; i < v.length; i++) if (plier_(v[i][0]) === cle) return String(v[i][1] || '').trim();
  return '';
}
function plier_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Dossier des scénarios : PARAMETRES › DOSSIER SCENARIOS (lien ou identifiant), sinon SCENARIOS à côté du Sheet. */
function dossierScenarios_(ss) {
  var p = parametre_('DOSSIER SCENARIOS');
  if (p) {
    var m = /[-\w]{20,}/.exec(p.replace(/^.*folders\//, ''));
    if (m) { try { return DriveApp.getFolderById(m[0]); } catch (e) { return null; } }
  }
  var parents = DriveApp.getFileById(ss.getId()).getParents();
  while (parents.hasNext()) {
    var it = parents.next().getFoldersByName(DOSSIER_SCENARIOS);
    if (it.hasNext()) return it.next();
  }
  return null;
}
/** Dossier CACHE, à côté du dossier des scénarios ; créé si besoin (creer = true). */
function dossierCache_(scen, creer) {
  var parents = scen.getParents();
  var parent = parents.hasNext() ? parents.next() : null;
  if (!parent) return null;
  var it = parent.getFoldersByName(DOSSIER_CACHE);
  if (it.hasNext()) return it.next();
  return creer ? parent.createFolder(DOSSIER_CACHE) : null;
}

/** PDF du dossier SCENARIOS (nom, date de modification) et lectures déjà gardées dans CACHE. */
function listerScenarios_(ss) {
  var d = dossierScenarios_(ss);
  if (!d) return { dossier: false, fichiers: [] };
  var lus = {};
  var cache = dossierCache_(d, false);
  if (cache) {
    var c = cache.getFiles();
    while (c.hasNext()) { var n = c.next().getName(); var m = /^scenario-(.+)\.json$/.exec(n); if (m) lus[m[1]] = true; }
  }
  var out = [];
  var it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() !== MimeType.PDF) continue;
    var maj = f.getLastUpdated().getTime();
    var pre = f.getId() + '-' + maj + '-';
    out.push({ id: f.getId(), nom: f.getName(), maj: maj, taille: f.getSize(),
               lus: Object.keys(lus).filter(function (k) { return k.indexOf(pre) === 0; }) });
  }
  out.sort(function (a, b) { return a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0; });
  return { dossier: true, nom: d.getName(), fichiers: out };
}

/** Un PDF du dossier SCENARIOS (et seulement de ce dossier), en base64. */
function fichierScenario_(id) {
  var d = dossierScenarios_(SpreadsheetApp.getActiveSpreadsheet());
  if (!d || !id) return null;
  var f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return null; }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  return dedans && f.getMimeType() === MimeType.PDF && !f.isTrashed() ? { fichier: f, dossier: d } : null;
}
function scenarioPdf_(id) {
  var s = fichierScenario_(id);
  if (!s) return { ok: false, code: 'INTROUVABLE', message: "Ce PDF n'est pas dans le dossier des scénarios." };
  if (s.fichier.getSize() > MAX_PDF) return { ok: false, code: 'TROP_GROS', message: 'PDF trop volumineux.' };
  return { id: id, maj: s.fichier.getLastUpdated().getTime(), base64: Utilities.base64Encode(s.fichier.getBlob().getBytes()) };
}

/** Clé de lecture : <id du PDF>-<date de modification>-<empreinte des réglages de lecture>. */
function cleValide_(s, cle) {
  return typeof cle === 'string' && /^[-\w]+$/.test(cle) && cle.length < 200 &&
         cle.indexOf(s.fichier.getId() + '-' + s.fichier.getLastUpdated().getTime() + '-') === 0;
}
function scenarioLu_(id, cle) {
  var s = fichierScenario_(id);
  if (!s || !cleValide_(s, cle)) return { ok: false, code: 'INTROUVABLE', message: 'Lecture inconnue.' };
  var cache = dossierCache_(s.dossier, false);
  var it = cache ? cache.getFilesByName('scenario-' + cle + '.json') : null;
  if (!it || !it.hasNext()) return { ok: false, code: 'ABSENT', message: 'Pas encore lu.' };
  return { id: id, cle: cle, json: it.next().getBlob().getDataAsString('UTF-8') };
}
/** Garde le résultat de lecture d'un PDF pour toute l'équipe (administrateur seulement) ; efface les anciennes lectures du même PDF. */
function enregistrerLecture_(id, cle, json) {
  var s = fichierScenario_(id);
  if (!s || !cleValide_(s, cle)) return { ok: false, code: 'INTROUVABLE', message: 'Ce PDF a changé ou a quitté le dossier.' };
  if (typeof json !== 'string' || json.length > MAX_LECTURE) return { ok: false, code: 'TROP_GROS', message: 'Lecture trop volumineuse.' };
  try { JSON.parse(json); } catch (e) { return { ok: false, code: 'ERREUR', message: 'Lecture illisible.' }; }
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var cache = dossierCache_(s.dossier, true);
    var it = cache.getFiles();
    while (it.hasNext()) {
      var f = it.next();
      if (f.getName().indexOf('scenario-' + id + '-') === 0) f.setTrashed(true);
    }
    cache.createFile('scenario-' + cle + '.json', json, 'application/json');
  } finally { verrou.releaseLock(); }
  return { enregistre: true, cle: cle };
}

function extend_(a, b) { for (var k in b) a[k] = b[k]; return a; }
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * À lancer depuis l'éditeur (bouton Exécuter) après chaque mise à jour du script :
 * donne les autorisations (Sheet, Drive, vérification des jetons) et affiche ce que le script lit.
 */
function testerDepuisEditeur() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) { Logger.log("ERREUR : ce script n'est attaché à aucun Sheet. Ouvre le Sheet, puis Extensions > Apps Script."); return; }
  Logger.log('Script ' + VERSION + ' · Sheet attaché : ' + ss.getName());
  Logger.log('Onglets : ' + ss.getSheets().map(function (f) { return '[' + f.getName() + ']'; }).join(' '));
  for (var k in ONGLETS) if (!ss.getSheetByName(ONGLETS[k])) Logger.log('ATTENTION : aucun onglet nommé exactement ' + ONGLETS[k]);
  var p = projet_('');
  Logger.log('DEPOUILLEMENT : ' + Math.max(0, p.dep.valeurs.length - 1) + ' lignes sous l\'en-tête, ' + Object.keys(p.dep.fonds).length + ' cellules colorées');
  Logger.log('Colonnes : ' + (p.dep.valeurs[0] || []).join(' | '));
  Logger.log('PARAMETRES : ' + p.parametres.slice(1).filter(function (l) { return l[0]; }).map(function (l) { return l[0] + ' = ' + l[1]; }).join(' ; '));
  Logger.log('Scénarios : ' + (p.scenarios.dossier ? p.scenarios.fichiers.length + ' PDF dans ' + p.scenarios.nom + ' : ' +
    p.scenarios.fichiers.map(function (f) { return f.nom + (f.lus.length ? ' (déjà lu)' : ''); }).join(', ') : 'dossier SCENARIOS introuvable à côté du Sheet'));
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  Logger.log('Rôle de ' + me + ' (propriétaire) : ' + roleDe_(me) + (roleDe_(me) === 'administrateur' ? '' : '  ATTENTION : le propriétaire doit être administrateur dans UTILISATEURS'));
  var pers = lirePersonnes_();
  Logger.log('UTILISATEURS : ' + pers.length + ' personnes, dont ' + pers.filter(function (x) { return x.role === 'administrateur'; }).length + ' administrateur(s)' +
    (pers.some(function (x) { return !x.role; }) ? ' ; rôle illisible pour : ' + pers.filter(function (x) { return !x.role; }).map(function (x) { return x.email + ' (« ' + x.roleEcrit + ' »)'; }).join(', ') : ''));
  if (!ss.getSheetByName(ONGLETS.journal)) Logger.log('ATTENTION : aucun onglet JOURNAL (il sera créé au premier changement de personne)');
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  Logger.log('Accès à Google pour vérifier les jetons : OK');
  Logger.log('Empreinte de la version actuelle : ' + p.empreinte);
}
