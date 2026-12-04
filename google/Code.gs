/**
 * Dépouillement déco : script Google qui sert la page équipe.
 *
 * - Sert « Depouillement-equipe.html » (posé sur ton Drive) à une adresse fixe.
 * - Prévient les pages ouvertes quand une nouvelle version est déposée.
 * - Liste et lit les feuilles de service (PDF) du dossier FDS.
 * - Garde les fiches décors (adresse, contact, accès, parking, horaires, notes) modifiables par l'équipe.
 * - Ajoute les remarques de l'équipe (bulle en bas de page) à la fin d'un Google Doc, sous la date du jour.
 *
 * Toutes les données passent par un jeton contenu dans le fichier équipe chiffré : sans le code d'accès,
 * le script ne renvoie rien. Le script n'a qu'un accès en lecture au Drive ; fiches décors et FDS déjà
 * lues sont gardées dans les propriétés du script.
 *
 * Mise à jour du dépouillement : remplacer le fichier sur le Drive (Gérer les versions).
 * Nouvelle FDS : la déposer dans le dossier FDS. Une FDS corrigée remplace l'ancienne du même jour.
 */

// Identifiant du fichier Depouillement-equipe.html (entre /d/ et /view dans son lien de partage).
const FILE_ID = 'COLLE_ICI_L_IDENTIFIANT_DU_FICHIER';
// Identifiant du dossier des FDS (la fin de l'adresse du dossier, après /folders/).
const FDS_FOLDER_ID = 'COLLE_ICI_L_IDENTIFIANT_DU_DOSSIER_FDS';
// Identifiant du Google Doc « Remarques équipe » (entre /d/ et /edit dans son adresse).
const REMARKS_DOC_ID = 'COLLE_ICI_L_IDENTIFIANT_DU_DOC_REMARQUES';

// Repère du code déployé : ouvrir l'adresse de la page avec ?diag=1 à la fin affiche cette ligne
// et la liste des fonctions présentes (sans aucune donnée du projet).
const SCRIPT_VERSION = 'v2 · 27 nov. 2026 · remarques';

function doGet(e) {
  if (e && e.parameter && e.parameter.diag) {
    const fns = ['doGet', 'getVersion', 'listFDS', 'getFDS', 'saveParsedFDS', 'getDecors', 'saveDecor', 'addRemark'];
    const g = typeof globalThis !== 'undefined' ? globalThis : this;
    return ContentService.createTextOutput(SCRIPT_VERSION + '\n' + fns.map(function (f) { return f + ' : ' + (typeof g[f] === 'function' ? 'présente' : 'ABSENTE'); }).join('\n')
      + '\nDoc remarques : ' + (REMARKS_DOC_ID.indexOf('COLLE_ICI') === 0 ? 'non configuré' : 'configuré'));
  }
  const file = DriveApp.getFileById(FILE_ID);
  const version = file.getLastUpdated().toISOString();
  const html = file.getBlob().getDataAsString('UTF-8').replace(
    '<head>',
    '<head>\n<script>window.__DEP_SERVED_VERSION = ' + JSON.stringify(version) + ';</script>'
  );
  return HtmlService.createHtmlOutput(html)
    .setTitle('Dépouillement déco')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

// Appelée par la page toutes les 5 minutes et à chaque retour sur l'app.
function getVersion() {
  return {
    updated: DriveApp.getFileById(FILE_ID).getLastUpdated().toISOString(),
    url: ScriptApp.getService().getUrl(),
  };
}

// ---------- contrôle d'accès ----------
function tokenHash_() {
  const file = DriveApp.getFileById(FILE_ID);
  const key = 'th:' + file.getLastUpdated().getTime();
  const cache = CacheService.getScriptCache();
  let h = cache.get(key);
  if (h === null) {
    const m = /"tokenHash":"([0-9a-f]{64})"/.exec(file.getBlob().getDataAsString('UTF-8'));
    h = m ? m[1] : '';
    cache.put(key, h, 21600);
  }
  return h;
}
function check_(token) {
  const h = tokenHash_();
  if (!h || typeof token !== 'string' || token.length < 32) throw new Error('Accès refusé');
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8);
  const hex = d.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
  if (hex !== h) throw new Error('Accès refusé');
}
const props_ = () => PropertiesService.getScriptProperties();
const bytes_ = s => Utilities.newBlob(s).getBytes().length;

// ---------- feuilles de service ----------
function inFolder_(id) {
  const parents = DriveApp.getFileById(id).getParents();
  while (parents.hasNext()) if (parents.next().getId() === FDS_FOLDER_ID) return;
  throw new Error('Fichier hors du dossier FDS');
}

// Liste des FDS (PDF) + résultats de lecture déjà gardés pour les versions à jour.
function listFDS(token) {
  check_(token);
  const files = [];
  const it = DriveApp.getFolderById(FDS_FOLDER_ID).getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getMimeType() !== MimeType.PDF) continue;
    files.push({ id: f.getId(), name: f.getName(), updated: f.getLastUpdated().toISOString(), url: f.getUrl() });
  }
  const all = props_().getProperties();
  const parsed = {};
  files.forEach(function (f) {
    const meta = all['fdsm:' + f.id];
    if (!meta) return;
    try {
      const m = JSON.parse(meta);
      if (m.updated !== f.updated) return;
      let s = '';
      for (let i = 0; i < m.n; i++) s += all['fdsp:' + f.id + ':' + i] || '';
      parsed[f.id] = s;
    } catch (e) { /* entrée abîmée : la page relira le PDF */ }
  });
  return { files: files, parsed: parsed };
}

// PDF d'une FDS, en base64, pour la première lecture.
function getFDS(token, id) {
  check_(token);
  inFolder_(id);
  return Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
}

// Garde le résultat de lecture d'une FDS pour les autres appareils.
function saveParsedFDS(token, id, updated, json) {
  check_(token);
  inFolder_(id);
  json = String(json || '');
  if (json.length > 60000) throw new Error('Résultat trop volumineux');
  JSON.parse(json);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const p = props_();
    const all = p.getProperties();
    // nettoyage des FDS supprimées du dossier
    const present = {};
    const it = DriveApp.getFolderById(FDS_FOLDER_ID).getFiles();
    while (it.hasNext()) present[it.next().getId()] = true;
    Object.keys(all).forEach(function (k) {
      const m = /^fds[mp]:([^:]+)/.exec(k);
      if (m && (!present[m[1]] || m[1] === id)) p.deleteProperty(k);
    });
    const parts = [];
    for (let i = 0; i < json.length; i += 2500) parts.push(json.slice(i, i + 2500));
    const batch = {};
    parts.forEach(function (s, i) { batch['fdsp:' + id + ':' + i] = s; });
    batch['fdsm:' + id] = JSON.stringify({ updated: updated, n: parts.length });
    p.setProperties(batch, false);
  } finally {
    lock.releaseLock();
  }
  return true;
}

// ---------- fiches décors ----------
const DECOR_FIELDS = ['adresse', 'contact', 'acces', 'parking', 'horaires', 'notes'];

function getDecors(token) {
  check_(token);
  const all = props_().getProperties();
  const out = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('decor:') === 0) { try { out[k.slice(6)] = JSON.parse(all[k]); } catch (e) { /* ignorée */ } }
  });
  return out;
}

// Enregistre une fiche. Si quelqu'un l'a modifiée entre-temps, renvoie la version actuelle sans écraser.
function saveDecor(token, key, fields, author, baseUpdatedAt) {
  check_(token);
  key = String(key || '').slice(0, 100);
  if (!key) throw new Error('Décor manquant');
  const rec = {};
  DECOR_FIELDS.forEach(function (f) { rec[f] = String((fields || {})[f] || '').slice(0, 1000); });
  rec.updatedAt = new Date().toISOString();
  rec.updatedBy = String(author || '').slice(0, 60);
  const json = JSON.stringify(rec);
  if (bytes_(json) > 8500) throw new Error('Fiche trop longue');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const p = props_();
    const cur = p.getProperty('decor:' + key);
    if (cur) {
      const c = JSON.parse(cur);
      if ((baseUpdatedAt || '') !== (c.updatedAt || '')) return { conflict: true, current: c };
    } else if (baseUpdatedAt) {
      return { conflict: true, current: null };
    }
    p.setProperty('decor:' + key, json);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, record: rec };
}

// ---------- remarques de l'équipe ----------
// Ajoute « Prénom · séq. 308 · message » à la fin du Doc, sous un titre avec la date du jour (créé s'il manque).
// Le script n'écrit que dans ce Doc ; l'équipe peut aussi écrire directement dedans.
const JOURS_ = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS_ = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function addRemark(token, author, about, message) {
  check_(token);
  author = String(author || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  about = String(about || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  message = String(message || '').trim().slice(0, 2000);
  if (!author) throw new Error('Prénom manquant');
  if (!message) throw new Error('Message vide');
  if (REMARKS_DOC_ID.indexOf('COLLE_ICI') === 0) throw new Error('Doc des remarques non configuré');
  const now = new Date();
  const d = Number(Utilities.formatDate(now, 'Europe/Paris', 'u')) % 7; // 1 = lundi … 7 = dimanche
  const label = JOURS_[d] + ' ' + Number(Utilities.formatDate(now, 'Europe/Paris', 'd')) + ' ' + MOIS_[Number(Utilities.formatDate(now, 'Europe/Paris', 'M')) - 1] + ' ' + Utilities.formatDate(now, 'Europe/Paris', 'yyyy');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const doc = DocumentApp.openById(REMARKS_DOC_ID);
    const body = doc.getBody();
    const paras = body.getParagraphs();
    let last = '';
    for (let i = paras.length - 1; i >= 0; i--) {
      if (paras[i].getHeading() === DocumentApp.ParagraphHeading.HEADING2) { last = paras[i].getText().trim(); break; }
    }
    if (last !== label) body.appendParagraph(label).setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph([author, about, message].filter(String).join(' · ')).setHeading(DocumentApp.ParagraphHeading.NORMAL);
    doc.saveAndClose();
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}
