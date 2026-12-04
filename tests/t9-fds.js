const { chromium, devices } = require('playwright'); const fs = require('fs');
const PDFB64 = fs.readFileSync('/home/claude/fds/fds-j18.pdf').toString('base64');
const mockGoogle = (pdfB64) => {
  const store = { parsed: {}, decors: {} };
  const files = [{ id: 'f18', name: 'H24 - FDS J18 jeudi 9 avril.pdf', updated: '2026-04-08T15:37:10.000Z', url: 'https://drive.google.com/file/d/f18/view' }];
  async function check(token) {
    const th = JSON.parse(document.getElementById('teamdata').textContent).tokenHash;
    const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token || ''))), b => b.toString(16).padStart(2, '0')).join('');
    if (h !== th) throw new Error('Accès refusé');
  }
  const api = {
    getVersion: async () => ({ updated: 'v1', url: 'https://script.google.com/x/exec' }),
    listFDS: async (t) => { await check(t); window.__calls = (window.__calls || 0) + 1; return { files, parsed: Object.assign({}, store.parsed) }; },
    getFDS: async (t, id) => { await check(t); window.__pdfDownloads = (window.__pdfDownloads || 0) + 1; return pdfB64; },
    saveParsedFDS: async (t, id, u, json) => { await check(t); store.parsed[id] = json; return true; },
    getDecors: async (t) => { await check(t); return JSON.parse(JSON.stringify(store.decors)); },
    saveDecor: async (t, key, fields, author, base) => { await check(t); const cur = store.decors[key];
      if (cur ? (base || '') !== cur.updatedAt : !!base) return { conflict: true, current: cur || null };
      const rec = Object.assign({}, fields, { updatedAt: new Date().toISOString(), updatedBy: author }); store.decors[key] = rec; return { ok: true, record: rec }; },
  };
  window.__store = store;
  function Runner(h) { this.h = h || {}; }
  Runner.prototype.withSuccessHandler = function (f) { return new Runner(Object.assign({}, this.h, { ok: f })); };
  Runner.prototype.withFailureHandler = function (f) { return new Runner(Object.assign({}, this.h, { ko: f })); };
  Object.keys(api).forEach(name => { Runner.prototype[name] = function (...args) { if (!(this instanceof Runner)) throw new TypeError('appel sans contexte'); const h = this.h; api[name](...args).then(r => h.ok && h.ok(r), e => h.ko && h.ko(e)); }; });
  const mk = h => new Runner(h);
  window.__DEP_SERVED_VERSION = 'v1';
  window.google = { script: { run: mk({}) } };
};
(async () => {
  const b = await chromium.launch(); const errs = [];
  // 1) export depuis l'outil
  const ctx = await b.newContext({ offline: true, acceptDownloads: true });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///home/claude/dep/dist/Depouillement-hors-ligne.html'); await p.waitForTimeout(500);
  await p.click('#btnImport'); await p.setInputFiles('#fileDep', '/home/claude/work/orig.numbers'); await p.fill('#ipTitle', 'H24');
  await p.click('#impAnalyse'); await p.waitForSelector('#impPublish:not([disabled])'); await p.click('#impPublish'); await p.waitForTimeout(1200);
  await p.evaluate(() => location.hash = 'projet'); await p.waitForTimeout(300);
  await p.fill('#teamCode', 'lola-lila-2026');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportTeam"]')]);
  await dl.saveAs('/home/claude/dep/dist/test-equipe.html');
  const team = fs.readFileSync('/home/claude/dep/dist/test-equipe.html', 'utf8');
  console.log('export: jeton présent', /"tokenHash":"[0-9a-f]{64}"/.test(team));
  // 2) page équipe simulée (Apps Script), iPhone
  // imitation brutale du nettoyage de Google : commentaires et tout « // » jusqu'à la fin de ligne retirés des scripts en clair
  const brutal = team.replace(/<script>([\s\S]*?)<\/script>/g, (m, code) => '<script>' + code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '') + '</script>');
  const sim = brutal.replace('<head>', '<head>\n<script>(' + mockGoogle.toString() + ')(' + JSON.stringify(PDFB64) + ')</script>');
  const mctx = await b.newContext({ ...devices['iPhone 13'] });
  await mctx.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ path: '/home/claude/proto/node_modules/pdfjs-dist/build/' + r.request().url().split('/').pop(), contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' } }));
  const m = await mctx.newPage(); m.on('pageerror', e => console.log('ERR', e.message)); m.on('console', c => { if (c.type() === 'error' || c.type() === 'warning') console.log('CONSOLE', c.text()); });
  const http = require('http');
  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/team')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(sim); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe id="f" src="/team" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"></iframe>');
  }).listen(8766);
  await m.goto('http://localhost:8766/'); await m.waitForTimeout(1000);
  const fr = m.frames()[1]; fr.on && 0;
  await fr.fill('#lockCode', 'lola-lila-2026'); await fr.click('#lockGo'); await fr.waitForTimeout(1500); console.log('verrou:', await fr.textContent('#lockErr').catch(()=>'(fermé)'), 'secure', await fr.evaluate(()=>window.isSecureContext));
  await fr.waitForFunction(() => window.S === undefined || true); await fr.waitForTimeout(2500);
  console.log('onglet FDS visible:', await fr.evaluate(() => !document.getElementById('tabFds').hidden));
  await fr.evaluate(() => location.hash = 'fds');
  await fr.waitForSelector('.daycard', { timeout: 30000 }).catch(() => {});
  console.log('FDS liste:', (await fr.textContent('main')).replace(/\s+/g, ' ').slice(0, 260));
  console.log('téléchargements PDF:', await fr.evaluate(() => window.__pdfDownloads), '| résultat gardé côté serveur:', await fr.evaluate(() => !!window.__store.parsed.f18));
  await m.screenshot({ path: 'shots/fds-list.png' });
  await fr.evaluate(() => location.hash = 'fds-2026-04-09'); await fr.waitForTimeout(500);
  console.log('jour:', (await fr.textContent('main')).replace(/\s+/g, ' ').slice(0, 400));
  await m.screenshot({ path: 'shots/fds-day.png' });
  await fr.evaluate(() => window.scrollTo(0, 1100)); await fr.waitForTimeout(200); await m.screenshot({ path: 'shots/fds-day2.png' });
  await fr.evaluate(() => window.scrollTo(0, 2100)); await fr.waitForTimeout(200); await m.screenshot({ path: 'shots/fds-day3.png' });
  await fr.evaluate(() => location.hash = 'fds'); await fr.waitForTimeout(300); await (await fr.$('.daycard:has(.dpdf)')).screenshot({ path: 'shots/card-pdf.png' });
  console.log('liens PDF dans la liste :', await fr.evaluate(() => { location.hash = 'fds'; return new Promise(r => setTimeout(() => r(document.querySelectorAll('.daycard .dpdf').length), 300)); }));
  await fr.evaluate(() => location.hash = 'fds-2026-04-09'); await fr.waitForTimeout(300);
  // séquence 39 -> lien tournage
  await fr.evaluate(() => location.hash = 'seq-39'); await fr.waitForTimeout(400);
  console.log('séquence 39:', await fr.textContent('.infobar').catch(() => 'pas de barre'));
  // fiche décor : enregistrer l'adresse depuis la FDS
  await fr.evaluate(() => location.hash = 'fds-2026-04-09'); await fr.waitForTimeout(300);
  await fr.click('[data-act="useAddr"]'); await fr.waitForTimeout(400);
  console.log('adresse enregistrée:', JSON.stringify(await fr.evaluate(() => window.__store.decors)));
  await fr.evaluate(() => location.hash = 'decor-appartement-edgar'); await fr.waitForTimeout(400);
  await fr.click('[data-act="editDecor"]'); await fr.fill('#df-parking', 'Parking Ecole Militaire, niveau -2'); await fr.fill('#df-author', 'Corentin');
  // conflit : quelqu'un modifie entre-temps
  await fr.evaluate(() => { const k = 'appartement edgar'; window.__store.decors[k] = Object.assign({}, window.__store.decors[k], { contact: 'Gardien 06 00 00 00 00', updatedAt: '2099-01-01T00:00:00Z', updatedBy: 'Fabrice' }); });
  await fr.click('[data-act="saveDecor"]'); await fr.waitForTimeout(400);
  console.log('conflit:', await fr.textContent('.log.err').catch(() => 'pas de message'));
  await fr.fill('#df-parking', 'Parking Ecole Militaire, niveau -2'); await fr.click('[data-act="saveDecor"]'); await fr.waitForTimeout(400);
  console.log('après 2e essai:', await fr.textContent('.decorinfo').then(t => t.replace(/\s+/g, ' ').slice(0, 300)));
  await m.screenshot({ path: 'shots/decor-page.png' });
  // rechargement : la FDS ne doit plus être retéléchargée (résultat partagé)
  const before = await fr.evaluate(() => window.__pdfDownloads);
  console.log('PDF téléchargés avant rechargement:', before);
  console.log('erreurs:', errs);
  await b.close(); srv.close();
})();
