const { chromium, webkit } = require('playwright');
(async () => {
  for (const [name, bt] of [['chromium', chromium], ['webkit', webkit]]) {
    let b; try { b = await bt.launch(); } catch (e) { console.log(name, 'indisponible'); continue; }
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, offline: true });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    let req = 0; page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) { req++; console.log('REQ', r.url()); } });
    const url = 'file://' + __dirname + '/offline/Depouillement-hors-ligne.html';
    await page.goto(url); await page.waitForTimeout(800);
    console.log(name, 'état initial:', (await page.textContent('main')).trim().slice(0, 60));
    await page.click('#btnImport');
    await page.setInputFiles('#fileDep', '../work/orig.numbers');
    await page.setInputFiles('#filePdf', 'faux-scenario.pdf');
    await page.click('#impAnalyse');
    await page.waitForSelector('#impPublish:not([disabled])', { timeout: 30000 }).catch(() => {});
    console.log(name, 'analyse:', await page.textContent('#impLog'));
    await page.click('#impPublish'); await page.waitForTimeout(1500);
    await page.reload(); await page.waitForTimeout(1000);
    console.log(name, 'après rechargement:', await page.textContent('#projSub'));
    await page.fill('#q', 'babyphone'); await page.waitForTimeout(400);
    console.log(name, 'recherche:', await page.textContent('.summary'));
    await page.evaluate(() => location.hash = 'projet'); await page.waitForTimeout(300);
    console.log(name, 'stockage:', await page.evaluate(() => window.__offline.modeLabel()).then(s => s.slice(0, 70)));
    await page.screenshot({ path: 'shots/off-' + name + '.png' });
    console.log(name, 'requêtes réseau:', req, 'erreurs:', errs);
    await b.close();
  }
})();
