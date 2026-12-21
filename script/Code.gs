/**
 * Dépouillement déco · Version 14 (deux rôles : administrateur et contributeur ; dossiers du projet dans Drive ;
 * heure du récap et décors suivis choisis par chacun ; import de tableaux d'autres membres avec correspondance des colonnes,
 * aperçu, garder / remplacer / ignorer, annulation en un clic). Jalon 4b (e-mails : récap, alertes groupées, invitation ; « Mes e-mails » ; demande d'accès ;
 * réimport d'un fichier Excel ; fiches d'intervention ; annulations depuis le journal) ; jalon 4 (mode Modifier, questions,
 * fiches décors, FDS, informations du projet) ; propositions et validation depuis le jalon 3, rôles depuis le jalon 2.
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
 * Ce que le script écrit :
 *   - DEPOUILLEMENT : seulement le texte validé par un administrateur (proposition validée,
 *     modification d'un administrateur, ajout / suppression de séquence validé). La DATE TOURNAGE
 *     ne s'écrit jamais depuis l'app (elle vient des FDS). Le texte est écrit tel quel (jamais une formule,
 *     jamais converti en date ou en nombre). Si la cellule a changé depuis que la personne l'a lue :
 *     conflit, rien n'est écrit.
 *   - SOUMISSIONS : les propositions (en attente, validées, refusées, retirées) et leurs commentaires ;
 *   - JOURNAL : une ligne par changement (annulable par un administrateur pour les cellules) ;
 *   - UTILISATEURS : écran « Personnes » (administrateurs) ;
 *   - QUESTIONS : une ligne par question (posée sans validation ; réponse d'un contributeur validée par un admin) ;
 *   - DECORS : fiches décors (tout le monde, notes : contributeurs ; la dernière écriture l'emporte, annulable depuis le journal) ;
 *   - REMARQUES : remarques de l'équipe ; DEMANDES : demandes d'accès (comptes absents de UTILISATEURS) ;
 *   - PARAMETRES : informations du projet (administrateurs ; jamais les réglages techniques) ;
 *   - dossier FDS : feuilles de service déposées par un administrateur ;
 *   - dossiers CACHE (lecture des PDF) et VERSIONS (photo quotidienne du dépouillement).
 *
 * Automatismes (à installer une fois : exécuter installerAutomatismes depuis l'éditeur) :
 *   - recapQuotidien, vers 8 h : récap à chaque personne qui l'a choisi (« Mes e-mails »), seulement s'il y a du nouveau ;
 *   - envoyerAlertes, chaque minute : alertes groupées (envoi après 10 min sans nouvel événement, au plus tard 30 min
 *     après le premier), selon le choix de chacun (Toutes / Seulement ce qui me concerne / Aucune) ;
 *   - photoQuotidienne, vers 3 h : photo du dépouillement dans VERSIONS s'il a changé.
 * Expéditeur des e-mails : « Dépouillement {TITRE du projet} ». Quota Gmail : environ 100 destinataires par jour
 * (compte gratuit) ; quand il est épuisé, les e-mails ne partent plus jusqu'au lendemain (noté dans les journaux d'exécution).
 *
 * Seule chose à remplir : CLIENT_ID ci-dessous (déjà fait au jalon 0 : recopier la même valeur).
 */

var CLIENT_ID = 'COLLER_ICI_L_IDENTIFIANT_CLIENT.apps.googleusercontent.com';

var VERSION = 'v15-1';
var ONGLETS = { dep: 'DEPOUILLEMENT', users: 'UTILISATEURS', params: 'PARAMETRES', decors: 'DECORS', journal: 'JOURNAL', soum: 'SOUMISSIONS',
  questions: 'QUESTIONS', remarques: 'REMARQUES', demandes: 'DEMANDES' };
// version 14 (décision du 20/12/2026) : plus que deux rôles. Une ligne « lecteur » restée dans UTILISATEURS = rôle illisible, sans accès.
var ROLES = ['administrateur', 'contributeur'];

/**
 * Droits par rôle (grille validée le 4 décembre 2026). Chaque rôle a les droits du rôle du dessous.
 * Jalon 3 : propositions (proposerCellule, proposerContexte, proposerSequence), commentaires (commenter), journal,
 * validation (valider). Jalon 4 : poser une question (tout le monde, sans validation), répondre (contributeur : validé
 * par un admin ; admin : direct), fiches décors (ficheDecor ; NOTES : noteFiche), remarques, FDS (deposerFds),
 * informations du projet (infosProjet). Plus de droit sur la DATE TOURNAGE : elle vient des FDS (décision du 04/12/2026).
 * colonnes, deposerScenario, projets : plus tard.
 */
// retours du 07/12/2026 : propositions et historique (journal) réservés aux administrateurs
// version 14 : le rôle lecteur disparaît ; le contributeur garde tous ses droits (dont ceux de l'ancien lecteur)
var DROITS_CONTRIBUTEUR = ['consulter', 'ficheDecor', 'remarque', 'poserQuestion', 'proposerCellule', 'proposerContexte',
  'proposerSequence', 'repondreQuestion', 'noteFiche', 'commenter'];
var DROITS = {
  contributeur: DROITS_CONTRIBUTEUR,
  administrateur: DROITS_CONTRIBUTEUR.concat(['journal', 'valider', 'colonnes', 'deposerScenario', 'deposerFds', 'personnes', 'projets', 'enregistrerLecture', 'infosProjet'])
};
/** Droit demandé par chaque action. Une action absente de ce tableau est refusée. */
var ACTIONS = {
  moi: 'consulter', lignes: 'consulter', projet: 'consulter', scenarioPdf: 'consulter', scenarioLu: 'consulter',
  enregistrerLecture: 'enregistrerLecture',
  personnes: 'personnes', ajouterPersonne: 'personnes', modifierPersonne: 'personnes', retirerPersonne: 'personnes',
  // jalon 3 (« proposer » vérifie ensuite le droit précis : colonne QUESTIONS, contexte, date, séquence)
  proposer: 'proposerCellule', retirerProposition: 'proposerCellule', propositions: 'journal', commenterProposition: 'commenter',
  journal: 'journal', decider: 'valider', annuler: 'valider', photo: 'consulter', prendrePhoto: 'valider',
  // jalon 4
  proposerLot: 'proposerCellule', poserQuestion: 'poserQuestion', repondreQuestion: 'repondreQuestion',
  ficheDecor: 'ficheDecor', remarque: 'remarque', modifierInfos: 'infosProjet',
  listeFds: 'consulter', fdsPdf: 'consulter', fdsLues: 'consulter', enregistrerFds: 'enregistrerLecture', deposerFds: 'deposerFds',
  // jalon 4b (demanderAcces : seule action ouverte aux comptes absents de UTILISATEURS, voir traiter_)
  mesEmails: 'consulter', importer: 'proposerCellule', deciderLot: 'valider', accepterAcces: 'personnes', refuserAcces: 'personnes',
  ficheInterventionPdf: 'consulter',
  // version 14 : dossiers du projet (bouton Drive), import du tableau d'un membre
  dossiersDrive: 'consulter', lireDrive: 'proposerCellule', envoyerTableau: 'proposerCellule',
  tableauImport: 'valider', correspondances: 'valider', importerTableau: 'valider', annulerImport: 'valider'
};
var DOSSIER_SCENARIOS = 'SCENARIOS';
var DOSSIER_CACHE = 'CACHE';
var DOSSIER_VERSIONS = 'VERSIONS';
var DOSSIER_FDS = 'FDS';
var DOSSIER_FICHES = 'FICHES INTERVENTION';
var MAX_FDS = 15 * 1024 * 1024;        // taille maximale d'une FDS déposée depuis l'app
var LIMITE_PAR_DEFAUT = 30;            // envois par jour et par personne (PARAMETRES › LIMITE ENVOIS PAR JOUR)
var MAX_TEXTE = 5000;                  // longueur maximale d'un texte proposé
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

/**
 * Lectures gardées pendant un seul appel (vitesse) : chaque onglet n'est lu qu'une fois par appel,
 * et relu après une écriture. Remis à zéro au début de chaque appel et de chaque automatisme.
 */
var MEMO_ = {};
function depChange_() { delete MEMO_.dep; }

function traiter_(corps) {
  MEMO_ = {};
  var id = verifierJeton_(corps.idToken);
  if (!id.ok) return id;
  var rep = traiterConnecte_(corps, id);
  // connexion gardée 30 jours : après un jeton Google accepté, l'app reçoit un laissez-passer signé par le script
  if (id.google && rep && rep.ok) rep.session = creerSession_(id.email);
  return rep;
}

function traiterConnecte_(corps, id) {

  var role = roleDe_(id.email);
  if (!role) {
    // compte absent de la liste : seule la demande d'accès est possible (limitée, voir demanderAcces_)
    if (corps.action === 'demanderAcces') return demanderAcces_(id.email, corps);
    return { ok: false, code: 'NON_AUTORISE', email: id.email, demande: demandeEnCours_(id.email),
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
    case 'projet': return extend_(base, extend_(projet_(corps.connu), { attente: enAttente_(), photos: listerPhotos_(), emails: prefsDe_(base.email, role) }));
    case 'scenarioPdf': return extend_(base, scenarioPdf_(corps.id));
    case 'scenarioLu': return extend_(base, scenarioLu_(corps.id, corps.cle));
    case 'enregistrerLecture': return extend_(base, enregistrerLecture_(corps.id, corps.cle, corps.json));
    case 'personnes': return extend_(base, listePersonnes_());
    case 'ajouterPersonne': return modifierPersonnes_(base, 'ajouter', corps);
    case 'modifierPersonne': return modifierPersonnes_(base, 'modifier', corps);
    case 'retirerPersonne': return modifierPersonnes_(base, 'retirer', corps);
    case 'proposer': return proposer_(base, corps);
    case 'retirerProposition': return retirerProposition_(base, corps);
    case 'propositions': return extend_(base, listePropositions_());
    case 'commenterProposition': return commenterProposition_(base, corps);
    case 'decider': return decider_(base, corps);
    case 'journal': return extend_(base, lireJournal_());
    case 'annuler': return annuler_(base, corps);
    case 'photo': return extend_(base, lirePhoto_(corps.id));
    case 'prendrePhoto': return extend_(base, { photo: prendrePhoto_(true), photos: listerPhotos_() });
    case 'proposerLot': return proposerLot_(base, corps);
    case 'poserQuestion': return poserQuestion_(base, corps);
    case 'repondreQuestion': return repondreQuestion_(base, corps);
    case 'ficheDecor': return ficheDecor_(base, corps);
    case 'remarque': return remarque_(base, corps);
    case 'modifierInfos': return modifierInfos_(base, corps);
    case 'listeFds': return extend_(base, listeFds_(corps.force));
    case 'fdsPdf': return extend_(base, fdsPdf_(corps.id));
    case 'fdsLues': return extend_(base, fdsLues_(corps.ids));
    case 'enregistrerFds': return extend_(base, enregistrerFds_(corps.id, corps.maj, corps.json));
    case 'deposerFds': return deposerFds_(base, corps);
    case 'mesEmails': return mesEmails_(base, corps);
    case 'importer': return importer_(base, corps);
    case 'deciderLot': return deciderLot_(base, corps);
    case 'accepterAcces': return accepterAcces_(base, corps);
    case 'refuserAcces': return refuserAcces_(base, corps);
    case 'ficheInterventionPdf': return extend_(base, ficheInterventionPdf_(corps.id));
    case 'dossiersDrive': return extend_(base, dossiersDrive_(!!corps.force));
    case 'lireDrive': return lireDrive_(base, corps);
    case 'envoyerTableau': return envoyerTableau_(base, corps);
    case 'tableauImport': return tableauImport_(base, corps);
    case 'correspondances': return extend_(base, { correspondances: correspondances_() });
    case 'importerTableau': return importerTableau_(base, corps);
    case 'annulerImport': return annulerImport_(base, corps);
  }
  return { ok: false, code: 'ACTION_INCONNUE', message: 'Action inconnue : ' + corps.action };
}

/**
 * Laissez-passer (retours du 07/12/2026) : « S1.<données>.<signature> », données = {email, exp} (30 jours),
 * signature HMAC-SHA256 avec une clé secrète tirée au hasard et gardée dans les propriétés du script (SESSION_SECRET).
 * Le rôle est toujours relu dans UTILISATEURS à chaque appel : une personne retirée est bloquée tout de suite.
 * Pour déconnecter tout le monde : supprimer la propriété SESSION_SECRET (Paramètres du projet › Propriétés du script).
 */
var DUREE_SESSION_JOURS = 30;
function cleSession_() {
  var props = PropertiesService.getScriptProperties();
  var k = props.getProperty('SESSION_SECRET');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SESSION_SECRET', k); }
  return k;
}
function signerSession_(donnees) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(donnees, cleSession_()));
}
function creerSession_(email) {
  var d = Utilities.base64EncodeWebSafe(JSON.stringify({ email: email, exp: Math.floor(Date.now() / 1000) + DUREE_SESSION_JOURS * 86400 }));
  return 'S1.' + d + '.' + signerSession_(d);
}
function verifierSession_(jeton) {
  var p = jeton.split('.');
  if (p.length !== 3 || signerSession_(p[1]) !== p[2]) return { ok: false, code: 'JETON_INVALIDE', message: 'Connexion non reconnue, reconnecte-toi.' };
  var info;
  try { info = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p[1])).getDataAsString()); } catch (e) { info = null; }
  if (!info || !info.email) return { ok: false, code: 'JETON_INVALIDE', message: 'Connexion non reconnue, reconnecte-toi.' };
  if (!(Number(info.exp) > Math.floor(Date.now() / 1000))) return { ok: false, code: 'JETON_EXPIRE', message: 'Connexion expirée (30 jours), reconnecte-toi.' };
  return { ok: true, email: String(info.email).trim().toLowerCase() };
}

/** Vérifie un laissez-passer du script, ou un jeton d'identité Google (JWT) auprès de Google. */
function verifierJeton_(jeton) {
  if (!jeton || typeof jeton !== 'string') {
    return { ok: false, code: 'NON_CONNECTE', message: 'Aucun jeton de connexion reçu.' };
  }
  if (jeton.indexOf('S1.') === 0) return verifierSession_(jeton);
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
  return { ok: true, google: true, email: String(info.email).trim().toLowerCase() };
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

/* ---------- Personnes (onglet UTILISATEURS : A = e-mail, B = rôle, C = nom (prénom), D = note, E = RECAP, F = ALERTES,
 *             G = HEURE RECAP, H = DECORS SUIVIS (version 14)) ---------- */

/** Adresse du compte propriétaire (celui qui exécute le script) : il ne peut être ni retiré ni rétrogradé. */
function proprietaire_() {
  try { return String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) { return ''; }
}
function ongletPersonnes_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var f = ss.getSheetByName(ONGLETS.users);
  if (!f) {
    f = ss.insertSheet(ONGLETS.users);
    f.getRange(1, 1, 1, 8).setValues([['EMAIL', 'ROLE', 'NOM', 'NOTE', 'RECAP', 'ALERTES', 'HEURE RECAP', 'DECORS SUIVIS']]);
  } else if (!MEMO_.usersCols) {
    // jalon 4b : colonnes E (RECAP) et F (ALERTES) ajoutées si leur en-tête est vide (choix « Mes e-mails ») ;
    // version 14 : G (HEURE RECAP) et H (DECORS SUIVIS), de la même façon
    var t = f.getRange(1, 5, 1, 4).getDisplayValues()[0];
    if (!norm_(t[0]) && !norm_(t[1])) f.getRange(1, 5, 1, 2).setValues([['RECAP', 'ALERTES']]);
    if (!norm_(t[2]) && !norm_(t[3])) f.getRange(1, 7, 1, 2).setValues([['HEURE RECAP', 'DECORS SUIVIS']]);
  }
  MEMO_.usersCols = true;
  return f;
}
/** Toutes les lignes de UTILISATEURS, telles qu'écrites (rôle inconnu signalé, pas corrigé). */
function lirePersonnes_() {
  if (MEMO_.pers) return MEMO_.pers;
  var v = ongletPersonnes_().getDataRange().getDisplayValues();
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var email = String(v[i][0] || '').trim();
    if (!email) continue;
    var roleEcrit = String(v[i][1] || '').trim();
    var role = roleEcrit.toLowerCase();
    out.push({ ligne: i + 1, email: email.toLowerCase(), role: ROLES.indexOf(role) >= 0 ? role : '', roleEcrit: roleEcrit,
               nom: String(v[i][2] || '').trim(), note: String(v[i][3] || '').trim(),
               recapEcrit: String(v[i][4] || '').trim(), alertesEcrit: String(v[i][5] || '').trim(),
               heureEcrit: String(v[i][6] || '').trim(), decorsEcrit: String(v[i][7] || '') });
  }
  return (MEMO_.pers = out);
}
function listePersonnes_() {
  return { personnes: lirePersonnes_(), proprietaire: proprietaire_(), demandes: demandesEnAttente_() };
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
  if (quoi !== 'retirer' && ROLES.indexOf(role) < 0) return refus('INVALIDE', 'Rôle inconnu. Choisir administrateur ou contributeur.');

  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  var inviter = null;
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
      inviter = { email: email, nom: nom };
    } else if (!p) {
      return refus('INTROUVABLE', email + " n'est pas dans la liste (déjà retiré ?).");
    } else if (quoi === 'modifier') {
      if (role !== 'administrateur' && email === proprio) return refus('PROTEGE', 'Le propriétaire du dépouillement reste administrateur.');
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
      if (email === proprio) return refus('PROTEGE', 'Le propriétaire du dépouillement ne peut pas être retiré.');
      if (dernierAdmin) return refus('DERNIER_ADMIN', 'Il faut au moins un administrateur : nomme quelqu\'un d\'autre avant.');
      f.deleteRow(p.ligne);
      journal_(base.email, 'personne retirée', p.ligne, 'ROLE', p.roleEcrit + (p.nom ? ' (' + p.nom + ')' : '') + ' · ' + email, '');
    }
    delete MEMO_.pers;
    if (inviter) marquerDemande_(inviter.email, 'acceptée', base.email);
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  // jalon 4b : e-mail d'invitation (non désactivable), envoyé tout de suite
  var invitation = inviter ? envoyerInvitation_(inviter.email, inviter.nom, base.email) : null;
  // le rôle de la personne connectée a pu changer (elle s'est retirée ses droits) : relu
  var moi = roleDe_(base.email);
  var rep = extend_({ ok: true, email: base.email, role: moi, droits: moi ? DROITS[moi] : [], fait: quoi, invitation: invitation }, listePersonnes_());
  return rep;
}
/** Une ligne dans JOURNAL pour l'écran Personnes (onglet UTILISATEURS). */
function journal_(qui, action, ligne, colonne, avant, apres) {
  ecrireJournal_({ EMAIL: qui, ACTION: action, ONGLET: ONGLETS.users, LIGNE: ligne, COLONNE: colonne, AVANT: avant, APRES: apres });
}

/* =====================================================================================
 * Jalon 3 : propositions, validation, conflits, JOURNAL, annulation, limite, récap, photos
 * ===================================================================================== */

var SOUM_COLS = ['ID', 'DATE', 'EMAIL', 'TYPE', 'SEQUENCE', 'LIGNE', 'COLONNE', 'TEXTE ACTUEL', 'NOUVEAU TEXTE', 'MOTIF',
  'STATUT', 'DECIDE PAR', 'DECIDE LE', 'TEXTE ECRIT', 'COMMENTAIRES', 'DONNEES'];
var JOURNAL_COLS = ['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES', 'SOUMISSION', 'TEXTE PROPOSE', 'SEQUENCE', 'DONNEES', 'IMPORT'];
var STATUTS = { attente: 'en attente', validee: 'validée', corrigee: 'validée avec correction', refusee: 'refusée', retiree: 'retirée' };
/** Actions du JOURNAL qui ont écrit une cellule du dépouillement : un administrateur peut les annuler. */
var ACTIONS_CELLULE = ['réponse à une question', 'modification directe', 'proposition validée', 'proposition validée avec correction', 'import'];
/** Jalon 4b : écritures directes annulables hors du dépouillement (fiches décors, réponses, questions posées). */
var ACTIONS_REPONSE = ['réponse à une question', 'réponse validée', 'réponse validée avec correction'];

/**
 * Texte écrit tel quel dans le Sheet : une apostrophe devant tout ce que Google Sheets transformerait
 * (formule, nombre, date, pourcentage, VRAI/FAUX). L'apostrophe ne s'affiche pas ; le texte affiché
 * reste exactement celui qui a été tapé.
 */
function brut_(v) {
  v = String(v == null ? '' : v);
  if (v === '') return '';
  if (/^[=+\-@']/.test(v) || /^[\d\s.,:\/\-+%€$()]+$/.test(v) || /^(true|false|vrai|faux)$/i.test(v.trim())) return "'" + v;
  return v;
}
/** Texte comparé : retours chariot retirés, espaces de début et de fin ignorés (comme à l'affichage dans l'app). */
function norm_(v) { return String(v == null ? '' : v).replace(/\r/g, '').trim(); }
function fuseau_() { try { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Europe/Paris'; } catch (e) { return 'Europe/Paris'; } }
function jour_(d) { return Utilities.formatDate(d, fuseau_(), 'yyyy-MM-dd'); }
/** Date écrite dans les onglets : toujours avec l'année (le tri reste juste au passage de décembre à janvier). */
function dateCourte_(d) { return Utilities.formatDate(d, fuseau_(), 'dd/MM/yyyy HH:mm'); }

/** Onglet à colonnes nommées : créé s'il manque, colonnes manquantes ajoutées à droite de l'en-tête. */
function table_(nom, cols) {
  if (MEMO_['t:' + nom]) return MEMO_['t:' + nom];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var f = ss.getSheetByName(nom);
  if (!f) { f = ss.insertSheet(nom); f.getRange(1, 1, 1, cols.length).setValues([cols]); }
  var plage = f.getDataRange();
  var aff = plage.getDisplayValues(), val = plage.getValues();
  var tete = (aff[0] || []).map(function (h) { return plier_(h); });
  while (tete.length && !tete[tete.length - 1]) tete.pop();
  var manque = cols.filter(function (c) { return tete.indexOf(c) < 0; });
  if (manque.length) {
    f.getRange(1, tete.length + 1, 1, manque.length).setValues([manque]);
    tete = tete.concat(manque);
  }
  var idx = {};
  tete.forEach(function (h, i) { if (h && idx[h] == null) idx[h] = i; });
  return (MEMO_['t:' + nom] = { nom: nom, f: f, idx: idx, largeur: tete.length, aff: aff, val: val });
}
/** Ajoute une ligne {NOM DE COLONNE: valeur} à un onglet à colonnes nommées. Renvoie son numéro. */
function ajouterLigne_(t, o) {
  var row = [];
  for (var i = 0; i < t.largeur; i++) row.push('');
  for (var k in o) if (t.idx[k] != null) row[t.idx[k]] = o[k] instanceof Date ? o[k] : brut_(o[k]);
  t.f.appendRow(row);
  delete MEMO_['t:' + t.nom];
  return t.f.getLastRow();
}
function ecrireJournal_(o) {
  var t = table_(ONGLETS.journal, JOURNAL_COLS);
  o.DATE = new Date();
  // version 14 : chaque écriture faite par un import porte le numéro de l'import (annuler tout l'import en un clic)
  if (MEMO_.importEnCours && o.IMPORT == null && o.ACTION !== 'annulation') o.IMPORT = MEMO_.importEnCours;
  return ajouterLigne_(t, o);
}

/* ---------- le dépouillement : retrouver une cellule ---------- */

function grilleDep_() {
  if (MEMO_.dep) return MEMO_.dep;
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.dep);
  if (!f) return null;
  return (MEMO_.dep = { f: f, v: f.getDataRange().getDisplayValues() });
}
/** Ligne d'en-tête (0 = première ligne) : parmi les 10 premières, celle qui contient les deux noms de colonnes. */
function enTete_(v, noms) {
  var cles = noms.filter(Boolean).map(plier_);
  for (var r = 0; r < Math.min(v.length, 10); r++) {
    var tete = v[r].map(plier_);
    if (cles.every(function (c) { return tete.indexOf(c) >= 0; })) return r;
  }
  return -1;
}
/** Index de colonne d'un nom (unique dans l'en-tête), ou un refus. */
function colonne_(v, h, nom) {
  var cle = plier_(nom), trouve = [];
  v[h].forEach(function (x, i) { if (plier_(x) === cle) trouve.push(i); });
  if (trouve.length === 1) return { i: trouve[0] };
  return { err: trouve.length ? 'Deux colonnes s’appellent « ' + nom + ' » dans le dépouillement.' : 'La colonne « ' + nom + ' » n’existe plus dans le dépouillement.' };
}
/**
 * Ligne (numéro du Sheet) d'une séquence. Si la ligne indiquée porte toujours ce numéro de séquence, c'est elle ;
 * sinon on cherche le numéro dans toute la colonne (lignes ajoutées ou supprimées entre-temps).
 * Une ligne sans numéro (CUT-TO…) n'est retrouvée qu'à sa place.
 */
function ligneSeq_(v, h, iSeq, seq, ligne) {
  seq = norm_(seq); ligne = Number(ligne) || 0;
  var ok = function (n) { return n > h + 1 && n <= v.length && norm_(v[n - 1][iSeq]) === seq; };
  if (ok(ligne)) return { n: ligne };
  if (!seq) return { err: 'La ligne sans numéro de séquence a bougé dans le dépouillement : impossible de la retrouver sûrement.' };
  var trouve = [];
  for (var r = h + 1; r < v.length; r++) if (norm_(v[r][iSeq]) === seq) trouve.push(r + 1);
  if (trouve.length === 1) return { n: trouve[0] };
  return { err: trouve.length ? 'La séquence ' + seq + ' apparaît ' + trouve.length + ' fois dans le dépouillement.' : 'La séquence ' + seq + ' n’est plus dans le dépouillement.' };
}
/** Le numéro de séquence est-il déjà écrit (au moins une fois) dans la colonne ? */
function existeSeq_(v, h, iSeq, seq) {
  seq = norm_(seq);
  for (var r = h + 1; r < v.length; r++) if (norm_(v[r][iSeq]) === seq) return true;
  return false;
}
/** Cellule visée : {g, h, n (ligne du Sheet), c (index de colonne), actuel (texte affiché)} ou {err}. */
function cellule_(seqColonne, seq, ligne, nomColonne) {
  var g = grilleDep_();
  if (!g) return { err: 'Onglet DEPOUILLEMENT introuvable.' };
  var h = enTete_(g.v, [seqColonne, nomColonne]);
  if (h < 0) return { err: 'Colonnes « ' + seqColonne + ' » ou « ' + nomColonne + ' » introuvables dans l’en-tête du dépouillement.' };
  var cs = colonne_(g.v, h, seqColonne); if (cs.err) return cs;
  var cc = colonne_(g.v, h, nomColonne); if (cc.err) return cc;
  var l = ligneSeq_(g.v, h, cs.i, seq, ligne); if (l.err) return l;
  return { g: g, h: h, iSeq: cs.i, n: l.n, c: cc.i, actuel: norm_(g.v[l.n - 1][cc.i]) };
}
/** Ligne entière telle qu'affichée, {nom de colonne: texte} (colonnes nommées seulement). */
function ligneTexte_(g, h, n) {
  var o = {};
  g.v[h].forEach(function (nom, i) { if (norm_(nom)) o[norm_(nom).replace(/\s+/g, ' ')] = norm_(g.v[n - 1][i]); });
  return o;
}
function resumeLigne_(o) {
  return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + ' : ' + o[k]; }).join('\n');
}

/* ---------- limite d'envois ---------- */

function limite_() {
  var p = parametre_('LIMITE ENVOIS PAR JOUR');
  var n = parseInt(p, 10);
  return isNaN(n) || n < 0 ? LIMITE_PAR_DEFAUT : n;
}
/**
 * Envois du jour d'une personne : propositions + réponses directes aux QUESTIONS.
 * Compteur gardé 6 h dans le cache du script (évite de relire SOUMISSIONS et JOURNAL à chaque envoi) ;
 * recompté depuis les onglets quand le cache a expiré.
 */
function cleEnvois_(email) { return 'envois_' + jour_(new Date()) + '_' + email; }
function envoisDuJour_(email) {
  var c = CacheService.getScriptCache().get(cleEnvois_(email));
  if (c != null && c !== '') return Number(c);
  var n = compterEnvoisDansOnglets_(email);
  CacheService.getScriptCache().put(cleEnvois_(email), String(n), 21600);
  return n;
}
function compterEnvoi_(base, deja) {
  if (base.role === 'administrateur') return;
  CacheService.getScriptCache().put(cleEnvois_(base.email), String(deja + 1), 21600);
}
function compterEnvoisDansOnglets_(email) {
  var auj = jour_(new Date()), n = 0;
  var s = table_(ONGLETS.soum, SOUM_COLS);
  for (var i = 1; i < s.val.length; i++) {
    var d = s.val[i][s.idx.DATE];
    if (norm_(s.aff[i][s.idx.EMAIL]).toLowerCase() === email && d instanceof Date && jour_(d) === auj) n++;
  }
  var j = table_(ONGLETS.journal, JOURNAL_COLS);
  for (var k = 1; k < j.val.length; k++) {
    var dj = j.val[k][j.idx.DATE];
    if (norm_(j.aff[k][j.idx.EMAIL]).toLowerCase() === email && dj instanceof Date && jour_(dj) === auj && norm_(j.aff[k][j.idx.ACTION]) === 'réponse à une question') n++;
  }
  return n;
}

/* ---------- proposer ---------- */

var DROIT_CHAMP = { cellule: 'proposerCellule', contexte: 'proposerContexte' };
/** Colonne de date de tournage (mêmes noms que l'app) : elle vient des FDS et ne s'écrit jamais depuis l'app. */
function estTournage_(nom) { return /^(DATE (DE )?TOURNAGE|JOUR (DE )?TOURNAGE|TOURNAGE|DATE TOURN|DATE$|DATES$)/.test(plier_(nom)); }
var REFUS_TOURNAGE = 'La date de tournage vient des feuilles de service : elle ne se modifie pas dans l’app.';
function refus_(code, message, extra) { return extend_({ ok: false, code: code, message: message }, extra || {}); }
function texteSaisi_(t) { return String(t == null ? '' : t).replace(/\r/g, '').replace(/\s+$/, '').replace(/^\s*\n/, ''); }
/** Identifiant de proposition : P + date et heure + suffixe, jamais déjà présent dans SOUMISSIONS. */
function nouvelId_(s) {
  var pris = {};
  for (var i = 1; i < s.aff.length; i++) pris[norm_(s.aff[i][s.idx.ID])] = true;
  var base = 'P' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss'), id;
  do { id = base + ('00' + Math.floor(Math.random() * 46656).toString(36).toUpperCase()).slice(-3); } while (pris[id]);
  return id;
}

/**
 * Proposer une modification. corps.type :
 *   - 'cellule' : {seqColonne, seq, ligne, colonne, champ (cellule | contexte | tournage), avant, texte, motif, file}
 *   - 'ajout' : {seqColonne, apres, apresLigne, valeurs: {colonne: texte}, motif, file}
 *   - 'suppression' : {seqColonne, seq, ligne, motif, file}
 * Jalon 4 : un administrateur écrit toujours directement (la « file d'attente » est retirée) ; un contributeur propose.
 * Les colonnes QUESTIONS du dépouillement sont des cellules comme les autres (réponse d'un contributeur = proposition).
 * La DATE TOURNAGE est refusée (elle vient des FDS).
 */
function proposer_(base, corps) {
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try { return proposerDedans_(base, corps); } finally { verrou.releaseLock(); }
}
/**
 * Mode Modifier : plusieurs champs d'une séquence en un seul appel (plus rapide). corps.lot = [{…comme proposer…}].
 * Chaque champ est traité comme une proposition seule (conflit, limite, droits) ; renvoie un résultat par champ.
 */
function proposerLot_(base, corps) {
  var lot = corps.lot || [];
  if (!lot.length || lot.length > 60) return refus_('INVALIDE', 'Rien à envoyer.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  var out = [];
  try {
    for (var i = 0; i < lot.length; i++) {
      var r = proposerDedans_(base, lot[i]);
      out.push(r.ok ? { ok: true, fait: r.fait, id: r.id, cellule: r.cellule, journal: r.journal }
        : { ok: false, code: r.code, message: r.message, actuel: r.actuel });
    }
  } finally { verrou.releaseLock(); }
  return extend_(base, { resultats: out, attente: enAttente_() });
}
function proposerDedans_(base, corps) {
  var type = corps.type || 'cellule';
  var admin = base.role === 'administrateur';
  var droit = type === 'cellule' ? DROIT_CHAMP[corps.champ] || 'proposerCellule' : 'proposerSequence';
  if (base.droits.indexOf(droit) < 0) return refus_('REFUSE', 'Ton rôle (' + base.role + ') ne permet pas cette action.');
  if (['cellule', 'ajout', 'suppression'].indexOf(type) < 0) return refus_('INVALIDE', 'Type de proposition inconnu.');
  if (type === 'cellule' && estTournage_(corps.colonne)) return refus_('REFUSE', REFUS_TOURNAGE);
  var motif = texteSaisi_(corps.motif).slice(0, 500);
  {
    var direct = admin;
    var deja = 0;
    if (!admin) {
      var lim = limite_(); deja = envoisDuJour_(base.email);
      if (deja >= lim) return refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne. Réessaie demain ou demande à un administrateur.');
    }
    var s = table_(ONGLETS.soum, SOUM_COLS);
    var id = nouvelId_(s);
    var ligneSoum = { ID: id, DATE: new Date(), EMAIL: base.email, MOTIF: motif, STATUT: STATUTS.attente };

    if (type === 'cellule') {
      var texte = texteSaisi_(corps.texte);
      if (texte.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long (' + MAX_TEXTE + ' caractères au plus).');
      if (plier_(corps.colonne) === plier_(corps.seqColonne)) return refus_('INVALIDE', 'Le numéro de séquence ne se change pas ici : propose d’ajouter et de supprimer la séquence.');
      var cel = cellule_(corps.seqColonne, corps.seq, corps.ligne, corps.colonne);
      if (cel.err) return refus_('CONFLIT', cel.err);
      if (cel.actuel !== norm_(corps.avant)) {
        return refus_('CONFLIT', 'Cette cellule a changé dans le dépouillement depuis ta dernière lecture. Relis le nouveau texte avant de proposer.', { actuel: cel.actuel });
      }
      if (norm_(texte) === cel.actuel) return refus_('INCHANGE', 'Le texte proposé est identique au texte actuel.');
      if (direct) {
        cel.g.f.getRange(cel.n, cel.c + 1).setValue(brut_(texte)); depChange_();
        var nj = ecrireJournal_({ EMAIL: base.email, ACTION: 'modification directe', ONGLET: ONGLETS.dep, LIGNE: cel.n, COLONNE: norm_(corps.colonne).replace(/\s+/g, ' '),
                                 AVANT: cel.actuel, APRES: texte, SEQUENCE: norm_(corps.seq) });
        SpreadsheetApp.flush();
        evenement_({ type: 'modification', auteur: base.email, seq: norm_(corps.seq), decor: decorDeLigne_(cel.g, cel.h, cel.n), colonne: norm_(corps.colonne).replace(/\s+/g, ' '), avant: cel.actuel, apres: texte });
        return extend_(base, { fait: 'ecrit', journal: nj, cellule: { ligne: cel.n, col: cel.c, texte: texte }, attente: enAttente_() });
      }
      extend_(ligneSoum, { TYPE: 'cellule', SEQUENCE: norm_(corps.seq), LIGNE: cel.n, COLONNE: norm_(corps.colonne).replace(/\s+/g, ' '),
        'TEXTE ACTUEL': cel.actuel, 'NOUVEAU TEXTE': texte, DONNEES: JSON.stringify({ seqColonne: corps.seqColonne, champ: corps.champ || 'cellule' }) });
    } else if (type === 'ajout') {
      var g = grilleDep_();
      if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
      var vals = {}, src = corps.valeurs || {};
      for (var k in src) { var t = texteSaisi_(src[k]); if (t.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long.'); if (norm_(t)) vals[norm_(k).replace(/\s+/g, ' ')] = t; }
      var nouv = norm_(vals[norm_(corps.seqColonne).replace(/\s+/g, ' ')]);
      if (!nouv) return refus_('INVALIDE', 'Indique le numéro de la nouvelle séquence.');
      for (var kt in vals) if (estTournage_(kt)) return refus_('REFUSE', REFUS_TOURNAGE);
      var h = enTete_(g.v, [corps.seqColonne].concat(Object.keys(vals)));
      if (h < 0) return refus_('CONFLIT', 'Une des colonnes indiquées n’existe plus dans le dépouillement.');
      var iSeq = colonne_(g.v, h, corps.seqColonne); if (iSeq.err) return refus_('CONFLIT', iSeq.err);
      if (existeSeq_(g.v, h, iSeq.i, nouv)) return refus_('EXISTE', 'La séquence ' + nouv + ' existe déjà dans le dépouillement.');
      var ap = corps.apres || corps.apresLigne ? ligneSeq_(g.v, h, iSeq.i, corps.apres, corps.apresLigne) : { n: h + 1 };
      if (ap.err) return refus_('CONFLIT', ap.err);
      if (direct) {
        var r = ajouterSequence_(base, g, h, ap.n, vals, nouv, '', '');
        evenement_({ type: 'ajout', auteur: base.email, seq: nouv, apres: resumeLigne_(vals) });
        return extend_(base, { fait: 'ecrit', ligneAjoutee: r, attente: enAttente_() });
      }
      extend_(ligneSoum, { TYPE: 'ajout de séquence', SEQUENCE: nouv, LIGNE: ap.n + 1, COLONNE: '(ligne entière)',
        'TEXTE ACTUEL': norm_(corps.apres) ? 'Après la séquence ' + norm_(corps.apres) : 'En tête du dépouillement',
        'NOUVEAU TEXTE': resumeLigne_(vals), DONNEES: JSON.stringify({ seqColonne: corps.seqColonne, apres: norm_(corps.apres), apresLigne: ap.n, valeurs: vals }) });
    } else {
      var gs = grilleDep_();
      if (!gs) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
      var hs = enTete_(gs.v, [corps.seqColonne]);
      var cs = hs < 0 ? { err: 'Colonne « ' + corps.seqColonne + ' » introuvable.' } : colonne_(gs.v, hs, corps.seqColonne);
      if (cs.err) return refus_('CONFLIT', cs.err);
      var ls = ligneSeq_(gs.v, hs, cs.i, corps.seq, corps.ligne);
      if (ls.err) return refus_('CONFLIT', ls.err);
      var contenu = ligneTexte_(gs, hs, ls.n);
      if (direct) {
        supprimerSequence_(base, gs, ls.n, contenu, norm_(corps.seq), '', '');
        evenement_({ type: 'suppression', auteur: base.email, seq: norm_(corps.seq), decor: decorDeTexte_(contenu), avant: resumeLigne_(contenu) });
        return extend_(base, { fait: 'ecrit', ligneSupprimee: ls.n, attente: enAttente_() });
      }
      extend_(ligneSoum, { TYPE: 'suppression de séquence', SEQUENCE: norm_(corps.seq), LIGNE: ls.n, COLONNE: '(ligne entière)',
        'TEXTE ACTUEL': resumeLigne_(contenu), 'NOUVEAU TEXTE': '(ligne supprimée)', DONNEES: JSON.stringify({ seqColonne: corps.seqColonne, contenu: contenu }) });
    }
    ajouterLigne_(s, ligneSoum);
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
    evenement_({ type: type === 'cellule' ? 'proposition' : type === 'ajout' ? 'propAjout' : 'propSuppr', auteur: base.email, seq: ligneSoum.SEQUENCE,
      decor: type === 'cellule' ? decorDeLigne_(cel.g, cel.h, cel.n) : type === 'suppression' ? decorDeTexte_(contenu) : '',
      colonne: type === 'cellule' ? ligneSoum.COLONNE : '', avant: ligneSoum['TEXTE ACTUEL'], apres: ligneSoum['NOUVEAU TEXTE'], motif: motif });
    return extend_(base, { fait: 'propose', id: id, attente: enAttente_() });
  }
}

function ajouterSequence_(base, g, h, apres, vals, seq, idSoum, propose) {
  var f = g.f, largeur = Math.max(g.v[h].length, 1);
  f.insertRowAfter(apres);
  var row = [];
  for (var i = 0; i < largeur; i++) row.push('');
  g.v[h].forEach(function (nom, i) { var k = norm_(nom).replace(/\s+/g, ' '); if (k && vals[k] != null) row[i] = brut_(vals[k]); });
  var plage = f.getRange(apres + 1, 1, 1, largeur);
  plage.setValues([row]);
  plage.setBackground(null);       // pas de couleur devinée : l'administrateur colore la ligne dans le dépouillement
  depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'séquence ajoutée', ONGLET: ONGLETS.dep, LIGNE: apres + 1, COLONNE: '(ligne entière)',
                   AVANT: '', APRES: resumeLigne_(vals), SOUMISSION: idSoum, 'TEXTE PROPOSE': propose, SEQUENCE: seq, DONNEES: JSON.stringify({ valeurs: vals }) });
  SpreadsheetApp.flush();
  // ligne telle qu'elle s'affiche, pour que l'app la montre sans relire tout le Sheet
  var affichee = row.map(function (x) { return String(x).charAt(0) === "'" ? String(x).slice(1) : String(x); });
  return { apres: apres, valeurs: affichee };
}
function supprimerSequence_(base, g, n, contenu, seq, idSoum, propose) {
  // jalon 4b : la ligne entière (textes affichés, couleurs) et sa voisine du dessus sont gardées dans le JOURNAL pour pouvoir l'annuler
  var largeur = Math.max(g.v[n - 1].length, 1), fonds = [];
  try { fonds = g.f.getRange(n, 1, 1, largeur).getBackgrounds()[0]; } catch (e) {}
  var garde = { ligne: g.v[n - 1].map(norm_), fonds: fonds, dessus: n > 1 ? g.v[n - 2].map(norm_) : [] };
  g.f.deleteRow(n); depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'séquence supprimée', ONGLET: ONGLETS.dep, LIGNE: n, COLONNE: '(ligne entière)',
                   AVANT: resumeLigne_(contenu), APRES: '', SOUMISSION: idSoum, 'TEXTE PROPOSE': propose, SEQUENCE: seq, DONNEES: JSON.stringify(garde) });
  SpreadsheetApp.flush();
}

/* ---------- lire les propositions ---------- */

function propositionDe_(s, i) {
  var a = s.aff[i], x = s.idx, d = s.val[i][x.DATE], dd = s.val[i][x['DECIDE LE']];
  var donnees = {};
  try { donnees = JSON.parse(a[x.DONNEES] || '{}'); } catch (e) {}
  return { n: i + 1, id: norm_(a[x.ID]), date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: norm_(a[x.EMAIL]).toLowerCase(),
    type: norm_(a[x.TYPE]) || 'cellule', seq: norm_(a[x.SEQUENCE]), ligne: Number(a[x.LIGNE]) || 0, colonne: norm_(a[x.COLONNE]),
    avant: norm_(a[x['TEXTE ACTUEL']]), texte: norm_(a[x['NOUVEAU TEXTE']]), motif: norm_(a[x.MOTIF]), statut: norm_(a[x.STATUT]),
    decidePar: norm_(a[x['DECIDE PAR']]), decideLe: dd instanceof Date ? dd.toISOString() : norm_(a[x['DECIDE LE']]),
    ecrit: norm_(a[x['TEXTE ECRIT']]), commentaires: norm_(a[x.COMMENTAIRES]), donnees: donnees };
}
/** Propositions en attente, en bref (envoyé avec chaque lecture du Sheet : pastilles et compteur). */
function enAttente_() {
  var s = table_(ONGLETS.soum, SOUM_COLS), out = [];
  for (var i = 1; i < s.aff.length; i++) {
    if (norm_(s.aff[i][s.idx.STATUT]) !== STATUTS.attente) continue;
    var p = propositionDe_(s, i);
    out.push({ id: p.id, type: p.type, seq: p.seq, colonne: p.colonne, email: p.email, question: p.donnees.question || '' });
  }
  return out;
}
/** Les 300 dernières propositions, les plus récentes d'abord ; pour celles en attente, le texte actuel du Sheet et le conflit éventuel. */
function listePropositions_() {
  var s = table_(ONGLETS.soum, SOUM_COLS), out = [];
  for (var i = s.aff.length - 1; i >= 1 && out.length < 300; i--) {
    if (!norm_(s.aff[i][s.idx.ID])) continue;
    var p = propositionDe_(s, i);
    if (p.statut === STATUTS.attente) etatActuel_(p);
    out.push(p);
  }
  return { propositions: out, limite: limite_() };
}
/** Pour une proposition en attente : où elle s'écrirait aujourd'hui et si le Sheet a changé depuis. */
function etatActuel_(p) {
  var sc = p.donnees.seqColonne;
  if (p.type === TYPE_TABLEAU) return;   // version 14 : comparé au dépouillement au moment de « Préparer l'import »
  if (p.type === 'réponse à une question') {
    var q = trouverQuestion_(p.donnees.question);
    if (!q) { p.conflit = 'La question n’est plus dans l’onglet QUESTIONS.'; return; }
    p.actuel = norm_(q.a[q.t.idx.REPONSE]);
    p.question = norm_(q.a[q.t.idx.QUESTION]);
    if (p.actuel !== p.avant) p.conflit = 'La réponse a changé depuis la proposition.';
    return;
  }
  if (p.type === 'cellule') {
    var c = cellule_(sc, p.seq, p.ligne, p.colonne);
    if (c.err) { p.conflit = c.err; return; }
    p.actuel = c.actuel; p.ligneActuelle = c.n;
    if (c.actuel !== p.avant) p.conflit = 'La cellule a changé depuis la proposition.';
  } else {
    var g = grilleDep_(); if (!g) { p.conflit = 'Onglet DEPOUILLEMENT introuvable.'; return; }
    var h = enTete_(g.v, [sc]); if (h < 0) { p.conflit = 'Colonne « ' + sc + ' » introuvable.'; return; }
    var cs = colonne_(g.v, h, sc); if (cs.err) { p.conflit = cs.err; return; }
    if (p.type === 'ajout de séquence') {
      if (existeSeq_(g.v, h, cs.i, p.seq)) { p.conflit = 'La séquence ' + p.seq + ' existe déjà dans le dépouillement.'; return; }
      var ap = p.donnees.apres || p.donnees.apresLigne ? ligneSeq_(g.v, h, cs.i, p.donnees.apres, p.donnees.apresLigne) : { n: h + 1 };
      if (ap.err) p.conflit = ap.err;
    } else {
      var l = ligneSeq_(g.v, h, cs.i, p.seq, p.ligne);
      if (l.err) { p.conflit = l.err; return; }
      var now = ligneTexte_(g, h, l.n);
      p.actuel = resumeLigne_(now);
      if (JSON.stringify(now) !== JSON.stringify(p.donnees.contenu || {})) p.conflit = 'La ligne a changé depuis la proposition.';
    }
  }
}
function trouverProposition_(id) {
  var s = table_(ONGLETS.soum, SOUM_COLS);
  for (var i = 1; i < s.aff.length; i++) if (norm_(s.aff[i][s.idx.ID]) === String(id || '')) return { s: s, i: i, p: propositionDe_(s, i) };
  return null;
}
function majProposition_(s, i, o) {
  delete MEMO_['t:' + s.nom];
  for (var k in o) if (s.idx[k] != null) s.f.getRange(i + 1, s.idx[k] + 1).setValue(o[k] instanceof Date ? o[k] : brut_(o[k]));
}

/* ---------- décider (administrateur) ---------- */

/**
 * corps : {id, decision: 'valider' | 'refuser', texte (corrigé, facultatif), valeurs (ajout corrigé), force}
 * Valider écrit dans le Sheet si rien n'a changé depuis la proposition ; sinon CONFLIT (rien n'est écrit),
 * sauf si l'administrateur confirme en connaissance de cause (force = true, après avoir vu le texte actuel).
 */
function decider_(base, corps) {
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try { return deciderDedans_(base, corps, false); } finally { verrou.releaseLock(); }
}
/**
 * Jalon 4b : « Tout valider (sauf conflits) » / « Tout refuser » (réimport Excel). corps : {ids, decision, textes: {id: texte corrigé}}.
 * Chaque proposition est décidée comme une seule (jamais de force : une proposition en conflit reste en attente).
 */
function deciderLot_(base, corps) {
  var ids = (corps.ids || []).slice(0, 1000), out = [];
  if (!ids.length) return refus_('INVALIDE', 'Rien à décider.');
  if (['valider', 'refuser'].indexOf(corps.decision) < 0) return refus_('INVALIDE', 'Décision inconnue.');
  var textes = corps.textes || {};
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    for (var i = 0; i < ids.length; i++) {
      var r = deciderDedans_(base, { id: ids[i], decision: corps.decision, texte: textes[ids[i]] }, true);
      out.push(r.ok ? { id: ids[i], ok: true, statut: r.statut || r.fait } : { id: ids[i], ok: false, code: r.code, message: r.message });
    }
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_(extend_({ fait: 'lot', resultats: out, attente: enAttente_() }, listePropositions_()), questionsListe_()));
}
/** Décide une proposition (verrou déjà pris). lot = true : pas de liste renvoyée (deciderLot_ la renvoie une fois). */
function deciderDedans_(base, corps, lot) {
  {
    var t = trouverProposition_(corps.id);
    if (!t) return refus_('INTROUVABLE', 'Proposition introuvable.');
    var p = t.p;
    if (p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Cette proposition est déjà ' + p.statut + (p.decidePar ? ' (par ' + p.decidePar + ')' : '') + '.');
    // jalon 4b : plus de champ « Raison » (pas de réponse au contributeur à la validation ni au refus)
    if (corps.decision === 'refuser') {
      majProposition_(t.s, t.i, { STATUT: STATUTS.refusee, 'DECIDE PAR': base.email, 'DECIDE LE': new Date() });
      ecrireJournal_({ EMAIL: base.email, ACTION: 'proposition refusée', ONGLET: ONGLETS.soum, LIGNE: t.i + 1, COLONNE: p.colonne,
                       AVANT: p.avant, APRES: '', SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq });
      SpreadsheetApp.flush();
      evenement_({ type: 'refusee', auteur: base.email, cible: p.email, seq: p.seq, colonne: p.type === 'cellule' ? p.colonne : p.type, avant: p.avant, apres: p.texte, auteurProp: p.email });
      if (lot) return { ok: true, fait: 'refusee', statut: STATUTS.refusee };
      return extend_(base, extend_({ fait: 'refusee' }, listePropositions_()));
    }
    if (corps.decision !== 'valider') return refus_('INVALIDE', 'Décision inconnue.');
    if (p.type === 'réponse à une question') {
      var q = trouverQuestion_(p.donnees.question);
      if (!q) return refus_('CONFLIT', 'La question n’est plus dans l’onglet QUESTIONS. Rien n’a été écrit.');
      var qa = norm_(q.a[q.t.idx.REPONSE]);
      if (qa !== p.avant && !corps.force) return refus_('CONFLIT', 'La réponse a changé depuis la proposition. Rien n’a été écrit.', { actuel: qa, avant: p.avant });
      var er = corps.texte != null ? texteSaisi_(corps.texte) : p.texte;
      if (!norm_(er) || er.length > MAX_TEXTE) return refus_('INVALIDE', 'Réponse vide ou trop longue.');
      var st = norm_(er) !== p.texte ? STATUTS.corrigee : STATUTS.validee;
      ecrireReponse_(q, er, nomDe_(p.email));
      ecrireJournal_({ EMAIL: base.email, ACTION: st === STATUTS.corrigee ? 'réponse validée avec correction' : 'réponse validée', ONGLET: ONGLETS.questions, LIGNE: q.i + 1,
        COLONNE: 'REPONSE', AVANT: qa, APRES: er, SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq, DONNEES: JSON.stringify({ question: p.donnees.question }) });
      majProposition_(t.s, t.i, { STATUT: st, 'DECIDE PAR': base.email, 'DECIDE LE': new Date(), 'TEXTE ECRIT': er });
      SpreadsheetApp.flush();
      evenement_({ type: 'reponse', auteur: p.email, cible: posePar_(q), seq: p.seq, question: norm_(q.a[q.t.idx.QUESTION]), apres: er });
      evenement_({ type: 'validee', auteur: base.email, cible: p.email, seq: p.seq, colonne: 'réponse à une question', avant: qa, apres: er, auteurProp: p.email });
      if (lot) return { ok: true, fait: 'validee', statut: st };
      return extend_(base, extend_(extend_({ fait: 'validee', statut: st }, listePropositions_()), questionsListe_()));
    }
    if (p.type === TYPE_TABLEAU) return refus_('INVALIDE', 'Un tableau importé se valide avec « Préparer l’import » (correspondance des colonnes, puis aperçu).');
    MEMO_.importEnCours = p.donnees.import || '';
    try { return deciderEcrire_(base, corps, lot, t, p); } finally { MEMO_.importEnCours = ''; }
  }
}
function deciderEcrire_(base, corps, lot, t, p) {
  {
    var sc = p.donnees.seqColonne, ecrit, statut = STATUTS.validee, cellEcrite = null, ajout = null, supprimee = 0;
    if (p.type === 'cellule') {
      var c = cellule_(sc, p.seq, p.ligne, p.colonne);
      if (c.err) return refus_('CONFLIT', c.err);
      if (c.actuel !== p.avant && !corps.force) {
        return refus_('CONFLIT', 'La cellule a changé dans le dépouillement depuis la proposition. Rien n’a été écrit.', { actuel: c.actuel, avant: p.avant });
      }
      ecrit = corps.texte != null ? texteSaisi_(corps.texte) : p.texte;
      if (ecrit.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long.');
      if (norm_(ecrit) !== p.texte) statut = STATUTS.corrigee;
      c.g.f.getRange(c.n, c.c + 1).setValue(brut_(ecrit)); depChange_();
      cellEcrite = { ligne: c.n, col: c.c, texte: ecrit };
      ecrireJournal_({ EMAIL: base.email, ACTION: statut === STATUTS.corrigee ? 'proposition validée avec correction' : 'proposition validée',
        ONGLET: ONGLETS.dep, LIGNE: c.n, COLONNE: p.colonne, AVANT: c.actuel, APRES: ecrit, SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq });
    } else {
      var g = grilleDep_(); if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
      var h = enTete_(g.v, [sc]); if (h < 0) return refus_('CONFLIT', 'Colonne « ' + sc + ' » introuvable.');
      var cs = colonne_(g.v, h, sc); if (cs.err) return refus_('CONFLIT', cs.err);
      if (p.type === 'ajout de séquence') {
        var vals = p.donnees.valeurs || {};
        if (corps.valeurs) {
          vals = {};
          for (var k in corps.valeurs) { var tx = texteSaisi_(corps.valeurs[k]); if (norm_(tx)) vals[norm_(k).replace(/\s+/g, ' ')] = tx; }
        }
        var nouv = norm_(vals[norm_(sc).replace(/\s+/g, ' ')]);
        if (!nouv) return refus_('INVALIDE', 'Le numéro de la nouvelle séquence est vide.');
        if (existeSeq_(g.v, h, cs.i, nouv)) return refus_('CONFLIT', 'La séquence ' + nouv + ' existe déjà dans le dépouillement. Rien n’a été écrit.');
        var ap = p.donnees.apres || p.donnees.apresLigne ? ligneSeq_(g.v, h, cs.i, p.donnees.apres, p.donnees.apresLigne) : { n: h + 1 };
        if (ap.err) return refus_('CONFLIT', ap.err + ' Rien n’a été écrit.');
        ecrit = resumeLigne_(vals);
        if (ecrit !== p.texte) statut = STATUTS.corrigee;
        ajout = ajouterSequence_(base, g, h, ap.n, vals, nouv, p.id, statut === STATUTS.corrigee ? p.texte : '');
      } else {
        var l = ligneSeq_(g.v, h, cs.i, p.seq, p.ligne);
        if (l.err) return refus_('CONFLIT', l.err + ' Rien n’a été supprimé.');
        var now = ligneTexte_(g, h, l.n);
        if (JSON.stringify(now) !== JSON.stringify(p.donnees.contenu || {}) && !corps.force) {
          return refus_('CONFLIT', 'La ligne a changé dans le dépouillement depuis la proposition. Rien n’a été supprimé.', { actuel: resumeLigne_(now), avant: p.avant });
        }
        supprimerSequence_(base, g, l.n, now, p.seq, p.id, '');
        ecrit = '(ligne supprimée)'; supprimee = l.n;
      }
    }
    majProposition_(t.s, t.i, { STATUT: statut, 'DECIDE PAR': base.email, 'DECIDE LE': new Date(), 'TEXTE ECRIT': ecrit });
    SpreadsheetApp.flush();
    evenement_({ type: 'validee', auteur: base.email, cible: p.email, seq: p.seq, colonne: p.type === 'cellule' ? p.colonne : p.type, avant: p.avant, apres: ecrit, auteurProp: p.email });
    if (lot) return { ok: true, fait: 'validee', statut: statut };
    return extend_(base, extend_({ fait: 'validee', statut: statut, cellule: cellEcrite, ligneAjoutee: ajout, ligneSupprimee: supprimee }, listePropositions_()));
  }
}
function ajoutComment_(avant, email, texte) {
  return (avant ? avant + '\n' : '') + dateCourte_(new Date()) + ' · ' + email + ' : ' + texte;
}
function commenterProposition_(base, corps) {
  var texte = texteSaisi_(corps.texte).slice(0, 1000);
  if (!norm_(texte)) return refus_('INVALIDE', 'Commentaire vide.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var t = trouverProposition_(corps.id);
    if (!t) return refus_('INTROUVABLE', 'Proposition introuvable.');
    majProposition_(t.s, t.i, { COMMENTAIRES: ajoutComment_(t.p.commentaires, base.email, texte.replace(/\n+/g, ' ')) });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'commentaire', ONGLET: ONGLETS.soum, LIGNE: t.i + 1, COLONNE: t.p.colonne, AVANT: '', APRES: texte.replace(/\n+/g, ' '),
                     SOUMISSION: t.p.id, SEQUENCE: t.p.seq });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'commentee' }, listePropositions_()));
}
function retirerProposition_(base, corps) {
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var t = trouverProposition_(corps.id);
    if (!t) return refus_('INTROUVABLE', 'Proposition introuvable.');
    if (t.p.email !== base.email) return refus_('REFUSE', 'Seule la personne qui a fait la proposition peut la retirer.');
    if (t.p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Cette proposition est déjà ' + t.p.statut + '.');
    majProposition_(t.s, t.i, { STATUT: STATUTS.retiree, 'DECIDE PAR': base.email, 'DECIDE LE': new Date() });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'proposition retirée', ONGLET: ONGLETS.soum, LIGNE: t.i + 1, COLONNE: t.p.colonne, AVANT: t.p.texte, APRES: '',
                     SOUMISSION: t.p.id, SEQUENCE: t.p.seq });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'retiree', attente: enAttente_() }, listePropositions_()));
}

/* ---------- journal et annulation ---------- */

/**
 * Une ligne du JOURNAL peut-elle être annulée par un administrateur ? (jalon 4b : fiches décors, réponses, questions posées,
 * séquences ajoutées ou supprimées, informations du projet ; les deux dernières seulement si le JOURNAL a gardé de quoi les refaire)
 */
function annulable_(onglet, action, dn) {
  dn = dn || {};
  if (onglet === ONGLETS.dep) return ACTIONS_CELLULE.indexOf(action) >= 0 || action === 'séquence ajoutée' || (action === 'séquence supprimée' && !!dn.ligne);
  if (onglet === ONGLETS.params) return action === 'informations du projet' && (dn.titre || dn.avant !== undefined);
  if (onglet === ONGLETS.decors) return action === 'fiche décor';
  if (onglet === ONGLETS.questions) return ACTIONS_REPONSE.indexOf(action) >= 0 || action === 'question posée';
  return false;
}
function lireJournal_() {
  var j = table_(ONGLETS.journal, JOURNAL_COLS), x = j.idx, out = [], annulees = {};
  for (var i = 1; i < j.aff.length; i++) {
    if (norm_(j.aff[i][x.ACTION]) === 'annulation') annulees[norm_(j.aff[i][x.SOUMISSION]).replace(/^J/, '')] = norm_(j.aff[i][x.EMAIL]);
  }
  for (var k = j.aff.length - 1; k >= 1 && out.length < 300; k--) {
    var a = j.aff[k], d = j.val[k][x.DATE], action = norm_(a[x.ACTION]);
    if (!action) continue;
    var donnees = {};
    try { donnees = JSON.parse(a[x.DONNEES] || '{}'); } catch (e) {}
    out.push({ n: k + 1, date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: norm_(a[x.EMAIL]).toLowerCase(), action: action,
      onglet: norm_(a[x.ONGLET]), ligne: norm_(a[x.LIGNE]), colonne: norm_(a[x.COLONNE]), avant: norm_(a[x.AVANT]), apres: norm_(a[x.APRES]),
      soumission: norm_(a[x.SOUMISSION]), propose: norm_(a[x['TEXTE PROPOSE']]), seq: norm_(a[x.SEQUENCE]), donnees: donnees,
      import: x.IMPORT != null ? norm_(a[x.IMPORT]) : '',
      annulable: annulable_(norm_(a[x.ONGLET]), action, donnees) && !annulees[String(k + 1)], annulePar: annulees[String(k + 1)] || '' });
  }
  return { journal: out };
}
/**
 * Annuler une écriture notée dans JOURNAL (ligne n) : le texte d'avant est remis si rien n'a bougé depuis
 * (sinon conflit ; force = l'administrateur confirme après avoir vu l'état actuel).
 *   - DEPOUILLEMENT : cellule ; DECORS : champ de la fiche ; QUESTIONS : réponse (ou question posée : la ligne est retirée).
 */
function annuler_(base, corps) {
  var cellEcrite = null, extra = {};
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var liste = lireJournal_().journal, e = null;
    for (var i = 0; i < liste.length; i++) if (liste[i].n === Number(corps.n)) e = liste[i];
    if (!e) return refus_('INTROUVABLE', 'Ligne du journal introuvable.');
    if (e.annulePar) return refus_('DEJA_DECIDE', 'Déjà annulé par ' + e.annulePar + '.');
    if (!e.annulable) return refus_('INVALIDE', 'Cette écriture ne s’annule pas depuis le journal.');
    var r = e.onglet === ONGLETS.decors ? annulerFiche_(base, e, corps.force)
      : e.onglet === ONGLETS.questions ? annulerQuestion_(base, e, corps.force)
      : e.onglet === ONGLETS.params ? annulerInfo_(base, e, corps.force)
      : e.action === 'séquence ajoutée' ? annulerAjout_(base, e, corps)
      : e.action === 'séquence supprimée' ? annulerSuppression_(base, e, corps) : annulerCellule_(base, e, corps);
    if (!r.ok) return r;
    cellEcrite = r.cellule || null; extra = r.extra || {};
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_(extend_({ fait: 'annule', cellule: cellEcrite }, extra), lireJournal_()));
}
function annulerCellule_(base, e, corps) {
  var c = cellule_(corps.seqColonne, e.seq, e.ligne, e.colonne);
  if (c.err) return refus_('CONFLIT', c.err);
  if (c.actuel !== e.apres && !corps.force) return refus_('CONFLIT', 'La cellule a encore changé depuis. Rien n’a été annulé.', { actuel: c.actuel });
  c.g.f.getRange(c.n, c.c + 1).setValue(brut_(e.avant)); depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: c.n, COLONNE: e.colonne, AVANT: c.actuel, APRES: e.avant,
                   SOUMISSION: 'J' + e.n, SEQUENCE: e.seq });
  return { ok: true, cellule: { ligne: c.n, col: c.c, texte: e.avant } };
}
/** Lignes d'un résumé « COLONNE : texte », triées (l'ordre des colonnes peut différer). */
function resumeTrie_(t) { return norm_(t).split('\n').map(norm_).filter(Boolean).sort().join('\n'); }
/** Séquence ajoutée : la ligne est retirée, si elle contient toujours ce qui a été ajouté (sinon conflit ; force = retirée quand même). */
function annulerAjout_(base, e, corps) {
  var g = grilleDep_();
  if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
  var h = enTete_(g.v, [corps.seqColonne]);
  var cs = h < 0 ? { err: 'Colonne « ' + corps.seqColonne + ' » introuvable.' } : colonne_(g.v, h, corps.seqColonne);
  if (cs.err) return refus_('CONFLIT', cs.err);
  var l = ligneSeq_(g.v, h, cs.i, e.seq, e.ligne);
  if (l.err) return refus_('CONFLIT', l.err);
  var contenu = ligneTexte_(g, h, l.n), actuel = resumeLigne_(contenu);
  if (resumeTrie_(actuel) !== resumeTrie_(e.apres) && !corps.force) return refus_('CONFLIT', 'La séquence ' + e.seq + ' a été modifiée depuis son ajout. Rien n’a été annulé.', { actuel: actuel });
  g.f.deleteRow(l.n); depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: l.n, COLONNE: '(ligne entière)', AVANT: actuel, APRES: '(séquence retirée)',
                   SOUMISSION: 'J' + e.n, SEQUENCE: e.seq });
  return { ok: true, extra: { ligneSupprimee: l.n, ligneRetiree: l.n } };
}
/** Séquence supprimée : la ligne revient (textes et couleurs) sous sa voisine d'avant, si le numéro n'a pas été réutilisé. */
function annulerSuppression_(base, e, corps) {
  var g = grilleDep_(), dn = e.donnees || {};
  if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
  if (!dn.ligne) return refus_('INVALIDE', 'Cette suppression est trop ancienne pour être annulée (contenu non gardé).');
  var h = enTete_(g.v, [corps.seqColonne]);
  var cs = h < 0 ? { err: 'Colonne « ' + corps.seqColonne + ' » introuvable.' } : colonne_(g.v, h, corps.seqColonne);
  if (cs.err) return refus_('CONFLIT', cs.err);
  if (e.seq && existeSeq_(g.v, h, cs.i, e.seq)) return refus_('EXISTE', 'La séquence ' + e.seq + ' existe de nouveau dans le dépouillement. Rien n’a été annulé.');
  // place : sous la séquence qui était juste au-dessus ; sinon à son ancien numéro de ligne
  var dessus = norm_((dn.dessus || [])[cs.i]), apres = -1;
  if (!dessus || plier_(dessus) === plier_(corps.seqColonne)) apres = h + 1;
  else { var l = ligneSeq_(g.v, h, cs.i, dessus, Number(e.ligne) - 1); if (!l.err) apres = l.n; }
  if (apres < 0) {
    if (!corps.force) return refus_('CONFLIT', 'La séquence ' + dessus + ' (juste au-dessus) n’est plus dans le dépouillement. Annuler quand même la remet à sa ligne d’origine (' + e.ligne + ').', { actuel: 'Séquence ' + dessus + ' introuvable' });
    apres = Math.min(Math.max(Number(e.ligne) - 1, h + 1), g.v.length);
  }
  var largeur = Math.max(dn.ligne.length, 1);
  g.f.insertRowAfter(apres);
  var plage = g.f.getRange(apres + 1, 1, 1, largeur);
  plage.setValues([dn.ligne.map(brut_)]);
  if (dn.fonds && dn.fonds.length === largeur) plage.setBackgrounds([dn.fonds]); else plage.setBackground(null);
  depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: apres + 1, COLONNE: '(ligne entière)', AVANT: '', APRES: e.avant,
                   SOUMISSION: 'J' + e.n, SEQUENCE: e.seq });
  return { ok: true, extra: { ligneRemise: apres + 1, ligneAjoutee: { apres: apres, valeurs: dn.ligne.slice() } } };
}
/** Informations du projet : la ligne de PARAMETRES reprend son texte d'avant (retrouvée par son libellé et sa valeur). */
function annulerInfo_(base, e, force) {
  var dn = e.donnees || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet(), f = ss.getSheetByName(ONGLETS.params);
  if (!f) return refus_('CONFLIT', 'Onglet PARAMETRES introuvable.');
  var v = f.getDataRange().getDisplayValues();
  var cherche = function (lab, val) { for (var r = 1; r < v.length; r++) if (plier_(v[r][0]) === plier_(lab) && norm_(v[r][1]) === norm_(val)) return r; return -1; };
  var r, actuel = '';
  if (dn.titre) {
    r = -1; for (var i = 1; i < v.length; i++) if (plier_(v[i][0]) === 'TITRE') { r = i; break; }
    actuel = r >= 0 ? norm_(v[r][1]) : '';
    if (actuel !== norm_(dn.apres) && !force) return refus_('CONFLIT', 'Le titre a encore changé depuis. Rien n’a été annulé.', { actuel: actuel });
    if (r >= 0) f.getRange(r + 1, 2).setValue(brut_(dn.avant)); else f.appendRow(['TITRE', brut_(dn.avant)]);
  } else if (dn.apres) {                          // ligne modifiée ou ajoutée : retrouvée par son texte actuel
    r = cherche(dn.apres[0], dn.apres[1]);
    if (r < 0 && !force) return refus_('CONFLIT', 'Cette ligne des informations a encore changé depuis. Rien n’a été annulé.', { actuel: '« ' + dn.apres[0] + ' » introuvable avec ce texte' });
    actuel = dn.apres[0] + ' : ' + dn.apres[1];
    if (dn.avant) { if (r >= 0) f.getRange(r + 1, 1, 1, 2).setValues([[brut_(dn.avant[0]), brut_(dn.avant[1])]]); else f.appendRow([brut_(dn.avant[0]), brut_(dn.avant[1])]); }
    else if (r >= 0) f.deleteRow(r + 1);
  } else if (dn.avant) {                          // ligne effacée : elle revient en fin d'onglet
    if (cherche(dn.avant[0], dn.avant[1]) >= 0 && !force) return refus_('CONFLIT', 'Cette ligne est déjà de nouveau dans les informations. Rien n’a été annulé.', { actuel: dn.avant[0] + ' : ' + dn.avant[1] });
    f.appendRow([brut_(dn.avant[0]), brut_(dn.avant[1])]);
  } else return refus_('INVALIDE', 'Cette écriture ne s’annule pas depuis le journal.');
  delete MEMO_.params;
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.params, LIGNE: e.ligne, COLONNE: e.colonne, AVANT: e.apres, APRES: e.avant, SOUMISSION: 'J' + e.n });
  return { ok: true, extra: { parametres: lireOnglet_(ONGLETS.params, false).valeurs } };
}
/** Fiche décor : le champ reprend son texte d'avant (ligne retrouvée par LIEU + DECOR, sinon par son numéro). */
function annulerFiche_(base, e, force) {
  var t = table_(ONGLETS.decors, DECORS_COLS), x = t.idx, n = -1;
  var champ = plier_(e.colonne);
  if (x[champ] == null || ['ADRESSE', 'CONTACT', 'ACCES', 'PARKING', 'HORAIRES', 'NOTES'].indexOf(champ) < 0) return refus_('INVALIDE', 'Champ de fiche inconnu.');
  var dn = e.donnees || {};
  if (dn.decor != null) {
    for (var i = 1; i < t.aff.length; i++) if (plier_(t.aff[i][x.DECOR]) === plier_(dn.decor) && plier_(t.aff[i][x.LIEU]) === plier_(dn.lieu || '')) { n = i; break; }
  } else if (Number(e.ligne) > 1 && Number(e.ligne) <= t.aff.length) n = Number(e.ligne) - 1;
  if (n < 0) return refus_('CONFLIT', 'La fiche de ce décor n’est plus dans l’onglet DECORS.');
  var actuel = norm_(t.aff[n][x[champ]]);
  if (actuel !== e.apres && !force) return refus_('CONFLIT', 'Ce champ de la fiche a encore changé depuis. Rien n’a été annulé.', { actuel: actuel });
  t.f.getRange(n + 1, x[champ] + 1).setValue(brut_(e.avant));
  t.f.getRange(n + 1, x['MODIFIE LE'] + 1).setValue(brut_(Utilities.formatDate(new Date(), fuseau_(), 'dd/MM/yyyy HH:mm')));
  t.f.getRange(n + 1, x.PAR + 1).setValue(brut_(nomDe_(base.email)));
  delete MEMO_['t:' + t.nom];
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.decors, LIGNE: n + 1, COLONNE: champ, AVANT: actuel, APRES: e.avant,
                   SOUMISSION: 'J' + e.n, SEQUENCE: e.seq, DONNEES: JSON.stringify(dn) });
  return { ok: true, extra: { decors: lireOnglet_(ONGLETS.decors, false).valeurs } };
}
/** Réponse : remise à son texte d'avant (vide = question de nouveau ouverte). Question posée : la ligne est retirée. */
function annulerQuestion_(base, e, force) {
  var qid = (e.donnees || {}).question || '';
  var q = qid ? trouverQuestion_(qid) : null;
  if (!q) {
    var t0 = table_(ONGLETS.questions, QUESTIONS_COLS), l = Number(e.ligne);
    if (!qid && l > 1 && l <= t0.aff.length && norm_(t0.aff[l - 1][t0.idx.SEQUENCE]) === e.seq) q = { t: t0, i: l - 1, a: t0.aff[l - 1] };
  }
  if (!q) return refus_('CONFLIT', 'La question n’est plus dans l’onglet QUESTIONS.');
  var x = q.t.idx;
  if (e.action === 'question posée') {
    var rep = norm_(q.a[x.REPONSE]), txt = norm_(q.a[x.QUESTION]);
    if ((rep || txt !== e.apres) && !force) return refus_('CONFLIT', rep ? 'Cette question a déjà une réponse. Rien n’a été annulé.' : 'La question a changé depuis. Rien n’a été annulé.', { actuel: rep ? 'Réponse : ' + rep : txt });
    q.t.f.deleteRow(q.i + 1);
    delete MEMO_['t:' + q.t.nom];
    ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'QUESTION', AVANT: txt, APRES: '(question retirée)',
                     SOUMISSION: 'J' + e.n, SEQUENCE: e.seq, DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
    return { ok: true, extra: questionsListe_() };
  }
  var actuel = norm_(q.a[x.REPONSE]);
  if (actuel !== e.apres && !force) return refus_('CONFLIT', 'La réponse a encore changé depuis. Rien n’a été annulé.', { actuel: actuel });
  var f = q.t.f;
  f.getRange(q.i + 1, x.REPONSE + 1).setValue(brut_(e.avant));
  if (!norm_(e.avant)) { f.getRange(q.i + 1, x['REPONDU PAR'] + 1).setValue(''); f.getRange(q.i + 1, x['REPONDU LE'] + 1).setValue(''); }
  delete MEMO_['t:' + q.t.nom];
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'REPONSE', AVANT: actuel, APRES: e.avant,
                   SOUMISSION: 'J' + e.n, SEQUENCE: e.seq, DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
  return { ok: true, extra: questionsListe_() };
}

/* =====================================================================================
 * Jalon 4 : questions (onglet QUESTIONS), fiches décors, remarques, informations du projet, FDS
 * ===================================================================================== */

/** Nom affiché d'une personne : colonne NOM de UTILISATEURS, sinon son adresse. */
function nomDe_(email) {
  var p = lirePersonnes_().filter(function (x) { return x.email === email; })[0];
  return p && p.nom ? p.nom : email;
}

/* ---------- questions : une ligne par question dans l'onglet QUESTIONS ---------- */

// EMAIL (jalon 4b) : adresse de la personne qui a posé la question, pour lui envoyer « on a répondu à ta question »
var QUESTIONS_COLS = ['ID', 'SEQUENCE', 'QUESTION', 'POUR', 'POSEE PAR', 'POSEE LE', 'REPONSE', 'REPONDU PAR', 'REPONDU LE', 'EMAIL'];
function posePar_(q) { return q && q.t.idx.EMAIL != null ? norm_(q.a[q.t.idx.EMAIL]).toLowerCase() : ''; }
var POUR_VALEURS = ['MES', 'DECO'];
function questionsListe_() {
  var t = table_(ONGLETS.questions, QUESTIONS_COLS);
  return { questions: t.aff, colonnes: QUESTIONS_COLS };
}
function trouverQuestion_(id) {
  var t = table_(ONGLETS.questions, QUESTIONS_COLS);
  for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][t.idx.ID]) === String(id || '')) return { t: t, i: i, a: t.aff[i] };
  return null;
}
/** Poser une question : tout le monde, sans validation. corps : {seq, question, pour: ['MES', 'DECO']} */
function poserQuestion_(base, corps) {
  var q = texteSaisi_(corps.question);
  if (!norm_(q)) return refus_('INVALIDE', 'Écris la question.');
  if (q.length > 2000) return refus_('INVALIDE', 'Question trop longue (2000 caractères au plus).');
  var seq = norm_(corps.seq);
  if (!seq) return refus_('INVALIDE', 'Séquence manquante.');
  var pour = (corps.pour || []).map(plier_).filter(function (x) { return POUR_VALEURS.indexOf(x) >= 0; });
  if (!pour.length) return refus_('INVALIDE', 'Coche à qui s’adresse la question : la MES, la DÉCO ou les deux.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var deja = 0;
    if (base.role !== 'administrateur') {
      var lim = limite_(); deja = envoisDuJour_(base.email);
      if (deja >= lim) return refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne.');
    }
    var t = table_(ONGLETS.questions, QUESTIONS_COLS);
    var id = 'Q' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + ('00' + Math.floor(Math.random() * 1296).toString(36).toUpperCase()).slice(-2);
    var pourTxt = pour.map(function (x) { return x === 'DECO' ? 'DÉCO' : x; }).join(', ');
    var n = ajouterLigne_(t, { ID: id, SEQUENCE: seq, QUESTION: q, POUR: pourTxt, 'POSEE PAR': nomDe_(base.email), 'POSEE LE': dateCourte_(new Date()), EMAIL: base.email });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'question posée', ONGLET: ONGLETS.questions, LIGNE: n, COLONNE: 'QUESTION', AVANT: '', APRES: q, SEQUENCE: seq,
                     DONNEES: JSON.stringify({ question: id }) });
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
    evenement_({ type: 'question', auteur: base.email, seq: seq, decor: decorDeSeq_(seq), question: q, pour: pourTxt });
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'posee', id: id }, questionsListe_()));
}
/**
 * Répondre : un administrateur écrit tout de suite ; un contributeur envoie une proposition (validée par un admin).
 * corps : {id, reponse, avant (réponse vue par la personne)}. Réponse changée entre-temps : conflit, rien n'est écrit.
 */
function repondreQuestion_(base, corps) {
  var rep = texteSaisi_(corps.reponse);
  if (!norm_(rep)) return refus_('INVALIDE', 'Écris la réponse.');
  if (rep.length > MAX_TEXTE) return refus_('INVALIDE', 'Réponse trop longue.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var q = trouverQuestion_(corps.id);
    if (!q) return refus_('INTROUVABLE', 'Question introuvable dans l’onglet QUESTIONS.');
    var x = q.t.idx, actuel = norm_(q.a[x.REPONSE]), seq = norm_(q.a[x.SEQUENCE]);
    if (actuel !== norm_(corps.avant)) return refus_('CONFLIT', 'Quelqu’un a répondu entre-temps. Lis sa réponse avant d’envoyer la tienne.', { actuel: actuel });
    if (base.role === 'administrateur') {
      ecrireReponse_(q, rep, nomDe_(base.email));
      ecrireJournal_({ EMAIL: base.email, ACTION: 'réponse à une question', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'REPONSE', AVANT: actuel, APRES: rep, SEQUENCE: seq,
                       DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
      SpreadsheetApp.flush();
      evenement_({ type: 'reponse', auteur: base.email, cible: posePar_(q), seq: seq, decor: decorDeSeq_(seq), question: norm_(q.a[x.QUESTION]), apres: rep });
      return extend_(base, extend_({ fait: 'ecrit' }, questionsListe_()));
    }
    var lim = limite_(), deja = envoisDuJour_(base.email);
    if (deja >= lim) return refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne.');
    var s = table_(ONGLETS.soum, SOUM_COLS), id = nouvelId_(s);
    ajouterLigne_(s, { ID: id, DATE: new Date(), EMAIL: base.email, TYPE: 'réponse à une question', SEQUENCE: seq, LIGNE: q.i + 1,
      COLONNE: 'Question : ' + norm_(q.a[x.QUESTION]).slice(0, 200), 'TEXTE ACTUEL': actuel, 'NOUVEAU TEXTE': rep, STATUT: STATUTS.attente,
      DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
    evenement_({ type: 'propReponse', auteur: base.email, seq: seq, decor: decorDeSeq_(seq), question: norm_(q.a[x.QUESTION]), apres: rep });
    return extend_(base, extend_({ fait: 'propose', id: id, attente: enAttente_() }, questionsListe_()));
  } finally { verrou.releaseLock(); }
}
function ecrireReponse_(q, rep, qui) {
  var x = q.t.idx, f = q.t.f;
  f.getRange(q.i + 1, x.REPONSE + 1).setValue(brut_(rep));
  f.getRange(q.i + 1, x['REPONDU PAR'] + 1).setValue(brut_(qui));
  f.getRange(q.i + 1, x['REPONDU LE'] + 1).setValue(brut_(dateCourte_(new Date())));
  delete MEMO_['t:' + q.t.nom];
}

/* ---------- fiches décors : onglet DECORS, écrites tout de suite ; la dernière écriture l'emporte (jalon 4b) ---------- */

var DECORS_COLS = ['LIEU', 'DECOR', 'ADRESSE', 'CONTACT', 'ACCES', 'PARKING', 'HORAIRES', 'NOTES', 'MODIFIE LE', 'PAR'];
var CHAMPS_DECOR = { adresse: 'ADRESSE', contact: 'CONTACT', acces: 'ACCES', parking: 'PARKING', horaires: 'HORAIRES', notes: 'NOTES' };
/**
 * corps : {decor, lieu, champs: {adresse, contact, acces, parking, horaires, notes}}.
 * Jalon 4b (choix de Corentin) : plus de contrôle de conflit, la dernière personne qui enregistre gagne ; chaque champ
 * changé est noté dans JOURNAL et un administrateur peut l'annuler depuis le journal.
 * NOTES : contributeurs et administrateurs seulement (droit noteFiche).
 */
function ficheDecor_(base, corps) {
  var decor = norm_(corps.decor), lieu = norm_(corps.lieu);
  if (!decor) return refus_('INVALIDE', 'Décor manquant.');
  var champs = corps.champs || {};
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  var change = [];
  try {
    var t = table_(ONGLETS.decors, DECORS_COLS), x = t.idx, n = -1;
    for (var i = 1; i < t.aff.length; i++) {
      if (plier_(t.aff[i][x.DECOR]) !== plier_(decor)) continue;
      if (plier_(t.aff[i][x.LIEU]) === plier_(lieu)) { n = i; break; }
      if (!lieu && n < 0) n = i;
    }
    var actuel = {};
    for (var k in CHAMPS_DECOR) actuel[k] = n > 0 ? norm_(t.aff[n][x[CHAMPS_DECOR[k]]]) : '';
    for (var c in CHAMPS_DECOR) {
      if (champs[c] == null) continue;
      var v = texteSaisi_(champs[c]);
      if (v.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long.');
      if (norm_(v) === actuel[c]) continue;
      if (c === 'notes' && base.droits.indexOf('noteFiche') < 0) return refus_('REFUSE', 'Les notes de la fiche sont réservées aux contributeurs et administrateurs.');
      change.push({ c: c, v: v });
    }
    if (!change.length) return extend_(base, { fait: 'inchange', decors: lireOnglet_(ONGLETS.decors, false).valeurs });
    var qui = nomDe_(base.email);
    if (n < 0) {
      var o = { LIEU: lieu, DECOR: decor, 'MODIFIE LE': Utilities.formatDate(new Date(), fuseau_(), 'dd/MM/yyyy HH:mm'), PAR: qui };
      change.forEach(function (ch) { o[CHAMPS_DECOR[ch.c]] = ch.v; });
      n = ajouterLigne_(t, o) - 1;
    } else {
      change.forEach(function (ch) { t.f.getRange(n + 1, x[CHAMPS_DECOR[ch.c]] + 1).setValue(brut_(ch.v)); });
      t.f.getRange(n + 1, x['MODIFIE LE'] + 1).setValue(brut_(Utilities.formatDate(new Date(), fuseau_(), 'dd/MM/yyyy HH:mm')));
      t.f.getRange(n + 1, x.PAR + 1).setValue(brut_(qui));
      delete MEMO_['t:' + t.nom];
    }
    change.forEach(function (ch) {
      ecrireJournal_({ EMAIL: base.email, ACTION: 'fiche décor', ONGLET: ONGLETS.decors, LIGNE: n + 1, COLONNE: CHAMPS_DECOR[ch.c], AVANT: actuel[ch.c], APRES: ch.v,
                       SEQUENCE: (lieu ? lieu + ' · ' : '') + decor, DONNEES: JSON.stringify({ lieu: lieu, decor: decor }) });
    });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'fiche', auteur: base.email, decor: (lieu ? lieu + ' - ' : '') + decor,
    champs: change.map(function (ch) { return { champ: CHAMPS_DECOR[ch.c], avant: actuel[ch.c], apres: ch.v }; }) });
  return extend_(base, { fait: 'ecrit', decors: lireOnglet_(ONGLETS.decors, false).valeurs });
}

/* ---------- remarques de l'équipe : onglet REMARQUES ---------- */

var REMARQUES_COLS = ['DATE', 'EMAIL', 'NOM', 'CONCERNE', 'MESSAGE'];
function remarque_(base, corps) {
  var m = texteSaisi_(corps.message);
  if (!norm_(m)) return refus_('INVALIDE', 'Message vide.');
  if (m.length > 3000) return refus_('INVALIDE', 'Message trop long.');
  var concerne = texteSaisi_(corps.concerne).slice(0, 200);
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var t = table_(ONGLETS.remarques, REMARQUES_COLS);
    var n = ajouterLigne_(t, { DATE: new Date(), EMAIL: base.email, NOM: texteSaisi_(corps.nom).slice(0, 100) || nomDe_(base.email), CONCERNE: concerne, MESSAGE: m });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'remarque', ONGLET: ONGLETS.remarques, LIGNE: n, COLONNE: 'MESSAGE', AVANT: '', APRES: m, SEQUENCE: concerne });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'remarque', auteur: base.email, concerne: concerne, texte: m });
  return extend_(base, { fait: 'envoyee' });
}

/* ---------- informations du projet (carte Projet) : onglet PARAMETRES, colonnes A et B ---------- */

/** Réglages techniques : jamais modifiables depuis la carte « Informations du projet ». */
var PARAMS_RESERVES = ['EPISODES', "NOMBRE D'EPISODES", 'FILIGRANE', 'DOSSIER SCENARIOS', 'DOSSIER FDS', 'LIMITE ENVOIS PAR JOUR', 'ALERTE A CHAQUE PROPOSITION', 'ADRESSE APP', 'DOSSIER FICHES INTERVENTION', 'DOSSIER PROJET'];
/**
 * corps : {titre, lignes: [{label, value}], avant: {titre, lignes}} (avant = ce que l'admin a vu).
 * Les lignes d'informations (toutes sauf TITRE et les réglages) sont réécrites dans l'ordre, à leur place ;
 * lignes en plus ajoutées en fin d'onglet, lignes en moins effacées. Chaque changement est noté dans JOURNAL.
 */
function modifierInfos_(base, corps) {
  var lignes = (corps.lignes || []).map(function (l) { return { label: texteSaisi_(l.label).replace(/\n/g, ' ').trim(), value: texteSaisi_(l.value) }; })
    .filter(function (l) { return l.label; });
  for (var i = 0; i < lignes.length; i++) {
    var p = plier_(lignes[i].label);
    if (p === 'TITRE' || PARAMS_RESERVES.indexOf(p) >= 0) return refus_('INVALIDE', '« ' + lignes[i].label + ' » est un réglage : il se change dans l’onglet PARAMETRES du dépouillement.');
    if (lignes[i].label.length > 200 || lignes[i].value.length > 2000) return refus_('INVALIDE', 'Texte trop long.');
  }
  var titre = texteSaisi_(corps.titre).replace(/\n/g, ' ').trim();
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var f = ss.getSheetByName(ONGLETS.params) || ss.insertSheet(ONGLETS.params);
    var v = f.getDataRange().getDisplayValues();
    if (!v.length || !norm_(v[0][0])) { f.getRange(1, 1, 1, 2).setValues([['PARAMETRE', 'VALEUR']]); v = f.getDataRange().getDisplayValues(); }
    var info = [], lTitre = -1;
    for (var r = 1; r < v.length; r++) {
      var k = plier_(v[r][0]);
      if (!k) continue;
      if (k === 'TITRE') { if (lTitre < 0) lTitre = r; continue; }
      if (PARAMS_RESERVES.indexOf(k) >= 0) continue;
      info.push({ r: r, label: norm_(v[r][0]), value: norm_(v[r][1]) });
    }
    var av = corps.avant || {}, avL = (av.lignes || []).filter(function (l) { return norm_(l.label); });
    var titreActuel = lTitre >= 0 ? norm_(v[lTitre][1]) : '';
    var pareil = norm_(av.titre) === titreActuel && avL.length === info.length && info.every(function (l, j) { return plier_(avL[j].label) === plier_(l.label) && norm_(avL[j].value) === l.value; });
    if (!pareil) return refus_('CONFLIT', 'Les informations ont changé dans le dépouillement depuis ton ouverture. Elles sont relues : refais ta modification si besoin.',
      { parametres: lireOnglet_(ONGLETS.params, false).valeurs });
    var j = function (col, a, b, ligne, dn) { ecrireJournal_({ EMAIL: base.email, ACTION: 'informations du projet', ONGLET: ONGLETS.params, LIGNE: ligne, COLONNE: col, AVANT: a, APRES: b, DONNEES: JSON.stringify(dn) }); };
    if (titre !== titreActuel) {
      if (lTitre >= 0) f.getRange(lTitre + 1, 2).setValue(brut_(titre));
      else { f.appendRow(['TITRE', brut_(titre)]); lTitre = f.getLastRow() - 1; }
      j('TITRE', titreActuel, titre, lTitre + 1, { titre: true, avant: titreActuel, apres: titre });
    }
    var aSupprimer = [];
    for (var m = 0; m < Math.max(lignes.length, info.length); m++) {
      var a = info[m], b = lignes[m];
      if (a && b) {
        if (a.label !== b.label || a.value !== norm_(b.value)) { f.getRange(a.r + 1, 1, 1, 2).setValues([[brut_(b.label), brut_(b.value)]]); j(b.label, a.label + ' : ' + a.value, b.label + ' : ' + b.value, a.r + 1, { avant: [a.label, a.value], apres: [b.label, norm_(b.value)] }); }
      } else if (b) { f.appendRow([brut_(b.label), brut_(b.value)]); j(b.label, '', b.label + ' : ' + b.value, f.getLastRow(), { avant: null, apres: [b.label, norm_(b.value)] }); }
      else { aSupprimer.push(a.r + 1); j(a.label, a.label + ' : ' + a.value, '', a.r + 1, { avant: [a.label, a.value], apres: null }); }
    }
    aSupprimer.sort(function (x, y) { return y - x; }).forEach(function (n) { f.deleteRow(n); });
    delete MEMO_.params;
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'ecrit', parametres: lireOnglet_(ONGLETS.params, false).valeurs });
}

/* ---------- feuilles de service : dossier FDS à côté du Sheet (ou PARAMETRES › DOSSIER FDS) ---------- */

function dossierFds_(creer) {
  var p = parametre_('DOSSIER FDS');
  if (p) {
    var m = /[-\w]{20,}/.exec(p.replace(/^.*folders\//, ''));
    if (m) { try { return DriveApp.getFolderById(m[0]); } catch (e) { return null; } }
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var parents = DriveApp.getFileById(ss.getId()).getParents();
  if (!parents.hasNext()) return null;
  var parent = parents.next();
  var it = parent.getFoldersByName(DOSSIER_FDS);
  if (it.hasNext()) return it.next();
  return creer ? parent.createFolder(DOSSIER_FDS) : null;
}
/** PDF du dossier FDS (gardé 5 min dans le cache du script ; force = relire le Drive) et lectures gardées dans CACHE. */
function listeFds_(force) {
  var cache = CacheService.getScriptCache(), cle = 'liste_fds_' + plier_(parametre_('DOSSIER FDS')).slice(0, 120);
  if (!force) { var c = cache.get(cle); if (c) { try { return JSON.parse(c); } catch (e) {} } }
  var d = dossierFds_(false);
  if (!d) return { dossier: false, files: [] };
  var lus = {}, cc = dossierCache_(d, false);
  if (cc) { var it0 = cc.getFiles(); while (it0.hasNext()) { var nm = it0.next().getName(), mm = /^fds-(.+)\.json$/.exec(nm); if (mm) lus[mm[1]] = true; } }
  var out = [], it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() !== MimeType.PDF) continue;
    var maj = f.getLastUpdated().getTime();
    out.push({ id: f.getId(), name: f.getName(), updated: new Date(maj).toISOString(), maj: maj, url: f.getUrl ? f.getUrl() : '', lu: !!lus[f.getId() + '-' + maj] });
  }
  out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  var r = { dossier: true, nom: d.getName(), files: out };
  try { cache.put(cle, JSON.stringify(r), CACHE_LISTES); } catch (e) {}
  return r;
}
function fichierFds_(id) {
  var d = dossierFds_(false);
  if (!d || !id) return null;
  var f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return null; }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  return dedans && f.getMimeType() === MimeType.PDF && !f.isTrashed() ? { fichier: f, dossier: d } : null;
}
function fdsPdf_(id) {
  var s = fichierFds_(id);
  if (!s) return refus_('INTROUVABLE', 'Cette FDS n’est pas dans le dossier FDS.');
  if (s.fichier.getSize() > MAX_PDF) return refus_('TROP_GROS', 'PDF trop volumineux.');
  return { id: id, base64: Utilities.base64Encode(s.fichier.getBlob().getBytes()) };
}
/** Lectures de FDS déjà gardées (une seule requête pour toutes) : {id: json}. */
function fdsLues_(ids) {
  var d = dossierFds_(false), out = {};
  if (!d) return { lues: out };
  var cc = dossierCache_(d, false);
  if (!cc) return { lues: out };
  var total = 0;
  (ids || []).slice(0, 200).forEach(function (o) {
    if (!o || !/^[-\w]+$/.test(String(o.id)) || !/^\d+$/.test(String(o.maj))) return;
    var it = cc.getFilesByName('fds-' + o.id + '-' + o.maj + '.json');
    if (!it.hasNext()) return;
    var t = it.next().getBlob().getDataAsString('UTF-8');
    total += t.length;
    if (total < MAX_LECTURE) out[o.id] = t;
  });
  return { lues: out };
}
/** Garde la lecture d'une FDS pour toute l'équipe (administrateur ; efface les anciennes lectures de ce PDF). */
function enregistrerFds_(id, maj, json) {
  var s = fichierFds_(id);
  if (!s || String(s.fichier.getLastUpdated().getTime()) !== String(maj)) return refus_('INTROUVABLE', 'Cette FDS a changé ou a quitté le dossier.');
  if (typeof json !== 'string' || json.length > 200000) return refus_('TROP_GROS', 'Lecture trop volumineuse.');
  try { JSON.parse(json); } catch (e) { return refus_('ERREUR', 'Lecture illisible.'); }
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var cc = dossierCache_(s.dossier, true), it = cc.getFiles();
    while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf('fds-' + id + '-') === 0) f.setTrashed(true); }
    cc.createFile('fds-' + id + '-' + maj + '.json', json, 'application/json');
    CacheService.getScriptCache().remove('liste_fds_' + plier_(parametre_('DOSSIER FDS')).slice(0, 120));
  } finally { verrou.releaseLock(); }
  return { enregistre: true };
}
/** Déposer une FDS (administrateur) : un PDF envoyé par l'app, rangé dans le dossier FDS (créé s'il manque). */
function deposerFds_(base, corps) {
  var nom = norm_(corps.nom).replace(/[\\\/:*?"<>|]+/g, '-').slice(0, 150);
  if (!/\.pdf$/i.test(nom)) return refus_('INVALIDE', 'Seul un PDF peut être déposé.');
  var octets;
  try { octets = Utilities.base64Decode(String(corps.base64 || '')); } catch (e) { return refus_('INVALIDE', 'Fichier illisible.'); }
  if (!octets.length || octets.length > MAX_FDS) return refus_('TROP_GROS', 'Fichier vide ou trop volumineux (15 Mo au plus).');
  if (String.fromCharCode(octets[0], octets[1], octets[2], octets[3]) !== '%PDF') return refus_('INVALIDE', 'Ce fichier n’est pas un PDF.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  var f;
  try {
    var d = dossierFds_(true);
    if (!d) return refus_('INTROUVABLE', 'Dossier FDS introuvable (le dépouillement doit être rangé dans un dossier).');
    f = d.createFile(Utilities.newBlob(octets, 'application/pdf', nom));
    ecrireJournal_({ EMAIL: base.email, ACTION: 'FDS déposée', ONGLET: DOSSIER_FDS, COLONNE: '(fichier)', AVANT: '', APRES: nom });
    CacheService.getScriptCache().remove('liste_fds_' + plier_(parametre_('DOSSIER FDS')).slice(0, 120));
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'deposee', id: f.getId() }, listeFds_(true)));
}

/* ---------- photos du dépouillement (dossier VERSIONS à côté du Sheet) ---------- */

function dossierVersions_(creer) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var parents = DriveApp.getFileById(ss.getId()).getParents();
  if (!parents.hasNext()) return null;
  var parent = parents.next();
  var it = parent.getFoldersByName(DOSSIER_VERSIONS);
  if (it.hasNext()) return it.next();
  return creer ? parent.createFolder(DOSSIER_VERSIONS) : null;
}
function listerPhotos_() {
  var cache = CacheService.getScriptCache(), c = cache.get('liste_photos');
  if (c) { try { return JSON.parse(c); } catch (e) {} }
  var out = listerPhotosDrive_();
  try { cache.put('liste_photos', JSON.stringify(out), CACHE_LISTES); } catch (e) {}
  return out;
}
function listerPhotosDrive_() {
  var d;
  try { d = dossierVersions_(false); } catch (e) { return []; }
  if (!d) return [];
  var out = [], it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next(), m = /^depouillement-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})-([-\w]+)\.json$/.exec(f.getName());
    if (m) out.push({ id: f.getId(), nom: f.getName(), date: m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5], empreinte: m[6] });
  }
  out.sort(function (a, b) { return a.nom < b.nom ? 1 : a.nom > b.nom ? -1 : 0; });
  return out.slice(0, 60);
}
/** Photo du dépouillement (texte affiché + couleurs). Sans « toujours », rien n'est fait si rien n'a changé depuis la dernière photo. */
function prendrePhoto_(toujours) {
  var dep = lireOnglet_(ONGLETS.dep, true);
  var emp = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(dep), Utilities.Charset.UTF_8))
    .replace(/=+$/, '').replace(/[^-\w]/g, '').slice(0, 12);
  var derniere = listerPhotosDrive_()[0];
  if (!toujours && derniere && derniere.empreinte === emp) return { prise: false, raison: 'inchangé depuis le ' + derniere.date };
  var d = dossierVersions_(true);
  var nom = 'depouillement-' + Utilities.formatDate(new Date(), fuseau_(), 'yyyy-MM-dd-HHmm') + '-' + emp + '.json';
  d.createFile(nom, JSON.stringify({ date: new Date().toISOString(), sheet: SpreadsheetApp.getActiveSpreadsheet().getName(), dep: dep }), 'application/json');
  CacheService.getScriptCache().remove('liste_photos');
  return { prise: true, nom: nom };
}
function lirePhoto_(id) {
  var d = dossierVersions_(false);
  if (!d || !id) return refus_('INTROUVABLE', 'Photo introuvable.');
  var f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return refus_('INTROUVABLE', 'Photo introuvable.'); }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  if (!dedans || f.isTrashed()) return refus_('INTROUVABLE', 'Photo introuvable.');
  return { id: id, json: f.getBlob().getDataAsString('UTF-8') };
}

/* ---------- automatismes (déclencheurs quotidiens) ---------- */

/** Déclencheur de 3 h : photo du dépouillement s'il a changé. */
function photoQuotidienne() { MEMO_ = {}; Logger.log(JSON.stringify(prendrePhoto_(false))); }

/* =====================================================================================
 * Jalon 4b : e-mails (récap, alertes groupées, invitation) et « Mes e-mails »
 * Modèles validés par Corentin le 05/12/2026 : tutoiement, « Bonjour {NOM} » (colonne NOM = prénom), liens directs,
 * listes limitées à 6 lignes + « et N autres », rien si rien, expéditeur « Dépouillement {PROJET} », pas de mention du rôle.
 * ===================================================================================== */

var ALERTES_VALEURS = { 'TOUTES': 'toutes', 'ME CONCERNE': 'concerne', 'SEULEMENT CE QUI ME CONCERNE': 'concerne', 'CONCERNE': 'concerne', 'AUCUNE': 'aucune' };
var ALERTES_ECRIT = { toutes: 'TOUTES', concerne: 'ME CONCERNE', aucune: 'AUCUNE' };
var GROUPE_CALME = 10 * 60 * 1000;   // alertes : envoi après 10 min sans nouvel événement…
var GROUPE_MAX = 30 * 60 * 1000;     // … et au plus tard 30 min après le premier
var MAX_LIGNES_MAIL = 6;

/** Défauts validés : administrateur récap oui + toutes ; contributeur récap non + me concerne. Récap vers 8 h par défaut. */
var HEURE_RECAP_DEFAUT = 8;
function prefsDefaut_(role) {
  return role === 'administrateur' ? { recap: true, alertes: 'toutes' } : role === 'contributeur' ? { recap: false, alertes: 'concerne' } : { recap: false, alertes: 'aucune' };
}
/** Heure écrite (« 7 », « 7 h », « 07:00 », « 7h30 » = 7) ; vide ou illisible = 8 h. Google déclenche à l'heure près. */
function heureLue_(t) {
  var m = String(t || '').trim().match(/^(\d{1,2})\s*(H|:|$)/i);
  var h = m ? Number(m[1]) : NaN;
  return h >= 0 && h <= 23 ? h : HEURE_RECAP_DEFAUT;
}
/** Décors suivis : un nom par ligne dans la case DECORS SUIVIS (écrits tels quels, comparés sans majuscules ni accents). */
function decorsLus_(t) {
  var vus = {}, out = [];
  String(t || '').split(/\n/).map(norm_).filter(Boolean).forEach(function (d) { if (!vus[plier_(d)]) { vus[plier_(d)] = 1; out.push(d); } });
  return out;
}
/** Choix effectif d'une personne : colonnes RECAP, ALERTES, HEURE RECAP et DECORS SUIVIS de UTILISATEURS ; case vide = défaut du rôle. */
function prefs_(p) {
  var d = prefsDefaut_(p.role), r = plier_(p.recapEcrit), a = plier_(p.alertesEcrit);
  return {
    recap: /^(OUI|O|YES|1|VRAI|TRUE)$/.test(r) ? true : /^(NON|N|NO|0|FAUX|FALSE)$/.test(r) ? false : d.recap,
    alertes: ALERTES_VALEURS[a] || d.alertes,
    heure: heureLue_(p.heureEcrit),
    decors: decorsLus_(p.decorsEcrit),
    defaut: !r && !a
  };
}
function prefsDe_(email) {
  var p = lirePersonnes_().filter(function (x) { return x.email === email; })[0];
  return p ? prefs_(p) : null;
}
/**
 * « Mes e-mails » (onglet Projet) : chacun lit et change ses propres choix. corps : {recap: true|false, alertes: toutes|concerne|aucune,
 * heure: 0 à 23 (récap), decors: [noms de décors suivis]} (sans aucun de ces champs : lecture seule).
 * Un administrateur change ceux des autres dans le Sheet (colonnes RECAP, ALERTES, HEURE RECAP, DECORS SUIVIS).
 */
function mesEmails_(base, corps) {
  if (corps.recap != null || corps.alertes != null || corps.heure != null || corps.decors != null) {
    var verrou = LockService.getScriptLock();
    verrou.waitLock(20000);
    try {
      var f = ongletPersonnes_();
      var p = lirePersonnes_().filter(function (x) { return x.email === base.email; })[0];
      if (!p) return refus_('INTROUVABLE', 'Ton adresse n’est plus dans la liste.');
      var actuel = prefs_(p);
      var recap = corps.recap != null ? corps.recap === true || corps.recap === 'oui' : actuel.recap;
      var al = corps.alertes != null ? String(corps.alertes) : actuel.alertes;
      if (!ALERTES_ECRIT[al]) return refus_('INVALIDE', 'Choix d’alertes inconnu.');
      var heure = corps.heure != null ? Number(corps.heure) : actuel.heure;
      if (!(heure >= 0 && heure <= 23 && Math.floor(heure) === heure)) return refus_('INVALIDE', 'Heure du récap : choisir une heure entre 0 et 23.');
      var decors = corps.decors != null ? (Array.isArray(corps.decors) ? corps.decors : []) : actuel.decors;
      decors = decorsLus_(decors.map(function (d) { return String(d == null ? '' : d).replace(/\n/g, ' '); }).join('\n'));
      if (decors.length > 200) return refus_('INVALIDE', 'Trop de décors suivis (200 au plus).');
      f.getRange(p.ligne, 5, 1, 4).setValues([[recap ? 'OUI' : 'NON', ALERTES_ECRIT[al], heure + ' h', texte_(decors.join('\n'))]]);
      delete MEMO_.pers;
      SpreadsheetApp.flush();
    } finally { verrou.releaseLock(); }
  }
  var out = { emails: prefsDe_(base.email) };
  if (base.role === 'administrateur') { out.quota = quota_(); out.perdus = mailsPerdus_(); }
  return extend_(base, out);
}
function quota_() { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return null; } }
function cleMailsPerdus_() { return 'MAILS_PERDUS_' + jour_(new Date()); }
function mailsPerdus_() { return Number(PropertiesService.getScriptProperties().getProperty(cleMailsPerdus_()) || 0); }
function noterMailPerdu_() { var pr = PropertiesService.getScriptProperties(); pr.setProperty(cleMailsPerdus_(), String(mailsPerdus_() + 1)); }

function projetNom_() { return parametre_('TITRE') || SpreadsheetApp.getActiveSpreadsheet().getName(); }
/** Lien direct dans l'app (PARAMETRES › ADRESSE APP) ; vide si l'adresse n'est pas renseignée. */
function lienApp_(hash) {
  var a = parametre_('ADRESSE APP');
  if (!a) return '';
  a = a.replace(/#.*$/, '');
  return hash ? a + '#' + hash : a;
}
function hashSeq_(seq) { return 'seq-' + String(seq || '').toUpperCase().replace(/[\s.\-_]+/g, '').replace(/[^A-Za-z0-9-]/g, ''); }
function escHtml_(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function bonjour_(nom) { return nom ? 'Bonjour ' + nom + ',' : 'Bonjour,'; }
/** Liste limitée à 6 lignes, puis « et N autres ». */
function liste6_(items) {
  if (items.length <= MAX_LIGNES_MAIL) return items;
  var reste = items.length - MAX_LIGNES_MAIL;
  return items.slice(0, MAX_LIGNES_MAIL).concat(['et ' + reste + ' autre' + (reste > 1 ? 's' : '')]);
}
function lienOuvrir_() {
  var u = lienApp_('');
  return u ? { avant: 'Ouvrir le dépouillement : ', lien: projetNom_(), url: u } : 'Ouvre l’app du dépouillement pour voir le détail.';
}
/**
 * Envoie un e-mail (texte + HTML avec liens cliquables). lignes : textes, ou {avant, lien, url}.
 * Quota Gmail épuisé : rien n'est envoyé, c'est compté (MAILS_PERDUS_<jour>, affiché à l'admin et dans testerDepuisEditeur).
 */
function envoyerMail_(a, sujet, lignes) {
  var q = quota_();
  if (q !== null && q < 1) { Logger.log('Quota Gmail atteint : e-mail non envoyé à ' + a + ' (' + sujet + ')'); noterMailPerdu_(); return false; }
  var txt = [], html = [];
  lignes.forEach(function (l) {
    if (l && typeof l === 'object') {
      if (l.url) { txt.push((l.avant || '') + l.lien + ' : ' + l.url); html.push(escHtml_(l.avant || '') + '<a href="' + escHtml_(l.url) + '">' + escHtml_(l.lien) + '</a>'); }
      else { txt.push((l.avant || '') + l.lien); html.push(escHtml_((l.avant || '') + l.lien)); }
    } else { txt.push(String(l)); html.push(escHtml_(String(l)).replace(/\n/g, '<br>')); }
  });
  try {
    MailApp.sendEmail({ to: a, subject: sujet, body: txt.join('\n'), name: 'Dépouillement ' + projetNom_(),
      htmlBody: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1a1a">' + html.join('<br>') + '</div>' });
    return true;
  } catch (e) { Logger.log('E-mail non envoyé à ' + a + ' : ' + e.message); return false; }
}

/* ---------- alertes : chaque écriture devient un événement, envoyé groupé ---------- */

/**
 * Un événement à signaler : {type, auteur (e-mail), cible (e-mail concerné, facultatif), admins (réservé aux administrateurs),
 * seq, decor, colonne, avant, apres, question, texte…}. Gardé dans les propriétés du script (une propriété par événement,
 * pas de limite de 30) puis envoyé par envoyerAlertes. Automatismes pas installés : envoyé tout de suite.
 */
function evenement_(e) {
  try {
    e.t = Date.now();
    e.nom = e.nom || nomDe_(e.auteur);
    ['avant', 'apres', 'texte', 'question', 'motif'].forEach(function (k) { if (e[k] != null) e[k] = String(e[k]).slice(0, 1200); });
    if (e.champs) e.champs = e.champs.slice(0, 6).map(function (c) { return { champ: c.champ, avant: String(c.avant || '').slice(0, 400), apres: String(c.apres || '').slice(0, 400) }; });
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('ALERTES_DIFFEREES') !== '1') { distribuer_([e]); return; }
    props.setProperty('AL_' + e.t + '_' + Math.floor(Math.random() * 1e6), JSON.stringify(e));
  } catch (err) { Logger.log('Alerte non notée : ' + (err && err.message)); }
}
/** Déclencheur toutes les minutes : envoie les alertes quand 10 min se sont passées sans événement, ou 30 min après le premier. */
function envoyerAlertes() {
  MEMO_ = {};
  var props = PropertiesService.getScriptProperties();
  var cles = Object.keys(props.getProperties()).filter(function (k) { return k.indexOf('AL_') === 0; });
  if (props.getProperty('ALERTES')) props.deleteProperty('ALERTES');   // ancienne file (jalons 3 et 4) : remplacée
  if (!cles.length) return;
  var ts = cles.map(function (k) { return Number(k.split('_')[1]) || 0; });
  var maintenant = Date.now(), premier = Math.min.apply(null, ts), dernier = Math.max.apply(null, ts);
  if (maintenant - dernier < GROUPE_CALME && maintenant - premier < GROUPE_MAX) return;
  var evts = [];
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var tout = props.getProperties();
    Object.keys(tout).filter(function (k) { return k.indexOf('AL_') === 0; }).forEach(function (k) {
      try { evts.push(JSON.parse(tout[k])); } catch (e) {}
      props.deleteProperty(k);
    });
  } finally { verrou.releaseLock(); }
  evts.sort(function (a, b) { return a.t - b.t; });
  distribuer_(evts);
}
/**
 * Qui reçoit quoi : Toutes = tout sauf ses propres actions ; Me concerne = réponses à ses questions, ses propositions décidées,
 * et (version 14) tout ce qui touche les décors qu'on suit (colonne DECORS SUIVIS ; décor lu dans l'événement ou dans la ligne de la séquence).
 */
function decorEvt_(e) {
  if (e.decor) return e.decor;
  if (!e.seq) return '';
  MEMO_.decorSeq = MEMO_.decorSeq || {};
  if (!(e.seq in MEMO_.decorSeq)) MEMO_.decorSeq[e.seq] = decorDeSeq_(e.seq);
  return MEMO_.decorSeq[e.seq];
}
function distribuer_(evts) {
  var n = 0;
  lirePersonnes_().filter(function (p) { return p.role; }).forEach(function (p) {
    var pr = prefs_(p);
    if (pr.alertes === 'aucune') return;
    var suivis = {}; pr.decors.forEach(function (d) { suivis[plier_(d)] = 1; });
    var mes = evts.filter(function (e) {
      if (e.auteur === p.email) return false;
      if (e.admins && p.role !== 'administrateur') return false;
      if (pr.alertes === 'toutes' || (!!e.cible && e.cible === p.email)) return true;
      if (!pr.decors.length || e.type === 'acces') return false;
      var d = decorEvt_(e);
      return !!d && !!suivis[plier_(d)];
    });
    if (mes.length && mailAlerte_(p, mes)) n++;
  });
  return n;
}
function mailAlerte_(p, mes) {
  var P = projetNom_();
  if (mes.length === 1) {
    var e = mes[0], d = decrire_(e, p);
    var l = [bonjour_(p.nom), '', d.phrase];
    if (d.details.length) l = l.concat([''], d.details);
    l = l.concat([''], d.liens);
    return envoyerMail_(p.email, '[' + P + '] ' + d.titre + (e.seq ? ' · Séq. ' + e.seq : ''), l);
  }
  var l2 = [bonjour_(p.nom), '', 'Voici les ' + mes.length + ' nouveautés de ces dernières minutes :', '']
    .concat(liste6_(mes.map(function (x) { return '- ' + decrire_(x, p).phrase; })), ['', lienOuvrir_()]);
  return envoyerMail_(p.email, '[' + P + '] ' + mes.length + ' nouveautés dans le dépouillement', l2);
}
/** Texte d'un événement pour une personne : {titre, phrase, details, liens}. */
function decrire_(e, p) {
  var nom = e.nom || e.auteur, admin = p.role === 'administrateur', pourMoi = !!e.cible && e.cible === p.email;
  var sur = e.seq ? 'la séquence ' + e.seq + (e.decor ? ' (' + e.decor + ')' : '') : '';
  var vide = function (t) { return t ? t : '(vide)'; };
  var avap = ['Avant : ' + vide(e.avant), 'Après : ' + vide(e.apres)];
  var lSeq = e.seq && lienApp_(hashSeq_(e.seq)) ? [{ avant: 'Voir la séquence : ', lien: 'Séq. ' + e.seq, url: lienApp_(hashSeq_(e.seq)) }] : [];
  var lProp = admin && lienApp_('propositions') ? [{ avant: 'À valider : ', lien: 'Propositions', url: lienApp_('propositions') }] : [];
  var motif = e.motif ? ['Motif : ' + e.motif] : [];
  var de = e.auteurProp && !pourMoi ? 'la proposition de ' + nomDe_(e.auteurProp) : 'ta proposition';
  var r;
  switch (e.type) {
    case 'proposition': r = { titre: 'Proposition à valider', phrase: nom + ' vient de proposer une modification de ' + e.colonne + ' sur ' + sur + '.', details: avap.concat(motif), liens: lSeq.concat(lProp) }; break;
    case 'propAjout': r = { titre: 'Ajout de séquence proposé', phrase: nom + ' vient de proposer l’ajout de la séquence ' + e.seq + '.', details: [vide(e.apres)].concat(motif), liens: lProp }; break;
    case 'propSuppr': r = { titre: 'Suppression de séquence proposée', phrase: nom + ' vient de proposer la suppression de ' + sur + '.', details: motif, liens: lSeq.concat(lProp) }; break;
    case 'propReponse': r = { titre: 'Réponse à valider', phrase: nom + ' vient de proposer une réponse à une question sur ' + sur + '.', details: ['Question : « ' + e.question + ' »', 'Réponse proposée : ' + vide(e.apres)], liens: lSeq.concat(lProp) }; break;
    case 'modification': r = { titre: 'Modification', phrase: nom + ' vient de modifier ' + e.colonne + ' sur ' + sur + '.', details: avap, liens: lSeq }; break;
    case 'ajout': r = { titre: 'Séquence ajoutée', phrase: nom + ' vient d’ajouter la séquence ' + e.seq + '.', details: [vide(e.apres)], liens: lSeq }; break;
    case 'suppression': r = { titre: 'Séquence supprimée', phrase: nom + ' vient de supprimer ' + sur + '.', details: [], liens: [] }; break;
    case 'validee': r = { titre: 'Proposition validée', phrase: nom + ' vient de valider ' + de + ' sur ' + sur + (e.colonne ? ' (' + e.colonne + ')' : '') + '.', details: avap, liens: lSeq }; break;
    case 'refusee': r = { titre: 'Proposition refusée', phrase: nom + ' vient de refuser ' + de + ' sur ' + sur + (e.colonne ? ' (' + e.colonne + ')' : '') + '.', details: ['Texte proposé : ' + vide(e.apres)], liens: lSeq }; break;
    case 'question': r = { titre: 'Nouvelle question', phrase: nom + ' vient de poser une question sur ' + sur + (e.pour ? ', pour la ' + String(e.pour).replace(/, /g, ' et la ') : '') + '.', details: ['« ' + e.question + ' »'], liens: lSeq }; break;
    case 'reponse': r = { titre: pourMoi ? 'Réponse à ta question' : 'Réponse à une question', phrase: nom + ' vient de répondre à ' + (pourMoi ? 'ta question' : 'une question') + ' sur ' + sur + '.', details: ['Question : « ' + e.question + ' »', 'Réponse : ' + vide(e.apres)], liens: lSeq }; break;
    case 'remarque': r = { titre: 'Remarque', phrase: nom + ' vient d’envoyer une remarque' + (e.concerne ? ' (' + e.concerne + ')' : '') + '.', details: ['« ' + e.texte + ' »'], liens: [] }; break;
    case 'fiche': r = { titre: 'Fiche décor', phrase: nom + ' vient de compléter la fiche du décor ' + e.decor + '.', details: (e.champs || []).map(function (c) { return c.champ + ' : ' + vide(c.avant) + ' → ' + vide(c.apres); }), liens: [] }; break;
    case 'import': r = { titre: 'Import de fichier', phrase: nom + ' vient de réimporter un fichier Excel : ' + e.n + ' changement' + (e.n > 1 ? 's' : '') + ' à valider.', details: motif, liens: lProp }; break;
    case 'tableau': r = { titre: 'Tableau à importer', phrase: nom + ' vient d’envoyer son tableau « ' + e.texte + ' » : relie ses colonnes et choisis quoi importer.', details: [], liens: lProp }; break;
    case 'importTableau': r = { titre: 'Tableau importé', phrase: nom + ' vient d’importer le tableau « ' + e.texte + ' »' + (e.membre && e.membre !== e.auteur ? ' (de ' + nomDe_(e.membre) + ')' : '') + ' : ' + e.n + ' écriture' + (e.n > 1 ? 's' : '') + ' dans le dépouillement.', details: [], liens: [] }; break;
    case 'acces': r = { titre: 'Demande d’accès', phrase: e.auteur + ' demande l’accès au dépouillement.', details: e.texte ? ['Message : « ' + e.texte + ' »'] : [],
      liens: lienApp_('personnes') ? [{ avant: 'Répondre : ', lien: 'Personnes et rôles', url: lienApp_('personnes') }] : [] }; break;
    default: r = { titre: 'Nouveauté', phrase: nom + ' vient de modifier le dépouillement.', details: [], liens: [] };
  }
  if (!r.liens.length) r.liens = [lienOuvrir_()];
  return r;
}

/* ---------- récap journalier ---------- */

/**
 * Déclencheur de chaque heure (version 14) : un récap à chaque personne qui l'a choisi et dont c'est l'heure (HEURE RECAP,
 * 8 h par défaut), seulement s'il y a du nouveau depuis 24 h (rien si rien). heureForcee : pour les tests et l'éditeur.
 */
function recapQuotidien(heureForcee) {
  MEMO_ = {};
  var heure = typeof heureForcee === 'number' ? heureForcee : Number(Utilities.formatDate(new Date(), fuseau_(), 'H'));
  var pers = lirePersonnes_().filter(function (p) { var pr = p.role && prefs_(p); return pr && pr.recap && pr.heure === heure; });
  if (!pers.length) { Logger.log('Récap de ' + heure + ' h : personne ne l’a choisi à cette heure.'); return 0; }
  var props = listePropositions_().propositions;
  var auteurDe = {}; props.forEach(function (p) { auteurDe[p.id] = p.email; });
  var attente = props.filter(function (p) { return p.statut === STATUTS.attente; });
  var depuis = Date.now() - 24 * 3600 * 1000;
  var jr = lireJournal_().journal.filter(function (e) { return new Date(e.date).getTime() >= depuis; });
  var ECRIT = ['modification directe', 'proposition validée', 'proposition validée avec correction', 'séquence ajoutée', 'séquence supprimée', 'annulation', 'import'];
  var validees = jr.filter(function (e) { return e.onglet === ONGLETS.dep && ECRIT.indexOf(e.action) >= 0; }).reverse();
  var nouvellesQ = jr.filter(function (e) { return e.action === 'question posée'; }).length;
  var ouvertes = [], x = {};
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.questions)) {   // le récap ne crée pas l'onglet
    var t = table_(ONGLETS.questions, QUESTIONS_COLS); x = t.idx;
    for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][x.QUESTION]) && !norm_(t.aff[i][x.REPONSE])) ouvertes.push(t.aff[i]);
  }
  var date = Utilities.formatDate(new Date(), fuseau_(), 'dd/MM/yyyy'), P = projetNom_(), n = 0;
  pers.forEach(function (p) {
    var admin = p.role === 'administrateur';
    var aVal = admin ? attente : [];
    if (!aVal.length && !validees.length && !nouvellesQ) return;   // rien si rien
    var l = [bonjour_(p.nom), '', 'Voici ce qui a changé dans le dépouillement depuis hier.'];
    if (aVal.length) l = l.concat(['', 'À valider (' + aVal.length + ') :'], liste6_(aVal.map(function (q) {
      return '- Séq. ' + q.seq + ' · ' + (q.type === 'cellule' ? q.colonne : q.type) + ' · proposé par ' + nomDe_(q.email);
    })));
    if (validees.length) l = l.concat(['', 'Modifications validées (' + validees.length + ') :'], liste6_(validees.map(function (e) {
      var col = e.colonne && e.colonne.charAt(0) !== '(' ? e.colonne : e.action;
      return '- Séq. ' + e.seq + ' · ' + col + ' · ' + nomDe_(auteurDe[e.soumission] || e.email);
    })));
    if (ouvertes.length) l = l.concat(['', 'Questions ouvertes (' + ouvertes.length + ') :'], liste6_(ouvertes.map(function (a) {
      var pour = norm_(a[x.POUR]);
      return '- Séq. ' + norm_(a[x.SEQUENCE]) + (pour ? ' · pour la ' + pour.replace(/, /g, ' et la ') : '') + ' : « ' + norm_(a[x.QUESTION]) + ' »';
    })));
    l = l.concat(['', lienOuvrir_()]);
    if (envoyerMail_(p.email, '[' + P + '] Récap dépouillement du ' + date, l)) n++;
  });
  Logger.log('Récap envoyé à ' + n + ' personne(s).');
  return n;
}

/* ---------- invitation (ajout à la liste d'accès) : toujours envoyée ---------- */

function envoyerInvitation_(email, nom, admin) {
  var P = projetNom_(), u = lienApp_(''), qui = nomDe_(admin);
  var l = [bonjour_(nom), '', qui + ' t’a ajouté(e) au dépouillement déco de ' + P + '.', '',
    u ? { avant: 'Pour rejoindre : ', lien: 'Ouvrir le dépouillement', url: u } : 'Pour rejoindre : demande l’adresse de l’app à ' + qui + '.',
    'Connecte-toi avec ce compte Google : ' + email, '',
    'L’app rassemble tout le dépouillement déco du projet, sur ordinateur comme sur téléphone :',
    '- Tableau : toutes les séquences et leurs besoins déco, avec des filtres.',
    '- Recherche : retrouver une séquence, un décor ou un accessoire.',
    '- Décors : une fiche par décor, avec ses sous-décors, ses jours de tournage et sa fiche d’intervention.',
    '- Plan de tournage : les séquences jour par jour, d’après la date de tournage du dépouillement ; les feuilles de service sont dans l’onglet FDS.',
    '- Écrans : les téléphones et écrans à prévoir, séquence par séquence.',
    '- Questions : les questions ouvertes pour la MES ou la DÉCO, et leurs réponses.',
    '- Chiffres : les totaux par épisode.',
    '- Projet : les informations générales du projet.'];
  return envoyerMail_(email, 'Tu as accès au dépouillement de ' + P, l) ? 'envoyée' : 'non envoyée';
}

/* =====================================================================================
 * Jalon 4b : demandes d'accès (compte Google absent de UTILISATEURS)
 * ===================================================================================== */

var DEMANDES_COLS = ['DATE', 'EMAIL', 'MESSAGE', 'STATUT', 'DECIDE PAR', 'DECIDE LE'];
var MAX_DEMANDES_JOUR = 20;   // toutes adresses confondues : protège la boîte des admins et le quota Gmail
function ongletDemandes_() { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.demandes); }
/** Demandes en attente (la plus récente par adresse), sauf pour les adresses déjà dans la liste. */
function demandesEnAttente_() {
  if (!ongletDemandes_()) return [];
  var t = table_(ONGLETS.demandes, DEMANDES_COLS), x = t.idx, vu = {}, out = [];
  var dans = {}; lirePersonnes_().forEach(function (p) { dans[p.email] = true; });
  for (var i = t.aff.length - 1; i >= 1; i--) {
    var em = norm_(t.aff[i][x.EMAIL]).toLowerCase(), d = t.val[i][x.DATE];
    if (!em || vu[em] || dans[em] || norm_(t.aff[i][x.STATUT]) !== 'en attente') continue;
    vu[em] = true;
    out.push({ ligne: i + 1, email: em, date: d instanceof Date ? d.toISOString() : norm_(t.aff[i][x.DATE]), message: norm_(t.aff[i][x.MESSAGE]) });
  }
  return out;
}
function demandeEnCours_(email) {
  var d = demandesEnAttente_().filter(function (x) { return x.email === email; })[0];
  return d ? d.date : '';
}
/** Envoyer une demande d'accès : 1 par jour et par adresse, 20 par jour en tout ; e-mail aux administrateurs (alertes). */
function demanderAcces_(email, corps) {
  var msg = texteSaisi_(corps.message).slice(0, 500);
  var cache = CacheService.getScriptCache(), cle = 'acces_' + email, cleJour = 'acces_total_' + jour_(new Date());
  var deja = demandeEnCours_(email);
  if (deja || cache.get(cle)) return refus_('LIMITE', 'Ta demande est déjà partie. Un administrateur va la traiter ; tu recevras un e-mail quand l’accès sera ouvert.', { email: email, demande: deja });
  var total = Number(cache.get(cleJour) || 0);
  if (total >= MAX_DEMANDES_JOUR) return refus_('LIMITE', 'Trop de demandes aujourd’hui. Réessaie demain.', { email: email });
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    ajouterLigne_(table_(ONGLETS.demandes, DEMANDES_COLS), { DATE: new Date(), EMAIL: email, MESSAGE: msg, STATUT: 'en attente' });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  cache.put(cle, '1', 21600); cache.put(cleJour, String(total + 1), 21600);
  evenement_({ type: 'acces', auteur: email, nom: email, admins: true, texte: msg });
  return { ok: true, code: 'DEMANDE', email: email, fait: 'demandee', demande: new Date().toISOString() };
}
function marquerDemande_(email, statut, par) {
  if (!ongletDemandes_()) return 0;
  var t = table_(ONGLETS.demandes, DEMANDES_COLS), x = t.idx, n = 0;
  for (var i = 1; i < t.aff.length; i++) {
    if (norm_(t.aff[i][x.EMAIL]).toLowerCase() !== email || norm_(t.aff[i][x.STATUT]) !== 'en attente') continue;
    t.f.getRange(i + 1, x.STATUT + 1).setValue(statut);
    t.f.getRange(i + 1, x['DECIDE PAR'] + 1).setValue(par);
    t.f.getRange(i + 1, x['DECIDE LE'] + 1).setValue(new Date());
    n++;
  }
  delete MEMO_['t:' + t.nom];
  return n;
}
/** Accepter = ajouter la personne avec le rôle choisi (invitation envoyée) ; la demande est marquée « acceptée ». */
function accepterAcces_(base, corps) { return modifierPersonnes_(base, 'ajouter', corps); }
function refuserAcces_(base, corps) {
  var email = String(corps.email || '').trim().toLowerCase();
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    if (!marquerDemande_(email, 'refusée', base.email)) return refus_('INTROUVABLE', 'Aucune demande en attente pour ' + email + '.');
    ecrireJournal_({ EMAIL: base.email, ACTION: 'demande d’accès refusée', ONGLET: ONGLETS.demandes, COLONNE: 'STATUT', AVANT: 'en attente', APRES: 'refusée · ' + email });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'refusee' }, listePersonnes_()));
}

/* =====================================================================================
 * Jalon 4b : réimport d'un fichier Excel (le fichier téléchargé depuis l'app, modifié)
 * L'app compare le fichier à la version téléchargée (gardée dans le fichier lui-même) et envoie seulement ce que la
 * personne a changé. Chaque changement devient une proposition (même pour un administrateur : il voit tout avant
 * que ça s'écrive, puis « Tout valider (sauf conflits) »). Un réimport compte pour un seul envoi dans la limite du jour.
 * ===================================================================================== */

/** Plusieurs lignes d'un coup (beaucoup plus rapide que appendRow ligne par ligne). */
function ajouterLignes_(t, liste) {
  if (!liste.length) return;
  var rows = liste.map(function (o) {
    var row = []; for (var i = 0; i < t.largeur; i++) row.push('');
    for (var k in o) if (t.idx[k] != null) row[t.idx[k]] = o[k] instanceof Date ? o[k] : brut_(o[k]);
    return row;
  });
  t.f.getRange(t.f.getLastRow() + 1, 1, rows.length, t.largeur).setValues(rows);
  delete MEMO_['t:' + t.nom];
}
/**
 * corps : {fichier, telecharge (date du téléchargement), motif, seqColonne, changements: [
 *   {type: 'cellule', seq, colonne, champ, avant (texte téléchargé), texte (texte du fichier)},
 *   {type: 'ajout', seq, apres (séquence qui la précède dans le fichier), valeurs: {colonne: texte}},
 *   {type: 'suppression', seq, contenu: {colonne: texte téléchargé}} ]}
 */
function importer_(base, corps) {
  var ch = corps.changements || [];
  if (!ch.length) return refus_('INVALIDE', 'Aucun changement à envoyer.');
  if (ch.length > 1000) return refus_('INVALIDE', 'Trop de changements dans un seul fichier (1000 au plus).');
  var sc = norm_(corps.seqColonne);
  if (!sc) return refus_('INVALIDE', 'Colonne des numéros de séquence inconnue.');
  var motif = texteSaisi_(corps.motif).slice(0, 500), fichier = norm_(corps.fichier).slice(0, 150), telecharge = norm_(corps.telecharge).slice(0, 40);
  var admin = base.role === 'administrateur', ignores = [], rows = [], idImport = '';
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    var deja = 0;
    if (!admin) {
      var lim = limite_(); deja = envoisDuJour_(base.email);
      if (deja >= lim) return refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne. Réessaie demain ou demande à un administrateur.');
    }
    var g = grilleDep_();
    if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
    var h = enTete_(g.v, [sc]);
    if (h < 0) return refus_('CONFLIT', 'Colonne « ' + sc + ' » introuvable dans le dépouillement.');
    var cs = colonne_(g.v, h, sc); if (cs.err) return refus_('CONFLIT', cs.err);
    var s = table_(ONGLETS.soum, SOUM_COLS), pris = {};
    var id = function () { var x; do { x = nouvelId_(s); } while (pris[x]); pris[x] = true; return x; };
    idImport = 'I' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + ('00' + Math.floor(Math.random() * 46656).toString(36).toUpperCase()).slice(-3);
    var commun = function (type) { return { import: idImport, fichier: fichier, telecharge: telecharge, seqColonne: sc }; };
    var maintenant = new Date();
    ch.forEach(function (c) {
      var seq = norm_(c.seq);
      if (!seq) return;
      if (c.type === 'cellule') {
        var col = norm_(c.colonne).replace(/\s+/g, ' ');
        if (estTournage_(col)) { ignores.push('Séq. ' + seq + ' · ' + col + ' : la date de tournage vient des FDS'); return; }
        if (plier_(col) === plier_(sc)) return;
        if (colonne_(g.v, h, col).err) { ignores.push('Séq. ' + seq + ' · colonne « ' + col + ' » introuvable dans le dépouillement'); return; }
        var texte = texteSaisi_(c.texte), avant = norm_(c.avant);
        if (texte.length > MAX_TEXTE) { ignores.push('Séq. ' + seq + ' · ' + col + ' : texte trop long'); return; }
        if (norm_(texte) === avant) return;
        var l = ligneSeq_(g.v, h, cs.i, seq, 0);
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'cellule', SEQUENCE: seq, LIGNE: l.n || '', COLONNE: col, 'TEXTE ACTUEL': avant, 'NOUVEAU TEXTE': texte,
          MOTIF: motif, STATUT: STATUTS.attente, DONNEES: JSON.stringify(extend_(commun(), { champ: c.champ === 'contexte' ? 'contexte' : 'cellule' })) });
      } else if (c.type === 'ajout') {
        var vals = {}, src = c.valeurs || {};
        for (var k in src) { var tx = texteSaisi_(src[k]); if (norm_(tx) && !estTournage_(k) && tx.length <= MAX_TEXTE) vals[norm_(k).replace(/\s+/g, ' ')] = tx; }
        vals[sc.replace(/\s+/g, ' ')] = seq;
        var apres = norm_(c.apres), ap = apres ? ligneSeq_(g.v, h, cs.i, apres, 0) : { n: h + 1 };
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'ajout de séquence', SEQUENCE: seq, LIGNE: (ap.n || 0) + 1, COLONNE: '(ligne entière)',
          'TEXTE ACTUEL': apres ? 'Après la séquence ' + apres : 'En tête du dépouillement', 'NOUVEAU TEXTE': resumeLigne_(vals), MOTIF: motif, STATUT: STATUTS.attente,
          DONNEES: JSON.stringify(extend_(commun(), { apres: apres, apresLigne: ap.n || 0, valeurs: vals })) });
      } else if (c.type === 'suppression') {
        var contenu = {}, cc = c.contenu || {};
        for (var k2 in cc) contenu[norm_(k2).replace(/\s+/g, ' ')] = norm_(cc[k2]);
        var ls = ligneSeq_(g.v, h, cs.i, seq, 0);
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'suppression de séquence', SEQUENCE: seq, LIGNE: ls.n || '', COLONNE: '(ligne entière)',
          'TEXTE ACTUEL': resumeLigne_(contenu), 'NOUVEAU TEXTE': '(ligne supprimée)', MOTIF: motif, STATUT: STATUTS.attente,
          DONNEES: JSON.stringify(extend_(commun(), { contenu: contenu })) });
      }
    });
    if (!rows.length) return refus_('INCHANGE', 'Rien à proposer : ton fichier ne change rien par rapport à ta version téléchargée.', { ignores: ignores });
    ajouterLignes_(s, rows);
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);   // un réimport = un seul envoi
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'import', auteur: base.email, n: rows.length, fichier: fichier, motif: motif });
  return extend_(base, { fait: 'propose', import: idImport, n: rows.length, ignores: ignores, attente: enAttente_() });
}

/* =====================================================================================
 * Version 14 : import du tableau d'un autre membre (Excel ou Google Sheet, depuis l'ordinateur ou depuis Drive)
 * Décisions de Corentin (09/12 et 21/12/2026) :
 *   - la correspondance des colonnes (colonne du fichier → colonne du dépouillement) est faite à la main par un administrateur,
 *     sans devinette ; elle est mémorisée par membre (onglet CORRESPONDANCES) et reprise au prochain import du même membre ;
 *   - une colonne du fichier absente du dépouillement est signalée (jamais créée, jamais ignorée en silence) ;
 *   - aperçu avant import ; séquences déjà présentes : la différence est montrée, l'administrateur choisit garder ou remplacer ;
 *     séquences nouvelles : ajouter ou ignorer ; jamais d'écrasement silencieux ; une case vide du fichier ne vide jamais une case ;
 *   - un contributeur envoie son tableau tel quel (proposition « tableau à importer ») : l'administrateur relie les colonnes
 *     à la validation ;
 *   - un import s'annule en un clic depuis l'Historique (chaque écriture du JOURNAL porte le numéro de l'import).
 * ===================================================================================== */

var TYPE_TABLEAU = 'tableau à importer';
var CORRESP_COLS = ['MEMBRE', 'COLONNE DU FICHIER', 'COLONNE DU DEPOUILLEMENT', 'MODIFIE LE', 'PAR'];
var DOSSIER_IMPORTS = 'IMPORTS';
var MAX_IMPORT_LIGNES = 3000, MAX_IMPORT_COLONNES = 100, MAX_IMPORT_FICHIER = 10 * 1024 * 1024;

/** Lien ou identifiant Drive → identifiant. */
function idDrive_(t) {
  var m = /\/d\/([-\w]{20,})/.exec(String(t || '')) || /[?&]id=([-\w]{20,})/.exec(String(t || '')) || /^([-\w]{20,})$/.exec(String(t || '').trim());
  return m ? m[1] : '';
}
/** Grille propre : texte, lignes et colonnes vides de la fin retirées, taille bornée. */
function grillePropre_(g) {
  var out = (Array.isArray(g) ? g : []).slice(0, MAX_IMPORT_LIGNES + 10).map(function (r) {
    return (Array.isArray(r) ? r : []).slice(0, MAX_IMPORT_COLONNES).map(function (x) { return String(x == null ? '' : x).replace(/\r/g, '').slice(0, MAX_TEXTE); });
  });
  while (out.length && !out[out.length - 1].some(function (x) { return norm_(x); })) out.pop();
  return out;
}
/**
 * Lire un fichier du Drive pour l'importer (le compte propriétaire du script doit pouvoir l'ouvrir).
 * Google Sheet : {nom, type: 'sheet', onglets: [noms], onglet, grille} (texte affiché de l'onglet demandé, sinon le premier).
 * Excel / CSV / ODS : {nom, type: 'fichier', base64} (lu par l'app avec SheetJS, comme un fichier de l'ordinateur).
 */
function lireDrive_(base, corps) {
  var id = idDrive_(corps.lien);
  if (!id) return refus_('INVALIDE', 'Colle le lien du fichier Drive (Google Sheet ou Excel).');
  var f;
  try { f = DriveApp.getFileById(id); } catch (e) { return refus_('INTROUVABLE', 'Fichier introuvable, ou pas partagé avec le compte propriétaire du dépouillement.'); }
  if (f.isTrashed()) return refus_('INTROUVABLE', 'Ce fichier est dans la corbeille.');
  var type = f.getMimeType();
  if (type === MimeType.GOOGLE_SHEETS) {
    var ss = SpreadsheetApp.openById(id), onglets = ss.getSheets().map(function (x) { return x.getName(); });
    var fo = (corps.onglet && ss.getSheetByName(String(corps.onglet))) || ss.getSheets()[0];
    var v = fo.getDataRange().getDisplayValues();
    if (v.length > MAX_IMPORT_LIGNES + 10) return refus_('TROP_GROS', 'Onglet trop grand (' + MAX_IMPORT_LIGNES + ' lignes au plus).');
    return extend_(base, { nom: f.getName(), type: 'sheet', onglets: onglets, onglet: fo.getName(), grille: grillePropre_(v) });
  }
  var nom = f.getName();
  if (!/\.(xlsx|xlsm|xls|csv|ods)$/i.test(nom) && !/spreadsheet|excel|csv/i.test(type)) return refus_('INVALIDE', 'Ce fichier n’est ni un Google Sheet ni un tableau Excel.');
  if (f.getSize() > MAX_IMPORT_FICHIER) return refus_('TROP_GROS', 'Fichier trop volumineux (10 Mo au plus).');
  return extend_(base, { nom: nom, type: 'fichier', base64: Utilities.base64Encode(f.getBlob().getBytes()) });
}

/** Correspondances mémorisées : {membre: {COLONNE DU FICHIER pliée: colonne du dépouillement}} (onglet CORRESPONDANCES). */
function correspondances_() {
  var out = {};
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CORRESPONDANCES')) return out;
  var t = table_('CORRESPONDANCES', CORRESP_COLS), x = t.idx;
  for (var i = 1; i < t.aff.length; i++) {
    var m = norm_(t.aff[i][x.MEMBRE]).toLowerCase(), cf = plier_(t.aff[i][x['COLONNE DU FICHIER']]);
    if (!m || !cf) continue;
    (out[m] = out[m] || {})[cf] = norm_(t.aff[i][x['COLONNE DU DEPOUILLEMENT']]);
  }
  return out;
}
/** Mémorise la correspondance d'un membre (remplace ses lignes ; une colonne non reprise est notée « (non reprise) »). */
function memoriserCorrespondance_(base, membre, liste) {
  var t = table_('CORRESPONDANCES', CORRESP_COLS), x = t.idx, garder = [], m = norm_(membre).toLowerCase();
  for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][x.MEMBRE]).toLowerCase() !== m) garder.push(t.aff[i].slice(0, t.largeur));
  var maintenant = dateCourte_(new Date()), vus = {};
  liste.forEach(function (c) {
    var cf = norm_(c.fichier).replace(/\s+/g, ' ');
    if (!cf || vus[plier_(cf)]) return;
    vus[plier_(cf)] = 1;
    var row = []; for (var k = 0; k < t.largeur; k++) row.push('');
    row[x.MEMBRE] = texte_(m); row[x['COLONNE DU FICHIER']] = texte_(cf); row[x['COLONNE DU DEPOUILLEMENT']] = texte_(norm_(c.colonne) || '(non reprise)');
    row[x['MODIFIE LE']] = maintenant; row[x.PAR] = base.email;
    garder.push(row);
  });
  var f = t.f, n = Math.max(f.getLastRow() - 1, 0);
  if (n) f.getRange(2, 1, n, t.largeur).clearContent();
  if (garder.length) f.getRange(2, 1, garder.length, t.largeur).setValues(garder);
  delete MEMO_['t:CORRESPONDANCES'];
}

/** Dossier IMPORTS à côté du dépouillement (tableaux envoyés par les contributeurs, en attente d'un administrateur). */
function dossierImports_(creer) {
  var parents = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents();
  if (!parents.hasNext()) return null;
  var p = parents.next(), it = p.getFoldersByName(DOSSIER_IMPORTS);
  if (it.hasNext()) return it.next();
  return creer ? p.createFolder(DOSSIER_IMPORTS) : null;
}
/**
 * Un contributeur envoie son tableau tel quel : {fichier, onglet, titres (n° de la ligne des titres, 0 = première), grille}.
 * Le tableau est gardé dans le dossier IMPORTS ; une proposition « tableau à importer » attend un administrateur.
 */
function envoyerTableau_(base, corps) {
  var g = grillePropre_(corps.grille), titres = Number(corps.titres) || 0;
  if (g.length < 2) return refus_('INVALIDE', 'Le tableau est vide.');
  if (g.length > MAX_IMPORT_LIGNES + 10) return refus_('TROP_GROS', 'Tableau trop grand (' + MAX_IMPORT_LIGNES + ' lignes au plus).');
  if (titres < 0 || titres >= g.length) return refus_('INVALIDE', 'Ligne des titres introuvable.');
  var fichier = norm_(corps.fichier).slice(0, 150) || 'tableau', onglet = norm_(corps.onglet).slice(0, 100);
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  var id;
  try {
    var deja = envoisDuJour_(base.email), lim = limite_();
    if (deja >= lim) return refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne. Réessaie demain ou demande à un administrateur.');
    var s = table_(ONGLETS.soum, SOUM_COLS);
    id = nouvelId_(s);
    var d = dossierImports_(true);
    var nomJson = 'tableau-' + id + '.json';
    var fj = d.createFile(nomJson, JSON.stringify({ fichier: fichier, onglet: onglet, titres: titres, grille: g, email: base.email }), MimeType.PLAIN_TEXT);
    var cols = (g[titres] || []).filter(function (x) { return norm_(x); }).length, lignes = g.length - titres - 1;
    ajouterLigne_(s, { ID: id, DATE: new Date(), EMAIL: base.email, TYPE: TYPE_TABLEAU, SEQUENCE: '', LIGNE: '', COLONNE: '(tableau)',
      'TEXTE ACTUEL': '', 'NOUVEAU TEXTE': fichier + (onglet ? ' › ' + onglet : '') + ' · ' + lignes + ' ligne' + (lignes > 1 ? 's' : '') + ' · ' + cols + ' colonne' + (cols > 1 ? 's' : ''),
      MOTIF: '', STATUT: STATUTS.attente, DONNEES: JSON.stringify({ fichierId: fj.getId(), fichier: fichier, onglet: onglet, lignes: lignes, colonnes: cols }) });
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'tableau', auteur: base.email, admins: true, texte: fichier });
  return extend_(base, { fait: 'propose', id: id, attente: enAttente_() });
}
/** Pour l'administrateur : le tableau d'une proposition « tableau à importer » et la correspondance mémorisée de son auteur. */
function tableauImport_(base, corps) {
  var t = trouverProposition_(corps.id);
  if (!t || t.p.type !== TYPE_TABLEAU) return refus_('INTROUVABLE', 'Tableau introuvable.');
  if (t.p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Ce tableau est déjà ' + t.p.statut + '.');
  var j;
  try { j = JSON.parse(DriveApp.getFileById(t.p.donnees.fichierId).getBlob().getDataAsString('UTF-8')); }
  catch (e) { return refus_('INTROUVABLE', 'Le fichier du tableau n’est plus dans le dossier IMPORTS.'); }
  return extend_(base, { id: t.p.id, membre: t.p.email, fichier: j.fichier, onglet: j.onglet, titres: j.titres, grille: j.grille,
    correspondance: correspondances_()[t.p.email] || {} });
}
/**
 * Import par un administrateur (son propre fichier, ou le tableau d'un contributeur : soumission = id de la proposition).
 * corps : {fichier, membre, soumission, seqColonne, correspondance: [{fichier, colonne}], signalees: [titres absents du dépouillement],
 *   changements: [{type: 'cellule', seq, colonne, avant, texte}, {type: 'ajout', seq, apres, valeurs: {colonne: texte}}]}
 * Chaque cellule est réécrite seulement si elle contient toujours le texte vu dans l'aperçu (sinon : conflit, rien n'est écrit pour elle).
 */
function importerTableau_(base, corps) {
  var ch = corps.changements || [], membre = norm_(corps.membre).toLowerCase().slice(0, 200), sc = norm_(corps.seqColonne);
  if (!membre) return refus_('INVALIDE', 'Indique de qui vient le tableau.');
  if (!sc) return refus_('INVALIDE', 'Colonne des numéros de séquence inconnue.');
  if (ch.length > 5000) return refus_('INVALIDE', 'Trop de changements dans un seul import (5000 au plus).');
  var fichier = norm_(corps.fichier).slice(0, 150), idImport = '', ecrits = 0, conflits = [], ajoutees = 0;
  var verrou = LockService.getScriptLock();
  verrou.waitLock(28000);
  try {
    var soum = null;
    if (corps.soumission) {
      soum = trouverProposition_(corps.soumission);
      if (!soum || soum.p.type !== TYPE_TABLEAU) return refus_('INTROUVABLE', 'Tableau introuvable.');
      if (soum.p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Ce tableau est déjà ' + soum.p.statut + '.');
    }
    memoriserCorrespondance_(base, membre, corps.correspondance || []);
    idImport = 'I' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + ('00' + Math.floor(Math.random() * 46656).toString(36).toUpperCase()).slice(-3);
    MEMO_.importEnCours = idImport;
    // 1. séquences ajoutées, dans l'ordre du fichier (chacune sous la séquence qui la précède dans le fichier, sinon en bas).
    // Version 15 : placées d'abord dans la grille gardée en mémoire, puis écrites par blocs (une insertion et une écriture par
    // bloc de lignes qui se suivent), sans relire le dépouillement ni attendre Google après chaque séquence.
    var g = grilleDep_(), journal = [], maintenant = new Date(), debut = Date.now();
    if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
    var h = enTete_(g.v, [sc]);
    if (h < 0) return refus_('CONFLIT', 'Colonne « ' + sc + ' » introuvable dans le dépouillement.');
    var cs = colonne_(g.v, h, sc); if (cs.err) return refus_('CONFLIT', cs.err);
    var largeur = Math.max(g.v[h].length, 1), nouvelles = [];
    ch.filter(function (c) { return c.type === 'ajout'; }).forEach(function (c) {
      var seq = norm_(c.seq);
      if (!seq) return;
      if (existeSeq_(g.v, h, cs.i, seq)) { conflits.push('Séq. ' + seq + ' : déjà dans le dépouillement, pas ajoutée.'); return; }
      var vals = {}, src = c.valeurs || {};
      for (var k in src) {
        var col = norm_(k).replace(/\s+/g, ' '), tx = texteSaisi_(src[k]);
        if (!norm_(tx) || estTournage_(col) || tx.length > MAX_TEXTE) continue;
        if (colonne_(g.v, h, col).err) continue;
        vals[col] = tx;
      }
      vals[sc.replace(/\s+/g, ' ')] = seq;
      var ap = norm_(c.apres) ? ligneSeq_(g.v, h, cs.i, c.apres, 0) : { err: 'en bas' };
      var n = ap.err ? g.v.length : ap.n;   // n = ligne du dépouillement sous laquelle elle va
      var row = [];
      for (var i = 0; i < largeur; i++) row.push('');
      g.v[h].forEach(function (nom, i) { var kk = norm_(nom).replace(/\s+/g, ' '); if (kk && vals[kk] != null) row[i] = brut_(vals[kk]); });
      var affichee = row.map(function (x) { return String(x).charAt(0) === "'" ? String(x).slice(1) : String(x); });
      var marque = { seq: seq, vals: vals, row: row };
      affichee.__nouvelle = marque;
      g.v.splice(n, 0, affichee);
      nouvelles.push(marque);
    });
    if (nouvelles.length) {
      // lignes finales des séquences ajoutées, puis blocs de lignes consécutives (écrits de haut en bas)
      var finales = [];
      for (var r = 0; r < g.v.length; r++) if (g.v[r].__nouvelle) { g.v[r].__nouvelle.ligne = r + 1; finales.push(g.v[r].__nouvelle); delete g.v[r].__nouvelle; }
      var blocs = [];
      finales.forEach(function (m) {
        var dernier = blocs[blocs.length - 1];
        if (dernier && dernier.debut + dernier.lignes.length === m.ligne) dernier.lignes.push(m); else blocs.push({ debut: m.ligne, lignes: [m] });
      });
      blocs.forEach(function (b) {
        g.f.insertRowsAfter(b.debut - 1, b.lignes.length);
        var plage = g.f.getRange(b.debut, 1, b.lignes.length, largeur);
        plage.setValues(b.lignes.map(function (m) { return m.row; }));
        plage.setBackground(null);       // pas de couleur devinée : l'administrateur colore les lignes dans le dépouillement
      });
      finales.forEach(function (m) {
        journal.push({ DATE: maintenant, EMAIL: base.email, ACTION: 'séquence ajoutée', ONGLET: ONGLETS.dep, LIGNE: m.ligne, COLONNE: '(ligne entière)',
          AVANT: '', APRES: resumeLigne_(m.vals), SOUMISSION: soum ? soum.p.id : '', 'TEXTE PROPOSE': '', SEQUENCE: m.seq, IMPORT: idImport,
          DONNEES: JSON.stringify({ valeurs: m.vals }) });
        ajoutees++; ecrits++;
      });
    }
    // 2. cellules (même grille, tenue à jour en mémoire ; les cases d'une même ligne qui se touchent sont écrites ensemble)
    var g2 = g, h2 = h, cs2 = cs, aEcrire = [], restees = 0;
    ch.filter(function (c) { return c.type === 'cellule'; }).forEach(function (c) {
      if (Date.now() - debut > TEMPS_IMPORT_MS) { restees++; return; }
      var seq = norm_(c.seq), col = norm_(c.colonne).replace(/\s+/g, ' ');
      if (!seq || !col) return;
      if (estTournage_(col)) { conflits.push('Séq. ' + seq + ' · ' + col + ' : la date de tournage vient des FDS.'); return; }
      if (plier_(col) === plier_(sc)) return;
      var cc = colonne_(g2.v, h2, col); if (cc.err) { conflits.push('Séq. ' + seq + ' · ' + cc.err); return; }
      var l = ligneSeq_(g2.v, h2, cs2.i, seq, 0); if (l.err) { conflits.push('Séq. ' + seq + ' · ' + l.err); return; }
      var actuel = norm_(g2.v[l.n - 1][cc.i]), texte = texteSaisi_(c.texte);
      if (!norm_(texte) || texte.length > MAX_TEXTE) return;   // une case vide du fichier ne vide jamais une case
      if (actuel !== norm_(c.avant)) { conflits.push('Séq. ' + seq + ' · ' + col + ' : la case a changé depuis l’aperçu, rien n’est écrit.'); return; }
      if (norm_(texte) === actuel) return;
      aEcrire.push({ n: l.n, c: cc.i, v: brut_(texte) });
      g2.v[l.n - 1][cc.i] = texte;
      journal.push({ DATE: maintenant, EMAIL: base.email, ACTION: 'import', ONGLET: ONGLETS.dep, LIGNE: l.n, COLONNE: col, AVANT: actuel, APRES: texte,
        SOUMISSION: soum ? soum.p.id : '', SEQUENCE: seq, IMPORT: idImport, DONNEES: JSON.stringify({ membre: membre, fichier: fichier }) });
      ecrits++;
    });
    ecrireCases_(g2.f, aEcrire);
    if (restees) conflits.push(restees + ' case' + (restees > 1 ? 's' : '') + ' pas écrite' + (restees > 1 ? 's' : '') + ' : import trop long pour Google (6 min). Relance l’aperçu et importe le reste.');
    if (journal.length) ajouterLignes_(table_(ONGLETS.journal, JOURNAL_COLS), journal);
    depChange_();
    if (soum) majProposition_(soum.s, soum.i, { STATUT: ecrits ? STATUTS.validee : STATUTS.refusee, 'DECIDE PAR': base.email, 'DECIDE LE': new Date(),
      'TEXTE ECRIT': ecrits + ' écriture' + (ecrits > 1 ? 's' : '') + ' · import ' + idImport });
    SpreadsheetApp.flush();
  } finally { MEMO_.importEnCours = ''; verrou.releaseLock(); }
  if (ecrits) evenement_({ type: 'importTableau', auteur: base.email, cible: EMAIL_RE.test(membre) ? membre : '', n: ecrits, texte: fichier, membre: membre });
  return extend_(base, { fait: 'importe', import: idImport, ecrits: ecrits, ajoutees: ajoutees, conflits: conflits, attente: enAttente_() });
}
/** Temps laissé à un import ou à son annulation avant de s'arrêter proprement (Google coupe à 6 minutes). */
var TEMPS_IMPORT_MS = 270000;
/** Écrit des cases [{n (ligne), c (index de colonne), v}] : les cases voisines d'une même ligne partent en une seule écriture. */
function ecrireCases_(f, cases) {
  var tri = cases.slice().sort(function (a, b) { return a.n - b.n || a.c - b.c; }), i = 0;
  while (i < tri.length) {
    var j = i;
    while (j + 1 < tri.length && tri[j + 1].n === tri[i].n && tri[j + 1].c === tri[j].c + 1) j++;
    var vals = tri.slice(i, j + 1).map(function (x) { return x.v; });
    if (vals.length === 1) f.getRange(tri[i].n, tri[i].c + 1).setValue(vals[0]);
    else f.getRange(tri[i].n, tri[i].c + 1, 1, vals.length).setValues([vals]);
    i = j + 1;
  }
}
/**
 * Annuler tout un import (numéro I…) : chaque écriture est défaite, de la plus récente à la plus ancienne, si la case (ou la séquence
 * ajoutée) n'a pas changé depuis ; sinon elle est laissée et signalée. Marche aussi pour un réimport d'Excel validé.
 */
function annulerImport_(base, corps) {
  var id = norm_(corps.import), defaits = 0, laisses = [];
  if (!/^I[0-9A-Z]+$/.test(id)) return refus_('INVALIDE', 'Numéro d’import inconnu.');
  var verrou = LockService.getScriptLock();
  verrou.waitLock(28000);
  try {
    var j = table_(ONGLETS.journal, JOURNAL_COLS), x = j.idx, annulees = {}, lignes = [];
    if (x.IMPORT == null) return refus_('INTROUVABLE', 'Aucune écriture de cet import dans le journal.');
    for (var i = 1; i < j.aff.length; i++) if (norm_(j.aff[i][x.ACTION]) === 'annulation') annulees[norm_(j.aff[i][x.SOUMISSION]).replace(/^J/, '')] = 1;
    for (var k = j.aff.length - 1; k >= 1; k--) {
      var a = j.aff[k];
      if (norm_(a[x.IMPORT]) !== id || norm_(a[x.ONGLET]) !== ONGLETS.dep || annulees[String(k + 1)]) continue;
      lignes.push({ n: k + 1, action: norm_(a[x.ACTION]), ligne: norm_(a[x.LIGNE]), colonne: norm_(a[x.COLONNE]), avant: norm_(a[x.AVANT]), apres: norm_(a[x.APRES]), seq: norm_(a[x.SEQUENCE]) });
    }
    if (!lignes.length) return refus_('INTROUVABLE', 'Rien à annuler : cet import est déjà annulé (ou n’a rien écrit).');
    // version 15 : tout est vérifié sur la grille gardée en mémoire, puis écrit en une fois (cases, puis lignes retirées de bas en haut)
    var g = grilleDep_(), sc = norm_(corps.seqColonne), debut = Date.now(), maintenant = new Date();
    if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
    var h = enTete_(g.v, [sc]);
    var cs = h < 0 ? { err: 'Colonne « ' + sc + ' » introuvable.' } : colonne_(g.v, h, sc);
    if (cs.err) return refus_('CONFLIT', cs.err);
    var cases = [], retirer = [], journal = [], restees = 0, laisse = function (e, m) {
      laisses.push('Séq. ' + e.seq + (e.colonne && e.colonne.charAt(0) !== '(' ? ' · ' + e.colonne : '') + ' : ' + m);
    };
    lignes.forEach(function (e) {
      if (Date.now() - debut > TEMPS_IMPORT_MS) { restees++; return; }
      if (e.action === 'séquence supprimée') return laisse(e, 'séquence supprimée : à annuler ligne par ligne dans l’Historique');
      var l = ligneSeq_(g.v, h, cs.i, e.seq, e.ligne);
      if (l.err) return laisse(e, l.err);
      if (e.action === 'séquence ajoutée') {
        var actuel = resumeLigne_(ligneTexte_(g, h, l.n));
        if (resumeTrie_(actuel) !== resumeTrie_(e.apres)) return laisse(e, 'modifiée depuis son ajout');
        retirer.push({ ligne: l.n, marque: g.v[l.n - 1] });
        g.v[l.n - 1].__retiree = true;
        journal.push({ e: e, AVANT: actuel, APRES: '(séquence retirée)', COLONNE: '(ligne entière)' });
      } else {
        var cc = colonne_(g.v, h, e.colonne);
        if (cc.err) return laisse(e, cc.err);
        var avant = norm_(g.v[l.n - 1][cc.i]);
        if (avant !== e.apres) return laisse(e, 'a changé depuis');
        cases.push({ n: l.n, c: cc.i, v: brut_(e.avant) });
        g.v[l.n - 1][cc.i] = e.avant;
        journal.push({ e: e, AVANT: avant, APRES: e.avant, COLONNE: e.colonne, ligneCase: l.n });
      }
      defaits++;
    });
    ecrireCases_(g.f, cases);
    // lignes retirées : de bas en haut, par blocs de lignes qui se suivent
    var nums = retirer.map(function (x) { return x.ligne; }).sort(function (a, b) { return b - a; }), i = 0;
    while (i < nums.length) {
      var j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] - 1) j++;
      g.f.deleteRows(nums[j], i === j ? 1 : j - i + 1);
      i = j + 1;
    }
    depChange_();
    if (restees) laisses.push(restees + ' écriture' + (restees > 1 ? 's' : '') + ' pas encore défaite' + (restees > 1 ? 's' : '') + ' : annulation trop longue pour Google (6 min). Relance « Annuler l’import » pour finir.');
    if (journal.length) ajouterLignes_(table_(ONGLETS.journal, JOURNAL_COLS), journal.map(function (x) {
      return { DATE: maintenant, EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: x.ligneCase || x.e.ligne, COLONNE: x.COLONNE,
        AVANT: x.AVANT, APRES: x.APRES, SOUMISSION: 'J' + x.e.n, SEQUENCE: x.e.seq };
    }));
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'importAnnule', defaits: defaits, laisses: laisses }, lireJournal_()));
}

/* ---------- pour les e-mails : nom du décor d'une ligne ---------- */

function colDecor_(tete) {
  for (var i = 0; i < tete.length; i++) if (plier_(tete[i]) === 'DECOR') return i;
  return -1;
}
function decorDeLigne_(g, h, n) {
  try { var i = colDecor_(g.v[h]); return i >= 0 ? norm_(g.v[n - 1][i]) : ''; } catch (e) { return ''; }
}
function decorDeTexte_(o) {
  for (var k in o) if (plier_(k) === 'DECOR') return norm_(o[k]);
  return '';
}
function decorDeSeq_(seq) {
  try {
    var g = grilleDep_(); if (!g) return '';
    var h = enTete_(g.v, ['DECOR']); if (h < 0) return '';
    var iSeq = -1;
    g.v[h].forEach(function (x, i) { if (iSeq < 0 && /^SEQ/.test(plier_(x))) iSeq = i; });
    if (iSeq < 0) return '';
    for (var r = h + 1; r < g.v.length; r++) if (norm_(g.v[r][iSeq]) === norm_(seq)) return decorDeLigne_(g, h, r + 1);
  } catch (e) {}
  return '';
}

/* =====================================================================================
 * Jalon 4b : fiches d'intervention (dossier FICHES INTERVENTION à côté du Sheet, un PDF par décor nommé « LIEU - DÉCOR.pdf »)
 * Le script liste les PDF ; l'app associe chaque décor au fichier de même nom (majuscules, accents, espaces ignorés).
 * ===================================================================================== */

function dossierFiches_() {
  var p = parametre_('DOSSIER FICHES INTERVENTION');
  if (p) {
    var m = /[-\w]{20,}/.exec(p.replace(/^.*folders\//, ''));
    if (m) { try { return DriveApp.getFolderById(m[0]); } catch (e) { return null; } }
  }
  var parents = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents();
  while (parents.hasNext()) {
    var it = parents.next().getFoldersByName(DOSSIER_FICHES);
    if (it.hasNext()) return it.next();
  }
  return null;
}
function listeFiches_(force) {
  var cache = CacheService.getScriptCache(), cle = 'liste_fiches_' + plier_(parametre_('DOSSIER FICHES INTERVENTION')).slice(0, 120);
  if (!force) { var c = cache.get(cle); if (c) { try { return JSON.parse(c); } catch (e) {} } }
  var d;
  try { d = dossierFiches_(); } catch (e) { d = null; }
  var out = { dossier: !!d, nom: d ? d.getName() : '', fichiers: [] };
  if (d) {
    var it = d.getFiles();
    while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === MimeType.PDF) out.fichiers.push({ id: f.getId(), nom: f.getName() }); }
    out.fichiers.sort(function (a, b) { return a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0; });
    try { cache.put(cle, JSON.stringify(out), CACHE_LISTES); } catch (e) {}
  }
  return out;
}
function ficheInterventionPdf_(id) {
  var d = dossierFiches_();
  if (!d || !id) return refus_('INTROUVABLE', 'Dossier FICHES INTERVENTION introuvable.');
  var f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return refus_('INTROUVABLE', 'Fiche introuvable.'); }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  if (!dedans || f.isTrashed() || f.getMimeType() !== MimeType.PDF) return refus_('INTROUVABLE', 'Cette fiche n’est pas dans le dossier FICHES INTERVENTION.');
  if (f.getSize() > MAX_PDF) return refus_('TROP_GROS', 'PDF trop volumineux.');
  return { id: id, nom: f.getName(), base64: Utilities.base64Encode(f.getBlob().getBytes()) };
}

/** À exécuter une fois depuis l'éditeur : installe (ou réinstalle) le récap (vérifié chaque heure : chacun choisit la sienne), la photo de 3 h et les alertes. */
function installerAutomatismes() {
  MEMO_ = {};
  var noms = ['recapQuotidien', 'photoQuotidienne', 'envoyerAlertes'];
  ScriptApp.getProjectTriggers().forEach(function (t) { if (noms.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('photoQuotidienne').timeBased().everyDays(1).atHour(3).create();
  ScriptApp.newTrigger('recapQuotidien').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('envoyerAlertes').timeBased().everyMinutes(5).create();
  PropertiesService.getScriptProperties().setProperty('ALERTES_DIFFEREES', '1');
  PropertiesService.getScriptProperties().setProperty('RECAP_HORAIRE', '1');
  Logger.log('Automatismes installés : alertes e-mail groupées (vérifiées toutes les 5 min, envoi 10 min après le dernier événement, au plus tard 30 min après le premier), photo du dépouillement vers 3 h, récap e-mail vérifié chaque heure, envoyé à l’heure choisie par chacun (8 h par défaut ; fuseau du script : ' + Session.getScriptTimeZone() + ').');
  Logger.log('Première photo : ' + JSON.stringify(prendrePhoto_(false)));
}

/**
 * Un onglet tel qu'affiché : valeurs = texte affiché (dates, nombres comme dans le Sheet),
 * fonds = couleurs de fond autres que le blanc, {"ligne:colonne": "#rrggbb"} (0 = première ligne) ;
 * fusions (s'il y en a) = cellules fusionnées, ["ligne:colonne:lignes:colonnes"].
 */
function lireOnglet_(nom, avecFonds) {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom);
  if (!f) return { onglet: nom, absent: true, valeurs: [], fonds: {} };
  var plage = f.getDataRange();
  var valeurs = plage.getDisplayValues();
  // retire les lignes vides en fin d'onglet (mise en forme sans texte)
  while (valeurs.length && valeurs[valeurs.length - 1].join('') === '') valeurs.pop();
  var fonds = {}, fusions = [];
  if (avecFonds && valeurs.length) {
    // retours du 07/12/2026 : cellules fusionnées, reprises dans l'export Excel (« ligne:colonne:lignes:colonnes », 0 = première)
    try {
      f.getRange(1, 1, valeurs.length, valeurs[0].length).getMergedRanges().forEach(function (m) {
        fusions.push((m.getRow() - 1) + ':' + (m.getColumn() - 1) + ':' + m.getNumRows() + ':' + m.getNumColumns());
      });
    } catch (e) {}
    var bg = f.getRange(1, 1, valeurs.length, valeurs[0].length).getBackgrounds();
    for (var r = 0; r < bg.length; r++) for (var c = 0; c < bg[r].length; c++) {
      var h = String(bg[r][c] || '').toLowerCase();
      if (h && h !== '#ffffff' && h !== 'white') fonds[r + ':' + c] = h;
    }
  }
  var out = { onglet: nom, valeurs: valeurs, fonds: fonds };
  if (fusions.length) out.fusions = fusions;
  return out;
}

/** Tout ce qu'il faut à l'app, avec une empreinte : si l'app a déjà cette version, rien n'est renvoyé. */
function projet_(connu) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var donnees = {
    sheet: { nom: ss.getName(), fuseau: ss.getSpreadsheetTimeZone() },
    dep: lireOnglet_(ONGLETS.dep, true),
    parametres: lireOnglet_(ONGLETS.params, false).valeurs,
    decors: lireOnglet_(ONGLETS.decors, false).valeurs,
    questions: lireOnglet_(ONGLETS.questions, false).valeurs,
    scenarios: listerScenarios_(ss),
    fiches: listeFiches_(false),
    drive: dossiersDrive_(false)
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
  var v = MEMO_.params || (MEMO_.params = lireOnglet_(ONGLETS.params, false).valeurs);
  var cle = plier_(nom);
  for (var i = 1; i < v.length; i++) if (plier_(v[i][0]) === cle) return String(v[i][1] || '').trim();
  return '';
}
function plier_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().toUpperCase();
}

/* ---------- version 14 : dossiers du projet dans Drive (bouton « Drive ») ---------- */

/** Dossier du projet : PARAMETRES › DOSSIER PROJET (lien ou identifiant), sinon le dossier qui contient le dépouillement. */
function dossierProjet_() {
  var p = parametre_('DOSSIER PROJET');
  if (p) {
    var m = /[-\w]{20,}/.exec(p.replace(/^.*folders\//, ''));
    if (m) { try { return DriveApp.getFolderById(m[0]); } catch (e) { return null; } }
    return null;
  }
  var parents = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents();
  return parents.hasNext() ? parents.next() : null;
}
/**
 * Les dossiers de premier niveau du dossier du projet (pas les sous-dossiers), triés par nom, avec leur lien Drive.
 * Gardé 5 minutes dans le cache du script. {dossier: {nom, url} | null, dossiers: [{nom, url}]}
 */
function dossiersDrive_(force) {
  var cache = CacheService.getScriptCache(), cle = 'dossiers_projet_' + plier_(parametre_('DOSSIER PROJET')).slice(0, 120);
  if (!force) { var c = cache.get(cle); if (c) { try { return JSON.parse(c); } catch (e) {} } }
  var out = { dossier: null, dossiers: [] };
  try {
    var d = dossierProjet_();
    if (d) {
      out.dossier = { nom: d.getName(), url: d.getUrl() };
      var it = d.getFolders();
      while (it.hasNext() && out.dossiers.length < 100) {
        var f = it.next();
        if (f.isTrashed()) continue;
        out.dossiers.push({ nom: f.getName(), url: f.getUrl() });
      }
      out.dossiers.sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr', { numeric: true, sensitivity: 'base' }); });
    }
  } catch (e) { out.erreur = String(e && e.message || e); }
  try { cache.put(cle, JSON.stringify(out), CACHE_LISTES); } catch (e) {}
  return out;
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
/** Liste des scénarios gardée 5 minutes dans le cache du script (la lecture du Drive est lente). */
var CACHE_LISTES = 300;
function listerScenarios_(ss) {
  var cache = CacheService.getScriptCache(), cle = 'liste_scenarios_' + plier_(parametre_('DOSSIER SCENARIOS')).slice(0, 120);
  var c = cache.get(cle);
  if (c) { try { return JSON.parse(c); } catch (e) {} }
  var out = listerScenariosDrive_(ss);
  if (out.dossier) try { cache.put(cle, JSON.stringify(out), CACHE_LISTES); } catch (e) {}   // dossier absent : on relira
  return out;
}
function oublierListes_() {
  var cache = CacheService.getScriptCache();
  cache.remove('liste_scenarios_' + plier_(parametre_('DOSSIER SCENARIOS')).slice(0, 120));
  cache.remove('liste_photos');
  cache.remove('dossiers_projet_' + plier_(parametre_('DOSSIER PROJET')).slice(0, 120));
}
function listerScenariosDrive_(ss) {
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
    oublierListes_();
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
  MEMO_ = {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) { Logger.log("ERREUR : ce script n'est attaché à aucun Sheet. Ouvre le Sheet, puis Extensions > Apps Script."); return; }
  oublierListes_();   // diagnostic : relire le Drive, pas le cache
  Logger.log('Script ' + VERSION + ' · Sheet attaché : ' + ss.getName());
  Logger.log('Onglets : ' + ss.getSheets().map(function (f) { return '[' + f.getName() + ']'; }).join(' '));
  for (var k in ONGLETS) if (!ss.getSheetByName(ONGLETS[k])) Logger.log(['questions', 'remarques', 'soum', 'journal'].indexOf(k) >= 0
    ? 'Onglet ' + ONGLETS[k] + ' absent : il sera créé par le script à la première utilisation.' : 'ATTENTION : aucun onglet nommé exactement ' + ONGLETS[k]);
  var fds = listeFds_(true);
  Logger.log('FDS : ' + (fds.dossier ? fds.files.length + ' PDF dans le dossier ' + fds.nom : 'dossier FDS absent à côté du Sheet (créé au premier dépôt depuis l’app, ou crée-le toi-même)'));
  var p = projet_('');
  Logger.log('DEPOUILLEMENT : ' + Math.max(0, p.dep.valeurs.length - 1) + ' lignes sous l\'en-tête, ' + Object.keys(p.dep.fonds).length + ' cellules colorées');
  Logger.log('Colonnes : ' + (p.dep.valeurs[0] || []).join(' | '));
  Logger.log('PARAMETRES : ' + p.parametres.slice(1).filter(function (l) { return l[0]; }).map(function (l) { return l[0] + ' = ' + l[1]; }).join(' ; '));
  Logger.log('Scénarios : ' + (p.scenarios.dossier ? p.scenarios.fichiers.length + ' PDF dans ' + p.scenarios.nom + ' : ' +
    p.scenarios.fichiers.map(function (f) { return f.nom + (f.lus.length ? ' (déjà lu)' : ''); }).join(', ') : 'dossier SCENARIOS introuvable à côté du dépouillement'));
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  Logger.log('Rôle de ' + me + ' (propriétaire) : ' + roleDe_(me) + (roleDe_(me) === 'administrateur' ? '' : '  ATTENTION : le propriétaire doit être administrateur dans UTILISATEURS'));
  var pers = lirePersonnes_();
  Logger.log('UTILISATEURS : ' + pers.length + ' personnes, dont ' + pers.filter(function (x) { return x.role === 'administrateur'; }).length + ' administrateur(s)' +
    (pers.some(function (x) { return !x.role; }) ? ' ; rôle illisible pour : ' + pers.filter(function (x) { return !x.role; }).map(function (x) { return x.email + ' (« ' + x.roleEcrit + ' »)'; }).join(', ') : ''));
  table_(ONGLETS.soum, SOUM_COLS); table_(ONGLETS.journal, JOURNAL_COLS);
  Logger.log('SOUMISSIONS et JOURNAL : colonnes vérifiées (' + SOUM_COLS.length + ' et ' + JOURNAL_COLS.length + ') ; ' + enAttente_().length + ' proposition(s) en attente');
  Logger.log('Limite d’envois : ' + limite_() + ' par jour et par personne (PARAMETRES › LIMITE ENVOIS PAR JOUR)');
  var ph = listerPhotos_();
  Logger.log('Photos du dépouillement (dossier VERSIONS) : ' + (ph.length ? ph.length + ', dernière ' + ph[0].date : 'aucune pour l’instant'));
  var auto = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  Logger.log(auto.indexOf('recapQuotidien') >= 0 && auto.indexOf('photoQuotidienne') >= 0 && auto.indexOf('envoyerAlertes') >= 0 ? 'Automatismes : installés' : 'ATTENTION : automatismes pas installés : exécute installerAutomatismes (une fois)');
  if (auto.indexOf('recapQuotidien') >= 0 && PropertiesService.getScriptProperties().getProperty('RECAP_HORAIRE') !== '1') Logger.log('ATTENTION (version 14) : le récap part encore à 8 h pour tout le monde : relance installerAutomatismes pour que chacun reçoive le sien à son heure.');
  var lect = pers.filter(function (x) { return plier_(x.roleEcrit) === 'LECTEUR'; });
  if (lect.length) Logger.log('ATTENTION (version 14) : le rôle lecteur n’existe plus. Sans accès tant que leur rôle n’est pas changé (contributeur ou administrateur) : ' + lect.map(function (x) { return x.email; }).join(', '));
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  Logger.log('Accès à Google pour vérifier les jetons : OK');
  Logger.log('E-mails : ' + quota_() + ' envois possibles encore aujourd’hui (quota Google) ; ' + mailsPerdus_() + ' e-mail(s) non envoyé(s) aujourd’hui faute de quota');
  if (parametre_('ALERTE A CHAQUE PROPOSITION')) Logger.log('PARAMETRES › ALERTE A CHAQUE PROPOSITION n’est plus utilisé : chacun choisit ses e-mails dans l’app (onglet Projet › Mes e-mails). Tu peux supprimer cette ligne.');
  if (!parametre_('ADRESSE APP')) Logger.log('ATTENTION : PARAMETRES › ADRESSE APP vide : les e-mails n’auront pas de lien vers l’app.');
  var dr = dossiersDrive_(true);
  Logger.log('Bouton Drive : ' + (dr.dossier ? dr.dossiers.length + ' dossier(s) dans « ' + dr.dossier.nom + ' » : ' + dr.dossiers.map(function (x) { return x.nom; }).join(', ') : 'dossier du projet introuvable' + (parametre_('DOSSIER PROJET') ? ' (vérifie PARAMETRES › DOSSIER PROJET)' : '')));
  var fi = listeFiches_(true);
  Logger.log('Fiches d’intervention : ' + (fi.dossier ? fi.fichiers.length + ' PDF dans le dossier ' + fi.nom : 'dossier FICHES INTERVENTION absent à côté du Sheet (crée-le et mets-y un PDF par décor, nommé « LIEU - DÉCOR.pdf »)'));
  Logger.log('Demandes d’accès en attente : ' + demandesEnAttente_().length);
  Logger.log('Empreinte de la version actuelle : ' + p.empreinte);
}
