const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const blobs = {};
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/_blob/')) { const b = blobs[req.url.slice(7)]; if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200, {'content-type':'application/json'}); return res.end(b); }
  if (req.method === 'POST' && req.url === '/_up') { let d=''; req.on('data',c=>d+=c); req.on('end',()=>{ const id=Math.random().toString(16).slice(2).padEnd(32,'0'); blobs[id]=d; res.end(id); }); return; }
  let p = path.join(__dirname, 'site', req.url.split('?')[0].split('#')[0]); if (p.endsWith('/')) p += 'index.html';
  if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(p);
  if (p.endsWith('index.html')) body = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>' + body + '</body></html>';
  res.writeHead(200, {'content-type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/javascript'}); res.end(body);
}).listen(8765);
const mock = () => {
  const docs = {}; const subs = [];
  const notify = () => subs.forEach(f => f());
  const snapOf = p => ({ id: p.split('/').pop(), exists: p in docs, data: () => docs[p], metadata: {} });
  const docRef = p => ({ path: p, id: p.split('/').pop(), get: async () => snapOf(p), set: async d => { docs[p] = JSON.parse(JSON.stringify(d)); notify(); }, update: async d => { Object.assign(docs[p], d); notify(); }, delete: async () => { delete docs[p]; notify(); },
    onSnapshot(next) { const f = () => next(snapOf(p)); subs.push(f); setTimeout(f, 0); return () => {}; } });
  const q = (c, ob) => ({ where: () => q(c, ob), limit: () => q(c, ob), orderBy: (f, d) => q(c, [f, d]),
    onSnapshot(next) { const f = () => { let ds = Object.keys(docs).filter(k => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(snapOf); if (ob) ds.sort((a, b) => (a.data()[ob[0]] < b.data()[ob[0]] ? -1 : 1) * (ob[1] === 'desc' ? -1 : 1)); next({ docs: ds, size: ds.length, empty: !ds.length }); }; subs.push(f); setTimeout(f, 0); return () => {}; } });
  const col = c => Object.assign(q(c), { path: c, doc: id => docRef(c + '/' + (id || Math.random().toString(36).slice(2))) });
  const caps = {
    db: { doc: docRef, collection: col },
    user: { isOwner: async () => !window.__viewer, canEdit: async () => !window.__viewer },
    assets: { upload: async blob => { const t = await blob.text(); const id = await (await fetch('/_up', { method: 'POST', body: t })).text(); return { id, url: '/_blob/' + id, sizeBytes: t.length, contentType: 'application/json' }; } },
  };
  window.__docs = docs;
  window.claude = { use: async n => (window.__viewer && n === 'assets') ? null : caps[n] || null };
};
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ path: 'node_modules/xlsx/dist/xlsx.full.min.js', contentType: 'application/javascript' }));
  await page.addInitScript(mock);
  await page.goto('http://localhost:8765/');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/0-empty.png' });
  await page.click('#btnImport');
  await page.setInputFiles('#fileDep', '../work/orig.numbers');
  await page.setInputFiles('#filePdf', 'faux-scenario.pdf');
  await page.fill('#impNote', 'Test');
  await page.fill('#ipTitle', 'H24'); await page.fill('#ipv0', 'Réal test'); await page.screenshot({ path: 'shots/1b-import-form.png' });
  await page.click('#impAnalyse');
  await page.waitForSelector('#impPublish:not([disabled])', { timeout: 30000 }).catch(() => {});
  console.log('LOG:', await page.textContent('#impLog'));
  console.log('PREVIEW:', (await page.textContent('#impPreview')).replace(/\s+/g, ' ').slice(0, 600));
  await page.screenshot({ path: 'shots/1-import.png' });
  await page.click('#impPublish');
  await page.waitForTimeout(1500);
  await page.fill('#q', 'téléphone');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'shots/2-search.png', fullPage: false });
  console.log('SUMMARY:', await page.textContent('.summary'));
  await page.fill('#q', '25 b'); await page.press('#q', 'Enter'); await page.waitForTimeout(300);
  console.log('HASH', await page.evaluate(() => location.hash));
  await page.screenshot({ path: 'shots/3-seq.png' });
  for (const v of ['sequences', 'decors', 'chiffres', 'questions', 'projet']) { await page.evaluate(v => location.hash = v, v); await page.waitForTimeout(300); await page.screenshot({ path: `shots/4-${v}.png` }); }
  console.log('colored cells', await page.evaluate(() => { location.hash='sequences'; return new Promise(r=>setTimeout(()=>r(document.querySelectorAll('table.dep td.colored').length+' / th '+document.querySelectorAll('table.dep th.colored').length),300)); }));
  console.log('project title', await page.textContent('#projTitle'));
  await page.evaluate(() => location.hash = 'chiffres'); await page.waitForTimeout(300);
  await page.click('.pleg button >> nth=0'); await page.waitForTimeout(300);
  console.log('pie click ->', await page.evaluate(() => location.hash), await page.textContent('.view-title .hint'));
  // mobile viewer
  const m = await b.newContext({ ...devices['iPhone 13'] });
  const mp = await m.newPage(); mp.on('pageerror', e => errs.push('M:' + e.message));
  const snapDocs = await page.evaluate(() => JSON.stringify(window.__docs));
  await mp.addInitScript(([mock, d]) => { eval('(' + mock + ')()'); window.__viewer = true; Object.assign(window.__docs, JSON.parse(d)); }, [mock.toString(), snapDocs]);
  await mp.goto('http://localhost:8765/#recherche'); await mp.waitForTimeout(800);
  await mp.fill('#q', 'babyphone'); await mp.waitForTimeout(400);
  await mp.screenshot({ path: 'shots/5-m-search.png' });
  await mp.evaluate(() => location.hash = 'seq-25B'); await mp.waitForTimeout(300);
  await mp.screenshot({ path: 'shots/6-m-seq.png' });
  await mp.evaluate(() => location.hash = 'chiffres'); await mp.waitForTimeout(300);
  await mp.screenshot({ path: 'shots/7-m-chiffres.png', fullPage: true });
  await mp.evaluate(() => location.hash = 'questions'); await mp.waitForTimeout(300);
  await mp.screenshot({ path: 'shots/8-m-questions.png' });
  await mp.evaluate(() => location.hash = 'sequences'); await mp.waitForTimeout(300);
  console.log('mobile overflow tableau', await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  console.log('mobile overflow', await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  console.log('import btn hidden for viewer', await mp.evaluate(() => document.querySelector('#btnImport').hidden));
  console.log('ERRORS', errs);
  await b.close(); srv.close();
})();
