/**
 * Dépouillement déco · Version 26 : chaque notification est notée (onglet ENVOIS) et confirmée par l'appareil ; sans confirmation, un e-mail part.
 * Version 25 : e-mails refaits (à valider, changements par décor, récap de 7 h), chef déco, notifications.
 * Version 23 : notes et photos de repérage, rangées sur les pages décors et dans les cases ; dossiers réglés depuis l'app ;
 * tableau de consultation pour l'équipe, tenu à jour.
 * Version 19 : un tableau peut remplacer tout le dépouillement et revenir en un clic ; des séquences changent de
 * numéro, avec leurs questions et leurs propositions ; numéros de version tapés par un administrateur.
 * Version 18 : import noté avant d'être écrit, historique complet, annulations par nom de colonne, textes jamais convertis par Google,
 * plan de travail (PDT), colonnes créées à l'import, copie complète du Sheet chaque semaine.
 * Depuis la version 14 : deux rôles (administrateur, contributeur), dossiers du projet dans Drive, heure du récap et décors suivis,
 * import du tableau d'un autre membre. Jalon 4b : e-mails, demandes d'accès, réimport Excel, fiches d'intervention, annulations ;
 * jalon 4 : mode Modifier, questions, fiches décors, FDS, informations du projet ; jalon 3 : propositions ; jalon 2 : rôles.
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
 *     modification d'un administrateur, ajout / suppression de séquence validé, import, colonne créée à l'import, tableau
 *     qui remplace tout, numéros de séquence corrigés).
 *     La DATE TOURNAGE ne s'écrit jamais depuis l'app (elle vient des FDS et du PDT). Le texte est écrit tel quel
 *     (jamais une formule, jamais converti en date ou en nombre). Si la cellule a changé depuis que la personne
 *     l'a lue : conflit, rien n'est écrit.
 *   - SOUMISSIONS : les propositions (en attente, validées, refusées, retirées) ;
 *   - JOURNAL : une ligne par changement, avec son identifiant (annulable par un administrateur) ;
 *   - UTILISATEURS : écran « Personnes » (administrateurs) ;
 *   - QUESTIONS : une ligne par question (posée sans validation ; réponse d'un contributeur validée par un admin) ;
 *   - DECORS : fiches décors (tout le monde, notes : contributeurs ; la dernière écriture l'emporte, annulable depuis le journal) ;
 *   - ENVOIS : chaque alerte partie, à qui, sur quel appareil, la réponse reçue et l'heure de réception (les 1500 dernières lignes) ;
 *   - REMARQUES : remarques de l'équipe ; DEMANDES : demandes d'accès (comptes absents de UTILISATEURS) ;
 *   - PARAMETRES : informations du projet (administrateurs ; jamais les réglages techniques) ;
 *   - REPERAGES : notes de repérage, telles qu'envoyées ; INTENTIONS : passages rangés par un administrateur ;
 *   - PDT : le plan de travail appliqué par un administrateur, une ligne par séquence ;
 *   - propriété du script VERSIONS_SCENARIOS : numéros de version des scénarios tapés par un administrateur ;
 *   - propriétés PHOTOS_REPERAGE et CONSULTATION : dossier des photos de repérage, tableau de consultation (un second Sheet, avec le
 *     dépouillement seulement, partagé en lecture) ;
 *   - dossiers FDS et PDT : feuilles de service et plans de travail déposés par un administrateur ;
 *   - dossiers CACHE (lecture des PDF) et VERSIONS (photo du dépouillement chaque nuit, avant et après un remplacement ; copie
 *     complète du Sheet chaque semaine).
 *
 * Automatismes (à installer une fois : exécuter installerAutomatismes depuis l'éditeur) :
 *   - recapQuotidien, chaque heure : récap des changements par décor, à l'heure de chacun (7 h au départ), seulement s'il y a du nouveau ;
 *   - envoyerAlertes, toutes les 5 minutes : alertes groupées (envoi après 10 min sans nouvel événement, au plus tard 30 min
 *     après le premier), selon le choix de chacun (Toutes / Seulement ce qui me concerne / Aucune) ; tableau de consultation remis à jour ;
 *   - photoQuotidienne, vers 3 h : photo du dépouillement dans VERSIONS s'il a changé ; une fois par semaine, copie complète du Sheet
 *     et ménage des vieilles sauvegardes (menageVersions_).
 * Expéditeur des e-mails : « Dépouillement {TITRE du projet} ». Quota Gmail : environ 100 destinataires par jour
 * (compte gratuit) ; en approchant, les changements attendent le récap ; ce qui attend une décision est retenté pendant 3 jours.
 * Notifications (version 25) : envoyées par le script aux appareils qui les ont activées, à la place des alertes par e-mail ; rien de 21 h à 7 h.
 *
 * Seule chose à remplir : CLIENT_ID ci-dessous (déjà fait au jalon 0 : recopier la même valeur).
 */

var CLIENT_ID = 'COLLER_ICI_L_IDENTIFIANT_CLIENT.apps.googleusercontent.com';

var VERSION = 'v26-1';
var ONGLETS = { dep: 'DEPOUILLEMENT', users: 'UTILISATEURS', params: 'PARAMETRES', decors: 'DECORS', journal: 'JOURNAL', soum: 'SOUMISSIONS',
  questions: 'QUESTIONS', remarques: 'REMARQUES', demandes: 'DEMANDES', pdt: 'PDT', reperages: 'REPERAGES', intentions: 'INTENTIONS', envois: 'ENVOIS' };
// version 14 (décision du 20/12/2026) : plus que deux rôles. Une ligne « lecteur » restée dans UTILISATEURS = rôle illisible, sans accès.
var ROLES = ['administrateur', 'contributeur'];

/**
 * Droits par rôle (grille validée le 4 décembre 2026). Chaque rôle a les droits du rôle du dessous.
 * Jalon 3 : propositions (proposerCellule, proposerContexte, proposerSequence), journal,
 * validation (valider). Jalon 4 : poser une question (tout le monde, sans validation), répondre (contributeur : validé
 * par un admin ; admin : direct), fiches décors (ficheDecor ; NOTES : noteFiche), remarques, FDS (deposerFds),
 * informations du projet (infosProjet). Plus de droit sur la DATE TOURNAGE : elle vient des FDS (décision du 04/12/2026).
 * Version 18 : « deposerFds » vaut aussi pour le PDT (déposer, appliquer) ; « valider » aussi pour rattacher une fiche ou une question.
 * colonnes, deposerScenario, projets : plus tard.
 */
// retours du 07/12/2026 : propositions et historique (journal) réservés aux administrateurs
// version 14 : le rôle lecteur disparaît ; le contributeur garde tous ses droits (dont ceux de l'ancien lecteur)
var DROITS_CONTRIBUTEUR = ['consulter', 'ficheDecor', 'remarque', 'poserQuestion', 'proposerCellule', 'proposerContexte',
  'proposerSequence', 'repondreQuestion', 'noteFiche'];
var DROITS = {
  contributeur: DROITS_CONTRIBUTEUR,
  administrateur: DROITS_CONTRIBUTEUR.concat(['journal', 'valider', 'colonnes', 'deposerScenario', 'deposerFds', 'personnes', 'projets', 'enregistrerLecture', 'infosProjet', 'reperer'])
};
/** Version 23 : « reperer » (envoyer des notes et des photos de repérage) dépend de la personne : case « Repérage » de l'écran Personnes, ou administrateur. */
function droitsDe_(role) { return DROITS[role].concat(role !== 'administrateur' && MEMO_.reperer ? ['reperer'] : []); }
/** Droit demandé par chaque action. Une action absente de ce tableau est refusée. */
var ACTIONS = {
  moi: 'consulter', lignes: 'consulter', projet: 'consulter', scenarioPdf: 'consulter', scenarioLu: 'consulter',
  enregistrerLecture: 'enregistrerLecture',
  personnes: 'personnes', ajouterPersonne: 'personnes', modifierPersonne: 'personnes', retirerPersonne: 'personnes',
  // jalon 3 (« proposer » vérifie ensuite le droit précis : colonne QUESTIONS, contexte, date, séquence)
  proposer: 'proposerCellule', retirerProposition: 'proposerCellule', propositions: 'journal',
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
  tableauImport: 'valider', correspondances: 'valider', importerTableau: 'valider', annulerImport: 'valider',
  // version 18 : plan de travail (PDT), fiches décors et questions détachées
  pdtPdf: 'deposerFds', pdtLus: 'deposerFds', enregistrerPdt: 'deposerFds', deposerPdt: 'deposerFds', appliquerPdt: 'deposerFds', garderPdt: 'deposerFds',
  rattacherFiche: 'valider', rattacherQuestion: 'valider',
  // version 19 : numéros de version tapés à la main ; tableau qui remplace tout ; numéros de séquence corrigés
  noterVersions: 'infosProjet', ecritDansApp: 'valider', remplacerDepouillement: 'valider', renumeroter: 'valider',
  // version 20 : les couleurs d'un tableau, sans ses textes
  reprendreCouleurs: 'valider',
  // version 23 : repérage, dossiers de l'équipe, tableau de consultation
  envoyerNote: 'reperer', envoyerPhotoReperage: 'reperer', rangerPassage: 'valider', laisserDeCote: 'valider', terminerNote: 'valider', retirerIntention: 'valider',
  remettreIntentions: 'valider', rattacherIntention: 'valider', reglerDossiers: 'infosProjet', creerConsultation: 'infosProjet', majConsultation: 'infosProjet',
  // version 25 : notifications (réservées au propriétaire tant qu'il ne les a pas ouvertes), onglet Questions montré ou non
  notifications: 'consulter', reglerMenu: 'infosProjet'
};
/** Actions qui écrivent : une demande renvoyée avec la même clé (réponse perdue en route) n'est faite qu'une fois, voir uneFois_. */
var ECRITURES = ['ajouterPersonne', 'modifierPersonne', 'retirerPersonne', 'accepterAcces', 'refuserAcces', 'proposer', 'proposerLot',
  'retirerProposition', 'decider', 'deciderLot', 'annuler', 'poserQuestion', 'repondreQuestion', 'ficheDecor', 'remarque',
  'modifierInfos', 'mesEmails', 'deposerFds', 'deposerPdt', 'appliquerPdt', 'garderPdt', 'importer', 'envoyerTableau', 'importerTableau',
  'annulerImport', 'rattacherFiche', 'rattacherQuestion', 'noterVersions', 'remplacerDepouillement', 'renumeroter', 'reprendreCouleurs',
  'envoyerNote', 'envoyerPhotoReperage', 'rangerPassage', 'laisserDeCote', 'terminerNote', 'retirerIntention', 'remettreIntentions', 'rattacherIntention',
  'reglerDossiers', 'creerConsultation', 'majConsultation', 'reglerMenu'];
var DOSSIER_SCENARIOS = 'SCENARIOS';
var DOSSIER_CACHE = 'CACHE';
var DOSSIER_VERSIONS = 'VERSIONS';
var DOSSIER_FDS = 'FDS';
var DOSSIER_PDT = 'PDT';
var DOSSIER_FICHES = 'FICHES INTERVENTION';
var MAX_FDS = 15 * 1024 * 1024;        // taille maximale d'une FDS ou d'un PDT déposé depuis l'app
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
    // une phrase claire pour la personne ; le détail technique part dans le diagnostic de l'app
    rep = err && err.code ? refus_(err.code, err.message, err.plus)
      : refus_('ERREUR', 'Le script Google s’est arrêté sur une erreur. Réessaie dans un instant.', { detail: String(err && err.message || err) });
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

function erreur_(code, message, plus) { var e = new Error(message); e.code = code; e.plus = plus; return e; }
/**
 * Une seule écriture à la fois : attend son tour, sinon s'arrête avec une phrase claire. Rien n'a été écrit quand ce message s'affiche.
 */
function verrou_(ms) {
  var v = LockService.getScriptLock();
  try { v.waitLock(ms); }
  catch (e) { throw erreur_('OCCUPE', 'Une autre écriture est en cours dans le dépouillement (un import peut durer quelques minutes). Rien n’a été écrit : réessaie dans un instant.'); }
  return v;
}

/**
 * Version 18 : une demande d'écriture porte une clé tirée au hasard par l'app. Si la réponse se perd en route (réseau coupé, délai du
 * navigateur), l'app renvoie la même demande avec la même clé : la réponse déjà préparée est rendue, rien n'est écrit deux fois.
 * EN_COURS : la première demande n'est pas finie (long import), l'app redemande un peu plus tard. Un refus n'est pas gardé : il n'a rien écrit.
 */
var DUREE_CLE = 21600, DUREE_EN_COURS = 420;
function uneFois_(base, corps, faire) {
  var cle = String(corps.cle || '');
  if (!/^[-\w]{8,64}$/.test(cle)) return faire();
  var cache = CacheService.getScriptCache(), k = 'cle_' + cle, deja = cache.get(k);
  if (deja === 'EN COURS') return refus_('EN_COURS', 'Google n’a pas encore fini cette demande.');
  if (deja) {
    var garde = JSON.parse(deja);
    if (garde.email === base.email) return extend_(garde, { dejaRecue: true });
  }
  cache.put(k, 'EN COURS', DUREE_EN_COURS);
  var rep;
  try { rep = faire(); } catch (e) { cache.remove(k); throw e; }
  if (!rep || !rep.ok) { cache.remove(k); return rep; }
  try {
    var t = JSON.stringify(rep);
    if (t.length > 40000) {   // le cache de Google garde 100 Ko par valeur : les listes entières sont relues par l'app
      var court = {};
      for (var c in rep) if (['propositions', 'journal', 'imports', 'questions', 'decors', 'parametres', 'files', 'photos', 'lignes', 'reperage', 'intentions', 'cellules'].indexOf(c) < 0) court[c] = rep[c];
      court.relire = true;
      t = JSON.stringify(court);
    }
    cache.put(k, t, DUREE_CLE);
  } catch (e) { cache.remove(k); }
  return rep;
}

function traiter_(corps) {
  MEMO_ = {};
  if (corps.action === 'accuse') return accuser_(corps);   // un appareil confirme une notification : pas de connexion, un jeton à usage unique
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
  var base = { ok: true, email: id.email, role: role, droits: droitsDe_(role) };

  var requis = ACTIONS[corps.action];
  if (!requis) return { ok: false, code: 'ACTION_INCONNUE', message: 'Action inconnue : ' + corps.action };
  if (base.droits.indexOf(requis) < 0) {
    return { ok: false, code: 'REFUSE', role: role, message: requis === 'reperer' ? 'La case « Repérage » n’est pas cochée pour toi : demande à un administrateur.' : 'Ton rôle (' + role + ') ne permet pas cette action.' };
  }
  if (ECRITURES.indexOf(corps.action) >= 0) return uneFois_(base, corps, function () { return executer_(base, corps, role); });
  return executer_(base, corps, role);
}
function executer_(base, corps, role) {
  switch (corps.action) {
    case 'moi': return base;
    case 'lignes': {                           // jalon 0, gardé pour compatibilité
      var g = lireOnglet_(ONGLETS.dep, false);
      return extend_(base, { colonnes: g.valeurs[0] || [], lignes: g.valeurs.slice(1).map(function (v, i) { return { ligne: i + 2, cellules: v }; })
        .filter(function (l) { return l.cellules.join('') !== ''; }) });
    }
    case 'projet': return extend_(base, extend_(projet_(corps.connu), { attente: enAttente_(base), photos: listerPhotos_(), emails: prefsDe_(base.email), notifs: notifsPour_(base.email), maj: majSheet_(),
      reperage: reperagePour_(base), consultation: consultationPour_(), reglages: role === 'administrateur' ? reglages_() : null }));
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
    case 'decider': return decider_(base, corps);
    case 'journal': return extend_(base, lireJournal_(corps));
    case 'annuler': return annuler_(base, corps);
    case 'photo': return extend_(base, lirePhoto_(corps.id));
    case 'prendrePhoto': return extend_(base, { photo: prendrePhoto_(true), photos: listerPhotos_() });
    case 'proposerLot': return proposerLot_(base, corps);
    case 'poserQuestion': return poserQuestion_(base, corps);
    case 'repondreQuestion': return repondreQuestion_(base, corps);
    case 'ficheDecor': return ficheDecor_(base, corps);
    case 'remarque': return remarque_(base, corps);
    case 'modifierInfos': return modifierInfos_(base, corps);
    case 'listeFds': return extend_(base, extend_(listePdfs_('fds', corps.force), role === 'administrateur' ? { pdt: pdtRecus_(corps.force) } : {}));
    case 'fdsPdf': return extend_(base, pdfEnvoye_('fds', corps.id));
    case 'fdsLues': return extend_(base, { lues: pdfsLus_('fds', corps.ids, corps.lecteur) });
    case 'enregistrerFds': return extend_(base, enregistrerPdf_('fds', corps));
    case 'deposerFds': return deposerPdf_('fds', base, corps);
    case 'pdtPdf': return extend_(base, pdfEnvoye_('pdt', corps.id));
    case 'pdtLus': return extend_(base, { lus: pdfsLus_('pdt', corps.ids, corps.lecteur) });
    case 'enregistrerPdt': return extend_(base, enregistrerPdf_('pdt', corps));
    case 'deposerPdt': return deposerPdf_('pdt', base, corps);
    case 'appliquerPdt': return appliquerPdt_(base, corps);
    case 'garderPdt': return garderPdt_(base, corps);
    case 'rattacherFiche': return rattacherFiche_(base, corps);
    case 'rattacherQuestion': return rattacherQuestion_(base, corps);
    case 'noterVersions': return noterVersions_(base, corps);
    case 'notifications': return notifications_(base, corps);
    case 'reglerMenu': return reglerMenu_(base, corps);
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
    case 'ecritDansApp': return extend_(base, ecritDansApp_(corps));
    case 'remplacerDepouillement': return remplacerDepouillement_(base, corps);
    case 'renumeroter': return renumeroter_(base, corps);
    case 'reprendreCouleurs': return reprendreCouleurs_(base, corps);
    case 'envoyerNote': return envoyerNote_(base, corps);
    case 'envoyerPhotoReperage': return envoyerPhotoReperage_(base, corps);
    case 'rangerPassage': return rangerPassage_(base, corps);
    case 'laisserDeCote': return laisserDeCote_(base, corps);
    case 'terminerNote': return terminerNote_(base, corps);
    case 'retirerIntention': return retirerIntention_(base, corps);
    case 'remettreIntentions': return remettreIntentions_(base, corps);
    case 'rattacherIntention': return rattacherIntention_(base, corps);
    case 'reglerDossiers': return reglerDossiers_(base, corps);
    case 'creerConsultation': return creerConsultation_(base);
    case 'majConsultation': return majConsultation_(base);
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

/** Rôle écrit dans UTILISATEURS (colonne A = e-mail, B = rôle), ou null. Retient au passage la case « Repérage » de cette personne (MEMO_.reperer). */
function roleDe_(email) {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.users);
  if (!f) return null;
  var v = f.getDataRange().getDisplayValues(), c = v[0].map(plier_).indexOf('REPERAGE');
  MEMO_.reperer = false;
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim().toLowerCase() === email) {
      MEMO_.reperer = c >= 0 && plier_(v[i][c]) === 'OUI';
      var role = String(v[i][1]).trim().toLowerCase();
      return ROLES.indexOf(role) >= 0 ? role : null;
    }
  }
  return null;
}

/* ---------- Personnes (onglet UTILISATEURS : A = e-mail, B = rôle, C = nom (prénom), D = note, E = RECAP, F = ALERTES,
 *             G = HEURE RECAP, H = DECORS SUIVIS (version 14) ; REPERAGE (version 23) et CHEF DECO (version 25), à la première place libre) ---------- */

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
/** Case d'une personne (REPERAGE, CHEF DECO) : OUI ou vide, dans la colonne de ce titre (créée au premier usage, après les colonnes déjà là). */
function ecrireCase_(f, ligne, titre, oui) {
  var t = f.getRange(1, 1, 1, Math.max(f.getLastColumn(), 8)).getDisplayValues()[0].map(plier_), c = t.indexOf(titre);
  if (c < 0) {
    c = t.length;
    if (f.getMaxColumns() < c + 1) f.insertColumnsAfter(f.getMaxColumns(), 1);
    f.getRange(1, c + 1).setValue(titre);
  }
  f.getRange(ligne, c + 1).setValue(oui ? 'OUI' : '');
}
/** Toutes les lignes de UTILISATEURS, telles qu'écrites (rôle inconnu signalé, pas corrigé). */
function lirePersonnes_() {
  if (MEMO_.pers) return MEMO_.pers;
  var v = ongletPersonnes_().getDataRange().getDisplayValues(), tete = v[0].map(plier_), cR = tete.indexOf('REPERAGE'), cC = tete.indexOf('CHEF DECO');
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var email = String(v[i][0] || '').trim();
    if (!email) continue;
    var roleEcrit = String(v[i][1] || '').trim();
    var role = roleEcrit.toLowerCase();
    out.push({ ligne: i + 1, email: email.toLowerCase(), role: ROLES.indexOf(role) >= 0 ? role : '', roleEcrit: roleEcrit,
               nom: String(v[i][2] || '').trim(), note: String(v[i][3] || '').trim(),
               recapEcrit: String(v[i][4] || '').trim(), alertesEcrit: String(v[i][5] || '').trim(),
               heureEcrit: String(v[i][6] || '').trim(), decorsEcrit: String(v[i][7] || ''), reperage: cR >= 0 && plier_(v[i][cR]) === 'OUI', chef: cC >= 0 && plier_(v[i][cC]) === 'OUI' });
  }
  return (MEMO_.pers = out);
}
function listePersonnes_() {
  return { personnes: lirePersonnes_(), proprietaire: proprietaire_(), demandes: demandesEnAttente_() };
}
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

  var verrou = verrou_(20000);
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
      f.getRange(n, 1, 1, 4).setValues([[brut_(email), role, brut_(nom), brut_('Ajouté depuis l\'app par ' + base.email)]]);
      journal_(base.email, 'personne ajoutée', n, 'ROLE', '', role + (nom ? ' (' + nom + ')' : '') + ' · ' + email);
      if (corps.reperage) ecrireCase_(f, n, 'REPERAGE', true);
      if (corps.chef) ecrireCase_(f, n, 'CHEF DECO', true);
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
        f.getRange(p.ligne, 3).setValue(brut_(nom));
        journal_(base.email, 'nom modifié', p.ligne, 'NOM', p.nom, nom + ' · ' + email);
      }
      if (corps.reperage != null && !!corps.reperage !== p.reperage) {
        ecrireCase_(f, p.ligne, 'REPERAGE', !!corps.reperage);
        journal_(base.email, 'repérage modifié', p.ligne, 'REPERAGE', p.reperage ? 'oui' : 'non', (corps.reperage ? 'oui' : 'non') + ' · ' + email);
      }
      if (corps.chef != null && !!corps.chef !== p.chef) {
        ecrireCase_(f, p.ligne, 'CHEF DECO', !!corps.chef);
        journal_(base.email, 'chef déco modifié', p.ligne, 'CHEF DECO', p.chef ? 'oui' : 'non', (corps.chef ? 'oui' : 'non') + ' · ' + email);
      }
    } else if (quoi === 'retirer') {
      if (email === proprio) return refus('PROTEGE', 'Le propriétaire du dépouillement ne peut pas être retiré.');
      if (dernierAdmin) return refus('DERNIER_ADMIN', 'Il faut au moins un administrateur : nomme quelqu\'un d\'autre avant.');
      f.deleteRow(p.ligne);
      tousAppareils_().filter(function (a) { return a.email === email; }).forEach(oublierAppareil_);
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
  var rep = extend_({ ok: true, email: base.email, role: moi, droits: moi ? droitsDe_(moi) : [], fait: quoi, invitation: invitation }, listePersonnes_());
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
var JOURNAL_COLS = ['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES', 'SOUMISSION', 'TEXTE PROPOSE', 'SEQUENCE', 'DONNEES', 'IMPORT', 'ID'];
var STATUTS = { attente: 'en attente', validee: 'validée', corrigee: 'validée avec correction', refusee: 'refusée', retiree: 'retirée' };
/** Actions du JOURNAL qui ont écrit une cellule du dépouillement : un administrateur peut les annuler. */
var ACTIONS_CELLULE = ['réponse à une question', 'modification directe', 'proposition validée', 'proposition validée avec correction', 'import'];
/** Version 18 : ligne du JOURNAL qui annonce un import (écrite avant lui, tenue à jour jusqu'à sa fin). Ce n'est pas une écriture à annuler. */
var ACTION_IMPORT = 'import d’un tableau';
/** Version 19 : un tableau a pris la place de tout le dépouillement ; des séquences ont changé de numéro. Une seule ligne du JOURNAL pour chacun. */
var ACTION_REMPLACE = 'dépouillement remplacé', ACTION_NUMEROS = 'séquences renumérotées';
/** Version 20 : les couleurs d'un tableau reprises seules, sans ses textes. Une seule ligne du JOURNAL aussi. */
var ACTION_COULEURS = 'couleurs reprises';
/** Jalon 4b : écritures directes annulables hors du dépouillement (fiches décors, réponses, questions posées). */
var ACTIONS_REPONSE = ['réponse à une question', 'réponse validée', 'réponse validée avec correction'];

/**
 * Texte écrit tel quel dans le Sheet : toujours précédé d'une apostrophe, que Google n'affiche pas. Sans elle, Google transforme
 * « 14 JUILLET » en date, « 301E2 » en nombre, « =… » en formule (version 18 ; avant, seuls certains textes étaient protégés).
 */
function brut_(v) {
  v = String(v == null ? '' : v);
  return v === '' ? '' : "'" + v;
}
/** Texte comparé : retours chariot retirés, espaces de début et de fin ignorés (comme à l'affichage dans l'app). */
function norm_(v) { return String(v == null ? '' : v).replace(/\r/g, '').trim(); }
function fuseau_() { try { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Europe/Paris'; } catch (e) { return 'Europe/Paris'; } }
function jour_(d) { return Utilities.formatDate(d, fuseau_(), 'yyyy-MM-dd'); }
/** Date écrite dans les onglets : toujours avec l'année (le tri reste juste au passage de décembre à janvier). */
function dateCourte_(d) { return Utilities.formatDate(d, fuseau_(), 'dd/MM/yyyy HH:mm'); }

/** Colonnes d'un onglet à colonnes nommées ; celles qui manquent sont ajoutées à droite de l'en-tête. */
function colonnesDe_(f, tete, cols) {
  while (tete.length && !tete[tete.length - 1]) tete.pop();
  var manque = cols.filter(function (c) { return tete.indexOf(c) < 0; });
  if (manque.length) {
    f.getRange(1, tete.length + 1, 1, manque.length).setValues([manque]);
    tete = tete.concat(manque);
  }
  var idx = {};
  tete.forEach(function (h, i) { if (h && idx[h] == null) idx[h] = i; });
  return { idx: idx, largeur: tete.length };
}
/** Onglet à colonnes nommées, lu en entier (créé s'il manque). */
function table_(nom, cols) {
  if (MEMO_['t:' + nom]) return MEMO_['t:' + nom];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var f = ss.getSheetByName(nom);
  if (!f) { f = ss.insertSheet(nom); f.getRange(1, 1, 1, cols.length).setValues([cols]); }
  var plage = f.getDataRange();
  var aff = plage.getDisplayValues(), val = plage.getValues();
  var c = colonnesDe_(f, (aff[0] || []).map(function (h) { return plier_(h); }), cols);
  return (MEMO_['t:' + nom] = { nom: nom, f: f, idx: c.idx, largeur: c.largeur, aff: aff, val: val });
}
/**
 * Le même onglet, en-tête seul : suffit pour ajouter des lignes. Version 18 : le JOURNAL n'est plus relu en entier à chaque écriture
 * (plus il s'allongeait, plus chaque clic ralentissait).
 */
function tete_(nom, cols) {
  if (MEMO_['t:' + nom]) return MEMO_['t:' + nom];
  if (MEMO_['h:' + nom]) return MEMO_['h:' + nom];
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom);
  if (!f) return table_(nom, cols);
  var c = colonnesDe_(f, f.getRange(1, 1, 1, Math.max(f.getLastColumn(), 1)).getDisplayValues()[0].map(function (h) { return plier_(h); }), cols);
  return (MEMO_['h:' + nom] = { nom: nom, f: f, idx: c.idx, largeur: c.largeur });
}
function rangee_(t, o) {
  var row = [];
  for (var i = 0; i < t.largeur; i++) row.push('');
  for (var k in o) if (t.idx[k] != null) row[t.idx[k]] = o[k] instanceof Date ? o[k] : brut_(o[k]);
  return row;
}
/** Ajoute une ligne {NOM DE COLONNE: valeur} à un onglet à colonnes nommées. Renvoie son numéro. */
function ajouterLigne_(t, o) {
  t.f.appendRow(rangee_(t, o));
  delete MEMO_['t:' + t.nom];
  return t.f.getLastRow();
}
/** Plusieurs lignes d'un coup (beaucoup plus rapide que appendRow ligne par ligne). */
function ajouterLignes_(t, liste) {
  if (!liste.length) return;
  var rows = liste.map(function (o) { return rangee_(t, o); }), debut = t.f.getLastRow() + 1, manque = debut + rows.length - 1 - t.f.getMaxRows();
  if (manque > 0) t.f.insertRowsAfter(t.f.getMaxRows(), manque);
  t.f.getRange(debut, 1, rows.length, t.largeur).setValues(rows);
  delete MEMO_['t:' + t.nom];
}
/** Suite de lettres et de chiffres tirée au hasard. */
function hasard_(n) { var t = ''; while (t.length < n) t += Math.floor(Math.random() * 36).toString(36).toUpperCase(); return t; }
/**
 * Identifiant d'une écriture du JOURNAL (version 18) : la marque « annulé » le suit, même si des lignes sont supprimées ou triées à la
 * main. Les écritures plus anciennes n'en ont pas : leur marque reste « J » + numéro de ligne.
 */
function idJournal_() {
  if (!MEMO_.idBase) MEMO_.idBase = 'E' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + hasard_(4);
  MEMO_.idN = (MEMO_.idN || 0) + 1;
  return MEMO_.idBase + '-' + MEMO_.idN;
}
/** Note des écritures dans le JOURNAL, en une fois. Version 14 : chaque écriture d'un import porte le numéro de l'import. */
function noterJournal_(liste) {
  if (!liste.length) return;
  var d = new Date();
  liste.forEach(function (o) {
    o.DATE = o.DATE || d; o.ID = o.ID || idJournal_();
    if (MEMO_.importEnCours && o.IMPORT == null && o.ACTION !== 'annulation') o.IMPORT = MEMO_.importEnCours;
  });
  ajouterLignes_(tete_(ONGLETS.journal, JOURNAL_COLS), liste);
}
function ecrireJournal_(o) {
  o.DATE = new Date(); o.ID = idJournal_();
  if (MEMO_.importEnCours && o.IMPORT == null && o.ACTION !== 'annulation') o.IMPORT = MEMO_.importEnCours;
  return ajouterLigne_(tete_(ONGLETS.journal, JOURNAL_COLS), o);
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
/** Numéro de séquence comparé sans les espaces ni les majuscules (« 4 b » = « 4B »), version 18. */
function cleSeq_(s) { return norm_(s).replace(/\s+/g, '').toUpperCase(); }
/**
 * Ligne (numéro du Sheet) d'une séquence. Si la ligne indiquée porte toujours ce numéro de séquence, c'est elle ;
 * sinon on cherche le numéro dans toute la colonne (lignes ajoutées ou supprimées entre-temps) : écrit pareil, sinon aux espaces
 * et majuscules près. Une ligne sans numéro (CUT-TO…) n'est retrouvée qu'à sa place.
 */
function ligneSeq_(v, h, iSeq, seq, ligne) {
  seq = norm_(seq); ligne = Number(ligne) || 0;
  var ok = function (n) { return n > h + 1 && n <= v.length && norm_(v[n - 1][iSeq]) === seq; };
  if (ok(ligne)) return { n: ligne };
  if (!seq) return { err: 'La ligne sans numéro de séquence a bougé dans le dépouillement : impossible de la retrouver sûrement.' };
  return ligneIndex_(indexSeq_(v, h, iSeq), seq);
}
/** Lignes de chaque numéro de séquence : écrit pareil, et aux espaces et majuscules près. */
function indexSeq_(v, h, iSeq) {
  var x = { exact: {}, proche: {} };
  for (var r = h + 1; r < v.length; r++) {
    var t = norm_(v[r][iSeq]);
    if (!t) continue;
    (x.exact['s' + t] = x.exact['s' + t] || []).push(r + 1);
    (x.proche['s' + cleSeq_(t)] = x.proche['s' + cleSeq_(t)] || []).push(r + 1);
  }
  return x;
}
function ligneIndex_(index, seq) {
  var trouve = index.exact['s' + norm_(seq)] || index.proche['s' + cleSeq_(seq)] || [];
  if (trouve.length === 1) return { n: trouve[0] };
  return { err: trouve.length ? 'La séquence ' + seq + ' apparaît ' + trouve.length + ' fois dans le dépouillement.' : 'La séquence ' + seq + ' n’est plus dans le dépouillement.', absente: !trouve.length };
}
/** Le numéro déjà écrit dans la colonne, aux espaces et majuscules près (« 4 B » pour 4B) ; vide s'il n'y est pas. */
function existeSeq_(v, h, iSeq, seq) {
  var cle = cleSeq_(seq);
  if (!cle) return '';
  for (var r = h + 1; r < v.length; r++) if (cleSeq_(v[r][iSeq]) === cle) return norm_(v[r][iSeq]);
  return '';
}
function dejaLa_(seq, ecrit) { return 'La séquence ' + seq + ' existe déjà dans le dépouillement' + (ecrit !== norm_(seq) ? ' (écrite « ' + ecrit + ' »)' : '') + '.'; }
/** Ordre des numéros, le même que dans l'app : le nombre, puis les lettres (12, 12 A, 12 BIS, 12 TER, 12 QUATER, 13). null si le texte ne commence pas par un nombre. */
var RANG_LATIN = { BIS: '{2', TER: '{3', QUATER: '{4', QUINQUIES: '{5', SEXIES: '{6' };
function rangSeq_(s) { var m = /^(\d+)(.*)$/.exec(cleSeq_(s)); return m ? { n: Number(m[1]), l: RANG_LATIN[m[2]] || m[2] } : null; }
function avantSeq_(a, b) { return a.n !== b.n ? a.n < b.n : a.l < b.l; }
/**
 * Place d'une nouvelle séquence d'après son numéro : la ligne sous laquelle elle va, c'est-à-dire celle du plus grand numéro qui la
 * précède. Aucun plus petit : juste sous l'en-tête. Numéro illisible ou tableau sans numéro : en bas.
 */
function placeParNumero_(v, h, iSeq, seq) {
  var moi = rangSeq_(seq), n = 0, meilleur = null, vus = 0;
  if (!moi) return v.length;
  for (var r = h + 1; r < v.length; r++) {
    var x = rangSeq_(v[r][iSeq]);
    if (!x) continue;
    vus++;
    if (avantSeq_(x, moi) && (!meilleur || !avantSeq_(x, meilleur))) { meilleur = x; n = r + 1; }
  }
  return n || (vus ? h + 1 : v.length);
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
/** Mêmes textes dans les deux lignes ({nom de colonne: texte}) ? Une colonne vide qui n'existe que dans l'une ne compte pas (créée ou retirée depuis). */
function memeContenu_(a, b) {
  b = b || {};
  return Object.keys(extend_(extend_({}, a), b)).every(function (k) { return norm_(a[k]) === norm_(b[k]); });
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
 * Envois du jour d'une personne. Version 18 : un clic compte pour un envoi, quel que soit le nombre de champs, de cases ou de lignes
 * qu'il propose. Compteur gardé 6 h dans le cache du script (évite de relire SOUMISSIONS et JOURNAL à chaque envoi) ;
 * recompté de la même façon depuis les onglets quand le cache a expiré.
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
/** Envois déjà faits aujourd'hui, ou un refus si la limite est atteinte (un administrateur n'a pas de limite). */
function resteEnvoi_(base) {
  if (base.role === 'administrateur') return { deja: 0 };
  var lim = limite_(), deja = envoisDuJour_(base.email);
  if (deja < lim) return { deja: deja };
  return { refus: refus_('LIMITE', 'Limite atteinte : ' + lim + ' envois par jour et par personne. Réessaie demain ou demande à un administrateur.') };
}
function compterEnvoisDansOnglets_(email) {
  var auj = jour_(new Date()), envois = {}, n = 0;
  var s = table_(ONGLETS.soum, SOUM_COLS);
  for (var i = 1; i < s.val.length; i++) {
    var d = s.val[i][s.idx.DATE];
    if (norm_(s.aff[i][s.idx.EMAIL]).toLowerCase() !== email || !(d instanceof Date) || jour_(d) !== auj) continue;
    var dn = donnees_(s.aff[i][s.idx.DONNEES]), k = dn.envoi || dn.import || 'L' + i;   // lignes d'un même clic, d'un même fichier
    if (!envois[k]) { envois[k] = 1; n++; }
  }
  var j = table_(ONGLETS.journal, JOURNAL_COLS), directs = ['réponse à une question', 'question posée'];
  for (var q = 1; q < j.val.length; q++) {
    var dj = j.val[q][j.idx.DATE];
    if (norm_(j.aff[q][j.idx.EMAIL]).toLowerCase() === email && dj instanceof Date && jour_(dj) === auj && directs.indexOf(norm_(j.aff[q][j.idx.ACTION])) >= 0) n++;
  }
  return n;
}
/** Colonne DONNEES (JSON) ; vide ou abîmée = {}. */
function donnees_(t) { try { return JSON.parse(t || '{}') || {}; } catch (e) { return {}; } }

/* ---------- proposer ---------- */

var DROIT_CHAMP = { cellule: 'proposerCellule', contexte: 'proposerContexte' };
/** Colonne de date de tournage (mêmes noms que l'app) : elle vient des FDS et ne s'écrit jamais depuis l'app. */
function estTournage_(nom) { return /^(DATE (DE )?TOURNAGE|JOUR (DE )?TOURNAGE|TOURNAGE|DATE TOURN|DATE$|DATES$)/.test(plier_(nom)); }
var REFUS_TOURNAGE = 'La date de tournage vient des feuilles de service : elle ne se modifie pas dans l’app.';
function refus_(code, message, extra) { return extend_({ ok: false, code: code, message: message }, extra || {}); }
function texteSaisi_(t) { return String(t == null ? '' : t).replace(/\r/g, '').replace(/\s+$/, '').replace(/^\s*\n/, ''); }
/** Identifiant de proposition : P + date et heure + suffixe, jamais déjà présent dans SOUMISSIONS ni donné dans le même appel. */
function nouvelId_(s) {
  if (!s.pris) { s.pris = {}; for (var i = 1; i < s.aff.length; i++) s.pris[norm_(s.aff[i][s.idx.ID])] = true; }
  var base = 'P' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss'), id;
  do { id = base + hasard_(3); } while (s.pris[id]);
  s.pris[id] = true;
  return id;
}
/**
 * Version 18 : les écritures d'un même clic sont préparées, puis partent ensemble : JOURNAL d'abord, cases ensuite. Si Google s'arrête
 * entre les deux, rien n'est écrit sans être noté.
 */
function lotNeuf_() { return { journal: [], cases: [], soum: [], statuts: [], evts: [], envoi: '' }; }
function ecrireLot_(lot) {
  noterJournal_(lot.journal);
  if (lot.cases.length) {
    if (lot.cases.length > 20) SpreadsheetApp.flush();
    ecrireCases_(grilleDep_().f, lot.cases); depChange_();
  }
  if (lot.soum.length) ajouterLignes_(tete_(ONGLETS.soum, SOUM_COLS), lot.soum);
  if (lot.statuts.length) {
    var s = lot.statuts[0].s, cs = [];
    lot.statuts.forEach(function (x) { for (var k in x.o) if (s.idx[k] != null) cs.push({ n: x.i + 1, c: s.idx[k], v: x.o[k] instanceof Date ? x.o[k] : brut_(x.o[k]) }); });
    ecrireCases_(s.f, cs);
    delete MEMO_['t:' + ONGLETS.soum];
  }
  SpreadsheetApp.flush();
  signaler_(lot.evts);
  lot.journal = []; lot.cases = []; lot.soum = []; lot.statuts = []; lot.evts = [];
}

/**
 * Proposer une modification. corps.type :
 *   - 'cellule' : {seqColonne, seq, ligne, colonne, champ (cellule | contexte), avant, texte}
 *   - 'ajout' : {seqColonne, apres, apresLigne, valeurs: {colonne: texte}}
 *   - 'suppression' : {seqColonne, seq, ligne}
 * Version 25 : plus de motif ni de commentaire ; les colonnes MOTIF et COMMENTAIRES du Sheet restent, avec ce qui y est déjà écrit.
 * Jalon 4 : un administrateur écrit toujours directement (la « file d'attente » est retirée) ; un contributeur propose.
 * Les colonnes QUESTIONS du dépouillement sont des cellules comme les autres (réponse d'un contributeur = proposition).
 * La DATE TOURNAGE est refusée (elle vient des FDS).
 */
function proposer_(base, corps) {
  var verrou = verrou_(20000), lot = lotNeuf_(), r;
  try {
    r = proposerDedans_(base, corps, lot);
    if (!r.ok) return r;
    ecrireLot_(lot);
    if (r.fait === 'propose') compterEnvoi_(base, lot.deja);
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_(r, { attente: enAttente_(base) }));
}
/**
 * Mode Modifier : plusieurs champs d'une séquence en un seul appel (plus rapide). corps.lot = [{…comme proposer…}].
 * Chaque champ est traité comme une proposition seule (conflit, droits) ; renvoie un résultat par champ. Le clic compte pour un envoi.
 */
function proposerLot_(base, corps) {
  var liste = corps.lot || [];
  if (!liste.length || liste.length > 60) return refus_('INVALIDE', 'Rien à envoyer.');
  var verrou = verrou_(25000), lot = lotNeuf_(), out = [], proposes = 0;
  lot.plusieurs = liste.length > 1;
  try {
    for (var i = 0; i < liste.length; i++) {
      var r = proposerDedans_(base, liste[i], lot);
      if (r.fait === 'propose') proposes++;
      out.push(r.ok ? { ok: true, fait: r.fait, id: r.id, cellule: r.cellule } : { ok: false, code: r.code, message: r.message, actuel: r.actuel });
    }
    ecrireLot_(lot);
    if (proposes) compterEnvoi_(base, lot.deja);
  } finally { verrou.releaseLock(); }
  return extend_(base, { resultats: out, attente: enAttente_(base) });
}
/** Prépare une modification dans le lot (verrou déjà pris) ; l'ajout et la suppression d'une séquence par un administrateur sont écrits tout de suite. */
function proposerDedans_(base, corps, lot) {
  var type = corps.type || 'cellule';
  var direct = base.role === 'administrateur';
  var droit = type === 'cellule' ? DROIT_CHAMP[corps.champ] || 'proposerCellule' : 'proposerSequence';
  if (base.droits.indexOf(droit) < 0) return refus_('REFUSE', 'Ton rôle (' + base.role + ') ne permet pas cette action.');
  if (['cellule', 'ajout', 'suppression'].indexOf(type) < 0) return refus_('INVALIDE', 'Type de proposition inconnu.');
  if (type === 'cellule' && estTournage_(corps.colonne)) return refus_('REFUSE', REFUS_TOURNAGE);
  if (lot.deja == null) {
    var reste = resteEnvoi_(base);
    if (reste.refus) return reste.refus;
    lot.deja = reste.deja;
  }
  var soum = { DATE: new Date(), EMAIL: base.email, STATUT: STATUTS.attente }, dn = { seqColonne: corps.seqColonne }, decor = '';
  var nomCol = norm_(corps.colonne).replace(/\s+/g, ' ');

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
    decor = decorDeLigne_(cel.g, cel.h, cel.n);
    if (direct) {
      lot.journal.push({ EMAIL: base.email, ACTION: 'modification directe', ONGLET: ONGLETS.dep, LIGNE: cel.n, COLONNE: nomCol, AVANT: cel.actuel, APRES: texte, SEQUENCE: norm_(corps.seq) });
      lot.cases.push({ n: cel.n, c: cel.c, v: brut_(texte) });
      cel.g.v[cel.n - 1][cel.c] = texte;   // la suite du même clic voit cette écriture
      lot.evts.push({ type: 'modification', auteur: base.email, seq: norm_(corps.seq), decor: decor, colonne: nomCol, avant: cel.actuel, apres: texte });
      return { ok: true, fait: 'ecrit', cellule: celluleEcrite_(cel, texte) };
    }
    extend_(soum, { TYPE: 'cellule', SEQUENCE: norm_(corps.seq), LIGNE: cel.n, COLONNE: nomCol, 'TEXTE ACTUEL': cel.actuel, 'NOUVEAU TEXTE': texte });
    dn.champ = corps.champ || 'cellule';
  } else {
    var g = grilleDep_();
    if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
    var vals = {}, contenu = {}, nouv = '', h, cs, l, k;
    if (type === 'ajout') {
      var src = corps.valeurs || {};
      for (k in src) { var t = texteSaisi_(src[k]); if (t.length > MAX_TEXTE) return refus_('INVALIDE', '« ' + norm_(k) + ' » : texte trop long (' + MAX_TEXTE + ' caractères au plus).'); if (norm_(t)) vals[norm_(k).replace(/\s+/g, ' ')] = t; }
      nouv = norm_(vals[norm_(corps.seqColonne).replace(/\s+/g, ' ')]);
      if (!nouv) return refus_('INVALIDE', 'Indique le numéro de la nouvelle séquence.');
      for (k in vals) if (estTournage_(k)) return refus_('REFUSE', REFUS_TOURNAGE);
    }
    h = enTete_(g.v, [corps.seqColonne].concat(Object.keys(vals)));
    if (h < 0) return refus_('CONFLIT', type === 'ajout' ? 'Une des colonnes indiquées n’existe plus dans le dépouillement.' : 'Colonne « ' + corps.seqColonne + ' » introuvable.');
    cs = colonne_(g.v, h, corps.seqColonne); if (cs.err) return refus_('CONFLIT', cs.err);
    if (type === 'ajout') {
      var deja = existeSeq_(g.v, h, cs.i, nouv);
      if (deja) return refus_('EXISTE', dejaLa_(nouv, deja));
      l = corps.apres || corps.apresLigne ? ligneSeq_(g.v, h, cs.i, corps.apres, corps.apresLigne) : { n: h + 1 };
      if (l.err) return refus_('CONFLIT', l.err);
      if (direct) {
        var r = ajouterSequence_(base, g, h, l.n, vals, nouv, '', '');
        evenement_({ type: 'ajout', auteur: base.email, seq: nouv, decor: decorDeTexte_(vals), apres: resumeLigne_(vals) });
        return { ok: true, fait: 'ecrit', ligneAjoutee: r };
      }
      extend_(soum, { TYPE: 'ajout de séquence', SEQUENCE: nouv, LIGNE: l.n + 1, COLONNE: '(ligne entière)',
        'TEXTE ACTUEL': norm_(corps.apres) ? 'Après la séquence ' + norm_(corps.apres) : 'En tête du dépouillement', 'NOUVEAU TEXTE': resumeLigne_(vals) });
      extend_(dn, { apres: norm_(corps.apres), apresLigne: l.n, valeurs: vals }); decor = decorDeTexte_(vals);
    } else {
      l = ligneSeq_(g.v, h, cs.i, corps.seq, corps.ligne);
      if (l.err) return refus_('CONFLIT', l.err);
      contenu = ligneTexte_(g, h, l.n); decor = decorDeTexte_(contenu);
      if (direct) {
        supprimerSequence_(base, g, h, cs.i, l.n, contenu, norm_(corps.seq), '', '');
        evenement_({ type: 'suppression', auteur: base.email, seq: norm_(corps.seq), decor: decor, avant: resumeLigne_(contenu) });
        return { ok: true, fait: 'ecrit', ligneSupprimee: l.n };
      }
      extend_(soum, { TYPE: 'suppression de séquence', SEQUENCE: norm_(corps.seq), LIGNE: l.n, COLONNE: '(ligne entière)',
        'TEXTE ACTUEL': resumeLigne_(contenu), 'NOUVEAU TEXTE': '(ligne supprimée)' });
      dn.contenu = contenu;
    }
  }
  soum.ID = nouvelId_(table_(ONGLETS.soum, SOUM_COLS));
  if (lot.plusieurs) dn.envoi = lot.envoi = lot.envoi || soum.ID;   // les champs d'un même clic = un seul envoi
  soum.DONNEES = JSON.stringify(dn);
  lot.soum.push(soum);
  lot.evts.push({ type: type === 'cellule' ? 'proposition' : type === 'ajout' ? 'propAjout' : 'propSuppr', auteur: base.email, id: soum.ID, seq: soum.SEQUENCE, decor: decor,
    colonne: type === 'cellule' ? soum.COLONNE : '', avant: soum['TEXTE ACTUEL'], apres: soum['NOUVEAU TEXTE'] });
  return { ok: true, fait: 'propose', id: soum.ID };
}
/** Case écrite, pour que l'app corrige son affichage sans tout relire. Titre et numéro : si elle les connaît ailleurs, elle relit (version 18). */
function celluleEcrite_(cel, texte) {
  return { ligne: cel.n, col: cel.c, texte: texte, colonne: titre_(cel.g.v[cel.h][cel.c]), seq: norm_(cel.g.v[cel.n - 1][cel.iSeq]) };
}
function titre_(t) { return norm_(t).replace(/\s+/g, ' '); }

function ajouterSequence_(base, g, h, apres, vals, seq, idSoum, propose) {
  var f = g.f, largeur = Math.max(g.v[h].length, 1);
  var row = [];
  for (var i = 0; i < largeur; i++) row.push('');
  g.v[h].forEach(function (nom, i) { var k = titre_(nom); if (k && vals[k] != null) row[i] = texteSaisi_(vals[k]); });
  ecrireJournal_({ EMAIL: base.email, ACTION: 'séquence ajoutée', ONGLET: ONGLETS.dep, LIGNE: apres + 1, COLONNE: '(ligne entière)',
                   AVANT: '', APRES: resumeLigne_(vals), SOUMISSION: idSoum, 'TEXTE PROPOSE': propose, SEQUENCE: seq, DONNEES: JSON.stringify({ valeurs: vals }) });
  f.insertRowAfter(apres);
  var plage = f.getRange(apres + 1, 1, 1, largeur);
  plage.setValues([row.map(brut_)]);
  plage.setBackground(null);       // pas de couleur devinée : l'administrateur colore la ligne dans le dépouillement
  depChange_();
  SpreadsheetApp.flush();
  // ligne telle qu'elle s'affiche, pour que l'app la montre sans relire tout le Sheet (titres : elle relit s'ils ont changé)
  return { apres: apres, valeurs: row, titres: g.v[h].map(titre_) };
}
/**
 * Ligne gardée dans le JOURNAL pour pouvoir la remettre : chaque texte et chaque couleur avec le titre de sa colonne (version 18 ;
 * avant : par position, donc faux si une colonne avait bougé), et la séquence numérotée juste au-dessus.
 */
function gardeLigne_(g, h, iSeq, n) {
  var ligne = g.v[n - 1], fonds = [], cols = [], dessus = '', ecart = 0;
  try { fonds = g.f.getRange(n, 1, 1, Math.max(ligne.length, 1)).getBackgrounds()[0]; } catch (e) {}
  ligne.forEach(function (x, i) {
    var t = norm_(x), c = String(fonds[i] || '').toLowerCase();
    if (c === '#ffffff' || c === 'white') c = '';
    if (t || c) cols.push({ c: titre_(g.v[h][i]), i: i, t: t, f: c });
  });
  for (var r = n - 1; r > h + 1; r--, ecart++) if (norm_(g.v[r - 1][iSeq])) { dessus = norm_(g.v[r - 1][iSeq]); break; }
  return { cols: cols, dessus: dessus, ecart: ecart };
}
function supprimerSequence_(base, g, h, iSeq, n, contenu, seq, idSoum, propose) {
  ecrireJournal_({ EMAIL: base.email, ACTION: 'séquence supprimée', ONGLET: ONGLETS.dep, LIGNE: n, COLONNE: '(ligne entière)',
                   AVANT: resumeLigne_(contenu), APRES: '', SOUMISSION: idSoum, 'TEXTE PROPOSE': propose, SEQUENCE: seq, DONNEES: JSON.stringify(gardeLigne_(g, h, iSeq, n)) });
  g.f.deleteRow(n); depChange_();
  SpreadsheetApp.flush();
}

/* ---------- lire les propositions ---------- */

function propositionDe_(s, i) {
  var a = s.aff[i], x = s.idx, d = s.val[i][x.DATE], dd = s.val[i][x['DECIDE LE']];
  var donnees = donnees_(a[x.DONNEES]);
  return { n: i + 1, id: norm_(a[x.ID]), date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: norm_(a[x.EMAIL]).toLowerCase(), nom: nomDe_(norm_(a[x.EMAIL]).toLowerCase()),
    type: norm_(a[x.TYPE]) || 'cellule', seq: norm_(a[x.SEQUENCE]), ligne: Number(a[x.LIGNE]) || 0, colonne: norm_(a[x.COLONNE]),
    avant: norm_(a[x['TEXTE ACTUEL']]), texte: norm_(a[x['NOUVEAU TEXTE']]), motif: norm_(a[x.MOTIF]), statut: norm_(a[x.STATUT]),
    decidePar: norm_(a[x['DECIDE PAR']]), decideParNom: nomDe_(norm_(a[x['DECIDE PAR']]).toLowerCase()), decideLe: dd instanceof Date ? dd.toISOString() : norm_(a[x['DECIDE LE']]),
    ecrit: norm_(a[x['TEXTE ECRIT']]), commentaires: norm_(a[x.COMMENTAIRES]), donnees: donnees };
}
/**
 * Propositions en attente, en bref (envoyé avec chaque lecture du Sheet : pastilles et compteur). Version 18 : un contributeur ne reçoit
 * que les siennes (décision du 07/12/2026 : celles des autres sont réservées aux administrateurs). Sans base : toutes.
 */
function enAttente_(base) {
  var s = table_(ONGLETS.soum, SOUM_COLS), out = [], moi = base && base.role !== 'administrateur' ? base.email : '';
  for (var i = 1; i < s.aff.length; i++) {
    if (norm_(s.aff[i][s.idx.STATUT]) !== STATUTS.attente) continue;
    var p = propositionDe_(s, i);
    if (moi && p.email !== moi) continue;
    out.push({ id: p.id, type: p.type, seq: p.seq, colonne: p.colonne, email: p.email, nom: p.nom, question: p.donnees.question || '', surColonne: p.donnees.colonne || null });
  }
  return out;
}
/**
 * Les propositions, les plus récentes d'abord : toutes celles en attente (version 18 ; avant, au-delà de 300 elles restaient en attente
 * sans jamais s'afficher), et les 300 dernières décidées. Pour celles en attente : le texte actuel du Sheet et le conflit éventuel.
 */
function listePropositions_() {
  var s = table_(ONGLETS.soum, SOUM_COLS), out = [], decidees = 0;
  for (var i = s.aff.length - 1; i >= 1; i--) {
    if (!norm_(s.aff[i][s.idx.ID])) continue;
    var attente = norm_(s.aff[i][s.idx.STATUT]) === STATUTS.attente;
    if (!attente && ++decidees > 300) continue;
    var p = propositionDe_(s, i);
    if (attente) etatActuel_(p);
    out.push(p);
  }
  return { propositions: out, limite: limite_() };
}
/** Pour une proposition en attente : où elle s'écrirait aujourd'hui et si le Sheet a changé depuis. */
function etatActuel_(p) {
  var sc = p.donnees.seqColonne;
  if (p.type === TYPE_TABLEAU) return;   // version 14 : comparé au dépouillement au moment de « Préparer l'import »
  if (p.type === 'réponse à une question') {
    var q = questionDe_(p), qc = p.donnees.colonne;
    if (!q && !qc) { p.conflit = 'La question n’est plus dans l’onglet QUESTIONS.'; return; }
    p.actuel = q ? norm_(q.a[q.t.idx.REPONSE]) : '';
    p.question = qc ? qc.texte : norm_(q.a[q.t.idx.QUESTION]);
    if (p.actuel !== p.avant) p.conflit = 'La réponse a changé depuis la proposition.';
    else if (qc) { var chg = questionColonneChangee_(sc, p.seq, p.ligne, qc); if (chg) p.conflit = chg; }
    return;
  }
  if (p.type === 'cellule') {
    var c = cellule_(sc, p.seq, p.ligne, p.colonne);
    if (c.err) { p.conflit = c.err; return; }
    p.actuel = c.actuel; p.ligneActuelle = c.n;
    if (c.actuel !== p.avant && c.actuel !== p.texte) p.conflit = 'La cellule a changé depuis la proposition.';
  } else {
    var g = grilleDep_(); if (!g) { p.conflit = 'Onglet DEPOUILLEMENT introuvable.'; return; }
    var h = enTete_(g.v, [sc]); if (h < 0) { p.conflit = 'Colonne « ' + sc + ' » introuvable.'; return; }
    var cs = colonne_(g.v, h, sc); if (cs.err) { p.conflit = cs.err; return; }
    if (p.type === 'ajout de séquence') {
      var deja = existeSeq_(g.v, h, cs.i, p.seq);
      if (deja) { p.conflit = dejaLa_(p.seq, deja); return; }
      var ap = placeProposee_(g, h, cs.i, p.donnees, p.seq);
      if (ap.err) p.conflit = ap.err;
    } else {
      var l = ligneSeq_(g.v, h, cs.i, p.seq, p.ligne);
      if (l.err) { p.conflit = l.err; return; }
      var now = ligneTexte_(g, h, l.n);
      p.actuel = resumeLigne_(now);
      if (!memeContenu_(now, p.donnees.contenu)) p.conflit = 'La ligne a changé depuis la proposition.';
    }
  }
}
function trouverProposition_(id) {
  var s = table_(ONGLETS.soum, SOUM_COLS), i;
  if (!s.ou) { s.ou = {}; for (i = 1; i < s.aff.length; i++) { var k = norm_(s.aff[i][s.idx.ID]); if (k && !s.ou[k]) s.ou[k] = i; } }
  i = s.ou[String(id || '')];
  return i ? { s: s, i: i, p: propositionDe_(s, i) } : null;
}
function majProposition_(s, i, o) {
  delete MEMO_['t:' + s.nom];
  for (var k in o) if (s.idx[k] != null) s.f.getRange(i + 1, s.idx[k] + 1).setValue(o[k] instanceof Date ? o[k] : brut_(o[k]));
}
/** Changement de statut écrit avec le lot (et visible tout de suite pour la suite du même appel). */
function changerStatut_(lot, t, o) {
  lot.statuts.push({ s: t.s, i: t.i, o: o });
  t.s.aff[t.i][t.s.idx.STATUT] = o.STATUT;
}

/* ---------- décider (administrateur) ---------- */

/**
 * corps : {id, decision: 'valider' | 'refuser', texte (corrigé, facultatif), valeurs (ajout corrigé), force}
 * Valider écrit dans le Sheet si rien n'a changé depuis la proposition ; sinon CONFLIT (rien n'est écrit),
 * sauf si l'administrateur confirme en connaissance de cause (force = true, après avoir vu le texte actuel).
 */
function decider_(base, corps) {
  var verrou = verrou_(20000), lot = lotNeuf_(), r;
  try {
    r = deciderDedans_(base, corps, lot);
    if (r.ok) ecrireLot_(lot);
  } finally { verrou.releaseLock(); }
  if (!r.ok) return r;
  return extend_(base, extend_(extend_(r, listePropositions_()), r.question ? questionsListe_() : {}));
}
/**
 * Jalon 4b : « Tout valider (sauf conflits) » / « Tout refuser » (réimport Excel). corps : {ids, decision, textes: {id: texte corrigé}}.
 * Chaque proposition est décidée comme une seule (jamais de force : une proposition en conflit reste en attente).
 * Version 18 : les cases partent en une seule écriture, comme un import (avant : environ 2 secondes par changement).
 * sansListe : l'app envoie un gros fichier en plusieurs fois et ne demande la liste qu'à la fin.
 */
function deciderLot_(base, corps) {
  var ids = (corps.ids || []).slice(0, 1000), out = [];
  if (!ids.length) return refus_('INVALIDE', 'Rien à décider.');
  if (['valider', 'refuser'].indexOf(corps.decision) < 0) return refus_('INVALIDE', 'Décision inconnue.');
  var textes = corps.textes || {}, questions = false;
  var verrou = verrou_(25000), lot = lotNeuf_();
  try {
    for (var i = 0; i < ids.length; i++) {
      var r = deciderDedans_(base, { id: ids[i], decision: corps.decision, texte: textes[ids[i]] }, lot);
      if (r.question) questions = true;
      out.push(r.ok ? { id: ids[i], ok: true, statut: r.statut } : { id: ids[i], ok: false, code: r.code, message: r.message });
    }
    ecrireLot_(lot);
  } finally { verrou.releaseLock(); }
  var rep = { fait: 'lot', resultats: out, attente: enAttente_(base) };
  if (!corps.sansListe) extend_(rep, listePropositions_());
  if (!corps.sansListe || questions) extend_(rep, questionsListe_());
  return extend_(base, rep);
}
/**
 * Décide une proposition (verrou déjà pris). Une case ou un refus est préparé dans le lot ; une réponse, un ajout ou une suppression
 * de séquence est écrit tout de suite, après ce que le lot contient déjà.
 */
function deciderDedans_(base, corps, lot) {
  var t = trouverProposition_(corps.id);
  if (!t) return refus_('INTROUVABLE', 'Proposition introuvable.');
  var p = t.p, decide = { 'DECIDE PAR': base.email, 'DECIDE LE': new Date() };
  if (p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Cette proposition est déjà ' + p.statut + (p.decidePar ? ' (par ' + p.decidePar + ')' : '') + '.');
  // jalon 4b : plus de champ « Raison » (pas de réponse au contributeur à la validation ni au refus)
  if (corps.decision === 'refuser') {
    lot.journal.push({ EMAIL: base.email, ACTION: 'proposition refusée', ONGLET: ONGLETS.soum, LIGNE: t.i + 1, COLONNE: p.colonne,
                       AVANT: p.avant, APRES: '', SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq });
    changerStatut_(lot, t, extend_({ STATUT: STATUTS.refusee }, decide));
    lot.evts.push({ type: 'refusee', auteur: base.email, decideur: base.email, cible: p.email, seq: p.seq, ligne: p.ligne, seqColonne: p.donnees.seqColonne, colonne: p.colonne, avant: p.avant, apres: p.texte,
      quoi: { 'réponse à une question': 'reponse', 'ajout de séquence': 'ajout', 'suppression de séquence': 'suppression' }[p.type] || (p.type === TYPE_TABLEAU ? 'tableau' : 'cellule') });
    return { ok: true, fait: 'refusee', statut: STATUTS.refusee };
  }
  if (corps.decision !== 'valider') return refus_('INVALIDE', 'Décision inconnue.');
  if (p.type === TYPE_TABLEAU) return refus_('INVALIDE', 'Un tableau importé se valide avec « Préparer l’import » (correspondance des colonnes, puis aperçu).');
  if (p.type === 'cellule') return deciderCellule_(base, corps, t, p, lot, decide);
  ecrireLot_(lot);
  if (p.type === 'réponse à une question') return deciderReponse_(base, corps, t, p, decide);
  MEMO_.importEnCours = p.donnees.import || '';
  try { return deciderLigne_(base, corps, t, p, decide); } finally { MEMO_.importEnCours = ''; }
}
function deciderReponse_(base, corps, t, p, decide) {
  var q = questionDe_(p), qc = p.donnees.colonne;
  if (!q && !qc) return refus_('CONFLIT', 'La question n’est plus dans l’onglet QUESTIONS. Rien n’a été écrit.');
  var actuel = q ? norm_(q.a[q.t.idx.REPONSE]) : '', change = qc && !corps.force ? questionColonneChangee_(p.donnees.seqColonne, p.seq, p.ligne, qc) : '';
  if (change) return refus_('CONFLIT', change + ' Rien n’a été écrit.', { avant: p.avant });
  if (actuel !== p.avant && !corps.force) return refus_('CONFLIT', 'La réponse a changé depuis la proposition. Rien n’a été écrit.', { actuel: actuel, avant: p.avant });
  var ecrit = corps.texte != null ? texteSaisi_(corps.texte) : p.texte;
  if (!norm_(ecrit) || ecrit.length > MAX_TEXTE) return refus_('INVALIDE', 'Réponse vide ou trop longue.');
  var statut = norm_(ecrit) !== p.texte ? STATUTS.corrigee : STATUTS.validee;
  if (qc) q = questionColonneEcrite_(p.seq, qc);
  var qid = norm_(q.a[q.t.idx.ID]);
  ecrireJournal_({ EMAIL: base.email, ACTION: statut === STATUTS.corrigee ? 'réponse validée avec correction' : 'réponse validée', ONGLET: ONGLETS.questions, LIGNE: q.i + 1,
    COLONNE: 'REPONSE', AVANT: actuel, APRES: ecrit, SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq, DONNEES: JSON.stringify({ question: qid }) });
  ecrireReponse_(q, ecrit, nomDe_(p.email));
  majProposition_(t.s, t.i, extend_({ STATUT: statut, 'TEXTE ECRIT': ecrit }, decide));
  SpreadsheetApp.flush();
  evenement_({ type: 'reponse', auteur: p.email, decideur: base.email, corrige: statut === STATUTS.corrigee, cible: posePar_(q), seq: p.seq, question: norm_(q.a[q.t.idx.QUESTION]), apres: ecrit });
  return { ok: true, fait: 'validee', statut: statut, question: qid };
}
function deciderCellule_(base, corps, t, p, lot, decide) {
  var c = cellule_(p.donnees.seqColonne, p.seq, p.ligne, p.colonne);
  if (c.err) return refus_('CONFLIT', c.err);
  var ecrit = corps.texte != null ? texteSaisi_(corps.texte) : p.texte, dejaLa = c.actuel === norm_(ecrit);
  if (c.actuel !== p.avant && !dejaLa && !corps.force) {
    return refus_('CONFLIT', 'La cellule a changé dans le dépouillement depuis la proposition. Rien n’a été écrit.', { actuel: c.actuel, avant: p.avant });
  }
  if (ecrit.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long (' + MAX_TEXTE + ' caractères au plus).');
  var statut = norm_(ecrit) !== p.texte ? STATUTS.corrigee : STATUTS.validee;
  if (!dejaLa) {   // la case contient déjà ce texte (validation coupée en route, ou même correction faite à la main) : rien à écrire
    lot.journal.push({ EMAIL: base.email, ACTION: statut === STATUTS.corrigee ? 'proposition validée avec correction' : 'proposition validée',
      ONGLET: ONGLETS.dep, LIGNE: c.n, COLONNE: p.colonne, AVANT: c.actuel, APRES: ecrit, SOUMISSION: p.id, 'TEXTE PROPOSE': p.texte, SEQUENCE: p.seq, IMPORT: p.donnees.import || '' });
    lot.cases.push({ n: c.n, c: c.c, v: brut_(ecrit) });
    c.g.v[c.n - 1][c.c] = ecrit;
  }
  changerStatut_(lot, t, extend_({ STATUT: statut, 'TEXTE ECRIT': ecrit }, decide));
  lot.evts.push({ type: 'validee', auteur: p.email, decideur: base.email, corrige: statut === STATUTS.corrigee, seq: p.seq, decor: decorDeLigne_(c.g, c.h, c.n), colonne: p.colonne, avant: p.avant, apres: ecrit });
  return { ok: true, fait: 'validee', statut: statut, cellule: celluleEcrite_(c, ecrit) };
}
/** Ajout ou suppression d'une séquence. */
function deciderLigne_(base, corps, t, p, decide) {
  var sc = p.donnees.seqColonne, statut = STATUTS.validee, ecrit, ajout = null, supprimee = 0;
  var g = grilleDep_(); if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
  var h = enTete_(g.v, [sc]); if (h < 0) return refus_('CONFLIT', 'Colonne « ' + sc + ' » introuvable.');
  var cs = colonne_(g.v, h, sc); if (cs.err) return refus_('CONFLIT', cs.err);
  if (p.type === 'ajout de séquence') {
    var vals = p.donnees.valeurs || {};
    if (corps.valeurs) {
      vals = {};
      for (var k in corps.valeurs) { var tx = texteSaisi_(corps.valeurs[k]); if (norm_(tx)) vals[titre_(k)] = tx; }
    }
    var nouv = norm_(vals[titre_(sc)]);
    if (!nouv) return refus_('INVALIDE', 'Le numéro de la nouvelle séquence est vide.');
    var deja = existeSeq_(g.v, h, cs.i, nouv);
    if (deja) return refus_('CONFLIT', dejaLa_(nouv, deja) + ' Rien n’a été écrit.');
    var ap = placeProposee_(g, h, cs.i, p.donnees, nouv);
    if (ap.err) return refus_('CONFLIT', ap.err + ' Rien n’a été écrit.');
    ecrit = resumeLigne_(vals);
    if (ecrit !== p.texte) statut = STATUTS.corrigee;
    ajout = ajouterSequence_(base, g, h, ap.n, vals, nouv, p.id, statut === STATUTS.corrigee ? p.texte : '');
  } else {
    var l = ligneSeq_(g.v, h, cs.i, p.seq, p.ligne);
    if (l.err) return refus_('CONFLIT', l.err + ' Rien n’a été supprimé.');
    var now = ligneTexte_(g, h, l.n);
    if (!memeContenu_(now, p.donnees.contenu) && !corps.force) {
      return refus_('CONFLIT', 'La ligne a changé dans le dépouillement depuis la proposition. Rien n’a été supprimé.', { actuel: resumeLigne_(now), avant: p.avant });
    }
    supprimerSequence_(base, g, h, cs.i, l.n, now, p.seq, p.id, '');
    ecrit = '(ligne supprimée)'; supprimee = l.n;
  }
  majProposition_(t.s, t.i, extend_({ STATUT: statut, 'TEXTE ECRIT': ecrit }, decide));
  SpreadsheetApp.flush();
  evenement_({ type: 'validee', quoi: ajout ? 'ajout' : 'suppression', auteur: p.email, decideur: base.email, corrige: statut === STATUTS.corrigee, seq: ajout ? nouv : p.seq, decor: decorDeTexte_(ajout ? vals : now), avant: p.avant, apres: ecrit });
  return { ok: true, fait: 'validee', statut: statut, ligneAjoutee: ajout, ligneSupprimee: supprimee };
}
/** Liste complète des propositions : seulement pour un administrateur. */
function listeSiAdmin_(base) { return base.role === 'administrateur' ? listePropositions_() : {}; }
function retirerProposition_(base, corps) {
  var verrou = verrou_(20000);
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
  return extend_(base, extend_({ fait: 'retiree', attente: enAttente_(base) }, listeSiAdmin_(base)));
}

/* ---------- journal et annulation ---------- */

/**
 * Une ligne du JOURNAL peut-elle être annulée par un administrateur ? (jalon 4b : fiches décors, réponses, questions posées,
 * séquences ajoutées ou supprimées, informations du projet ; les deux dernières seulement si le JOURNAL a gardé de quoi les refaire)
 */
function annulable_(onglet, action, dn) {
  dn = dn || {};
  if (dn.tapee) return true;   // numéro de version tapé
  if (action === ACTION_NUMEROS) return true;
  if (onglet === ONGLETS.dep) return ACTIONS_CELLULE.indexOf(action) >= 0 || action === 'séquence ajoutée' || (action === 'séquence supprimée' && !!(dn.cols || dn.ligne));
  if (onglet === ONGLETS.params) return action === 'informations du projet' && (dn.titre || dn.avant !== undefined);
  if (onglet === ONGLETS.decors) return action === 'fiche décor' || action === 'fiche rattachée';
  if (onglet === ONGLETS.questions) return ACTIONS_REPONSE.indexOf(action) >= 0 || action === 'question posée' || action === 'question rattachée';
  if (onglet === ONGLETS.intentions) return action === ACTION_INTENTION;
  if (onglet === ONGLETS.pdt) return action === 'PDT appliqué' && dn.avant !== undefined;
  return false;
}
var PAGE_JOURNAL = 300;
/** Marque « annulé » d'une écriture : son identifiant (version 18), sinon « J » + son numéro de ligne (écritures plus anciennes). */
function marque_(e) { return e.id || 'J' + e.n; }
/** Écritures annulées : {marque: adresse de la personne qui a annulé}. */
function annulations_(j) {
  var x = j.idx, out = {};
  for (var i = 1; i < j.aff.length; i++) if (norm_(j.aff[i][x.ACTION]) === 'annulation') out[norm_(j.aff[i][x.SOUMISSION])] = norm_(j.aff[i][x.EMAIL]) || '?';
  return out;
}
/** Ligne k (index) du JOURNAL, telle que l'app l'affiche ; null si elle est vide. */
function entree_(j, k, annulees) {
  var x = j.idx, a = j.aff[k], d = j.val[k][x.DATE], action = norm_(a[x.ACTION]);
  if (!action) return null;
  var donnees = donnees_(a[x.DONNEES]);
  var e = { n: k + 1, id: norm_(a[x.ID]), date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: norm_(a[x.EMAIL]).toLowerCase(), action: action,
    onglet: norm_(a[x.ONGLET]), ligne: norm_(a[x.LIGNE]), colonne: norm_(a[x.COLONNE]), avant: norm_(a[x.AVANT]), apres: norm_(a[x.APRES]),
    soumission: norm_(a[x.SOUMISSION]), propose: norm_(a[x['TEXTE PROPOSE']]), seq: numeroActuel_(j, k, norm_(a[x.SEQUENCE])), donnees: donnees, import: norm_(a[x.IMPORT]) };
  if (e.seq !== norm_(a[x.SEQUENCE])) e.seqAlors = norm_(a[x.SEQUENCE]);   // version 19 : la séquence a changé de numéro depuis
  if (action === 'question rattachée') { e.avant = numeroActuel_(j, k, e.avant); e.apres = numeroActuel_(j, k, e.apres); }
  if (donnees.dessus && !Array.isArray(donnees.dessus)) donnees.dessus = numeroActuel_(j, k, donnees.dessus);
  e.annulePar = annulees[marque_(e)] || '';
  e.annulable = annulable_(e.onglet, action, donnees) && !e.annulePar && !(e.onglet === ONGLETS.dep && estRetiree_(e.seq));
  return e;
}
/**
 * Historique : 300 écritures, les plus récentes d'abord. Version 18 : avantLigne = les 300 d'avant cette ligne (« Voir plus ancien »),
 * plusAncien = il en reste ; imports = tous les imports, même très anciens (chacun reste annulable en un clic).
 */
function lireJournal_(corps) {
  var j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j), out = [];
  var debut = Number(corps && corps.avantLigne) || 0, k = (debut > 1 ? Math.min(debut - 1, j.aff.length) : j.aff.length) - 1;
  for (; k >= 1 && out.length < PAGE_JOURNAL; k--) { var e = entree_(j, k, annulees); if (!e) continue; e.nom = nomDe_(String(e.email || '').toLowerCase()); if (e.annulePar) e.annuleParNom = nomDe_(String(e.annulePar).toLowerCase()); out.push(e); if (changeNumeros_(e)) delete e.donnees; }
  return { journal: out, plusAncien: k >= 1, imports: importsDuJournal_(j, annulees) };
}
/** Toutes les écritures faites depuis une date (récap), les plus récentes d'abord. */
function journalDepuis_(t) {
  var j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j), out = [];
  for (var k = j.aff.length - 1; k >= 1; k--) {
    var e = entree_(j, k, annulees);
    if (e && new Date(e.date).getTime() >= t) out.push(e);
  }
  return out;
}
/**
 * Parties du JOURNAL effacées par un tableau qui a tout remplacé (version 19) : [{de, a}], index de lignes, bornes non comprises. Tout ce qui
 * est avant lui (de = 0) ; s'il a été annulé, ce qui a été écrit entre lui et son annulation.
 */
function effacees_(j) {
  var x = j.idx, out = [], par = {};
  for (var k = 1; k < j.aff.length; k++) {
    var action = norm_(j.aff[k][x.ACTION]), z = action === 'annulation' ? par[norm_(j.aff[k][x.SOUMISSION])] : null;
    if (action === ACTION_REMPLACE) out.push(par[norm_(j.aff[k][x.ID])] = { de: 0, a: k });
    else if (z) { z.de = z.a; z.a = k; }
  }
  return out;
}
/**
 * Tous les imports du JOURNAL, le plus récent d'abord : {id, date, email, fichier, membre, n (écritures dans le dépouillement), annulees, etat}.
 * etat : « en cours », « incomplet » (coupé en route ou arrêté faute de temps : il s'annule comme les autres), « annulé », « terminé ».
 * Version 19 : remplace = {avant, lignes} pour un tableau qui a tout remplacé. Les imports qu'il a recouverts sont « remplacé » : ils ne
 * s'annulent plus un par un, c'est lui qu'il faut annuler ; de même pour ceux écrits après lui, s'il a été annulé.
 * Version 20 : couleurs = nombre de cases, pour un tableau dont seules les couleurs ont été reprises.
 */
function importsDuJournal_(j, annulees) {
  var x = j.idx, par = {}, out = [], effacees = effacees_(j);
  for (var k = 1; k < j.aff.length; k++) {
    var a = j.aff[k], id = norm_(a[x.IMPORT]), action = norm_(a[x.ACTION]);
    if (!id || action === 'annulation') continue;
    var g = par[id], dn = null;
    if (!g) {
      var d = j.val[k][x.DATE];
      g = par[id] = { k: k, id: id, date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: norm_(a[x.EMAIL]).toLowerCase(), fichier: '', membre: '', n: 0, annulees: 0, colonnes: [], etat: 'terminé' };
      out.push(g);
    }
    if (action === ACTION_REMPLACE || action === ACTION_COULEURS) {
      dn = donnees_(a[x.DONNEES]);
      extend_(g, { fichier: dn.fichier || '', membre: dn.membre || '', etat: dn.etat || g.etat, n: 1, annulees: annulees[norm_(a[x.ID])] ? 1 : 0, colonnes: dn.colonnes || [] });
      if (action === ACTION_REMPLACE) g.remplace = { avant: dn.avant, lignes: dn.lignes }; else g.couleurs = dn.cases || 0;
      continue;
    }
    if (action === ACTION_IMPORT || !g.fichier) {
      dn = donnees_(a[x.DONNEES]);
      if (dn.fichier) { g.fichier = dn.fichier; g.membre = dn.membre || ''; }
    }
    if (action === ACTION_IMPORT) { g.etat = dn.etat || g.etat; continue; }
    if (norm_(a[x.ONGLET]) !== ONGLETS.dep) continue;
    if (action === 'colonne créée') g.colonnes.push(norm_(a[x.COLONNE]));
    g.n++;
    if (annulees[norm_(a[x.ID]) || 'J' + (k + 1)]) g.annulees++;
  }
  out.forEach(function (g) {
    if (g.etat === 'en cours' && Date.now() - new Date(g.date).getTime() > DUREE_EN_COURS * 1000) g.etat = 'incomplet';
    if (g.n && g.annulees === g.n) g.etat = 'annulé';
    else if (effacees.some(function (z) { return g.k > z.de && g.k < z.a; })) g.etat = 'remplacé';
    delete g.k;
  });
  return out.filter(function (g) { return g.n || g.etat === 'en cours'; }).reverse();
}
/** Écriture du JOURNAL désignée par l'app : par son identifiant, sinon (écriture d'avant la version 18) par son numéro de ligne. */
function trouverEntree_(corps) {
  var j = table_(ONGLETS.journal, JOURNAL_COLS), id = norm_(corps.id), k = -1;
  if (id) { for (var i = 1; i < j.aff.length && k < 0; i++) if (norm_(j.aff[i][j.idx.ID]) === id) k = i; }
  else if (Number(corps.n) > 1 && Number(corps.n) <= j.aff.length) k = Number(corps.n) - 1;
  return k > 0 ? entree_(j, k, annulations_(j)) : null;
}
/**
 * Le texte est-il toujours celui qui avait été écrit ? Pour une écriture d'avant la version 18, Google a pu le transformer
 * (« 14 JUILLET » affiché « 14 juillet ») : majuscules et accents sont alors ignorés.
 */
function memeTexte_(e, actuel, ecrit) { return norm_(actuel) === norm_(ecrit) || (!e.id && plier_(actuel) === plier_(ecrit)); }
/**
 * Annuler une écriture notée dans JOURNAL (id, ou n = numéro de ligne) : le texte d'avant est remis si rien n'a bougé depuis
 * (sinon conflit ; force = l'administrateur confirme après avoir vu l'état actuel). Version 18 : quelle que soit son ancienneté.
 *   - DEPOUILLEMENT : cellule, séquence ajoutée ou supprimée ; DECORS : champ de la fiche ; QUESTIONS : réponse (ou question posée :
 *     la ligne est retirée) ; PARAMETRES : information du projet ; PDT : le PDT d'avant est remis ; INTENTIONS : retirée des décors et des cases.
 */
function annuler_(base, corps) {
  var cellEcrite = null, extra = {}, e;
  var verrou = verrou_(20000);
  try {
    e = trouverEntree_(corps);
    if (!e) return refus_('INTROUVABLE', 'Ligne du journal introuvable.');
    if (e.annulePar) return refus_('DEJA_DECIDE', 'Déjà annulé par ' + e.annulePar + '.');
    if (!e.annulable) return refus_('INVALIDE', 'Cette écriture ne s’annule pas depuis le journal.');
    var r = e.donnees.tapee ? annulerVersion_(base, e, corps.force)
      : e.onglet === ONGLETS.decors ? annulerFiche_(base, e, corps.force)
      : e.onglet === ONGLETS.questions ? annulerQuestion_(base, e, corps.force)
      : e.onglet === ONGLETS.params ? annulerInfo_(base, e, corps.force)
      : e.onglet === ONGLETS.pdt ? annulerPdt_(base, e, corps.force)
      : e.onglet === ONGLETS.intentions ? annulerIntention_(base, e, corps)
      : e.action === ACTION_NUMEROS ? annulerNumeros_(base, e, corps)
      : e.action === 'séquence ajoutée' ? annulerAjout_(base, e, corps)
      : e.action === 'séquence supprimée' ? annulerSuppression_(base, e, corps) : annulerCellule_(base, e, corps);
    if (!r.ok) return r;
    cellEcrite = r.cellule || null; extra = r.extra || {};
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_(extend_({ fait: 'annule', annulee: { n: e.n, par: base.email }, cellule: cellEcrite }, extra), lireJournal_()));
}
function annulerCellule_(base, e, corps) {
  var c = cellule_(corps.seqColonne, e.seq, e.ligne, e.colonne);
  if (c.err) return refus_('CONFLIT', c.err);
  var dejaRemis = c.actuel === e.avant;
  if (!dejaRemis && !memeTexte_(e, c.actuel, e.apres) && !corps.force) return refus_('CONFLIT', 'La cellule a encore changé depuis. Rien n’a été annulé.', { actuel: c.actuel });
  if (!dejaRemis) { c.g.f.getRange(c.n, c.c + 1).setValue(brut_(e.avant)); depChange_(); }
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: c.n, COLONNE: e.colonne, AVANT: c.actuel, APRES: e.avant,
                   SOUMISSION: marque_(e), SEQUENCE: e.seq });
  return { ok: true, cellule: celluleEcrite_(c, e.avant) };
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
  var actuel = resumeLigne_(ligneTexte_(g, h, l.n));
  if (!memeTexte_(e, resumeTrie_(actuel), resumeTrie_(e.apres)) && !corps.force) return refus_('CONFLIT', 'La séquence ' + e.seq + ' a été modifiée depuis son ajout. Rien n’a été annulé.', { actuel: actuel });
  g.f.deleteRow(l.n); depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: l.n, COLONNE: '(ligne entière)', AVANT: actuel, APRES: '(séquence retirée)',
                   SOUMISSION: marque_(e), SEQUENCE: e.seq });
  return { ok: true, extra: { ligneSupprimee: l.n, ligneRetiree: l.n } };
}
/**
 * Où remettre chaque texte (et couleur) d'une ligne supprimée : dans la colonne qui porte aujourd'hui le même titre.
 * Écritures d'avant la version 18 : la ligne était gardée par position ; le résumé « COLONNE : texte » dit de quelle colonne vient
 * chaque texte. Renvoie {places: [{i, t, f}], perdus: [« COLONNE : texte » sans colonne aujourd'hui]}.
 */
function placesGardees_(g, h, e) {
  var dn = e.donnees || {}, tete = g.v[h].map(titre_), places = [], perdus = [];
  var parTitre = function (titre) {
    var out = [];
    tete.forEach(function (x, i) { if (x && plier_(x) === plier_(titre)) out.push(i); });
    return out.length === 1 ? out[0] : -1;
  };
  if (dn.cols) {
    dn.cols.forEach(function (c) {
      var i = c.c ? parTitre(c.c) : tete[c.i] ? -1 : c.i;   // colonne sans titre : à la même place, si elle n'en a toujours pas
      if (i >= 0) places.push({ i: i, t: c.t, f: c.f });
      else if (c.t) perdus.push((c.c || 'colonne sans titre') + ' : ' + c.t);
    });
    return { places: places, perdus: perdus };
  }
  var resume = '\n' + norm_(e.avant) + '\n', bouge = false;
  dn.ligne.forEach(function (t, i) {
    t = norm_(t);
    if (!t) return;
    var dit = function (k) { return !!tete[k] && resume.indexOf('\n' + tete[k] + ' : ' + t + '\n') >= 0; }, ou = [];
    tete.forEach(function (x, k) { if (dit(k)) ou.push(k); });
    var k = dit(i) ? i : ou.length === 1 ? ou[0] : -1;
    if (k !== i) bouge = true;
    if (k >= 0) places.push({ i: k, t: t, f: (dn.fonds || [])[i] });
    else perdus.push(t);
  });
  // couleur d'une case vide : seulement si aucune colonne n'a bougé
  if (!bouge) (dn.fonds || []).forEach(function (c, i) { if (c && String(c).toLowerCase() !== '#ffffff' && !norm_(dn.ligne[i]) && i < tete.length) places.push({ i: i, t: '', f: c }); });
  return { places: places, perdus: perdus };
}
/** Séquence supprimée : la ligne revient (textes et couleurs, colonne par colonne) sous sa voisine d'avant, si le numéro n'a pas été réutilisé. */
function annulerSuppression_(base, e, corps) {
  var g = grilleDep_(), dn = e.donnees || {};
  if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
  if (!dn.cols && !dn.ligne) return refus_('INVALIDE', 'Cette suppression est trop ancienne pour être annulée (contenu non gardé).');
  var h = enTete_(g.v, [corps.seqColonne]);
  var cs = h < 0 ? { err: 'Colonne « ' + corps.seqColonne + ' » introuvable.' } : colonne_(g.v, h, corps.seqColonne);
  if (cs.err) return refus_('CONFLIT', cs.err);
  var deja = e.seq ? existeSeq_(g.v, h, cs.i, e.seq) : '';
  if (deja) return refus_('EXISTE', dejaLa_(e.seq, deja) + ' Rien n’a été annulé.');
  var garde = placesGardees_(g, h, e);
  if (garde.perdus.length && !corps.force) {
    return refus_('CONFLIT', 'Des colonnes de cette séquence ne sont plus dans le dépouillement. Annuler quand même la remet sans ces textes.', { actuel: garde.perdus.join('\n') });
  }
  // place : sous la séquence qui était juste au-dessus ; sinon à son ancien numéro de ligne
  var ancienne = Array.isArray(dn.dessus), dessus = ancienne ? norm_(dn.dessus[cs.i]) : norm_(dn.dessus), apres = -1;
  if (!dessus || plier_(dessus) === plier_(corps.seqColonne)) apres = ancienne && dessus === '' && Number(e.ligne) > h + 2 ? Math.min(Number(e.ligne) - 1, g.v.length) : h + 1 + (Number(dn.ecart) || 0);
  else { var l = ligneSeq_(g.v, h, cs.i, dessus, Number(e.ligne) - 1); if (!l.err) apres = l.n + (Number(dn.ecart) || 0); }
  if (apres < 0) {
    if (!corps.force) return refus_('CONFLIT', 'La séquence ' + dessus + ' (juste au-dessus) n’est plus dans le dépouillement. Annuler quand même la remet à sa ligne d’origine (' + e.ligne + ').', { actuel: 'Séquence ' + dessus + ' introuvable' });
    apres = Math.max(Number(e.ligne) - 1, h + 1);
  }
  apres = Math.min(apres, g.v.length);
  var largeur = Math.max(g.v[h].length, 1), row = [], fonds = [];
  for (var i = 0; i < largeur; i++) { row.push(''); fonds.push(null); }
  garde.places.forEach(function (p) { row[p.i] = p.t; fonds[p.i] = p.f && String(p.f).toLowerCase() !== '#ffffff' ? p.f : null; });
  g.f.insertRowAfter(apres);
  var plage = g.f.getRange(apres + 1, 1, 1, largeur);
  plage.setValues([row.map(brut_)]);
  plage.setBackgrounds([fonds]);
  depChange_();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: apres + 1, COLONNE: '(ligne entière)', AVANT: '', APRES: e.avant,
                   SOUMISSION: marque_(e), SEQUENCE: e.seq });
  return { ok: true, extra: { ligneRemise: apres + 1, ligneAjoutee: { apres: apres, valeurs: row, titres: g.v[h].map(titre_) } } };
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
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.params, LIGNE: e.ligne, COLONNE: e.colonne, AVANT: e.apres, APRES: e.avant, SOUMISSION: marque_(e) });
  return { ok: true, extra: { parametres: lireOnglet_(ONGLETS.params, false).valeurs } };
}
/** Fiche décor : le champ reprend son texte d'avant (ligne retrouvée par LIEU + DECOR, sinon par son numéro). */
function annulerFiche_(base, e, force) {
  var t = table_(ONGLETS.decors, DECORS_COLS), x = t.idx, n = -1;
  var champ = plier_(e.colonne);
  if (e.action === 'fiche rattachée') {
    var d = e.donnees, ou = ligneFiche_(t, d.versLieu, d.versDecor);
    if (ou < 0) return refus_('CONFLIT', 'La fiche de ce décor n’est plus dans l’onglet DECORS.');
    if (ligneFiche_(t, d.lieu, d.decor) >= 0) return refus_('CONFLIT', 'Le décor « ' + e.avant + ' » a de nouveau une fiche. Rien n’a été annulé.');
    renommerFiche_(t, ou, d.lieu, d.decor);
    ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.decors, LIGNE: ou + 1, COLONNE: 'DECOR', AVANT: e.apres, APRES: e.avant, SOUMISSION: marque_(e), SEQUENCE: e.avant });
    return { ok: true, extra: { decors: lireOnglet_(ONGLETS.decors, false).valeurs } };
  }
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
                   SOUMISSION: marque_(e), SEQUENCE: e.seq, DONNEES: JSON.stringify(dn) });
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
  if (e.action === 'question rattachée') {
    var seq = norm_(q.a[x.SEQUENCE]);
    if (seq !== e.apres && !force) return refus_('CONFLIT', 'Cette question a encore changé de séquence depuis. Rien n’a été annulé.', { actuel: 'Séquence ' + seq });
    q.t.f.getRange(q.i + 1, x.SEQUENCE + 1).setValue(brut_(e.avant));
    delete MEMO_['t:' + q.t.nom];
    ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'SEQUENCE', AVANT: seq, APRES: e.avant,
                     SOUMISSION: marque_(e), SEQUENCE: e.avant, DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
    return { ok: true, extra: questionsListe_() };
  }
  if (e.action === 'question posée') {
    var rep = norm_(q.a[x.REPONSE]), txt = norm_(q.a[x.QUESTION]);
    if ((rep || txt !== e.apres) && !force) return refus_('CONFLIT', rep ? 'Cette question a déjà une réponse. Rien n’a été annulé.' : 'La question a changé depuis. Rien n’a été annulé.', { actuel: rep ? 'Réponse : ' + rep : txt });
    q.t.f.deleteRow(q.i + 1);
    delete MEMO_['t:' + q.t.nom];
    ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'QUESTION', AVANT: txt, APRES: '(question retirée)',
                     SOUMISSION: marque_(e), SEQUENCE: e.seq, DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
    return { ok: true, extra: questionsListe_() };
  }
  var actuel = norm_(q.a[x.REPONSE]);
  if (actuel !== e.apres && !force) return refus_('CONFLIT', 'La réponse a encore changé depuis. Rien n’a été annulé.', { actuel: actuel });
  var f = q.t.f, retiree = !norm_(e.avant) && norm_(q.a[x.COLONNE]);   // première réponse à une question d'une colonne : sa ligne n'existait pas
  if (retiree) f.deleteRow(q.i + 1);
  else {
    f.getRange(q.i + 1, x.REPONSE + 1).setValue(brut_(e.avant));
    if (!norm_(e.avant)) { f.getRange(q.i + 1, x['REPONDU PAR'] + 1).setValue(''); f.getRange(q.i + 1, x['REPONDU LE'] + 1).setValue(''); }
  }
  delete MEMO_['t:' + q.t.nom];
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'REPONSE', AVANT: actuel, APRES: e.avant,
                   SOUMISSION: marque_(e), SEQUENCE: e.seq, DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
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
var QUESTIONS_COLS = ['ID', 'SEQUENCE', 'QUESTION', 'POUR', 'POSEE PAR', 'POSEE LE', 'REPONSE', 'REPONDU PAR', 'REPONDU LE', 'EMAIL', 'COLONNE'];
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
/**
 * Version 24 : question écrite dans une colonne QUESTIONS du dépouillement (c : {nom, texte}). Sa réponse a une ligne de l'onglet QUESTIONS, avec le
 * nom de la colonne dans COLONNE ; la case du dépouillement ne change pas. Si le texte de la case change, c'est une autre question.
 */
function questionColonne_(seq, c) {
  var t = table_(ONGLETS.questions, QUESTIONS_COLS), x = t.idx;
  for (var i = 1; i < t.aff.length; i++) {
    var a = t.aff[i];
    if (norm_(a[x.COLONNE]) && plier_(a[x.COLONNE]) === plier_(c.nom) && cleSeq_(a[x.SEQUENCE]) === cleSeq_(seq) && norm_(a[x.QUESTION]) === norm_(c.texte)) return { t: t, i: i, a: a };
  }
  return null;
}
/** La même, avec sa ligne créée si c'est sa première réponse. */
function questionColonneEcrite_(seq, c) {
  var q = questionColonne_(seq, c), pour = ' ' + plier_(c.nom).replace(/[^A-Z]+/g, ' ') + ' ';
  if (q) return q;
  var id = idQuestion_();
  ajouterLigne_(table_(ONGLETS.questions, QUESTIONS_COLS), { ID: id, SEQUENCE: seq, QUESTION: c.texte, POUR: / MES /.test(pour) ? 'MES' : / DECO /.test(pour) ? 'DÉCO' : '', COLONNE: c.nom });
  return trouverQuestion_(id);
}
/** Ce qui empêche de répondre à une question d'une colonne : case introuvable, ou texte changé. '' si tout va bien. */
function questionColonneChangee_(seqColonne, seq, ligne, c) {
  var cel = cellule_(seqColonne, seq, ligne, c.nom);
  return cel.err || (cel.actuel !== norm_(c.texte) ? 'La question a changé dans le dépouillement.' : '');
}
function questionDe_(p) { return p.donnees.colonne ? questionColonne_(p.seq, p.donnees.colonne) : trouverQuestion_(p.donnees.question); }
function idQuestion_() { return 'Q' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + hasard_(2); }
/** Poser une question : tout le monde, sans validation. corps : {seq, question, pour: ['MES', 'DECO']} */
function poserQuestion_(base, corps) {
  var q = texteSaisi_(corps.question);
  if (!norm_(q)) return refus_('INVALIDE', 'Écris la question.');
  if (q.length > 2000) return refus_('INVALIDE', 'Question trop longue (2000 caractères au plus).');
  var seq = norm_(corps.seq);
  if (!seq) return refus_('INVALIDE', 'Séquence manquante.');
  var pour = (corps.pour || []).map(plier_).filter(function (x) { return POUR_VALEURS.indexOf(x) >= 0; });
  if (!pour.length) return refus_('INVALIDE', 'Coche à qui s’adresse la question : la MES, la DÉCO ou les deux.');
  var verrou = verrou_(20000);
  try {
    var reste = resteEnvoi_(base), deja = reste.deja;
    if (reste.refus) return reste.refus;
    var t = table_(ONGLETS.questions, QUESTIONS_COLS);
    var id = idQuestion_();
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
 * corps : {id, reponse, avant (réponse vue par la personne)} ; pour une question d'une colonne du dépouillement (version 24), à la place de id :
 * {seq, seqColonne, ligne, colonne: {nom, texte}}. Réponse changée entre-temps : conflit, rien n'est écrit.
 */
function repondreQuestion_(base, corps) {
  var rep = texteSaisi_(corps.reponse);
  if (!norm_(rep)) return refus_('INVALIDE', 'Écris la réponse.');
  if (rep.length > MAX_TEXTE) return refus_('INVALIDE', 'Réponse trop longue.');
  var verrou = verrou_(20000);
  try {
    var c = corps.colonne ? { nom: norm_(corps.colonne.nom), texte: norm_(corps.colonne.texte) } : null;
    if (c) {
      if (!/QUESTION/.test(plier_(c.nom)) || !c.texte) return refus_('INVALIDE', 'Cette colonne n’est pas une colonne de questions.');
      var change = questionColonneChangee_(corps.seqColonne, norm_(corps.seq), corps.ligne, c);
      if (change) return refus_('QUESTION_CHANGEE', change + ' Rien n’a été écrit. Rafraîchis (page Projet), puis relis la question.');
    }
    var q = c ? questionColonne_(norm_(corps.seq), c) : trouverQuestion_(corps.id);
    if (!q && !c) return refus_('INTROUVABLE', 'Question introuvable dans l’onglet QUESTIONS.');
    var x = table_(ONGLETS.questions, QUESTIONS_COLS).idx, actuel = q ? norm_(q.a[x.REPONSE]) : '', seq = q ? norm_(q.a[x.SEQUENCE]) : norm_(corps.seq), texte = c ? c.texte : norm_(q.a[x.QUESTION]);
    if (actuel !== norm_(corps.avant)) return refus_('CONFLIT', 'Quelqu’un a répondu entre-temps. Lis sa réponse avant d’envoyer la tienne.', { actuel: actuel });
    if (base.role === 'administrateur') {
      if (c) q = questionColonneEcrite_(seq, c);
      ecrireReponse_(q, rep, nomDe_(base.email));
      ecrireJournal_({ EMAIL: base.email, ACTION: 'réponse à une question', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'REPONSE', AVANT: actuel, APRES: rep, SEQUENCE: seq,
                       DONNEES: JSON.stringify({ question: norm_(q.a[x.ID]) }) });
      SpreadsheetApp.flush();
      evenement_({ type: 'reponse', auteur: base.email, cible: posePar_(q), seq: seq, decor: decorDeSeq_(seq), question: texte, apres: rep });
      return extend_(base, extend_({ fait: 'ecrit' }, questionsListe_()));
    }
    var reste = resteEnvoi_(base), deja = reste.deja;
    if (reste.refus) return reste.refus;
    var s = table_(ONGLETS.soum, SOUM_COLS), id = nouvelId_(s);
    ajouterLigne_(s, { ID: id, DATE: new Date(), EMAIL: base.email, TYPE: 'réponse à une question', SEQUENCE: seq, LIGNE: c ? Number(corps.ligne) || '' : q.i + 1,
      COLONNE: 'Question : ' + texte.slice(0, 200), 'TEXTE ACTUEL': actuel, 'NOUVEAU TEXTE': rep, STATUT: STATUTS.attente,
      DONNEES: JSON.stringify(c ? { colonne: c, seqColonne: norm_(corps.seqColonne) } : { question: norm_(q.a[x.ID]) }) });
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
    evenement_({ type: 'propReponse', auteur: base.email, id: id, seq: seq, decor: decorDeSeq_(seq), question: texte, apres: rep });
    return extend_(base, extend_({ fait: 'propose', id: id, attente: enAttente_(base) }, questionsListe_()));
  } finally { verrou.releaseLock(); }
}
function ecrireReponse_(q, rep, qui) {
  var x = q.t.idx, f = q.t.f;
  f.getRange(q.i + 1, x.REPONSE + 1).setValue(brut_(rep));
  f.getRange(q.i + 1, x['REPONDU PAR'] + 1).setValue(brut_(qui));
  f.getRange(q.i + 1, x['REPONDU LE'] + 1).setValue(brut_(dateCourte_(new Date())));
  delete MEMO_['t:' + q.t.nom];
}

/**
 * Version 18 : une question suit le numéro de sa séquence. Si la séquence a été renumérotée, un administrateur la rattache
 * (corps : {id, seq}). Annulable depuis l'Historique.
 */
function rattacherQuestion_(base, corps) {
  var seq = norm_(corps.seq), g = grilleDep_(), h = g ? enTete_(g.v, [corps.seqColonne]) : -1;
  if (h < 0) return refus_('CONFLIT', 'Colonne « ' + norm_(corps.seqColonne) + ' » introuvable dans le dépouillement.');
  var cs = colonne_(g.v, h, corps.seqColonne); if (cs.err) return refus_('CONFLIT', cs.err);
  var ecrite = existeSeq_(g.v, h, cs.i, seq);
  if (!ecrite) return refus_('CONFLIT', 'La séquence ' + seq + ' n’est pas dans le dépouillement.');
  var verrou = verrou_(20000);
  try {
    var q = trouverQuestion_(corps.id);
    if (!q) return refus_('INTROUVABLE', 'Question introuvable dans l’onglet QUESTIONS.');
    var avant = norm_(q.a[q.t.idx.SEQUENCE]);
    ecrireJournal_({ EMAIL: base.email, ACTION: 'question rattachée', ONGLET: ONGLETS.questions, LIGNE: q.i + 1, COLONNE: 'SEQUENCE', AVANT: avant, APRES: ecrite, SEQUENCE: ecrite,
                     DONNEES: JSON.stringify({ question: norm_(q.a[q.t.idx.ID]) }) });
    q.t.f.getRange(q.i + 1, q.t.idx.SEQUENCE + 1).setValue(brut_(ecrite));
    delete MEMO_['t:' + q.t.nom];
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'rattachee' }, questionsListe_()));
}

/* ---------- fiches décors : onglet DECORS, écrites tout de suite ; la dernière écriture l'emporte (jalon 4b) ---------- */

var DECORS_COLS = ['LIEU', 'DECOR', 'ADRESSE', 'CONTACT', 'ACCES', 'PARKING', 'HORAIRES', 'NOTES', 'MODIFIE LE', 'PAR'];
var CHAMPS_DECOR = { adresse: 'ADRESSE', contact: 'CONTACT', acces: 'ACCES', parking: 'PARKING', horaires: 'HORAIRES', notes: 'NOTES' };
/**
 * Ligne de la fiche d'un décor (index), -1 si elle n'existe pas : même LIEU et même DECOR. Version 18 : la fiche d'un décor sans LIEU
 * n'est plus celle d'un autre décor du même nom. sansLieu = le dépouillement n'a pas de colonne LIEU : le nom suffit s'il est unique.
 */
function ligneFiche_(t, lieu, decor, sansLieu) {
  var x = t.idx, nom = [];
  for (var i = 1; i < t.aff.length; i++) {
    if (plier_(t.aff[i][x.DECOR]) !== plier_(decor)) continue;
    if (plier_(t.aff[i][x.LIEU]) === plier_(lieu)) return i;
    nom.push(i);
  }
  return sansLieu && !lieu && nom.length === 1 ? nom[0] : -1;
}
/**
 * corps : {decor, lieu, sansLieu, champs: {adresse, contact, acces, parking, horaires, notes}} (version 18 : seulement les champs modifiés).
 * Jalon 4b (choix de Corentin) : plus de contrôle de conflit, la dernière personne qui enregistre gagne ; chaque champ
 * changé est noté dans JOURNAL et un administrateur peut l'annuler depuis le journal.
 * NOTES : contributeurs et administrateurs seulement (droit noteFiche).
 */
function ficheDecor_(base, corps) {
  var decor = norm_(corps.decor), lieu = norm_(corps.lieu);
  if (!decor) return refus_('INVALIDE', 'Décor manquant.');
  var champs = corps.champs || {};
  var verrou = verrou_(20000);
  var change = [];
  try {
    var t = table_(ONGLETS.decors, DECORS_COLS), x = t.idx, n = ligneFiche_(t, lieu, decor, corps.sansLieu);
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
  evenement_({ type: 'fiche', auteur: base.email, decor: decor, lieu: lieu,
    champs: change.map(function (ch) { return { champ: CHAMPS_DECOR[ch.c], avant: actuel[ch.c], apres: ch.v }; }) });
  return extend_(base, { fait: 'ecrit', decors: lireOnglet_(ONGLETS.decors, false).valeurs });
}

/**
 * Version 18 : une fiche suit le nom de son décor. Si le décor a été renommé dans le dépouillement, un administrateur la rattache.
 * corps : {lieu, decor (écrits sur la fiche), versLieu, versDecor}. Refusé si l'autre décor a déjà une fiche : rien n'est écrasé.
 */
function rattacherFiche_(base, corps) {
  var lieu = norm_(corps.lieu), decor = norm_(corps.decor), versLieu = norm_(corps.versLieu), versDecor = norm_(corps.versDecor);
  if (!decor || !versDecor) return refus_('INVALIDE', 'Décor manquant.');
  var verrou = verrou_(20000);
  try {
    var t = table_(ONGLETS.decors, DECORS_COLS), n = ligneFiche_(t, lieu, decor);
    if (n < 0) return refus_('INTROUVABLE', 'Cette fiche n’est plus dans l’onglet DECORS.');
    if (ligneFiche_(t, versLieu, versDecor) >= 0) return refus_('EXISTE', 'Ce décor a déjà une fiche. Ouvre-la et complète-la à la main à partir de celle-ci.');
    ecrireJournal_({ EMAIL: base.email, ACTION: 'fiche rattachée', ONGLET: ONGLETS.decors, LIGNE: n + 1, COLONNE: 'DECOR', AVANT: nomFiche_(lieu, decor), APRES: nomFiche_(versLieu, versDecor),
                     SEQUENCE: nomFiche_(versLieu, versDecor), DONNEES: JSON.stringify({ lieu: lieu, decor: decor, versLieu: versLieu, versDecor: versDecor }) });
    renommerFiche_(t, n, versLieu, versDecor);
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'rattachee', decors: lireOnglet_(ONGLETS.decors, false).valeurs });
}
function nomFiche_(lieu, decor) { return (lieu ? lieu + ' · ' : '') + decor; }
function renommerFiche_(t, n, lieu, decor) {
  t.f.getRange(n + 1, t.idx.LIEU + 1).setValue(brut_(lieu));
  t.f.getRange(n + 1, t.idx.DECOR + 1).setValue(brut_(decor));
  delete MEMO_['t:' + t.nom];
}

/* ---------- remarques de l'équipe : onglet REMARQUES ---------- */

var REMARQUES_COLS = ['DATE', 'EMAIL', 'NOM', 'CONCERNE', 'MESSAGE'];
function remarque_(base, corps) {
  var m = texteSaisi_(corps.message);
  if (!norm_(m)) return refus_('INVALIDE', 'Message vide.');
  if (m.length > 3000) return refus_('INVALIDE', 'Message trop long.');
  var concerne = texteSaisi_(corps.concerne).slice(0, 200);
  var verrou = verrou_(20000);
  try {
    var t = table_(ONGLETS.remarques, REMARQUES_COLS);
    var n = ajouterLigne_(t, { DATE: new Date(), EMAIL: base.email, NOM: texteSaisi_(corps.nom).slice(0, 100) || nomDe_(base.email), CONCERNE: concerne, MESSAGE: m });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'remarque', ONGLET: ONGLETS.remarques, LIGNE: n, COLONNE: 'MESSAGE', AVANT: '', APRES: m, SEQUENCE: concerne });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'envoyee' });
}

/* ---------- informations du projet (carte Projet) : onglet PARAMETRES, colonnes A et B ---------- */

/** Réglages techniques : jamais modifiables depuis la carte « Informations du projet ». */
var PARAMS_RESERVES = ['EPISODES', "NOMBRE D'EPISODES", 'FILIGRANE', 'DOSSIER SCENARIOS', 'DOSSIER FDS', 'LIMITE ENVOIS PAR JOUR', 'ALERTE A CHAQUE PROPOSITION', 'ADRESSE APP', 'DOSSIER FICHES INTERVENTION', 'DOSSIER PROJET', 'DOSSIER PDT', 'VERSION DEPOUILLEMENT', 'ONGLET QUESTIONS'];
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
  var verrou = verrou_(20000);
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

/* ---------- feuilles de service et plans de travail : dossiers FDS et PDT à côté du Sheet (ou PARAMETRES › DOSSIER FDS, DOSSIER PDT) ---------- */

/**
 * Les deux sortes de PDF que l'app lit et que le script range (version 18 : même code pour les deux).
 * Lectures gardées dans CACHE : <sorte>-<id du PDF>-<date de modification>-r<version du lecteur>.json. Quand le lecteur de l'app
 * s'améliore, son numéro change et les PDF déjà lus sont relus (les lectures d'avant la version 18 n'ont pas de numéro).
 */
var PDFS_LUS = {
  fds: { param: 'DOSSIER FDS', dossier: DOSSIER_FDS, action: 'FDS déposée', un: 'Cette FDS' },
  pdt: { param: 'DOSSIER PDT', dossier: DOSSIER_PDT, action: 'PDT déposé', un: 'Ce PDT' }
};
function dossierPdfs_(quoi, creer) {
  var k = PDFS_LUS[quoi], p = parametre_(k.param);
  if (p) {
    var m = /[-\w]{20,}/.exec(p.replace(/^.*folders\//, ''));
    if (m) { try { return DriveApp.getFolderById(m[0]); } catch (e) { return null; } }
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var parents = DriveApp.getFileById(ss.getId()).getParents();
  if (!parents.hasNext()) return null;
  var parent = parents.next();
  var it = parent.getFoldersByName(k.dossier);
  if (it.hasNext()) return it.next();
  return creer ? parent.createFolder(k.dossier) : null;
}
function cleListe_(quoi) { return 'liste_' + quoi + '18_' + plier_(parametre_(PDFS_LUS[quoi].param)).slice(0, 120); }
/** PDF du dossier (gardé 5 min dans le cache du script ; force = relire le Drive). lus = versions du lecteur qui les ont déjà lus. */
function listePdfs_(quoi, force) {
  var cache = CacheService.getScriptCache(), cle = cleListe_(quoi);
  if (!force) { var c = cache.get(cle); if (c) { try { return JSON.parse(c); } catch (e) {} } }
  var d = dossierPdfs_(quoi, false);
  if (!d) return { dossier: false, files: [] };
  var lus = {}, cc = dossierCache_(d, false), motif = new RegExp('^' + quoi + '-(.+?)(?:-r(\\d+))?\\.json$');
  if (cc) { var it0 = cc.getFiles(); while (it0.hasNext()) { var m = motif.exec(it0.next().getName()); if (m) (lus[m[1]] = lus[m[1]] || []).push(Number(m[2]) || 1); } }
  var out = [], it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() !== MimeType.PDF) continue;
    var maj = f.getLastUpdated().getTime(), l = lus[f.getId() + '-' + maj] || [];
    out.push({ id: f.getId(), name: f.getName(), updated: new Date(maj).toISOString(), maj: maj, url: f.getUrl ? f.getUrl() : '', lu: l.length > 0, lus: l });
  }
  out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  var r = { dossier: true, nom: d.getName(), files: out };
  try { cache.put(cle, JSON.stringify(r), CACHE_LISTES); } catch (e) {}
  return r;
}
/** Un PDF de ce dossier (et seulement de ce dossier). */
function pdfDuDossier_(quoi, id) {
  var d = dossierPdfs_(quoi, false);
  if (!d || !id) return null;
  var f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return null; }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  return dedans && f.getMimeType() === MimeType.PDF && !f.isTrashed() ? { fichier: f, dossier: d } : null;
}
function pdfEnvoye_(quoi, id) {
  var s = pdfDuDossier_(quoi, id), k = PDFS_LUS[quoi];
  if (!s) return refus_('INTROUVABLE', k.un + ' n’est pas dans le dossier ' + k.dossier + '.');
  if (s.fichier.getSize() > MAX_PDF) return refus_('TROP_GROS', 'PDF trop volumineux.');
  return { id: id, base64: Utilities.base64Encode(s.fichier.getBlob().getBytes()) };
}
function nomLecture_(quoi, id, maj, lecteur) { return quoi + '-' + id + '-' + maj + (Number(lecteur) > 1 ? '-r' + Number(lecteur) : '') + '.json'; }
/** Lectures déjà gardées (une seule requête pour toutes), faites par cette version du lecteur : {id: json}. */
function pdfsLus_(quoi, ids, lecteur) {
  var d = dossierPdfs_(quoi, false), out = {}, total = 0;
  var cc = d ? dossierCache_(d, false) : null;
  if (!cc) return out;
  (ids || []).slice(0, 200).forEach(function (o) {
    if (!o || !/^[-\w]+$/.test(String(o.id)) || !/^\d+$/.test(String(o.maj))) return;
    var it = cc.getFilesByName(nomLecture_(quoi, o.id, o.maj, lecteur));
    if (!it.hasNext()) return;
    var t = it.next().getBlob().getDataAsString('UTF-8');
    total += t.length;
    if (total < MAX_LECTURE) out[o.id] = t;
  });
  return out;
}
/** Garde la lecture d'un PDF pour toute l'équipe (administrateur ; efface les anciennes lectures de ce PDF). corps : {id, maj, json, lecteur}. */
function enregistrerPdf_(quoi, corps) {
  var id = corps.id, maj = corps.maj, json = corps.json, s = pdfDuDossier_(quoi, id), k = PDFS_LUS[quoi];
  if (!s || String(s.fichier.getLastUpdated().getTime()) !== String(maj)) return refus_('INTROUVABLE', k.un + ' a changé ou a quitté le dossier.');
  if (typeof json !== 'string' || json.length > (quoi === 'pdt' ? 1000000 : 200000)) return refus_('TROP_GROS', 'Lecture trop volumineuse.');
  try { JSON.parse(json); } catch (e) { return refus_('ERREUR', 'Lecture illisible.'); }
  var verrou = verrou_(20000);
  try {
    var cc = dossierCache_(s.dossier, true), it = cc.getFiles();
    while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf(quoi + '-' + id + '-') === 0) f.setTrashed(true); }
    cc.createFile(nomLecture_(quoi, id, maj, corps.lecteur), json, 'application/json');
    CacheService.getScriptCache().remove(cleListe_(quoi));
  } finally { verrou.releaseLock(); }
  return { enregistre: true };
}
/** Déposer une FDS ou un PDT (administrateur) : un PDF envoyé par l'app, rangé dans son dossier (créé s'il manque). */
function deposerPdf_(quoi, base, corps) {
  var k = PDFS_LUS[quoi], nom = norm_(corps.nom).replace(/[\\\/:*?"<>|]+/g, '-').slice(0, 150);
  if (!/\.pdf$/i.test(nom)) return refus_('INVALIDE', 'Seul un PDF peut être déposé.');
  var octets;
  try { octets = Utilities.base64Decode(String(corps.base64 || '')); } catch (e) { return refus_('INVALIDE', 'Fichier illisible.'); }
  if (!octets.length || octets.length > MAX_FDS) return refus_('TROP_GROS', 'Fichier vide ou trop volumineux (15 Mo au plus).');
  if (String.fromCharCode(octets[0], octets[1], octets[2], octets[3]) !== '%PDF') return refus_('INVALIDE', 'Ce fichier n’est pas un PDF.');
  var verrou = verrou_(20000);
  var f;
  try {
    var d = dossierPdfs_(quoi, true);
    if (!d) return refus_('INTROUVABLE', 'Dossier ' + k.dossier + ' introuvable (le dépouillement doit être rangé dans un dossier).');
    f = d.createFile(Utilities.newBlob(octets, 'application/pdf', nom));
    ecrireJournal_({ EMAIL: base.email, ACTION: k.action, ONGLET: k.dossier, COLONNE: '(fichier)', AVANT: '', APRES: nom });
    CacheService.getScriptCache().remove(cleListe_(quoi));
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'deposee', id: f.getId() }, quoi === 'pdt' ? { pdt: pdtRecus_(true) } : listePdfs_(quoi, true)));
}

/* ---------- version 18 : plan de travail (PDT) ---------- */

/**
 * Onglet PDT : le plan de travail appliqué par un administrateur, une ligne par séquence du plan et par jour (écrit en entier à chaque
 * nouveau PDT). SEQUENCE = numéro du dépouillement auquel la ligne est reliée (vide : pas reliée, signalé dans l'app) ; le reste est
 * recopié du PDF. FICHIER et CLE FICHIER disent de quel PDF il vient.
 */
var PDT_COLS = ['SEQUENCE', 'DATE', 'JOUR', 'VILLE', 'NUMERO PDT', 'DECOR PDT', 'PAGES', 'NOTE', 'VERSION', 'FICHIER', 'CLE FICHIER'];
var PDT_CHAMPS = { seq: 'SEQUENCE', date: 'DATE', jour: 'JOUR', ville: 'VILLE', numero: 'NUMERO PDT', decor: 'DECOR PDT', pages: 'PAGES', note: 'NOTE' };
var MAX_PDT_LIGNES = 4000;
/** PDT en place, pour l'app : {version, fichier, cle, lignes: [{seq, date, jour, ville, numero, decor, pages, note}]} ou null. */
function pdtEnPlace_() {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.pdt);
  if (!f) return null;
  var aff = f.getDataRange().getDisplayValues(), x = {}, lignes = [], v = '', fichier = '', cle = '';
  (aff[0] || []).forEach(function (t, i) { t = plier_(t); if (t && x[t] == null) x[t] = i; });
  for (var i = 1; i < aff.length; i++) {
    var a = aff[i], l = {}, plein = false;
    for (var k in PDT_CHAMPS) { var s = norm_(a[x[PDT_CHAMPS[k]]]); if (s) { l[k] = s; plein = true; } }
    if (!plein) continue;
    lignes.push(l);
    v = v || norm_(a[x.VERSION]); fichier = fichier || norm_(a[x.FICHIER]); cle = cle || norm_(a[x['CLE FICHIER']]);
  }
  return lignes.length ? { version: v, fichier: fichier, cle: cle, lignes: lignes } : null;
}
/** PDF du dossier PDT (administrateur) ; laisses = ceux que l'administrateur a choisi de ne pas appliquer (« Garder la V3.0 »). */
function pdtRecus_(force) {
  var l = listePdfs_('pdt', force), laisses = [];
  try { laisses = JSON.parse(PropertiesService.getScriptProperties().getProperty('PDT_LAISSES') || '[]'); } catch (e) {}
  return { dossier: l.dossier, nom: l.nom || '', files: l.files, laisses: laisses };
}
/** « Garder la V3.0 » : ce PDF n'est plus proposé (corps : {id, maj}). Il reste dans le dossier. */
function garderPdt_(base, corps) {
  var cle = String(corps.id || '') + '-' + String(corps.maj || '');
  if (!/^[-\w]{20,}-\d+$/.test(cle)) return refus_('INVALIDE', 'PDT inconnu.');
  var props = PropertiesService.getScriptProperties(), l = pdtRecus_(false).laisses.filter(function (x) { return x !== cle; });
  props.setProperty('PDT_LAISSES', JSON.stringify([cle].concat(l).slice(0, 30)));
  return extend_(base, { fait: 'garde', pdt: pdtRecus_(false) });
}
/**
 * Appliquer un PDT : l'app l'a lu, l'administrateur a vu ce qui bouge et relié les numéros inconnus.
 * corps : {id, maj, version, lignes: [{seq, date (JJ/MM/AAAA), jour, ville, numero, decor, pages, note}]}.
 * Le PDT d'avant est gardé dans VERSIONS : « Annuler » dans l'Historique le remet.
 */
function appliquerPdt_(base, corps) {
  var s = pdfDuDossier_('pdt', corps.id), version = norm_(corps.version).slice(0, 40), src = Array.isArray(corps.lignes) ? corps.lignes : [];
  if (!s || String(s.fichier.getLastUpdated().getTime()) !== String(corps.maj)) return refus_('INTROUVABLE', 'Ce PDT a changé ou a quitté le dossier.');
  if (!version) return refus_('INVALIDE', 'Indique la version de ce PDT (exemple : 3.1).');
  if (!src.length || src.length > MAX_PDT_LIGNES) return refus_('INVALIDE', src.length ? 'PDT trop long (' + MAX_PDT_LIGNES + ' lignes au plus).' : 'Aucune séquence lue dans ce PDT.');
  var lignes = src.map(function (l) { var o = {}; for (var k in PDT_CHAMPS) { var t = norm_(l && l[k]).slice(0, 300); if (t) o[k] = t; } return o; })
    .filter(function (l) { return l.numero || l.seq; });
  if (lignes.some(function (l) { return l.date && !/^\d{2}\/\d{2}\/\d{4}$/.test(l.date); })) return refus_('INVALIDE', 'Date illisible dans ce PDT.');
  var verrou = verrou_(20000);
  try {
    var avant = pdtEnPlace_(), garde = '';
    if (avant) {
      var d = dossierVersions_(true);
      garde = d ? d.createFile('pdt-' + avant.version.replace(/[^\w.-]+/g, '_') + '-' + Utilities.formatDate(new Date(), fuseau_(), 'yyyy-MM-dd-HHmmss') + '.json', JSON.stringify(avant), 'application/json').getId() : '';
    }
    ecrireJournal_({ EMAIL: base.email, ACTION: 'PDT appliqué', ONGLET: ONGLETS.pdt, COLONNE: '(PDT entier)', AVANT: nomPdt_(avant),
                     APRES: nomPdt_({ version: version, fichier: s.fichier.getName() }), DONNEES: JSON.stringify({ avant: garde, cle: corps.id + '-' + corps.maj }) });
    ecrirePdt_({ version: version, fichier: s.fichier.getName(), cle: corps.id + '-' + corps.maj, lignes: lignes });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'applique', pdt: pdtEnPlace_() });
}
/** « V3.1 · PDT 3.1.pdf » pour l'historique ; un numéro qui n'est pas un chiffre (« bleue ») reste tel quel. */
function nomPdt_(p) { return p ? (/^\d/.test(p.version) ? 'V' : '') + p.version + ' · ' + p.fichier : ''; }
/** Écrit l'onglet PDT en entier (null = vide) : les nouvelles lignes d'abord, puis ce qui dépasse est effacé. */
function ecrirePdt_(p) {
  var t = tete_(ONGLETS.pdt, PDT_COLS), f = t.f, n = Math.max(f.getLastRow() - 1, 0), lignes = p ? p.lignes : [];
  var rows = lignes.map(function (l) {
    var o = { VERSION: p.version, FICHIER: p.fichier, 'CLE FICHIER': p.cle };
    for (var k in PDT_CHAMPS) o[PDT_CHAMPS[k]] = l[k] || '';
    return rangee_(t, o);
  });
  var manque = rows.length + 1 - f.getMaxRows();
  if (manque > 0) f.insertRowsAfter(f.getMaxRows(), manque);
  if (rows.length) f.getRange(2, 1, rows.length, t.largeur).setValues(rows);
  if (n > rows.length) f.getRange(2 + rows.length, 1, n - rows.length, t.largeur).clearContent();
  delete MEMO_['t:' + ONGLETS.pdt];
}
/** Remet le PDT d'avant (gardé dans VERSIONS), si aucun autre n'a été appliqué depuis. */
function annulerPdt_(base, e, force) {
  var actuel = pdtEnPlace_(), avant = null;
  if (actuel && actuel.cle !== e.donnees.cle && !force) return refus_('CONFLIT', 'Un autre PDT a été appliqué depuis. Rien n’a été annulé.', { actuel: nomPdt_(actuel) });
  if (e.donnees.avant) {
    try { avant = JSON.parse(DriveApp.getFileById(e.donnees.avant).getBlob().getDataAsString('UTF-8')); }
    catch (err) { return refus_('INTROUVABLE', 'Le PDT d’avant n’est plus dans le dossier VERSIONS.'); }
  }
  ecrirePdt_(avant);
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.pdt, COLONNE: '(PDT entier)', AVANT: nomPdt_(actuel), APRES: e.avant, SOUMISSION: marque_(e) });
  return { ok: true, extra: { pdt: pdtEnPlace_() } };
}

/* ---------- version 19 : numéros de version tapés par un administrateur (encadrés en haut de l'app) ---------- */

/**
 * Le numéro d'un scénario ou d'un PDT est lu dans le nom du fichier. S'il n'y est pas, ou s'il est faux, un administrateur le tape.
 *   - scénario : propriété du script VERSIONS_SCENARIOS, {clé du PDF (identifiant-date) : numéro}. Un PDF remplacé change de clé : le
 *     numéro tapé pour l'ancien ne lui est jamais donné ;
 *   - PDT : colonne VERSION de l'onglet PDT ;
 *   - dépouillement : PARAMETRES › VERSION DEPOUILLEMENT.
 */
var VERSIONS_DE = { scenario: 'version du scénario', pdt: 'version du PDT', dep: 'version du dépouillement' };
function versionsTapees_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('VERSIONS_SCENARIOS') || '{}'); } catch (e) { return {}; }
}
function clesScenarios_() { return listerScenarios_(SpreadsheetApp.getActiveSpreadsheet()).fichiers.map(function (f) { return f.id + '-' + f.maj; }); }
/** Numéro écrit pour ce document, {quoi, cle} ; null si ce fichier n'est plus celui en place. */
function versionEcrite_(x) {
  if (x.quoi === 'dep') return parametre_(PARAM_VERSION);
  if (x.quoi === 'scenario') return clesScenarios_().indexOf(x.cle) < 0 ? null : versionsTapees_()[x.cle] || '';
  var p = pdtEnPlace_();
  return p && p.cle === x.cle ? p.version : null;
}
function ecrireVersion_(x, version) {
  if (x.quoi === 'dep') return ecrireParametre_(PARAM_VERSION, version);
  if (x.quoi === 'scenario') {
    var avant = versionsTapees_(), garde = {};
    clesScenarios_().forEach(function (c) { var v = c === x.cle ? version : avant[c]; if (v) garde[c] = v; });
    PropertiesService.getScriptProperties().setProperty('VERSIONS_SCENARIOS', JSON.stringify(garde));
    return;
  }
  var t = tete_(ONGLETS.pdt, PDT_COLS), n = t.f.getLastRow() - 1, col = [];
  for (var i = 0; i < n; i++) col.push([brut_(version)]);
  if (n > 0) t.f.getRange(2, t.idx.VERSION + 1, n, 1).setValues(col);
  delete MEMO_['t:' + ONGLETS.pdt];
}
/** Ce que l'app affiche de nouveau après l'écriture de ces numéros. */
function versionsPourApp_(L) {
  var a = function (quoi) { return L.some(function (x) { return x.quoi === quoi; }); }, r = { versions: versionsTapees_() };
  if (a('pdt')) r.pdt = pdtEnPlace_();
  if (a('dep')) r.parametres = lireOnglet_(ONGLETS.params, false).valeurs;
  return r;
}
/** corps : {versions: [{quoi: 'scenario' | 'pdt' | 'dep', cle, nom, version}]} ; version vide = le numéro tapé est retiré. */
function noterVersions_(base, corps) {
  var L = (Array.isArray(corps.versions) ? corps.versions : []).slice(0, 60).map(function (x) {
    x = x || {};
    return { quoi: String(x.quoi || ''), cle: String(x.cle || ''), nom: norm_(x.nom).slice(0, 150), version: texteSaisi_(x.version).replace(/\s+/g, ' ').trim().slice(0, 20) };
  });
  if (!L.length || L.some(function (x) { return !VERSIONS_DE[x.quoi]; })) return refus_('INVALIDE', 'Document inconnu.');
  if (L.some(function (x) { return x.quoi === 'pdt' && !x.version; })) return refus_('INVALIDE', 'Indique la version de ce PDT (exemple : 3.1).');
  var verrou = verrou_(20000);
  try {
    var avant = L.map(versionEcrite_);
    if (avant.indexOf(null) >= 0) return refus_('INTROUVABLE', 'Un de ces fichiers a été remplacé entre-temps. Rafraîchis l’app, puis tape le numéro du nouveau.');
    L.forEach(function (x, i) {
      if (x.version === avant[i]) return;
      ecrireJournal_({ EMAIL: base.email, ACTION: VERSIONS_DE[x.quoi], ONGLET: x.quoi === 'dep' ? ONGLETS.params : x.quoi === 'pdt' ? ONGLETS.pdt : DOSSIER_SCENARIOS,
                       COLONNE: x.quoi === 'dep' ? PARAM_VERSION : x.quoi === 'pdt' ? 'VERSION' : x.nom || '(PDF)', AVANT: avant[i], APRES: x.version, DONNEES: JSON.stringify({ tapee: x.quoi, cle: x.cle }) });
      ecrireVersion_(x, x.version);
    });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'ecrit' }, versionsPourApp_(L)));
}
/** Le numéro d'avant revient, si le même fichier est toujours en place. */
function annulerVersion_(base, e, force) {
  var x = { quoi: e.donnees.tapee, cle: e.donnees.cle || '' }, actuel = versionEcrite_(x);
  if (actuel === null) return refus_('INTROUVABLE', 'Ce fichier a été remplacé depuis : son numéro ne s’affiche plus. Rien n’a été annulé.');
  if (actuel !== e.apres && actuel !== e.avant && !force) return refus_('CONFLIT', 'Le numéro a encore changé depuis. Rien n’a été annulé.', { actuel: actuel });
  ecrireVersion_(x, e.avant);
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: e.onglet, COLONNE: e.colonne, AVANT: actuel, APRES: e.avant, SOUMISSION: marque_(e) });
  return { ok: true, extra: versionsPourApp_([x]) };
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
  var f = d.createFile(nom, JSON.stringify({ date: new Date().toISOString(), sheet: SpreadsheetApp.getActiveSpreadsheet().getName(), dep: dep }), 'application/json');
  CacheService.getScriptCache().remove('liste_photos');
  return { prise: true, nom: nom, id: f.getId() };
}
/** Texte d'un fichier du dossier VERSIONS (et seulement de ce dossier) dont le nom va avec le motif ; '' s'il n'y est plus. */
function texteVersions_(id, motif) {
  var d = dossierVersions_(false), f;
  if (!d || !id) return '';
  try { f = DriveApp.getFileById(String(id)); } catch (e) { return ''; }
  var p = f.getParents(), dedans = false;
  while (p.hasNext()) if (p.next().getId() === d.getId()) dedans = true;
  return dedans && !f.isTrashed() && motif.test(f.getName()) ? f.getBlob().getDataAsString('UTF-8') : '';
}
function lirePhoto_(id) {
  var t = texteVersions_(id, /^depouillement-.+\.json$/);
  return t ? { id: id, json: t } : refus_('INTROUVABLE', 'Photo introuvable.');
}

/* ---------- automatismes (déclencheurs quotidiens) ---------- */

/** Déclencheur de 3 h : photo du dépouillement s'il a changé ; une fois par semaine, copie complète du Sheet. */
function photoQuotidienne() {
  MEMO_ = {};
  Logger.log(JSON.stringify(prendrePhoto_(false)));
  try { Logger.log(JSON.stringify(copieComplete_())); } catch (e) { Logger.log('Copie complète non faite : ' + (e && e.message)); }
  try { Logger.log(JSON.stringify(menageVersions_())); } catch (e) { Logger.log('Ménage des sauvegardes non fait : ' + (e && e.message)); }
}
/**
 * Version 18 : la photo de la nuit ne garde que l'onglet DEPOUILLEMENT. Chaque semaine, le Sheet entier (tous les onglets) est copié
 * dans VERSIONS, sous le nom « Copie complète AAAA-MM-JJ · … ». Version 24 : les anciennes sont rangées par menageVersions_.
 */
var COPIE_JOURS = 7;
function copieComplete_() {
  var d = dossierVersions_(true);
  if (!d) return { copie: false, raison: 'dossier du dépouillement introuvable' };
  var copies = [], it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next(), m = /^Copie complète (\d{4})-(\d{2})-(\d{2}) · /.exec(f.getName());
    if (m) copies.push({ nom: f.getName(), t: new Date(+m[1], +m[2] - 1, +m[3], 12).getTime() });
  }
  copies.sort(function (a, b) { return b.t - a.t; });
  if (copies.length && Date.now() - copies[0].t < (COPIE_JOURS - 0.5) * 86400000) return { copie: false, raison: 'dernière : ' + copies[0].nom };
  var ss = SpreadsheetApp.getActiveSpreadsheet(), nom = 'Copie complète ' + jour_(new Date()) + ' · ' + ss.getName();
  DriveApp.getFileById(ss.getId()).makeCopy(nom, d);
  return { copie: true, nom: nom };
}
/**
 * Version 24 : ménage des vieilles sauvegardes, une fois par semaine après la photo de la nuit (demande de Corentin, 24/12/2026).
 * Tout est gardé 30 jours (et les 8 dernières copies complètes) ; au-delà, la dernière photo et la dernière copie complète de chaque mois.
 * Le reste va à la corbeille de Drive (Google la vide au bout de 30 jours), jamais supprimé directement. Ne sont pas touchés :
 *   - ce qui ne porte pas exactement le nom et le type que le script donne à ses photos et à ses copies, ou appartient à un autre compte ;
 *   - toute sauvegarde citée dans le JOURNAL, même ancienne : un import, une reprise de couleurs ou un PDT s'annule avec elle. Les PDT d'avant
 *     (« pdt-… ») sont tous dans ce cas : le ménage ne les regarde donc pas.
 * Noté dans le JOURNAL avant d'être fait. 40 fichiers par nuit au plus : s'il en reste, la suite est faite la nuit d'après.
 */
var MENAGE_JOURS = 30, MENAGE_COPIES = 8, MENAGE_MAX = 40;
var MENAGE_NOMS = [
  { nom: /^depouillement-(\d{4})-(\d{2})-(\d{2})-\d{4}-[-\w]{1,12}\.json$/, type: 'application/json', garder: 1 },
  { nom: /^Copie complète (\d{4})-(\d{2})-(\d{2}) · /, type: 'application/vnd.google-apps.spreadsheet', garder: MENAGE_COPIES }
];
function menageVersions_() {
  var props = PropertiesService.getScriptProperties(), maintenant = Date.now();
  if (maintenant - (Number(props.getProperty('MENAGE_VERSIONS')) || 0) < 6.5 * 86400000) return { menage: false, raison: 'déjà fait cette semaine' };
  var d = dossierVersions_(false), moi = proprietaire_(), journal = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.journal);
  if (!d || !moi || !journal) return { menage: false, raison: 'dossier VERSIONS, compte ou JOURNAL introuvable' };
  var aMoi = function (f) { try { return String(f.getOwner().getEmail()).toLowerCase() === moi; } catch (e) { return false; } };
  var limite = jour_(new Date(maintenant - MENAGE_JOURS * 86400000)), sortes = MENAGE_NOMS.map(function () { return []; }), it = d.getFiles();
  while (it.hasNext()) {
    var f = it.next(), nom = f.getName();
    MENAGE_NOMS.forEach(function (s, i) { var m = s.nom.exec(nom); if (m && f.getMimeType() === s.type && aMoi(f)) sortes[i].push({ f: f, nom: nom, jour: m[1] + '-' + m[2] + '-' + m[3], mois: m[1] + '-' + m[2] }); });
  }
  var vieux = [];
  sortes.forEach(function (L, i) {
    var mois = {};
    L.sort(function (a, b) { return a.nom < b.nom ? 1 : a.nom > b.nom ? -1 : 0; }).forEach(function (x, n) {   // les plus récentes d'abord
      var derniereDuMois = !mois[x.mois]; mois[x.mois] = true;
      if (n >= MENAGE_NOMS[i].garder && !derniereDuMois && x.jour < limite) vieux.push(x);
    });
  });
  if (vieux.length) {
    var cites = journal.getDataRange().getDisplayValues().map(function (l) { return l.join(' '); }).join(' ');
    vieux = vieux.filter(function (x) { return cites.indexOf(x.f.getId()) < 0; }).sort(function (a, b) { return a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0; });
  }
  var ranger = vieux.slice(0, MENAGE_MAX), reste = vieux.length > MENAGE_MAX;
  if (ranger.length) {
    var dit = function (n) { return n + ' ancienne' + (n > 1 ? 's' : '') + ' sauvegarde' + (n > 1 ? 's' : '') + ' (' + ranger[0].jour + (n > 1 ? ' à ' + ranger[ranger.length - 1].jour : '') + ') mise' + (n > 1 ? 's' : '') + ' à la corbeille de Drive'; };
    var verrou = verrou_(20000), rates = 0;
    try {
      var ligne = ecrireJournal_({ EMAIL: moi, ACTION: 'ménage des sauvegardes', ONGLET: DOSSIER_VERSIONS, COLONNE: '(sauvegardes)', APRES: dit(ranger.length), DONNEES: JSON.stringify({ fichiers: ranger.map(function (x) { return x.nom; }) }) });
      SpreadsheetApp.flush();
      ranger.forEach(function (x) { try { x.f.setTrashed(true); } catch (e) { rates++; } });
      if (rates) { var t = tete_(ONGLETS.journal, JOURNAL_COLS); t.f.getRange(ligne, t.idx.APRES + 1).setValue(dit(ranger.length - rates) + ' ; ' + rates + ' refusée' + (rates > 1 ? 's' : '') + ' par Google'); }
    } finally { verrou.releaseLock(); }
    CacheService.getScriptCache().remove('liste_photos');
  }
  if (!reste) props.setProperty('MENAGE_VERSIONS', String(maintenant));
  return { menage: true, rangees: ranger.length, reste: reste };
}

/* =====================================================================================
 * E-mails (version 25) : à valider, demandes d'accès, changements par décor, récap de 7 h, réponses, refus, invitation, « Mes e-mails »
 * Textes validés par Corentin dans son canevas (26/12/2026). Règles :
 *   - administrateur : toujours les propositions à valider et les demandes d'accès ; chef déco : les propositions en attente, pour information ;
 *   - changements : Toutes, Ce qui me concerne (décors suivis) ou Aucune, groupés par décor ; plus d'e-mail « proposition validée » ;
 *   - récap : tout le monde y est inscrit au départ, à 7 h ;
 *   - près de la limite de Google (100 destinataires par jour), à valider, accès et récap passent d'abord ; les changements attendent le récap ;
 *   - une personne qui a activé les notifications reçoit une notification à la place (sauf récap, invitation et demande d'accès).
 * ===================================================================================== */

var ALERTES_VALEURS = { 'TOUTES': 'toutes', 'ME CONCERNE': 'concerne', 'SEULEMENT CE QUI ME CONCERNE': 'concerne', 'CONCERNE': 'concerne', 'AUCUNE': 'aucune' };
var ALERTES_ECRIT = { toutes: 'TOUTES', concerne: 'ME CONCERNE', aucune: 'AUCUNE' };
var GROUPE_CALME = 10 * 60 * 1000;   // alertes : envoi après 10 min sans nouvel événement…
var GROUPE_MAX = 30 * 60 * 1000;     // … et au plus tard 30 min après le premier
var ABANDON_ENVOI = 3 * 24 * 3600 * 1000;   // un envoi important refusé faute de quota est retenté pendant 3 jours
var MARGE_QUOTA = 10;                // e-mails gardés pour « à valider » et les accès, en plus de ceux du récap
var MAX_PAR_DECOR = 10, MAX_LIGNES_MAIL = 60, MAX_TEXTE_MAIL = 600;   // Gmail coupe un e-mail trop lourd

/** Récap pour tout le monde, à 7 h ; tous les changements pour un administrateur et le chef déco, ceux des décors suivis pour les autres. */
var HEURE_RECAP_DEFAUT = 7;
function prefsDefaut_(p) { return { recap: true, alertes: p.role === 'administrateur' || p.chef ? 'toutes' : 'concerne' }; }
/** Heure écrite (« 7 », « 7 h », « 07:00 », « 7h30 » = 7) ; vide ou illisible = 7 h. Google déclenche à l'heure près. */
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
  var d = prefsDefaut_(p), r = plier_(p.recapEcrit), a = plier_(p.alertesEcrit);
  return {
    recap: /^(OUI|O|YES|1|VRAI|TRUE)$/.test(r) ? true : /^(NON|N|NO|0|FAUX|FALSE)$/.test(r) ? false : d.recap,
    alertes: ALERTES_VALEURS[a] || d.alertes,
    heure: heureLue_(p.heureEcrit),
    decors: decorsLus_(p.decorsEcrit),
    defaut: !r && !a,
    chef: estChef_(p)
  };
}
/** Chef déco (case de l'écran Personnes) : les e-mails d'un administrateur sans les demandes d'accès, et sans rien pouvoir décider. */
function estChef_(p) { return !!p.chef && p.role !== 'administrateur'; }
function prefsDe_(email) {
  var p = lirePersonnes_().filter(function (x) { return x.email === email; })[0];
  return p ? prefs_(p) : null;
}
/**
 * « Mes e-mails » (page Projet) : chacun lit et change ses propres choix. corps : {recap: true|false, alertes: toutes|concerne|aucune,
 * heure: 0 à 23 (récap), decors: [noms de décors suivis]} (sans aucun de ces champs : lecture seule).
 * Un administrateur change ceux des autres dans le Sheet (colonnes RECAP, ALERTES, HEURE RECAP, DECORS SUIVIS).
 */
function mesEmails_(base, corps) {
  if (corps.recap != null || corps.alertes != null || corps.heure != null || corps.decors != null) {
    var verrou = verrou_(20000);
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
      f.getRange(p.ligne, 5, 1, 4).setValues([[recap ? 'OUI' : 'NON', ALERTES_ECRIT[al], heure + ' h', brut_(decors.join('\n'))]]);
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
/** E-mails à garder pour ce qui passe d'abord : le prochain récap, et une marge. */
function reserveQuota_() {
  if (MEMO_.reserve == null) MEMO_.reserve = Math.min(60, lirePersonnes_().filter(function (p) { return p.role && prefs_(p).recap; }).length + MARGE_QUOTA);
  return MEMO_.reserve;
}

function projetNom_() { return parametre_('TITRE') || SpreadsheetApp.getActiveSpreadsheet().getName(); }
/** Lien direct dans l'app (PARAMETRES › ADRESSE APP) ; vide si l'adresse n'est pas renseignée. */
function lienApp_(hash) {
  var a = parametre_('ADRESSE APP');
  if (!a) return '';
  a = a.replace(/#.*$/, '');
  return hash ? a + '#' + hash : a;
}
function hashSeq_(seq) { return 'seq-' + String(seq || '').toUpperCase().replace(/[\s.\-_]+/g, '').replace(/[^A-Za-z0-9-]/g, ''); }
/** Page d'un décor, comme l'app la nomme : lieu et décor. Sans lieu connu, celui de la première ligne du dépouillement qui porte ce décor. */
function hashDecor_(decor, lieu) {
  if (lieu == null) lieu = lieuDuDecor_(decor);
  return 'decor-' + (((lieu ? lieu + ' ' : '') + decor).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'sans-decor');
}
function lieuDuDecor_(decor) {
  try {
    var g = grilleDep_(), h = g ? enTete_(g.v, ['DECOR']) : -1; if (h < 0) return '';
    var tete = g.v[h].map(plier_), iD = tete.indexOf('DECOR'), iL = tete.indexOf('VILLE');
    if (iL < 0) iL = tete.indexOf('LIEU');
    if (iL < 0) return '';
    for (var i = h + 1; i < g.v.length; i++) if (plier_(g.v[i][iD]) === plier_(decor)) return norm_(g.v[i][iL]);
  } catch (e) {}
  return '';
}
function escHtml_(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function pluriel_(n, mot, mots) { return n + ' ' + (n > 1 ? mots || mot + 's' : mot); }
function vide_(t) { return norm_(t) ? norm_(t) : '(vide)'; }
function guillemets_(t) { return '« ' + norm_(t) + ' »'; }
function sansDoublon_(l) { var vu = {}; return l.filter(function (d) { var k = plier_(d); if (!k || vu[k]) return false; vu[k] = 1; return true; }); }
/** « GARAGE, HOTEL » ; au-delà de trois : « GARAGE, HOTEL, PARKING et 4 autres ». */
function nomsDecors_(l, max) {
  max = max || 3; l = sansDoublon_(l);
  return l.length <= max ? l.join(', ') : l.slice(0, max).join(', ') + ' et ' + pluriel_(l.length - max, 'autre');
}
/** « qu’Ada », « que Cléo ». */
function que_(nom) { return /^[AEIOU]/.test(plier_(nom)) ? 'qu’' + nom : 'que ' + nom; }

/* ---------- mise en page commune ---------- */

/**
 * Un e-mail : {sujet, titre, intro: [phrases], blocs, bouton: {texte, hash}, pied: phrase, simple (sans « Réponds dans l'app »)}.
 * Un bloc : {carte: [ligne]} (encadré), {bande: titre, lignes: [ligne], reste: phrase} (un décor et ses changements) ou {texte: phrase}.
 * Une ligne : {label, info, avant, decor, qui}. L'information d'abord, l'ancien texte dessous, puis le décor, puis la personne et la séquence.
 */
var STYLE = { p: 'margin:0;font-size:16px;line-height:23px;color:#3A414B', label: 'margin:0;font-size:15px;line-height:20px;color:#1F4FD8;font-weight:bold', petit: 'margin:0;font-size:15px;line-height:22px;color:#3A414B' };
function corte_(t) { t = norm_(t); return t.length > MAX_TEXTE_MAIL ? t.slice(0, MAX_TEXTE_MAIL).replace(/\s+\S*$/, '') + '…' : t; }
function htmlTexte_(t) { return escHtml_(t).replace(/\n/g, '<br>'); }
function ligneHtml_(l, taille, dessus) {
  var p = function (style, t) { return '<p style="' + style + '">' + htmlTexte_(t) + '</p>'; }, h = '';
  if (l.label) h += p(STYLE.label, l.label);
  if (l.info) h += p('margin:0;padding-top:3px;font-size:' + taille + 'px;line-height:' + (taille + 7) + 'px;color:#111418;font-weight:bold', corte_(l.info));
  if (l.avant) h += p(STYLE.p + ';padding-top:3px', corte_(l.avant));
  if (l.decor && !dessus) h += '<div style="margin-top:14px;border-top:1px solid #D3D7DD;padding-top:14px">' + p('margin:0;font-size:17px;line-height:24px;color:#111418;font-weight:bold', l.decor) + (l.qui ? p(STYLE.p, l.qui) : '') + '</div>';
  else if (l.qui) h += p(STYLE.p + ';padding-top:3px', l.qui);
  return h;
}
function blocHtml_(b) {
  if (b.texte) return '<p style="' + STYLE.p + ';padding-top:20px">' + htmlTexte_(b.texte) + '</p>';
  if (b.carte) return '<div style="margin-top:20px;border:1px solid #B9BEC9;border-radius:8px;padding:18px 20px">' + b.carte.map(function (l, i) {
    return (i ? '<div style="margin-top:14px;border-top:1px solid #D3D7DD;padding-top:14px">' : '<div>') + ligneHtml_(l, i ? 18 : 20) + '</div>'; }).join('') + '</div>';
  return '<div style="margin-top:20px"><h2 style="margin:0;font-size:20px;line-height:26px;color:#111418;background:#E3EAFF;padding:10px 14px;border-radius:6px">' + escHtml_(b.bande) + '</h2>' +
    b.lignes.map(function (l, i) { return '<div style="margin-top:14px' + (i ? ';border-top:1px solid #D3D7DD;padding-top:14px' : '') + '">' + ligneHtml_(l, 18, true) + '</div>'; }).join('') +
    (b.reste ? '<p style="' + STYLE.p + ';padding-top:14px">' + escHtml_(b.reste) + '</p>' : '') + '</div>';
}
function mailHtml_(m) {
  var u = m.bouton && lienApp_(m.bouton.hash), r = lienApp_('projet');
  return '<div lang="fr" style="max-width:600px;font-family:Arial,Helvetica,sans-serif;color:#111418;background:#ffffff;padding:8px 4px 24px">' +
    '<h1 style="margin:0;font-size:26px;line-height:33px;color:#111418">' + escHtml_(m.titre) + '</h1>' +
    (m.intro || []).map(function (t) { return '<p style="margin:0;padding-top:4px;font-size:17px;line-height:25px;color:#3A414B">' + htmlTexte_(t) + '</p>'; }).join('') +
    (m.blocs || []).map(blocHtml_).join('') +
    (u ? '<div style="margin-top:20px"><a href="' + escHtml_(u) + '" style="display:inline-block;background:#1F4FD8;color:#ffffff;text-decoration:none;font-size:17px;line-height:22px;font-weight:bold;padding:14px 28px;border-radius:6px">' + escHtml_(m.bouton.texte) + '</a></div>'
      : m.bouton ? '<p style="' + STYLE.p + ';padding-top:20px">' + SANS_ADRESSE + '</p>' : '') +
    (m.apres || []).map(function (t) { return '<p style="' + STYLE.p + ';padding-top:20px">' + htmlTexte_(t) + '</p>'; }).join('') +
    '<div style="margin-top:24px;border-top:1px solid #D3D7DD;padding-top:14px">' + '<p style="' + STYLE.petit + '">' + escHtml_(m.pied) + '</p>' +
    (m.simple ? '' : '<p style="' + STYLE.petit + '">' + PIED_REPONDRE + '</p>' + (r ? '<a href="' + escHtml_(r) + '" style="font-size:15px;line-height:22px;color:#1F4FD8">Régler mes e-mails</a>' : '')) + '</div></div>';
}
var SANS_ADRESSE = 'Ouvre l’app du dépouillement pour voir le détail.', PIED_REPONDRE = 'Réponds dans l’app, pas à ce mail.';
/** Le même contenu en texte, pour les messageries qui n'affichent pas la mise en page. */
function mailTexte_(m) {
  var u = m.bouton && lienApp_(m.bouton.hash), r = lienApp_('projet');
  var ligne = function (l, sansDecor) { return [l.label, l.info && corte_(l.info), l.avant && corte_(l.avant), sansDecor ? '' : l.decor, l.qui].filter(Boolean).join('\n'); };
  return [m.titre].concat(m.intro || [], (m.blocs || []).map(function (b) {
    if (b.texte) return b.texte;
    if (b.carte) return b.carte.map(function (l) { return ligne(l); }).join('\n');
    return [b.bande].concat(b.lignes.map(function (l) { return ligne(l, true); }), b.reste || []).join('\n\n');
  }), u ? m.bouton.texte + ' : ' + u : m.bouton ? SANS_ADRESSE : [], m.apres || [], [[m.pied].concat(m.simple ? [] : [PIED_REPONDRE], !m.simple && r ? ['Régler mes e-mails : ' + r] : []).join('\n')]).join('\n\n');
}
/** Envoie un e-mail : 'ok', 'quota' (limite du jour atteinte, rien n'est parti) ou 'erreur'. */
function envoyerMail_(a, m) {
  var q = quota_();
  if (q !== null && q < 1) { Logger.log('Quota Gmail atteint : e-mail non envoyé (' + m.sujet + ')'); return 'quota'; }
  try {
    MailApp.sendEmail({ to: a, subject: m.sujet.replace(/\s+/g, ' ').slice(0, 200), body: mailTexte_(m), name: 'Dépouillement ' + projetNom_(), htmlBody: mailHtml_(m) });
    return 'ok';
  } catch (e) { Logger.log('E-mail non envoyé : ' + e.message); return 'erreur'; }
}

/* ---------- événements : chaque écriture est notée, puis envoyée groupée ---------- */

/**
 * Un événement : {type, auteur (qui a fait ou proposé), decideur (qui a validé), corrige, cible (personne concernée), seq, decor, lieu, colonne, avant,
 * apres, question, texte, id (proposition, note)…}. Une propriété du script par événement, envoyée par envoyerAlertes.
 * dest : [adresses] et tard : date, pour un envoi remis à plus tard. Automatismes pas installés : envoyé tout de suite.
 */
function evenement_(e) {
  try {
    e.t = Date.now();
    e.nom = e.nom || nomDe_(e.auteur);
    ['avant', 'apres', 'texte', 'question'].forEach(function (k) { if (e[k] != null) e[k] = String(e[k]).slice(0, 1000); });
    if (e.champs) e.champs = e.champs.slice(0, 6).map(function (c) { return { champ: c.champ, avant: String(c.avant || '').slice(0, 400), apres: String(c.apres || '').slice(0, 400) }; });
    if (!alertesDifferees_()) { distribuer_([e]); ecrireEnvois_(); return; }
    garderEvenement_(e);
  } catch (err) { Logger.log('Alerte non notée : ' + (err && err.message)); }
}
function alertesDifferees_() { return PropertiesService.getScriptProperties().getProperty('ALERTES_DIFFEREES') === '1'; }
function garderEvenement_(e) { PropertiesService.getScriptProperties().setProperty('AL_' + e.t + '_' + Math.floor(Math.random() * 1e9), JSON.stringify(e)); }
/**
 * Un clic peut écrire des centaines de cases (gros Excel validé). Au-delà de 20 événements, un seul par sorte et par personne concernée,
 * avec les décors touchés : les personnes qui suivent un de ces décors sont prévenues comme avant.
 */
function signaler_(evts) {
  if (evts.length <= 20) { evts.forEach(evenement_); return; }
  var par = {}, ordre = [];
  evts.forEach(function (e) {
    var k = e.type + '|' + (e.cible || '') + '|' + e.auteur, g = par[k];
    if (!g) { g = par[k] = { type: 'lot', quoi: e.type, auteur: e.auteur, decideur: e.decideur || '', cible: e.cible || '', n: 0, corriges: 0, decors: [], ids: [] }; ordre.push(g); }
    g.n++; if (e.corrige) g.corriges++;
    if (e.id && g.ids.length < 100) g.ids.push(e.id);
    var d = decorEvt_(e);
    if (d && g.decors.indexOf(d) < 0 && g.decors.length < 60) g.decors.push(d);
  });
  ordre.forEach(evenement_);
}
/**
 * Déclencheur toutes les 5 minutes : remet le tableau de consultation à jour (version 23), suit les notifications déjà parties (version 26), puis envoie
 * les alertes quand 10 min se sont passées sans événement, ou 30 min après le premier. Une note de repérage part au premier passage.
 */
function envoyerAlertes() {
  MEMO_ = {};
  try { recopierConsultation_(false); } catch (e) { Logger.log('Tableau de consultation : ' + (e && e.message || e)); }
  var props = PropertiesService.getScriptProperties();
  var cles = Object.keys(props.getProperties()), a = function (debut) { return cles.some(function (k) { return k.indexOf(debut) === 0; }); };
  if (a('RX_') || a('SU_')) { try { suivreEnvois_(); } catch (e) { Logger.log('Suivi des notifications : ' + (e && e.message || e)); } }
  if (!a('AL_')) return;
  var evts = [], verrou;
  try { verrou = verrou_(20000); } catch (e) { return; }   // un import est en cours : les événements restent, prochain passage dans 5 minutes
  try {
    var tout = props.getProperties(), maintenant = Date.now(), frais = [], prets = [];
    Object.keys(tout).filter(function (k) { return k.indexOf('AL_') === 0; }).forEach(function (k) {
      var e = donnees_(tout[k]);
      if (!e.type) { props.deleteProperty(k); return; }
      if (e.tard) { if (e.tard <= maintenant) prets.push({ k: k, e: e }); } else (e.type === 'note' ? prets : frais).push({ k: k, e: e });
    });
    var ts = frais.map(function (x) { return x.e.t; });
    if (frais.length && (maintenant - Math.max.apply(null, ts) >= GROUPE_CALME || maintenant - Math.min.apply(null, ts) >= GROUPE_MAX)) prets = prets.concat(frais);
    prets.forEach(function (x) { evts.push(x.e); props.deleteProperty(x.k); });
  } finally { verrou.releaseLock(); }
  evts.sort(function (a, b) { return a.t - b.t; });
  if (!evts.length) return;
  try { distribuer_(evts); } finally { ecrireEnvois_(true); }
}
function decorEvt_(e) {
  if (e.decor) return e.decor;
  if (!e.seq) return '';
  MEMO_.decorSeq = MEMO_.decorSeq || {};
  if (!(e.seq in MEMO_.decorSeq)) MEMO_.decorSeq[e.seq] = decorDeSeq_(e.seq);
  return MEMO_.decorSeq[e.seq];
}

/* ---------- qui reçoit quoi ---------- */

/**
 * Sorte d'envoi d'un événement pour une personne, ou '' si elle ne le reçoit pas : valider (administrateurs), attente (chef déco), acces, note, tableau,
 * refusee, reponse, remplacement, changement.
 */
function sortePour_(e, p, pr) {
  if (e.dest && e.dest.indexOf(p.email) < 0) return '';
  var admin = p.role === 'administrateur', type = e.type === 'lot' ? e.quoi : e.type;
  if (/^prop/.test(type) || type === 'import') return e.auteur === p.email ? '' : admin ? 'valider' : estChef_(p) ? 'attente' : '';
  if (type === 'acces' || type === 'note' || type === 'tableau') return admin && e.auteur !== p.email ? type : '';
  if (e.decideur === p.email) return '';
  if (e.auteur === p.email && !(e.corrige || e.corriges)) return '';
  if (pr.alertes === 'aucune') return '';
  if (type === 'refusee') return e.cible === p.email ? 'refusee' : '';
  if (type === 'reponse' && e.cible === p.email && e.auteur !== p.email) return 'reponse';
  if (type === 'remplacement') return 'remplacement';
  if (pr.alertes === 'toutes' || e.auteur === p.email || (e.cible && e.cible === p.email)) return 'changement';
  var suivis = clesDecors_(pr.decors);
  return decorsEvt_(e).some(function (d) { return suivis[plier_(d)]; }) ? 'changement' : '';
}
function clesDecors_(l) { var o = {}; l.forEach(function (d) { o[plier_(d)] = 1; }); return o; }
function decorsEvt_(e) { return e.decors ? e.decors : [decorEvt_(e)].filter(Boolean); }
/** Ce qui est décidé, accepté ou rangé depuis n'est plus à annoncer. Un lot garde ce qui reste à valider. */
function encoreUtile_(e) {
  var type = e.type === 'lot' ? e.quoi : e.type;
  try {
    if (/^prop/.test(type) || type === 'import' || type === 'tableau') {
      var att = attenteParId_(), ids = att.ids;
      if (type === 'import') { if (!e.id) return true; e.n = att.imports[e.id] || 0; return e.n > 0; }
      if (e.type === 'lot') { if (e.n > e.ids.length) return true; e.n = e.ids.filter(function (i) { return ids[i]; }).length; return e.n > 0; }
      return !e.id || !!ids[e.id];
    }
    if (type === 'acces') return demandesEnAttente_().some(function (d) { return d.email === e.auteur; });
    if (type === 'note' && e.id && e.texte) { var x = trouverNote_(e.id); return !!x && !x.note.fini; }
  } catch (err) { Logger.log('Vérification avant envoi : ' + (err && err.message || err)); }
  return true;
}
/** Propositions en attente : {ids: {id: 1}, imports: {import: combien}}. */
function attenteParId_() {
  if (MEMO_.attenteIds) return MEMO_.attenteIds;
  var s = table_(ONGLETS.soum, SOUM_COLS), o = { ids: {}, imports: {} };
  for (var i = 1; i < s.aff.length; i++) {
    if (norm_(s.aff[i][s.idx.STATUT]) !== STATUTS.attente) continue;
    o.ids[norm_(s.aff[i][s.idx.ID])] = 1;
    var im = donnees_(s.aff[i][s.idx.DONNEES]).import; if (im) o.imports[im] = (o.imports[im] || 0) + 1;
  }
  return (MEMO_.attenteIds = o);
}
/** Ordre d'envoi : ce qui attend une décision d'abord, les changements en dernier. */
var ORDRE_SORTES = ['valider', 'acces', 'attente', 'reponse', 'refusee', 'note', 'tableau', 'remplacement', 'changement'];
function distribuer_(evts) {
  var utiles = evts.filter(encoreUtile_), envois = [], n = 0;
  lirePersonnes_().filter(function (p) { return p.role; }).forEach(function (p) {
    var pr = prefs_(p), par = {};
    utiles.forEach(function (e) { var s = sortePour_(e, p, pr); if (s) (par[s] = par[s] || []).push(e); });
    for (var s in par) {
      // une note de repérage par notification ; par e-mail, celles du même passage restent ensemble
      if (s === 'note' && par[s].length > 1 && appareilsDe_(p.email).length) par[s].forEach(function (e) { envois.push({ p: p, pr: pr, sorte: 'note', evts: [e] }); });
      else envois.push({ p: p, pr: pr, sorte: s, evts: par[s] });
    }
  });
  envois.sort(function (a, b) { return ORDRE_SORTES.indexOf(a.sorte) - ORDRE_SORTES.indexOf(b.sorte); });
  envois.forEach(function (x) { try { if (envoyer_(x)) n++; } catch (e) { Logger.log('Envoi impossible (' + x.sorte + ') : ' + (e && e.message || e)); } });
  return n;
}
/** Un envoi à une personne : en notification si elle en a, sinon par e-mail. La nuit, une notification attend 7 h ; un changement attend le récap. */
function envoyer_(x) {
  var changement = x.sorte === 'changement', dansRecap = changement && x.pr.recap;
  var m = message_(x.sorte, x.evts, x.p, x.pr);
  if (!m) return false;
  if (x.sorte !== 'acces') {
    var app = appareilsDe_(x.p.email);
    if (app.length) {
      var matin = finDeNuit_();
      if (matin && alertesDifferees_()) {
        if (!((changement || x.sorte === 'remplacement') && x.pr.recap && x.pr.heure >= 5 && x.pr.heure <= 10)) remettre_(x, matin);
        return false;
      }
      if (notifier_(app, m, x)) return true;   // refusée partout : e-mail tout de suite
    }
  }
  var q = quota_(), prioritaire = x.sorte === 'valider' || x.sorte === 'acces';
  if (q !== null && !prioritaire && q <= reserveQuota_() && (!changement || dansRecap || q < 1)) {
    if (!dansRecap) remettre_(x, Date.now() + 3600 * 1000);
    return false;
  }
  var r = envoyerMail_(x.p.email, m);
  if (r !== 'quota' || !x.evts[0].tard) noterEnvoi_(x.p.email, m.push && m.push[0].id || nouvelEnvoi_('A'), alerteDe_(m), 'e-mail', REPONSE_MAIL[r]);
  if (r === 'quota') remettre_(x, Date.now() + 3600 * 1000);
  return r === 'ok';
}
/** Garde ces événements pour cette seule personne, jusqu'à la date donnée. Abandonnés après 3 jours, et comptés. */
function remettre_(x, quand) {
  if (!alertesDifferees_()) { noterMailPerdu_(); return; }
  var perdu = false;
  x.evts.forEach(function (e) {
    if (Date.now() - e.t > ABANDON_ENVOI) { perdu = true; return; }
    garderEvenement_(extend_(extend_({}, e), { dest: [x.p.email], tard: quand }));
  });
  if (perdu) noterMailPerdu_();
}
/** Entre 21 h et 7 h : la date du prochain 7 h ; sinon 0. */
var NUIT_DE = 21, NUIT_A = 7;
function finDeNuit_() {
  var d = new Date(), h = Number(Utilities.formatDate(d, fuseau_(), 'H')), mn = Number(Utilities.formatDate(d, fuseau_(), 'm'));
  if (h < NUIT_DE && h >= NUIT_A) return 0;
  return d.getTime() + ((h >= NUIT_DE ? 24 - h + NUIT_A : NUIT_A - h) * 60 - mn) * 60000;
}

/* ---------- ce qui est écrit : une ligne par nouveauté, la même dans une alerte et dans le récap ---------- */

function qui_(nom, seq) { return [nom, seq ? 'séq. ' + seq : ''].filter(Boolean).join(' · '); }
function avant_(t) { return 'Avant : ' + vide_(t); }
/** {label, info, avant, decor, decors, lieu, seq, qui, cle (même case : une seule ligne), de, a (textes bruts)}. */
function ligneEvt_(e) {
  var nom = e.nom || nomDe_(e.auteur), corr = e.corrige && e.decideur ? ', corrigé par ' + nomDe_(e.decideur) : '', decor = decorEvt_(e);
  var l = { decor: decor, lieu: e.lieu, decors: e.decors, seq: e.seq, qui: qui_(nom + corr, e.seq), n: 1 };
  var cellule = function (label) { return extend_(l, { label: label, info: vide_(e.apres), avant: avant_(e.avant), de: norm_(e.avant), a: norm_(e.apres), cle: 'c|' + e.seq + '|' + plier_(e.colonne) }); };
  switch (e.type) {
    case 'proposition': return cellule(e.colonne);
    case 'propAjout': return extend_(l, { label: 'SÉQUENCE À AJOUTER', info: 'Séquence ' + e.seq, avant: e.apres });
    case 'propSuppr': return extend_(l, { label: 'SÉQUENCE À SUPPRIMER', info: 'Séquence ' + e.seq, avant: e.avant });
    case 'propReponse': return extend_(l, { label: 'RÉPONSE À UNE QUESTION', info: vide_(e.apres), avant: 'Question : ' + guillemets_(e.question) });
    case 'import': return extend_(l, { label: 'FICHIER EXCEL', info: pluriel_(e.n, 'changement') + ' à valider', avant: e.fichier || '' });
    case 'modification': return cellule(e.colonne);
    case 'validee':
      if (e.quoi === 'ajout') return extend_(l, { label: 'SÉQUENCE AJOUTÉE', info: 'Séquence ' + e.seq, avant: e.apres });
      if (e.quoi === 'suppression') return extend_(l, { label: 'SÉQUENCE SUPPRIMÉE', info: 'Séquence ' + e.seq, avant: e.avant });
      return cellule(e.colonne);
    case 'ajout': return extend_(l, { label: 'SÉQUENCE AJOUTÉE', info: 'Séquence ' + e.seq, avant: e.apres });
    case 'suppression': return extend_(l, { label: 'SÉQUENCE SUPPRIMÉE', info: 'Séquence ' + e.seq, avant: e.avant });
    case 'question': return extend_(l, { label: 'QUESTION' + (e.pour ? ' POUR ' + pourLa_(e.pour).toUpperCase() : ''), info: guillemets_(e.question) });
    case 'reponse': return extend_(l, { label: 'RÉPONSE À UNE QUESTION', info: vide_(e.apres), avant: 'Question : ' + guillemets_(e.question) });
    case 'intention': return extend_(l, { label: 'INTENTION DÉCO', info: guillemets_(e.texte), avant: e.n ? 'Ajoutée aussi dans ' + e.colonne + ' (' + pluriel_(e.n, 'séquence') + ')' : '', decor: '' });
    case 'importTableau': return extend_(l, { label: 'TABLEAU IMPORTÉ', info: norm_(e.texte), avant: pluriel_(e.n, 'case écrite', 'cases écrites') + ' dans le dépouillement' + (e.membre && e.membre !== e.auteur ? ', tableau de ' + nomDe_(e.membre) : '') });
    case 'numeros': return extend_(l, { label: 'SÉQUENCES RENUMÉROTÉES', info: norm_(e.texte), avant: 'Ancien → nouveau numéro. Les questions et les textes ont suivi.' });
    case 'lot': return extend_(l, { label: { modification: 'CASES MODIFIÉES', validee: 'CASES MODIFIÉES', refusee: 'PROPOSITIONS NON RETENUES' }[e.quoi] || 'PROPOSITIONS À VALIDER', info: pluriel_(e.n, 'case'),
      avant: e.decors.length ? 'Décors : ' + e.decors.join(', ') : '', n: e.n, qui: nom + (e.corriges ? ', ' + e.corriges + ' corrigée' + (e.corriges > 1 ? 's' : '') + ' par ' + nomDe_(e.decideur) : '') });
  }
  return extend_(l, { label: 'DÉPOUILLEMENT', info: 'Mis à jour' });
}
function pourLa_(t) { return 'la ' + String(t).split(/,\s*/).join(' et la '); }
/** Une fiche décor : une ligne par champ. */
function lignesEvt_(e) {
  if (e.type !== 'fiche') return [ligneEvt_(e)];
  return (e.champs || []).map(function (c) { return ligneFicheMail_(c.champ, c.avant, c.apres, e.decor, e.lieu || '', e.nom || nomDe_(e.auteur)); });
}
function ligneFicheMail_(champ, avant, apres, decor, lieu, nom) {
  return { label: 'FICHE DÉCOR, ' + champ, info: vide_(apres), avant: avant_(avant), de: norm_(avant), a: norm_(apres), cle: 'f|' + plier_(lieu) + '|' + plier_(decor) + '|' + champ, decor: decor, lieu: lieu, qui: nom, n: 1 };
}
/** Une case changée plusieurs fois : une ligne, du premier ancien texte au dernier nouveau. Revenue au départ : plus rien à dire. */
function fusionner_(lignes) {
  var par = {}, out = [];
  lignes.forEach(function (l) {
    var g = l.cle && par[l.cle];
    if (g) { g.a = l.a; g.info = l.info; g.qui = l.qui; return; }
    if (l.cle) par[l.cle] = l;
    out.push(l);
  });
  return out.filter(function (l) { return !l.cle || l.de !== l.a; });
}
/** Lignes rangées par décor, dans l'ordre d'arrivée : [{decor, lieu, lignes}]. garder : les seuls décors voulus, ou null. Le décor vide vient en premier : ce qui touche tout le dépouillement. */
function parDecor_(lignes, garder) {
  var par = {}, out = [], ou = function (d, l) {
    var k = plier_(d), g = par[k];
    if (!g) { g = par[k] = { decor: d, lieu: null, lignes: [] }; if (d) out.push(g); else out.unshift(g); }
    if (l.lieu != null && g.lieu == null) g.lieu = l.lieu;
    g.lignes.push(l);
  };
  lignes.forEach(function (l) {
    var d = l.decors ? l.decors : [l.decor || ''];
    if (garder && d.join('')) d = d.filter(function (x) { return garder[plier_(x)]; });
    if (l.decors && d.length > 4) d = [''];   // un gros lot ne se répète pas sous chaque décor
    (d.length ? d : garder ? [] : ['']).forEach(function (x) { ou(x, l); });
  });
  return out;
}
var TOUT_DEP = 'Tout le dépouillement';
/** Blocs d'un e-mail, un par décor : 10 lignes par décor et 60 en tout, le reste est compté. */
function blocsDecors_(groupes) {
  var n = 0, suite = [], blocs = [];
  groupes.forEach(function (g) {
    var place = Math.min(MAX_PAR_DECOR, MAX_LIGNES_MAIL - n);
    if (place <= 0) { suite.push(g); return; }
    var l = g.lignes.slice(0, place), r = g.lignes.length - l.length;
    n += l.length;
    blocs.push({ bande: g.decor || TOUT_DEP, lignes: l, reste: r ? 'Et ' + pluriel_(r, 'autre changement', 'autres changements') + ' sur ce décor.' : '' });
  });
  if (suite.length) blocs.push({ texte: 'Il y a aussi du nouveau sur ' + nomsDecors_(suite.map(function (g) { return g.decor || TOUT_DEP; }), 30) + '.' });
  return blocs;
}

/* ---------- les messages : e-mail, et notification de la même nouvelle ---------- */

function decorSeq_(decor, seq) { return [decor, seq ? 'séq. ' + seq : ''].filter(Boolean).join(', '); }
function court_(t, n) { t = norm_(t).replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; }
function etiquette_(l) { return [l.label, l.info].filter(Boolean).join(' : '); }
/** Message d'une sorte pour une personne : {sujet, titre, intro, blocs, bouton, pied, push: [{titre, texte, hash, tag}]}, ou null s'il n'y a plus rien à dire. */
function message_(sorte, evts, p, pr) {
  var e = evts[0], seul = evts.length === 1, admin = 'Tu reçois ce mail parce que tu es administrateur.';
  var l = sorte === 'changement' ? [] : [].concat.apply([], evts.map(lignesEvt_)), decors = [].concat.apply([], evts.map(decorsEvt_));
  var cartes = function (f) { return evts.map(function (x, i) { return { carte: f(x, l[i]) }; }); };
  var n = l.reduce(function (s, x) { return s + (x.n || 1); }, 0), voir = e.seq ? { texte: 'Voir la séquence ' + e.seq, hash: hashSeq_(e.seq) } : { texte: 'Ouvrir le dépouillement', hash: '' };
  var m;
  switch (sorte) {
    case 'valider': case 'attente': {
      var v = sorte === 'valider';
      evts.forEach(function (x) { if (x.type === 'import') n += x.n - 1; });
      m = { blocs: cartes(function (x, li) { return [li]; }), pied: v ? admin : 'Pour information : un administrateur valide ou refuse.' };
      if (seul && n === 1 && e.type !== 'import') {
        extend_(m, { sujet: (v ? 'À valider · ' : 'En attente · ') + l[0].label + (l[0].decor || e.seq ? (l[0].decor ? ' : ' : ', ') + decorSeq_(l[0].decor, e.seq) : ''), titre: v ? 'À valider' : 'En attente de validation',
          bouton: v ? { texte: 'Valider ou refuser', hash: 'propositions' } : voir });
        m.push = [{ titre: (v ? 'À valider · ' : 'En attente · ') + (l[0].decor || 'séq. ' + e.seq), texte: etiquette_(l[0]) + ' (' + l[0].qui + ')' }];
      } else {
        var t = pluriel_(n, 'proposition') + (v ? ' à valider' : ' en attente'), noms = nomsDecors_(decors);
        extend_(m, { sujet: t + (noms ? ' : ' + noms : ''), titre: t, bouton: v ? { texte: 'Ouvrir les propositions', hash: 'propositions' } : { texte: 'Ouvrir le dépouillement', hash: '' } });
        m.push = [{ titre: t, texte: noms || nomsDecors_(evts.map(function (x) { return x.nom; })) }];
      }
      break;
    }
    case 'acces':
      m = { sujet: seul ? 'Demande d’accès : ' + e.auteur : pluriel_(evts.length, 'demande') + ' d’accès', titre: seul ? 'Demande d’accès' : pluriel_(evts.length, 'demande') + ' d’accès', intro: seul ? [e.auteur + ' demande à rejoindre le dépouillement.'] : [],
        blocs: seul ? (e.texte ? [{ carte: [{ label: 'Son message', info: guillemets_(e.texte) }] }] : []) : evts.map(function (x) { return { carte: [{ label: x.auteur, info: x.texte ? guillemets_(x.texte) : 'Sans message' }] }; }),
        bouton: { texte: 'Accepter ou refuser', hash: 'personnes' }, pied: admin };
      break;
    case 'note': {
      var ph = function (x) { return x.n ? pluriel_(x.n, 'photo') : ''; };
      m = { blocs: evts.map(function (x) { return { carte: [{ info: x.texte ? guillemets_(x.texte) : ph(x), decor: x.decor || 'Plusieurs décors', qui: qui_(x.nom, '') + (x.texte && x.n ? ' · ' + ph(x) : '') }] }; }), pied: admin };
      var ranger = evts.filter(function (x) { return x.texte; }).length;
      if (seul) extend_(m, { sujet: (e.texte ? 'Note' : 'Photos') + ' de repérage · ' + (e.decor || 'plusieurs décors') + (e.texte ? ' : ' + court_(e.texte, 40) : ''), titre: e.texte ? 'Note de repérage à ranger' : 'Photos de repérage' });
      else extend_(m, { sujet: pluriel_(evts.length, 'envoi') + ' de repérage' + (decors.length ? ' : ' + nomsDecors_(decors) : ''), titre: pluriel_(evts.length, 'envoi') + ' de repérage' });
      m.bouton = ranger ? { texte: ranger > 1 ? 'Ranger les notes' : 'Ranger la note', hash: 'aranger' } : { texte: 'Ouvrir le dépouillement', hash: '' };
      m.push = [{ titre: m.titre + (seul && e.decor ? ' · ' + e.decor : ''), texte: seul ? e.nom + ' : ' + (e.texte || ph(e)) : nomsDecors_(decors), tag: seul && e.id ? 'note-' + e.id : '' }];
      break;
    }
    case 'tableau':
      m = { sujet: 'Tableau à importer : ' + evts.map(function (x) { return x.texte; }).join(', '), titre: seul ? 'Tableau à importer' : 'Tableaux à importer',
        intro: seul ? [e.nom + ' a envoyé un tableau. Relie ses colonnes, puis choisis ce que tu importes.'] : ['Relie leurs colonnes, puis choisis ce que tu importes.'],
        blocs: evts.map(function (x) { return { carte: [{ label: 'Fichier', info: x.texte, qui: seul ? '' : x.nom }] }; }), bouton: { texte: 'Préparer l’import', hash: 'propositions' }, pied: admin };
      m.push = [{ titre: m.titre, texte: evts.map(function (x) { return x.nom + ' : ' + x.texte; }).join(', ') }];
      break;
    case 'refusee':
      m = { blocs: evts.map(function (x, i) {
        if (x.type === 'lot') return { carte: [l[i]] };
        var quoi = x.quoi === 'reponse' ? 'ta question' : x.colonne;
        return { carte: [{ label: x.quoi === 'reponse' ? 'Ta réponse proposée' : x.quoi === 'ajout' ? 'Séquence que tu voulais ajouter' : x.quoi === 'suppression' ? 'Séquence que tu voulais supprimer' : 'Ta proposition pour ' + quoi, info: x.quoi === 'suppression' ? 'Séquence ' + x.seq : vide_(x.apres) }]
          .concat(x.quoi === 'ajout' || x.quoi === 'suppression' ? [] : [{ label: 'Texte actuel', info: vide_(texteActuel_(x)) }]).concat([{ info: '', decor: decorEvt_(x) || ' ', qui: qui_('Décidé par ' + nomDe_(x.decideur), x.seq) }]) };
      }), pied: 'Tu reçois ce mail parce que tu as fait ' + (n > 1 ? 'ces propositions.' : 'cette proposition.'), intro: ['Le dépouillement garde le texte actuel.'] };
      if (seul && e.type !== 'lot') extend_(m, { sujet: 'Proposition non retenue · ' + [e.quoi === 'reponse' ? 'Réponse' : e.quoi === 'ajout' || e.quoi === 'suppression' ? 'Séquence ' + e.seq : e.colonne, decorEvt_(e)].filter(Boolean).join(', '), titre: 'Ta proposition n’a pas été retenue',
        bouton: e.quoi === 'ajout' ? { texte: 'Ouvrir le dépouillement', hash: '' } : voir });
      else extend_(m, { sujet: pluriel_(n, 'proposition non retenue', 'propositions non retenues') + (decors.length ? ' : ' + nomsDecors_(decors) : ''), titre: n + ' de tes propositions n’ont pas été retenues', bouton: { texte: 'Ouvrir le dépouillement', hash: '' } });
      m.push = [{ titre: seul && n === 1 ? 'Proposition non retenue' + (decors[0] ? ' · ' + decors[0] : '') : pluriel_(n, 'proposition non retenue', 'propositions non retenues'), texte: seul && n === 1 ? (e.quoi === 'reponse' ? 'Réponse' : e.colonne) + ' : ' + norm_(e.apres) : nomsDecors_(decors) }];
      break;
    case 'reponse':
      m = { sujet: seul ? 'Réponse · ' + decorSeq_(decorEvt_(e), e.seq) : pluriel_(evts.length, 'réponse') + ' à tes questions' + (decors.length ? ' : ' + nomsDecors_(decors) : ''), titre: seul ? 'Réponse à ta question' : pluriel_(evts.length, 'réponse') + ' à tes questions',
        blocs: evts.map(function (x) { return { carte: [{ info: vide_(x.apres) }, { label: 'Ta question', info: guillemets_(x.question) }, { decor: decorEvt_(x) || ' ', qui: qui_('Répondu par ' + x.nom + (x.corrige ? ', corrigé par ' + nomDe_(x.decideur) : ''), x.seq) }] }; }),
        bouton: seul ? voir : { texte: 'Ouvrir le dépouillement', hash: '' }, pied: 'Tu reçois ce mail parce que tu as posé ' + (seul ? 'cette question.' : 'ces questions.') };
      m.push = evts.slice(0, 4).map(function (x) { return { titre: 'Réponse à ta question' + (decorEvt_(x) ? ' · ' + decorEvt_(x) : ''), texte: x.nom + ' : ' + vide_(x.apres), hash: hashSeq_(x.seq), tag: 'rep-' + x.seq }; });
      break;
    case 'remplacement':
      e = evts[evts.length - 1];
      m = { sujet: 'Le dépouillement a été remplacé', titre: 'Le dépouillement a été remplacé', intro: [e.nom + ' a mis en ligne une nouvelle version complète.'], blocs: [{ carte: [{ label: 'Nouveau tableau', info: e.texte + ', ' + e.apres }] }],
        bouton: { texte: 'Ouvrir le dépouillement', hash: '' }, pied: 'Tu reçois ce mail parce que toute l’équipe est concernée.' };
      m.push = [{ titre: m.titre, texte: e.nom + ' : ' + e.texte }];
      break;
    default: m = messageChangements_(evts, p, pr);
  }
  if (m && m.push) m.push.forEach(function (x) { if (x.hash == null) x.hash = m.bouton.hash; x.tag = x.tag || sorte; });
  return m;
}
/** Ce qui est écrit aujourd'hui à la place d'une proposition refusée. */
function texteActuel_(e) {
  if (e.quoi === 'reponse') return e.avant;
  try { var c = cellule_(e.seqColonne, e.seq, e.ligne, e.colonne); return c.err ? e.avant : c.actuel; } catch (x) { return e.avant; }
}
function messageChangements_(evts, p, pr) {
  var suivis = pr.alertes === 'toutes' ? null : clesDecors_(pr.decors), pourElle = [], autres = [];
  evts.forEach(function (e) { ((e.auteur === p.email || e.cible === p.email) && suivis ? pourElle : autres).push(e); });
  var lignes = function (l) { return fusionner_([].concat.apply([], l.map(lignesEvt_))); };
  var g = parDecor_(lignes(autres), suivis).concat(pourElle.length ? parDecor_(lignes(pourElle), null) : []), tous = [];
  g.forEach(function (x) { x.lignes.forEach(function (l) { if (tous.indexOf(l) < 0) tous.push(l); }); });
  if (!tous.length) return null;
  var n = tous.reduce(function (s, l) { return s + (l.n || 1); }, 0), noms = sansDoublon_(g.map(function (x) { return x.decor; })), un = g.length === 1 && g[0].decor ? g[0] : null;
  var pied = 'Tu reçois ce mail parce que ' + (pr.alertes === 'toutes' ? 'tu as choisi toutes les nouveautés.' : noms.length ? 'tu suis ' + nomsDecors_(noms, 5) + '.' : 'cela te concerne.');
  if (evts.length === 1 && evts[0].type === 'question') {
    var q = evts[0], d = decorEvt_(q), s = 'Question' + (d || q.seq ? ' · ' + decorSeq_(d, q.seq) : '');
    return { sujet: s, titre: 'Question' + (q.pour ? ' pour ' + pourLa_(q.pour) : ''), blocs: [{ carte: [{ info: guillemets_(q.question), decor: d || ' ', qui: qui_(q.nom, q.seq) }] }], bouton: { texte: 'Répondre', hash: hashSeq_(q.seq) }, pied: pied,
      push: [{ titre: s, texte: q.nom + ' : ' + norm_(q.question), tag: 'q-' + q.seq }] };
  }
  var m = { pied: pied, blocs: blocsDecors_(g) }, dechiffre = pluriel_(n, 'changement');
  if (un) extend_(m, { sujet: un.decor + ' : ' + dechiffre, titre: 'Du nouveau sur ' + un.decor, bouton: { texte: 'Voir le décor', hash: hashDecor_(un.decor, un.lieu) } });
  else extend_(m, { sujet: dechiffre + (noms.length ? ' : ' + nomsDecors_(noms) : ' dans le dépouillement'), titre: noms.length && noms.length <= 3 ? 'Du nouveau sur ' + noms.join(', ') : 'Du nouveau dans le dépouillement', bouton: { texte: 'Ouvrir le dépouillement', hash: '' } });
  m.push = g.length > 4 ? [{ titre: dechiffre + ' dans le dépouillement', texte: nomsDecors_(noms, 8) || etiquette_(tous[0]), hash: '' }] : g.map(function (x) {
    var k = x.lignes.reduce(function (s, l) { return s + (l.n || 1); }, 0);
    return { titre: (x.decor || TOUT_DEP) + ' : ' + pluriel_(k, 'changement'), texte: x.lignes.length === 1 ? etiquette_(x.lignes[0]) : sansDoublon_(x.lignes.map(function (l) { return l.label; })).join(', '),
      hash: x.decor ? hashDecor_(x.decor, x.lieu) : '', tag: 'decor-' + plier_(x.decor) };
  });
  return m;
}

/* ---------- récap journalier ---------- */

/** Les nouveautés d'après le JOURNAL, de la plus ancienne à la plus récente. Une écriture annulée n'y est plus. */
function lignesRecap_(depuis) {
  var jr = journalDepuis_(depuis).reverse(), dans = {}, auteurDe = {}, intentions = {}, lignes = [];
  jr.forEach(function (e) { dans[marque_(e)] = 1; });
  if (ongletExiste_(ONGLETS.soum)) listePropositions_().propositions.forEach(function (p) { auteurDe[p.id] = p.email; });
  listeIntentions_().forEach(function (i) { intentions[i.id] = i; });
  var q = ongletExiste_(ONGLETS.questions);
  jr.forEach(function (e) {
    if (e.annulePar) return;
    var dn = e.donnees || {}, a = e.action, auteur = auteurDe[e.soumission] || e.email, nom = nomDe_(auteur) + (/avec correction/.test(a) ? ', corrigé par ' + nomDe_(e.email) : '');
    var l = { seq: e.seq, qui: qui_(nom, e.seq), n: 1 }, sur = function (x) { extend_(l, x); if (l.decor == null) l.decor = e.seq ? decorEvt_({ seq: e.seq }) : ''; lignes.push(l); };
    if (a === 'annulation') {   // l'écriture annulée est plus ancienne que ce récap : le texte d'avant est revenu
      if (e.onglet === ONGLETS.dep && e.seq && e.colonne && e.colonne.charAt(0) !== '(' && !dans[e.soumission]) sur({ label: e.colonne, info: vide_(e.apres), avant: avant_(e.avant), de: e.avant, a: e.apres, cle: 'c|' + e.seq + '|' + plier_(e.colonne) });
      return;
    }
    if (e.onglet === ONGLETS.dep) {
      if (a === ACTION_REMPLACE) sur({ label: 'DÉPOUILLEMENT REMPLACÉ', info: e.apres, avant: avant_(e.avant), decor: '', general: true });
      else if (a === ACTION_NUMEROS) sur({ label: 'SÉQUENCES RENUMÉROTÉES', info: e.apres, avant: 'Ancien → nouveau numéro.', decor: '', general: true });
      else if (a === ACTION_COULEURS) sur({ label: 'COULEURS REPRISES', info: e.apres, decor: '', general: true });
      else if (a === 'séquence ajoutée') sur({ label: 'SÉQUENCE AJOUTÉE', info: 'Séquence ' + e.seq, avant: e.apres, decor: decorDeTexte_(dn.valeurs || {}) || null });
      else if (a === 'séquence supprimée') sur({ label: 'SÉQUENCE SUPPRIMÉE', info: 'Séquence ' + e.seq, avant: e.avant, decor: decorDeCols_(dn.cols) });
      else if (ACTIONS_CELLULE.indexOf(a) >= 0 && !(dn.intention && intentions[dn.intention])) sur({ label: e.colonne, info: vide_(e.apres), avant: avant_(e.avant), de: e.avant, a: e.apres, cle: 'c|' + e.seq + '|' + plier_(e.colonne) });
    } else if (e.onglet === ONGLETS.decors && a === 'fiche décor') lignes.push(ligneFicheMail_(e.colonne, e.avant, e.apres, dn.decor || e.seq, dn.lieu || '', nomDe_(e.email)));
    else if (e.onglet === ONGLETS.intentions && a === ACTION_INTENTION && intentions[dn.intention]) {
      var it = intentions[dn.intention];
      sur({ label: 'INTENTION DÉCO', info: guillemets_(e.apres), avant: it.seqs.length ? 'Ajoutée aussi dans ' + it.colonne + ' (' + pluriel_(it.seqs.length, 'séquence') + ')' : '', decors: it.cibles.map(function (c) { return c.decor; }), decor: '' });
    } else if (e.onglet === ONGLETS.questions && q) {
      var t = trouverQuestion_(dn.question), txt = t ? norm_(t.a[t.t.idx.QUESTION]) : '';
      if (a === 'question posée') sur({ label: 'QUESTION' + (t && norm_(t.a[t.t.idx.POUR]) ? ' POUR ' + pourLa_(norm_(t.a[t.t.idx.POUR])).toUpperCase() : ''), info: guillemets_(e.apres) });
      else if (ACTIONS_REPONSE.indexOf(a) >= 0) sur({ label: 'RÉPONSE À UNE QUESTION', info: vide_(e.apres), avant: txt ? 'Question : ' + guillemets_(txt) : '' });
    }
  });
  return fusionner_(lignes);
}
function decorDeCols_(cols) { var c = (cols || []).filter(function (x) { return plier_(x.c) === 'DECOR'; })[0]; return c ? norm_(c.t) : ''; }
var MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function dateLongue_(d) { var j = Number(Utilities.formatDate(d, fuseau_(), 'd')); return (j === 1 ? '1er' : j) + ' ' + MOIS_FR[Number(Utilities.formatDate(d, fuseau_(), 'M')) - 1]; }
/**
 * Déclencheur de chaque heure (version 14) : ce qui a changé depuis 24 h, par décor, à chaque personne qui a choisi le récap et dont c'est l'heure
 * (7 h par défaut) ; rien s'il n'y a rien. Ses décors suivis ; tous si elle n'en a coché aucun, ou si elle a choisi « Toutes les nouveautés ».
 * Un récap refusé faute de quota est retenté l'heure d'après (propriété RECAP_RESTE). heureForcee : pour les tests et l'éditeur.
 */
function recapQuotidien(heureForcee) {
  MEMO_ = {};
  var props = PropertiesService.getScriptProperties(), reste = donnees_(props.getProperty('RECAP_RESTE'));
  if (!reste.t || Date.now() - reste.t > 12 * 3600 * 1000) reste = { t: 0, qui: [] };
  var heure = typeof heureForcee === 'number' ? heureForcee : Number(Utilities.formatDate(new Date(), fuseau_(), 'H'));
  var pers = lirePersonnes_().filter(function (p) { var pr = p.role && prefs_(p); return pr && pr.recap && (pr.heure === heure || reste.qui.indexOf(p.email) >= 0); });
  if (!pers.length) { Logger.log('Récap de ' + heure + ' h : personne ne l’a choisi à cette heure.'); return 0; }
  var lignes = lignesRecap_(Date.now() - 24 * 3600 * 1000), date = dateLongue_(new Date()), n = 0, rates = [];
  if (lignes.length) pers.forEach(function (p) {
    var r = envoyerRecap_(p, prefs_(p), lignes, date);
    if (r === 'ok') n++; else if (r === 'quota') rates.push(p.email);
  });
  if (rates.length) { props.setProperty('RECAP_RESTE', JSON.stringify({ t: reste.t || Date.now(), qui: rates })); noterMailPerdu_(); } else props.deleteProperty('RECAP_RESTE');
  Logger.log('Récap envoyé à ' + n + ' personne(s).');
  return n;
}
function envoyerRecap_(p, pr, lignes, date) {
  var tout = pr.alertes === 'toutes' || !pr.decors.length, garder = tout ? null : clesDecors_(pr.decors);
  // une nouveauté sans décor écrit n'est rattachée à aucun décor suivi ; ce qui touche tout le dépouillement est pour tout le monde
  var g = parDecor_(tout ? lignes : lignes.filter(function (l) { return l.general || l.decor || l.decors; }), garder);
  if (!g.length) return '';
  var noms = nomsDecors_(g.map(function (x) { return x.decor; }));
  return envoyerMail_(p.email, { sujet: 'Récap du ' + date + (noms ? ' : ' + noms : ''), titre: 'Récap du ' + date, intro: ['Ce qui a changé depuis hier, par décor.'], blocs: blocsDecors_(g), bouton: { texte: 'Ouvrir le dépouillement', hash: '' },
    pied: 'Tu reçois ce récap chaque jour à ' + pr.heure + ' h, pour ' + (tout ? 'tous les décors.' + (pr.decors.length || pr.alertes === 'toutes' ? '' : ' Coche tes décors dans la page Projet pour ne recevoir que les tiens.') : 'les décors que tu suis.') });
}

/* ---------- invitation, demande d'accès refusée : toujours envoyées, tout de suite ---------- */

function envoyerInvitation_(email, nom, admin) {
  var P = projetNom_(), qui = nomDe_(admin);
  return dit_(envoyerMail_(email, { sujet: qui + ' t’invite au dépouillement déco de ' + P, titre: nom ? 'Bienvenue ' + nom : 'Bienvenue', intro: [qui + ' t’a donné accès au dépouillement déco de ' + P + '.'],
    blocs: [{ carte: [{ label: 'Connecte-toi avec ce compte Google', info: email }] }], bouton: { texte: 'Ouvrir le dépouillement', hash: '' },
    apres: ['Tu y trouveras les séquences et leurs besoins déco, une fiche par décor, les questions ouvertes et les jours de tournage. L’app marche sur ordinateur et sur téléphone.',
      'Pense à cocher tes décors dans la page Projet : tu recevras un mail quand ils changent.'],
    pied: 'Tu reçois ce mail parce ' + que_(qui) + ' t’a ouvert l’accès.' }));
}
function envoyerRefusAcces_(email) {
  var P = projetNom_();
  return dit_(envoyerMail_(email, { sujet: 'Ta demande d’accès au dépouillement de ' + P, titre: 'Ta demande d’accès n’a pas été acceptée', intro: ['Si tu penses que c’est une erreur, vois directement avec l’équipe déco.'],
    pied: 'Tu reçois ce mail parce que tu as demandé l’accès au dépouillement.', simple: true }));
}
function dit_(r) { if (r === 'quota') noterMailPerdu_(); return r === 'ok' ? 'envoyée' : 'non envoyée'; }

/* =====================================================================================
 * Version 25 : notifications (Web Push, sans service tiers ni compte à créer)
 * Le script écrit lui-même aux serveurs de notifications d'Apple, de Google, de Mozilla et de Microsoft : demande signée (VAPID, RFC 8292),
 * texte chiffré pour l'appareil seul (RFC 8291 et 8188). Apps Script n'a ni ECDSA ni AES-GCM : ils sont écrits ici, vérifiés par les tests
 * avec les exemples des RFC et avec Node. Propriétés du script : PUSH_CLES (clés du projet, faites au premier usage), PUSH_<id> (un appareil),
 * NOTIFS_OUVERTES (1 : toute l'équipe ; sinon le propriétaire seul, le temps de l'essai).
 * ===================================================================================== */

/** Serveurs acceptés : le script n'écrit jamais à une autre adresse, même si l'app lui en donne une. */
var PUSH_HOTES = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;
var MAX_APPAREILS = 8;

function notifsOuvertes_() { return PropertiesService.getScriptProperties().getProperty('NOTIFS_OUVERTES') === '1'; }
function peutNotifier_(email) { return notifsOuvertes_() || email === proprietaire_(); }
function tousAppareils_() {
  if (MEMO_.appareils) return MEMO_.appareils;
  var t = PropertiesService.getScriptProperties().getProperties(), out = [];
  for (var k in t) if (k.indexOf('PUSH_') === 0 && k !== 'PUSH_CLES') { var a = donnees_(t[k]); if (a.endpoint) out.push(extend_(a, { cle: k, envoi: donnees_(t['EE_' + k]), recu: Number(t['ER_' + k]) || 0 })); }
  return (MEMO_.appareils = out);
}
function appareilsDe_(email) { return peutNotifier_(email) ? tousAppareils_().filter(function (a) { return a.email === email; }) : []; }
function oublierAppareil_(a) { var pr = PropertiesService.getScriptProperties(); [a.cle, 'EE_' + a.cle, 'ER_' + a.cle].forEach(function (k) { pr.deleteProperty(k); }); delete MEMO_.appareils; }
function idAppareil_(endpoint) { return 'PUSH_' + md5_(endpoint).slice(0, 20); }
/** Ce que l'app montre : null si la personne n'a pas encore accès aux notifications. */
function notifsPour_(email) {
  if (!peutNotifier_(email)) return null;
  var nb = nonLues_(email);
  return { ouvertes: notifsOuvertes_(), proprietaire: email === proprietaire_(), nonLues: nb.n, vu: nb.vu, appareils: appareilsDe_(email).map(function (a) {
    return { id: a.cle, nom: a.nom, le: a.le, v: a.v || 0, envoye: a.envoi.t || 0, refus: a.envoi.code || 0, recu: a.recu }; }) };
}
/**
 * corps.quoi : 'lire' (rend la clé publique), 'abonner' {abonnement: {endpoint, keys: {p256dh, auth}}, nom}, 'desabonner' {endpoint ou id},
 * 'vu' (l'app a été ouverte : la pastille repart de zéro), 'alertes' (ses dernières alertes, lues dans ENVOIS),
 * 'essai' (envoie une notification à ses propres appareils et dit ce que chaque serveur a répondu), 'ouvrir' {ouvertes} (propriétaire seulement).
 */
function notifications_(base, corps) {
  var props = PropertiesService.getScriptProperties(), out = {}, a, moi = base.email;
  if (corps.quoi === 'desabonner') {
    a = tousAppareils_().filter(function (x) { return x.email === moi && (x.cle === corps.id || x.endpoint === corps.endpoint); });
    a.forEach(oublierAppareil_);
    return extend_(base, { fait: 'desabonne', notifs: notifsPour_(moi) });
  }
  if (corps.quoi === 'vu') {
    props.setProperty('NB_' + moi, JSON.stringify({ n: 0, vu: Date.now() }));
    return extend_(base, { fait: 'vu', notifs: notifsPour_(moi) });
  }
  if (corps.quoi === 'alertes') return extend_(base, { alertes: dernieresAlertes_(moi), notifs: notifsPour_(moi) });
  if (!peutNotifier_(moi)) return refus_('REFUSE', 'Les notifications ne sont pas encore ouvertes à l’équipe.');
  if (corps.quoi === 'ouvrir') {
    if (moi !== proprietaire_()) return refus_('REFUSE', 'Seul le propriétaire du dépouillement ouvre les notifications à l’équipe.');
    if (corps.ouvertes) props.setProperty('NOTIFS_OUVERTES', '1'); else props.deleteProperty('NOTIFS_OUVERTES');
    ecrireJournal_({ EMAIL: moi, ACTION: 'notifications', ONGLET: ONGLETS.params, COLONNE: 'NOTIFICATIONS', AVANT: corps.ouvertes ? 'essai' : 'toute l’équipe', APRES: corps.ouvertes ? 'toute l’équipe' : 'essai' });
  } else if (corps.quoi === 'abonner') {
    var s = corps.abonnement || {}, k = s.keys || {};
    if (!PUSH_HOTES.test(String(s.endpoint || '')) || String(s.endpoint).length > 1500) return refus_('INVALIDE', 'Ce navigateur utilise un service de notifications que l’app ne connaît pas.');
    try { if (b64u_(k.p256dh).length !== 65 || b64u_(k.auth).length !== 16) throw 0; pointDe_(b64u_(k.p256dh)); } catch (e) { return refus_('INVALIDE', 'Abonnement illisible. Réessaie.'); }
    var cle = idAppareil_(s.endpoint), avant = donnees_(props.getProperty(cle));
    // l'ancienne adresse de ce même appareil, restée dans la liste après une déconnexion mal terminée
    tousAppareils_().filter(function (x) { return x.email === moi && x.cle !== cle && x.cle === corps.remplace; }).forEach(oublierAppareil_);
    var deja = tousAppareils_().filter(function (x) { return x.email === moi && x.cle !== cle; }).sort(function (x, y) { return String(x.le) < String(y.le) ? -1 : 1; });
    while (deja.length >= MAX_APPAREILS) oublierAppareil_(deja.shift());
    props.setProperty(cle, JSON.stringify({ email: moi, endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, nom: norm_(corps.nom).slice(0, 60) || 'Appareil', v: Number(corps.v) || 0, le: avant.email === moi && avant.le ? avant.le : new Date().toISOString() }));
    delete MEMO_.appareils;
    out.fait = 'abonne'; out.appareil = cle;
  } else if (corps.quoi === 'essai') {
    a = appareilsDe_(moi);
    if (!a.length) return refus_('INVALIDE', 'Active d’abord les notifications sur un appareil.');
    purgerJetons_();
    var debut = Date.now(), r = envoyerPush_(a, [{ id: nouvelEnvoi_('E'), titre: 'Essai réussi', texte: 'Les notifications du dépouillement marchent sur cet appareil.', hash: 'projet', tag: 'essai' }]);
    r.forEach(function (x) { noterEnvoi_(moi, x.m.id, x.m, x.a.nom, reponse_(x), x.a.cle); });
    ecrireEnvois_(true);
    out.fait = 'essai'; out.debut = debut;
    out.essais = r.map(function (x) { return { id: x.a.cle, nom: x.a.nom, ok: x.ok, sansTexte: x.sansTexte, code: x.code, raison: x.raison }; });
  } else if (corps.quoi !== 'lire') return refus_('INVALIDE', 'Demande inconnue.');
  out.clePublique = clesPush_().pub;
  return extend_(base, extend_(out, { notifs: notifsPour_(moi) }));
}
/* ---------- version 26 : chaque envoi est noté, confirmé par l'appareil, et remplacé par un e-mail si personne ne confirme ---------- */

/**
 * ENVOIS : une ligne par alerte et par appareil (ou e-mail). RECU LE : quand l'appareil a affiché la notification et l'a dit au script.
 * Propriétés : RX_<jeton> (un envoi à un appareil, {a: ligne d'ENVOIS, d: appareil, t: parti, r: reçu}), SU_<envoi> (ce qu'il reste à surveiller, et l'e-mail
 * à envoyer sans confirmation), EE_ et ER_<appareil> (dernier envoi, dernière réception), NB_<personne> (alertes depuis la dernière ouverture de l'app).
 */
var ENVOIS_COLS = ['DATE', 'POUR', 'ALERTE', 'TEXTE', 'PAR', 'REPONSE', 'RECU LE', 'PAGE', 'ID'];
var ATTENTE_ACCUSE = 15 * 60000, DUREE_JETON = 13 * 3600 * 1000;   // une notification que le serveur n'a pas pu remettre est abandonnée au bout de 12 h
var MAX_ENVOIS = 1500, APP_ACCUSE = 26;   // APP_ACCUSE : première version de l'app qui sait confirmer
var REPONSE_MAIL = { ok: 'envoyé', quota: 'limite du jour atteinte, réessayé plus tard', erreur: 'pas envoyé' };
function nouvelEnvoi_(sorte) { return sorte + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + hasard_(5); }
function alerteDe_(m) { return m.push && m.push.length === 1 ? m.push[0] : { titre: m.sujet, texte: '', hash: m.bouton ? m.bouton.hash : '' }; }
function reponse_(r) { return r.ok ? 'acceptée' + (r.sansTexte ? ', sans son texte' : '') : r.code === 404 || r.code === 410 ? 'refusée : appareil désabonné' : 'refusée : ' + norm_((r.code || '') + ' ' + r.raison); }
function noterEnvoi_(email, id, a, par, reponse, cle) {
  (MEMO_.envois = MEMO_.envois || []).push({ DATE: new Date(), POUR: email, ALERTE: court_(a.titre, 200), TEXTE: court_(a.texte, 400), PAR: par, REPONSE: reponse, PAGE: a.hash || '', ID: ligneEnvoi_(id, cle || par) });
}
function ligneEnvoi_(id, par) { return id + '|' + String(par).replace(/^PUSH_/, ''); }
/** Écrit en une fois les lignes notées. Une panne ici ne doit jamais empêcher un envoi. */
function ecrireEnvois_(avecVerrou) {
  var l = MEMO_.envois; if (!l || !l.length) return;
  MEMO_.envois = [];
  var verrou = null;
  try {
    if (avecVerrou) try { verrou = verrou_(20000); } catch (e) {}   // un import est en cours : noté quand même
    var t = table_(ONGLETS.envois, ENVOIS_COLS), n = t.f.getLastRow();
    var manque = n + l.length - t.f.getMaxRows(); if (manque > 0) t.f.insertRowsAfter(t.f.getMaxRows(), manque + 200);
    t.f.getRange(n + 1, 1, l.length, t.largeur).setValues(l.map(function (o) { return rangee_(t, o); }));
    if (n + l.length > MAX_ENVOIS + 300) t.f.deleteRows(2, n + l.length - MAX_ENVOIS);   // les plus anciennes
    delete MEMO_['t:' + t.nom];
  } catch (e) { Logger.log('Envois non notés : ' + (e && e.message || e)); } finally { if (verrou) verrou.releaseLock(); }
}
function nonLues_(email) { var o = donnees_(PropertiesService.getScriptProperties().getProperty('NB_' + email)); return { n: o.n || 0, vu: o.vu || 0 }; }

/** Envoie à tous ces appareils ; vrai si l'un d'eux au moins a accepté. L'envoi est alors suivi : voir suivreEnvois_. */
function notifier_(appareils, m, x) {
  if (!m.push || !m.push.length) return false;
  var props = PropertiesService.getScriptProperties(), email = x.p.email, nb = nonLues_(email);
  m.push.forEach(function (y) { y.id = nouvelEnvoi_('A'); y.n = ++nb.n; y.urgent = x.sorte === 'valider' || x.sorte === 'note'; });
  var r = envoyerPush_(appareils, m.push);
  r.forEach(function (y) { noterEnvoi_(email, y.m.id, y.m, y.a.nom, reponse_(y), y.a.cle); });
  if (!r.some(function (y) { return y.ok; })) return false;
  try {
    props.setProperty('NB_' + email, JSON.stringify(nb));
    var su = { t: Date.now(), email: email, msgs: m.push.map(function (y) { return r.filter(function (z) { return z.m === y && z.jeton; }).map(function (z) { return z.jeton; }); }) };
    // une app pas encore rouverte en version 26 ne sait pas confirmer : elle n'est pas attendue
    if (alertesDifferees_() && appareils.some(function (a) { return a.v >= APP_ACCUSE; })) {
      su.alerte = { titre: m.push[0].titre, texte: m.push[0].texte, hash: m.push[0].hash };
      su.sorte = x.sorte;
      su.evts = x.evts.map(function (e) { return { type: e.type, quoi: e.quoi, id: e.id, ids: e.ids, n: e.n, auteur: e.auteur, texte: e.texte ? '1' : '' }; });
      su.mail = mailCourt_(m, 8300 - octetsUtf8_(JSON.stringify(su)).length);
    }
    props.setProperty('SU_' + m.push[0].id, JSON.stringify(su));
  } catch (e) { Logger.log('Notification non suivie : ' + (e && e.message || e)); }
  return true;
}
/** L'e-mail à garder pour plus tard : une propriété du script ne tient que 9 Ko. Trop long : les dernières lignes sont laissées à l'app. */
function mailCourt_(m, max) {
  var c = donnees_(JSON.stringify({ sujet: m.sujet, titre: m.titre, intro: m.intro, blocs: m.blocs || [], bouton: m.bouton, apres: m.apres || [], pied: m.pied })), coupe = false;
  var trop = function () { return octetsUtf8_(JSON.stringify(c)).length > max - 120; };
  while (trop() && c.blocs.length) {
    var b = c.blocs[c.blocs.length - 1], l = b.lignes || b.carte;
    if (l && l.length > 1) l.pop(); else c.blocs.pop();
    coupe = true;
  }
  if (coupe) c.blocs.push({ texte: 'La suite est dans l’app.' });
  return c;
}
/** Un appareil a affiché une notification. Appelé sans connexion par le service worker : le jeton, tiré au hasard, ne sert qu'à ça. */
function accuser_(corps) {
  var j = String(corps.jeton || ''), props = PropertiesService.getScriptProperties(), v = /^[A-Za-z0-9-]{30,80}$/.test(j) ? props.getProperty('RX_' + j) : null;
  if (!v) return refus_('INCONNU', 'Notification inconnue.');
  var d = donnees_(v);
  if (!d.r) { d.r = Date.now(); props.setProperty('RX_' + j, JSON.stringify(d)); if (props.getProperty(d.d)) props.setProperty('ER_' + d.d, String(d.r)); }
  return { ok: true, fait: 'accuse' };
}
function purgerJetons_() {
  var props = PropertiesService.getScriptProperties(), t = props.getProperties();
  Object.keys(t).forEach(function (k) { if (k.indexOf('RX_') === 0 && !(Date.now() - donnees_(t[k]).t < DUREE_JETON)) props.deleteProperty(k); });
}
/**
 * À chaque passage : note les confirmations dans ENVOIS. Au bout de 15 minutes, si une alerte n'a été confirmée par AUCUN appareil de la personne
 * (décision du 30/12/2026 : un seul suffit), elle part par e-mail. Pas la nuit : l'e-mail attend 7 h.
 */
function suivreEnvois_() {
  var verrou; try { verrou = verrou_(20000); } catch (e) { return; }   // un import est en cours : au prochain passage
  try {
    var props = PropertiesService.getScriptProperties(), tout = props.getProperties(), recus = {}, combien = 0;
    Object.keys(tout).filter(function (k) { return k.indexOf('RX_') === 0; }).forEach(function (k) {
      var d = donnees_(tout[k]);
      if (d.r && !d.ecrit) { recus[d.a] = d.r; combien++; d.ecrit = 1; props.setProperty(k, JSON.stringify(d)); }
      if (!(Date.now() - d.t < DUREE_JETON)) props.deleteProperty(k);
    });
    if (combien) noterRecus_(recus);
    Object.keys(tout).filter(function (k) { return k.indexOf('SU_') === 0; }).forEach(function (k) {
      var su = donnees_(tout[k]), recu = function (j) { return !!donnees_(tout['RX_' + j]).r; }, age = Date.now() - su.t;
      if (!su.msgs) { props.deleteProperty(k); return; }
      var vu = su.msgs.every(function (l) { return l.some(recu); });
      if (!vu && su.mail && age >= ATTENTE_ACCUSE && age < DUREE_JETON) {
        if (finDeNuit_()) return;
        var r = secours_(su, k.slice(3));
        if (r === 'quota') return;   // réessayé au prochain passage
      } else if (!vu && su.mail && age < DUREE_JETON) return;
      else if (!vu && su.mail) noterMailPerdu_();
      props.deleteProperty(k);
    });
  } finally { verrou.releaseLock(); }
  ecrireEnvois_(true);
}
function secours_(su, id) {
  var p = lirePersonnes_().filter(function (x) { return x.email === su.email && x.role; })[0];
  if (!p || !su.evts.some(encoreUtile_)) return 'inutile';   // accès retiré, ou tout est déjà décidé ou rangé
  var q = quota_();
  if (q !== null && su.sorte !== 'valider' && q <= reserveQuota_()) return 'quota';
  su.mail.apres = (su.mail.apres || []).concat('Tu reçois cette alerte par e-mail parce qu’aucun de tes appareils n’a confirmé la notification.');
  var r = envoyerMail_(su.email, su.mail);
  if (r !== 'quota') noterEnvoi_(su.email, id, su.alerte, 'e-mail de secours', REPONSE_MAIL[r]);
  return r;
}
function noterRecus_(recus) {
  try {
    var t = table_(ONGLETS.envois, ENVOIS_COLS), cs = [];
    for (var i = 1; i < t.aff.length; i++) { var r = recus[t.aff[i][t.idx.ID]]; if (r) cs.push({ n: i + 1, c: t.idx['RECU LE'], v: new Date(r) }); }
    if (cs.length) { ecrireCases_(t.f, cs); delete MEMO_['t:' + t.nom]; }
  } catch (e) { Logger.log('Confirmations non notées : ' + (e && e.message || e)); }
}
/** « Dernières alertes » : les 30 dernières de cette personne, avec ce que chaque appareil a répondu. Les essais n'y sont pas. */
function dernieresAlertes_(email) {
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.envois)) return [];
  var t = table_(ONGLETS.envois, ENVOIS_COLS), x = t.idx, par = {}, out = [], iso = function (v) { return v instanceof Date ? v.toISOString() : ''; };
  for (var i = t.aff.length - 1; i >= 1; i--) {
    var l = t.aff[i], id = String(l[x.ID]).split('|')[0];
    if (norm_(l[x.POUR]).toLowerCase() !== email || id.charAt(0) !== 'A') continue;
    var g = par[id];
    if (!g) { if (out.length >= 30) continue; g = par[id] = { id: id, envois: [] }; out.push(g); }
    g.titre = l[x.ALERTE]; g.texte = l[x.TEXTE]; g.hash = l[x.PAGE]; g.le = iso(t.val[i][x.DATE]);
    g.envois.unshift({ par: l[x.PAR], reponse: l[x.REPONSE], recu: iso(t.val[i][x['RECU LE']]) });
  }
  return out;
}
function envoyerPush_(appareils, messages) {
  var out = [];
  appareils.forEach(function (a) {
    for (var i = 0; i < messages.length; i++) {
      // le jeton est gardé avant l'envoi : l'appareil peut répondre dans la seconde
      var props = PropertiesService.getScriptProperties(), m = messages[i], j = a.v >= APP_ACCUSE ? Utilities.getUuid() : '', t = Date.now();
      if (j) try { props.setProperty('RX_' + j, JSON.stringify({ a: ligneEnvoi_(m.id, a.cle), d: a.cle, t: t })); } catch (e) { j = ''; }
      var r = pousser_(a, m, j);
      if (r.code !== 404 && r.code !== 410) props.setProperty('EE_' + a.cle, JSON.stringify(r.ok ? { t: t } : { t: t, code: r.code || 1 }));
      if (j && !r.ok) { props.deleteProperty('RX_' + j); j = ''; }
      out.push(extend_(r, { a: a, m: m, jeton: j }));
      if (!r.ok) break;
    }
  });
  return out;
}
/** Un message à un appareil : {ok, code, raison, sansTexte}. 404 et 410 : l'appareil a retiré son autorisation, il est oublié. */
function pousser_(a, m, jeton) {
  var d = { titre: court_(m.titre, 90), texte: court_(m.texte, 220), hash: m.hash || '', tag: m.tag || '' }, r;
  if (m.n) d.n = m.n;
  if (jeton) d.j = jeton;
  var texte = JSON.stringify(d);
  try { r = requetePush_(a, chiffrer_(octetsUtf8_(texte), a), m.urgent); } catch (e) { r = { code: 0, raison: String(e && e.message || e).slice(0, 200) }; }
  if (r.code < 200 || r.code >= 300) {
    // repli : la même notification sans texte (l'app écrit alors « Du nouveau dans le dépouillement »)
    if (r.code !== 404 && r.code !== 410 && r.code !== 403 && r.code !== 429) {
      var pourquoi = r.code + ' ' + r.raison;
      try { r = requetePush_(a, null, m.urgent); r.sansTexte = true; r.raison = r.raison || pourquoi; } catch (e2) { r = { code: 0, raison: String(e2 && e2.message || e2).slice(0, 200) }; }
    }
    if (r.code === 404 || r.code === 410) oublierAppareil_(a);
  }
  r.ok = r.code >= 200 && r.code < 300;
  if (!r.ok) Logger.log('Notification refusée (' + a.nom + ') : ' + r.code + ' ' + r.raison);
  return r;
}
/** urgent (à valider, note de repérage) : un téléphone en veille la montre tout de suite. */
function requetePush_(a, corps, urgent) {
  var h = { TTL: '43200', Urgency: urgent ? 'high' : 'normal', Authorization: vapid_(a.endpoint) }, o = { method: 'post', headers: h, muteHttpExceptions: true, followRedirects: false };
  if (corps) { h['Content-Encoding'] = 'aes128gcm'; o.contentType = 'application/octet-stream'; o.payload = signes_(corps); }
  var rep = UrlFetchApp.fetch(a.endpoint, o), code = rep.getResponseCode();
  return { code: code, raison: code >= 200 && code < 300 ? '' : norm_(rep.getContentText()).slice(0, 200) };
}

/* ---------- clés du projet et signature de la demande (VAPID) ---------- */

function clesPush_() {
  var props = PropertiesService.getScriptProperties(), c = donnees_(props.getProperty('PUSH_CLES'));
  if (c.pub) return c;
  var verrou = verrou_(20000);
  try {
    c = donnees_(props.getProperty('PUSH_CLES'));
    if (!c.pub) { var k = paireCles_(); c = { pub: b64uDe_(k.pub), prive: b64uDe_(k.prive) }; props.setProperty('PUSH_CLES', JSON.stringify(c)); }
  } finally { verrou.releaseLock(); }
  return c;
}
/** En-tête Authorization ; le même jeton sert 6 heures pour un même serveur (Apple refuse d'en voir de nouveaux trop souvent). */
function vapid_(endpoint) {
  var origine = /^https:\/\/[^\/]+/.exec(endpoint)[0], cles = clesPush_(), cache = CacheService.getScriptCache(), k = 'vapid_' + md5_(origine + cles.pub), t = cache.get(k);
  if (!t) {
    var j = function (o) { return b64uDe_(octetsUtf8_(JSON.stringify(o))); };
    var qui = parametre_('ADRESSE APP'); if (!/^https:\/\//.test(qui)) qui = 'https://script.google.com';
    t = j({ typ: 'JWT', alg: 'ES256' }) + '.' + j({ aud: origine, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: qui.replace(/#.*$/, '') });
    t += '.' + b64uDe_(signerES256_(octetsUtf8_(t), b64u_(cles.prive)));
    cache.put(k, t, 21600);
  }
  return 'vapid t=' + t + ', k=' + cles.pub;
}

/* ---------- octets : 0 à 255 ici, -128 à 127 chez Google ---------- */

function signes_(o) { return o.map(function (x) { return x > 127 ? x - 256 : x; }); }
function naturels_(o) { return o.map(function (x) { return (x + 256) % 256; }); }
function b64u_(t) { t = String(t || '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''); while (t.length % 4) t += '='; return naturels_(Utilities.base64Decode(t)); }
function b64uDe_(o) { return Utilities.base64Encode(signes_(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function octetsUtf8_(t) { var s = unescape(encodeURIComponent(t)), o = []; for (var i = 0; i < s.length; i++) o.push(s.charCodeAt(i)); return o; }
function sha256_(o) { return naturels_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signes_(o))); }
function hmac_(cle, o) { return naturels_(Utilities.computeHmacSha256Signature(signes_(o), signes_(cle))); }
/** 32 octets au hasard : les identifiants de Google (122 bits de hasard sûr chacun), hachés ensemble. Math.random ne convient pas à une clé. */
function hasard32_(plus) { return sha256_(octetsUtf8_(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).concat(plus || [])); }

/* ---------- courbe P-256 ---------- */

/** BigInt(…) plutôt que « 1n » : l'éditeur de Google n'accepte pas toujours cette écriture. */
function P256_() {
  if (!P256_.c) {
    var h = function (x) { return BigInt('0x' + x); };
    P256_.c = { p: h('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), n: h('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'), b: h('5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b'),
      G: [h('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), h('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
      0: BigInt(0), 1: BigInt(1), 2: BigInt(2), 3: BigInt(3), 4: BigInt(4), 8: BigInt(8) };
  }
  return P256_.c;
}
function modulo_(a, m) { a = a % m; return a < BigInt(0) ? a + m : a; }
function inverse_(a, m) {
  var zero = BigInt(0), u = modulo_(a, m), v = m, x = BigInt(1), y = zero;
  while (u > zero) { var q = v / u, r = v - q * u, t = y - q * x; v = u; u = r; y = x; x = t; }
  return modulo_(y, m);
}
function grand_(o) { return BigInt('0x' + (o.map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('') || '0')); }
function octets32_(x) { var t = x.toString(16), o = []; while (t.length < 64) t = '0' + t; for (var i = 0; i < 64; i += 2) o.push(parseInt(t.slice(i, i + 2), 16)); return o; }
/** k fois un point, en coordonnées jacobiennes (une seule division, à la fin). */
function multiplier_(k, P) {
  var C = P256_(), p = C.p, O = null, m = function (x) { return modulo_(x, p); };
  var doubler = function (A) {
    if (!A || A[1] === C[0]) return null;
    var z2 = m(A[2] * A[2]), y2 = m(A[1] * A[1]), s = m(C[4] * A[0] * y2), t = m(C[3] * (A[0] - z2) * (A[0] + z2)), x = m(t * t - C[2] * s);
    return [x, m(t * (s - x) - C[8] * y2 * y2), m(C[2] * A[1] * A[2])];
  };
  var ajouter = function (A) {   // A + P, P avec z = 1
    if (!A) return [P[0], P[1], C[1]];
    var z2 = m(A[2] * A[2]), h = m(P[0] * z2 - A[0]), r = m(P[1] * z2 * A[2] - A[1]);
    if (h === C[0]) return r === C[0] ? doubler(A) : null;
    var h2 = m(h * h), h3 = m(h2 * h), v = m(A[0] * h2), x = m(r * r - h3 - C[2] * v);
    return [x, m(r * (v - x) - A[1] * h3), m(A[2] * h)];
  };
  var bits = k.toString(2);
  for (var i = 0; i < bits.length; i++) { O = doubler(O); if (bits.charAt(i) === '1') O = ajouter(O); }
  if (!O) throw new Error('Point à l’infini');
  var zi = inverse_(O[2], p), zi2 = m(zi * zi);
  return [m(O[0] * zi2), m(O[1] * zi2 * zi)];
}
/** Clé publique reçue (04, x, y) : refusée si elle n'est pas sur la courbe. */
function pointDe_(o) {
  var C = P256_(), x = grand_(o.slice(1, 33)), y = grand_(o.slice(33, 65));
  if (o.length !== 65 || o[0] !== 4 || x >= C.p || y >= C.p || modulo_(y * y - (x * x * x - C[3] * x + C.b), C.p) !== C[0]) throw new Error('Clé publique illisible');
  return [x, y];
}
function octetsPoint_(P) { return [4].concat(octets32_(P[0]), octets32_(P[1])); }
function scalaire_(plus) { var C = P256_(), k; do { k = grand_(hasard32_(plus)); } while (k === C[0] || k >= C.n); return k; }
function paireCles_() { var d = scalaire_(); return { prive: octets32_(d), pub: octetsPoint_(multiplier_(d, P256_().G)) }; }
function signerES256_(o, prive) {
  var C = P256_(), z = grand_(sha256_(o)), d = grand_(prive), r, s;
  do {
    var k = scalaire_(prive.concat(o));
    r = modulo_(multiplier_(k, C.G)[0], C.n);
    s = modulo_(inverse_(k, C.n) * (z + r * d), C.n);
  } while (r === C[0] || s === C[0]);
  return octets32_(r).concat(octets32_(s));
}

/* ---------- AES-128-GCM et chiffrement du message (RFC 8291) ---------- */

function tableAes_() {
  if (tableAes_.s) return tableAes_.s;
  var s = [99], p = 1, q = 1;
  do {   // p parcourt les octets non nuls, q est son inverse
    p = (p ^ (p << 1) ^ (p & 128 ? 0x11B : 0)) & 255;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
    s[p] = (q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4)) & 255 ^ 99;
  } while (p !== 1);
  return (tableAes_.s = s);
}
function clesAes_(cle) {
  var S = tableAes_(), w = [], r = 1, i;
  for (i = 0; i < 4; i++) w.push(cle.slice(4 * i, 4 * i + 4));
  for (i = 4; i < 44; i++) {
    var t = w[i - 1];
    if (i % 4 === 0) { t = [S[t[1]] ^ r, S[t[2]], S[t[3]], S[t[0]]]; r = r & 128 ? r << 1 ^ 0x11B : r << 1; }
    w.push(w[i - 4].map(function (x, j) { return x ^ t[j]; }));
  }
  return w;
}
function blocAes_(w, b) {
  var S = tableAes_(), x2 = function (a) { return (a << 1 ^ (a & 128 ? 0x11B : 0)) & 255; };
  var cle = function (e, n) { return e.map(function (x, i) { return x ^ w[4 * n + (i >> 2)][i % 4]; }); }, e = cle(b, 0);
  for (var n = 1; n <= 10; n++) {
    var t = [], i;
    for (i = 0; i < 16; i++) t.push(S[e[(i + 4 * (i % 4)) % 16]]);
    if (n < 10) for (i = 0; i < 16; i += 4) {
      var a = t.slice(i, i + 4), u = a[0] ^ a[1] ^ a[2] ^ a[3];
      for (var j = 0; j < 4; j++) t[i + j] = a[j] ^ u ^ x2(a[j] ^ a[(j + 1) % 4]);
    }
    e = cle(t, n);
  }
  return e;
}
/** Texte chiffré suivi de son sceau de 16 octets. nonce : 12 octets ; pas de données associées. */
function aesGcm_(cle, nonce, clair) {
  var w = clesAes_(cle), H = blocAes_(w, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  var masque = function (n) { return blocAes_(w, nonce.concat([n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255])); };
  var fois = function (X) {   // X × H dans GF(2^128)
    var Z = [0, 0, 0, 0], V = mots_(H);
    for (var i = 0; i < 128; i++) {
      if (X[i >> 5] >>> 31 - i % 32 & 1) for (var j = 0; j < 4; j++) Z[j] ^= V[j];
      var bas = V[3] & 1;
      V = [V[0] >>> 1, V[1] >>> 1 | V[0] << 31, V[2] >>> 1 | V[1] << 31, V[3] >>> 1 | V[2] << 31];
      if (bas) V[0] ^= 0xE1000000;
    }
    return Z;
  };
  var out = [], Y = [0, 0, 0, 0], n = 2, i;
  for (i = 0; i < clair.length; i += 16, n++) { var k = masque(n); clair.slice(i, i + 16).forEach(function (x, j) { out.push(x ^ k[j]); }); }
  var avaler = function (b) { while (b.length < 16) b = b.concat(0); var m = mots_(b); Y = fois(Y.map(function (y, j) { return y ^ m[j]; })); };
  for (i = 0; i < out.length; i += 16) avaler(out.slice(i, i + 16));
  var bits = clair.length * 8;
  avaler([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, bits >>> 24 & 255, bits >>> 16 & 255, bits >>> 8 & 255, bits & 255]);
  var fin = masque(1);
  return out.concat(fin.map(function (x, j) { return x ^ Y[j >> 2] >>> 24 - 8 * (j % 4) & 255; }));
}
function mots_(b) { var m = []; for (var i = 0; i < 16; i += 4) m.push(b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]); return m; }
/** Corps « aes128gcm » pour un appareil {p256dh, auth}. essai : clés et sel imposés, pour comparer à l'exemple de la RFC 8291. */
function chiffrer_(clair, a, essai) {
  var eux = b64u_(a.p256dh), nous = essai ? essai.cles : paireCles_(), sel = essai ? essai.sel : hasard32_().slice(0, 16), zero = octetsUtf8_('\u0000');
  var commun = octets32_(multiplier_(grand_(nous.prive), pointDe_(eux))[0]);
  var ikm = hmac_(hmac_(b64u_(a.auth), commun), octetsUtf8_('WebPush: info').concat(zero, eux, nous.pub, 1));
  var prk = hmac_(sel, ikm), cek = hmac_(prk, octetsUtf8_('Content-Encoding: aes128gcm').concat(zero, 1)).slice(0, 16), nonce = hmac_(prk, octetsUtf8_('Content-Encoding: nonce').concat(zero, 1)).slice(0, 12);
  return sel.concat([0, 0, 16, 0, 65], nous.pub, aesGcm_(cek, nonce, clair.concat(2)));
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
  var verrou = verrou_(20000);
  try {
    ajouterLigne_(table_(ONGLETS.demandes, DEMANDES_COLS), { DATE: new Date(), EMAIL: email, MESSAGE: msg, STATUT: 'en attente' });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  cache.put(cle, '1', 21600); cache.put(cleJour, String(total + 1), 21600);
  evenement_({ type: 'acces', auteur: email, nom: email, texte: msg });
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
  var verrou = verrou_(20000);
  try {
    if (!marquerDemande_(email, 'refusée', base.email)) return refus_('INTROUVABLE', 'Aucune demande en attente pour ' + email + '.');
    ecrireJournal_({ EMAIL: base.email, ACTION: 'demande d’accès refusée', ONGLET: ONGLETS.demandes, COLONNE: 'STATUT', AVANT: 'en attente', APRES: 'refusée · ' + email });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  // version 25 : la personne est prévenue, par un message court
  return extend_(base, extend_({ fait: 'refusee', message: envoyerRefusAcces_(email) }, listePersonnes_()));
}

/* =====================================================================================
 * Jalon 4b : réimport d'un fichier Excel (le fichier téléchargé depuis l'app, modifié)
 * L'app compare le fichier à la version téléchargée (gardée dans le fichier lui-même) et envoie seulement ce que la
 * personne a changé. Chaque changement devient une proposition (même pour un administrateur : il voit tout avant
 * que ça s'écrive, puis « Tout valider (sauf conflits) »). Un réimport compte pour un seul envoi dans la limite du jour.
 * ===================================================================================== */

/**
 * corps : {fichier, telecharge (date du téléchargement), seqColonne, changements: [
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
  var fichier = norm_(corps.fichier).slice(0, 150), telecharge = norm_(corps.telecharge).slice(0, 40);
  var ignores = [], rows = [], idImport = '';
  var verrou = verrou_(25000);
  try {
    var reste = resteEnvoi_(base), deja = reste.deja;
    if (reste.refus) return reste.refus;
    var g = grilleDep_();
    if (!g) return refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.');
    var h = enTete_(g.v, [sc]);
    if (h < 0) return refus_('CONFLIT', 'Colonne « ' + sc + ' » introuvable dans le dépouillement.');
    var cs = colonne_(g.v, h, sc); if (cs.err) return refus_('CONFLIT', cs.err);
    var s = table_(ONGLETS.soum, SOUM_COLS);
    var id = function () { return nouvelId_(s); };
    idImport = idImport_();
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
        if (texte.length > MAX_TEXTE) { ignores.push(tropLong_(seq, col, texte)); return; }
        if (norm_(texte) === avant) return;
        var l = ligneSeq_(g.v, h, cs.i, seq, 0);
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'cellule', SEQUENCE: seq, LIGNE: l.n || '', COLONNE: col, 'TEXTE ACTUEL': avant, 'NOUVEAU TEXTE': texte,
          STATUT: STATUTS.attente, DONNEES: JSON.stringify(extend_(commun(), { champ: c.champ === 'contexte' ? 'contexte' : 'cellule' })) });
      } else if (c.type === 'ajout') {
        var vals = {}, src = c.valeurs || {};
        for (var k in src) {
          var tx = texteSaisi_(src[k]);
          if (!norm_(tx) || estTournage_(k)) continue;
          if (tx.length > MAX_TEXTE) ignores.push(tropLong_(seq, titre_(k), tx)); else vals[titre_(k)] = tx;
        }
        vals[titre_(sc)] = seq;
        var apres = norm_(c.apres), ap = apres ? ligneSeq_(g.v, h, cs.i, apres, 0) : { n: h + 1 };
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'ajout de séquence', SEQUENCE: seq, LIGNE: (ap.n || 0) + 1, COLONNE: '(ligne entière)',
          'TEXTE ACTUEL': apres ? 'Après la séquence ' + apres : 'En tête du dépouillement', 'NOUVEAU TEXTE': resumeLigne_(vals), STATUT: STATUTS.attente,
          DONNEES: JSON.stringify(extend_(commun(), { apres: apres, apresLigne: ap.n || 0, valeurs: vals })) });
      } else if (c.type === 'suppression') {
        var contenu = {}, cc = c.contenu || {};
        for (var k2 in cc) contenu[norm_(k2).replace(/\s+/g, ' ')] = norm_(cc[k2]);
        var ls = ligneSeq_(g.v, h, cs.i, seq, 0);
        rows.push({ ID: id(), DATE: maintenant, EMAIL: base.email, TYPE: 'suppression de séquence', SEQUENCE: seq, LIGNE: ls.n || '', COLONNE: '(ligne entière)',
          'TEXTE ACTUEL': resumeLigne_(contenu), 'NOUVEAU TEXTE': '(ligne supprimée)', STATUT: STATUTS.attente,
          DONNEES: JSON.stringify(extend_(commun(), { contenu: contenu })) });
      }
    });
    if (!rows.length) return refus_('INCHANGE', 'Rien à proposer : ton fichier ne change rien par rapport à ta version téléchargée.', { ignores: ignores });
    ajouterLignes_(s, rows);
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);   // un réimport = un seul envoi
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'import', auteur: base.email, id: idImport, n: rows.length, fichier: fichier });
  return extend_(base, { fait: 'propose', import: idImport, n: rows.length, ignores: ignores, attente: enAttente_(base) });
}

/* =====================================================================================
 * Version 14 : import du tableau d'un autre membre (Excel ou Google Sheet, depuis l'ordinateur ou depuis Drive)
 * Décisions de Corentin (09/12 et 21/12/2026) :
 *   - la correspondance des colonnes (colonne du fichier → colonne du dépouillement) est faite à la main par un administrateur,
 *     sans devinette ; elle est mémorisée par membre (onglet CORRESPONDANCES) et reprise au prochain import du même membre ;
 *   - une colonne du fichier absente du dépouillement est signalée (jamais ignorée en silence) ; version 18 : l'administrateur peut
 *     la créer, à la fin du dépouillement, avec son titre tel quel (décision du 22/12/2026) ; annuler l'import la retire ;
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
/**
 * Grille propre : texte, lignes et colonnes vides de la fin retirées. Un texte trop long n'est pas raccourci : l'app le signale dans
 * l'aperçu (version 18). Tableau trop grand : refusé, jamais coupé en silence.
 */
function grillePropre_(g) {
  var out = (Array.isArray(g) ? g : []).map(function (r) {
    r = (Array.isArray(r) ? r : []).map(function (x) { return String(x == null ? '' : x).replace(/\r/g, ''); });
    while (r.length && !norm_(r[r.length - 1])) r.pop();
    return r;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}
function tropGrand_(g) {
  if (g.length > MAX_IMPORT_LIGNES + 10) return refus_('TROP_GROS', 'Tableau trop grand : ' + g.length + ' lignes (' + MAX_IMPORT_LIGNES + ' au plus).');
  var large = g.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  return large > MAX_IMPORT_COLONNES ? refus_('TROP_GROS', 'Tableau trop grand : ' + large + ' colonnes (' + MAX_IMPORT_COLONNES + ' au plus).') : null;
}
function tropLong_(seq, col, texte) { return 'Séq. ' + seq + ' · ' + col + ' : texte de ' + texte.length + ' caractères, trop long (' + MAX_TEXTE + ' au plus), pas repris.'; }
/** Numéro d'un import : I + date et heure + suffixe. */
function idImport_() { return 'I' + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + hasard_(3); }
/** Fichier à importer choisi par un contributeur : le sien, partagé avec son adresse, ou ouvert à toute personne qui a le lien. */
function peutOuvrir_(f, email) {
  var adresse = function (u) { try { return String(u && u.getEmail() || '').toLowerCase(); } catch (e) { return ''; } };
  try { if (adresse(f.getOwner()) === email) return true; } catch (e) {}
  try { if (f.getEditors().concat(f.getViewers()).some(function (u) { return adresse(u) === email; })) return true; } catch (e) {}
  try { return /^ANYONE(_WITH_LINK)?$/.test(String(f.getSharingAccess())); } catch (e) { return false; }
}
/**
 * Lire un fichier du Drive pour l'importer (le compte propriétaire du script doit pouvoir l'ouvrir).
 * Google Sheet : {nom, type: 'sheet', onglets: [noms], onglet, grille, fonds} (texte affiché et couleurs de l'onglet demandé, sinon du premier).
 * Excel / CSV / ODS : {nom, type: 'fichier', base64} (lu par l'app avec SheetJS, comme un fichier de l'ordinateur).
 */
function lireDrive_(base, corps) {
  var id = idDrive_(corps.lien);
  if (!id) return refus_('INVALIDE', 'Colle le lien du fichier Drive (Google Sheet ou Excel).');
  if (id === SpreadsheetApp.getActiveSpreadsheet().getId()) return refus_('INVALIDE', 'Ce lien est celui du dépouillement lui-même : choisis le tableau à importer.');
  var f;
  try { f = DriveApp.getFileById(id); } catch (e) { return refus_('INTROUVABLE', 'Fichier introuvable, ou pas partagé avec le compte propriétaire du dépouillement.'); }
  if (base.role !== 'administrateur' && !peutOuvrir_(f, base.email)) {
    return refus_('INTROUVABLE', 'Ce fichier n’est pas partagé avec toi (' + base.email + '). Partage-le avec ton adresse dans Drive, ou télécharge-le et choisis-le depuis ton ordinateur.');
  }
  if (f.isTrashed()) return refus_('INTROUVABLE', 'Ce fichier est dans la corbeille.');
  var type = f.getMimeType();
  if (type === MimeType.GOOGLE_SHEETS) {
    var ss = SpreadsheetApp.openById(id), onglets = ss.getSheets().map(function (x) { return x.getName(); });
    var fo = (corps.onglet && ss.getSheetByName(String(corps.onglet))) || ss.getSheets()[0];
    var plage = fo.getDataRange(), v = grillePropre_(plage.getDisplayValues()), gros = tropGrand_(v);
    if (gros) return gros;
    return extend_(base, { nom: f.getName(), type: 'sheet', onglets: onglets, onglet: fo.getName(), grille: v, fonds: fonds_(plage) });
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
    row[x.MEMBRE] = brut_(m); row[x['COLONNE DU FICHIER']] = brut_(cf); row[x['COLONNE DU DEPOUILLEMENT']] = brut_(norm_(c.colonne) || '(non reprise)');
    row[x['MODIFIE LE']] = maintenant; row[x.PAR] = base.email;
    garder.push(row);
  });
  var f = t.f, n = Math.max(f.getLastRow() - 1, 0);
  if (garder.length) f.getRange(2, 1, garder.length, t.largeur).setValues(garder);
  if (n > garder.length) f.getRange(2 + garder.length, 1, n - garder.length, t.largeur).clearContent();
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
 * Un contributeur envoie son tableau tel quel : {fichier, onglet, titres (n° de la ligne des titres, 0 = première), grille, fonds}.
 * Le tableau est gardé dans le dossier IMPORTS ; une proposition « tableau à importer » attend un administrateur.
 */
function envoyerTableau_(base, corps) {
  var g = grillePropre_(corps.grille), titres = Number(corps.titres) || 0;
  if (g.length < 2) return refus_('INVALIDE', 'Le tableau est vide.');
  var gros = tropGrand_(g);
  if (gros) return gros;
  if (titres < 0 || titres >= g.length) return refus_('INVALIDE', 'Ligne des titres introuvable.');
  var fichier = norm_(corps.fichier).slice(0, 150) || 'tableau', onglet = norm_(corps.onglet).slice(0, 100);
  var verrou = verrou_(25000);
  var id;
  try {
    var reste = resteEnvoi_(base), deja = reste.deja;
    if (reste.refus) return reste.refus;
    var s = table_(ONGLETS.soum, SOUM_COLS);
    id = nouvelId_(s);
    var d = dossierImports_(true);
    var nomJson = 'tableau-' + id + '.json';
    var fj = d.createFile(nomJson, JSON.stringify({ fichier: fichier, onglet: onglet, titres: titres, grille: g, fonds: fondsRecus_(corps.fonds), email: base.email }), MimeType.PLAIN_TEXT);
    var cols = (g[titres] || []).filter(function (x) { return norm_(x); }).length, lignes = g.length - titres - 1;
    ajouterLigne_(s, { ID: id, DATE: new Date(), EMAIL: base.email, TYPE: TYPE_TABLEAU, SEQUENCE: '', LIGNE: '', COLONNE: '(tableau)',
      'TEXTE ACTUEL': '', 'NOUVEAU TEXTE': fichier + (onglet ? ' › ' + onglet : '') + ' · ' + lignes + ' ligne' + (lignes > 1 ? 's' : '') + ' · ' + cols + ' colonne' + (cols > 1 ? 's' : ''),
      STATUT: STATUTS.attente, DONNEES: JSON.stringify({ fichierId: fj.getId(), fichier: fichier, onglet: onglet, lignes: lignes, colonnes: cols }) });
    SpreadsheetApp.flush();
    compterEnvoi_(base, deja);
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'tableau', auteur: base.email, id: id, texte: fichier });
  return extend_(base, { fait: 'propose', id: id, attente: enAttente_(base) });
}
/** Pour l'administrateur : le tableau d'une proposition « tableau à importer » et la correspondance mémorisée de son auteur. */
function tableauImport_(base, corps) {
  var t = trouverProposition_(corps.id);
  if (!t || t.p.type !== TYPE_TABLEAU) return refus_('INTROUVABLE', 'Tableau introuvable.');
  if (t.p.statut !== STATUTS.attente) return refus_('DEJA_DECIDE', 'Ce tableau est déjà ' + t.p.statut + '.');
  var j;
  try { j = JSON.parse(DriveApp.getFileById(t.p.donnees.fichierId).getBlob().getDataAsString('UTF-8')); }
  catch (e) { return refus_('INTROUVABLE', 'Le fichier du tableau n’est plus dans le dossier IMPORTS.'); }
  return extend_(base, { id: t.p.id, membre: t.p.email, fichier: j.fichier, onglet: j.onglet, titres: j.titres, grille: j.grille, fonds: j.fonds || {},
    correspondance: correspondances_()[t.p.email] || {} });
}
/**
 * Import par un administrateur (son propre fichier, ou le tableau d'un contributeur : soumission = id de la proposition).
 * corps : {fichier, membre, soumission, seqColonne, correspondance: [{fichier, colonne}] (sans elle, celle du membre reste comme avant :
 *   le tableau a été téléchargé depuis l'app), colonnesCreees: [titres à créer],
 *   version (du dépouillement après cet import, facultatif),
 *   changements: [{type: 'cellule', seq, colonne, avant, texte}, {type: 'ajout', seq, apres, valeurs: {colonne: texte}}]}
 * Chaque cellule est réécrite seulement si elle contient toujours le texte vu dans l'aperçu (sinon : conflit, rien n'est écrit pour elle).
 *
 * Version 18 : tout est d'abord préparé en mémoire. Puis chaque paquet est noté dans le JOURNAL AVANT d'être écrit, sous une ligne
 * « import d'un tableau » qui dit s'il est allé au bout. Coupé en route (Google arrête à 6 minutes), un import reste donc visible dans
 * l'Historique et s'annule comme un autre ; le relancer ne réécrit que ce qui manque.
 */
var PAQUET_CASES = 250, PAQUET_LIGNES = 100;
function importerTableau_(base, corps) {
  var ch = corps.changements || [], membre = norm_(corps.membre).toLowerCase().slice(0, 200), sc = norm_(corps.seqColonne);
  if (!membre) return refus_('INVALIDE', 'Indique de qui vient le tableau.');
  if (!sc) return refus_('INVALIDE', 'Colonne des numéros de séquence inconnue.');
  if (ch.length > 5000) return refus_('INVALIDE', 'Trop de changements dans un seul import (5000 au plus).');
  var fichier = norm_(corps.fichier).slice(0, 150), debut = Date.now(), plan, id = '', ecrits = 0, ajoutees = 0, creees = [], restees = 0;
  var verrou = verrou_(28000);
  try {
    var soum = tableauAttendu_(corps.soumission); if (soum && soum.refus) return soum.refus;
    var d = lignesDep_(sc); if (d.refus) return d.refus;
    var g = d.g, h = d.h;
    if (corps.correspondance) memoriserCorrespondance_(base, membre, corps.correspondance);
    var reperes = reperesDep_(g, h, d.iSeq), bouge = false;
    plan = preparerImport_(g, h, d.iSeq, sc, corps);
    id = idImport_();
    var total = plan.colonnes.length + plan.ajouts.length + plan.cases.length, soumId = soum ? soum.p.id : '';
    var commun = function (o) { return extend_({ EMAIL: base.email, ONGLET: ONGLETS.dep, SOUMISSION: soumId, IMPORT: id }, o); };
    if (total) {
      var etat = { membre: membre, fichier: fichier, prevu: total, etat: 'en cours' };
      var ligneImport = ecrireJournal_(commun({ ACTION: ACTION_IMPORT, COLONNE: '(tableau)', APRES: fichier || 'tableau', DONNEES: JSON.stringify(etat) }));
      try {
        if (plan.colonnes.length) {
          noterJournal_(plan.colonnes.map(function (c) { return commun({ ACTION: 'colonne créée', LIGNE: h + 1, COLONNE: c.nom, APRES: c.titre }); }));
          SpreadsheetApp.flush();
          creerColonnes_(g.f, h, plan.colonnes, plan.lignesAvant);
          creees = plan.colonnes.map(function (c) { return c.nom; });
          ecrits += creees.length;
        }
        // séquences ajoutées : de haut en bas, chaque suite de lignes insérée en une fois ; notées par paquets
        for (var i = 0; !bouge && i < plan.blocs.length && Date.now() - debut < TEMPS_IMPORT_MS;) {
          var paquet = [], lignes = [];
          do { paquet.push(plan.blocs[i]); lignes = lignes.concat(plan.blocs[i].lignes); i++; } while (i < plan.blocs.length && lignes.length + plan.blocs[i].lignes.length <= PAQUET_LIGNES);
          noterJournal_(lignes.map(function (m) {
            return commun({ ACTION: 'séquence ajoutée', LIGNE: m.ligne, COLONNE: '(ligne entière)', APRES: resumeLigne_(m.vals), SEQUENCE: m.seq, DONNEES: JSON.stringify({ valeurs: m.vals }) });
          }));
          SpreadsheetApp.flush();
          if (depBouge_(g.f, reperes)) { bouge = true; retirerJournal_(lignes.length); break; }
          paquet.forEach(function (b) {
            g.f.insertRowsAfter(b.debut - 1, b.lignes.length);
            var plage = g.f.getRange(b.debut, 1, b.lignes.length, plan.largeur);
            plage.setValues(b.lignes.map(function (m) { return m.row.map(brut_); }));
            plage.setBackground(null);       // pas de couleur devinée : l'administrateur colore les lignes dans le dépouillement
            Array.prototype.splice.apply(reperes.seqs, [b.debut - 1, 0].concat(b.lignes.map(function (m) { return m.seq; })));
          });
          SpreadsheetApp.flush();
          ajoutees += lignes.length;
        }
        ecrits += ajoutees;
        // cases : leurs numéros de ligne ne sont justes que si toutes les séquences ont été ajoutées
        for (var q = 0; !bouge && ajoutees === plan.ajouts.length && q < plan.cases.length && Date.now() - debut < TEMPS_IMPORT_MS; q += PAQUET_CASES) {
          var cases = plan.cases.slice(q, q + PAQUET_CASES);
          noterJournal_(cases.map(function (x) {
            return commun({ ACTION: 'import', LIGNE: x.n, COLONNE: x.col, AVANT: x.avant, APRES: x.texte, SEQUENCE: x.seq, DONNEES: JSON.stringify({ membre: membre, fichier: fichier }) });
          }));
          SpreadsheetApp.flush();
          if (depBouge_(g.f, reperes)) { bouge = true; retirerJournal_(cases.length); break; }
          ecrireCases_(g.f, cases);
          SpreadsheetApp.flush();
          ecrits += cases.length;
        }
        restees = total - ecrits;
        etat.etat = restees ? 'incomplet' : 'terminé';
      } catch (e) {
        etat.etat = 'incomplet';
        throw erreur_('IMPORT_COUPE', 'L’import s’est arrêté en route : ' + ecrits + ' écriture' + (ecrits > 1 ? 's' : '') + ' faite' + (ecrits > 1 ? 's' : '') + ' sur ' + total
          + '. Relance l’aperçu pour importer le reste, ou annule-le dans l’Historique. (' + (e && e.message || e) + ')');
      } finally {
        depChange_();
        var tj = tete_(ONGLETS.journal, JOURNAL_COLS);
        tj.f.getRange(ligneImport, tj.idx.DONNEES + 1).setValue(brut_(JSON.stringify(etat)));
      }
    }
    if (restees && bouge) plan.conflits.push('Le dépouillement a été modifié dans Google Sheets pendant l’import (ligne ou colonne ajoutée, supprimée ou déplacée). L’import s’est arrêté pour ne pas écrire sur la mauvaise séquence : '
      + restees + ' écriture' + (restees > 1 ? 's' : '') + ' pas faite' + (restees > 1 ? 's' : '') + '. Relance l’aperçu et importe le reste.');
    else if (restees) plan.conflits.push(restees + ' écriture' + (restees > 1 ? 's' : '') + ' pas faite' + (restees > 1 ? 's' : '') + ' : import trop long pour Google (6 min). Relance l’aperçu et importe le reste.');
    if (corps.version != null) versionDepouillement_(base, corps.version, total ? id : '');
    if (soum && !restees) majProposition_(soum.s, soum.i, { STATUT: ecrits || importDeja_(soumId) ? STATUTS.validee : STATUTS.refusee, 'DECIDE PAR': base.email, 'DECIDE LE': new Date(),
      'TEXTE ECRIT': ecrits + ' écriture' + (ecrits > 1 ? 's' : '') + (total ? ' · import ' + id : '') });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  if (ecrits) evenement_({ type: 'importTableau', auteur: base.email, cible: EMAIL_RE.test(membre) ? membre : '', n: ecrits, texte: fichier, membre: membre });
  return extend_(base, { fait: 'importe', import: id, ecrits: ecrits, ajoutees: ajoutees, colonnes: creees, restees: restees, conflits: plan.conflits, attente: enAttente_(base) });
}
/** La proposition « tableau à importer » que cet import traite ; null s'il n'y en a pas, {refus} si elle n'est plus à traiter. */
function tableauAttendu_(id) {
  if (!id) return null;
  var t = trouverProposition_(id);
  if (!t || t.p.type !== TYPE_TABLEAU) return { refus: refus_('INTROUVABLE', 'Tableau introuvable.') };
  return t.p.statut === STATUTS.attente ? t : { refus: refus_('DEJA_DECIDE', 'Ce tableau est déjà ' + t.p.statut + '.') };
}
/** Le dépouillement prêt à être refait : {g, v (grille), f (onglet), h (ligne des titres), iSeq}, ou {refus}. */
function lignesDep_(sc) {
  var g = grilleDep_();
  if (!g) return { refus: refus_('CONFLIT', 'Onglet DEPOUILLEMENT introuvable.') };
  var h = enTete_(g.v, [sc]), cs = h < 0 ? { err: 'Colonne « ' + sc + ' » introuvable dans le dépouillement.' } : colonne_(g.v, h, sc);
  return cs.err ? { refus: refus_('CONFLIT', cs.err) } : { g: g, v: g.v, f: g.f, h: h, iSeq: cs.i };
}
/** Ce tableau a-t-il déjà été importé en partie (import coupé, puis relancé) ? */
function importDeja_(soumId) {
  var j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j);
  for (var k = j.aff.length - 1; k >= 1; k--) {
    if (norm_(j.aff[k][j.idx.SOUMISSION]) !== soumId || norm_(j.aff[k][j.idx.ONGLET]) !== ONGLETS.dep) continue;
    var e = entree_(j, k, annulees);
    if (e && e.import && e.annulable) return true;
  }
  return false;
}
/**
 * Import préparé sur la grille gardée en mémoire (rien n'est écrit) : colonnes à créer (à la fin), séquences à ajouter à leur place,
 * regroupées en suites de lignes, cases à écrire à leur place finale, et ce qui ne se fera pas (conflits).
 */
function preparerImport_(g, h, iSeq, sc, corps) {
  var ch = corps.changements || [], tete = g.v[h], conflits = [], colonnes = prevoirColonnes_(g.v, h, sc, corps.colonnesCreees, conflits), ajouts = [], cases = [], lignesAvant = g.v.length, date = false;
  var largeur = Math.max(tete.length, 1), colonneDe = {};
  var indexCol = function (nom) { if (!(nom in colonneDe)) colonneDe[nom] = colonne_(g.v, h, nom); return colonneDe[nom]; };
  // 1. séquences ajoutées : sous celle que l'app indique (« apres »), sinon à leur place d'après leur numéro
  ch.filter(function (c) { return c.type === 'ajout'; }).forEach(function (c) {
    var seq = norm_(c.seq);
    if (!seq) return;
    var deja = existeSeq_(g.v, h, iSeq, seq);
    if (deja) { conflits.push('Séq. ' + seq + ' : déjà dans le dépouillement' + (deja !== seq ? ' (écrite « ' + deja + ' »)' : '') + ', pas ajoutée.'); return; }
    var vals = {}, src = c.valeurs || {}, row = [];
    for (var i = 0; i < largeur; i++) row.push('');
    for (var k in src) {
      var col = titre_(k), tx = texteSaisi_(src[k]);
      if (!norm_(tx) || plier_(col) === plier_(sc)) continue;
      if (estTournage_(col)) { date = true; continue; }
      if (tx.length > MAX_TEXTE) { conflits.push(tropLong_(seq, col, tx)); continue; }
      var cc = indexCol(col);
      if (cc.err) { conflits.push('Séq. ' + seq + ' · ' + cc.err); continue; }
      vals[titre_(tete[cc.i])] = tx; row[cc.i] = tx;
    }
    vals[titre_(tete[iSeq])] = seq; row[iSeq] = seq;
    var ap = norm_(c.apres) ? ligneSeq_(g.v, h, iSeq, c.apres, 0) : null;
    var m = { seq: seq, vals: vals, row: row }, place = ap && !ap.err ? ap.n : placeParNumero_(g.v, h, iSeq, seq);
    row.ajout = m;
    g.v.splice(place, 0, row);
    ajouts.push(m);
  });
  if (date) conflits.push('Les dates de tournage du fichier ne sont pas reprises : elles viennent des FDS et du PDT.');
  var blocs = [];
  g.v.forEach(function (l, r) {
    if (!l.ajout) return;
    var m = l.ajout, dernier = blocs[blocs.length - 1];
    m.ligne = r + 1; delete l.ajout;
    if (dernier && dernier.debut + dernier.lignes.length === m.ligne) dernier.lignes.push(m); else blocs.push({ debut: m.ligne, lignes: [m] });
  });
  // 2. cases des séquences déjà là
  var index = indexSeq_(g.v, h, iSeq);
  ch.filter(function (c) { return c.type === 'cellule'; }).forEach(function (c) {
    var seq = norm_(c.seq), col = titre_(c.colonne), texte = texteSaisi_(c.texte);
    if (!seq || !col || plier_(col) === plier_(sc) || !norm_(texte)) return;   // une case vide du fichier ne vide jamais une case
    if (estTournage_(col)) { conflits.push('Séq. ' + seq + ' · ' + col + ' : la date de tournage vient des FDS et du PDT.'); return; }
    if (texte.length > MAX_TEXTE) { conflits.push(tropLong_(seq, col, texte)); return; }
    var cc = indexCol(col); if (cc.err) { conflits.push('Séq. ' + seq + ' · ' + cc.err); return; }
    var l = ligneIndex_(index, seq); if (l.err) { conflits.push('Séq. ' + seq + ' · ' + l.err); return; }
    var actuel = norm_(g.v[l.n - 1][cc.i]);
    if (norm_(texte) === actuel) return;       // déjà écrit (import relancé après une coupure)
    if (actuel !== norm_(c.avant)) { conflits.push('Séq. ' + seq + ' · ' + col + ' : la case a changé depuis l’aperçu, rien n’est écrit.'); return; }
    cases.push({ n: l.n, c: cc.i, v: brut_(texte), seq: norm_(g.v[l.n - 1][iSeq]), col: titre_(tete[cc.i]), avant: actuel, texte: texte });
    g.v[l.n - 1][cc.i] = texte;
  });
  return { colonnes: colonnes, ajouts: ajouts, blocs: blocs, cases: cases, conflits: conflits, largeur: largeur, lignesAvant: lignesAvant };
}
/** Colonnes à créer à la fin du dépouillement, ajoutées à la grille gardée en mémoire (creerColonnes_ les écrit dans le Sheet). */
function prevoirColonnes_(v, h, sc, titres, conflits) {
  var out = [], tete = v[h];
  (titres || []).slice(0, MAX_IMPORT_COLONNES).forEach(function (t) {
    var titre = norm_(t).slice(0, 300), nom = titre_(titre);
    if (!nom || plier_(nom) === plier_(sc)) return;
    if (estTournage_(nom)) { conflits.push('Colonne « ' + nom + ' » pas créée : la date de tournage vient des FDS et du PDT.'); return; }
    if (tete.some(function (x) { return plier_(x) === plier_(nom); })) return;   // créée entre-temps : c'est elle qui reçoit les textes
    out.push({ nom: nom, titre: titre, i: tete.length });
    v.forEach(function (l, r) { l.push(r === h ? titre : ''); });
  });
  return out;
}
/** Colonnes ajoutées à la fin du dépouillement, titre tel quel, avec la mise en forme du titre voisin et sans couleur dans les cases. */
function creerColonnes_(f, h, colonnes, lignes) {
  var premiere = colonnes[0].i + 1, k = colonnes.length, manque = premiere + k - 1 - f.getMaxColumns();
  if (manque > 0) f.insertColumnsAfter(f.getMaxColumns(), manque);
  var titres = f.getRange(h + 1, premiere, 1, k);
  titres.setValues([colonnes.map(function (c) { return brut_(c.titre); })]);
  if (premiere > 1) try { f.getRange(h + 1, premiere - 1).copyTo(titres, { formatOnly: true }); } catch (e) {}
  if (lignes > h + 1) try { f.getRange(h + 2, premiere, lignes - h - 1, k).setBackground(null).setWrap(true); } catch (e) {}
  SpreadsheetApp.flush();
}
/** Version affichée du dépouillement (PARAMETRES › VERSION DEPOUILLEMENT), changée par un import ; revient avec l'annulation de cet import. */
var PARAM_VERSION = 'VERSION DEPOUILLEMENT';
function versionDepouillement_(base, version, idImport) {
  var v = texteSaisi_(version).replace(/\n/g, ' ').trim().slice(0, 40), avant = parametre_(PARAM_VERSION);
  if (v === avant) return;
  ecrireJournal_({ EMAIL: base.email, ACTION: 'version du dépouillement', ONGLET: ONGLETS.params, COLONNE: PARAM_VERSION, AVANT: avant, APRES: v, IMPORT: idImport || '' });
  ecrireParametre_(PARAM_VERSION, v);
}
function ecrireParametre_(nom, valeur) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), f = ss.getSheetByName(ONGLETS.params) || ss.insertSheet(ONGLETS.params);
  var v = f.getDataRange().getDisplayValues(), n = 0;
  for (var i = 1; i < v.length && !n; i++) if (plier_(v[i][0]) === plier_(nom)) n = i + 1;
  if (n) f.getRange(n, 2).setValue(brut_(valeur)); else f.appendRow([brut_(nom), brut_(valeur)]);
  delete MEMO_.params;
}
/**
 * Version 24 : le verrou du script n'arrête pas quelqu'un qui travaille directement dans le Sheet. Les titres et les numéros de séquence sont
 * donc relus juste avant chaque paquet d'un import : une ligne insérée, supprimée ou triée à la main décalerait sinon tous les textes.
 */
function reperesDep_(g, h, iSeq) { return { h: h, iSeq: iSeq, titres: g.v[h].map(plier_), seqs: g.v.map(function (l) { return norm_(l[iSeq]); }) }; }
function depBouge_(f, x) {
  if (f.getLastRow() < x.seqs.length && x.seqs.slice(f.getLastRow()).some(Boolean)) return true;
  var n = Math.min(x.seqs.length, f.getMaxRows());
  if (f.getMaxColumns() < x.titres.length) return true;
  var titres = f.getRange(x.h + 1, 1, 1, x.titres.length).getDisplayValues()[0], seqs = f.getRange(1, x.iSeq + 1, n, 1).getDisplayValues();
  return titres.some(function (t, i) { return plier_(t) !== x.titres[i]; }) || seqs.some(function (l, i) { return norm_(l[0]) !== x.seqs[i]; });
}
/** Les n dernières lignes du JOURNAL, notées pour un paquet qui n'a finalement pas été écrit (le verrou est tenu : personne n'a noté après). */
function retirerJournal_(n) {
  var f = tete_(ONGLETS.journal, JOURNAL_COLS).f, d = f.getLastRow();
  f.getRange(d - n + 1, 1, n, f.getLastColumn()).clearContent();
  delete MEMO_['t:' + ONGLETS.journal];
}
/** Temps laissé à un import ou à son annulation avant de s'arrêter proprement (Google coupe à 6 minutes). */
var TEMPS_IMPORT_MS = 270000;
/**
 * Cases [{n (ligne), c (index de colonne), v}] réunies en aussi peu de rectangles que possible : cases voisines d'une même ligne ensemble,
 * et lignes qui se suivent sur les mêmes colonnes.
 */
function rectangles_(cases) {
  var tri = cases.slice().sort(function (a, b) { return a.n - b.n || a.c - b.c; }), derniers = {}, blocs = [], i = 0;
  while (i < tri.length) {
    var j = i;
    while (j + 1 < tri.length && tri[j + 1].n === tri[i].n && tri[j + 1].c === tri[j].c + 1) j++;
    var vals = tri.slice(i, j + 1).map(function (x) { return x.v; }), cle = tri[i].c + ':' + vals.length, b = derniers[cle];
    if (b && b.n + b.vals.length === tri[i].n) b.vals.push(vals);
    else { b = derniers[cle] = { n: tri[i].n, c: tri[i].c, vals: [vals] }; blocs.push(b); }
    i = j + 1;
  }
  return blocs;
}
function ecrireCases_(f, cases) {
  rectangles_(cases).forEach(function (b) {
    if (b.vals.length === 1 && b.vals[0].length === 1) f.getRange(b.n, b.c + 1).setValue(b.vals[0][0]);
    else f.getRange(b.n, b.c + 1, b.vals.length, b.vals[0].length).setValues(b.vals);
  });
}
/**
 * Annuler tout un import (numéro I…), terminé ou coupé en route : chaque écriture est défaite si la case (ou la séquence ajoutée) n'a pas
 * changé depuis ; sinon elle est laissée et signalée. Une écriture notée mais jamais faite (import coupé) n'a rien à défaire. Une colonne
 * créée est retirée si elle est vide, où qu'elle ait été déplacée. Marche aussi pour un réimport d'Excel validé.
 * Ordre inverse de l'import : défaire d'abord, marquer « annulé » ensuite. Coupée en route, l'annulation se relance et finit.
 * Version 18 : le tableau d'un contributeur revient « en attente », avec la version affichée du dépouillement.
 */
function annulerImport_(base, corps) {
  var id = norm_(corps.import), defaits = 0, dejaFaits = 0, laisses = [], restees = 0, debut = Date.now();
  if (!/^I[0-9A-Z]+$/.test(id)) return refus_('INVALIDE', 'Numéro d’import inconnu.');
  var verrou = verrou_(28000);
  try {
    var j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j), lignes = [], versions = [], tete = null, remplace = null, couleurs = null, soumId = '';
    for (var k = j.aff.length - 1; k >= 1; k--) {
      if (norm_(j.aff[k][j.idx.IMPORT]) !== id) continue;
      var e = entree_(j, k, annulees);
      if (!e || e.action === 'annulation' || e.annulePar) continue;
      if (e.soumission) soumId = e.soumission;
      if (e.action === ACTION_IMPORT) tete = e;
      else if (e.action === ACTION_REMPLACE) remplace = e;
      else if (e.action === ACTION_COULEURS) couleurs = e;
      else if (e.action === 'version du dépouillement') versions.push(e);
      else if (e.onglet === ONGLETS.dep) lignes.push(e);
    }
    if (remplace) return annulerRemplacement_(base, j, remplace, versions, corps);
    if (!lignes.length && !couleurs) return refus_('INTROUVABLE', 'Rien à annuler : cet import est déjà annulé (ou n’a rien écrit).');
    if (importsDuJournal_(j, annulees).some(function (x) { return x.id === id && x.etat === 'remplacé'; })) return refus_('CONFLIT', 'Un autre tableau a remplacé tout le dépouillement depuis cet import : rien n’a été annulé.');
    if (couleurs) return annulerCouleurs_(base, j, couleurs, corps);
    var d = lignesDep_(norm_(corps.seqColonne)); if (d.refus) return d.refus;
    var g = d.g, h = d.h, cases = [], retirer = [], marques = [], colonnes = [], index = indexSeq_(g.v, h, d.iSeq);
    var marque = function (e, o) { return extend_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: e.onglet, LIGNE: e.ligne, COLONNE: e.colonne, SOUMISSION: marque_(e), SEQUENCE: e.seq }, o || {}); };
    var laisse = function (e, m) { laisses.push((e.seq ? 'Séq. ' + e.seq + (e.colonne && e.colonne.charAt(0) !== '(' ? ' · ' + e.colonne : '') : 'Colonne « ' + e.colonne + ' »') + ' : ' + m); };
    var rien = function (e, texte) { marques.push(marque(e, { AVANT: texte, APRES: texte })); dejaFaits++; };
    // tout est vérifié sur la grille gardée en mémoire
    lignes.forEach(function (e) {
      if (e.action === 'colonne créée') { colonnes.push(e); return; }
      if (e.action === 'séquence supprimée') { laisse(e, 'séquence supprimée : à annuler ligne par ligne dans l’Historique'); return; }
      var l = ligneIndex_(index, e.seq);
      if (e.action === 'séquence ajoutée') {
        if (l.absente) { rien(e, '(séquence absente)'); return; }
        if (l.err) { laisse(e, l.err); return; }
        var actuel = resumeLigne_(ligneTexte_(g, h, l.n));
        if (!memeTexte_(e, resumeTrie_(actuel), resumeTrie_(e.apres))) { laisse(e, 'modifiée depuis son ajout'); return; }
        retirer.push({ n: l.n, m: marque(e, { LIGNE: l.n, COLONNE: '(ligne entière)', AVANT: actuel, APRES: '(séquence retirée)' }) });
        g.v[l.n - 1].retiree = true;
        return;
      }
      if (l.err) { laisse(e, l.err); return; }
      var cc = colonne_(g.v, h, e.colonne); if (cc.err) { laisse(e, cc.err); return; }
      var texte = norm_(g.v[l.n - 1][cc.i]);
      if (texte === e.avant) { rien(e, texte); return; }
      if (!memeTexte_(e, texte, e.apres)) { laisse(e, 'a changé depuis'); return; }
      cases.push({ n: l.n, c: cc.i, v: brut_(e.avant), m: marque(e, { LIGNE: l.n, AVANT: texte, APRES: e.avant }) });
      g.v[l.n - 1][cc.i] = e.avant;
    });
    var temps = function () { return Date.now() - debut < TEMPS_IMPORT_MS; };
    for (var q = 0; q < cases.length && temps(); q += PAQUET_CASES) {
      var paquet = cases.slice(q, q + PAQUET_CASES);
      ecrireCases_(g.f, paquet); SpreadsheetApp.flush();
      noterJournal_(paquet.map(function (x) { return x.m; }));
      defaits += paquet.length;
    }
    // séquences retirées : de bas en haut, par suites de lignes
    retirer.sort(function (a, b) { return b.n - a.n; });
    for (var i = 0; i < retirer.length && temps();) {
      var lot = [];
      do {
        var i0 = i;
        while (i + 1 < retirer.length && retirer[i + 1].n === retirer[i].n - 1 && lot.length + i - i0 + 1 < PAQUET_LIGNES) i++;
        g.f.deleteRows(retirer[i].n, i - i0 + 1);
        lot = lot.concat(retirer.slice(i0, i + 1)); i++;
      } while (i < retirer.length && lot.length < PAQUET_LIGNES);
      SpreadsheetApp.flush();
      noterJournal_(lot.map(function (x) { return x.m; }));
      defaits += lot.length;
    }
    restees = cases.length + retirer.length - defaits;
    noterJournal_(marques);
    // colonnes créées : retrouvées par leur titre, retirées seulement si elles sont vides (de droite à gauche)
    if (!restees) {
      colonnes.map(function (e) { return { e: e, c: colonne_(g.v, h, e.colonne) }; }).sort(function (a, b) { return (b.c.i || 0) - (a.c.i || 0); }).forEach(function (x) {
        if (x.c.err) {
          if (g.v[h].some(function (t) { return plier_(t) === plier_(x.e.colonne); })) laisse(x.e, 'deux colonnes portent ce titre, aucune n’est retirée');
          else { noterJournal_([marque(x.e, { APRES: '(colonne absente)' })]); dejaFaits++; }
          return;
        }
        var textes = g.v.filter(function (l, r) { return r > h && !l.retiree && norm_(l[x.c.i]); }).length;
        if (textes) { laisse(x.e, 'remplie depuis (' + textes + ' case' + (textes > 1 ? 's' : '') + '), elle reste dans le dépouillement'); return; }
        g.f.deleteColumn(x.c.i + 1); SpreadsheetApp.flush();
        g.v.forEach(function (l) { l.splice(x.c.i, 1); });
        noterJournal_([marque(x.e, { AVANT: x.e.apres, APRES: '(colonne retirée)' })]);
        defaits++;
      });
      versions.forEach(function (e) {
        if (parametre_(PARAM_VERSION) !== e.apres) return;
        ecrireParametre_(PARAM_VERSION, e.avant);
        noterJournal_([marque(e, { AVANT: e.apres, APRES: e.avant })]);
      });
      if (tete) noterJournal_([marque(tete, { APRES: '(import annulé)' })]);
      var t = soumId ? trouverProposition_(soumId) : null;
      if (t && t.p.type === TYPE_TABLEAU && t.p.statut !== STATUTS.attente) majProposition_(t.s, t.i, { STATUT: STATUTS.attente, 'DECIDE PAR': '', 'DECIDE LE': '', 'TEXTE ECRIT': '' });
    } else laisses.push(restees + ' écriture' + (restees > 1 ? 's' : '') + ' pas encore défaite' + (restees > 1 ? 's' : '') + ' : annulation trop longue pour Google (6 min). Relance « Annuler l’import » pour finir.');
    depChange_();
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, extend_({ fait: 'importAnnule', defaits: defaits, dejaFaits: dejaFaits, laisses: laisses, restees: restees, attente: enAttente_(base), parametres: lireOnglet_(ONGLETS.params, false).valeurs }, lireJournal_()));
}

/* =====================================================================================
 * Version 19 : un tableau prend la place de tout le dépouillement ; des séquences changent de numéro
 * ===================================================================================== */

/* ---------- ce qui suit une séquence quand son numéro change ---------- */

function retiree_(seq) { return seq + ' (retirée)'; }
function estRetiree_(seq) { return / \(retirée\)$/.test(norm_(seq)); }
/**
 * paires = [[ancien numéro, nouveau]] des séquences dont le numéro change. Nouveau vide : la séquence a disparu, ce qui la concernait devient
 * « 307 (retirée) » et ne passe jamais à une autre. Ancien vide : une séquence nouvelle reprend un numéro déjà pris (sert au retour en arrière).
 * Renvoie la fonction qui donne le nouveau numéro d'une séquence.
 */
function suite_(paires) {
  var t = {};
  paires.forEach(function (p) { var k = 's' + cleSeq_(p[0]); if (p[0] && !t[k]) t[k] = p[1] || retiree_(p[0]); });
  return function (seq) { return t['s' + cleSeq_(seq)] || norm_(seq); };
}
function envers_(paires) { return paires.map(function (p) { return [p[1] || retiree_(p[0]), p[0]]; }); }
/**
 * Numéros qui changent quand les lignes de v deviennent la cible ([{de: ligne d'aujourd'hui ou 0, textes}]). Une question sur un numéro écrit
 * deux fois reste où elle est, tant qu'une de ces lignes le garde.
 */
function pairesDe_(v, h, iSeq, cible) {
  var nouveau = {}, par = {}, ordre = [], out = [];
  cible.forEach(function (l) { if (l.de) nouveau[l.de] = norm_(l.textes[iSeq]); });
  for (var r = h + 1; r < v.length; r++) {
    var a = norm_(v[r][iSeq]), k = 's' + cleSeq_(a);
    if (!a) continue;
    if (!par[k]) { par[k] = { a: a, b: [], change: false }; ordre.push(par[k]); }
    if (nouveau[r + 1]) par[k].b.push(nouveau[r + 1]);
  }
  ordre.forEach(function (x) {
    x.change = !x.b.some(function (b) { return cleSeq_(b) === cleSeq_(x.a); });
    if (x.change) out.push([x.a, x.b[0] || '']);
  });
  cible.forEach(function (l) {
    var b = norm_(l.textes[iSeq]), x = par['s' + cleSeq_(b)];
    if (!l.de && b && x && x.change) out.push(['', b]);
  });
  return out;
}
/** Chaque changement de numéros noté dans le JOURNAL, et chaque retour en arrière, dans l'ordre : {k (index de la ligne), suivre}. */
function passages_(j) {
  if (j.passages) return j.passages;
  var x = j.idx, out = [], par = {};
  for (var k = 1; k < j.aff.length; k++) {
    var a = j.aff[k], action = norm_(a[x.ACTION]), p = null;
    if (action === ACTION_REMPLACE || action === ACTION_NUMEROS) p = par[norm_(a[x.ID])] = donnees_(a[x.DONNEES]).paires || [];
    else if (action === 'annulation' && par[norm_(a[x.SOUMISSION])]) p = envers_(par[norm_(a[x.SOUMISSION])]);
    if (p && p.length) out.push({ k: k, suivre: suite_(p) });
  }
  return (j.passages = out);
}
/** Numéro d'aujourd'hui d'une séquence notée à la ligne k du JOURNAL. */
function numeroActuel_(j, k, seq) {
  if (seq) passages_(j).forEach(function (p) { if (p.k > k) seq = p.suivre(seq); });
  return seq;
}
/**
 * Les questions, les propositions, les intentions déco et les lignes du PDT reliées à la main suivent leur séquence. Une ligne du PDT reliée par son numéro (le
 * même, ou 110 pour la 10) le reste. Renvoie {cle (PDT en place), lignes: [[ligne, avant, après]]}, à redonner (remettre) pour revenir en arrière.
 * Tout est lu avant d'écrire : ces écritures partent ensemble, avec celles que l'appelant ajoute juste après sans rien lire.
 */
function suivreNumeros_(paires, remettre) {
  var suivre = suite_(paires), pdt = { cle: '', lignes: [] }, i;
  if (!paires.length) return pdt;
  var q = table_(ONGLETS.questions, QUESTIONS_COLS), s = table_(ONGLETS.soum, SOUM_COLS), x = s.idx, tables = [q, s];
  q.cases = []; s.cases = [];
  var changer = function (t, i, col, texte) { if (texte !== norm_(t.aff[i][t.idx[col]])) t.cases.push({ n: i + 1, c: t.idx[col], v: brut_(texte) }); };
  for (i = 1; i < q.aff.length; i++) changer(q, i, 'SEQUENCE', suivre(q.aff[i][q.idx.SEQUENCE]));
  for (i = 1; i < s.aff.length; i++) {
    var attente = norm_(s.aff[i][x.STATUT]) === STATUTS.attente, dn = attente ? donnees_(s.aff[i][x.DONNEES]) : {}, sc = titre_(dn.seqColonne);
    if (!attente || norm_(s.aff[i][x.TYPE]) !== 'ajout de séquence') changer(s, i, 'SEQUENCE', suivre(s.aff[i][x.SEQUENCE]));   // séquence proposée : son numéro n'existe pas encore
    if (dn.apres) { dn.apres = suivre(dn.apres); changer(s, i, 'TEXTE ACTUEL', 'Après la séquence ' + dn.apres); }
    if (dn.contenu && dn.contenu[sc]) dn.contenu[sc] = suivre(dn.contenu[sc]);
    if (dn.apres || dn.contenu) changer(s, i, 'DONNEES', JSON.stringify(dn));
  }
  if (ongletExiste_(ONGLETS.intentions)) {
    var t = table_(ONGLETS.intentions, INTENTIONS_COLS);
    t.cases = []; tables.push(t);
    for (i = 1; i < t.aff.length; i++) ['SEQUENCES', 'A REMETTRE'].forEach(function (col) { changer(t, i, col, numerosLus_(t.aff[i][t.idx[col]]).map(suivre).join(', ')); });
  }
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.pdt)) {
    var p = table_(ONGLETS.pdt, PDT_COLS), garde = {};
    x = p.idx; p.cases = []; tables.push(p); pdt.cle = p.aff[1] ? norm_(p.aff[1][x['CLE FICHIER']]) : '';
    if (remettre && remettre.cle === pdt.cle) remettre.lignes.forEach(function (l) { garde[l[0]] = l; });
    for (i = 1; i < p.aff.length; i++) {
      var seq = norm_(p.aff[i][x.SEQUENCE]), num = cleSeq_(p.aff[i][x['NUMERO PDT']]), k = cleSeq_(seq), l = garde[i + 1], nouveau;
      if (!seq || seq === '-') continue;
      if (l && l[2] === seq) nouveau = l[1];
      else if (k === num || '1' + k.replace(/^(\d)(?!\d)/, '0$1') === num) continue;
      else nouveau = seq.split(',').map(suivre).join(', ');
      if (nouveau !== seq) { changer(p, i, 'SEQUENCE', nouveau); pdt.lignes.push([i + 1, seq, nouveau]); }
    }
  }
  tables.forEach(function (t) { ecrireCases_(t.f, t.cases); delete MEMO_['t:' + t.nom]; });
  return pdt;
}
/** Revient aux numéros d'avant l'écriture e, si ce qui les suit avait suivi ; noté dans la foulée, pour ne jamais le faire deux fois. */
function revenirNumeros_(e) {
  if (!e.donnees.suivi) return;
  suivreNumeros_(envers_(e.donnees.paires || []), e.donnees.pdt);
  e.donnees.suivi = false; noterDonnees_(e.n, e.donnees);
}
/** Où va une séquence proposée : sous celle que la personne a choisie ; si un tableau l'a retirée depuis, à sa place d'après son numéro. */
function placeProposee_(g, h, iSeq, dn, seq) {
  if (estRetiree_(dn.apres)) return { n: placeParNumero_(g.v, h, iSeq, seq) };
  return dn.apres || dn.apresLigne ? ligneSeq_(g.v, h, iSeq, dn.apres, dn.apresLigne) : { n: h + 1 };
}

/* ---------- refaire toutes les lignes du dépouillement ---------- */

/** Une case de Google contient 50 000 caractères au plus. */
var MAX_CASE = 45000;
/** Au-delà, les colonnes touchées sont réécrites en entier : plus rapide que des centaines de petites écritures. */
var MAX_RECTANGLES = 800;
/** Lignes qui peuvent rester à leur place (la plus longue suite de numéros de ligne croissants) : [vrai ou faux]. 0 = ligne nouvelle. */
function enPlace_(de) {
  var fins = [], avant = [], out = de.map(function () { return false; });
  de.forEach(function (n, i) {
    if (!n) return;
    var a = 0, b = fins.length;
    while (a < b) { var m = (a + b) >> 1; if (de[fins[m]] < n) a = m + 1; else b = m; }
    avant[i] = a ? fins[a - 1] : -1; fins[a] = i;
  });
  for (var i = fins.length ? fins[fins.length - 1] : -1; i >= 0; i = avant[i]) out[i] = true;
  return out;
}
/** Suites de nombres qui se suivent (de 1 en 1) dans une liste croissante : [{debut, n}]. */
function suites_(l) {
  var out = [];
  l.forEach(function (x) { var d = out[out.length - 1]; if (d && d.debut + d.n === x) d.n++; else out.push({ debut: x, n: 1 }); });
  return out;
}
/**
 * Refait toutes les lignes sous les titres. d = lignesDep_ ; cible = [{de, textes, fonds}] dans l'ordre voulu : de = la ligne d'aujourd'hui qui
 * prend cette place (0 : ligne nouvelle), fonds = ses couleurs (seulement pour remettre un état d'avant). Une ligne gardée n'est pas réécrite :
 * seules ses cases dont le texte change le sont. Elle garde donc ses couleurs, ses notes et la mise en forme de ses mots, même déplacée.
 */
function refaireLignes_(d, cible) {
  var f = d.f, v = d.v, h = d.h, largeur = v[h].length, toute = f.getMaxColumns(), restent = enPlace_(cible.map(function (l) { return l.de; }));
  try { var corps = f.getRange(h + 2, 1, f.getMaxRows() - h - 1, toute); if (corps.getMergedRanges().length) corps.breakApart(); } catch (e) {}
  // lignes nouvelles ou déplacées : insérées de bas en haut sous celle qui reste au-dessus d'elles
  var trous = [{ sous: h + 1, n: 0 }];
  cible.forEach(function (l, i) { if (restent[i]) trous.push({ sous: l.de, n: 0 }); else trous[trous.length - 1].n++; });
  trous = trous.filter(function (t) { return t.n; });
  trous.slice().reverse().forEach(function (t) {
    if (t.sous === h + 1 && f.getMaxRows() > h + 1) f.insertRowsBefore(h + 2, t.n);   // sous les titres, elles en prendraient la mise en forme
    else f.insertRowsAfter(t.sous, t.n);
  });
  var place = function (r) { return trous.reduce(function (s, t) { return s + (t.sous < r ? t.n : 0); }, r); };
  var sous = h + 1, rang = 0, ou = cible.map(function (l, i) { if (restent[i]) { sous = l.de; rang = 0; return place(sous); } return place(sous) + ++rang; });
  // lignes déplacées : recopiées telles quelles, puis les anciennes sont enlevées avec celles qui ne sont plus dans la cible
  var perdues = {};
  for (var i = 0; i < cible.length; i++) {
    if (restent[i] || !cible[i].de) continue;
    var de = place(cible[i].de), n = 1;
    while (i + n < cible.length && !restent[i + n] && cible[i + n].de && place(cible[i + n].de) === de + n && ou[i + n] === ou[i] + n) n++;
    try { f.getRange(de, 1, n, toute).copyTo(f.getRange(ou[i], 1, n, toute)); } catch (e) { for (var k = 0; k < n; k++) perdues[i + k] = true; }
    i += n - 1;
  }
  SpreadsheetApp.flush();
  var gardees = {}, partent = [];
  cible.forEach(function (l, i) { if (restent[i]) gardees[l.de] = true; });
  for (var r = h + 2; r <= v.length; r++) if (!gardees[r]) partent.push(place(r));
  suites_(partent).reverse().forEach(function (s) { f.deleteRows(s.debut, s.n); });
  SpreadsheetApp.flush();
  // textes : lignes nouvelles en entier, ailleurs seulement ce qui change
  var cases = [], neuves = [], colonnes = {};
  cible.forEach(function (l, i) {
    if (!l.de || perdues[i]) { neuves.push(i); return; }
    l.textes.forEach(function (t, c) { if (norm_(t) !== norm_(v[l.de - 1][c])) { cases.push({ n: h + 2 + i, c: c, v: brut_(t) }); colonnes[c] = true; } });
  });
  suites_(neuves).forEach(function (s) {
    f.getRange(h + 2 + s.debut, 1, s.n, largeur).setValues(cible.slice(s.debut, s.debut + s.n).map(function (l) { return l.textes.map(brut_); }));
    f.getRange(h + 2 + s.debut, 1, s.n, toute).setBackground(null);       // pas de couleur devinée
  });
  if (rectangles_(cases).length > MAX_RECTANGLES) {
    suites_(Object.keys(colonnes).map(Number).sort(function (a, b) { return a - b; })).forEach(function (s) {
      f.getRange(h + 2, s.debut + 1, cible.length, s.n).setValues(cible.map(function (l) { return l.textes.slice(s.debut, s.debut + s.n).map(brut_); }));
    });
  } else ecrireCases_(f, cases);
  if (cible[0].fonds) f.getRange(h + 2, 1, cible.length, largeur).setBackgrounds(cible.map(function (l) { return l.fonds; }));
  SpreadsheetApp.flush();
  depChange_();
}
/** Le dépouillement relu dit-il ce qui devait être écrit ? cols : les colonnes comparées. Renvoie l'empreinte de ce qui a été relu, ou s'arrête. */
function verifierLignes_(h, cible, cols) {
  var v = grilleDep_().v, faux = 0;
  cible.forEach(function (l, i) { var lu = v[h + 1 + i] || []; cols.forEach(function (c) { if (norm_(lu[c]) !== norm_(l.textes[c])) faux++; }); });
  for (var r = h + 1 + cible.length; r < v.length; r++) if (norm_(v[r].join(''))) faux++;
  if (faux) throw new Error(faux + ' case' + (faux > 1 ? 's relues ne sont pas celles attendues' : ' relue n’est pas celle attendue'));
  return empreinteDep_(v);
}
/** Données d'une ligne du JOURNAL, tenues à jour pendant une longue écriture. L'en-tête reste en mémoire : rien n'est relu, l'écriture part avec les précédentes. */
function noterDonnees_(ligne, dn) {
  var t = MEMO_['h:' + ONGLETS.journal] = tete_(ONGLETS.journal, JOURNAL_COLS);
  t.f.getRange(ligne, t.idx.DONNEES + 1).setValue(brut_(JSON.stringify(dn)));
  delete MEMO_['t:' + ONGLETS.journal];
}

/* ---------- remplacer tout le dépouillement ---------- */

/**
 * Un tableau prend la place de tout le dépouillement (administrateur). corps : {fichier, membre, soumission, seqColonne, correspondance,
 *   colonnesCreees: [titres], empreinte (du dépouillement vu dans l'aperçu), version (facultatif), colonnes: [colonnes que le tableau remplit],
 *   lignes: [{de: ligne d'aujourd'hui de cette séquence (0 : nouvelle), seq, textes: [dans l'ordre de colonnes], fonds}],
 *   couleurs (facultatif, version 20) : {colonnes, titres}, et fonds pour chaque ligne du tableau, voir couleursRecues_ ; sans elles, chaque
 *   séquence garde ses couleurs}
 *   lignes = tout le dépouillement d'après, dans l'ordre ; sans textes : ligne gardée telle quelle ; une ligne absente disparaît.
 * Une case vide du tableau vide la case. Une colonne qui n'est pas dans « colonnes » garde ses textes ; la DATE TOURNAGE n'est jamais remplie.
 *
 * Avant d'écrire : la photo de l'état d'avant (dossier VERSIONS), puis une seule ligne dans le JOURNAL, qui dit où est cette photo et quels
 * numéros changent. Elle suffit pour tout annuler en un clic, même si Google a coupé l'écriture en route.
 */
function remplacerDepouillement_(base, corps) {
  var membre = norm_(corps.membre).toLowerCase().slice(0, 200), sc = norm_(corps.seqColonne), lignes = Array.isArray(corps.lignes) ? corps.lignes : [];
  if (!membre) return refus_('INVALIDE', 'Indique de qui vient le tableau.');
  if (!sc) return refus_('INVALIDE', 'Colonne des numéros de séquence inconnue.');
  if (!lignes.length) return refus_('INVALIDE', 'Ce tableau n’a aucune séquence : rien n’a été remplacé.');
  if (lignes.length > MAX_IMPORT_LIGNES) return refus_('INVALIDE', 'Tableau trop long (' + MAX_IMPORT_LIGNES + ' lignes au plus) : rien n’a été remplacé.');
  var fichier = norm_(corps.fichier).slice(0, 150) || 'tableau', id, plan, dn;
  var verrou = verrou_(28000);
  try {
    var soum = tableauAttendu_(corps.soumission); if (soum && soum.refus) return soum.refus;
    var d = lignesDep_(sc); if (d.refus) return d.refus;
    if (empreinteDep_(d.v) !== norm_(corps.empreinte)) return refus_('CONFLIT', 'Le dépouillement a changé depuis l’aperçu : rien n’a été remplacé. Relance l’aperçu.');
    if (corps.correspondance) memoriserCorrespondance_(base, membre, corps.correspondance);
    plan = preparerRemplacement_(d, sc, corps); if (plan.refus) return plan.refus;
    dn = { membre: membre, fichier: fichier, etat: 'en cours', avant: plan.avant, lignes: plan.apres, nouvelles: plan.nouvelles, retirees: plan.retirees,
      colonnes: plan.colonnes.map(function (c) { return c.nom; }), paires: plan.paires };
    if (JSON.stringify(dn).length > MAX_CASE) return refus_('INVALIDE', 'Trop de numéros changent d’un coup pour pouvoir tout annuler ensuite : rien n’a été remplacé.');
    try { dn.photo = prendrePhoto_(true).id; } catch (e) {}
    if (!dn.photo) return refus_('ERREUR', 'L’état d’avant n’a pas pu être gardé dans Drive (dossier VERSIONS) : rien n’a été remplacé. Réessaie dans un instant.');
    var portees = casesPortees_(d.v, d.h, d.iSeq);
    id = idImport_();
    var ligne = ecrireJournal_({ EMAIL: base.email, ACTION: ACTION_REMPLACE, ONGLET: ONGLETS.dep, COLONNE: '(dépouillement entier)', AVANT: seqs_(plan.avant),
      APRES: fichier + ' · ' + seqs_(plan.apres), SOUMISSION: soum ? soum.p.id : '', IMPORT: id, DONNEES: JSON.stringify(dn) });
    SpreadsheetApp.flush();
    try {
      if (plan.colonnes.length) creerColonnes_(d.f, d.h, plan.colonnes, d.v.length);
      refaireLignes_(d, plan.cible);
      dn.empreinte = verifierLignes_(d.h, plan.cible, plan.cols);
      if (plan.couleurs) dn.couleurs = colorer_(d.f, plan.couleurs.cols, plan.couleurs.lignes);
      dn.pdt = suivreNumeros_(plan.paires); dn.suivi = true; noterDonnees_(ligne, dn);
      dn.remettre = noterARemettre_(portees, plan.paires, sc);
      if (corps.version != null) versionDepouillement_(base, corps.version, id);
      dn.etat = 'terminé';
    } catch (e) {
      dn.etat = 'incomplet';
      throw erreur_('IMPORT_COUPE', 'Le remplacement s’est arrêté en route (' + (e && e.message || e) + '). Annule-le dans l’Historique : le dépouillement revient comme avant.', { import: id });
    } finally { noterDonnees_(ligne, dn); }
    if (soum) majProposition_(soum.s, soum.i, { STATUT: STATUTS.validee, 'DECIDE PAR': base.email, 'DECIDE LE': new Date(), 'TEXTE ECRIT': 'dépouillement remplacé · import ' + id });
    SpreadsheetApp.flush();
    // photo d'après : au prochain tableau, elle dira ce qui a été tapé entre-temps directement dans le Sheet (voir ecritDansApp_)
    try { dn.photoApres = prendrePhoto_(true).id; noterDonnees_(ligne, dn); } catch (e) {}
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'remplacement', auteur: base.email, cible: EMAIL_RE.test(membre) ? membre : '', texte: fichier, avant: seqs_(plan.avant), apres: seqs_(plan.apres), membre: membre });
  return extend_(base, { fait: 'remplace', import: id, avant: plan.avant, lignes: plan.apres, nouvelles: plan.nouvelles, retirees: plan.retirees,
    renumerotees: plan.paires.filter(function (p) { return p[0] && p[1]; }).length, colonnes: dn.colonnes, couleurs: dn.couleurs, conflits: plan.conflits, attente: enAttente_(base), aRemettre: nARemettre_() });
}
function seqs_(n) { return n + ' séquence' + (n > 1 ? 's' : ''); }
/** Le remplacement, préparé en mémoire : cible (voir refaireLignes_), colonnes à créer, colonnes à vérifier, couleurs, paires de numéros et compte des séquences. */
function preparerRemplacement_(d, sc, corps) {
  var v = d.v, h = d.h, fin = v.length, conflits = [], colonnes = prevoirColonnes_(v, h, sc, corps.colonnesCreees, conflits), cols = [], prises = {}, faux = '';
  (corps.colonnes || []).forEach(function (nom) {
    var c = colonne_(v, h, nom);
    if (c.err || c.i === d.iSeq || estTournage_(nom) || cols.indexOf(c.i) >= 0) faux = faux || c.err || 'La colonne « ' + nom + ' » ne peut pas être remplie par ce tableau.';
    cols.push(c.i);
  });
  var cible = corps.lignes.map(function (l) {
    var de = Number(l.de) || 0, t = (l.textes || []).map(texteSaisi_), seq = texteSaisi_(l.seq);
    if (de && (de !== Math.floor(de) || de < h + 2 || de > fin || prises[de])) { faux = faux || 'Une ligne de l’aperçu n’est plus dans le dépouillement. Relance l’aperçu.'; de = 0; }
    if (l.textes ? t.length !== cols.length : !de) faux = faux || 'Une ligne du tableau n’a pas le bon nombre de cases. Relance l’aperçu.';
    t.concat(seq).forEach(function (x) { if (x.length > MAX_CASE) faux = faux || 'Séq. ' + norm_(l.seq) + ' : texte de ' + x.length + ' caractères, trop long pour une case de Google.'; });
    prises[de] = true;
    var textes = de ? v[de - 1].slice() : v[h].map(function () { return ''; });
    if (l.textes) { textes[d.iSeq] = seq; cols.forEach(function (c, i) { textes[c] = t[i]; }); }
    return { de: de, textes: textes };
  });
  if (faux) return { refus: refus_('CONFLIT', faux + ' Rien n’a été remplacé.') };
  var couleurs = corps.couleurs ? couleursRecues_(v, h, h + 1 + cible.length, corps.couleurs, corps.lignes.map(function (l, i) { return { ligne: h + 2 + i, fonds: l.fonds }; }).filter(function (l) { return l.fonds; })) : null;
  if (couleurs && couleurs.refus) return couleurs;
  var seqDe = function (l) { return norm_(l[d.iSeq]); }, retirees = 0;
  for (var r = h + 1; r < fin; r++) if (seqDe(v[r]) && !prises[r + 1]) retirees++;
  return { cible: cible, colonnes: colonnes, cols: cols.concat(d.iSeq), couleurs: couleurs, conflits: conflits, paires: pairesDe_(v, h, d.iSeq, cible), avant: v.slice(h + 1).filter(seqDe).length,
    apres: cible.filter(function (l) { return seqDe(l.textes); }).length, nouvelles: cible.filter(function (l) { return !l.de && seqDe(l.textes); }).length, retirees: retirees };
}

/* ---------- annuler un remplacement ---------- */

/** Changements du dépouillement notés après l'écriture e et toujours là, les plus récents d'abord. */
function depuis_(j, e) {
  var annulees = annulations_(j), out = [];
  for (var k = j.aff.length - 1; k >= e.n; k--) {
    var x = entree_(j, k, annulees);
    if (x && x.onglet === ONGLETS.dep && x.action !== 'annulation' && x.action !== ACTION_IMPORT && !x.annulePar) out.push(x);
  }
  return out;
}
function changeNumeros_(x) { return x.action === ACTION_REMPLACE || x.action === ACTION_NUMEROS; }
/** Ce qu'une écriture a touché, en clair : sa colonne, sinon ce qui a été fait. */
function quoiDe_(x) { return x.colonne && x.colonne.charAt(0) !== '(' && !changeNumeros_(x) ? x.colonne : x.action; }
/** Ce que perdrait une annulation, en clair (12 lignes au plus) : ce qui a été noté depuis, et les cases tapées directement dans le Sheet. */
function resumeDepuis_(notes, sc) {
  var t = notes.map(function (x) { return (x.seq ? 'Séq. ' + x.seq + ' · ' : '') + quoiDe_(x) + ' · ' + nomDe_(x.email) + ', ' + dateCourte_(new Date(x.date)); })
    .concat(ecritDansApp_({ seqColonne: sc }).cases.filter(function (x) { return x.ou === 'sheet'; }).map(function (x) { return 'Séq. ' + x.seq + ' · ' + x.colonne + ' · directement dans le Sheet'; }));
  if (!t.length) return 'Des lignes ont été changées directement dans le Sheet.';
  return t.slice(0, 12).concat(t.length > 12 ? '… et ' + (t.length - 12) + ' autres' : []).join('\n');
}
/**
 * Annule un remplacement (appelé par annulerImport_, verrou déjà pris) : textes, couleurs, ordre des lignes et colonnes de la photo prise juste
 * avant reviennent, et ce qui suivait les nouveaux numéros revient aux anciens. Si le dépouillement a changé depuis, l'administrateur voit
 * d'abord ce qui serait perdu (force = annuler quand même). L'état actuel est lui aussi gardé dans VERSIONS avant d'être défait.
 */
function annulerRemplacement_(base, j, e, versions, corps) {
  var dn = e.donnees, sc = norm_(corps.seqColonne), d = lignesDep_(sc); if (d.refus) return d.refus;
  var dep = donnees_(texteVersions_(dn.photo, /^depouillement-.+\.json$/)).dep, hp = dep ? enTete_(dep.valeurs, [sc]) : -1;
  if (hp < 0) return refus_('INTROUVABLE', 'L’état d’avant n’est plus dans le dossier VERSIONS de Drive : rien n’a été annulé.');
  var suite = depuis_(j, e), plusTard = suite.filter(changeNumeros_);
  if (dn.etat === 'terminé' && !corps.force && (plusTard.length || empreinteDep_(d.v) !== dn.empreinte)) {
    return refus_('CONFLIT', 'Le dépouillement a changé depuis ce remplacement. Annuler quand même remet l’état d’avant : ces changements seront perdus.', { actuel: resumeDepuis_(suite, sc) });
  }
  var maintenant = null;
  try { maintenant = prendrePhoto_(true).id; } catch (x) {}
  if (!maintenant) return refus_('ERREUR', 'L’état actuel n’a pas pu être gardé dans Drive (dossier VERSIONS) : rien n’a été annulé. Réessaie dans un instant.');
  dn.etat = 'incomplet'; noterDonnees_(e.n, dn); SpreadsheetApp.flush();   // coupée en route, l'annulation se relance sans confirmation
  var ou = colonnesPhoto_(d, dep.valeurs[hp]), cible = lignesPhoto_(d, dep, hp, ou, suite_(dn.paires || []));
  if (ou.creees.length) creerColonnes_(d.f, d.h, ou.creees, d.v.length);
  refaireLignes_(d, cible);
  var titres = {}; titres[d.h + 1] = dep.valeurs[hp].map(function (t, c) { return couleur_(dep.fonds[hp + ':' + c]); });
  colorer_(d.f, ou.cols, titres);
  verifierLignes_(d.h, cible, ou.cols);
  (dn.colonnes || []).map(function (nom) { return colonne_(d.v, d.h, nom); }).filter(function (c) { return !c.err && ou.cols.indexOf(c.i) < 0; })
    .sort(function (a, b) { return b.i - a.i; }).forEach(function (c) { d.f.deleteColumn(c.i + 1); });
  (dep.fusions || []).forEach(function (m) {
    m = m.split(':').map(Number);
    if (m[0] > hp && ou.cols[m[1]] === m[1]) try { d.f.getRange(m[0] - hp + d.h + 1, m[1] + 1, m[2], m[3]).merge(); } catch (x) {}
  });
  // numéros : d'abord ceux changés après ce remplacement, du plus récent au plus ancien
  plusTard.concat(e).forEach(revenirNumeros_);
  plusTard.concat(e).forEach(function (x) { oublierARemettre_(x.donnees.remettre); });
  versions.forEach(function (x) { if (parametre_(PARAM_VERSION) === x.apres) ecrireParametre_(PARAM_VERSION, x.avant); });
  var t = e.soumission ? trouverProposition_(e.soumission) : null;
  if (t && t.p.type === TYPE_TABLEAU && t.p.statut !== STATUTS.attente) majProposition_(t.s, t.i, { STATUT: STATUTS.attente, 'DECIDE PAR': '', 'DECIDE LE': '', 'TEXTE ECRIT': '' });
  noterJournal_(versions.concat(plusTard, e).map(function (x) {
    return { EMAIL: base.email, ACTION: 'annulation', ONGLET: x.onglet, COLONNE: x.colonne, AVANT: x.apres, APRES: x.avant, SOUMISSION: marque_(x) };
  }));
  depChange_(); SpreadsheetApp.flush();
  return extend_(base, extend_({ fait: 'importAnnule', remplace: true, defaits: cible.length, dejaFaits: 0, laisses: [], restees: 0, attente: enAttente_(base), parametres: lireOnglet_(ONGLETS.params, false).valeurs }, lireJournal_()));
}
/** Où sont aujourd'hui les colonnes de la photo : cols (index d'aujourd'hui, retrouvées par leur titre), creees (celles qui n'y sont plus, remises à la fin). */
function colonnesPhoto_(d, titres) {
  var v = d.v, h = d.h, creees = [], prises = {}, cols = titres.map(function (t, i) {
    var nom = titre_(t), c = nom ? colonne_(v, h, nom) : { err: true };
    if (c.err && i < v[h].length && titre_(v[h][i]) === nom && !prises[i]) c = { i: i };    // sans titre, ou titre en double : à la même place
    if (c.err || prises[c.i]) { c = { i: v[h].length }; creees.push({ nom: nom, titre: norm_(t), i: c.i }); v.forEach(function (l, r) { l.push(r === h ? norm_(t) : ''); }); }
    prises[c.i] = true;
    return c.i;
  });
  return { cols: cols, creees: creees };
}
/**
 * Lignes de la photo, avec la ligne d'aujourd'hui de chacune : celle qui a les mêmes textes, sinon celle qui porte son nouveau numéro, sinon
 * une ligne nouvelle. Une ligne retrouvée garde ses notes et la mise en forme de ses mots.
 */
function lignesPhoto_(d, dep, hp, ou, suivre) {
  var v = d.v, h = d.h, largeur = v[h].length, photo = dep.valeurs.slice(hp + 1), parTexte = {}, parNumero = {}, prises = {}, iSeq = ou.cols.indexOf(d.iSeq);
  var ranger = function (o, k, n) { (o[k] = o[k] || []).push(n); }, libre = function (l) { while (l && l.length) { var n = l.shift(); if (!prises[n]) { prises[n] = true; return n; } } return 0; };
  for (var r = h + 1; r < v.length; r++) {
    var textes = ou.cols.map(function (c) { return norm_(v[r][c]); });
    if (!textes.join('')) continue;
    ranger(parTexte, textes.join('\u0001'), r + 1);
    ranger(parNumero, 's' + cleSeq_(v[r][d.iSeq]), r + 1);
  }
  if (!photo.length) photo = [dep.valeurs[hp].map(function () { return ''; })];   // le dépouillement était vide : Google garde au moins une ligne
  var de = photo.map(function (l) { return libre(parTexte[l.map(norm_).join('\u0001')]); });
  photo.forEach(function (l, i) { if (!de[i] && norm_(l[iSeq])) de[i] = libre(parNumero['s' + cleSeq_(suivre(l[iSeq]))]); });
  return photo.map(function (l, i) {
    var ligne = de[i] ? v[de[i] - 1].slice() : v[h].map(function () { return ''; }), fonds = [];
    while (fonds.length < largeur) fonds.push(null);
    l.forEach(function (t, c) { ligne[ou.cols[c]] = t; fonds[ou.cols[c]] = dep.fonds[(hp + 1 + i) + ':' + c] || null; });
    return { de: de[i], textes: ligne, fonds: fonds };
  });
}

/* ---------- version 20 : couleurs de fond d'un tableau ---------- */

/** Une couleur, « #rrggbb » ; '' pour aucune (le blanc, comme dans tout le reste de l'app) ou pour ce qui n'est pas une couleur. */
function couleur_(x) { x = String(x || '').toLowerCase(); return /^#[0-9a-f]{6}$/.test(x) && x !== '#ffffff' ? x : ''; }
/** Couleurs envoyées avec le tableau d'un contributeur : rien d'autre que des couleurs. */
function fondsRecus_(x) {
  var out = {};
  for (var k in x || {}) { var c = couleur_(x[k]); if (c && /^\d{1,4}:\d{1,2}$/.test(k)) out[k] = c; }
  return out;
}
/**
 * Écrit des couleurs de fond ; aucun texte n'est touché. cols : index des colonnes ; lignes : {ligne du Sheet: [une couleur par colonne ;
 * '' : aucune ; null : la case garde la sienne]}. Renvoie le nombre de cases dont la couleur a changé.
 */
function colorer_(f, cols, lignes) {
  var nums = Object.keys(lignes).map(Number), haut = Math.min.apply(null, nums), bas = Math.max.apply(null, nums), rang = {}, n = 0;
  cols.forEach(function (c, i) { rang[c] = i; });
  // un seul bloc par suite de colonnes voisines : case par case, des milliers d'écritures dépasseraient le temps laissé par Google
  if (nums.length) suites_(cols.slice().sort(function (a, b) { return a - b; })).forEach(function (s) {
    var plage = f.getRange(haut, s.debut + 1, bas - haut + 1, s.n), avant = n;
    var fonds = plage.getBackgrounds().map(function (l, i) {
      return l.map(function (x, k) {
        var ici = couleur_(x), veut = (lignes[haut + i] || [])[rang[s.debut + k]];
        if (veut != null && veut !== ici) { ici = veut; n++; }
        return ici || null;       // null : sans couleur ; du blanc cacherait le quadrillage
      });
    });
    if (n > avant) plage.setBackgrounds(fonds);
  });
  SpreadsheetApp.flush();
  return n;
}
/**
 * Couleurs demandées par l'app, vérifiées avant d'écrire. c = {colonnes: [noms], titres: [une couleur par colonne ; '' : le titre garde la
 * sienne]} ; L = [{ligne (du Sheet, jusqu'à fin), fonds: [une couleur par colonne ; '' : aucune]}]. Renvoie {cols, lignes} pour colorer_, ou {refus}.
 */
function couleursRecues_(v, h, fin, c, L) {
  var cols = [], lignes = {}, faux = '';
  (c && c.colonnes || []).forEach(function (nom) {
    var x = colonne_(v, h, nom);
    if (x.err || cols.indexOf(x.i) >= 0) faux = faux || x.err || 'La colonne « ' + nom + ' » est deux fois dans la demande.';
    cols.push(x.i);
  });
  lignes[h + 1] = cols.map(function (x, i) { return couleur_((c.titres || [])[i]) || null; });
  L.forEach(function (l) {
    var n = Number(l && l.ligne);
    if (!(n >= h + 2 && n <= fin) || n !== Math.floor(n) || lignes[n] || !Array.isArray(l.fonds) || l.fonds.length !== cols.length) faux = faux || 'Les couleurs du tableau ne vont plus avec le dépouillement. Relance l’aperçu.';
    else lignes[n] = l.fonds.map(couleur_);
  });
  return faux || !cols.length ? { refus: refus_('CONFLIT', (faux || 'Aucune colonne à colorer.') + ' Rien n’a été écrit.') } : { cols: cols, lignes: lignes };
}
/**
 * Les couleurs d'un tableau sur le dépouillement tel qu'il est, sans aucun texte (administrateur). corps : {fichier, membre, correspondance,
 *   seqColonne, empreinte (du dépouillement que l'app a relié au tableau), couleurs, lignes}, voir couleursRecues_.
 * Comme pour un remplacement : la photo d'avant, puis une seule ligne dans le JOURNAL. La photo d'après dit quelles cases ont changé : c'est
 * ce que l'annulation défait, sans toucher à ce qui a été coloré depuis.
 */
function reprendreCouleurs_(base, corps) {
  var membre = norm_(corps.membre).toLowerCase().slice(0, 200), fichier = norm_(corps.fichier).slice(0, 150) || 'tableau', L = Array.isArray(corps.lignes) ? corps.lignes : [], id, dn;
  if (!membre) return refus_('INVALIDE', 'Indique de qui vient le tableau.');
  if (!L.length) return refus_('INVALIDE', 'Aucune séquence de ce tableau n’est dans le dépouillement : aucune couleur n’a été reprise.');
  var verrou = verrou_(28000);
  try {
    var d = lignesDep_(norm_(corps.seqColonne)); if (d.refus) return d.refus;
    if (empreinteDep_(d.v) !== norm_(corps.empreinte)) return refus_('CONFLIT', 'Le dépouillement vient de changer : aucune couleur n’a été reprise. Relance l’aperçu.');
    var plan = couleursRecues_(d.v, d.h, d.v.length, corps.couleurs, L); if (plan.refus) return plan.refus;
    if (corps.correspondance) memoriserCorrespondance_(base, membre, corps.correspondance);
    dn = { membre: membre, fichier: fichier, etat: 'en cours', cases: 0 };
    try { dn.photo = prendrePhoto_(true).id; } catch (e) {}
    if (!dn.photo) return refus_('ERREUR', 'Les couleurs d’avant n’ont pas pu être gardées dans Drive (dossier VERSIONS) : aucune couleur n’a été reprise. Réessaie dans un instant.');
    id = idImport_();
    var ligne = ecrireJournal_({ EMAIL: base.email, ACTION: ACTION_COULEURS, ONGLET: ONGLETS.dep, COLONNE: '(couleurs)', APRES: fichier, IMPORT: id, DONNEES: JSON.stringify(dn) });
    SpreadsheetApp.flush();
    try { dn.cases = colorer_(d.f, plan.cols, plan.lignes); dn.etat = 'terminé'; }
    catch (e) {
      dn.etat = 'incomplet';
      throw erreur_('IMPORT_COUPE', 'La reprise des couleurs s’est arrêtée en route (' + (e && e.message || e) + '). Annule-la dans l’Historique : les couleurs reviennent comme avant.', { import: id });
    } finally { noterDonnees_(ligne, dn); }
    try { dn.photoApres = prendrePhoto_(true).id; noterDonnees_(ligne, dn); } catch (e) {}
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'couleurs', import: id, couleurs: dn.cases });
}
/**
 * Annule une reprise de couleurs (appelé par annulerImport_, verrou déjà pris) : chaque case qu'elle avait changée reprend sa couleur d'avant,
 * sauf si quelqu'un l'a recolorée depuis. Une séquence est retrouvée même si elle a changé de place ou de numéro. Sans photo d'après (Google
 * s'est arrêté en route), toutes les couleurs de la photo d'avant reviennent.
 */
function annulerCouleurs_(base, j, e, corps) {
  var sc = norm_(corps.seqColonne), d = lignesDep_(sc); if (d.refus) return d.refus;
  var photo = function (id) { return donnees_(texteVersions_(id, /^depouillement-.+\.json$/)).dep; };
  var avant = photo(e.donnees.photo), apres = photo(e.donnees.photoApres), hp = avant ? enTete_(avant.valeurs, [sc]) : -1;
  if (hp < 0) return refus_('INTROUVABLE', 'Les couleurs d’avant ne sont plus dans le dossier VERSIONS de Drive : rien n’a été annulé.');
  var actuel = lireOnglet_(ONGLETS.dep, true).fonds, largeur = d.v[d.h].length, ou = colonnesPhoto_(d, avant.valeurs[hp]), lignes = {}, laissees = 0;
  var rangs = ou.cols.map(function (c, i) { return i; }).filter(function (i) { return ou.cols[i] < largeur; });    // sans les colonnes enlevées depuis
  var remettre = function (n, r) {
    lignes[n] = rangs.map(function (i) {
      var a = couleur_(avant.fonds[r + ':' + i]), m = couleur_(actuel[(n - 1) + ':' + ou.cols[i]]), b = apres ? couleur_(apres.fonds[r + ':' + i]) : m;
      if (a === b || a === m) return null;
      if (b === m) return a;
      laissees++; return null;
    });
  };
  remettre(d.h + 1, hp);
  lignesPhoto_(d, avant, hp, ou, function (seq) { return numeroActuel_(j, e.n - 1, norm_(seq)); }).forEach(function (l, i) { if (l.de) remettre(l.de, hp + 1 + i); });
  var n = colorer_(d.f, rangs.map(function (i) { return ou.cols[i]; }), lignes);
  noterJournal_([{ EMAIL: base.email, ACTION: 'annulation', ONGLET: e.onglet, COLONNE: e.colonne, AVANT: e.apres, APRES: '(couleurs d’avant)', SOUMISSION: marque_(e) }]);
  SpreadsheetApp.flush();
  return extend_(base, extend_({ fait: 'importAnnule', couleurs: n, defaits: n, dejaFaits: 0, restees: 0, attente: enAttente_(base), parametres: lireOnglet_(ONGLETS.params, false).valeurs,
    laisses: laissees ? [laissees + ' case' + (laissees > 1 ? 's recolorées depuis, elles gardent leur couleur.' : ' recolorée depuis, elle garde sa couleur.')] : [] }, lireJournal_()));
}

/* ---------- ce qui a été écrit à la main, et que le prochain tableau pourrait effacer ---------- */

/**
 * Dernière écriture notée de chaque case (corps : {seqColonne}) : {cases: [{ligne, seq, colonne, texte, ou, qui, date}], ajoutees: [lignes],
 * empreinte: celle du dépouillement lu ici}.
 *   ou = 'app'   : écrite dans l'app (qui, date), et son texte est toujours là ;
 *   ou = 'sheet' : le texte n'est plus celui qui avait été noté, il a été changé directement dans le Sheet ;
 *   ajoutees     : séquences ajoutées à la main dans l'app.
 * Une case jamais notée (déjà dans le Sheet avant l'app) n'est pas dans la liste : rien ne dit d'où elle vient.
 */
function ecritDansApp_(corps) {
  var sc = norm_(corps.seqColonne), d = lignesDep_(sc); if (d.refus) return d.refus;
  var j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j), index = indexSeq_(d.v, d.h, d.iSeq), vues = {}, cases = [], ajoutees = [], effacees = effacees_(j);
  var titres = d.v[d.h].map(titre_), colonneDe = {}, photo = false;
  titres.forEach(function (t, i) { if (t && !(plier_(t) in colonneDe)) colonneDe[plier_(t)] = i; });
  var ligneDe = function (seq) { var l = ligneIndex_(index, seq); return l.err ? 0 : l.n; };
  var auteur = function (e) { var t = e.soumission ? trouverProposition_(e.soumission) : null; return t ? t.p.email : e.email; };
  // case n, colonne : la première fois qu'elle est vue est sa dernière écriture. main : écrite dans l'app ; ancienne : avant un tableau qui a tout remplacé
  var voir = function (n, colonne, texte, e, main, ancienne) {
    var c = colonneDe[plier_(colonne)], cle = n + ':' + c;
    if (c == null || c === d.iSeq || vues[cle]) return;
    vues[cle] = true;
    var actuel = norm_(d.v[n - 1][c]), pareil = memeTexte_(e, actuel, texte);
    if (pareil ? main : !ancienne) cases.push({ ligne: n, seq: norm_(d.v[n - 1][d.iSeq]), colonne: titres[c], texte: actuel, ou: pareil ? 'app' : 'sheet', qui: pareil ? auteur(e) : '', date: pareil ? e.date : '' });
  };
  // photo prise juste après le dernier remplacement : une case qui ne dit plus la même chose a été changée dans le Sheet
  var comparerPhoto = function (e, k) {
    var dep = donnees_(texteVersions_(e.donnees.photoApres, /^depouillement-.+\.json$/)).dep, hp = dep ? enTete_(dep.valeurs, [sc]) : -1, cs = hp < 0 ? { err: true } : colonne_(dep.valeurs, hp, sc);
    if (cs.err) return;
    dep.valeurs.slice(hp + 1).forEach(function (l) {
      var n = ligneDe(numeroActuel_(j, k, norm_(l[cs.i])));
      if (n) l.forEach(function (t, c) { var i = colonneDe[plier_(dep.valeurs[hp][c])]; if (i != null && norm_(t) !== norm_(d.v[n - 1][i])) voir(n, titres[i], t, { id: 'photo' }, false, false); });
    });
  };
  for (var k = j.aff.length - 1; k >= 1; k--) {
    var e = entree_(j, k, annulees), n = e ? ligneDe(e.seq) : 0;
    if (!e || e.annulePar || e.onglet !== ONGLETS.dep || effacees.some(function (z) { return z.de && k > z.de && k < z.a; })) continue;
    if (e.action === ACTION_REMPLACE && !photo) { photo = true; comparerPhoto(e, k); }
    if (!n) continue;
    if (ACTIONS_CELLULE.indexOf(e.action) >= 0) voir(n, e.colonne, e.apres, e, e.action !== 'import', photo);
    else if (e.action === 'séquence ajoutée' && e.donnees.valeurs) {     // très ancienne : ses textes n'ont pas été gardés case par case
      var vals = e.donnees.valeurs, main = !e.import;
      if (main && ajoutees.indexOf(n) < 0) ajoutees.push(n);
      titres.forEach(function (t) { if (t) voir(n, t, vals[t] || '', e, main && !!vals[t], photo); });
    }
  }
  return { cases: cases, ajoutees: ajoutees, empreinte: empreinteDep_(d.v) };
}

/* ---------- corriger des numéros de séquence, ligne par ligne ---------- */

/** « 307 → 308, 308 → 309 », coupé si c'est trop long pour être lu. */
function listeNumeros_(l) { var t = l.slice(0, 60).map(function (x) { return x[1] + ' → ' + x[2]; }).join(', '); return l.length > 60 ? t + '… (' + l.length + ' séquences)' : t; }
/** Numéro porté par deux séquences une fois ces changements faits ({ligne: nouveau numéro}) ; '' s'il n'y en a pas. Un doublon déjà là n'est pas compté. */
function numeroEnDouble_(d, change) {
  var vus = {}, double = '';
  for (var r = d.h + 1; r < d.v.length; r++) {
    var neuf = change[r + 1], seq = neuf || norm_(d.v[r][d.iSeq]), k = 's' + cleSeq_(seq);
    if (!seq) continue;
    if (vus[k] && (neuf || vus[k].neuf)) double = double || seq;
    vus[k] = { neuf: !!neuf || !!(vus[k] && vus[k].neuf) };
  }
  return double;
}
/** Le dépouillement avec ces numéros changés, pour pairesDe_. */
function avecNumeros_(d, change) {
  return d.v.slice(d.h + 1).map(function (l, i) { var n = d.h + 2 + i, t = l.slice(); if (change[n]) t[d.iSeq] = change[n]; return { de: n, textes: t }; });
}
function ecrireNumeros_(d, change) {
  ecrireCases_(d.f, Object.keys(change).map(function (n) { return { n: Number(n), c: d.iSeq, v: brut_(change[n]) }; }));
  depChange_();
}
/**
 * Un administrateur valide de nouveaux numéros, ligne par ligne : {seqColonne, lignes: [{de, ligne, a}]}. Tout est écrit, ou rien. Seule la
 * colonne des numéros change ; les questions, les propositions et les liens du PDT suivent. Une seule ligne dans le JOURNAL, annulable.
 */
function renumeroter_(base, corps) {
  var L = Array.isArray(corps.lignes) ? corps.lignes : [], change = {}, faites = [], faux = '';
  if (!L.length) return refus_('INVALIDE', 'Coche au moins une séquence à renuméroter.');
  var verrou = verrou_(28000);
  try {
    var d = lignesDep_(norm_(corps.seqColonne)); if (d.refus) return d.refus;
    L.slice(0, MAX_IMPORT_LIGNES).forEach(function (x) {
      var l = ligneSeq_(d.v, d.h, d.iSeq, x && x.de, x && x.ligne), a = titre_(x && x.a);
      if (l.err || change[l.n]) faux = faux || l.err || 'La séquence ' + norm_(x.de) + ' est deux fois dans la liste.';
      else if (!rangSeq_(a) || a.length > 20) faux = faux || 'Séquence ' + norm_(x.de) + ' : « ' + a.slice(0, 40) + ' » n’est pas un numéro de séquence.';
      else if (cleSeq_(a) !== cleSeq_(x.de)) { change[l.n] = a; faites.push([l.n, norm_(d.v[l.n - 1][d.iSeq]), a]); }
    });
    var double = faux ? '' : numeroEnDouble_(d, change);
    if (faux || double) return refus_('CONFLIT', (faux || 'Deux séquences porteraient le numéro ' + double + '.') + ' Rien n’a été renuméroté.');
    if (!faites.length) return refus_('INCHANGE', 'Ces séquences portent déjà ces numéros.');
    var dn = { lignes: faites, paires: pairesDe_(d.v, d.h, d.iSeq, avecNumeros_(d, change)) };
    if (JSON.stringify(dn).length > MAX_CASE) return refus_('INVALIDE', 'Trop de numéros d’un coup : rien n’a été renuméroté. Fais-le en plusieurs fois, épisode par épisode.');
    var ligne = ecrireJournal_({ EMAIL: base.email, ACTION: ACTION_NUMEROS, ONGLET: ONGLETS.dep, COLONNE: titre_(d.v[d.h][d.iSeq]), APRES: listeNumeros_(faites), DONNEES: JSON.stringify(dn) });
    SpreadsheetApp.flush();
    dn.pdt = suivreNumeros_(dn.paires); dn.suivi = true;
    ecrireNumeros_(d, change); noterDonnees_(ligne, dn);     // le tout en une seule fois
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'numeros', auteur: base.email, n: faites.length, texte: listeNumeros_(faites) });
  return extend_(base, { fait: 'renumerote', n: faites.length, attente: enAttente_(base) });
}
/** Les numéros d'avant reviennent, et ce qui les suivait avec eux. Tout ou rien ; force = sans les séquences qui ne sont plus là. */
function annulerNumeros_(base, e, corps) {
  var d = lignesDep_(norm_(corps.seqColonne)), change = {}, absentes = [], dn = e.donnees; if (d.refus) return d.refus;
  if (depuis_(table_(ONGLETS.journal, JOURNAL_COLS), e).some(changeNumeros_)) return refus_('CONFLIT', 'Des numéros ont encore changé depuis : annule d’abord le changement le plus récent. Rien n’a été annulé.');
  (dn.lignes || []).forEach(function (l) {
    if (norm_((d.v[l[0] - 1] || [])[d.iSeq]) === l[1]) return;      // jamais écrit : Google s'était arrêté avant
    var x = ligneSeq_(d.v, d.h, d.iSeq, l[2], l[0]);
    if (x.err) absentes.push(l[2]); else change[x.n] = l[1];
  });
  if (absentes.length && !corps.force) return refus_('CONFLIT', 'Des séquences renumérotées ne sont plus dans le dépouillement. Annuler quand même remet le numéro des autres.', { actuel: 'Séquences absentes : ' + absentes.join(', ') });
  var double = numeroEnDouble_(d, change);
  if (double) return refus_('CONFLIT', 'Une autre séquence porte aujourd’hui le numéro ' + double + '. Rien n’a été annulé.');
  revenirNumeros_(e); ecrireNumeros_(d, change);
  SpreadsheetApp.flush();
  ecrireJournal_({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, COLONNE: e.colonne, AVANT: e.apres, APRES: '(numéros d’avant)', SOUMISSION: marque_(e) });
  return { ok: true, extra: { attente: enAttente_(base) } };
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
    var tete = g.v[h].map(plier_), iSeq = -1;
    ['SEQUENCE', 'SEQUENCES', 'SEQ', 'SEQ.', 'N° SEQUENCE', 'N° SEQ'].forEach(function (x) { if (iSeq < 0) iSeq = tete.indexOf(x); });
    tete.forEach(function (x, i) { if (iSeq < 0 && /^SEQ/.test(x)) iSeq = i; });
    if (iSeq < 0) return '';
    var l = ligneIndex_(MEMO_.indexDecor && MEMO_.indexDecor.g === g ? MEMO_.indexDecor.x : (MEMO_.indexDecor = { g: g, x: indexSeq_(g.v, h, iSeq) }).x, seq);
    return l.n ? decorDeLigne_(g, h, l.n) : '';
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

/* =====================================================================================
 * Version 23 : notes et photos de repérage, dossiers de l'équipe, tableau de consultation
 * ===================================================================================== */

/**
 * Une note de repérage est envoyée telle quelle par une personne qui a la case « Repérage » (ou un administrateur). Elle n'est visible que
 * d'elle et des administrateurs. Un administrateur en « range » des passages : chaque passage devient une intention déco, affichée à toute
 * l'équipe sur les pages des décors choisis, et ajoutée à la suite des cases cochées du dépouillement.
 *   REPERAGES  : une ligne par envoi. PHOTOS = [{cle, nom, url}] ; LAISSES = passages laissés de côté [[début, fin]].
 *   INTENTIONS : une ligne par passage rangé. DE, A = place du passage dans la note ; CIBLES = [{lieu, decor, sous}] ; A REMETTRE = séquences
 *                dont la case a perdu ce texte quand un tableau a remplacé tout le dépouillement.
 */
var REPERAGES_COLS = ['ID', 'CLE', 'DATE', 'EMAIL', 'LIEU', 'DECOR', 'DATE REPERAGE', 'TEXTE', 'PHOTOS', 'LAISSES', 'STATUT', 'RANGE PAR', 'RANGE LE'];
var INTENTIONS_COLS = ['ID', 'DATE', 'EMAIL', 'NOTE', 'DE', 'A', 'TEXTE', 'CIBLES', 'COLONNE', 'SEQUENCES', 'STATUT', 'A REMETTRE'];
var ACTION_INTENTION = 'intention rangée';
var NOTE_A_RANGER = 'à ranger', NOTE_RANGEE = 'rangée', INTENTION_ACTIVE = 'affichée', INTENTION_RETIREE = 'retirée';
var MAX_NOTE = 20000, MAX_PHOTOS_NOTE = 60, MAX_NOTES_FINIES = 100, MAX_CASES_INTENTION = 250;

function idReperage_(lettre) { return lettre + Utilities.formatDate(new Date(), fuseau_(), 'yyMMddHHmmss') + hasard_(3); }
function ongletExiste_(nom) { return !!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nom); }
function listeJson_(t) { try { var l = JSON.parse(t || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
/** « 345, 346 » → ['345', '346'] */
function numerosLus_(t) { return norm_(t).split(',').map(norm_).filter(Boolean); }
/** Écrit quelques cases d'une ligne d'un onglet à colonnes nommées (i : index de la ligne lue). */
function majLigne_(t, i, o) {
  var cs = [];
  for (var k in o) cs.push({ n: i + 1, c: t.idx[k], v: o[k] instanceof Date ? o[k] : brut_(o[k]) });
  ecrireCases_(t.f, cs); delete MEMO_['t:' + t.nom];
}
function noteDe_(t, i) {
  var x = t.idx, a = t.aff[i], d = t.val[i][x.DATE], email = norm_(a[x.EMAIL]).toLowerCase();
  return { id: norm_(a[x.ID]), date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), email: email, nom: nomDe_(email), lieu: norm_(a[x.LIEU]), decor: norm_(a[x.DECOR]),
    jour: norm_(a[x['DATE REPERAGE']]), texte: norm_(a[x.TEXTE]), photos: listeJson_(a[x.PHOTOS]), laisses: listeJson_(a[x.LAISSES]), fini: norm_(a[x.STATUT]) === NOTE_RANGEE };
}
function trouverNote_(id) {
  if (!norm_(id) || !ongletExiste_(ONGLETS.reperages)) return null;
  var t = table_(ONGLETS.reperages, REPERAGES_COLS);
  for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][t.idx.ID]) === norm_(id)) return { t: t, i: i, note: noteDe_(t, i) };
  return null;
}
/**
 * Ce que cette personne voit du repérage (null sans la case « Repérage ») : un administrateur, toutes les notes à ranger et les dernières
 * rangées ; les autres, les leurs seulement. photos : le dossier où partent les photos.
 */
function reperagePour_(base) {
  if (base.droits.indexOf('reperer') < 0) return null;
  var notes = [], finies = 0, admin = base.role === 'administrateur', dossier = dossierPhotos_();
  if (ongletExiste_(ONGLETS.reperages)) {
    var t = table_(ONGLETS.reperages, REPERAGES_COLS);
    for (var i = t.aff.length - 1; i >= 1; i--) {
      if (!norm_(t.aff[i][t.idx.ID]) || (!admin && norm_(t.aff[i][t.idx.EMAIL]).toLowerCase() !== base.email)) continue;
      if (norm_(t.aff[i][t.idx.STATUT]) === NOTE_RANGEE && ++finies > MAX_NOTES_FINIES) continue;
      notes.push(noteDe_(t, i));
    }
  }
  notes.forEach(function (n) { n.photos = n.photos.map(function (p) { return { nom: p.nom, url: p.url }; }); });
  return { notes: notes, photos: dossier ? { nom: dossier.nom, url: dossier.url } : null };
}
function intentionDe_(t, i) {
  var x = t.idx, a = t.aff[i], d = t.val[i][x.DATE];
  return { id: norm_(a[x.ID]), date: d instanceof Date ? d.toISOString() : norm_(a[x.DATE]), note: norm_(a[x.NOTE]), de: Number(a[x.DE]) || 0, a: Number(a[x.A]) || 0, texte: norm_(a[x.TEXTE]),
    cibles: listeJson_(a[x.CIBLES]), colonne: norm_(a[x.COLONNE]), seqs: numerosLus_(a[x.SEQUENCES]), remettre: numerosLus_(a[x['A REMETTRE']]) };
}
/** Les intentions affichées, avec leur place dans l'onglet : [{i, o}]. */
function intentionsActives_() {
  if (!ongletExiste_(ONGLETS.intentions)) return [];
  var t = table_(ONGLETS.intentions, INTENTIONS_COLS), out = [];
  for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][t.idx.STATUT]) === INTENTION_ACTIVE) out.push({ t: t, i: i, o: intentionDe_(t, i) });
  return out;
}
function listeIntentions_() { return intentionsActives_().map(function (x) { return x.o; }); }
/** Réponse commune : les notes et les intentions à jour. */
function reponseReperage_(base, plus) { return extend_(base, extend_({ reperage: reperagePour_(base), intentions: listeIntentions_() }, plus || {})); }

/* ---------- envoyer une note, puis ses photos une par une ---------- */

/** corps : {cleNote (tirée par l'app, la même si l'envoi est repris), lieu, decor, jour (aaaa-mm-jj), texte, nPhotos}. Sans texte : des photos seules, rien à ranger. */
function envoyerNote_(base, corps) {
  var cle = norm_(corps.cleNote), texte = texteSaisi_(corps.texte).trim(), n = Number(corps.nPhotos) || 0, jour = norm_(corps.jour), decor = titre_(corps.decor).slice(0, 200), lieu = titre_(corps.lieu).slice(0, 200), id;
  if (!/^[-\w]{8,64}$/.test(cle)) return refus_('INVALIDE', 'Envoi illisible : rafraîchis l’app.');
  if (!texte && !n) return refus_('INVALIDE', 'Écris une note ou choisis des photos.');
  if (texte.length > MAX_NOTE) return refus_('INVALIDE', 'Note trop longue : ' + texte.length + ' caractères (' + MAX_NOTE + ' au plus). Envoie-la en deux fois.');
  if (n > MAX_PHOTOS_NOTE) return refus_('INVALIDE', 'Trop de photos : ' + MAX_PHOTOS_NOTE + ' au plus par envoi.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return refus_('INVALIDE', 'Indique la date du repérage.');
  if (n && !dossierPhotos_()) return refus_('SANS_DOSSIER', SANS_DOSSIER_PHOTOS);
  var verrou = verrou_(20000);
  try {
    var t = table_(ONGLETS.reperages, REPERAGES_COLS), x = t.idx;
    for (var i = 1; i < t.aff.length; i++) if (norm_(t.aff[i][x.CLE]) === cle && norm_(t.aff[i][x.EMAIL]).toLowerCase() === base.email) id = norm_(t.aff[i][x.ID]);
    if (id) return reponseReperage_(base, { fait: 'envoyee', id: id });     // envoi repris : la note est déjà là
    id = idReperage_('N');
    ajouterLigne_(t, { ID: id, CLE: cle, DATE: new Date(), EMAIL: base.email, LIEU: lieu, DECOR: decor, 'DATE REPERAGE': jour, TEXTE: texte, PHOTOS: '[]', LAISSES: '[]', STATUT: texte ? NOTE_A_RANGER : NOTE_RANGEE });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'note de repérage', ONGLET: ONGLETS.reperages, COLONNE: decor || 'Plusieurs décors', AVANT: '', APRES: [texte ? 'une note' : '', n ? n + ' photo' + (n > 1 ? 's' : '') : ''].filter(Boolean).join(' et ') });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  evenement_({ type: 'note', auteur: base.email, id: id, decor: decor, lieu: lieu, texte: texte, n: n });
  return reponseReperage_(base, { fait: 'envoyee', id: id });
}
var SANS_DOSSIER_PHOTOS = 'Le dossier des photos n’est pas encore choisi : un administrateur le règle dans la page Projet.';
/** Sorte d'image d'après ses premiers octets, quel que soit son nom : [type, extension], ou null. */
function sorteImage_(o) {
  var b = function (i) { return (o[i] + 256) % 256; }, mots = '';
  if (b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF) return ['image/jpeg', '.jpg'];
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47) return ['image/png', '.png'];
  for (var i = 4; i < 12; i++) mots += String.fromCharCode(b(i));
  return /^ftyp(heic|heix|heim|heis|hevc|mif1|msf1)/.test(mots) ? ['image/heic', '.heic'] : null;
}
/**
 * Une photo d'une note : {note, photo (sa clé, tirée par l'app), nom, base64}. Rangée dans le dossier choisi, sous « date - décor - nom d'origine ».
 * Reprise après une coupure : sa clé est dans la note, ou dans la description du fichier si Google s'est arrêté entre les deux.
 */
function envoyerPhotoReperage_(base, corps) {
  var cle = norm_(corps.photo), x = trouverNote_(corps.note), dossier = dossierPhotos_(), octets, d;
  if (!/^[-\w]{8,64}$/.test(cle)) return refus_('INVALIDE', 'Envoi illisible : rafraîchis l’app.');
  if (!x || (x.note.email !== base.email && base.role !== 'administrateur')) return refus_('INTROUVABLE', 'La note de cette photo n’est plus là.');
  var deja = function (n) { return n.photos.some(function (p) { return p.cle === cle; }); };
  if (deja(x.note)) return extend_(base, { fait: 'photo' });
  if (x.note.photos.length >= MAX_PHOTOS_NOTE) return refus_('INVALIDE', 'Trop de photos : ' + MAX_PHOTOS_NOTE + ' au plus par envoi.');
  if (!dossier) return refus_('SANS_DOSSIER', SANS_DOSSIER_PHOTOS);
  try { octets = Utilities.base64Decode(String(corps.base64 || '')); } catch (e) { return refus_('INVALIDE', 'Photo illisible.'); }
  if (!octets.length || octets.length > MAX_FDS) return refus_('TROP_GROS', 'Photo vide ou trop lourde (15 Mo au plus).');
  var sorte = sorteImage_(octets); if (!sorte) return refus_('INVALIDE', 'Ce fichier n’est pas une photo (JPEG, PNG ou HEIC).');
  try { d = DriveApp.getFolderById(dossier.id); } catch (e) { return refus_('SANS_DOSSIER', 'Le dossier des photos ne s’ouvre plus : un administrateur le règle dans la page Projet.'); }
  var origine = norm_(corps.nom).replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'photo';
  var nom = [x.note.jour, x.note.decor, origine].filter(Boolean).join(' - ').replace(/[\\\/:*?"<>|\n]+/g, '-').slice(0, 180), marque = 'Photo de repérage ' + cle, f = null;
  for (var k = 1; k < 500; k++) {     // « (2) » si le nom est déjà pris ; la même photo déjà envoyée est reconnue
    var it = d.getFilesByName(nom + (k > 1 ? ' (' + k + ')' : '') + sorte[1]);
    if (!it.hasNext()) break;
    var la = it.next(); if (norm_(la.getDescription()) === marque) { f = la; break; }
  }
  if (!f) {
    try { f = d.createFile(Utilities.newBlob(octets, sorte[0], nom + (k > 1 ? ' (' + k + ')' : '') + sorte[1])); f.setDescription(marque); }
    catch (e) { return refus_('ERREUR', 'La photo n’a pas pu être rangée dans Drive (' + (e && e.message || e) + ').'); }
  }
  var verrou = verrou_(28000);
  try {
    delete MEMO_['t:' + ONGLETS.reperages];     // une autre photo de la même note a pu être notée entre-temps
    x = trouverNote_(corps.note); if (!x) return refus_('INTROUVABLE', 'La note de cette photo n’est plus là.');
    if (!deja(x.note)) majLigne_(x.t, x.i, { PHOTOS: JSON.stringify(x.note.photos.concat({ cle: cle, nom: f.getName(), url: f.getUrl() })) });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'photo' });
}

/* ---------- ranger un passage ---------- */

/** Décors et sous-décors choisis : [{lieu, decor, sous}], sans doublon ; vide si l'un d'eux n'a pas de décor. */
function ciblesLues_(l) {
  var vus = {}, out = [], faux = false;
  (Array.isArray(l) ? l : []).slice(0, 60).forEach(function (c) {
    var o = { lieu: titre_(c && c.lieu).slice(0, 200), decor: titre_(c && c.decor).slice(0, 200), sous: titre_(c && c.sous).slice(0, 200) }, k = plier_(o.lieu + '|' + o.decor + '|' + o.sous);
    if (!o.decor) faux = true; else if (!vus[k]) { vus[k] = true; out.push(o); }
  });
  return faux ? [] : out;
}
function ciblesDites_(l) { return l.map(function (c) { return c.decor + (c.sous ? ' › ' + c.sous : ''); }).join(', '); }
/** Ce texte est-il dans la case, seul sur ses lignes ? Renvoie sa place, ou -1. */
function placeTexte_(cas, texte) { return ('\n' + cas + '\n').lastIndexOf('\n' + texte + '\n'); }
/** La case sans ce texte (ses lignes seulement), ou null s'il n'y est plus tel quel. */
function sansTexte_(cas, texte) {
  var i = placeTexte_(cas, texte);
  return i < 0 ? null : [cas.slice(0, Math.max(0, i - 1)), cas.slice(i + texte.length + 1)].filter(Boolean).join('\n');
}
/** Ajoute le texte d'une intention à la suite d'une case ; prépare la ligne du JOURNAL et l'écriture dans le lot. */
function ajouterDansCase_(base, lot, cel, colonne, texte, id) {
  var apres = cel.actuel ? cel.actuel + '\n' + texte : texte, seq = norm_(cel.g.v[cel.n - 1][cel.iSeq]);
  lot.journal.push({ EMAIL: base.email, ACTION: 'modification directe', ONGLET: ONGLETS.dep, LIGNE: cel.n, COLONNE: colonne, AVANT: cel.actuel, APRES: apres, SEQUENCE: seq, DONNEES: JSON.stringify({ intention: id }) });
  lot.cases.push({ n: cel.n, c: cel.c, v: brut_(apres) });
  cel.g.v[cel.n - 1][cel.c] = apres;
  return celluleEcrite_(cel, apres);
}
/**
 * corps : {note, de, a (place du passage dans la note), texte (reformulé ou non), cibles, seqColonne, colonne (vide : pas dans le tableau),
 * cases: [{seq, ligne, avant}]}. Tout est écrit, ou rien : une case qui a changé depuis la lecture de l'app est un conflit.
 * Une ligne au JOURNAL pour l'intention (l'annuler défait tout), et une par case.
 */
function rangerPassage_(base, corps) {
  var texte = texteSaisi_(corps.texte).trim(), cibles = ciblesLues_(corps.cibles), colonne = titre_(corps.colonne), L = colonne ? corps.cases || [] : [], de = Number(corps.de), a = Number(corps.a);
  if (!texte) return refus_('INVALIDE', 'Le passage est vide.');
  if (texte.length > MAX_TEXTE) return refus_('INVALIDE', 'Texte trop long (' + MAX_TEXTE + ' caractères au plus).');
  if (!cibles.length) return refus_('INVALIDE', 'Choisis au moins un décor.');
  if (colonne && estTournage_(colonne)) return refus_('REFUSE', REFUS_TOURNAGE);
  if (colonne && plier_(colonne) === plier_(corps.seqColonne)) return refus_('INVALIDE', 'Le numéro de séquence ne se change pas ici.');
  if (colonne && !L.length) return refus_('INVALIDE', 'Coche au moins une séquence.');
  if (L.length > MAX_CASES_INTENTION) return refus_('INVALIDE', 'Trop de séquences cochées (' + MAX_CASES_INTENTION + ' au plus).');
  var verrou = verrou_(25000), lot = lotNeuf_(), cellules = [], vues = {}, conflits = [], id;
  try {
    var x = trouverNote_(corps.note);
    if (!x) return refus_('INTROUVABLE', 'Cette note n’est plus là.');
    if (!(de >= 0 && a > de && a <= x.note.texte.length)) return refus_('CONFLIT', 'Ce passage n’est plus dans la note. Rafraîchis l’app.');
    var cels = L.map(function (c) {
      var cel = cellule_(corps.seqColonne, c.seq, c.ligne, colonne);
      if (cel.err) conflits.push(cel.err);
      else if (cel.actuel !== norm_(c.avant)) conflits.push('Séq. ' + norm_(c.seq) + ' : la case a changé depuis ta dernière lecture.');
      else if (cel.actuel.length + texte.length + 1 > MAX_CASE) conflits.push('Séq. ' + norm_(c.seq) + ' : la case est trop longue pour Google.');
      return cel;
    });
    if (conflits.length) return refus_('CONFLIT', conflits[0] + ' Rien n’a été rangé.', { conflits: conflits });
    cels = cels.filter(function (c) { var neuf = !vues[c.n]; vues[c.n] = true; return neuf; });
    id = idReperage_('T');
    var seqs = cels.map(function (c) { return norm_(c.g.v[c.n - 1][c.iSeq]); });
    lot.journal.push({ EMAIL: base.email, ACTION: ACTION_INTENTION, ONGLET: ONGLETS.intentions, COLONNE: ciblesDites_(cibles).slice(0, 500), AVANT: '', APRES: texte, DONNEES: JSON.stringify({ intention: id }) });
    cels.forEach(function (c) { cellules.push(ajouterDansCase_(base, lot, c, colonne, texte, id)); });
    ajouterLigne_(table_(ONGLETS.intentions, INTENTIONS_COLS), { ID: id, DATE: new Date(), EMAIL: base.email, NOTE: x.note.id, DE: de, A: a, TEXTE: texte, CIBLES: JSON.stringify(cibles),
      COLONNE: colonne, SEQUENCES: seqs.join(', '), STATUT: INTENTION_ACTIVE });
    lot.evts.push({ type: 'intention', auteur: base.email, decor: ciblesDites_(cibles), decors: cibles.map(function (c) { return c.decor; }), colonne: colonne, n: cels.length, texte: texte });
    ecrireLot_(lot);
  } finally { verrou.releaseLock(); }
  return reponseReperage_(base, { fait: 'range', id: id, cellules: cellules });
}
/** Passage laissé de côté : {note, de, a}, ou remis à ranger (remettre). Rien n'est affiché ailleurs. */
function laisserDeCote_(base, corps) {
  var de = Number(corps.de), a = Number(corps.a), verrou = verrou_(20000);
  try {
    var x = trouverNote_(corps.note);
    if (!x) return refus_('INTROUVABLE', 'Cette note n’est plus là.');
    if (!(de >= 0 && a > de && a <= x.note.texte.length)) return refus_('CONFLIT', 'Ce passage n’est plus dans la note. Rafraîchis l’app.');
    var l = x.note.laisses.filter(function (p) { return p[0] !== de || p[1] !== a; });
    majLigne_(x.t, x.i, { LAISSES: JSON.stringify(corps.remettre ? l : l.concat([[de, a]])) });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return reponseReperage_(base, { fait: corps.remettre ? 'remis' : 'laisse' });
}
/** Note terminée (elle quitte « À ranger »), ou rouverte : {note, rouvrir}. */
function terminerNote_(base, corps) {
  var verrou = verrou_(20000);
  try {
    var x = trouverNote_(corps.note);
    if (!x) return refus_('INTROUVABLE', 'Cette note n’est plus là.');
    majLigne_(x.t, x.i, corps.rouvrir ? { STATUT: NOTE_A_RANGER, 'RANGE PAR': '', 'RANGE LE': '' } : { STATUT: NOTE_RANGEE, 'RANGE PAR': base.email, 'RANGE LE': new Date() });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return reponseReperage_(base, { fait: corps.rouvrir ? 'rouverte' : 'terminee' });
}
/** Un décor d'une intention n'existe plus dans le dépouillement : elle passe au décor choisi. {id, de: {lieu, decor}, vers: {lieu, decor, sous}} */
function rattacherIntention_(base, corps) {
  var vers = ciblesLues_([corps.vers])[0], de = corps.de || {}, verrou = verrou_(20000);
  try {
    var x = intentionsActives_().filter(function (y) { return y.o.id === norm_(corps.id); })[0];
    if (!x || !vers) return refus_('INTROUVABLE', 'Cette intention ou ce décor n’est plus là.');
    var cle = function (c) { return plier_(titre_(c.lieu) + '|' + titre_(c.decor)); }, apres = ciblesLues_(x.o.cibles.map(function (c) { return cle(c) === cle(de) ? vers : c; }));
    ecrireJournal_({ EMAIL: base.email, ACTION: 'intention rattachée', ONGLET: ONGLETS.intentions, COLONNE: ciblesDites_([vers]), AVANT: ciblesDites_(x.o.cibles), APRES: ciblesDites_(apres) });
    majLigne_(x.t, x.i, { CIBLES: JSON.stringify(apres) });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return reponseReperage_(base, { fait: 'rattachee' });
}

/* ---------- retirer une intention : de la page décor et des cases ---------- */

/**
 * Retire une intention partout (verrou déjà pris). Dans chaque case où elle a été ajoutée, seules ses lignes sont enlevées ; une case où elle
 * n'est plus telle quelle a été modifiée à la main : elle n'est pas touchée, et elle est signalée (laisses).
 */
function retirerPartout_(base, id, sc) {
  var x = intentionsActives_().filter(function (y) { return y.o.id === id; })[0], j = table_(ONGLETS.journal, JOURNAL_COLS), annulees = annulations_(j), lot = lotNeuf_(), cellules = [], laisses = [], marques = [], faites = {};
  if (!x) return refus_('DEJA_DECIDE', 'Cette intention est déjà retirée.');
  for (var k = j.aff.length - 1; k >= 1; k--) {
    if (norm_(j.aff[k][j.idx.DONNEES]).indexOf(id) < 0) continue;
    var e = entree_(j, k, annulees);
    if (!e || e.annulePar || e.donnees.intention !== id) continue;
    if (e.action === ACTION_INTENTION) { marques.push({ EMAIL: base.email, ACTION: 'annulation', ONGLET: e.onglet, COLONNE: e.colonne, AVANT: e.apres, APRES: '(retirée)', SOUMISSION: marque_(e) }); continue; }
    if (e.onglet !== ONGLETS.dep) continue;
    var cel = cellule_(sc, e.seq, e.ligne, e.colonne), sans = cel.err ? null : sansTexte_(cel.actuel, x.o.texte), ou = cel.err ? '' : cel.n + ':' + cel.c;
    if (sans === null && faites[ou]) sans = cel.actuel;      // remis après un remplacement : le texte n'y est qu'une fois
    if (sans === null) { laisses.push('Séq. ' + e.seq + ' · ' + e.colonne + (cel.err ? ' : ' + cel.err : ' : le texte n’y est plus tel quel, à vérifier dans le tableau.')); continue; }
    lot.journal.push({ EMAIL: base.email, ACTION: 'annulation', ONGLET: ONGLETS.dep, LIGNE: cel.n, COLONNE: e.colonne, AVANT: cel.actuel, APRES: sans, SOUMISSION: marque_(e), SEQUENCE: e.seq });
    lot.cases.push({ n: cel.n, c: cel.c, v: brut_(sans) });
    cel.g.v[cel.n - 1][cel.c] = sans; faites[ou] = true; cellules.push(celluleEcrite_(cel, sans));
  }
  lot.journal = lot.journal.concat(marques);
  // la même case peut avoir reçu deux fois ce texte (remis après un remplacement) : seule sa dernière version est écrite
  var fin = {}; lot.cases.forEach(function (c) { fin[c.n + ':' + c.c] = c; }); lot.cases = Object.keys(fin).map(function (c) { return fin[c]; });
  majLigne_(x.t, x.i, { STATUT: INTENTION_RETIREE, 'A REMETTRE': '' });
  ecrireLot_(lot);
  return { ok: true, cellules: cellules, laisses: laisses };
}
function retirerIntention_(base, corps) {
  var verrou = verrou_(25000), r;
  try { r = retirerPartout_(base, norm_(corps.id), norm_(corps.seqColonne)); } finally { verrou.releaseLock(); }
  return r.ok ? reponseReperage_(base, { fait: 'retiree', cellules: r.cellules, laisses: r.laisses }) : r;
}
/** Depuis l'Historique. */
function annulerIntention_(base, e, corps) {
  var r = retirerPartout_(base, norm_(e.donnees.intention), norm_(corps.seqColonne));
  return r.ok ? { ok: true, extra: { cellules: r.cellules, laisses: r.laisses, reperage: reperagePour_(base), intentions: listeIntentions_() } } : r;
}

/* ---------- après un tableau qui a tout remplacé : remettre les intentions dans les cases ---------- */

/** Séquences dont la case porte le texte de chaque intention, dans la grille v : {id: [numéros]}. */
function casesPortees_(v, h, iSeq) {
  var index = indexSeq_(v, h, iSeq), out = {};
  intentionsActives_().forEach(function (x) {
    var c = x.o.colonne ? colonne_(v, h, x.o.colonne) : { err: true };
    out[x.o.id] = c.err ? [] : x.o.seqs.filter(function (s) { var l = ligneIndex_(index, s); return l.n && placeTexte_(norm_(v[l.n - 1][c.i]), x.o.texte) >= 0; });
  });
  return out;
}
/**
 * Note, pour chaque intention, les séquences dont la case avait son texte avant le remplacement (portees) et ne l'a plus après.
 * Renvoie {id: ce qui était à remettre avant}, à redonner si le remplacement est annulé ; {} si rien ne change.
 */
function noterARemettre_(portees, paires, sc) {
  var L = intentionsActives_(), avant = {}, cs = [], d, apres, suivre = suite_(paires);
  if (!L.length) return avant;
  d = lignesDep_(sc); apres = casesPortees_(d.v, d.h, d.iSeq);
  L.forEach(function (x) {
    var cles = (apres[x.o.id] || []).map(cleSeq_), vus = {};
    var manque = (portees[x.o.id] || []).map(suivre).concat(x.o.remettre).filter(function (s) { var k = cleSeq_(s), neuf = !vus[k]; vus[k] = true; return neuf && !estRetiree_(s) && cles.indexOf(k) < 0; });
    if (manque.join(', ') === x.o.remettre.join(', ')) return;
    avant[x.o.id] = x.o.remettre.join(', ');
    cs.push({ n: x.i + 1, c: x.t.idx['A REMETTRE'], v: brut_(manque.join(', ')) });
  });
  ecrireCases_(L[0].t.f, cs); delete MEMO_['t:' + ONGLETS.intentions];
  return avant;
}
/** Le remplacement est annulé : les cases ont retrouvé leurs textes. */
function oublierARemettre_(avant) {
  intentionsActives_().forEach(function (x) { if (avant && x.o.id in avant) majLigne_(x.t, x.i, { 'A REMETTRE': avant[x.o.id] }); });
}
function nARemettre_() { return listeIntentions_().reduce(function (n, o) { return n + o.remettre.length; }, 0); }
/** corps : {ids (intentions), seqColonne, ignorer}. Le texte s'ajoute à la suite de chaque case qui l'avait perdu ; ignorer : la question n'est plus posée. */
function remettreIntentions_(base, corps) {
  var ids = (corps.ids || []).map(norm_), verrou = verrou_(28000), lot = lotNeuf_(), cellules = [], conflits = [];
  try {
    var L = intentionsActives_().filter(function (x) { return ids.indexOf(x.o.id) >= 0 && x.o.remettre.length; });
    if (!L.length) return refus_('INCHANGE', 'Il n’y a plus rien à remettre.');
    if (!corps.ignorer) L.forEach(function (x) {
      x.o.remettre.forEach(function (s) {
        var cel = cellule_(corps.seqColonne, s, 0, x.o.colonne);
        if (cel.err) conflits.push(cel.err);
        else if (cel.actuel.length + x.o.texte.length + 1 > MAX_CASE) conflits.push('Séq. ' + s + ' : la case est trop longue pour Google.');
        else if (placeTexte_(cel.actuel, x.o.texte) < 0) cellules.push(ajouterDansCase_(base, lot, cel, x.o.colonne, x.o.texte, x.o.id));
      });
    });
    var fin = {}; lot.cases.forEach(function (c) { fin[c.n + ':' + c.c] = c; }); lot.cases = Object.keys(fin).map(function (c) { return fin[c]; });
    ecrireLot_(lot);
    ecrireCases_(L[0].t.f, L.map(function (x) { return { n: x.i + 1, c: x.t.idx['A REMETTRE'], v: '' }; })); delete MEMO_['t:' + ONGLETS.intentions];
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  return reponseReperage_(base, { fait: corps.ignorer ? 'ignore' : 'remis', n: cellules.length, cellules: cellules, conflits: conflits });
}

/* ---------- dossiers réglés depuis la page Projet ---------- */

/** Dossier des photos de repérage {id, nom, url}, gardé dans les propriétés du script : l'app d'avant n'y verrait qu'une information du projet. */
function dossierPhotos_() { var d = donnees_(PropertiesService.getScriptProperties().getProperty('PHOTOS_REPERAGE')); return d.id ? d : null; }
/** Dossier désigné par un lien (ou un identifiant) : {d}, ou {err} en clair. */
function dossierDuLien_(lien) {
  var t = norm_(lien), m = /folders\/([-\w]{20,})/.exec(t) || /^([-\w]{20,})$/.exec(t), d;
  if (!m) return { err: /\/d\/[-\w]{20,}/.test(t) ? 'Ce lien mène à un fichier, pas à un dossier.' : 'Ce n’est pas le lien d’un dossier Drive. Dans Drive, ouvre le dossier puis copie l’adresse de la page.' };
  try { d = DriveApp.getFolderById(m[1]); if (d.isTrashed()) return { err: 'Ce dossier est à la corbeille.' }; d.getName(); }
  catch (e) { return { err: 'Ce dossier ne s’ouvre pas avec le compte ' + (proprietaire_() || 'du dépouillement') + '. Partage-le avec cette adresse, ou vérifie le lien.' }; }
  return { d: d };
}
/** corps : {projet: lien} et/ou {photos: lien}. Lien vide : réglage retiré. Le lien ne donne aucun droit Google à personne. */
function reglerDossiers_(base, corps) {
  var p = corps.projet == null ? null : norm_(corps.projet) ? dossierDuLien_(corps.projet) : {}, f = corps.photos == null ? null : norm_(corps.photos) ? dossierDuLien_(corps.photos) : {};
  if (p && p.err) return refus_('INVALIDE', p.err);
  if (f && f.err) return refus_('INVALIDE', f.err);
  if (f && f.d) {     // ouvrir ne suffit pas : il faut pouvoir y ranger
    try { f.d.createFile('essai de l’app.txt', 'Vérification du dossier des photos. Ce fichier peut être supprimé.', 'text/plain').setTrashed(true); }
    catch (e) { return refus_('INVALIDE', 'Le compte ' + (proprietaire_() || 'du dépouillement') + ' peut ouvrir ce dossier, mais pas y ranger de photos. Donne-lui le rôle « Éditeur ».'); }
  }
  var verrou = verrou_(20000), noter = function (col, avant, apres) { ecrireJournal_({ EMAIL: base.email, ACTION: 'dossier réglé', ONGLET: ONGLETS.params, COLONNE: col, AVANT: avant, APRES: apres }); };
  try {
    if (p) {
      var avant = parametre_('DOSSIER PROJET'), url = p.d ? p.d.getUrl() : '';
      if (avant !== url) { noter('DOSSIER PROJET', avant, p.d ? p.d.getName() + ' · ' + url : '(dossier du dépouillement)'); ecrireParametre_('DOSSIER PROJET', url); oublierListes_(); }
    }
    if (f) {
      var props = PropertiesService.getScriptProperties(), la = dossierPhotos_();
      noter('Dossier des photos de repérage', la ? la.nom : '', f.d ? f.d.getName() + ' · ' + f.d.getUrl() : '(aucun)');
      if (f.d) props.setProperty('PHOTOS_REPERAGE', JSON.stringify({ id: f.d.getId(), nom: f.d.getName(), url: f.d.getUrl() })); else props.deleteProperty('PHOTOS_REPERAGE');
    }
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  if (p && p.d) poserRaccourci_(consultation_());
  return extend_(base, { fait: 'regle', parametres: lireOnglet_(ONGLETS.params, false).valeurs, drive: dossiersDrive_(true), reglages: reglages_(), reperage: reperagePour_(base) });
}
/** Version 25 : l'onglet Questions du menu, le même choix pour toute l'équipe (PARAMETRES › ONGLET QUESTIONS, OUI ou vide). corps : {questions: vrai ou faux}. */
var PARAM_QUESTIONS = 'ONGLET QUESTIONS';
function reglerMenu_(base, corps) {
  var avant = parametre_(PARAM_QUESTIONS), apres = corps.questions === true ? 'OUI' : 'NON', verrou = verrou_(20000);
  try {
    if (plier_(avant) !== apres) {
      ecrireJournal_({ EMAIL: base.email, ACTION: 'menu réglé', ONGLET: ONGLETS.params, COLONNE: PARAM_QUESTIONS, AVANT: avant, APRES: apres });
      ecrireParametre_(PARAM_QUESTIONS, apres);
      SpreadsheetApp.flush();
    }
  } finally { verrou.releaseLock(); }
  return extend_(base, { fait: 'regle', parametres: lireOnglet_(ONGLETS.params, false).valeurs });
}
/** Réglages montrés à un administrateur dans la page Projet. */
function reglages_() {
  var c = consultation_(), f = dossierPhotos_();
  return { projet: !!parametre_('DOSSIER PROJET'), photos: f ? { nom: f.nom, url: f.url } : null,
    consultation: c ? { url: c.url, perdu: !!c.perdu, ecrit: c.ecrit || '', lecteurs: (c.lecteurs || []).length, refus: c.refus || [], editeurs: c.editeurs || 0, erreur: c.erreur || '', prochain: c.prochain ? new Date(c.prochain).toISOString() : '',
      auto: PropertiesService.getScriptProperties().getProperty('ALERTES_DIFFEREES') === '1' } : null };
}

/* ---------- tableau de consultation ---------- */

/**
 * Un second Google Sheet, qui ne contient que le dépouillement et ses couleurs : ni adresses, ni propositions, ni historique. Il est créé dans
 * « Mon Drive » du propriétaire, jamais dans le dossier de l'équipe : un fichier hérite des droits de son dossier, et l'équipe pourrait l'y
 * modifier. Il est partagé en lecture avec les personnes de UTILISATEURS, une par une ; le dossier de l'équipe n'en reçoit qu'un raccourci.
 * Propriété du script CONSULTATION : {id, url, source (date du dépouillement recopié), empreinte, ecrit, lecteurs, refus, editeurs, raccourci, perdu, erreur, echecs, prochain (date du prochain essai après un échec)}.
 */
var MISE_EN_FORME = ['Backgrounds', 'FontColors', 'FontWeights', 'FontSizes', 'VerticalAlignments', 'Wraps'];
function consultation_() { var c = donnees_(PropertiesService.getScriptProperties().getProperty('CONSULTATION')); return c.id ? c : null; }
function garderConsultation_(c) { PropertiesService.getScriptProperties().setProperty('CONSULTATION', JSON.stringify(c)); return c; }
function creerConsultation_(base) {
  var verrou = verrou_(20000);
  try {
    var c = consultation_();
    if (c && !c.perdu) return refus_('EXISTE', 'Le tableau de consultation existe déjà.');
    var ss = SpreadsheetApp.create(projetNom_() + ' · dépouillement (consultation)');
    c = garderConsultation_({ id: ss.getId(), url: ss.getUrl() });
    ecrireJournal_({ EMAIL: base.email, ACTION: 'tableau de consultation créé', ONGLET: ONGLETS.dep, COLONNE: '(consultation)', AVANT: '', APRES: c.url });
    SpreadsheetApp.flush();
  } finally { verrou.releaseLock(); }
  recopierConsultation_(true);
  return extend_(base, { fait: 'cree', reglages: reglages_(), consultation: consultationPour_() });
}
function majConsultation_(base) {
  if (!consultation_()) return refus_('INTROUVABLE', 'Le tableau de consultation n’existe pas encore.');
  recopierConsultation_(true);
  return extend_(base, { fait: 'recopie', reglages: reglages_(), consultation: consultationPour_() });
}
/** Lien donné à toute l'équipe. */
function consultationPour_() { var c = consultation_(); return c && !c.perdu ? { url: c.url } : null; }
/**
 * Remet le tableau de consultation à jour si le dépouillement a changé (toutes les 5 minutes, avec les alertes ; force : tout de suite).
 * Pendant un import, rien n'est recopié : ce sera fait au passage suivant.
 */
var ESSAI_CONSULTATION_MS = 1800000, ESSAI_CONSULTATION_MAX = 21600000;
function recopierConsultation_(force) {
  var c = consultation_(), f, maintenant = Date.now();
  if (!c || (c.perdu && !force) || (!force && c.prochain > maintenant)) return;
  var source = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getLastUpdated().getTime();
  if (!force && source === c.source) return;
  try { f = DriveApp.getFileById(c.id); if (f.isTrashed()) f = null; } catch (e) { f = null; }
  c.perdu = !f;
  if (!f) { c.erreur = ''; garderConsultation_(c); return; }
  var v = LockService.getScriptLock();
  if (!v.tryLock(force ? 20000 : 1000)) { if (force) throw erreur_('OCCUPE', 'Une autre écriture est en cours dans le dépouillement. Réessaie dans un instant.'); return; }
  // Version 24 : l'essai suivant est repoussé AVANT de commencer (30 minutes, puis le double à chaque échec, 6 heures au plus). Même arrêtée
  // net par Google, une copie qui échoue ne recommence donc plus toutes les 5 minutes : elle userait les 90 minutes de déclencheurs par jour,
  // et les alertes, le récap et les sauvegardes s'arrêteraient avec elle.
  var x, echecs = (c.echecs || 0) + 1;
  try {
    garderConsultation_(extend_(c, { echecs: echecs, prochain: maintenant + Math.min(ESSAI_CONSULTATION_MS * Math.pow(2, echecs - 1), ESSAI_CONSULTATION_MAX), erreur: c.erreur || 'Google a arrêté la mise à jour avant la fin.' }));
    try { x = lireMisEnForme_(); } finally { v.releaseLock(); }
    var empreinte = md5_(JSON.stringify(x)), ss = SpreadsheetApp.openById(c.id);
    if (force || empreinte !== c.empreinte) { ecrireMisEnForme_(ss.getSheets()[0], x); c.empreinte = empreinte; c.ecrit = new Date().toISOString(); }
    partagerConsultation_(c, ss, force);
    c.editeurs = f.getEditors().filter(function (u) { return String(u.getEmail()).toLowerCase() !== proprietaire_(); }).length;
    c.source = source; c.erreur = ''; delete c.echecs; delete c.prochain;
  } catch (e) { c.erreur = String(e && e.message || e).slice(0, 300); Logger.log('Tableau de consultation : ' + c.erreur); }
  garderConsultation_(c); poserRaccourci_(c);
}
/** Le dépouillement tel qu'il se lit : textes affichés, mise en forme, largeurs, titres figés, cases fusionnées. */
function lireMisEnForme_() {
  var f = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ONGLETS.dep), v = f.getDataRange().getDisplayValues();
  while (v.length > 1 && v[v.length - 1].join('') === '') v.pop();
  var p = f.getRange(1, 1, v.length, v[0].length), x = { textes: v, largeurs: v[0].map(function (t, i) { return f.getColumnWidth(i + 1); }), figees: [f.getFrozenRows(), f.getFrozenColumns()] };
  MISE_EN_FORME.forEach(function (m) { x[m] = p['get' + m](); });
  x.fusions = p.getMergedRanges().map(function (m) { return [m.getRow(), m.getColumn(), m.getNumRows(), m.getNumColumns()]; });
  return x;
}
function ecrireMisEnForme_(f, x) {
  var R = x.textes.length, C = x.textes[0].length, maxR = f.getMaxRows(), maxC = f.getMaxColumns();
  if (f.getName() !== ONGLETS.dep) f.setName(ONGLETS.dep);
  if (maxR < R + 1) { f.insertRowsAfter(maxR, R + 1 - maxR); maxR = R + 1; }
  if (maxC < C) { f.insertColumnsAfter(maxC, C - maxC); maxC = C; }
  f.getRange(1, 1, maxR, maxC).breakApart();
  var p = f.getRange(1, 1, R, C);
  p.setValues(x.textes.map(function (l) { return l.map(brut_); }));
  MISE_EN_FORME.forEach(function (m) { p['set' + m](x[m]); });
  // ce qui reste d'un dépouillement plus long ou plus large
  if (maxR > R) f.getRange(R + 1, 1, maxR - R, maxC).clearContent().setBackground(null);
  if (maxC > C) f.getRange(1, C + 1, R, maxC - C).clearContent().setBackground(null);
  x.fusions.forEach(function (m) { f.getRange(m[0], m[1], m[2], m[3]).merge(); });
  x.largeurs.forEach(function (l, i) { f.setColumnWidth(i + 1, l); });
  f.setFrozenRows(Math.min(x.figees[0], R)); f.setFrozenColumns(Math.min(x.figees[1], C - 1));
  SpreadsheetApp.flush();
}
/** En lecture pour chaque personne de UTILISATEURS ; retiré à celles qui n'y sont plus. Une adresse refusée par Google n'est retentée qu'à la demande. */
function partagerConsultation_(c, ss, force) {
  var ont = c.lecteurs || [], refus = force ? [] : c.refus || [], voulus = lirePersonnes_().filter(function (p) { return p.role && p.email !== proprietaire_(); }).map(function (p) { return p.email; });
  ont = ont.filter(function (e) { if (voulus.indexOf(e) >= 0) return true; try { ss.removeViewer(e); return false; } catch (x) { return true; } });
  refus = refus.filter(function (e) { return voulus.indexOf(e) >= 0; });
  voulus.forEach(function (e) { if (ont.indexOf(e) < 0 && refus.indexOf(e) < 0) try { ss.addViewer(e); ont.push(e); } catch (x) { refus.push(e); } });
  c.lecteurs = ont; c.refus = refus;
}
/** Un raccourci dans le dossier de l'équipe, une fois par dossier. Il ne donne aucun droit. */
function poserRaccourci_(c) {
  if (!c || c.perdu || !parametre_('DOSSIER PROJET')) return;
  try { var d = dossierProjet_(); if (d && c.raccourci !== d.getId()) { d.createShortcut(c.id); c.raccourci = d.getId(); garderConsultation_(c); } }
  catch (e) { Logger.log('Raccourci du tableau de consultation non posé : ' + (e && e.message || e)); }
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
  Logger.log('Automatismes installés : alertes e-mail groupées (vérifiées toutes les 5 min, envoi 10 min après le dernier événement, au plus tard 30 min après le premier), photo du dépouillement vers 3 h, récap e-mail vérifié chaque heure, envoyé à l’heure choisie par chacun (7 h par défaut ; fuseau du script : ' + Session.getScriptTimeZone() + ').');
  Logger.log('Première photo : ' + JSON.stringify(prendrePhoto_(false)));
}

/** Couleurs de fond d'une plage, sauf le blanc : {"ligne:colonne": "#rrggbb"} (0 = première ligne de la plage). */
function fonds_(plage) {
  var out = {};
  plage.getBackgrounds().forEach(function (l, r) {
    l.forEach(function (x, c) { x = couleur_(x); if (x) out[r + ':' + c] = x; });
  });
  return out;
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
    fonds = fonds_(f.getRange(1, 1, valeurs.length, valeurs[0].length));
  }
  var out = { onglet: nom, valeurs: valeurs, fonds: fonds };
  if (fusions.length) out.fusions = fusions;
  return out;
}

function md5_(t) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, t, Utilities.Charset.UTF_8)).replace(/=+$/, ''); }
/** Empreinte des textes du dépouillement, tels qu'affichés : dit si quelque chose a changé depuis une lecture. */
function empreinteDep_(v) {
  var n = v.length;
  while (n && v[n - 1].join('') === '') n--;
  return md5_(JSON.stringify(v.slice(0, n)));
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
    pdt: pdtEnPlace_(),
    scenarios: listerScenarios_(ss),
    versions: versionsTapees_(),
    fiches: listeFiches_(false),
    drive: dossiersDrive_(false),
    intentions: listeIntentions_()
  };
  donnees.dep.empreinte = empreinteDep_(donnees.dep.valeurs);
  var empreinte = md5_(JSON.stringify(donnees));
  if (connu && connu === empreinte) return { inchange: true, empreinte: empreinte, lu: new Date().toISOString() };
  donnees.empreinte = empreinte;
  donnees.lu = new Date().toISOString();
  return donnees;
}

/** Date de la dernière modification du Sheet (« Dernière MAJ » en haut de l'app) ; vide si Drive ne répond pas. */
function majSheet_() {
  try { return DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getLastUpdated().toISOString(); } catch (e) { return ''; }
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
  var verrou = verrou_(20000);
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
  for (var k in ONGLETS) if (!ss.getSheetByName(ONGLETS[k])) Logger.log(['questions', 'remarques', 'soum', 'journal', 'demandes', 'pdt', 'reperages', 'intentions'].indexOf(k) >= 0
    ? 'Onglet ' + ONGLETS[k] + ' absent : il sera créé par le script à la première utilisation.' : 'ATTENTION : aucun onglet nommé exactement ' + ONGLETS[k]);
  ['fds', 'pdt'].forEach(function (q) {
    var l = listePdfs_(q, true), nom = PDFS_LUS[q].dossier;
    Logger.log(nom + ' : ' + (l.dossier ? l.files.length + ' PDF dans le dossier ' + l.nom : 'dossier ' + nom + ' absent à côté du Sheet (créé au premier dépôt depuis l’app, ou crée-le toi-même)'));
  });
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
  var pdt = pdtEnPlace_();
  Logger.log('PDT en place : ' + (pdt ? 'V' + pdt.version + ' (' + pdt.fichier + '), ' + pdt.lignes.length + ' lignes' : 'aucun pour l’instant'));
  Logger.log('Version affichée du dépouillement : ' + (parametre_(PARAM_VERSION) || 'aucune (se règle à l’import d’un tableau, ou dans PARAMETRES › ' + PARAM_VERSION + ')'));
  var rg = reglages_();
  Logger.log('Repérage : ' + pers.filter(function (x) { return x.role && (x.reperage || x.role === 'administrateur'); }).length + ' personne(s) peuvent envoyer des notes ; dossier des photos : ' + (rg.photos ? rg.photos.nom : 'pas encore choisi (page Projet de l’app)'));
  Logger.log('Tableau de consultation : ' + (!rg.consultation ? 'pas encore créé (page Projet de l’app)' : rg.consultation.perdu ? 'introuvable ou à la corbeille' : rg.consultation.url + ', partagé en lecture avec ' + rg.consultation.lecteurs + ' personne(s)'));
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
  Logger.log('Notifications : ' + (notifsOuvertes_() ? 'ouvertes à toute l’équipe' : 'réservées au propriétaire, pour l’essai') + ' ; ' + tousAppareils_().length + ' appareil(s)');
  if (parametre_('ALERTE A CHAQUE PROPOSITION')) Logger.log('PARAMETRES › ALERTE A CHAQUE PROPOSITION n’est plus utilisé : chacun choisit ses e-mails dans l’app (onglet Projet › Mes e-mails). Tu peux supprimer cette ligne.');
  if (!parametre_('ADRESSE APP')) Logger.log('ATTENTION : PARAMETRES › ADRESSE APP vide : les e-mails n’auront pas de lien vers l’app.');
  var dr = dossiersDrive_(true);
  Logger.log('Bouton Drive : ' + (dr.dossier ? dr.dossiers.length + ' dossier(s) dans « ' + dr.dossier.nom + ' » : ' + dr.dossiers.map(function (x) { return x.nom; }).join(', ') : 'dossier du projet introuvable' + (parametre_('DOSSIER PROJET') ? ' (vérifie PARAMETRES › DOSSIER PROJET)' : '')));
  var fi = listeFiches_(true);
  Logger.log('Fiches d’intervention : ' + (fi.dossier ? fi.fichiers.length + ' PDF dans le dossier ' + fi.nom : 'dossier FICHES INTERVENTION absent à côté du Sheet (crée-le et mets-y un PDF par décor, nommé « LIEU - DÉCOR.pdf »)'));
  Logger.log('Demandes d’accès en attente : ' + demandesEnAttente_().length);
  Logger.log('Empreinte de la version actuelle : ' + p.empreinte);
}
