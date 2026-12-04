const { chromium, devices } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ offline: true, acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///home/claude/proto/offline/Depouillement-hors-ligne.html'); await p.waitForTimeout(500);
  await p.click('#btnImport'); await p.setInputFiles('#fileDep', '../work/orig.numbers'); await p.setInputFiles('#filePdf', 'faux-scenario.pdf');
  await p.fill('#ipTitle', 'H24'); await p.fill('#ipv0', 'Réal test');
  await p.click('#impAnalyse'); await p.waitForSelector('#impPublish:not([disabled])'); await p.click('#impPublish'); await p.waitForTimeout(1200);
  console.log('log:', await p.textContent('#impLog'));
  await p.evaluate(() => location.hash = 'projet'); await p.waitForTimeout(300);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportTeam"]')]);
  await dl.saveAs('offline/Depouillement-equipe.html'); await p.waitForTimeout(300);
  console.log('export:', dl.suggestedFilename(), await p.textContent('#exportMsg'), fs.statSync('offline/Depouillement-equipe.html').size);
  // 1) ouverture locale
  const t = await (await b.newContext({ offline: true })).newPage(); t.on('pageerror', e => errs.push('T:' + e.message));
  let net = 0; t.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) net++; });
  await t.goto('file:///home/claude/proto/offline/Depouillement-equipe.html'); await t.waitForTimeout(500);
  console.log('local:', await t.textContent('#projTitle'), '|', await t.textContent('#projSub'), '| import caché:', await t.evaluate(() => document.querySelector('#btnImport').hidden));
  await t.fill('#q', 'babyphone'); await t.waitForTimeout(300); console.log('recherche:', await t.textContent('.summary'), 'réseau:', net);
  // 2) dans un iframe sandbox type Apps Script, taille iPhone
  const m = await (await b.newContext({ ...devices['iPhone 13'], offline: true })).newPage(); m.on('pageerror', e => errs.push('M:' + e.message));
  const html = fs.readFileSync('offline/Depouillement-equipe.html', 'utf8');
  await m.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe id="f" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"></iframe>');
  await m.evaluate(h => { document.getElementById('f').srcdoc = h; }, html); await m.waitForTimeout(800);
  const fr = m.frame({ url: /about:srcdoc/ }) || m.frames()[1];
  await fr.fill('#q', '25 b'); await fr.press('#q', 'Enter'); await fr.waitForTimeout(300);
  console.log('iframe hash:', await fr.evaluate(() => location.hash), '| vue:', (await fr.textContent('main')).trim().slice(0, 60).replace(/\s+/g, ' '));
  await fr.evaluate(() => location.hash = 'sequences'); await fr.waitForTimeout(300);
  await m.screenshot({ path: 'shots/team-iframe.png' });
  console.log('erreurs:', errs);
  await b.close();
})();
