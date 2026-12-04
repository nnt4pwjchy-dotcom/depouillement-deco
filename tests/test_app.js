// Tests de l'app (index.html) dans Chromium, avec Google et le script simulés.
// Lancer : node tests/test_app.js   (PW_CHROMIUM=/chemin/chrome pour un autre navigateur)
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const APP = path.join(__dirname, '..', 'docs');
const SCRIPT_URL = 'https://script.test/macros/s/X/exec';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = email => b64({ alg: 'RS256' }) + '.' + b64({ email }) + '.sig';

const GSI_STUB = `window.google={accounts:{id:{
  initialize:function(o){window.__cb=o.callback},
  renderButton:function(el){var b=document.createElement('button');b.id='fakeg';b.textContent='Google';
    b.onclick=function(){window.__cb({credential:window.__next})};el.appendChild(b)},
  prompt:function(){}, disableAutoSelect:function(){window.__disabled=true}}}};`;

function reponseScript(corps) {
  const email = JSON.parse(Buffer.from(corps.idToken.split('.')[1], 'base64url')).email;
  if (email === 'admin@test.fr') return { ok: true, email, role: 'administrateur', version: 'jalon0-1', dureeScriptMs: 120,
    colonnes: ['SEQUENCE', 'DECOR', 'ACCESSOIRES'],
    lignes: [{ ligne: 2, cellules: ['101', 'COMMISSARIAT FICTIF', '<b>Dossiers</b>'] }, { ligne: 3, cellules: ['102', 'PARKING', ''] }] };
  if (email === 'vieux@test.fr') return { ok: false, code: 'JETON_EXPIRE', message: 'Connexion expirée, reconnecte-toi.' };
  return { ok: false, code: 'NON_AUTORISE', email, message: 'non autorisé' };
}

async function preparer(page, config) {
  await page.route('https://app.test/**', r => {
    const f = new URL(r.request().url()).pathname.replace(/^\//, '') || 'index.html';
    if (f.startsWith('config.js') && config) return r.fulfill({ body: config, contentType: 'text/javascript' });
    r.fulfill({ body: fs.readFileSync(path.join(APP, f)), contentType: f.endsWith('.js') ? 'text/javascript' : 'text/html' });
  });
  await page.route('https://accounts.google.com/**', r => r.fulfill({ body: GSI_STUB, contentType: 'text/javascript' }));
  await page.route(SCRIPT_URL, r => r.fulfill({ body: JSON.stringify(reponseScript(JSON.parse(r.request().postData()))),
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
}

(async () => {
  const opts = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
  const browser = await chromium.launch(opts);
  let ok = 0, ko = 0;
  const test = (nom, cond) => { if (cond) ok++; else { ko++; console.log('ÉCHEC : ' + nom); } };
  const CONF = `window.DEP_CONFIG={CLIENT_ID:'c.apps.googleusercontent.com',SCRIPT_URL:'${SCRIPT_URL}'};`;

  for (const [nom, ctxOpts] of [['ordinateur', { viewport: { width: 1200, height: 800 } }], ['iPhone', devices['iPhone 13']]]) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const erreurs = [];
    page.on('pageerror', e => erreurs.push(e.message));
    await preparer(page, CONF);
    await page.goto('https://app.test/index.html');
    await page.waitForSelector('#fakeg');
    test(nom + ' : bouton de connexion affiché', await page.isVisible('#login'));

    await page.evaluate(j => { window.__next = j; }, jwt('admin@test.fr'));
    await page.click('#fakeg');
    await page.waitForSelector('#data:not([hidden])');
    test(nom + ' : rôle affiché', (await page.textContent('#role')).includes('administrateur'));
    test(nom + ' : 2 lignes lues', (await page.textContent('#count')).startsWith('2 lignes'));
    const visible = nom === 'iPhone' ? '#list' : '#table';
    const txt = await page.textContent(visible);
    test(nom + ' : texte des cellules tel quel (HTML échappé)', txt.includes('<b>Dossiers</b>') && txt.includes('COMMISSARIAT FICTIF'));
    test(nom + ' : la bonne présentation est visible', await page.isVisible(visible));
    test(nom + ' : durée affichée', /réponse en \d+,\d s/.test(await page.textContent('#timing')));
    if (nom === 'iPhone') {
      const largeur = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      test('iPhone : pas de défilement horizontal', largeur);
      const petits = await page.$$eval('button', bs => bs.filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).length);
      test('iPhone : boutons de 44 px minimum', petits === 0);
      await page.screenshot({ path: path.join(require('os').tmpdir(), 'capture-iphone.png'), fullPage: true });
    }

    await page.click('#logout');
    test(nom + ' : déconnexion', await page.isVisible('#login') && !(await page.isVisible('#data')) && await page.evaluate(() => window.__disabled));

    await page.evaluate(j => { window.__next = j; }, jwt('intrus@test.fr'));
    await page.click('#fakeg');
    await page.waitForSelector('#status.msg-ko');
    const st = await page.textContent('#status');
    test(nom + ' : adresse non listée refusée', st.includes('Accès refusé') && st.includes('intrus@test.fr'));
    test(nom + ' : aucune ligne affichée après refus', !(await page.isVisible('#data')));
    test(nom + ' : on peut réessayer avec un autre compte', await page.isVisible('#login'));

    await page.evaluate(j => { window.__next = j; }, jwt('vieux@test.fr'));
    await page.click('#fakeg');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('JETON_EXPIRE'));
    test(nom + ' : jeton expiré : reconnexion proposée', await page.isVisible('#login'));
    test(nom + ' : diagnostic rempli', (await page.textContent('#diag')).includes('dureeTotaleMs'));
    test(nom + ' : aucune erreur JavaScript', erreurs.length === 0);
    await ctx.close();
  }

  // Connexion par redirection
  {
    const page = await browser.newPage();
    await preparer(page, CONF);
    let urlGoogle = null;
    await page.route('https://accounts.google.com/o/oauth2/**', r => { urlGoogle = r.request().url(); r.fulfill({ body: 'page Google', contentType: 'text/html' }); });
    await page.goto('https://app.test/index.html');
    await page.click('#redir');
    await page.waitForURL(/accounts\.google\.com\/o\/oauth2/);
    const u = new URL(urlGoogle);
    test('redirection : paramètres envoyés à Google', u.searchParams.get('response_type') === 'id_token' &&
      u.searchParams.get('redirect_uri') === 'https://app.test/index.html' && u.searchParams.get('scope') === 'openid email' &&
      u.searchParams.get('client_id') === 'c.apps.googleusercontent.com');
    const nonce = u.searchParams.get('nonce');
    const tok = b64({ alg: 'RS256' }) + '.' + b64({ email: 'admin@test.fr', nonce }) + '.sig';
    await page.goto('https://app.test/index.html#id_token=' + tok + '&authuser=0');
    await page.waitForSelector('#data:not([hidden])');
    test('redirection : lignes lues au retour', (await page.textContent('#count')).startsWith('2 lignes'));
    test('redirection : jeton retiré de l\'adresse', !page.url().includes('id_token'));
    test('redirection : méthode notée dans le diagnostic', (await page.textContent('#diag')).includes('redirection'));
    // Rejeu du même jeton (nonce déjà consommé) : refusé côté app
    await page.goto('about:blank');
    await page.goto('https://app.test/index.html#id_token=' + tok);
    await page.waitForSelector('#status.msg-ko');
    test('redirection : jeton rejoué refusé', (await page.textContent('#status')).includes('contrôle de sécurité'));
    test('redirection : bouton Google proposé après refus', await page.isVisible('#login'));
    await page.goto('about:blank');
    await page.goto('https://app.test/index.html#error=access_denied');
    await page.waitForSelector('#status.msg-ko');
    test('redirection : annulation affichée', (await page.textContent('#status')).includes('access_denied'));
    await page.close();
  }

  // Script injoignable
  {
    const page = await browser.newPage();
    await preparer(page, `window.DEP_CONFIG={CLIENT_ID:'c',SCRIPT_URL:'https://script.test/panne'};`);
    await page.route('https://script.test/panne', r => r.abort());
    await page.goto('https://app.test/index.html');
    await page.waitForSelector('#fakeg');
    await page.evaluate(j => { window.__next = j; }, jwt('admin@test.fr'));
    await page.click('#fakeg');
    await page.waitForSelector('#status.msg-ko');
    test('script injoignable : message clair', (await page.textContent('#status')).includes('ne répond pas'));
    await page.close();
  }
  // Réglages vides (config.js livré)
  {
    const page = await browser.newPage();
    await preparer(page, null);
    await page.goto('https://app.test/index.html');
    const conf = fs.readFileSync(path.join(APP, 'config.js'), 'utf8');
    if (/CLIENT_ID: ''/.test(conf)) test('réglages manquants signalés', await page.isVisible('#cfg'));
    await page.close();
  }

  await browser.close();
  console.log('App : ' + ok + ' réussis, ' + ko + ' échoués');
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
