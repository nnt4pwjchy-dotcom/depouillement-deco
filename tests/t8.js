const { chromium, devices } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ offline: true, acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///home/claude/proto/offline/Depouillement-hors-ligne.html'); await p.waitForTimeout(500);
  await p.click('#btnImport'); await p.setInputFiles('#fileDep', '../work/orig.numbers'); await p.setInputFiles('#filePdf', 'faux-scenario.pdf');
  await p.fill('#ipTitle', 'H24');
  await p.click('#impAnalyse'); await p.waitForSelector('#impPublish:not([disabled])'); await p.click('#impPublish'); await p.waitForTimeout(1200);
  await p.evaluate(() => location.hash = 'projet'); await p.waitForTimeout(300);
  await p.click('[data-act="exportTeam"]'); await p.waitForTimeout(300); console.log('sans code:', await p.textContent('#exportMsg'));
  await p.fill('#teamCode', 'abc'); await p.click('[data-act="exportTeam"]'); await p.waitForTimeout(300); console.log('code court:', await p.textContent('#exportMsg'));
  await p.fill('#teamCode', 'lola-lila-2026');
  let [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportTeam"]')]);
  await dl.saveAs('offline/Depouillement-equipe.html'); await p.waitForTimeout(300);
  console.log('export:', await p.textContent('#exportMsg'));
  // réexport en laissant le champ vide (garde le code)
  await p.evaluate(() => { location.hash = 'chiffres'; }); await p.waitForTimeout(200); await p.evaluate(() => { location.hash = 'projet'; }); await p.waitForTimeout(300);
  console.log('placeholder:', await p.getAttribute('#teamCode', 'placeholder'));
  [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportTeam"]')]); await dl.saveAs('offline/equipe-2.html');
  const html = fs.readFileSync('offline/Depouillement-equipe.html', 'utf8');
  console.log('texte en clair absent:', !/babyphone|MELANIE|APPARTEMENT EDGAR/.test(html), 'taille', html.length);
  // ouverture équipe
  const tctx = await b.newContext({ offline: true }); const t = await tctx.newPage(); t.on('pageerror', e => errs.push('T:' + e.message));
  await t.goto('file:///home/claude/proto/offline/Depouillement-equipe.html'); await t.waitForTimeout(400);
  console.log('verrou:', await t.isVisible('.lock'));
  await t.fill('#lockCode', 'mauvais'); await t.click('#lockGo'); await t.waitForTimeout(1500); console.log('mauvais code:', await t.textContent('#lockErr'));
  await t.fill('#lockCode', 'lola-lila-2026'); await t.click('#lockGo'); await t.waitForTimeout(2000);
  console.log('ouvert:', !(await t.isVisible('.lock')), await t.textContent('#projTitle'), '|', await t.textContent('#projSub'));
  await t.reload(); await t.waitForTimeout(2000); console.log('mémorisé après rechargement:', !(await t.$('.lock')), await t.textContent('#projTitle'));
  await t.screenshot({ path: 'shots/team-open.png' });
  // fichier réexporté (même code) s'ouvre avec le code mémorisé
  await t.goto('file:///home/claude/proto/offline/equipe-2.html'); await t.waitForTimeout(2000);
  console.log('réexport, autre fichier:', (await t.$('.lock')) ? 'verrou (stockage différent par fichier)' : 'ouvert');
  // simulation Apps Script : version servie A, serveur répond B
  const m = await (await b.newContext({ ...devices['iPhone 13'], offline: true })).newPage(); m.on('pageerror', e => errs.push('M:' + e.message));
  const sim = html.replace('<head>', `<head>\n<script>window.__DEP_SERVED_VERSION="A";window.google={script:{run:(function mk(h){const o={withSuccessHandler:f=>mk(Object.assign({},h,{ok:f})),withFailureHandler:f=>mk(Object.assign({},h,{ko:f})),getVersion:()=>setTimeout(()=>h.ok&&h.ok({updated:"B",url:"https://script.google.com/macros/s/x/exec"}),50)};return o;})({})}};</script>`);
  await m.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe id="f" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"></iframe>');
  await m.evaluate(h => { document.getElementById('f').srcdoc = h; }, sim); await m.waitForTimeout(800);
  const fr = m.frames()[1];
  await fr.waitForTimeout(2500);
  console.log('fenêtres:', await fr.$$eval('.lock h2', x => x.map(e => e.textContent)), await fr.getAttribute('#updGo', 'href'));
  await m.screenshot({ path: 'shots/team-update.png' });
  console.log('erreurs:', errs);
  await b.close();
})();
