import base64, json, sys
from pathlib import Path
root=str(Path(__file__).resolve().parents[1])+'/'
sys.path.insert(0, root + 'build')
from assemble import assemble
src = assemble(root)  # src/app/ assemblé (gabarit + styles + scripts)
parser=open(root+'src/parser.js',encoding='utf-8').read()+'\n'+open(root+'src/numbers-colors.js',encoding='utf-8').read()+'\n'+open(root+'src/fds.js',encoding='utf-8').read()
xlsx=open(root+'src/vendor/xlsx.full.min.js',encoding='utf-8').read()
pdf=open(root+'src/vendor/pdf.min.js',encoding='utf-8').read()
team=base64.b64encode(open(root+'dist/team-template.html','rb').read()).decode()
worker=base64.b64encode(open(root+'src/vendor/pdf.worker.min.js','rb').read()).decode()
for name,js in [('parser',parser),('xlsx',xlsx),('pdf',pdf)]:
    assert '</script' not in js.lower(), name

def rep(a,b,count=1):
    global src
    n=src.count(a)
    assert n==count, (n,a[:70])
    src=src.replace(a,b)


# polices intégrées (habillage B.R.I.) : src/fonts/*.woff2 en base64, chargées par FontFace
import base64 as _b64, glob as _glob, os as _os
def font_blocks(root):
    out = []
    for f in sorted(_glob.glob(root + 'src/fonts/*.woff2')):
        n = _os.path.basename(f)
        fam = 'JetBrains Mono' if n.startswith('jetbrains') else 'Barlow Condensed' if n.startswith('barlow-condensed') else 'Barlow'
        w = n.split('-')[-2]
        out.append('<script type="text/plain" class="fontdata" data-family="%s" data-weight="%s">%s</script>' % (fam, w, _b64.b64encode(open(f, 'rb').read()).decode()))
    return '\n'.join(out) + '\n'
rep('<!--FONTS-->\n', font_blocks(root))

# polices en ligne -> polices système
rep('<title>Dépouillement déco</title>','<title>Dépouillement déco · hors ligne</title>')

# textes
rep("Tout est analysé dans ton navigateur, puis publié pour l'équipe.","Tout est analysé et enregistré dans ce navigateur, sur cet appareil. Rien n'est envoyé sur Internet.")
rep(">Publier pour l'équipe<",">Enregistrer<")
rep("log('Publié. L’équipe voit la nouvelle version.');","log('Enregistré. Pour l’équipe : Projet, puis Exporter pour l’équipe.');")
rep("log('Envoi de la version…');","log('Enregistrement…');")
rep("Analyse terminée. Vérifie le résumé puis publie.","Analyse terminée. Vérifie le résumé puis enregistre.")
rep("Dépose ton dépouillement (.numbers) et le scénario (PDF) pour lancer le projet. L’équipe verra la version dès sa publication.","Dépose ton dépouillement (.numbers) et le scénario (PDF). Ils sont lus et gardés dans ce navigateur, sans connexion. Nouvel ordinateur ou nouveau navigateur ? Reprends ta sauvegarde dans <a href=\"#projet\">Projet › Restaurer</a>.")
rep("'Seul le propriétaire peut publier.'","'Enregistrement refusé par le navigateur.'")
rep("'Espace de stockage plein : supprime d’anciennes versions.'","'Espace de stockage du navigateur plein : efface les données dans Projet.'")
rep("Calculés sur la version publiée","Calculés sur la version enregistrée")
rep("Versions publiées","Versions enregistrées")
rep("'Impossible de charger la version publiée ('","'Impossible de charger la version enregistrée ('")
rep("Séquence absente du scénario publié.","Séquence absente du scénario enregistré.")
rep("Aucun scénario publié pour l’instant.","Aucun scénario enregistré pour l’instant.")
rep("<h2>Aucune version publiée</h2>","<h2>Aucune donnée sur cet appareil</h2>")

# lecture des versions stockées localement
rep("  const r = await fetch('/_blob/' + assetId);\n  if (!r.ok) throw new Error('HTTP ' + r.status);\n  return (snapCache[assetId] = await r.json());",
    "  const t = await window.__offline.getBlob(assetId);\n  if (t == null) throw new Error('version introuvable sur cet appareil');\n  return (snapCache[assetId] = JSON.parse(t));")
# bibliothèques intégrées
rep("""  if (!libsP) libsP = Promise.all([loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'), loadScript('vendor/pdf.min.js')]).then(() => {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href;""",
"""  if (!libsP) libsP = Promise.resolve().then(() => {
    const b64 = document.getElementById('pdfworker').textContent.trim();
    const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([u], { type: 'text/javascript' }));""")

rep("    if (e.target.id === 'fEff') { S.effFilter = e.target.value; render(); }", "    if (e.target.id === 'fEff') { S.effFilter = e.target.value; render(); }\n    if (e.target.id === 'teamCodeShow') document.getElementById('teamCode').type = e.target.checked ? 'text' : 'password';")
# bouton d'effacement + état du stockage dans Projet
rep("<div id=\"cmp\"></div></section></div>`;",
    "<div id=\"cmp\"></div></section><section class=\"panel\"><h2>Partager avec l’équipe</h2><p class=\"hint\" style=\"margin:0 0 10px\">Crée « Depouillement-equipe.html » avec la version actuelle, en lecture seule et chiffrée par un code d’accès. Remplace ensuite l’ancien fichier sur le Drive (Gérer les versions).</p><div class=\"form\" style=\"margin-bottom:10px\"><div class=\"f\" style=\"grid-template-columns:200px 1fr auto\"><span class=\"label\">Code d’accès</span><input type=\"password\" id=\"teamCode\" autocomplete=\"new-password\" placeholder=\"${window.__offline.hasCode() ? 'Laisser vide pour garder le code actuel' : '8 caractères minimum'}\"><label class=\"hint\" style=\"display:flex;gap:6px;align-items:center\"><input type=\"checkbox\" id=\"teamCodeShow\"> Afficher</label></div></div><div style=\"display:flex;gap:10px;align-items:center;flex-wrap:wrap\"><button class=\"btn primary small\" data-act=\"exportTeam\" type=\"button\">Exporter pour l’équipe</button><span class=\"hint\" id=\"exportMsg\"></span></div></section><section class=\"panel\"><h2>Données sur cet appareil</h2><p class=\"hint\" style=\"margin:0 0 10px\">${esc(window.__offline.modeLabel())}</p><button class=\"btn small\" data-act=\"wipe\" type=\"button\" id=\"wipeBtn\">Effacer toutes les données</button></section></div>`;")
rep("    else if (act === 'import') openImport();",
    "    else if (act === 'import') openImport();\n    else if (act === 'exportTeam') { const m = document.getElementById('exportMsg'); window.__offline.exportTeam(document.getElementById('teamCode').value).then(n => { m.textContent = 'Fichier créé et chiffré (' + Math.round(n / 1024) + ' Ko), regarde dans Téléchargements.'; document.getElementById('teamCode').value = ''; }).catch(e => { m.textContent = e.message || 'Export impossible.'; }); }\n    else if (act === 'wipe') { if (b.dataset.armed) { window.__offline.wipe().then(() => location.reload()); } else { b.dataset.armed = '1'; b.textContent = 'Confirmer : tout effacer'; b.classList.add('primary'); } }")

# ---- v4.1 : Sauvegarder / Restaurer (panneau dans Projet, avant « Données sur cet appareil »)
rep('<section class="panel"><h2>Données sur cet appareil</h2>',
    '<section class="panel backup" id="backupPanel"><h2>Sauvegarder / Restaurer</h2><p class="hint" style="margin:0 0 10px">Les données ne sont gardées que dans ce navigateur. « Sauvegarder » télécharge un fichier avec toutes les versions enregistrées et les informations du projet (pas le code d’accès équipe) : range-le sur le Drive ou un disque. « Restaurer » le relit sur cet ordinateur ou un autre : les versions du fichier s’ajoutent à celles déjà présentes, rien n’est effacé.</p>'
    '<div class="row"><button class="btn primary small" data-act="backup" type="button">Sauvegarder</button><button class="btn small" data-act="restorePick" type="button">Restaurer une sauvegarde…</button><input type="file" id="restoreFile" accept=".json,application/json" hidden><span class="hint" id="backupMsg">${esc(window.__offline.lastBackupLabel())}</span></div><div id="restInfo">${window.__offline.restoreNote()}</div></section>'
    '<section class="panel"><h2>Données sur cet appareil</h2>')
rep("    else if (act === 'wipe') {", """    else if (act === 'backup') { const m = document.getElementById('backupMsg'); window.__offline.backup().then(r => { m.textContent = 'Sauvegarde téléchargée : ' + r.versions + ' version' + (r.versions > 1 ? 's' : '') + ', ' + Math.max(1, Math.round(r.size / 1024)) + ' Ko. Regarde dans Téléchargements.'; }).catch(e => { m.textContent = e.message || 'Sauvegarde impossible.'; }); }
    else if (act === 'restorePick') document.getElementById('restoreFile').click();
    else if (act === 'restoreGo') { const box = document.getElementById('restInfo'); window.__offline.restore().then(() => { setTimeout(() => location.reload(), 400); }).catch(e => { box.innerHTML = '<p class="log err">' + esc(e.message || 'Restauration impossible.') + '</p>'; }); }
    else if (act === 'restoreCancel') { window.__offline.cancelRestore(); document.getElementById('restInfo').innerHTML = ''; document.getElementById('restoreFile').value = ''; }
    else if (act === 'wipe') {""")
rep("    if (e.target.id === 'teamCodeShow')", """    if (e.target.id === 'restoreFile' && e.target.files[0]) {
      const box = document.getElementById('restInfo');
      const d = x => x ? new Date(x).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '?';
      window.__offline.inspect(e.target.files[0]).then(i => {
        box.innerHTML = `<div class="restinfo"><p style="margin:0 0 6px"><b>Sauvegarde du ${esc(d(i.savedAt))}</b>${i.title ? ' · ' + esc(i.title) : ''}</p><p class="hint" style="margin:0 0 10px">${i.versions} version${i.versions > 1 ? 's' : ''} (${i.added} absente${i.added > 1 ? 's' : ''} de cet appareil) · version actuelle du ${esc(d(i.currentAt))}${i.count != null ? ', ' + i.count + ' séquences' : ''} · outil v${esc(i.app)}. La version actuelle de la sauvegarde devient la version affichée ; celle d’aujourd’hui reste dans les versions enregistrées.</p><div class="row"><button class="btn primary small" data-act="restoreGo" type="button">Restaurer cette sauvegarde</button><button class="btn small" data-act="restoreCancel" type="button">Annuler</button></div></div>`;
      }).catch(err => { box.innerHTML = '<p class="log err">' + esc(err.message || 'Fichier illisible.') + '</p>'; e.target.value = ''; });
    }
    if (e.target.id === 'teamCodeShow')""")

adapter = r"""
<script>
/* Stockage local : remplace la base partagée et les fichiers de claude.ai.
   IndexedDB, sinon localStorage, sinon mémoire (perdu à la fermeture). */
(function () {
  'use strict';
  const APPV = '__APP_VERSION_N__';
  // Une base par fichier : dans Safari, toutes les pages ouvertes depuis le disque (file://) partagent le même
  // stockage. Sans ce suffixe, deux copies de l'outil (un projet par fichier) écrivaient dans la même base.
  // Le suffixe vient du chemin complet du fichier : garder le même nom et le même emplacement.
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
  let path = ''; try { path = decodeURIComponent(location.pathname); } catch (e) { path = location.pathname; }
  const NS = fnv(location.protocol + '//' + location.host + path);
  window.__ns = NS;
  const NAME = 'depouillement-deco-offline-' + NS;
  let mode = 'memory', idbConn = null;
  const mem = {};
  function idbOpen() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open(NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  function idbReq(kind, k, v) {
    return new Promise((res, rej) => {
      const tx = idbConn.transaction('kv', kind === 'get' ? 'readonly' : 'readwrite');
      const st = tx.objectStore('kv');
      const r = kind === 'get' ? st.get(k) : kind === 'put' ? st.put(v, k) : kind === 'del' ? st.delete(k) : st.clear();
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function get(k) {
    if (mode === 'idb') return idbReq('get', k);
    if (mode === 'ls') { const v = localStorage.getItem(NAME + ':' + k); return v == null ? undefined : JSON.parse(v); }
    return mem[k];
  }
  async function put(k, v) {
    if (mode === 'idb') return idbReq('put', k, v);
    if (mode === 'ls') { localStorage.setItem(NAME + ':' + k, JSON.stringify(v)); return; }
    mem[k] = v;
  }
  const ready = (async () => {
    try { idbConn = await idbOpen(); await idbReq('put', '__test', 1); mode = 'idb'; }
    catch (e) { try { localStorage.setItem(NAME + ':__test', '1'); mode = 'ls'; } catch (e2) { mode = 'memory'; } }
    docs = (await get('docs')) || {};
    // v4.1 : demande au navigateur de ne pas effacer ces données quand l'espace manque
    try { if (navigator.storage && navigator.storage.persist) persisted = await navigator.storage.persist(); } catch (e) {}
  })();
  let persisted = false, pending = null;
  const BK = 'depouillement-deco-sauvegarde';
  let docs = {};
  const subs = new Set();
  const notify = () => subs.forEach(f => { try { f(); } catch (e) {} });
  const snapOf = p => ({ id: p.split('/').pop(), exists: p in docs, data: () => docs[p], metadata: { fromCache: false, hasPendingWrites: false } });
  async function save() {
    try { await put('docs', docs); }
    catch (e) { const err = new Error('stockage plein'); err.code = 'quota_or_state'; throw err; }
  }
  const docRef = p => ({
    path: p, id: p.split('/').pop(),
    get: async () => snapOf(p),
    set: async d => { docs[p] = JSON.parse(JSON.stringify(d)); await save(); notify(); },
    update: async d => { if (!(p in docs)) { const e = new Error('absent'); e.code = 'invalid_argument'; throw e; } Object.assign(docs[p], JSON.parse(JSON.stringify(d))); await save(); notify(); },
    delete: async () => { delete docs[p]; await save(); notify(); },
    onSnapshot(next) { const f = () => next(snapOf(p)); subs.add(f); setTimeout(f, 0); return () => subs.delete(f); },
  });
  const query = (c, ob, lim) => ({
    where: () => query(c, ob, lim), orderBy: (f, d) => query(c, [f, d || 'asc'], lim), limit: n => query(c, ob, n),
    get: async () => run(c, ob, lim),
    onSnapshot(next) { const f = () => next(run(c, ob, lim)); subs.add(f); setTimeout(f, 0); return () => subs.delete(f); },
  });
  function run(c, ob, lim) {
    const depth = c.split('/').length + 1;
    let ds = Object.keys(docs).filter(k => k.startsWith(c + '/') && k.split('/').length === depth).map(snapOf);
    if (ob) ds.sort((a, b) => { const x = a.data()[ob[0]], y = b.data()[ob[0]]; return (x < y ? -1 : x > y ? 1 : 0) * (ob[1] === 'desc' ? -1 : 1); });
    if (lim) ds = ds.slice(0, lim);
    return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
  }
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const collection = c => Object.assign(query(c), { path: c, doc: id => docRef(c + '/' + (id || rid())), add: async d => { const r = docRef(c + '/' + rid()); await r.set(d); return r; } });
  const caps = {
    db: { doc: docRef, collection },
    user: { isOwner: async () => true, canEdit: async () => true, can: async () => true },
    assets: {
      upload: async blob => {
        const id = rid(); const t = await blob.text();
        try { await put('blob:' + id, t); } catch (e) { const err = new Error('stockage plein'); err.code = 'quota_or_state'; throw err; }
        return { id, url: '', sizeBytes: t.length, contentType: 'application/json' };
      },
    },
  };
  window.claude = { use: async n => { await ready; return caps[n] || null; } };
  window.__offline = {
    getBlob: async id => { await ready; return get('blob:' + id); },
    modeLabel: () => (mode === 'idb' ? 'Les données sont enregistrées dans ce navigateur (IndexedDB). Elles restent tant que tu n’effaces pas les données du site.'
      : mode === 'ls' ? 'Les données sont enregistrées dans ce navigateur (stockage local, environ 5 Mo).'
      : 'Ce navigateur refuse d’enregistrer des données pour ce fichier : tout sera perdu à la fermeture de la page.')
      + (mode !== 'memory' ? (persisted ? ' Stockage persistant accordé : le navigateur ne les effacera pas de lui-même.' : ' Stockage persistant non accordé : le navigateur peut les effacer s’il manque de place. Fais des sauvegardes.') : ''),
    lastBackupLabel: () => { let t = null; try { t = localStorage.getItem(NAME + ':lastbackup'); } catch (e) {} return t ? 'Dernière sauvegarde : ' + new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Aucune sauvegarde faite depuis ce navigateur.'; },
    backup: async () => {
      await ready;
      const keys = Object.keys(docs).filter(k => k.startsWith('versions/'));
      if (!keys.length) throw new Error('Rien à sauvegarder : importe d’abord tes fichiers.');
      const ids = new Set(keys.map(k => docs[k].assetId).filter(Boolean));
      if (docs['meta/current'] && docs['meta/current'].assetId) ids.add(docs['meta/current'].assetId);
      const blobs = {};
      for (const id of ids) { const t = await get('blob:' + id); if (t != null) blobs[id] = t; }
      const savedAt = new Date().toISOString();
      const out = JSON.stringify({ format: BK, v: 1, savedAt, app: APPV, docs, blobs });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out], { type: 'application/json' }));
      a.download = 'Depouillement-sauvegarde-' + savedAt.slice(0, 10) + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      try { localStorage.setItem(NAME + ':lastbackup', savedAt); } catch (e) {}
      return { versions: keys.length, size: out.length };
    },
    inspect: async file => {
      await ready;
      let o; try { o = JSON.parse(await file.text()); } catch (e) { throw new Error('Ce fichier n’est pas une sauvegarde de l’outil (JSON illisible).'); }
      if (!o || o.format !== BK || !o.docs || !o.blobs) throw new Error('Ce fichier n’est pas une sauvegarde de l’outil de dépouillement.');
      if (o.v > 1) throw new Error('Sauvegarde faite avec une version plus récente de l’outil : mets l’outil à jour.');
      const vk = Object.keys(o.docs).filter(k => k.startsWith('versions/'));
      const miss = vk.filter(k => o.docs[k].assetId && o.blobs[o.docs[k].assetId] == null);
      if (miss.length) throw new Error('Sauvegarde incomplète : ' + miss.length + ' version(s) sans données.');
      const cur = o.docs['meta/current'] || {}, cv = o.docs['versions/' + cur.versionId] || {};
      pending = o;
      return { savedAt: o.savedAt, app: o.app || '?', versions: vk.length, added: vk.filter(k => !(k in docs)).length, currentAt: cur.createdAt, count: cv.count, title: (o.docs['meta/project'] || {}).title || '' };
    },
    cancelRestore: () => { pending = null; },
    restoreNote: () => { try { return sessionStorage.getItem(NAME + ':restoremsg') || ''; } catch (e) { return ''; } },
    restore: async () => {
      await ready;
      const o = pending; if (!o) throw new Error('Choisis d’abord un fichier de sauvegarde.');
      for (const [id, t] of Object.entries(o.blobs)) { try { await put('blob:' + id, t); } catch (e) { throw new Error('Espace de stockage du navigateur plein : restauration interrompue.'); } }
      let added = 0, kept = 0;
      for (const [k, v] of Object.entries(o.docs)) {
        if (k.startsWith('versions/')) { if (k in docs) kept++; else { docs[k] = v; added++; } }
        else docs[k] = v;  // meta/current, meta/project… : ceux de la sauvegarde
      }
      await save(); pending = null;
      const note = '<p class="hint"><b>Sauvegarde du ' + new Date(o.savedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' restaurée</b> : ' + added + ' version' + (added > 1 ? 's' : '') + ' ajoutée' + (added > 1 ? 's' : '') + ', ' + kept + ' déjà présente' + (kept > 1 ? 's' : '') + '.</p>';
      try { sessionStorage.setItem(NAME + ':restoremsg', note); } catch (e) {}
      notify();
      return { added, kept };
    },
    hasCode: () => { try { return !!localStorage.getItem(NAME + ':teamcode'); } catch (e) { return false; } },
    exportTeam: async (code) => {
      await ready;
      let saved = null; try { saved = localStorage.getItem(NAME + ':teamcode'); } catch (e) {}
      code = (code || '').trim() ? code : saved;
      if (!code) throw new Error('Choisis un code d’accès (8 caractères minimum).');
      if (code.length < 8) throw new Error('Code trop court : 8 caractères minimum.');
      if (!(window.crypto && crypto.subtle)) throw new Error('Ce navigateur ne permet pas le chiffrement. Utilise Safari ou Chrome à jour.');
      const cur = docs['meta/current'];
      if (!cur || !cur.assetId) throw new Error('Aucune donnée à exporter : importe d’abord tes fichiers.');
      const snapT = await get('blob:' + cur.assetId);
      if (snapT == null) throw new Error('Version introuvable sur cet appareil.');
      const v = docs['versions/' + cur.versionId] || {};
      const data = { exportedAt: new Date().toISOString(), project: docs['meta/project'] || null,
        current: { createdAt: cur.createdAt, note: v.note || '', depName: v.depName || '', pdfName: v.pdfName || '', count: v.count },
        snapshot: JSON.parse(snapT) };
      const hex = u => Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
      data.serverToken = hex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data.serverToken))));
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 600000;
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
      const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
      const json = JSON.stringify({ exportedAt: data.exportedAt, tokenHash, enc: { v: 1, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), ct: b64(ct) } });
      try { localStorage.setItem(NAME + ':teamcode', code); } catch (e) {}
      const bin = atob(document.getElementById('teamtpl').textContent.trim());
      const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const html = new TextDecoder('utf-8').decode(u).split('__TEAM_DATA__').join(json);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      a.download = 'Depouillement-equipe.html';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      return html.length;
    },
    wipe: async () => { await ready; if (mode === 'idb') await idbReq('clear'); else if (mode === 'ls') Object.keys(localStorage).filter(k => k.startsWith(NAME + ':')).forEach(k => localStorage.removeItem(k)); docs = {}; },
  };
})();
</script>
"""
libs = '<script>\n' + xlsx + '\n</script>\n<script>\n' + pdf + '\n</script>\n<script type="text/plain" id="pdfworker">\n' + worker + '\n</script>\n<script type="text/plain" id="teamtpl">\n' + team + '\n</script>\n<script>\n' + parser + '\n</script>\n'
adapter = adapter.replace('__APP_VERSION_N__', str(json.load(open(root + 'version.json', encoding='utf-8'))['n']))
rep('<script src="parser.js"></script>\n<script src="numbers-colors.js"></script>\n<script src="fds.js"></script>', libs + adapter)

head = '<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
# le titre et les styles restent en tête, le reste dans le body
i = src.index('<header class="top">')
out = head + src[:i] + '</head>\n<body>\n' + src[i:] + '\n</body>\n</html>\n'
open(sys.argv[1],'w',encoding='utf-8').write(out)
print('ok', len(out))
