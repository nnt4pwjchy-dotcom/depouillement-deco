# Dépouillement déco · jalon 0 (preuve technique)

App minimale qui prouve l'architecture de la version finale (roadmap du 4 décembre 2026) :

```
iPhone / ordinateur          Google                     Compte de Corentin
docs/index.html  ──jeton──▶  Script Apps Script  ──▶    Sheet de test
(GitHub Pages)               vérifie jeton + rôle       DEPOUILLEMENT, UTILISATEURS
```

- **Aucune donnée dans ce dépôt.** L'app ne contient que du code et deux réglages publics
  (identifiant client Google, URL du script). Les lignes passent uniquement par le script,
  après vérification de l'identité Google et du rôle.
- L'outil ne devine rien : le script renvoie le texte des cellules tel qu'affiché dans le Sheet.

## Contenu

| Dossier | Rôle |
|---|---|
| `docs/index.html` | L'app (servie par GitHub Pages depuis `docs/`). Deux méthodes de connexion : bouton Google, et redirection Google (secours iPhone). |
| `docs/config.js` | `CLIENT_ID` et `SCRIPT_URL`. |
| `script/Code.gs` | Script à coller dans le Sheet (Extensions > Apps Script). `CLIENT_ID` à remplir en haut. |
| `tests/test_script.js` | Tests du script avec services Google simulés (jeton valide, expiré, autre appli, non listé…). |
| `tests/test_app.js` | Tests de l'app dans Chromium (ordinateur et iPhone simulé), Google et script simulés. |

## Tests

```
node tests/test_script.js
node tests/test_app.js        # PW_CHROMIUM=/chemin/vers/chrome si besoin
```

Ces tests ne remplacent pas le test réel du jalon 0 : vrai Safari sur iPhone et vrai script déployé.

## Contrat du script

`POST SCRIPT_URL`, corps en `text/plain` : `{"action": "lignes" | "moi", "idToken": "<jeton Google>"}`.

Réponse : `{ok: true, email, role, colonnes, lignes: [{ligne, cellules}], version, dureeScriptMs}`
ou `{ok: false, code, message}` avec `code` parmi `NON_CONNECTE`, `JETON_INVALIDE`, `JETON_EXPIRE`,
`NON_AUTORISE`, `CONFIG`, `ACTION_INCONNUE`, `ERREUR`.

Vérification du jeton : `oauth2.googleapis.com/tokeninfo` (signature contrôlée par Google), puis
`aud` = `CLIENT_ID`, `iss` = accounts.google.com, `email_verified`, `exp`. Résultat gardé en cache
(au plus 50 min) pour éviter un appel à Google à chaque requête. Rôle lu dans UTILISATEURS
(colonne A e-mail, B rôle : administrateur, contributeur ou lecteur ; casse et espaces ignorés).

## Mettre à jour le script sans changer d'URL

Apps Script > Déployer > Gérer les déploiements > crayon > Version : « Nouvelle version » > Déployer.
