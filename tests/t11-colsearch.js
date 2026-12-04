const { chromium } = require('playwright'); const XLSX = require('/home/claude/proto/node_modules/xlsx'); const fs = require('fs');
const OUT = '/tmp/claude-0/-home-claude/f22b8d94-5182-5b11-a160-fce25f6ce71a/scratchpad/';
// H24 + colonne ANIMATION
const wb = XLSX.read(fs.readFileSync('/home/claude/work/orig.numbers'));
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
rows[0].splice(8, 0, 'ANIMATION');
const anim = { 2: 'Écran ordinateur avec dossier animé', 13: 'Moniteur cardiaque animé', 30: 'Visio AKIM sur téléphone', 41: 'SMS qui arrive' };
for (let r = 1; r < rows.length; r++) rows[r].splice(8, 0, anim[r] || '');
const out = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(out, XLSX.utils.aoa_to_sheet(rows), 'Dépouillement');
XLSX.writeFile(out, OUT + 'h24-animation.xlsx');
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ offline: true, viewport: { width: 390, height: 844 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///home/claude/dep/dist/Depouillement-hors-ligne.html'); await p.waitForTimeout(500);
  await p.click('#btnImport'); await p.setInputFiles('#fileDep', OUT + 'h24-animation.xlsx');
  await p.click('#impAnalyse'); await p.waitForSelector('#impPublish:not([disabled])'); await p.click('#impPublish'); await p.waitForTimeout(1200);
  for (const q of ['animation', 'Animations', 'accessoire', 'questions', 'sfx', 'véhicule', 'babyphone']) {
    await p.fill('#q', q); await p.waitForTimeout(300);
    const sum = await p.textContent('.summary').catch(async () => (await p.textContent('main')).slice(0, 80));
    const first = await p.$eval('.results .result', e => e.textContent.replace(/\s+/g, ' ').slice(0, 110)).catch(() => '-');
    console.log(q.padEnd(11), '|', sum.replace(/\s+/g, ' ').trim(), '|', first);
  }
  await p.fill('#q', 'animation'); await p.waitForTimeout(300); await p.screenshot({ path: OUT + 'colsearch.png' });
  console.log('débordement :', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), '| erreurs :', errs);
  await b.close();
})();
