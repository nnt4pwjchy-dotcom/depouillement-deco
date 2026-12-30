# Dépouillement déco : code source

Outil de consultation croisée scénario (PDF) + dépouillement déco. Depuis le jalon 1 : app web dont la source est un Google Sheet (voir ci-dessous). L'outil v4 (version de travail hors ligne et version équipe chiffrée servie par Google Apps Script) reste livré jusqu'à la bascule.

Archive mise à jour le 4 décembre 2026 (v5, dite « v4.1 de transition » dans la roadmap : INT/EXT et JOUR/NUIT tels qu'écrits avec alerte d'écart, durées et personnages marqués « estimé », Sauvegarder / Restaurer, stockage persistant ; voir « v4.1 » plus bas). 26 novembre 2026 (v1 : code découpé en fichiers, numéro de version, tests automatiques, page séquence, fiche décor, liste Décors et onglet Écrans d'après les maquettes). 25 novembre 2026 : série (épisodes, un PDF par épisode). 24 novembre 2026 : nouveau tableau avec DATE TOURNAGE, habillage B.R.I. Mise à jour précédente : 3 novembre 2026 (feuilles de service et fiches décors). Cette archive suffit pour reconstruire et faire évoluer l'outil : pour une évolution future (avec Claude ou un développeur), donner cette archive en entier.

## Version 26 (30 décembre 2026, script v26-1) : notifications confirmées par les appareils

Demandé par Corentin le 30/12/2026, après une notification jamais arrivée et restée sans explication : avant, un « accepté » d'Apple ou de Google comptait comme reçu. `src/app/` (v4) ne change pas.

- **Journal des envois** : onglet **ENVOIS** du dépouillement (créé au premier envoi). Une ligne par alerte et par appareil, ou par e-mail : date, personne, texte, réponse du serveur, heure de réception. Les 1500 dernières lignes.
- **Accusé de réception** : la notification porte un jeton au hasard ; `sw.js` l'affiche, puis renvoie ce jeton au script (`accuse`, seule action sans connexion : elle ne fait que noter une heure). « Reçue » veut dire affichée par l'appareil, pas lue.
- **E-mail de secours**, pour toutes les alertes : si **aucun** appareil de la personne n'a confirmé après 15 min (vérifié toutes les 5 min), le même contenu part par e-mail. Un seul appareil qui confirme suffit (décision de Corentin). Rien la nuit, ni si tout a été décidé entre-temps. Un appareil dont l'app n'a pas encore été ouverte en version 26 ne sait pas confirmer : il n'est pas attendu.
- **Notes de repérage** : une notification par note, au premier passage (5 min au plus). Les autres alertes restent groupées. `Urgency: high` pour « À valider » et les notes.
- **Pastille** : nombre d'alertes depuis la dernière ouverture, sur l'icône (iPhone : app sur l'écran d'accueil ; Android : un point). Effacée à l'ouverture de l'app.
- **« Dernières alertes »** (Projet, `#alertes`) : les 30 dernières de chacun, avec ce que chaque appareil a répondu.
- **« Mes notifications »** : dernière réception de chaque appareil, avertissement si un envoi n'est pas confirmé ou est refusé ; l'essai dit « envoyée et reçue ».
- **Changement de compte** : au retour sur un compte qui avait activé les notifications sur cet appareil, elles se réactivent, et l'ancienne inscription du même appareil est effacée. L'appareil garde pour cela une empreinte du compte, pas l'adresse. « Désactiver » reste définitif.
- Propriétés du script : `RX_` (jetons, 13 h), `SU_` (envois à surveiller), `EE_`/`ER_` (dernier envoi, dernière réception d'un appareil), `NB_` (nombre de la pastille).
- **Publier le script d'abord, puis l'app**, puis ouvrir l'app une fois sur chaque appareil. L'autre ordre marche aussi.
- Code : `src/web/version26.css` (nouveau), `notifs.js`, `sw.js`. Tests : `tests/test_version26.js`, scénarios `notifications_suivies` et `service_worker_reel` (le vrai service worker, dans Chromium).
- Pas testé : accusé de réception et pastille sur un vrai iPhone, Safari, Android, Google en ligne.

## Version 25 (26 décembre 2026, script v25-1) : e-mails refaits, chef déco, notifications, onglet Questions masqué

Demandé par Corentin le 26/12/2026 (analyse des mails, textes ajustés par lui dans un canevas, puis sa liste). `src/app/` (v4) ne change pas. Essayé dans un faux Google et dans Chromium seulement.

E-mails (`script/Code.gs`) :
- **Qui reçoit quoi** : les administrateurs reçoivent toujours « À valider » et les demandes d'accès. Une case **« Chef déco »** (Projet › Personnes, colonne CHEF DECO d'UTILISATEURS) donne les mêmes mails sans le droit de décider, et sans les demandes d'accès. Alertes au choix : toutes les nouveautés, ce qui me concerne (décors suivis), aucune. Au départ : « toutes » pour un administrateur, « ce qui me concerne » pour un contributeur, récap de 7 h pour tout le monde. Un réglage déjà enregistré ne change pas.
- **Alertes** 10 à 30 min après un changement, groupées par décor. **Récap** seulement s'il y a du nouveau. Plus de mail « proposition validée » ni de mail de remarque ; un mail court pour un refus et pour un accès refusé.
- **Près de 100 destinataires par jour** : « À valider », accès et récap passent d'abord ; les alertes attendent le récap.
- Défauts corrigés : alerte limitée aux 6 plus anciennes nouveautés ; décor suivi jamais reconnu dans une fiche « LIEU - DÉCOR » ; proposition corrigée annoncée comme simplement validée ; « à valider » envoyé aux contributeurs ou après décision ; alertes perdues quand la limite est atteinte.

Notifications (Web Push, sans service ni compte à créer) :
- Clés P-256 fabriquées par le script et gardées dans ses propriétés ; message chiffré (aes128gcm) et signé (VAPID) en JavaScript pur, envoyé avec `UrlFetchApp`. Si l'envoi avec texte est refusé, la notification part sans texte.
- À valider, changement d'un décor suivi, réponse, refus. Une par décor, 10 min après le dernier changement, rien de 21 h à 7 h. Qui a une notification active ne reçoit pas le mail correspondant ; récap, invitation et accès restent des mails.
- Projet › « Mes notifications » : visible du propriétaire seul tant que « Ouvrir les notifications à l'équipe » n'est pas coché. Sur iPhone, l'app doit être sur l'écran d'accueil.
- `NOTIFICATIONS = false` dans `src/web/notifs.js`, puis un build, retire tout ce qui les concerne de l'app : chacun garde les mails.

App :
- **À valider** : l'information d'abord, avec sa colonne au-dessus et l'ancien texte dessous, puis le décor, puis la personne et la séquence. « Commentaire » et « Motif » retirés partout.
- **Onglet Questions masqué** au départ ; « Afficher l'onglet Questions » dans Projet (administrateurs, même choix pour tous, PARAMETRES › ONGLET QUESTIONS). Filtre « Questions ouvertes » dans Dépouillement ; `#questions` y mène quand l'onglet est masqué.
- **Tournage** : un numéro du PDT relié à une séquence qui n'existe plus revient dans « À vérifier » (avant : le bandeau le comptait, l'écran disait « Tout est relié »). Le bandeau nomme les numéros.
- **« Nouvelle version disponible »** : `docs/version.json`, écrit au build, lu après l'affichage, au retour sur l'app (5 min au moins entre deux lectures) et toutes les 30 min. Rien ne se recharge sans clic ; un texte en cours est gardé.

- **Publier le script d'abord, puis l'app.** L'autre ordre marche aussi : app v24 avec script v25-1, app v25 avec script v24-2. Avec l'ancien script, les nouveautés ne s'affichent pas et Projet › À vérifier le dit. Avec l'ancienne app et le nouveau script, le bouton « Commenter » n'apparaît plus.
- Code : `src/web/notifs.js` et `version25.css` (nouveaux), `sw.js`. Tests ajoutés : `tests/test_version25.js`, scénarios `notifications`, `notification_affichee`, `chef_et_reglages`, `onglet_questions_masque`, `numeros_perdus`, `nouvelle_version` de `tests/test_banc.py`.
- Pas testé : vraies boîtes mail, vrai iPhone ou Android, Google en ligne, Safari.

## Version 24 (24 décembre 2026, script v24-2) : audit d'ergonomie et cinq défauts du code

Audit de la version 23 : points 1 à 11 validés par Corentin le 24/12/2026 (le 12, titre du tableau sur ordinateur, est refusé). Cinq défauts trouvés à la relecture du code, corrigés dans la même version. La version 23 n'avait pas été publiée : une seule PR et un seul script pour les deux. `src/app/` (v4) ne change pas.

Ergonomie :
- **Décors, « Par épisode »** : chaque épisode ne compte et ne montre plus que ses propres séquences. Épisodes d'un décor écrits « ép. 1, 2 » au lieu de cases qui ressemblaient à des boutons. Au téléphone, « Filtres » passe à côté du champ : le premier décor remonte d'environ 200 px.
- **Recherche** : les pages des décors trouvés, avant les séquences.
- **Questions** : « ＋ Question » dans l'onglet (la séquence tapée est vérifiée, son décor affiché). « Répondre » sur les questions écrites dans une colonne QUESTIONS du dépouillement : la réponse est une ligne de l'onglet QUESTIONS, dont la nouvelle colonne COLONNE nomme la colonne d'origine. La case du dépouillement ne change jamais. Une réponse par case ; si le texte de la case change, la réponse reste affichée comme une question à part. Un contributeur propose, un administrateur valide.
- **Page séquence, téléphone** : le numéro et le décor restent visibles sous les onglets ; appuyer sur un texte ouvre « Modifier » sur ce champ (le crayon reste).
- **Couleur d'un numéro** : partout INT/EXT et JOUR/NUIT, avec une légende (avant, la couleur de la case DECOR dans Tournage, la FDS et le bandeau).
- **Prénoms** (colonne NOM d'UTILISATEURS) dans les demandes et l'Historique ; l'adresse seulement s'il n'y a pas de prénom.
- **Téléphone** : « retour » ferme le menu Drive et reste sur la page ; versions du scénario et du PDT en haut de Projet.

Défauts corrigés :
1. **App fermée avant la réponse de Google** : chaque texte envoyé (cases, questions, réponses, fiche décor, remarque, séquence ajoutée) est gardé sur l'appareil avec sa clé (`envoi`, localStorage `envoi:`) et repart à l'ouverture suivante, pour le même compte. La clé empêche d'écrire deux fois. Au-delà de 5 h 30 (le script oublie les clés au bout de 6 h) rien ne part tout seul : le texte est remontré. Un texte pas encore confirmé n'entre plus dans la copie de l'appareil (`garderCopie`).
2. **Envoi refusé pendant une autre saisie** : la fenêtre ouverte n'est plus remplacée ; un message le dit et le texte refusé se rouvre ensuite (`mettreEnAttente`, `ouvrirAttente`).
3. **Page rechargée pendant une saisie** (Modifier, question, réponse, crayon) : le texte est gardé à chaque frappe (`saisies:`) et la fenêtre revient. Les deux gardes s'effacent à la déconnexion.
4. **Sheet modifié à la main pendant un import** : titres et numéros de séquence relus avant chaque paquet (`depBouge_`). Si une ligne ou une colonne a bougé, l'import s'arrête, le dit, et se reprend. Il reste une fraction de seconde entre la relecture et l'écriture : l'écran demande donc de ne pas toucher au Sheet pendant l'import.
5. **Tableau de consultation en échec** : nouvel essai après 30 min, puis 1 h, 2 h… (6 h au plus), noté avant de commencer, au lieu de toutes les 5 minutes. « Mettre à jour » essaie tout de suite.

Ménage des vieilles sauvegardes (`menageVersions_`, script v24-2, demandé par Corentin le 24/12/2026 au soir) :
- Une fois par semaine, dans le déclencheur de 3 h déjà en place, après la photo de la nuit (si elle échoue, pas de ménage). Tout est gardé 30 jours ; au-delà, la dernière photo et la dernière copie complète de chaque mois. Les 8 dernières copies complètes restent de toute façon.
- Mise à la corbeille de Drive seulement (Google la vide au bout de 30 jours). 40 fichiers par nuit au plus, la suite la nuit d'après.
- Seulement les fichiers du dossier VERSIONS qui ont exactement le nom et le type donnés par le script et appartiennent à son compte.
- Une sauvegarde citée dans le JOURNAL n'est jamais rangée, même ancienne : elle sert à annuler un import, une reprise de couleurs ou un PDT. Les PDT d'avant (`pdt-…`) sont tous dans ce cas, ils restent donc tous.
- Noté dans l'Historique avec le nom des fichiers. Rien n'est effacé du JOURNAL.

- **App et script se publient dans n'importe quel ordre** : app v24 avec script v20-1, app v22 avec script v24. Avec l'ancien script, « Répondre » sur les questions du tableau et les prénoms n'apparaissent pas, et Projet › À vérifier le dit.
- Tests ajoutés : `tests/test_version24.js`, scénarios `envoi_repris`, `fenetre_occupee`, `saisie_rechargee`, `audit_telephone`, `reponse_colonne` de `tests/test_banc.py`. `BANC_SCRIPT=chemin/Code.gs` lance le banc avec un autre script ; `test_banc.py nom…` ne lance que ces essais, `1/2` une moitié.
- Pas testé : Safari, vrai iPhone, vraies données, Google en ligne.

## Version 23 (24 décembre 2026, script v23-1) : notes de repérage, dossiers de l'équipe, tableau de consultation

Demandé par Corentin le 24/12/2026 (points 32, 33 et 35 de sa liste, maquette validée le même jour). `src/app/` (v4) ne change pas. Rien n'est deviné : l'app ne découpe pas une note, ne propose ni passage, ni colonne.

- **« ＋ Note »** (onglet Décors et page d'un décor) : une note, des photos, ou les deux. Visible des personnes dont la case « Repérage » est cochée (Projet › Personnes, colonne REPERAGE d'UTILISATEURS) et des administrateurs ; le script refuse les autres (droit `reperer`). Le brouillon et les photos restent sur l'appareil (IndexedDB) jusqu'à l'envoi. La note part d'abord, puis les photos une par une ; après une coupure, « Reprendre l'envoi » continue sans rien envoyer deux fois (clé de la note, clé de chaque photo).
- **Photos** : JPEG, PNG ou HEIC (reconnus à leurs premiers octets), 15 Mo et 60 par envoi au plus, dans le dossier choisi page Projet, sous « date - décor - nom d'origine ».
- **« À ranger · N »** (administrateurs, `#aranger`) : absent quand il n'y a plus rien. On sélectionne un passage, on le reformule au besoin, on choisit décors et sous-décors, la colonne et les séquences (cochées d'avance), ou « Pas dans le tableau ». Le texte s'ajoute à la suite de chaque case. Une case changée entre-temps : rien n'est écrit, c'est dit.
- **Encadré vert « Intentions déco »** en haut de la page d'un décor, pour toute l'équipe. « Dans le tableau » ne cite que les séquences dont la case contient vraiment ce texte.
- **Annuler** : dans le message, sur la page du décor, dans la note, ou dans l'Historique. Retiré des pages et des cases ; une case réécrite à la main n'est pas touchée, elle est signalée. Pas de correction d'un texte déjà rangé : retirer, puis ranger à nouveau.
- **Après « Remplacer tout le dépouillement »** : si des cases ont perdu leur intention, l'app propose de la remettre. Un décor renommé : son intention est à rattacher, dans « À ranger ».
- **Page Projet, « Dossiers de l'équipe »** (administrateurs) : dossier racine (PARAMETRES › DOSSIER PROJET), dossier des photos (propriété `PHOTOS_REPERAGE`), vérifiés avant d'être enregistrés. Un lien ne donne aucun droit Google.
- **Tableau de consultation** : un second Google Sheet avec le dépouillement seul, ses couleurs et ses largeurs. Créé dans « Mon Drive » du propriétaire et partagé en lecture, une par une, avec les personnes d'UTILISATEURS : dans le dossier de l'équipe il hériterait de ses droits de modification. Le dossier de l'équipe n'en reçoit qu'un raccourci. Recopié par le déclencheur de 5 minutes déjà en place (`envoyerAlertes`), seulement si le dépouillement a changé.
- **Script** : onglets REPERAGES et INTENTIONS, créés au premier usage ; actions `envoyerNote`, `envoyerPhotoReperage`, `rangerPassage`, `laisserDeCote`, `terminerNote`, `retirerIntention`, `remettreIntentions`, `rattacherIntention`, `reglerDossiers`, `creerConsultation`, `majConsultation`.
- **App et script se publient dans n'importe quel ordre** : l'app v22 marche avec le script v23-1, et l'app v23 avec le script v20-1 (tous les parcours d'avant, dans les deux sens). Tant que l'ancien script est en place, les nouveautés ne s'affichent pas et Projet › À vérifier le dit.
- Code : `src/web/reperage.js` et `reperage.css` (nouveaux). Tests ajoutés : `tests/test_reperage.js`, scénarios `dossiers_equipe`, `notes_reperage` et `reperage_telephone` de `tests/test_banc.py`.

Gestes : publier le script (coller, `testerDepuisEditeur`, Nouvelle version), fusionner la PR, puis régler les dossiers dans la page Projet et cocher « Repérage ». `installerAutomatismes` n'est pas à relancer.

## Version 22 (24 décembre 2026, script inchangé) : ranger et filtrer par ville de tournage

Demandé par Corentin le 24/12/2026 : ranger les décors par lieu de l'histoire ou par lieu réel. La ville est celle que le PDT écrit pour la séquence (`villesTournage` dans tournage.js), telle quelle : « LYON » et « LYON ? » font deux villes, seules les majuscules ne comptent pas. Sans PDT, ou s'il n'écrit aucune ville, rien ne change à l'écran. Ni `script/Code.gs` ni `src/app/` (v4) ne changent.

- **Décors, trois vues** : « Par lieu scénario » (la colonne LIEU ; c'est l'ancienne « Par lieu »), « Par lieu tournage » et « Par épisode ». La vue choisie est gardée sur l'appareil ; « précédent » et « suivant » d'une fiche décor suivent son ordre.
- **« Par lieu tournage »** : un décor tourné dans deux villes est dans les deux, avec les séquences de chacune ; celles dont le PDT n'écrit pas la ville sont à la fin, sous « Ville non renseignée ». Chaque ligne rappelle le lieu du scénario. Un numéro à vérifier (version 19) garde son « ? » : sa ville est peut-être celle d'une autre séquence.
- **Dépouillement** : menu « Ville de tournage » entre le lieu et le décor. Il ne propose que les villes de la région et du lieu choisis, et limite à son tour le menu des décors. La ville choisie reste écrite dans un épisode qui n'y tourne pas.
- **Corrigé en chemin** : au téléphone, la feuille « Filtres » du tableau continuait dans une deuxième colonne hors de l'écran, avec son bouton « Voir les séquences » ; elle défile maintenant sur une seule. Un nombre de « Par épisode » menait à une liste vide si le tableau était filtré sur un autre lieu.
- Code : `src/web/decors.js` (nouveau) remplace `viewDecors` et `decorOrder` de la v4, plus simple à relire que les remplacements qui s'y étaient accumulés dans `build_web.py`. Test ajouté : scénario `villes_tournage` de `tests/test_banc.py`.

Geste : fusionner la PR. Pas de script à republier.

## Version 21 (24 décembre 2026, script inchangé) : connexion et demande d'accès en trois écrans

Demandé par Corentin le 24/12/2026 : la page où une personne sans accès le demande prêtait à confusion. Le bouton de connexion, un message rouge et la demande s'y affichaient ensemble, même une fois la demande partie. Maquette validée par lui le même jour. Ni `script/Code.gs` ni `src/app/` (v4) ne changent.

- **Connexion** : le bouton Google, rien d'autre. Un message n'y apparaît que s'il y a quelque chose à dire (connexion annulée ou expirée, déconnexion).
- **« Tu n'as pas encore accès »** : l'adresse utilisée, un message facultatif et « Demander l'accès ». « Utiliser un autre compte Google » ouvre directement le choix du compte.
- **« Demande envoyée »** : la date, l'adresse et ce qui va se passer. Le même écran revient si la personne se reconnecte avant la réponse.
- **Cas particuliers** : envoi raté, le message tapé reste et on recommence ; réponse de Google perdue, la demande n'est pas écrite deux fois ; personne ajoutée par un administrateur pendant qu'elle est sur cet écran, « Demander l'accès » la fait entrer (avant : « Action inconnue ») ; personne retirée de la liste qui rouvre l'app sur la page Projet, le même écran (avant : la demande n'était pas proposée) ; connexion expirée, retour au premier écran ; onglet quitté puis retrouvé, l'écran et le texte tapé ne bougent pas ; petit téléphone couché, la carte défile.
- **Clavier et lecteur d'écran** : à chaque écran, la place est donnée au titre, qui est donc lu ; sur l'écran de connexion, au bouton.
- Code : `ECRANS`, `showLogin` et `envoyerDemande` dans `src/web/web.js`, règles `.lock` dans `src/web/web.css`. Test ajouté : scénario `demande_acces` de `tests/test_banc.py`.

Geste : fusionner la PR. Pas de script à republier.

## Version 20 (24 décembre 2026, script v20-1) : les couleurs d'un tableau importé

Correctif demandé par Corentin le 24/12/2026, le jour où il transmet l'app aux équipes : l'import d'un tableau ne reprenait que les textes, les couleurs de fond des cases étaient perdues. Avec lui, deux défauts trouvés en chemin. `src/app/` (v4) n'est pas touché.

- **Lecture** (`src/couleurs.js`) : SheetJS laisse de côté une partie des couleurs, celles d'un fichier exporté de Numbers entre autres (palette propre au fichier). Elles sont lues directement dans les fichiers du classeur .xlsx : palette du fichier, couleurs du thème et leurs nuances, couleur d'une ligne ou d'une colonne entière. Blanc = aucune couleur, comme dans le Sheet. Pour un Google Sheet du Drive, c'est le script qui les donne (`fonds_`).
- **« Remplacer tout le dépouillement »** : case « Reprendre les couleurs du tableau », cochée d'avance. Décochée, chaque séquence garde ses couleurs, comme en version 19.
- **« Reprendre seulement les couleurs »** (administrateur, troisième choix de l'aperçu ; proposé aussi après un import case par case et pour un Excel téléchargé depuis l'app) : aucun texte n'est écrit. Les séquences sont reliées comme pour un remplacement (`src/remplacer.js`), l'aperçu compte les cases qui prennent, changent ou perdent une couleur. Le tableau fait foi : une case qui n'y a pas de couleur perd la sienne ; un titre sans couleur garde la sienne ; une colonne ou une séquence absente du tableau n'est pas touchée. C'est ainsi qu'un dépouillement importé avant la version 20 retrouve ses couleurs, sans rien perdre de ce qui a été fait depuis.
- **Script** : `reprendreCouleurs_` prend la photo d'avant (VERSIONS), écrit une seule ligne au JOURNAL (« couleurs reprises »), puis les fonds par blocs de colonnes voisines (`colorer_`). `annulerCouleurs_` remet la couleur d'avant de chaque case changée, sauf si elle a été recolorée depuis, même si la séquence a changé de place ou de numéro, même si Google a coupé l'écriture en route.
- **Pas repris, et dit à l'écran** : les couleurs posées par une règle (mise en forme conditionnelle), et celles d'un fichier .xls, .ods ou .csv. La couleur des textes, le gras et les bordures ne sont pas lus.
- **Fichier choisi pendant que l'écran se redessine** (relecture automatique) : il était perdu sans rien dire ; il passe maintenant au champ qui a remplacé l'ancien (tableaux, FDS, PDT).
- **« Rafraîchir » de la page Projet** : ouverte pendant une relecture qui ne trouvait rien de nouveau, la page gardait ce bouton grisé (depuis la version 13).
- Le script v20-1 marche avec l'app v19 (ses 206 parcours) : il se publie en premier. L'app v20 avec le script v19-1 le signale dans Projet, ferme le choix des couleurs et n'écrit rien de travers. Retour à la version 19 possible ; une reprise de couleurs ne s'annule que depuis la 20.
- Tests ajoutés : `tests/test_couleurs.js`, scénarios `couleurs`, `couleurs_import` et `couleurs_ailleurs` de `tests/test_banc.py`.

Gestes : coller `script/Code.gs` (CLIENT_ID rempli), lancer `testerDepuisEditeur` ; Déployer › Gérer les déploiements › Nouvelle version ; PUIS fusionner la PR. `installerAutomatismes` n'est pas à relancer, aucune nouvelle autorisation.

## Version 19 (24 décembre 2026, script v19-1) : remplacer tout le dépouillement, numéros décalés, fiches décor en cartes

Liste de Corentin close par son go final le 23/12/2026 (points 17 à 28 ; maquette validée pour les fiches décor). `src/app/` (v4) n'est pas touché : remplacements exacts dans `build_web.py` (blocs « version 19 »), écrans dans `src/web/`.

- **PDT, épisode 1** (`sansCent`, `epUnDuPdt` dans tournage.js) : un PDT qui numérote l'épisode 1 en 101, 102… est relié à 1, 2… du dépouillement, à l'affichage seulement. Si le PDT écrit les deux (« 10 » et « 110 »), rien n'est relié d'office.
- **« Remplacer tout le dépouillement »** à l'import (administrateur) : `src/remplacer.js` rapproche l'ancien et le nouveau tableau (mêmes numéros, sinon mêmes mots : `src/numeros.js`), l'aperçu montre séquences nouvelles, disparues, renumérotées, et les cases écrites à la main que le tableau changerait (`ecritDansApp` dans le script) ; chacune se garde ou non. `remplacerDepouillement_` : photo d'avant dans VERSIONS, une seule ligne au JOURNAL (action « dépouillement remplacé », avec la photo et les paires de numéros), lignes gardées déplacées telles quelles (couleurs, notes, gras), textes relus et vérifiés. Questions, propositions et liens du PDT suivent leur séquence ; ceux d'une séquence disparue deviennent « 307 (retirée) ». Annulation en un clic (`annulerRemplacement_`), même si Google a coupé l'écriture ; si le dépouillement a changé depuis, ce qui serait perdu est listé avant. Un import plus ancien que le remplacement est « remplacé » : il ne s'annule plus seul.
- **Autour de l'import** : un fichier téléchargé depuis l'app puis modifié est comparé à la version téléchargée, comme avant ; un administrateur peut aussi le mettre à la place de tout le dépouillement (`IMP.telecharge` : ses titres sont ceux du dépouillement, les colonnes gardées pour le membre ne sont ni lues ni changées). Les colonnes reliées la dernière fois sont reprises dès l'ouverture du tableau suivant (depuis la version 14, elles ne l'étaient pas quand les titres étaient sur la première ligne) ; une colonne que le dépouillement n'a pas et qui est laissée de côté n'est plus gardée comme un choix.
- **Numéros décalés** (`src/web/decales.js`, `numeros.js`) : à chaque lecture, dépouillement et scénario (PDT pour un épisode sans scénario) sont comparés par leurs mots, épisode par épisode. Une séquence dont le numéro mène ailleurs porte « numéro à vérifier » ; ses dates tirées du PDT ou d'une FDS sont « à vérifier » partout, sauf un lien fait à la main ou la colonne DATE TOURNAGE ; ses cases vides ne sont plus remplies par la scène du scénario. Écran `#numeros` (Projet › À vérifier) : nouveaux numéros proposés (`NUMEROS.proposer`), rien de coché d'avance, validés ligne par ligne ; `renumeroter_` écrit tout ou rien, une seule ligne au JOURNAL, annulable. Annoncé aussi à l'import d'un tableau et à la relecture d'un PDT.
- **Numéros de version tapés** (`noterVersions_`) : clic sur un encadré du haut, administrateur. Scénario : propriété du script VERSIONS_SCENARIOS, par PDF (un PDF remplacé repart de son nom) ; PDT : colonne VERSION ; dépouillement : PARAMETRES › VERSION DEPOUILLEMENT.
- **Écart avec le scénario** : bouton « Mettre INT », « Mettre NUIT »… sur la page séquence, dans le tableau et dans Chiffres (`effetAvec`) : seul le mot en cause de la case EFFET change. Contributeur : une proposition.
- **Dépouillement** : Écrans et animations, Excel et Modifier à côté du titre, qui reste en vue (`.vtfixe`) ; tableau sur toute la largeur de l'écran ; un clic sur une case ouvre sa modification, le numéro (ou sa flèche) ouvre la séquence ; au retour, la page est reprise où elle en était (`W.reprendre`).
- **Décors** : deux vues (par lieu, par épisode), « Tout déplier » et pages estimées retirés. Fiche décor (`src/web/fiche.js`, `fiche.css`) : cartes repliables avec le début de ce qui est écrit, sous-décor choisi pour toute la page.
- **Page séquence** : la ligne Tournage entière est dans un encadré bleu. **Propositions** : « avant → proposé », Valider, Corriger, Refuser ; commentaire à la demande.
- Le script v19-1 marche avec l'app v18 (76 parcours) : il se publie en premier. L'app v19 avec le script v18-1 le signale dans Projet et n'écrit rien de travers. Retour en arrière possible : l'app v18 et le script v18-1 relisent un Sheet qui a servi avec la version 19 ; un remplacement ou une renumérotation ne s'annule que depuis la 19, à faire avant de revenir.
- Tests ajoutés : `tests/test_numeros.js` (remplacement, coupures de Google à chaque moment, renumérotation), scénarios de `tests/test_banc.py`.

Gestes : coller `script/Code.gs` (CLIENT_ID rempli), lancer `testerDepuisEditeur` ; Déployer › Gérer les déploiements › Nouvelle version ; PUIS fusionner la PR. `installerAutomatismes` n'est pas à relancer, aucune nouvelle autorisation.

## Version 18 (22 décembre 2026, script v18-1) : plan de travail et onglet Tournage, import, historique, lisibilité

Contenu décidé par Corentin le 22/12/2026 : l'audit de la version 17 (29 points, tous sauf le 11), la revue de lisibilité (14 points), le croisement avec le plan de travail (PDT), les versions en haut de l'app, les colonnes créées à l'import et la barre du téléphone avec un nom sous chaque icône (maquettes validées). `src/app/` (v4) n'est pas touché : les fonctions remplacées sont dans `src/web/ecrans.js` et `src/web/tournage.js`, le reste est en remplacements exacts dans `build_web.py` (bloc « version 18 »).

- **Plan de travail (PDT)** : un administrateur dépose le PDF (ou le range dans le dossier PDT à côté du Sheet, ou PARAMETRES › DOSSIER PDT). L'app le lit (`src/pdt.js`), montre ce qui est à vérifier puis ce qui bouge ; rien ne change avant « Appliquer ». Les numéros absents du dépouillement se relient à la main, jamais par défaut. Le PDT appliqué est écrit dans l'onglet PDT (une ligne par séquence et par jour) ; celui d'avant est gardé dans VERSIONS et revient par « Annuler » dans l'Historique.
- **Onglet Tournage** (remplace FDS) : Par jour, Par décor, FDS (`src/web/tournage.js`). Un jour n'a qu'une source : la FDS, sinon le PDT, sinon la prévision écrite dans la dernière FDS, sinon la colonne DATE TOURNAGE. Un désaccord est affiché, jamais corrigé. Mêmes dates partout (tableau, page séquence, fiche décor, filtres).
- **Lecteurs de PDF** : numéros à lettres (« 4 B », « 311BIS », « 431ABC », « 12/13 »), ce qui n'est pas lu comme un numéro est montré. `LECTEUR` (fds.js, pdt.js) : l'augmenter à chaque évolution, les PDF déjà lus le sont à nouveau.
- **En-tête (ordinateur)** : titre, puis un encadré par document (Scénario, PDT, Dépouillement) avec sa version, et la dernière modification du Sheet. Version lue dans le nom du fichier, ou tapée au dépôt ; Dépouillement : PARAMETRES › VERSION DEPOUILLEMENT, notée à l'import d'un tableau. « V? » quand elle n'est écrite nulle part.
- **Import d'un tableau** : « Créer cette colonne » (administrateur, à la fin du dépouillement, titre tel quel ; retirée si l'import est annulé et qu'elle est vide). Une séquence ajoutée va à sa place d'après son numéro. Chaque paquet est noté dans le JOURNAL avant d'être écrit : un import coupé en route (Google arrête à 6 minutes) est visible, s'annule, ou se finit avec « Importer le reste ».
- **Historique** : toutes les écritures par pages de 300, tous les imports. Une écriture porte un identifiant (colonne ID du JOURNAL). Séquence supprimée, « Comparer » : colonnes retrouvées par leur titre.
- **Écritures** : une demande porte une clé (`cle`) ; si la réponse se perd, elle est renvoyée avec la même clé et n'est faite qu'une fois (`uneFois_`). Pannes dites en français avec « Réessayer », saisie gardée. Textes écrits tels quels dans le Sheet (`brut_`). Fiche décor : seuls les champs modifiés partent.
- **Projet › À vérifier** (administrateurs) : script pas à jour, numéros en double, textes dans une colonne sans titre, fiches décors et questions à rattacher après un changement de nom ou de numéro, scènes sans ligne.
- **Sauvegarde** : chaque semaine, copie complète du Sheet dans VERSIONS (les 8 dernières sont gardées), par le déclencheur de 3 h déjà installé.
- **Lisibilité et accessibilité** : texte de 12,5 px au moins, contrastes AA, champs à 16 px et cibles de 44 px au doigt, tout au clavier, fenêtres avec « Abandonner la saisie ? », place et focus gardés quand la page se redessine (`avantRendu`, `apresRendu`).
- Le script v18-1 marche avec les apps v16 (en ligne jusqu'ici) et v17 : il se publie en premier. L'app v18 avec un script plus ancien le signale dans Projet. Retour en arrière possible : l'app v16 et le script v15-1 relisent un Sheet qui a servi avec la version 18.

Gestes : coller `script/Code.gs` (CLIENT_ID rempli), lancer `testerDepuisEditeur` ; Déployer › Gérer les déploiements › Nouvelle version ; PUIS fusionner la PR. `installerAutomatismes` n'est pas à relancer.

## Version 17 (22 décembre 2026, script inchangé v15-1) : simplification

Maquettes annotées par Corentin le 22/12/2026 (menu, page séquence, page Projet). Tout est dans `build_web.py` (bloc « version 17 »), `web.js` et `web.css` ; `src/app/` (v4) n'est pas touché.
- **Menu : 5 onglets** sur ordinateur et téléphone : Dépouillement, Décors, Questions, FDS, Projet. La recherche est le champ du haut (l'onglet a disparu ; taper ouvre les résultats). « N propositions à valider » (`#tabProp`, administrateurs) n'apparaît que s'il y en a (ou quand l'écran est ouvert) ; sur téléphone : point rouge sur Projet et ligne en haut de Projet. Anciennes adresses gardées : `#ecrans` ouvre le tableau filtré, `#plus` ouvre Projet.
- **Écrans et animations = un filtre du tableau** (`#fEcr`, `S.ecrOn`) : lignes dont TELEPHONES ou ANIMATIONS est rempli, colonnes réduites, cellules recopiées telles quelles.
- **En-tête** : titre et « Lu le … » ; réalisation, nombre d'épisodes et de séquences dans l'infobulle de `#projSub`.
- **Page séquence** : contexte en haut de la carte (demande de Corentin), puis besoins déco, Modifier, questions, et repliés : champs vides, autres séquences du décor. Dates de tournage avec leur source (« Tableau », « FDS »). Flèches précédente / suivante dans le bandeau, aussi sur téléphone ; barre du bas de page retirée.
- **Page Projet** (`projetPage`) : liens Chiffres, Personnes, Historique ; cartes Informations et « Mon compte et mes e-mails » (récap et alertes en listes, `#emHeure` vide = pas de récap) ; « Réglages techniques » repliés (`#techCard` : source, scénarios, photos et comparaison, e-mails de l'équipe, appareil, version). Un scénario à vérifier se signale même replié.
- Téléphone : « Affichage compact » et le bouton Excel ne sont plus affichés (Excel reste sur ordinateur).

## Version 16 (21 décembre 2026, script inchangé v15-1) : du scénario vers le tableau

- **Page séquence : un passage du scénario va dans une case du tableau** (section « version 16 » de web.js). On sélectionne un passage du scénario ; sur ordinateur, clic droit (ou ctrl + clic) sur la sélection ; sur téléphone, bouton « ＋ Ajouter au tableau » sous la sélection. Un menu (volet en bas sur téléphone) liste les colonnes modifiables (`modCols`, sans DATE TOURNAGE ni numéro de séquence).
- Le texte sélectionné est ajouté tel quel (espaces du début et de la fin retirés) à la suite de la case, sur une nouvelle ligne ; l'app ne découpe ni n'interprète rien. Même circuit que le crayon (`proposer`, type cellule) : administrateur = écrit tout de suite et noté au journal (annulable dans l'Historique) ; contributeur = demande à valider.
- Clic droit sans sélection dans le scénario : menu habituel du navigateur. Safari sélectionne le mot sous la souris au clic droit : le menu ne s'ouvre que si la sélection existait avant le clic. Échap ou un clic ailleurs referme le menu.
- `window.__web.app.seq()` (build_web.py) : séquence affichée sur la page séquence.

## Version 15 (21 décembre 2026, script v15-1) : import rapide, épisodes des scénarios

- **Import d'un tableau et son annulation écrits par blocs** (`importerTableau_`, `annulerImport_`) : les séquences ajoutées sont placées dans la grille gardée en mémoire, puis insérées par blocs de lignes consécutives (`insertRowsAfter` + un `setValues` par bloc) ; les cases voisines d'une même ligne partent ensemble (`ecrireCases_`) ; le JOURNAL est écrit en une fois ; une seule attente de Google (`flush`) à la fin. Avant : une insertion, une écriture au journal, une attente et une relecture du dépouillement par séquence (358 s pour 189 séquences, Google coupe à 6 min). L'annulation retire les lignes de bas en haut par blocs (`deleteRows`). Garde-fou : au-delà de 4 min 30 (`TEMPS_IMPORT_MS`), ce qui reste n'est pas écrit et est signalé (relancer l'aperçu, ou « Annuler l'import » une seconde fois).
- **Épisode lu dans le nom du PDF** (`epDuNom` dans web.js : « EPISODE7 », « EP 2 », « Ep.08 », « ÉPISODE 1 ») : passe avant l'épisode déduit des numéros. Sans numéro d'épisode dans le nom, règle d'avant.
- **PDF numéroté à partir de 1 avec la règle des centaines** : si EPISODES = CENTAINES, que le nom donne l'ép. N ≥ 2 et que tous les numéros du PDF sont sous 100, la séquence « 1 » du PDF est reliée à N01 (`decaler`). Affiché dans Projet › Scénarios (« Numéros 1 à 75 du PDF = séquences 701 à 775 du dépouillement »).
- **EPISODES = COLONNE sans colonne ÉPISODE** : avertissement dans Projet › Scénarios (écrire CENTAINES si les numéros suivent les centaines).
- **Import : « Numéros du tableau »** (règle des centaines seulement) : tels quels par défaut, ou « Ép. N : 1, 2… = N01, N02… » pour le tableau d'un épisode qui repart à 1.

## Version 14 (21 décembre 2026, script v14-1) : import de tableaux, deux rôles, Drive, heure du récap, barre fixe, barre d'onglets en verre

Points 1 à 13 de la liste de Corentin (le 14, passe de simplification, viendra à part) :
- Deux rôles seulement : contributeur et administrateur (`ROLES`, `DROITS`). Le contributeur garde tout ce que faisait le lecteur. Une ligne « lecteur » restée dans UTILISATEURS = rôle illisible, sans accès (refus) ; `testerDepuisEditeur` la signale. À changer dans Personnes.
- E-mails : colonnes UTILISATEURS G « HEURE RECAP » (« 8 h » par défaut) et H « DECORS SUIVIS » (un décor par ligne), ajoutées si l'en-tête est vide. Le récap passe toutes les heures (`installerAutomatismes` : `everyHours(1)`, propriété `RECAP_HORAIRE`) et n'envoie qu'aux personnes dont c'est l'heure. Alertes « Seulement ce qui me concerne » = ses questions et propositions, plus tout ce qui touche un décor coché (décor de l'événement, sinon décor de la séquence). App : Projet › Mes e-mails (heure, « Mes décors » à cocher, liste lue dans la colonne DÉCOR).
- Drive : `dossiersDrive_` = le dossier du projet (PARAMETRES › DOSSIER PROJET, sinon le dossier qui contient le dépouillement) et ses sous-dossiers directs, triés, gardés 5 min ; envoyés dans `projet_` (`drive`). App : bouton « Drive ▾ » (menu déroulant) sur ordinateur, bouton rond et volet en bas sur téléphone ; un clic ouvre Drive dans le dossier (nouvel onglet). Pas de navigation dans les sous-dossiers.
- Barre fixe en haut (ordinateur) : recherche, crayon « Modifier » et Excel (vue Dépouillement), Drive ▾ (`majBarre()` dans web.js, appelée après chaque rendu : `render()` enveloppe `render0()`). Téléphone : crayon et Excel restent sur la ligne du titre.
- Téléphone : barre d'onglets en pilule de verre flottante (onglet actif élargi avec son nom, autres en icône), d'après la maquette validée.
- Excel rangé sous l'onglet Dépouillement (plus dans Projet ni Plus). Écran « Importer un tableau » : fichier de l'ordinateur (.xlsx, .xls, .csv, .ods, lu par SheetJS) ou lien Drive (`lireDrive` : Google Sheet lu par le script, onglet au choix ; Excel renvoyé en base64). Un fichier téléchargé depuis l'app (feuille APP_ORIGINE) suit toujours le réimport par propositions du jalon 4b.
- Administrateur : ligne des titres, « Tableau de » (membre), correspondance colonne par colonne faite à la main (pré-remplie seulement par la correspondance mémorisée du membre, onglet CORRESPONDANCES, ou par un titre identique), colonnes absentes du dépouillement signalées, aperçu (cases différentes, séquences nouvelles, identiques, vides), choix Garder l'actuel (par défaut) / Remplacer, Ajouter / Ignorer, jamais d'écrasement silencieux, une case vide n'efface rien, DATE TOURNAGE jamais écrite. `importerTableau` écrit, note chaque écriture au JOURNAL avec la colonne IMPORT (numéro I…), vérifie que chaque case contient toujours le texte de l'aperçu (sinon conflit, rien écrit).
- Contributeur : le tableau part tel quel (`envoyerTableau` : JSON dans le dossier IMPORTS, proposition « tableau à importer ») ; l'administrateur clique « Préparer l'import » dans Propositions (`tableauImport`), relie les colonnes, voit l'aperçu et importe ; la proposition passe validée.
- Annuler un import en un clic (`annulerImport`) : depuis le résultat de l'import ou l'Historique (section Imports) ; chaque écriture est défaite si la case n'a pas changé depuis, sinon signalée. Marche aussi pour un réimport Excel validé.

Gestes : coller `script/Code.gs` (CLIENT_ID rempli), lancer `installerAutomatismes` une fois (récap horaire), puis `testerDepuisEditeur` ; Déployer › Gérer les déploiements › Nouvelle version ; puis fusionner la PR. S'il reste une ligne « lecteur » dans UTILISATEURS, la passer en contributeur.

## Retours du 7 décembre 2026 (version 13, script retours4-1) : 36 retours de Corentin sur la version 12

Décidé avec Corentin le 7 décembre (réponses point par point avant de coder) :
- Connexion : un seul bouton Google (redirection, plus de bouton intégré GIS). Après un jeton Google accepté, le script renvoie `session` : un laissez-passer `S1.<données>.<signature>` (HMAC-SHA256, clé `SESSION_SECRET` créée toute seule dans les propriétés du script), valable 30 jours, gardé sur l'appareil. Une personne retirée de UTILISATEURS est refusée même avec un laissez-passer valide.
- Messages (mise à jour, erreurs, chargement) dans un encart fixe en bas à droite : la page ne saute plus. Plus de bandeau « N propositions à valider » : onglet « Propositions (N) » dans la barre, administrateurs seulement, titre en rouge.
- Tableau : un seul crayon à côté d'Excel (fenêtre « Modifier une cellule » : séquence puis colonne) ; « N / N séquences » et « Colonnes vides masquées » retirés (les colonnes vides restent masquées). Champ « Motif » retiré partout (crayon, Modifier, Excel).
- Page séquence : bouton Modifier juste au-dessus des questions, ouvre une fenêtre (tous les champs).
- Questions (option B) : les colonnes QUESTIONS MES / QUESTIONS DECO sont des questions au même niveau que l'onglet QUESTIONS (étiquette MES / DÉCO d'après le nom de la colonne, comptées ouvertes, répondues dans le dépouillement) ; elles ne sont plus dans les besoins déco.
- Décors : une colonne RÉGION ou LIEU vide compte comme absente ; régions et lieux en listes déroulantes avec « Tout déplier » sur la même ligne ; légende en bas.
- Chiffres : « Tous les épisodes · Calculés… » retiré ; plan de tournage : le jour même, sinon le prochain jour, les jours passés et à venir repliés.
- Propositions : « Décidées récemment » retirée (une proposition décidée reste affichée avec son résultat jusqu'au prochain « Rafraîchir ») ; Journal renommé Historique, atteint depuis Propositions, réservé aux administrateurs (droit `journal` retiré aux contributeurs, côté script aussi).
- « Relire » devient « Rafraîchir » (flèche). Textes retirés : Écrans « Lecture seule… », version (carte Version en bas de Projet), rafraîchissement, groupement des alertes, propriétaire dans Personnes, phrase date de tournage / réimport dans Excel, aide de Recherche. « Les trois rôles » devient « Rôles » avec les textes de Corentin.
- Excel : les cellules fusionnées du dépouillement sont reprises (le script envoie `dep.fusions` = « ligne:colonne:nbLignes:nbColonnes », base 0).
- Bulle de remarques retirée de l'app (elle reste dans l'outil v4).

Gestes : coller `script/Code.gs` (CLIENT_ID rempli), Déployer › Gérer les déploiements › Nouvelle version, puis fusionner la PR. Chacun se reconnecte une fois (bouton Google), puis reste connecté 30 jours.

## Jalon 4b (5 décembre 2026, version 11, script jalon4b-2) : Excel, crayon du tableau, saisie sans doublons, demandes d'accès, e-mails, fiches d'intervention

**La v4 reste l'outil standard des équipes** : le jalon 4b ne touche qu'à la nouvelle app (`docs/`, `src/web/`, `script/Code.gs`, `build/build_web.py`, plus `src/vendor/xlsx.full.min.js` copié dans `docs/vendor/`). `src/app/` n'est toujours modifié que par des remplacements exacts dans `build_web.py`.

- **Excel** (Plus › Excel, lien au-dessus du tableau). Télécharger : tout le monde, onglet DEPOUILLEMENT seul, avec ses couleurs, cellules au format texte ; une feuille cachée `APP_ORIGINE` garde la grille téléchargée (JSON découpé en morceaux de 30 000 caractères). Le fichier est écrit par l'app (zip stocké, sans bibliothèque). Réimporter : contributeurs et admins, lecture par SheetJS (chargé à la demande). Comparaison à la version téléchargée (sans feuille cachée : au Sheet actuel, avec un avertissement) ; clé = n° de séquence ; colonnes reconnues par leur titre (déplacée = reconnue, renommée ou ajoutée = ignorée avec message) ; DATE TOURNAGE ignorée. Chaque cellule changée, séquence ajoutée ou supprimée devient une proposition (même pour un admin), cases à cocher et motif ; un réimport = un seul envoi (`importer`). Propositions : import regroupé, colonnes TÉLÉCHARGÉE / IMPORTÉE / ACTUELLE DANS LE SHEET, « Tout valider (sauf conflits) » et « Tout refuser » avec confirmation (`deciderLot`, par paquets de 40).
- **Crayon du tableau** : un par séquence ; « Demander une modification » (contributeur, proposition) ou « Modifier une cellule » (admin, écrit tout de suite) ; pas pour les lecteurs ; on reste sur le tableau.
- **Saisie sans doublons** : suggestions (valeurs déjà écrites) et alerte « nom proche » ou « même nom écrit autrement » sur DÉCOR, SOUS-DÉCOR, EFFET, LIEU, RÉGION (rien n'est corrigé) ; espaces nettoyés dans toutes les saisies.
- **Demande d'accès** depuis l'écran de refus (message facultatif, onglet DEMANDES, une demande en attente par adresse, au plus 20 par jour en tout), e-mail aux admins (selon leur choix « Mes e-mails »). Personnes : bloc « Demandes d'accès » avec rôle, prénom, Accepter (ajout + e-mail d'invitation) ou Refuser.
- **E-mails** : récap du matin, alertes groupées (envoi 10 min après la dernière nouveauté, au plus tard 30 min après la première ; déclencheur toutes les 5 min ; listes limitées à 6 lignes + « et N autres » ; rien si rien), invitation. Expéditeur « Dépouillement {PROJET} », tutoiement, liens directs (PARAMETRES › ADRESSE APP). Panneau **« Mes e-mails »** (onglet Projet) : récap oui/non ; alertes Toutes / Seulement ce qui me concerne / Aucune ; colonnes RECAP et ALERTES de UTILISATEURS (vide = défaut du rôle : admin récap + Toutes, contributeur Me concerne, lecteur rien). Quota Gmail vérifié avant chaque envoi, e-mails perdus comptés. La ligne ALERTE A CHAQUE PROPOSITION n'est plus utilisée.
- **Fiche d'intervention** : sur la fiche décor, PDF nommé « LIEU - DÉCOR.pdf » dans le dossier FICHES INTERVENTION à côté du Sheet (ou PARAMETRES › DOSSIER FICHES INTERVENTION) ; majuscules, accents et espaces tolérés ; ouvert par le script (`ficheInterventionPdf`).
- **Plus aucune estimation** (tableau, Décors, page séquence, fiche décor, Chiffres, Recherche). **Questions** : seules celles de l'onglet QUESTIONS sont comptées ; les colonnes QUESTIONS du tableau restent visibles « telles qu'écrites (non comptées) ». **Fiches décors** : la dernière écriture l'emporte (plus de conflit). **Journal** : un admin annule un champ de fiche décor, une réponse ou une question posée. **Validation** : plus de champ « Raison ». Dates avec l'année dans les e-mails et le journal.

Gestes de Corentin : coller `script/Code.gs`, lancer `testerDepuisEditeur` (quota, ADRESSE APP, dossier des fiches, demandes en attente), relancer `installerAutomatismes` (déclencheur des alertes toutes les 5 min), remplir PARAMETRES › ADRESSE APP, supprimer la ligne ALERTE A CHAQUE PROPOSITION, créer le dossier FICHES INTERVENTION, Nouvelle version du déploiement, PUIS fusionner la PR. Tests : `tests/test_script.js` (section « jalon 4b ») et `tests/test_web.py` (section 4b, fichier Excel relu par openpyxl).

Réponses de Corentin (5 décembre 2026, version 12) : région jamais déduite (affichée telle qu'écrite) ; journal limité aux 300 dernières lignes (suffisant) ; **ajout et suppression de séquence, informations du projet annulables depuis le journal** (une séquence ajoutée est retirée si elle n'a pas changé ; une séquence supprimée revient sous sa voisine d'avant, avec ses textes et ses couleurs, gardés dans la colonne DONNEES du JOURNAL, et seulement si son numéro n'a pas été réutilisé ; chaque ligne des informations reprend son texte d'avant) ; **« Sheet » remplacé par « dépouillement »** dans tous les textes de l'app, des e-mails et des messages du script (les messages de l'éditeur Apps Script gardent « Sheet ») ; colonne QUESTIONS JACKY renommée QUESTIONS DECO dans le Sheet (geste de Corentin ; l'app reconnaît toute colonne dont le titre contient QUESTION, rien à changer dans le code) ; les demandes d'accès respectent le choix « Aucune » des admins.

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
| `src/web/tournage.js`, `tournage.css`, `ecrans.js` | Onglet Tournage (dates, FDS, PDT) et écrans de la v4 refaits pour l'app web (version 18). Placés par `build_web.py` dans le même script que `src/app/js`. |
| `src/web/fiche.js`, `fiche.css` | Fiche décor en cartes repliables (version 19). Placée comme `tournage.js`. |
| `src/web/decales.js`, `decales.css` | Numéros décalés : comparaison avec le scénario ou le PDT, « numéro à vérifier », écran des nouveaux numéros (version 19). Placé comme `tournage.js`. |
| `src/web/decors.js` | Onglet Décors : par lieu scénario, par lieu tournage, par épisode (version 22). Placé comme `tournage.js`. |
| `script/Code.gs` | Script Apps Script du Sheet (jalon 3 ; actions du jalon 3 : voir plus haut). Actions : `moi`, `projet`, `scenarioPdf`, `scenarioLu`, `enregistrerLecture` (administrateur), `lignes` (jalon 0), `personnes`, `ajouterPersonne`, `modifierPersonne`, `retirerPersonne` (administrateur, jalon 2). Jalon 3 : écrit dans DEPOUILLEMENT seulement ce qu'un administrateur valide (et les réponses aux QUESTIONS), plus SOUMISSIONS, JOURNAL, UTILISATEURS, CACHE et VERSIONS. |

**Le Sheet (modèle).** Onglets : `DEPOUILLEMENT` (ligne d'en-tête parmi les 10 premières, colonnes libres comme dans Numbers), `PARAMETRES` (A = nom, B = valeur : `TITRE`, `EPISODES` = CENTAINES / FILM / COLONNE, `NOMBRE D'EPISODES`, `FILIGRANE`, `DOSSIER SCENARIOS`, `DOSSIER FDS`, `DOSSIER PDT`, `VERSION DEPOUILLEMENT` ; toute autre ligne = information du projet affichée dans Projet), `UTILISATEURS` (A e-mail, B rôle, C nom, D note ; modifiable depuis l'écran Personnes), `DECORS` (LIEU, DECOR, ADRESSE, CONTACT, ACCES, PARKING, HORAIRES, NOTES, MODIFIE LE, PAR ; lu par la fiche décor, modifiable depuis l'app au jalon 4), `REMARQUES`, `SOUMISSIONS`, `JOURNAL` (en-têtes seulement, jalons 3 et 4), `PDT` (plan de travail appliqué, écrit par l'app, version 18), `LISEZ-MOI`. Dossiers Drive : `SCENARIOS` à côté du Sheet (un PDF par épisode), `CACHE` créé par le script à côté de `SCENARIOS`.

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
  pdt.js              Lecture d'un plan de travail PDF (une ligne par séquence, jour et date sous ses séquences),
                      avec ses contrôles : pages annoncées, jours manquants, dates illisibles (version 18).
  numeros.js          Comparaison de deux versions d'une même histoire (ancien et nouveau tableau, tableau et scénario) par
                      leurs mots, pour retrouver une séquence qui a changé de numéro (version 19).
  remplacer.js        « Remplacer tout le dépouillement » : l'ancien et le nouveau tableau côte à côte, et les lignes à écrire (version 19).
  couleurs.js         Couleurs de fond d'un tableau .xlsx, lues dans les fichiers du classeur (version 20).
  web/                Couche de l'app web (voir le tableau « Fichier / Rôle » plus haut).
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
  build_web.py        src/app/ assemblé + src/web/  ->  docs/ (app web).
google/
  Code.gs, appsscript.json
tests/                run_tests.py (tests automatiques), make_fixtures.py et fixtures/ (jeu de test inventé), anciens scripts.
  banc/               Faux Google (Sheet, Drive, cache, e-mails) autour du vrai script/Code.gs, pour test_banc.py (version 18).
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

**Version 18** : `run_tests.py` lance aussi `node tests/test_lecteurs.js` (numéros, FDS et PDT inventés `fixtures/pdt-3.0.pdf` et `pdt-3.1.pdf`, créés par `make_pdt_fixture.py`) et `python3 tests/test_banc.py` : l'app construite et le vrai script ensemble, dans un faux Google (`tests/banc/`), avec des pannes au choix (demande perdue, réponse perdue, page d'erreur, arrêt au milieu d'un import), sur ordinateur et téléphone. Rien n'est appelé en dehors de la machine : l'adresse du vrai script n'est jamais utilisée par les tests.

**Version 19** : `run_tests.py` lance aussi `node tests/test_numeros.js` : rapprochement de deux tableaux et du scénario par les mots, « Remplacer tout le dépouillement » avec Google coupé à chaque moment de l'écriture, annulation, renumérotation. Mêmes parcours à l'écran dans `test_banc.py`.

**Version 20** : `run_tests.py` lance aussi `node tests/test_couleurs.js` : lecture des couleurs dans des classeurs fabriqués (façon Numbers, Excel et autres logiciels), reprise des couleurs seules ou avec un remplacement, refus, annulation, Google coupé à chaque moment. Les mêmes gestes à l'écran dans `test_banc.py` (`couleurs`, `couleurs_import`, `couleurs_ailleurs`).

**Version 21** : le scénario `demande_acces` de `test_banc.py` suit une personne sans accès jusqu'à son entrée dans l'app, avec le vrai script : les trois écrans, chaque cas particulier, le téléphone.

**Version 22** : le scénario `villes_tournage` de `test_banc.py`, avec un PDT inventé (ville en majuscules ou non, incertaine, absente ; décor et séquence tournés dans deux villes) : les trois vues de Décors, le filtre du tableau, les téléphones de 390 et 320 px.

**Anciens scripts.** Les scripts de `tests/` sont ceux utilisés pendant le développement (Node + Playwright avec Chromium, plus `npm i xlsx@0.18.5 pdfjs-dist@3.11.174`). `t9-fds.js` simule le script Google (google.script.run) et teste FDS, fiches décors et conflits avec la FDS J18 (non incluse). Ils attendent un dépouillement réel en `../work/orig.numbers` (non inclus, données de production) et le faux scénario `tests/faux-scenario.pdf` (contenu inventé, généré par `tests/fakepdf.py`). Les chemins sont à adapter. Safari et Google Apps Script n'ont pas été testés automatiquement : ils ont été validés à la main le 3 novembre 2026.

## Questions laissées ouvertes

- Lignes sans numéro de séquence (ex. « CUT-TO ») : gardées à leur place depuis le jalon 1, mais toujours comptées comme des séquences. À décider : exclusion des chiffres ou non.
