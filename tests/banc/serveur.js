// Banc d'essai : sert l'app construite et branche /exec sur le vrai script/Code.gs, dans le faux Google de google.js. Local uniquement.
//   node tests/banc/serveur.js <dossier de l'app>
// Écrit son adresse, puis exécute chaque ligne reçue sur l'entrée standard (du JavaScript, en JSON) et répond par une ligne : { v } ou { erreur }.
// À disposition : M (le monde en cours), nouveau(options), appels (demandes reçues), pannes (à provoquer, voir plus bas).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), readline = require('readline'), vm = require('vm');
const { petitMonde } = require('./donnees.js');
const APP = path.resolve(process.argv[2]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PAGE_ERREUR = '<!DOCTYPE html><html><head><title>Erreur</title></head><body>Exceeded maximum execution time</body></html>';
const pause = ms => new Promise(f => setTimeout(f, ms));

// une panne : { action, quoi, fois, attente } ; quoi = 'avant' (la demande n'arrive pas), 'apres' (elle est faite, la réponse se perd),
// 'html' (page d'erreur de Google) ou rien (seulement l'attente, en ms, avant de répondre)
const B = vm.createContext({ M: null, appels: [], pannes: [], console, Buffer });
B.nouveau = options => { B.M = petitMonde(options); B.appels.length = 0; B.pannes.length = 0; };
B.nouveau();

async function executer(q, r) {
  const morceaux = [];
  for await (const m of q) morceaux.push(m);
  r.setHeader('Access-Control-Allow-Origin', '*');
  const texte = Buffer.concat(morceaux).toString('utf8'), corps = q.method === 'POST' ? JSON.parse(texte) : {};
  const appel = { action: corps.action, corps, reponse: null };
  B.appels.push(appel);
  const panne = B.pannes.find(x => x.action === corps.action && x.fois !== 0) || {};
  if (panne.fois) panne.fois--;
  const page = () => { r.setHeader('Content-Type', 'text/html'); r.end(PAGE_ERREUR); };
  const perdue = async () => { r.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': 5000 }); r.write('{'); await pause(30); q.socket.destroy(); };
  if (panne.quoi === 'avant') return perdue();
  if (panne.quoi === 'html') return page();
  const t = q.method === 'POST' ? B.M.recevoir(texte) : B.M.executer(c => c.doGet()).texte;
  if (!t.coupee) appel.reponse = JSON.parse(t);
  if (panne.attente) await pause(panne.attente);
  if (panne.quoi === 'apres') return perdue();
  if (t.coupee) return page();
  r.setHeader('Content-Type', 'application/json'); r.end(t);
}
const serveur = http.createServer((q, r) => {
  const chemin = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (chemin === '/exec') return executer(q, r).catch(e => { console.error(e); r.statusCode = 500; r.end(); });
  r.setHeader('Cache-Control', 'no-store');
  if (chemin === '/config.js') {
    r.setHeader('Content-Type', 'text/javascript');
    return r.end(`window.DEP_CONFIG={CLIENT_ID:'test-client.apps.googleusercontent.com',SCRIPT_URL:'http://127.0.0.1:${serveur.address().port}/exec'};`);
  }
  const f = path.join(APP, chemin === '/' ? 'index.html' : chemin);
  if (!f.startsWith(APP + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
  r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(r);
});
serveur.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${serveur.address().port}/`));

readline.createInterface({ input: process.stdin }).on('line', ligne => {
  let r;
  try { const v = vm.runInContext(JSON.parse(ligne), B); r = { v: v === undefined ? null : v }; }
  catch (e) { r = { erreur: String(e.stack || e) }; }
  console.log(JSON.stringify(r));
}).on('close', () => process.exit());
