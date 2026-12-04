# Version équipe : lecture seule, données intégrées à la place de __TEAM_DATA__
import sys
from pathlib import Path
root=str(Path(__file__).resolve().parents[1])+'/'
sys.path.insert(0, root + 'build')
from assemble import assemble
src = assemble(root)  # src/app/ assemblé (gabarit + styles + scripts)
parser=open(root+'src/parser.js',encoding='utf-8').read()+'\n'+open(root+'src/fds.js',encoding='utf-8').read()
assert '</script' not in parser.lower()
def rep(a,b):
    global src
    assert src.count(a)==1,(src.count(a),a[:70]); src=src.replace(a,b)
rep("  const r = await fetch('/_blob/' + assetId);\n  if (!r.ok) throw new Error('HTTP ' + r.status);\n  return (snapCache[assetId] = await r.json());",
    "  const t = await window.__team.getSnapshot();\n  if (t == null) throw new Error('aucune donnée dans ce fichier');\n  return (snapCache[assetId] = t);")
rep("Calculés sur la version publiée","Calculés sur la version partagée")
rep("Versions publiées","Version partagée")
rep("<h2>Aucune version publiée</h2>","<h2>Aucune donnée dans ce fichier</h2>")
rep("'Le dépouillement n’a pas encore été publié. Il apparaîtra ici automatiquement.'","'Ce fichier ne contient pas encore de dépouillement.'")
rep("<div id=\"cmp\"></div></section></div>`;", "<div id=\"cmp\"></div></section>${window.__team && window.__team.encrypted ? '<section class=\"panel\"><h2>Code d’accès</h2><p class=\"hint\" style=\"margin:0 0 10px\">Le code est mémorisé sur cet appareil. Oublie-le si l’appareil est partagé.</p><button class=\"btn small\" type=\"button\" data-act=\"forgetCode\">Oublier le code sur cet appareil</button></section>' : ''}</div>`;")
rep("    else if (act === 'import') openImport();", "    else if (act === 'import') openImport();\n    else if (act === 'forgetCode') { window.__team.forget(); location.reload(); }")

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

# date de la version dans l'en-tête
rep("  if (S.current && S.current.createdAt) bits.push('màj ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));",
    "  if (S.current && S.current.createdAt) bits.push('version du ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + new Date(S.current.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));")
adapter = r"""
<script type="application/json" id="teamdata">__TEAM_DATA__</script>
<style>
.lock { position: fixed; inset: 0; z-index: 60; background: var(--bg); display: flex; align-items: center; justify-content: center;
  padding: max(24px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(24px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); }
.lock form { width: min(380px, 100%); background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 22px; display: grid; gap: 12px; }
.lock h2 { margin: 0; font-size: 20px; text-transform: uppercase; font-variation-settings: "wdth" 80; }
.lock input[type=password], .lock input[type=text] { width: 100%; border: 1.5px solid var(--line); background: var(--bg); border-radius: 10px; padding: 11px 12px; font-size: 17px; }
.lock input:focus { outline: none; border-color: var(--ink); }
.lock .err { color: var(--warn); font-size: 13px; min-height: 1.2em; margin: 0; }
.lock label.chk { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--muted); }
.lock .btn { justify-content: center; padding: 10px 14px; font-size: 15px; }
.lock a.btn { text-decoration: none; }
</style>
<script>
/* Version équipe : données intégrées, chiffrées par un code d'accès (PBKDF2-SHA256 + AES-GCM), lecture seule.
   Dans Google Apps Script, vérifie régulièrement si une nouvelle version a été déposée sur le Drive. */
(function () {
  'use strict';
  const KEY = 'depouillement-equipe-code';
  const store = { get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }, set(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }, del() { try { localStorage.removeItem(KEY); } catch (e) {} } };
  let RAW = null; try { RAW = JSON.parse(document.getElementById('teamdata').textContent); } catch (e) { RAW = null; }
  const step = m => { try { window.__diagStep && window.__diagStep(m); } catch (e) {} };
  step(RAW ? (RAW.enc ? 'données chiffrées trouvées' : 'données en clair trouvées') : 'aucune donnée dans le fichier');
  const b64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  async function decrypt(enc, code) {
    if (!(window.crypto && crypto.subtle)) throw new Error('nocrypto');
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  let resolveReady;
  const ready = new Promise(r => { resolveReady = r; });
  let D = null;
  function lockScreen(msg) {
    const box = document.createElement('div');
    box.className = 'lock';
    box.innerHTML = '<form autocomplete="off"><h2>Dépouillement déco</h2><p class="hint" style="margin:0">Ce dépouillement est protégé. Saisis le code d’accès transmis par la déco.</p>'
      + '<input type="password" id="lockCode" placeholder="Code d’accès" aria-label="Code d’accès" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">'
      + '<label class="chk"><input type="checkbox" id="lockShow"> Afficher le code</label>'
      + '<label class="chk"><input type="checkbox" id="lockRemember" checked> Se souvenir du code sur cet appareil</label>'
      + '<p class="err" id="lockErr"></p><button class="btn primary" type="submit" id="lockGo">Ouvrir</button></form>';
    document.body.appendChild(box);
    const inp = box.querySelector('#lockCode'), err = box.querySelector('#lockErr'), go = box.querySelector('#lockGo');
    err.textContent = msg || '';
    box.querySelector('#lockShow').addEventListener('change', e => { inp.type = e.target.checked ? 'text' : 'password'; });
    box.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const code = inp.value;
      if (!code) { err.textContent = 'Saisis le code.'; return; }
      go.disabled = true; go.textContent = 'Déverrouillage…'; err.textContent = '';
      try {
        step('déchiffrement…');
        D = await decrypt(RAW.enc, code);
        step('déchiffré');
        if (box.querySelector('#lockRemember').checked) store.set(code); else store.del();
        box.remove(); resolveReady();
      } catch (ex) {
        err.textContent = ex && ex.message === 'nocrypto' ? 'Ce navigateur ne sait pas déchiffrer la page. Ouvre-la dans Safari ou Chrome à jour.' : 'Code incorrect.';
        go.disabled = false; go.textContent = 'Ouvrir'; inp.select();
      }
    });
    setTimeout(() => inp.focus(), 50);
  }
  (async () => {
    if (!RAW) { resolveReady(); return; }
    if (!RAW.enc) { D = RAW; resolveReady(); return; }
    const saved = store.get();
    step(saved ? 'code mémorisé trouvé, déchiffrement' : 'écran du code d’accès');
    if (saved) {
      try { D = await decrypt(RAW.enc, saved); step('déchiffré avec le code mémorisé'); resolveReady(); return; }
      catch (e) { step('code mémorisé refusé : ' + (e && e.message || e)); store.del(); lockScreen('Le code a changé. Saisis le nouveau code.'); return; }
    }
    lockScreen('');
  })();

  function docsOf() {
    const docs = {};
    if (D && D.snapshot) {
      if (D.project) docs['meta/project'] = D.project;
      const c = D.current || {};
      docs['meta/current'] = { versionId: 'equipe', assetId: 'equipe', createdAt: c.createdAt || D.exportedAt };
      docs['versions/equipe'] = { assetId: 'equipe', createdAt: c.createdAt || D.exportedAt, note: c.note || '', depName: c.depName || '', pdfName: c.pdfName || '', count: c.count };
    }
    return docs;
  }
  let docs = {};
  ready.then(() => { docs = docsOf(); });
  const snapOf = p => ({ id: p.split('/').pop(), exists: p in docs, data: () => docs[p], metadata: { fromCache: false, hasPendingWrites: false } });
  const refuse = async () => { const e = new Error('lecture seule'); e.code = 'invalid_argument'; throw e; };
  const docRef = p => ({ path: p, id: p.split('/').pop(), get: async () => { await ready; return snapOf(p); }, set: refuse, update: refuse, delete: refuse,
    onSnapshot(next) { ready.then(() => next(snapOf(p))); return () => {}; } });
  const query = c => ({ where: () => query(c), orderBy: () => query(c), limit: () => query(c),
    get: async () => { await ready; return run(c); }, onSnapshot(next) { ready.then(() => next(run(c))); return () => {}; } });
  function run(c) { const ds = Object.keys(docs).filter(k => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(snapOf); return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: {} }; }
  const db = { doc: docRef, collection: c => Object.assign(query(c), { path: c, doc: id => docRef(c + '/' + id), add: refuse }) };
  const user = { isOwner: async () => false, canEdit: async () => false, can: async () => false };
  window.claude = { use: async n => { await ready; return n === 'db' ? db : n === 'user' ? user : null; } };
  // ----- appels au script Google (FDS, fiches décors), protégés par le jeton du fichier chiffré -----
  const gs = () => window.google && google.script && google.script.run;
  const call = (fn, args) => new Promise((res, rej) => {
    if (!gs()) { rej(new Error('Disponible uniquement dans la page équipe Google.')); return; }
    ready.then(() => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; rej(new Error('le script Google ne répond pas')); } }, 60000);
      const ok = v => { if (!done) { done = true; clearTimeout(timer); res(v); } };
      const ko = e => { if (!done) { done = true; clearTimeout(timer); rej(e instanceof Error ? e : new Error(String(e && e.message || e))); } };
      try {
        const runner = google.script.run.withSuccessHandler(ok).withFailureHandler(ko);
        runner[fn].apply(runner, [(D && D.serverToken) || ''].concat(args));
      } catch (e) { ko(e); }
    });
  });
  window.__server = {
    available: () => !!gs(),
    listFDS: () => call('listFDS', []),
    getFDS: id => call('getFDS', [id]),
    saveParsedFDS: (id, updated, json) => call('saveParsedFDS', [id, updated, json]),
    getDecors: () => call('getDecors', []),
    saveDecor: (key, fields, author, base) => call('saveDecor', [key, fields, author, base]),
    addRemark: (author, about, message) => call('addRemark', [author, about, message]),
  };
  // pdf.js pour lire les FDS : chargé à la demande depuis cdnjs
  window.__loadPdf = () => new Promise((res, rej) => {
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    const sc = document.createElement('script'); sc.src = base + 'pdf.min.js';
    sc.onload = async () => {
      try { const t = await (await fetch(base + 'pdf.worker.min.js')).text(); window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([t], { type: 'text/javascript' })); }
      catch (e) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js'; }
      res();
    };
    sc.onerror = () => rej(new Error('lecteur PDF indisponible'));
    document.head.appendChild(sc);
  });
  window.__team = {
    getSnapshot: async () => { await ready; return (D && D.snapshot) || null; },
    encrypted: !!(RAW && RAW.enc),
    forget: () => { store.del(); },
  };

  // ----- nouvelle version déposée sur le Drive (uniquement dans Google Apps Script) -----
  let served = window.__DEP_SERVED_VERSION || null, shown = false, last = 0;
  function showUpdate(url) {
    if (shown) return; shown = true;
    const box = document.createElement('div');
    box.className = 'lock';
    box.innerHTML = '<form><h2>Nouvelle version</h2><p class="hint" style="margin:0">Le dépouillement a été mis à jour. Charge la nouvelle version pour continuer.</p>'
      + (url ? '<a class="btn primary" target="_top" id="updGo"></a>' : '<p class="err">Recharge la page pour voir la nouvelle version.</p>') + '</form>';
    if (url) { const a = box.querySelector('#updGo'); a.href = url; a.textContent = 'Charger la nouvelle version'; }
    document.body.appendChild(box);
  }
  function check() {
    const g = window.google && google.script && google.script.run;
    if (!g || shown) return;
    const now = Date.now(); if (now - last < 20000) return; last = now;
    google.script.run.withSuccessHandler(v => {
      if (!v || !v.updated) return;
      if (!served) { served = v.updated; return; }
      if (v.updated !== served) showUpdate(v.url);
    }).withFailureHandler(() => {}).getVersion();
  }
  setTimeout(check, 1500);
  setInterval(() => { if (!document.hidden) check(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('focus', check);
})();
</script>
"""
rep('<script src="parser.js"></script>\n<script src="numbers-colors.js"></script>\n<script src="fds.js"></script>', '<script>\n' + parser + '\n</script>\n' + adapter)
diag=open(root+'src/diag.js',encoding='utf-8').read()
assert '</script' not in diag.lower()
head = '<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<script>\n' + diag + '\n</script>\n'
i = src.index('<header class="top">')
out = head + src[:i] + '</head>\n<body>\n' + src[i:] + '\n</body>\n</html>\n'
# Google Apps Script retire les commentaires des scripts en servant la page, et coupe du code qu'il prend à tort
# pour un commentaire (par exemple « // » dans une adresse https). Les scripts (sauf le diagnostic, en tête) sont
# donc stockés en base64 dans des blocs texte que Google ne touche pas, puis exécutés dans l'ordre par un chargeur
# écrit sans commentaire ni « // ».
import base64, re
first = [True]
def encode_script(m):
    code = m.group(1)
    if first[0]:
        first[0] = False
        return m.group(0)
    return '<script type="text/plain" data-js="1">' + base64.b64encode(code.encode('utf-8')).decode('ascii') + '</script>'
out = re.sub(r'<script>(.*?)</script>', encode_script, out, flags=re.S)
loader = ('<script>(function(){var l=document.querySelectorAll("script[data-js]");'
          'for(var i=0;i<l.length;i++){var b=atob(l[i].textContent.replace(/\\s+/g,""));var u=new Uint8Array(b.length);'
          'for(var j=0;j<b.length;j++)u[j]=b.charCodeAt(j);var s=document.createElement("script");'
          's.textContent=new TextDecoder("utf-8").decode(u);document.body.appendChild(s);}})();</script>')
assert '//' not in loader and '/*' not in loader
out = out.replace('\n</body>', '\n' + loader + '\n</body>')
assert out.count('__TEAM_DATA__') == 1
open(sys.argv[1], 'w', encoding='utf-8').write(out)
print('ok', len(out))
