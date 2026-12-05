# Dépouillement déco : code source

Outil de consultation croisée scénario (PDF) + dépouillement déco. Depuis le jalon 1 : app web dont la source est un Google Sheet (voir ci-dessous). L'outil v4 (version de travail hors ligne et version équipe chiffrée servie par Google Apps Script) reste livré jusqu'à la bascule.

Archive mise à jour le 4 décembre 2026 (v5, dite « v4.1 de transition » dans la roadmap : INT/EXT et JOUR/NUIT tels qu'écrits avec alerte d'écart, durées et personnages marqués « estimé », Sauvegarder / Restaurer, stockage persistant ; voir « v4.1 » plus bas). 26 novembre 2026 (v1 : code découpé en fichiers, numéro de version, tests automatiques, page séquence, fiche décor, liste Décors et onglet Écrans d'après les maquettes). 25 novembre 2026 : série (épisodes, un PDF par épisode). 24 novembre 2026 : nouveau tableau avec DATE TOURNAGE, habillage B.R.I. Mise à jour précédente : 3 novembre 2026 (feuilles de service et fiches décors). Cette archive suffit pour reconstruire et faire évoluer l'outil : pour une évolution future (avec Claude ou un développeur), donner cette archive en entier.

## Jalon 4 (4 décembre 2026, version 10, script jalon4-1) : ergonomie validée, questions, fiches décors, FDS, app installable

**La v4 reste l'outil standard des équipes** : le jalon 4 ne touche qu'à la nouvelle app (`docs/`, `src/web/`, `script/Code.gs`, `build/build_web.py`). Les vues partagées `src/app/` ne sont pas modifiées : tout passe par des remplacements exacts dans `build_web.py`.

Ce qui change, d'après les maquettes annotées par Corentin (canvas M1 à M11) :

- **Page séquence : un seul bouton « Modifier »** (petit carré bleu, crayon seul). Tous les champs permis deviennent modifiables d'un coup, y compris ceux du bandeau et les champs vides ; « Avant » s'affiche sous chaque champ changé ; barre du bas avec motif et « Écrire dans le Sheet » (admin) ou « Envoyer » (contributeur, une proposition par champ). Tout part en un appel (`proposerLot`). Conflit : le mode Modifier revient, saisie gardée, état actuel de la cellule affiché. Ajouter / supprimer une séquence : boutons du mode Modifier. Plus de crayon par champ, plus de « Mettre en file d'attente ».
- **DATE TOURNAGE n'est plus modifiable dans l'app** (elle vient des FDS) : refus côté script (`estTournage_`) même en contournant l'app ; droit `proposerDateTournage` retiré.
- **Questions : onglet QUESTIONS** (ID, SEQUENCE, QUESTION, POUR, POSEE PAR, POSEE LE, REPONSE, REPONDU PAR, REPONDU LE ; créé au premier usage). Poser : tout le monde, sans validation, cases « pour la MES / la DÉCO ». Répondre : administrateur = direct ; contributeur = proposition validée par un admin (type « réponse à une question » dans SOUMISSIONS, « réponse validée » au journal, REPONDU PAR = l'auteur). Fenêtres « Poser une question » et « Répondre » (plein écran sur téléphone). Bloc Questions sous le dépouillement ; écran Questions avec filtres Ouvertes / Répondues et MES / DÉCO, puis les colonnes QUESTIONS du dépouillement telles qu'écrites.
- **Chargement plus visible** : première ouverture = barre en % et étapes nommées (Connexion, Lecture du Sheet, Scénarios, Prêt) ; ensuite bandeau avec barre animée et « Dernière mise à jour » ; « Réessayer » si le Sheet ne répond pas ; message bref (4 s) après chaque envoi.
- **Carte « Informations du projet » modifiable par un administrateur** (onglet PARAMETRES, colonnes A et B ; les réglages techniques restent dans le Sheet ; conflit si PARAMETRES a changé ; journal « informations du projet »).
- **Fiches décors écrites dans l'onglet DECORS** (`ficheDecor`, lecteurs compris ; NOTES = contributeurs et admins), signées par le compte Google, conflit par champ, journal « fiche décor ».
- **Remarques écrites dans l'onglet REMARQUES** (DATE, EMAIL, NOM, CONCERNE, MESSAGE ; alerte e-mail si ALERTE A CHAQUE PROPOSITION = OUI).
- **FDS lues depuis le Drive** : dossier FDS à côté du Sheet (ou lien dans PARAMETRES › DOSSIER FDS). Liste en cache 5 min, lecture d'une FDS gardée dans CACHE (`fds-<id>-<maj>.json`) par un administrateur, relue par tous ; bouton « + Déposer une FDS » pour les administrateurs (PDF seulement, journal « FDS déposée »). Lecteur de FDS inchangé (`src/fds.js`, maintenant inclus dans l'app web).
- **Écrans** : vue « Par séquence » seule, cellule TELEPHONES recopiée telle quelle. **Chiffres** : « Pages (estimé) », « Personnages (estimé) » et les durées estimées du plan de tournage retirés (l'outil ne devine rien).
- **App installable** : `manifest.webmanifest`, icônes (`src/web/icons/`, générées une fois avec Barlow Condensed), `sw.js` minimal sans cache (chaque ouverture lit la dernière version).

Droits (script) : lecteur = consulter, ficheDecor, remarque, poserQuestion ; contributeur + journal, proposerCellule, proposerContexte, proposerSequence, repondreQuestion, noteFiche, commenter ; administrateur + valider, colonnes, deposerScenario, deposerFds, personnes, projets, enregistrerLecture, infosProjet.

Gestes de Corentin : coller `script/Code.gs`, lancer `testerDepuisEditeur` (il signale les onglets absents, créés au premier usage, et le dossier FDS), Nouvelle version du déploiement, PUIS fusionner la PR. `installerAutomatismes` n'est à relancer que s'il n'a pas été lancé pour la vitesse. Tests : `tests/test_script.js` (questions, fiches, remarques, informations, FDS, DATE TOURNAGE) et `tests/test_web.py` (mode Modifier, questions, chargement, carte Informations, fiches, remarques, FDS avec `tests/fixtures/fds-test.pdf` inventée par `tests/make_fds_fixture.py`, Écrans, Chiffres, manifeste).

Reporté au jalon 4b (découpage proposé) : télécharger / réimporter le dépouillement en Excel, crayon « Demander une modification » sur le tableau, suggestions et alerte « nom proche » à la saisie, fiche d'intervention (PDF) sur la fiche décor, demande d'accès depuis l'écran de connexion avec e-mail aux administrateurs.

## Vitesse après une modification (4 décembre 2026, version 9, script jalon3-2)

Choix de Corentin : A + B + C.

- **A · Affichage immédiat** (`src/web/web.js`, bloc « vitesse ») : une écriture de cellule (admin direct, réponse QUESTIONS, validation, annulation) est posée tout de suite dans la copie locale (`essayer`), puis confirmée ou retirée (`revenir`) selon la réponse du script ; en cas de conflit, l'affichage prend le texte réel du Sheet et le formulaire revient avec la saisie gardée. Une proposition compte tout de suite « en attente ». Ajout / suppression de séquence : pas d'affichage anticipé, correction à la réponse.
- **B · Pas de relecture complète** : le script renvoie `cellule {ligne, col, texte}`, `ligneAjoutee {apres, valeurs}` ou `ligneSupprimee n` ; `appliquer()` corrige `W.payload.dep` (fonds décalés), incrémente `W.rev` (dans l'assetId publié) et republie. Ancien script sans ces champs : relecture complète comme avant.
- Les appels d'écriture partent un par un (`enchainer`), le bandeau dit « Enregistrement dans le Sheet… » ; aucune relecture du Sheet tant qu'il reste des écritures (`W.relireApres`). L'écran n'est pas redessiné pendant qu'un champ est en cours de saisie (`quandLibre`).
- **C · Script allégé** (`script/Code.gs`) : lectures d'onglets mémoïsées pendant un appel (`MEMO_`, `depChange_()` après chaque écriture du dépouillement) ; compteur d'envois du jour en cache 6 h (recompté depuis SOUMISSIONS / JOURNAL à l'expiration) ; listes Drive des scénarios et des photos en cache 5 min (pas de cache si le dossier est absent ; `testerDepuisEditeur` relit le Drive) ; alertes e-mail mises en file (propriété ALERTES) et envoyées par le déclencheur `envoyerAlertes` toutes les minutes, activé par `installerAutomatismes` (propriété ALERTES_DIFFEREES).
- Geste à refaire après avoir collé le script : `installerAutomatismes` (3 déclencheurs), puis Nouvelle version du déploiement, puis fusion de la PR.

## Jalon 3 (4 décembre 2026) : propositions et validation

**La v4 reste l'outil standard des équipes** : le jalon 3 ne touche qu'à la nouvelle app (`docs/`, `src/web/`, `script/Code.gs`).

**Qui fait quoi.** Contributeur : bouton ✎ à côté de chaque champ de la page séquence (et « Proposer une modification », « Proposer une séquence après », « Proposer la suppression de cette séquence » sous le dépouillement) ; la proposition part dans SOUMISSIONS, rien n'est écrit dans DEPOUILLEMENT. Colonne dont le nom contient QUESTION : réponse écrite tout de suite (droit `repondreQuestion`), notée dans JOURNAL. Administrateur : « Écrire dans le Sheet » (direct) ou « Mettre en file d'attente » ; écran `#propositions` (Valider, corriger le texte avant de valider, Refuser avec raison, Valider quand même en cas de conflit, après confirmation) ; écran `#journal` (Annuler une écriture de cellule, avec confirmation). Contributeurs et administrateurs voient les deux écrans (commentaires, « Retirer ma proposition »). Lecteur : rien de tout cela (vérifié par les tests dans 14 vues).

**Écriture « tel quel ».** Le script retrouve la cellule par le **nom de la colonne** et le **numéro de séquence** (la ligne notée sert d'abord ; si des lignes ont été ajoutées ou supprimées, le numéro est cherché dans toute la colonne ; numéro absent ou en double = conflit). Le texte est écrit avec une apostrophe devant tout ce que Sheets convertirait (formule, nombre, date, VRAI/FAUX) : l'apostrophe ne s'affiche pas, le texte affiché est exactement celui qui a été tapé. Séquence ajoutée : ligne insérée sous la séquence choisie, **sans couleur de fond** (rien n'est deviné ; l'administrateur colore dans le Sheet).

**Conflits.** Chaque proposition garde le texte vu par la personne (TEXTE ACTUEL). À la proposition, puis à la validation, le script compare avec la cellule : si elle a changé, rien n'est écrit (`CONFLIT`, texte actuel renvoyé et affiché). Suppression de séquence : toute la ligne est comparée. Annulation depuis le journal : seulement si la cellule contient toujours le texte écrit. Les fiches décors deviennent modifiables au jalon 4 : le même contrôle y sera branché.

**Onglets.** SOUMISSIONS : ID, DATE, EMAIL, TYPE, SEQUENCE, LIGNE, COLONNE, TEXTE ACTUEL, NOUVEAU TEXTE, MOTIF, STATUT (en attente, validée, validée avec correction, refusée, retirée), DECIDE PAR, DECIDE LE, TEXTE ECRIT, COMMENTAIRES, DONNEES (JSON technique). JOURNAL : DATE, EMAIL, ACTION, ONGLET, LIGNE, COLONNE, AVANT, APRES, SOUMISSION, TEXTE PROPOSE, SEQUENCE. Colonnes manquantes ajoutées à droite par le script (`table_`) : les anciens onglets restent valables. Une annulation est une ligne ACTION = annulation, SOUMISSION = `J<n° de ligne annulée>`.

**PARAMETRES (facultatifs).** `LIMITE ENVOIS PAR JOUR` (30 par défaut ; propositions + réponses aux questions, par personne et par jour ; administrateurs sans limite). `ALERTE A CHAQUE PROPOSITION` = OUI : e-mail aux administrateurs à chaque proposition ou réponse (jamais à l'auteur). `ADRESSE APP` : lien mis dans les e-mails. Ces trois lignes ne s'affichent pas dans les informations du projet.

**Automatismes** (`installerAutomatismes`, une fois depuis l'éditeur ; le relancer ne crée pas de doublon) : `photoQuotidienne` vers 3 h (fichier `depouillement-AAAA-MM-JJ-HHMM-<empreinte>.json` dans le dossier VERSIONS à côté du Sheet, seulement si le dépouillement a changé ; rien n'est effacé) ; `recapQuotidien` vers 8 h (e-mail aux administrateurs, seulement s'il y a des propositions en attente ou de l'activité dans les 24 h). Les photos apparaissent dans Projet, section « Version lue et photos du dépouillement », avec le bouton **Comparer** de la v4 (`compareVersion`) : web.js publie chaque photo comme une version `photo:<id>` et la reconstruit avec le même code (`snapshot(depGrid)`). Un administrateur peut aussi « Prendre une photo maintenant ».

**Actions ajoutées au script** : `proposer`, `retirerProposition`, `propositions`, `commenterProposition`, `decider`, `journal`, `annuler`, `photo`, `prendrePhoto`. `projet` renvoie en plus `attente` (propositions en attente) et `photos`, hors de l'empreinte. **Accès de web.js** : `window.__web.app.seqs()` (séquences affichées), `__web.cellBtn(s, c)` et `__web.seqHTML(s)` (branchés par `build_web.py` dans la page séquence), `__web.propositionsHTML()`, `__web.journalHTML()`.

**Tests.** `test_script.js` (144) : droits, proposition, conflit à la proposition et à la validation, ligne déplacée, date / formule écrites telles quelles, correction gardée dans JOURNAL, refus, commentaire, retrait, admin direct ou en file, annulation (et son conflit), ajout / suppression de séquence (et conflit), limite, alerte, récap, photos, automatismes. `test_web.py` (125) : critère du jalon (proposition sur téléphone, validée sur ordinateur, bonne cellule + JOURNAL ; cellule modifiée entre-temps = conflit), réponse directe, conflit dès la proposition, commentaires, correction, refus, écriture directe et file d'attente de l'admin, ajout de séquence, annulation, comparaison avec une photo, lecteur sans bouton.

## Jalon 2 (4 décembre 2026) : connexion et rôles

**La v4 reste l'outil standard des équipes** (outil hors ligne + page équipe chiffrée par code d'accès, `google/Code.gs`, `build_team.py`) : le jalon 2 n'y touche pas. Il ne concerne que la nouvelle app (`docs/`, `src/web/`, `script/Code.gs`), réservée à Corentin pour l'instant.

**Droits.** Le script (`script/Code.gs`) porte la grille décidée le 4 décembre 2026 : tableau `DROITS` (lecteur ⊂ contributeur ⊂ administrateur) et tableau `ACTIONS` (droit demandé par chaque action ; une action absente est refusée). Le rôle est relu dans UTILISATEURS à **chaque appel** : un changement compte dès l'action suivante. Chaque réponse contient `droits` (liste) ; l'app (`W.peut(droit)` dans web.js) n'affiche que les boutons permis. Le script refuse de toute façon (`REFUSE`) : masquer un bouton n'est pas la sécurité. Droits déjà utilisés : `consulter`, `enregistrerLecture`, `personnes`. Les autres (`proposerCellule`, `repondreQuestion`, `ficheDecor`, `remarque`, `valider`…) préparent les jalons 3 et 4.

**Écran Personnes** (`#personnes`, administrateurs ; lien dans Projet › Connexion, et dans Plus sur téléphone). Actions du script : `personnes` (liste de UTILISATEURS telle qu'écrite, rôle illisible signalé), `ajouterPersonne`, `modifierPersonne` (rôle, nom), `retirerPersonne` (suppression de la ligne). Règles côté script : adresse valide, rôle parmi les trois, pas de doublon, le **propriétaire du script** (`Session.getEffectiveUser`) reste administrateur, il reste toujours **au moins un administrateur**, texte commençant par `= + - @` écrit avec une apostrophe (jamais une formule), verrou (`LockService`). Chaque changement ajoute une ligne à JOURNAL (DATE, EMAIL, ACTION, ONGLET = UTILISATEURS, LIGNE, COLONNE, AVANT, APRES). Rien n'est envoyé par e-mail à la personne ajoutée. La saisie en cours est gardée si la page se redessine (relecture du Sheet toutes les 5 minutes). Retirer demande un deuxième appui.

**Accès de web.js au rendu.** `build_web.py` ajoute `window.__web.app = { view, render }` dans le code des vues (qui forme une seule fonction fermée) : web.js redessine l'écran Personnes sans toucher à `src/app/`.

**Tests.** `test_script.js` : droits par rôle, refus à un lecteur/contributeur même en appelant le script directement, ajout d'un 2e administrateur, doublon, adresse ou rôle invalide, formule neutralisée, rôle illisible corrigé, propriétaire et dernier administrateur protégés, administrateur qui se rétrograde, JOURNAL, dépouillement jamais modifié. `test_web.py` : lecteur et contributeur sans **aucun bouton de modification** dans 12 vues sur ordinateur et téléphone, `#personnes` réservé ; administrateur qui nomme un 2e administrateur sur téléphone, change un rôle, retire une personne (confirmation) ; le 2e administrateur voit l'écran sur un autre appareil, puis le perd quand il est rétrogradé.

## Jalon 1 (4 décembre 2026) : le Google Sheet devient la source

Depuis le jalon 1, ce dépôt (`nnt4pwjchy-dotcom/depouillement-deco`, public, **aucune donnée de production**) contient à la fois l'outil v4 (hors ligne, page équipe) et la nouvelle app web. Les deux partagent le même code des vues (`src/app/`) et la même lecture des PDF (`src/parser.js`).

```
Téléphone / ordinateur          Google (compte propriétaire)
docs/index.html  ──jeton──▶    script/Code.gs (Apps Script attaché au Sheet)
(GitHub Pages)                  vérifie le jeton Google + le rôle (UTILISATEURS)
                                lit DEPOUILLEMENT (texte affiché + couleurs), PARAMETRES, DECORS
                                liste le dossier SCENARIOS, garde les lectures de PDF dans CACHE
```

| Fichier | Rôle |
|---|---|
| `docs/index.html` | L'app web, construite par `build/build_web.py` (ne pas modifier à la main). Toutes les vues de la v4. |
| `docs/config.js` | `CLIENT_ID` et `SCRIPT_URL` (valeurs publiques). Jamais écrasé par le build. Chargé avec `?v=<n° de version>` contre le cache de Safari. |
| `docs/vendor/` | pdf.js 3.11.174, chargé seulement pour lire un PDF de scénario. |
| `src/web/web.js`, `web.css` | Couche propre à l'app web : connexion Google (bouton + redirection pour l'iPhone), appels au script, copie sur l'appareil (IndexedDB), lecture des scénarios, onglet Projet (connexion, source, scénarios, appareil). Remplace `window.claude.use('db')` comme le font les deux autres builds. |
| `script/Code.gs` | Script Apps Script du Sheet (jalon 3 ; actions du jalon 3 : voir plus haut). Actions : `moi`, `projet`, `scenarioPdf`, `scenarioLu`, `enregistrerLecture` (administrateur), `lignes` (jalon 0), `personnes`, `ajouterPersonne`, `modifierPersonne`, `retirerPersonne` (administrateur, jalon 2). Jalon 3 : écrit dans DEPOUILLEMENT seulement ce qu'un administrateur valide (et les réponses aux QUESTIONS), plus SOUMISSIONS, JOURNAL, UTILISATEURS, CACHE et VERSIONS. |

**Le Sheet (modèle).** Onglets : `DEPOUILLEMENT` (ligne d'en-tête parmi les 10 premières, colonnes libres comme dans Numbers), `PARAMETRES` (A = nom, B = valeur : `TITRE`, `EPISODES` = CENTAINES / FILM / COLONNE, `NOMBRE D'EPISODES`, `FILIGRANE`, `DOSSIER SCENARIOS` ; toute autre ligne = information du projet affichée dans Projet), `UTILISATEURS` (A e-mail, B rôle, C nom, D note ; modifiable depuis l'écran Personnes), `DECORS` (LIEU, DECOR, ADRESSE, CONTACT, ACCES, PARKING, HORAIRES, NOTES, MODIFIE LE, PAR ; lu par la fiche décor, modifiable depuis l'app au jalon 4), `REMARQUES`, `SOUMISSIONS`, `JOURNAL` (en-têtes seulement, jalons 3 et 4), `LISEZ-MOI`. Dossiers Drive : `SCENARIOS` à côté du Sheet (un PDF par épisode), `CACHE` créé par le script à côté de `SCENARIOS`.

**Ce que l'app lit.** Le texte des cellules tel qu'affiché dans le Sheet (`getDisplayValues` : dates et nombres comme à l'écran, rien n'est converti) et les couleurs de fond autres que le blanc (`getBackgrounds`). `P.parseSheetGrid` (parser.js) transforme cette grille en dépouillement avec le même code que le .numbers / .xlsx (`depFromGrid`) : mêmes colonnes, mêmes rôles, mêmes identifiants de séquence.

**Affichage immédiat.** Au démarrage, l'app affiche la dernière copie gardée sur l'appareil, puis relit le Sheet (bandeau « Mise à jour depuis le Sheet… »). Le script renvoie une empreinte (MD5) : si rien n'a changé, il ne renvoie pas les données. Relecture à l'ouverture, au retour sur l'app (au plus une fois par minute), toutes les 5 minutes, et par « Relire le Sheet maintenant » (Projet). Le jeton Google (1 h) est gardé dans localStorage ; expiré, la copie reste affichée avec « Connexion expirée : se connecter ». Une adresse retirée de UTILISATEURS reçoit un refus et la copie de l'appareil est effacée.

**Scénarios.** Pour chaque PDF du dossier : clé de lecture = `<id>-<date de modification>-<empreinte de LECTURE_V + FILIGRANE>`. Lecture cherchée sur l'appareil, puis dans CACHE (`scenarioLu`), sinon le PDF est téléchargé (`scenarioPdf`) et lu par pdf.js dans le navigateur ; si la personne est administrateur, le résultat est gardé dans CACHE pour toute l'équipe. Changer `LECTURE_V` (web.js) quand la lecture des PDF change : tout est relu. Épisode d'un PDF : majorité de ses séquences selon la règle des épisodes. Deux PDF pour le même épisode : le plus récent est gardé, l'autre est signalé dans Projet.

**Corrections reprises de l'évaluation (communes à toutes les versions).** Lignes sans numéro (CUT-TO) gardées à leur place, juste après la ligne qui les précède dans le dépouillement (`buildSnapshot`). Règle des épisodes (`episodeRule`, 02-metier.js) : CENTAINES par défaut (comme avant), FILM, ou COLONNE (colonne ÉPISODE, rôle `episode`, choisie d'office si elle existe et que PARAMETRES ne dit rien). Rien n'est corrigé : une séquence hors règle garde son rattachement et reçoit une alerte (`s.epAlert`) : numéro entre 100 et 199 alors que l'ép. 1 a aussi des numéros sous 100 (épisode de plus de 99 séquences ?), épisode au-delà de NOMBRE D'EPISODES, colonne ÉPISODE vide. Affichage : panneau « Règle des épisodes » en tête de Chiffres, encadré sur la page séquence, pastille dans les listes.

**Mettre à jour l'app.** `python3 build/release.py "ce qui change"` construit les trois pages (dont `docs/`), puis `python3 tests/run_tests.py`. Pousser sur `main` : GitHub Pages publie `docs/` en une à deux minutes. **Mettre à jour le script** : coller `script/Code.gs` dans l'éditeur Apps Script du Sheet (garder la ligne `CLIENT_ID`), Exécuter `testerDepuisEditeur` (autorisations), puis Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer (sinon l'URL continue de servir l'ancienne version).

**Sheet de test.** « TEST Jalon 1 - Dépouillement (données inventées) » dans le Drive de Corentin, dossier TEST, avec TEST/SCENARIOS (ep1-3.pdf du jeu de test). Son contenu est `tests/fixtures/sheet-test.json`, produit par `python3 tests/make_sheet_fixture.py` à partir de `serie-test.numbers` (même texte, plus des couleurs de fond). Le même script écrit `serie-test.xlsx`.

**Reporté.** SheetJS 0.20 (outil hors ligne seulement ; l'app web n'en a pas besoin) : cdn.sheetjs.com reste injoignable depuis l'environnement de développement, et le miroir npm n'est pas officiel. Fiches décors modifiables, remarques, FDS : jalon 4. Rôles et écran Personnes : faits au jalon 2 (voir plus haut).

## Les trois fichiers livrés (outil v4, jusqu'à la bascule)

| Fichier | Pour qui | Rôle |
|---|---|---|
| `dist/Depouillement-hors-ligne.html` | Toi (Corentin) | Outil de travail. Import du .numbers / .xlsx et du PDF, toutes les vues, historique des versions, export équipe. Fonctionne sans connexion. Données gardées dans le navigateur. |
| `Depouillement-equipe.html` (généré par l'outil, pas dans l'archive) | L'équipe | Consultation seule, données intégrées et chiffrées par le code d'accès. Posé sur le Drive, servi par le script Google. |
| `google/Code.gs` + `google/appsscript.json` | Google Apps Script | Sert le fichier équipe depuis le Drive à une adresse fixe, contrôle de nouvelle version, lecture des FDS du dossier Drive, fiches décors partagées, remarques de l'équipe dans un Google Doc. Lecture seule du Drive, écriture dans le seul Doc des remarques. |

## Organisation

```
version.json          Numéro et date de l'outil (affichés en bas de page et dans Projet). Monté par build/release.py.
src/
  app/                Page complète, découpée (26/11/2026) ; build/assemble.py la rassemble en une seule page.
    shell.html        Gabarit HTML : en-tête, onglets, fenêtre d'import. Repères <!--@css--> et <!--@js-->.
    css/NN-*.css      Styles, dans l'ordre du préfixe (l'ordre compte : les règles de fin écrasent celles du début).
    js/NN-*.js        Code, dans l'ordre du préfixe, rassemblé dans une seule fonction : 00-noyau, 01-polices,
                      02-metier, 03-chargement, 04-routes-ui (événements), 05-rendu, 10-recherche, 11-sequence,
                      12-tableau, 13-decors, 14-questions, 15-fiche-decor, 16-feuilles-service, 17-ecrans,
                      18-chiffres, 19-projet, 20-import. Écrit à l'origine pour un artifact claude.ai : il passe par
                      window.claude.use('db' | 'user' | 'assets'), couche que les scripts de build remplacent
                      par un stockage local ou par les données intégrées.
  parser.js           Lecture du PDF (pdf.js), découpage en séquences, lecture du dépouillement
                      (SheetJS), couleurs xlsx, assemblage scénario + dépouillement.
  fds.js              Lecture d'une feuille de service PDF : date, jour (J18), horaires, pause, note à l'équipe,
                      lieux (adresse du décor, cantine, HMC…), séquences dans l'ordre (tableau principal et tableau
                      des comédiens), coupure déjeuner, consignes par département (« Seq 40A, 40B : … »), prévisions
                      des jours suivants. Mis au point sur la FDS H24 J18 (Google Docs exporté en PDF).
  numbers-colors.js   Couleurs de fond des cellules d'un fichier .numbers : dézippage, blocs IWA
                      (Snappy), protobuf, styles de cellules. Vérifié identique cellule par cellule
                      à la bibliothèque Python numbers-parser sur le dépouillement H24.
  fonts/              Barlow, Barlow Condensed, JetBrains Mono (woff2, sous-ensemble latin, licence SIL OFL).
                      Intégrées en base64 par les scripts de build à la place de <!--FONTS--> et chargées
                      par FontFace (blocs <script type="text/plain" class="fontdata">, que Google ne touche pas).
  vendor/             pdf.js 3.11.174 (pdf.min.js, pdf.worker.min.js), SheetJS 0.18.5 (xlsx.full.min.js).
build/
  assemble.py         src/app/ -> une page ; écrit le numéro de version ; contrôle la syntaxe JS avec Node s'il est installé.
  release.py          Nouvelle version : numéro +1, date du jour, note, puis les deux builds.
  build_team.py       src/app/ assemblé  ->  dist/team-template.html (version équipe, lecture seule,
                      déverrouillage par code, contrôle de version Apps Script).
  build_offline.py    src/app/ assemblé + bibliothèques + gabarit équipe  ->  dist/Depouillement-hors-ligne.html
google/
  Code.gs, appsscript.json
tests/                run_tests.py (tests automatiques), make_fixtures.py et fixtures/ (jeu de test inventé), anciens scripts.
dist/                 Résultats de build.
```

## Reconstruire

Python 3, aucune dépendance. Depuis le dossier de l'archive, dans cet ordre (le gabarit équipe est intégré dans l'outil hors ligne) :

```
python3 build/build_team.py dist/team-template.html
python3 build/build_offline.py dist/Depouillement-hors-ligne.html
```

Pour une livraison : `python3 build/release.py "ce qui change"` (monte le numéro et fait les deux builds), puis `python3 tests/run_tests.py`. Ne pas livrer si un test échoue.

Les scripts de build modifient la page assemblée par remplacements de texte exacts, avec une vérification à chaque remplacement : si le code change à un endroit visé, le build s'arrête en indiquant le passage introuvable. Il faut alors mettre à jour le remplacement correspondant dans le script (chercher le passage dans `src/app/js` avec grep).

## Points techniques à connaître

**Format des données (snapshot).** Chaque import produit un objet `{schema: 1, createdAt, note, dep, scen}` :
- `dep` : `{name, sheet, columns: [{key, name, role}], roles, rows: [{id, label, row, cells, colors}], headerColors}`. Les rôles reconnus (seq, effet, decor, sousDecor, chrono, action) viennent des noms de colonnes. Les colonnes dont le nom contient « question » alimentent l'onglet Questions.
- `scen` : `{name, numPages, scenes: [{id, label, heading, intExt, moment, decor, sousDecor, page, eighths, characters, text}]}`.
- Le lien séquence scénario / ligne dépouillement se fait par numéro normalisé (« 25 B » = « 25B »).

**Colonnes du dépouillement** : toutes les colonnes sont lues, quel que soit leur nombre ou leur ordre. Le tableau du 24 novembre 2026 : SEQUENCE, CHRONO-JOUR, EFFET, DECOR, SOUS-DECOR, ACTION, MEUBALGE, ACCESSOIRES, CONSTRUCTION, GRAPHISME, ANIMATIONS, TELEPHONES, TABLEAUX, ARMES, VEHICULE, SFX, QUESTIONS MES, QUESTIONS JACKY, NOTES, DATE TOURNAGE.

**Date de tournage** (rôle `tournage`, colonne « DATE TOURNAGE », « JOUR DE TOURNAGE », « DATE ») : une cellule date de Numbers (objet Date) ou un numéro de série Excel devient « 01/03/2027 » ; un texte reste tel quel. Les dates lisibles (jj/mm, jj/mm/aa, jj/mm/aaaa) donnent une clé triable (`dateKey`). Affichage : pastille « Tournage lun. 01/03 » sur chaque séquence, filtre par date dans le tableau, panneau « Plan de tournage » et tuile « jours de tournage » dans Chiffres, recherche par nom de colonne (« tournage »).

**Épisodes (série)** : un seul dépouillement pour toute la série, un PDF de scénario par épisode.
- Épisode d'après le numéro de séquence (`epOf` dans parser.js) : 1 à 199 = ép. 1, 200 à 299 = ép. 2, 300 à 399 = ép. 3… Les lignes sans numéro prennent l'épisode de la ligne qui les précède dans le dépouillement. Les PDF gardent la numérotation du dépouillement (201, 202… pour l'ép. 2).
- Import : plusieurs PDF à la fois. L'épisode d'un PDF est celui de la majorité de ses numéros. Un PDF remplace l'épisode correspondant de la version actuelle, les autres épisodes sont conservés. Deux PDF pour le même épisode dans un import : refusé. `scen.parts = [{ep, name, numPages, count}]`, `scen.scenes[].ep`. Une ancienne version sans `parts` est répartie par numéro.
- Filtre d'épisode commun à tous les onglets (menu à droite de la recherche, mémorisé dans localStorage `dep-ep`, affiché seulement s'il y a au moins deux épisodes) : `S.all` = toutes les séquences, `S.seqs` = celles de l'épisode choisi. La recherche d'un numéro exact, les FDS, la comparaison de versions et les fiches décors travaillent sur `S.all`.
- « Tous épisodes » : séparateurs par épisode dans le tableau, mention « Ép. n » sur chaque séquence, répartition par épisode sur les cartes décors, tableau « Par épisode » dans Chiffres. Recherche « ép 2 », « épisode 2 » ou « E2 » : raccourci vers le filtre. Recherche vide dans un épisode : indique les autres épisodes où le mot apparaît.
- Les FDS ne sont pas filtrées par épisode (un jour de tournage mélange souvent les épisodes).

**Villes et décors** (25 novembre 2026) : une colonne LIEU (ou VILLE, PAYS, RÉGION) devient le rôle `ville` quand le tableau a aussi une colonne DÉCOR (sans colonne DÉCOR, LIEU reste le décor, comme avant). Un décor est identifié par ville + nom (`dk` = « ville | décor ») : BRASSERIE à Paris et BRASSERIE à Lyon sont deux décors. Les sous-décors sont regroupés sans tenir compte des majuscules ni des espaces (`sk`). Les rôles des colonnes sont relus à chaque chargement (`refreshRoles`), donc une version importée avec des règles plus anciennes s'affiche correctement sans réimport. Les fiches décors ont pour clé « ville | décor » quand il y a une ville, sinon le nom seul (compatible avec les anciens projets).
Onglet Décors, trois présentations (mémorisées dans localStorage `decMode`) : « Par ville » (sections par ville, cartes décors avec leurs sous-décors et séquences), « Décors et sous-décors » (un tableau groupé ville > décor > sous-décor, nombre de séquences, épisodes, séquences), « Par épisode » (matrice décors / sous-décors x épisodes sur toute la série ; clic sur un nombre = tableau filtré sur cet épisode, ce décor et ce sous-décor). Les deux premières suivent le filtre d'épisode. « Par lieu » est une liste compacte : une ligne par décor (nombre de sous-décors, épisodes, couleurs INT/EXT JOUR/NUIT, nombre de séquences), dépliable, avec « Tout déplier ». Fiche décor : panneau « Besoins déco » qui reprend toutes les colonnes du dépouillement sans rôle (MEUBLAGE, ACCESSOIRES…), textes identiques regroupés avec leurs séquences, questions ouvertes en tête, filtre par sous-décor (`decorNeeds`). Filtre par lieu commun à l'onglet Décors (boutons « Tous les lieux », « MARSEILLE 49 »…) et au tableau Dépouillement : `S.villeFilter` = clé du lieu, `_none` pour « Lieu non renseigné », non mémorisé ; l'onglet Décors (`S.decLieu`) et le tableau (`S.villeFilter`) ont chacun le leur depuis le 25 novembre 2026, et le tableau affiche un bandeau « Filtré » avec « Tout afficher » dès qu'un filtre réduit la liste. Filtre décor (par clé) et sous-décor posé depuis la matrice.

**Régions** (25 novembre 2026) : une colonne RÉGION (ou PAYS, ZONE) prend le rôle `region` (régions en France, pays à l'étranger). La région d'un lieu est celle de la majorité de ses séquences (`villeStats`, `regionStats`). Onglet Décors : une rangée de boutons Région au-dessus de la rangée Lieu (qui ne montre alors que les lieux de la région choisie), en-têtes de région au-dessus des lieux dans les trois présentations (`scopedLieux`), filtres non mémorisés `S.decRegion` / `S.decLieu`. Tableau Dépouillement : filtre Région (`S.regionFilter`) qui restreint aussi la liste des lieux.

**Onglet Chiffres** (26 novembre 2026, d'après la maquette annotée) : `viewChiffres`. Filtres propres à l'onglet (Région `S.chRegion`, Lieu `S.chLieu`) en plus du filtre d'épisode ; « Compter en Séquences / Pages » (`S.chUnit`, Pages actif seulement quand des PDF sont importés). Tuiles : séquences, décors (et nombre de lieux), régions et pays (régions françaises reconnues par leur nom, `FR_REGIONS`), décors récurrents (3 épisodes et plus), questions ouvertes. Tableau par épisode : unité, décors, nouveaux (première apparition dans la série), villes, % extérieur, dépouillement rempli (lignes avec au moins une colonne déco) ; une ligne se déplie (`S.chOpen`) pour la répartition par région et par effet. Puis Où on tourne (régions, ou lieux s'il n'y a pas de colonne RÉGION), Décors les plus utilisés (top 10, pastilles d'épisodes), Décors récurrents, Taux de remplissage des colonnes (colonnes sans rôle, hors QUESTIONS et NOTES). Plan de tournage gardé si DATE TOURNAGE est remplie ; pour un film (un seul épisode) : panneau Effets et Personnages à la place du tableau par épisode. Le camembert des décors (`decorPie`) n'est plus affiché.

**Téléphone v3 (27 novembre 2026, prototype validé)** : `src/app/css/06-mobile.css` et des éléments marqués `smonly` (téléphone seulement) / `nosm` (pas sur téléphone). En-tête réduit à la recherche et à l'épisode, qui se replie quand on descend (`body.hhide`, `top` négatif sur l'en-tête collant, jamais de `transform` : la barre d'onglets fixe est à l'intérieur), sans réagir dans les zones de rebond. Barre du bas à 5 onglets : Tableau, Décors, Écrans, Chiffres, Plus (`viewPlus` : Questions, FDS, Recherche, Projet, Mettre à jour). Sections bord à bord, zones de 44 px, texte 12 px minimum. Filtres en volet du bas (`S.sheet` = 'table' ou 'decors', `sheetHead`, `sheetFoot`), affichage compact / détaillé (`S.dense`, mémorisé). Décors : pas de tableau « Décors et sous-décors » ; « Par épisode » devient une liste (`decorEpList`). Fiche décor : onglets Séquences / Besoins (`S.ficheTab`). Séquence : onglets Dépouillement / Scénario (`S.seqTab`), barre précédent / suivant fixe (`.seqbar`), nom du décor cliquable. Recherche : récemment ouverts sur l'appareil (`addRecent`, `localStorage dep-recent`). Le sous-décor est dans son propre élément (`.ws`) dans la bande séquence : à la ligne sur téléphone.

**Bulle de remarques (27 novembre 2026)** : `src/app/js/06-remarques.js`, seulement sur la page équipe Google (`S.srv`). Panneau : « Concerne » pré-rempli (« séq. 8 » sur une séquence, nom du décor sur une fiche, modifiable ; un nombre seul devient « séq. N »), message, prénom (mémorisé, clé `depouillement-prenom`, partagée avec les fiches décors). Envoi par `addRemark(jeton, prénom, concerne, message)` dans `google/Code.gs` : ajoute « Prénom · séq. 8 · message » à la fin du Doc `REMARKS_DOC_ID`, sous un titre de niveau 2 avec la date du jour (créé s'il manque). Le texte reste dans la bulle si l'envoi échoue. Mise en place : créer le Doc, coller son identifiant dans `REMARKS_DOC_ID`, ajouter le droit `https://www.googleapis.com/auth/documents` dans `appsscript.json`, redéployer en nouvelle version et accepter l'autorisation.

**Règle générale (26 novembre 2026)** : l'outil ne devine rien. Il affiche ce qui est écrit dans le dépouillement, regroupe les textes identiques et ne découpe que les listes de la colonne TELEPHONES (aux virgules et retours à la ligne). Pas de type d'animation deviné, pas de découpage des besoins déco en objets, pas d'abréviation des sous-décors.

**Page séquence** (maquette du 26/11/2026) : `seqBand` + `viewSeq`. Bandeau : numéro (couleur de la cellule DÉCOR de Numbers), décor, sous-décor (↳), épisode, INT/EXT, JOUR/NUIT, chrono et date de tournage s'ils sont remplis, personnages du scénario, jours FDS, précédent / suivant à droite. Pied du bandeau : lien vers la fiche décor et autres séquences du même décor. Dépouillement en deux volets : contexte (LIEU, RÉGION, ACTION) puis « Besoins déco » (les autres colonnes) ; colonnes vides repliées dans « N champs vides ▸ » ; « Ligne N · voir dans le tableau ». Le scénario reste collant au défilement sur ordinateur (`--headh` = hauteur de l'en-tête, calculée dans `render`).

**Fiche décor** (maquette du 26/11/2026) : `viewDecor`. Précédent / suivant dans l'ordre de la liste de l'onglet Décors, avec ses filtres (`decorOrder`). Bandeau : lieu, région(s) écrites dans les séquences, épisodes, nombre de séquences et de sous-décors, décompte INT / EXT tel qu'écrit, durée si scénario. Fiche (adresse, accès…) réduite à une ligne quand elle est vide. Séquences : une ligne par séquence (n°, effet, sous-décor, début de l'action, date de tournage si une séquence du décor en a), groupées par épisode. Besoins déco : mise en colonnes « en briques », textes identiques regroupés, sous-décor en nom complet (coupé avec le nom entier au survol).

**Liste Décors** : champ « Filtrer les décors… » (`S.decQ`, le texte est contenu dans le nom d'un décor ou d'un sous-décor, non mémorisé) ; tant qu'aucune région n'est choisie, les lieux sont dans un menu (`#decLieuSel`), une région choisie affiche les boutons de ses lieux ; légende des repères (`decLegend`).

**Onglet Écrans & animations** (`viewEcrans`, `#ecrans`) : visible seulement si le dépouillement a une colonne TELEPHONES ou ANIMATIONS (`ecrCols`). Lecture seule. « Par appareil » : une carte par entrée de TELEPHONES (cellule coupée aux virgules, entrées identiques à la casse et aux accents près fusionnées), sous chaque séquence la cellule ANIMATIONS entière ou « ANIMATIONS vide », et « Avec … » pour les autres entrées de la même séquence. « Par séquence » : tableau chronologique. Sur téléphone, l'onglet Recherche disparaît de la barre du bas (la recherche reste en haut) pour laisser la place à Écrans.

**Habillage** : un seul affichage, clair (en-tête blanc avec filet bleu-rouge, bleu gyrophare `--ink`, rouge signal `--siren`). Le mode sombre a été retiré le 25 novembre 2026. Toute la couche visuelle est en fin de bloc `<style>` (« Habillage B.R.I. ») : la retirer redonne la mise en page d'origine avec les nouvelles couleurs.

**Intitulés de séquence reconnus** : numéro (avec lettre éventuelle) en début de ligne, puis INT / EXT / INT/EXT, puis le décor, puis le moment (JOUR, NUIT, SOIR…). Exemple : `103 Int. SALON RECEPTION JOUR`. Expression régulière `HEAD` dans `parser.js`. Intitulés hors de ce format (série, 25 novembre 2026, `parseLooseHeading` / `detectHeads` dans parser.js), mis au point sur le diagnostic masqué des PDF BRI3 EP1 à EP4 : `307ANDERLECHT - RUE - JOUR 307` (numéro collé, sans INT/EXT), `301 MARSEILLE - INT. COMMISSARIAT - JOUR 301` (lieu avant INT/EXT : lieu, INT, décor), `317 LYON - INT. VOITURE 317` (sans moment), `311bis …` (suffixe en minuscules, collé ou non) ; un mot de deux lettres après le numéro (« 301 LA VALENTINE », « 12 LE PANIER ») n'est pris pour un suffixe que si le numéro se retrouve avec lui en fin de ligne, ou si c'est BIS / TER, `212 SÉQUENCE DE MONTAGE ! 212` (numéro répété de chaque côté). Texte en capitales obligatoire. Intitulé « sûr » : INT/EXT présent ou numéro répété en fin de ligne ; accepté quel que soit l'ordre (les scénarios ont des séquences déplacées : 401, 402, 400…). Intitulé « faible » (seulement un moment en fin de ligne) : ignoré si le PDF a des intitulés sûrs, sinon accepté seulement si la numérotation avance, sans doublon ni numéro hors de la centaine principale. Numéros dans la marge sur une ligne à part (même décalés en hauteur, ou des deux côtés « 307 307 ») : recollés à l'intitulé voisin (`mergeMarginNumbers`). Diagnostic de lecture dans l'import (`diagLines`, 150 lignes par PDF) : page, position, hauteur, [INTITULÉ] si retenu, texte masqué (lettres en A / a sauf INT, EXT, JOUR, NUIT…).

**Estimations** : durée en huitièmes de page (position verticale des intitulés), personnages (noms en capitales décalés vers le centre avant un dialogue). Depuis la v4.1, elles sont marquées « (estimé) » partout où elles s'affichent : `estLabel` (02-metier.js) pour les durées, en-têtes « Pages (estimé) » dans le tableau, les Décors et Chiffres, « Personnages (estimé) » sur la page séquence, dans Chiffres et dans la recherche.

**Stockage de l'outil hors ligne** : IndexedDB `depouillement-deco-offline-<empreinte du chemin du fichier>` (sinon localStorage, sinon mémoire). Depuis la v4.1, l'outil demande un stockage persistant (`navigator.storage.persist()`) : l'état accordé / non accordé s'affiche dans Projet, « Données sur cet appareil ». Safari rattache ce stockage au chemin exact du fichier : renommer ou déplacer le fichier repart d'une base vide. Le dernier code d'accès utilisé est gardé en clair dans localStorage (`depouillement-deco-offline:teamcode`).

**Chiffrement de la version équipe** : PBKDF2-SHA256 (600 000 itérations, sel aléatoire de 16 octets) puis AES-GCM 256 (IV aléatoire de 12 octets), via WebCrypto. Le fichier contient `{exportedAt, enc: {v, kdf, iter, salt, iv, ct}}` dans `<script id="teamdata">`. Le code est mémorisé côté équipe dans localStorage (`depouillement-equipe-code`).

**Contrôle de version** : `doGet()` injecte `window.__DEP_SERVED_VERSION` (date de modification du fichier Drive). La page appelle `google.script.run.getVersion()` toutes les 5 minutes et au retour sur l'app ; si la date a changé, une fenêtre bloquante propose de recharger (Google n'autorise le rechargement qu'après un geste de l'utilisateur).

**Script Google (google/Code.gs)** : fonctions appelées par la page via `google.script.run` :
- `getVersion()` : date du fichier équipe sur le Drive (fenêtre « Nouvelle version »).
- `listFDS(jeton)`, `getFDS(jeton, id)`, `saveParsedFDS(jeton, id, date, json)` : liste des PDF du dossier FDS, PDF en base64 pour la première lecture, résultat de lecture gardé pour toute l'équipe (propriétés du script, découpé en morceaux de 2 500 caractères, nettoyé quand une FDS quitte le dossier).
- `getDecors(jeton)`, `saveDecor(jeton, clé, champs, auteur, versionDeBase)` : fiches décors (adresse, contact, accès, parking, horaires, notes) gardées dans les propriétés du script ; si la fiche a changé depuis la version de base, rien n'est écrasé et la version actuelle est renvoyée.
- Jeton : à chaque export, l'outil tire un jeton aléatoire, le met dans les données chiffrées et écrit son empreinte SHA-256 en clair (`tokenHash`) dans le fichier équipe. Le script relit cette empreinte dans le fichier du Drive et refuse tout appel sans le bon jeton : sans le code d'accès, rien ne sort du Drive. Un nouvel export change le jeton automatiquement.
- Limite : les propriétés du script ont un quota d'environ 500 Ko (une FDS lue occupe environ 8 Ko, une fiche décor moins de 1 Ko). Si le quota est atteint, chaque appareil relit les nouvelles FDS lui-même et garde le résultat en local.

**Correspondance FDS / dépouillement** : numéro exact (« 40A » = « 40 A »), sinon numéro sans la lettre (« 59B » vers « 59 ») ou avec lettre (« 54 » vers « 54 A ») ; ces rapprochements sont marqués « ≈ ». Une FDS corrigée remplace la précédente du même jour (la plus récente sur le Drive gagne). Les prévisions de la FDS la plus récente s'affichent pour les jours suivants tant que leur vraie FDS n'est pas déposée.

**Fiches décors** : clé = « ville | décor » (colonnes LIEU et DECOR, sans accents ni majuscules, espaces réduits) quand le tableau a une colonne de lieu, sinon le nom du décor seul (anciens projets). C'est la même clé `dk` que l'onglet Décors. Renommer un décor ou changer son lieu dans le dépouillement le sépare de sa fiche.

**Piège Google Apps Script (important pour toute évolution)** : en servant la page, Google retire les commentaires des scripts et coupe du code qu'il prend à tort pour un commentaire, par exemple le « // » d'une adresse https dans un gabarit de texte. Le 3 novembre 2026, cela a bloqué la page sur Safari (« Unexpected keyword 'class' »). Depuis, `build_team.py` stocke le code de la version équipe en base64 (`<script type="text/plain" data-js="1">`), que Google ne touche pas, et un petit chargeur sans commentaire l'exécute dans l'ordre. Seul `src/diag.js` reste en clair, en tête de page : il ne doit contenir aucun « // » en dehors des commentaires. `tests/google_strip.py` imite ce nettoyage, et `tests/t9-fds.js` teste la page après un nettoyage encore plus brutal.

**Diagnostic** : si la page équipe ne démarre pas, un encadré orange apparaît au bout de 20 secondes (ou dès une erreur), avec les étapes de démarrage, les erreurs, le code reçu et la liste des scripts avec leur taille. Il suffit d'en copier le texte.

## v4.1 de transition (4 décembre 2026)

**INT/EXT et JOUR/NUIT tels qu'écrits** (`enrich`, 02-metier.js) : `s.ie` / `s.mo` viennent de la colonne EFFET du dépouillement. Le scénario ne sert que si la cellule ne dit rien ; la valeur est alors marquée « (scénario) » (`s.ieSrc` / `s.moSrc` = 'scen', `effLabel`). Si le dépouillement et le scénario disent deux choses différentes, `s.ecart` = `[{k: 'INT/EXT' | 'JOUR/NUIT', dep, scen}]` et l'outil le signale sans changer la valeur affichée : encadré « Écart avec le scénario » sur la page séquence, pastille ⚠ dans la colonne EFFET du tableau, dans les listes (`stripHTML`) et sur les lignes de la fiche décor, décompte dans le bandeau de la fiche, panneau « Écarts avec le scénario » en tête de Chiffres (`ecartBadge`, `ecartText`). Couleurs, filtre d'effet et « % extérieur » suivent donc le dépouillement. Avant la v4.1, le scénario remplaçait le dépouillement sans prévenir.

**Sauvegarder / Restaurer** (outil hors ligne seulement, `build_offline.py`, panneau dans Projet) : « Sauvegarder » télécharge `Depouillement-sauvegarde-AAAA-MM-JJ.json` = `{format: 'depouillement-deco-sauvegarde', v: 1, savedAt, app, docs, blobs}` : tous les documents locaux (meta/project, meta/current, versions/*) et les données de chaque version. Le code d'accès équipe n'y est pas. « Restaurer » vérifie le fichier, affiche un résumé, puis, après confirmation, ajoute les versions absentes (aucune n'est effacée ni dupliquée) et reprend la version actuelle et les informations du projet de la sauvegarde ; la version actuelle d'avant reste dans les versions enregistrées et peut être rétablie. La page vide d'un nouvel appareil renvoie vers Projet › Restaurer. Date de la dernière sauvegarde mémorisée dans localStorage (`…:lastbackup`).

**Reporté au jalon 1** : SheetJS reste en 0.18.5 (le site officiel cdn.sheetjs.com n'était pas joignable depuis l'environnement de développement, et le miroir npm n'est pas officiel).

## Mise à jour courante (rappel)

1. Outil hors ligne : « Mettre à jour », déposer le .numbers et/ou le PDF, Analyser, Enregistrer.
2. Projet : « Exporter pour l'équipe » (champ du code vide pour garder le même code).
3. Drive : clic droit sur `Depouillement-equipe.html`, Informations sur le fichier, Gérer les versions, Importer une nouvelle version.
4. Feuilles de service : déposer le PDF dans le dossier FDS. Rien d'autre à faire.

## Tests

**Tests automatiques (26/11/2026)** : `python3 tests/run_tests.py` (Python 3, Playwright pour Python avec Chromium). Le script construit les deux pages, importe le jeu de test inventé `tests/fixtures/` (dépouillement de série en 3 épisodes, un PDF par épisode avec des en-têtes de formats différents : classique, lieu avant INT/EXT, « 307GAND », « 311bis », numéro répété en fin de ligne), ouvre chaque onglet sur ordinateur et sur téléphone, contrôle les chiffres clés (`fixtures/attendu.json`), la lecture du PDF séquence par séquence, le filtre des décors, la fiche décor, la page séquence, l'onglet Écrans, la recherche, puis exporte la page équipe, la passe au nettoyage de Google (`google_strip.py`) et la rouvre. Code de sortie 1 si un test échoue. Depuis la v4.1, les tests vérifient aussi les écarts INT/EXT et JOUR/NUIT (le jeu de test en contient deux volontaires : séq. 202 et 302, et une cellule EFFET vide en 204), les mentions « estimé », et une sauvegarde faite dans un navigateur puis restaurée dans un autre au stockage vide (fichier étranger refusé, double restauration sans doublon). Variable d'environnement facultative `PW_CHROMIUM` : chemin d'un Chromium déjà installé, si celui de Playwright ne l'est pas. Pour recréer le jeu de test : `python3 tests/make_fixtures.py` (numbers-parser et reportlab ; dans un environnement virtuel si numbers-parser se plaint de la version de protobuf). Pour un nouveau format d'en-tête rencontré dans un vrai scénario : l'ajouter au jeu de test (sans contenu réel) avant de corriger le code.

**Jalon 1** : `run_tests.py` lance aussi `node tests/test_script.js` (script Google avec Sheet, Drive, cache et jetons simulés : rôles, refus, texte affiché tel quel, couleurs, empreinte, PDF hors du dossier refusé, lecture gardée par un administrateur seulement, ancienne lecture effacée, dossier indiqué dans PARAMETRES) et `python3 tests/test_web.py` (app web servie à une adresse simulée, Google et script simulés à partir de `sheet-test.json` et des PDF du jeu de test) : connexion par bouton et par redirection (nonce), lecture des PDF puis du CACHE par un lecteur, **texte de chaque vue identique à la v4** (tableau, décors, chiffres, écrans, questions, les 13 pages séquence), couleurs du Sheet, fiche décor lue dans DECORS, modification du Sheet visible au rechargement, copie de l'appareil affichée avant la réponse du script, script injoignable, jeton expiré, adresse retirée de UTILISATEURS (copie effacée), CUT-TO à sa place, règle des épisodes (FILM, NOMBRE D'EPISODES, séquence 150). Il teste aussi l'import du `.xlsx` dans l'outil hors ligne.

**Anciens scripts.** Les scripts de `tests/` sont ceux utilisés pendant le développement (Node + Playwright avec Chromium, plus `npm i xlsx@0.18.5 pdfjs-dist@3.11.174`). `t9-fds.js` simule le script Google (google.script.run) et teste FDS, fiches décors et conflits avec la FDS J18 (non incluse). Ils attendent un dépouillement réel en `../work/orig.numbers` (non inclus, données de production) et le faux scénario `tests/faux-scenario.pdf` (contenu inventé, généré par `tests/fakepdf.py`). Les chemins sont à adapter. Safari et Google Apps Script n'ont pas été testés automatiquement : ils ont été validés à la main le 3 novembre 2026.

## Questions laissées ouvertes

- Lignes sans numéro de séquence (ex. « CUT-TO ») : gardées à leur place depuis le jalon 1, mais toujours comptées comme des séquences. À décider : exclusion des chiffres ou non.
