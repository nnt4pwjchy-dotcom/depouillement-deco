// Banc d'essai : un faux Google (Sheets, Drive, propriétaire, verrou, cache, e-mails, déclencheurs) autour du VRAI script/Code.gs.
// Plus fidèle que les services simulés de tests/test_script.js : saisie d'une case comme dans un Sheet en français, limites de taille,
// horloge qu'on avance, durée de chaque opération et arrêt au bout du temps permis. Données inventées, aucune sortie réseau.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

const CLIENT = 'test-client.apps.googleusercontent.com';
// BANC_SCRIPT : un autre Code.gs, pour essayer l'app avec un script plus ancien
const SOURCE = process.env.BANC_SCRIPT || path.join(__dirname, '..', '..', 'script', 'Code.gs');
const code = fs.readFileSync(SOURCE, 'utf8').replace(/var CLIENT_ID = '[^']*';/, "var CLIENT_ID = '" + CLIENT + "';");
const script = new vm.Script(code, { filename: 'Code.gs' });
// Google manie des octets signés : un octet de 128 à 255 dans un tableau est une erreur
const signes = b => Array.from(b, x => x > 127 ? x - 256 : x);
function tampon(x) {
  if (typeof x === 'string' || Buffer.isBuffer(x)) return Buffer.from(x);
  Array.from(x).forEach(n => { if (!(Number.isInteger(n) && n >= -128 && n <= 127)) throw new Error('Impossible de convertir ' + n + ' en octet.'); });
  return Buffer.from(Array.from(x, n => n & 255));
}
const p2 = n => String(n).padStart(2, '0');

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const sansAccent = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// [rang du mois, écrit en court ?], ou null
function moisDe(mot) {
  const x = sansAccent(mot.toLowerCase()).replace(/\.$/, ''), long = MOIS.findIndex(m => sansAccent(m) === x);
  if (long >= 0) return [long, 0];
  const court = MOIS_COURTS.findIndex(m => sansAccent(m).replace(/\.$/, '') === x);
  return court >= 0 ? [court, 1] : null;
}
const dateHeure = d => p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());

/** Un monde : le Sheet, le Drive, les propriétés… et l'horloge.
 *  options : proprio, nom, maxR, maxC, quotaMails ; couts { 'sheet.ecrire': { fixe: ms, parCellule: ms }… } et limiteMs pour simuler la lenteur. */
function creerMonde(options) {
  const o = Object.assign({ proprio: 'admin@test.fr', nom: 'TEST', maxR: 1000, maxC: 26, couts: null, limiteMs: 0, quotaMails: 100 }, options || {});
  const M = { o, onglets: {}, ordre: [], props: {}, cache: {}, mails: [], triggers: [], journalExec: [], compte: {}, decalage: 0,
    verrouOccupe: false, mailsAujourdhui: 0, autresClasseurs: {}, coupee: false, forcer: null };   // forcer : variables du script remplacées
  M.maintenant = () => Date.now() + M.decalage;
  M.avancer = ms => { M.decalage += ms; };
  // Google garde les écritures en attente et les envoie d'un bloc à la lecture suivante, ou à flush(). couperAuBloc = n : il s'arrête juste
  // avant d'envoyer le n-ième bloc, et rien de ce bloc n'est écrit.
  const PARTS = ['v', 'bg', 'notes', 'gras', 'merges', 'maxR', 'maxC'], copier = x => x instanceof Map ? new Map(x) : Array.isArray(x) ? x.map(copier) : x;
  const photo = () => Object.entries(M.onglets).map(([n, F]) => [n, PARTS.map(k => copier(F[k]))]);
  function envoyer(cle) {
    if (!/^sheet\.(lire|meta|flush)$/.test(cle)) { M.enAttente = true; return; }
    if (M.enAttente && ++M.blocs === M.couperAuBloc) { M.coupee = true; for (const [n, x] of M.envoye) PARTS.forEach((k, i) => { M.onglets[n][k] = x[i]; }); return; }
    M.enAttente = false; M.envoye = photo();
  }
  // chaque opération est comptée ; elle fait avancer l'horloge si son coût est donné, et l'exécution s'arrête une fois le temps écoulé
  function cout(cle, n) {
    if (M.couperAuBloc && cle.startsWith('sheet.')) envoyer(cle);
    M.compte[cle] = (M.compte[cle] || 0) + 1;
    if (n) M.compte[cle + ':cellules'] = (M.compte[cle + ':cellules'] || 0) + n;
    const c = o.couts && o.couts[cle];
    if (c) M.decalage += (c.fixe || 0) + (c.parCellule || 0) * (n || 0);
    if (M.coupee || (o.limiteMs && M.debut && M.maintenant() - M.debut > o.limiteMs)) { M.coupee = true; throw new Error('Exceeded maximum execution time'); }
  }
  class HDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(M.maintenant()); }
    static now() { return M.maintenant(); }
  }

  // ---------- Sheets ----------
  // une case : du texte, ou { n|d|b|f, a } (nombre, date, vrai/faux ou formule, et ce qui s'affiche)
  // saisie comme dans l'interface en français, d'après un essai fait sur un vrai Google Sheet le 22/12/2026
  function saisir(x) {
    if (x == null || x === '') return '';
    if (x instanceof Date) return { d: x, a: dateHeure(x) };
    if (typeof x === 'number') return { n: x, a: String(x).replace('.', ',') };
    if (typeof x === 'boolean') return { b: x, a: x ? 'TRUE' : 'FALSE' };
    const s = String(x), t = s.trim();
    let m;
    if (s.length > 50000) throw new Error('Votre saisie contient plus de 50000 caractères dans une seule cellule.');
    if (s[0] === "'") return s.slice(1);
    if (s[0] === '=') return { f: s, a: '#ERROR!' };
    if (/^\d+$/.test(t)) return { n: Number(t), a: String(Number(t)) };
    if (/^\d{1,3}([ \u202f\u00a0]\d{3})+$/.test(t)) return { n: Number(t.replace(/\D/g, '')), a: t };
    if (/^\d+,\d+$/.test(t)) return { n: Number(t.replace(',', '.')), a: t };
    if (/^\d+(,\d+)?\s?%$/.test(t)) return { n: parseFloat(t) / 100, a: t };
    if (/^(true|vrai)$/i.test(t)) return { b: true, a: 'TRUE' };
    if (/^(false|faux)$/i.test(t)) return { b: false, a: 'FALSE' };
    if ((m = /^(\d+)[eE](\d{1,2})$/.exec(t))) {   // « 301E2 » : écriture scientifique
      const n = Number(m[1]) * Math.pow(10, Number(m[2])), e = n.toExponential(2).split('e');
      return { n, a: e[0].replace('.', ',') + 'E+' + p2(Number(e[1])) };
    }
    if ((m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/.exec(t))) {
      const an = !m[3] ? 2026 : m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      return { d: new HDate(an, Number(m[2]) - 1, Number(m[1])), a: t };
    }
    if ((m = /^(\d{1,2}):(\d{2})$/.exec(t))) return { n: (Number(m[1]) % 24 * 60 + Number(m[2])) / 1440, a: p2(Number(m[1]) % 24) + ':' + m[2] };
    if ((m = /^(?:(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+)?(\d{1,2})([ -])([A-Za-zéûô]+\.?)(?:[ -](\d{4}))?$/i.exec(t))) {   // « 14 JUILLET »
      const mois = moisDe(m[4]);
      if (mois && Number(m[2]) <= 31) return { d: new HDate(m[5] ? Number(m[5]) : 2026, mois[0], Number(m[2])), a: (m[1] ? m[1].toLowerCase() + ' ' : '') + m[2] + m[3] + (mois[1] ? MOIS_COURTS : MOIS)[mois[0]] + (m[5] ? ' ' + m[5] : '') };
    }
    if ((m = /^([A-Za-zéûô]+\.?)\s(\d{1,4})$/.exec(t))) {   // « MAI 68 » reste du texte, « mai 1968 » et « mai 12 » deviennent des dates
      const mois = moisDe(m[1]), nom = mois && (mois[1] ? MOIS_COURTS : MOIS)[mois[0]] + ' ' + m[2];
      if (mois && m[2].length === 4) return { d: new HDate(Number(m[2]), mois[0], 1), a: nom };
      if (mois && Number(m[2]) <= 31) return { d: new HDate(2026, mois[0], Number(m[2])), a: nom };
    }
    return s;
  }
  const affiche = c => c == null ? '' : typeof c === 'string' ? c : c.a;
  const valeur = c => c == null ? '' : typeof c === 'string' ? c : 'd' in c ? c.d : 'n' in c ? c.n : 'b' in c ? c.b : c.a;
  const cle = (r, c) => r + ':' + c;
  // mise en forme d'une case, autre que son fond : ce que Google rend quand rien n'a été réglé
  const FORMES = { FontColors: '#000000', FontWeights: 'normal', FontSizes: 10, VerticalAlignments: 'bottom', Wraps: false };
  const touche = F => { if (!F.ailleurs) M.fichierSheet.maj = M.maintenant(); };   // une écriture dans le Sheet du projet change sa date dans Drive

  class Feuille {
    constructor(nom, lignes) {
      Object.assign(this, { nom, maxR: o.maxR, maxC: o.maxC, bg: new Map(), notes: new Map(), gras: new Map(), merges: [], formes: {}, largeurs: {}, figees: 0, figeesC: 0 });   // gras : mots mis en forme dans une case
      this.v = (lignes || []).map(l => l.map(x => typeof x === 'string' ? x : saisir(x)));   // les données de départ sont déjà du texte
      while (this.maxR < this.v.length) this.maxR += 500;
      this.maxC = Math.max(this.maxC, ...this.v.map(l => l.length));
    }
    lire(r, c) { const l = this.v[r - 1]; return l && l[c - 1] != null ? l[c - 1] : ''; }
    ecrire(r, c, x) {
      while (this.v.length < r) this.v.push([]);
      const l = this.v[r - 1];
      while (l.length < c) l.push('');
      l[c - 1] = x; this.gras.delete(cle(r, c));
    }
    dernR() { for (let i = this.v.length; i > 0; i--) if (this.v[i - 1].some(c => affiche(c) !== '')) return i; return 0; }
    dernC() { let w = 0; for (const l of this.v) for (let c = l.length; c > w; c--) if (affiche(l[c - 1]) !== '') { w = c; break; } return w; }
    decaler(ou) {   // ou(r, c) : la nouvelle place d'une case, ou null si elle disparaît ; ses couleurs, ses notes et ses mots en gras la suivent
      for (const carte of ['bg', 'notes', 'gras']) {
        const n = new Map();
        for (const [k, x] of this[carte]) { const y = ou(...k.split(':').map(Number)); if (y) n.set(cle(...y), x); }
        this[carte] = n;
      }
      this.merges = this.merges.map(([r, c, nr, nc]) => { const y = ou(r, c); return y && [...y, nr, nc]; }).filter(Boolean);
    }
    former(k, r, c, x) { (this.formes[k] = this.formes[k] || new Map()).set(cle(r, c), x); }
    fond(r, c, x) { if (x == null || x === '#ffffff') this.bg.delete(cle(r, c)); else this.bg.set(cle(r, c), x); }
    // pour les tests : tout le texte affiché, et les lignes par titre de colonne
    txt() { const R = this.dernR(), C = this.dernC(); return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => affiche(this.lire(i + 1, j + 1)))); }
    objets() { const t = this.txt(), h = t[0] || []; return t.slice(1).map((l, i) => Object.assign({ _ligne: i + 2 }, Object.fromEntries(h.map((k, j) => [k, l[j]])))); }
  }
  M.Feuille = Feuille;

  class Plage {
    constructor(F, r, c, nr, nc) {
      if (!(nr >= 1)) throw new Error('Le nombre de lignes dans la plage doit être au moins égal à 1.');
      if (!(nc >= 1)) throw new Error('Le nombre de colonnes dans la plage doit être au moins égal à 1.');
      if (r < 1 || c < 1 || r + nr - 1 > F.maxR || c + nc - 1 > F.maxC) throw new Error('Les coordonnées de la plage sont en dehors des dimensions de la feuille.');
      Object.assign(this, { F, r, c, nr, nc });
    }
    grille(f) { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => f(this.r + i, this.c + j, i, j))); }
    lire(f) { cout('sheet.lire', this.nr * this.nc); return this.grille(f); }
    ecrire(n, f) { cout('sheet.ecrire', n); touche(this.F); this.grille(f); return this; }
    getDisplayValues() { return this.lire((r, c) => affiche(this.F.lire(r, c))); }
    getValues() { return this.lire((r, c) => valeur(this.F.lire(r, c))); }
    getBackgrounds() { return this.lire((r, c) => this.F.bg.get(cle(r, c)) || '#ffffff'); }
    getMergedRanges() {
      cout('sheet.lire', 1);
      return this.F.merges.filter(m => m[0] >= this.r && m[0] < this.r + this.nr && m[1] >= this.c && m[1] < this.c + this.nc)
        .map(m => ({ getRow: () => m[0], getColumn: () => m[1], getNumRows: () => m[2], getNumColumns: () => m[3] }));
    }
    taille(t) {
      if (t.length !== this.nr) throw new Error('Le nombre de lignes dans les données ne correspond pas au nombre de lignes dans la plage. Les données en ont ' + t.length + ', mais la plage en a ' + this.nr + '.');
      t.forEach(l => { if (l.length !== this.nc) throw new Error('Le nombre de colonnes dans les données ne correspond pas au nombre de colonnes dans la plage. Les données en ont ' + l.length + ', mais la plage en a ' + this.nc + '.'); });
    }
    setValue(x) { const y = saisir(x); return this.ecrire(1, (r, c) => this.F.ecrire(r, c, y)); }
    setValues(t) { this.taille(t); return this.ecrire(this.nr * this.nc, (r, c, i, j) => this.F.ecrire(r, c, saisir(t[i][j]))); }
    setBackground(x) { return this.ecrire(1, (r, c) => this.F.fond(r, c, x)); }
    setBackgrounds(t) { this.taille(t); return this.ecrire(this.nr * this.nc, (r, c, i, j) => this.F.fond(r, c, t[i][j])); }
    breakApart() {
      const dans = m => m[0] < this.r + this.nr && m[0] + m[2] > this.r && m[1] < this.c + this.nc && m[1] + m[3] > this.c, tout = m => m[0] >= this.r && m[0] + m[2] <= this.r + this.nr && m[1] >= this.c && m[1] + m[3] <= this.c + this.nc;
      if (this.F.merges.some(m => dans(m) && !tout(m))) throw new Error('Vous devez sélectionner toutes les cellules d\'une plage fusionnée pour les fusionner ou les séparer.');
      this.F.merges = this.F.merges.filter(m => !dans(m));
      return this.ecrire(1, () => {});
    }
    merge() { this.F.merges.push([this.r, this.c, this.nr, this.nc]); return this.ecrire(1, () => {}); }
    clearContent() { return this.ecrire(1, (r, c) => this.F.ecrire(r, c, '')); }
    setWrap(x) { return this.ecrire(1, (r, c) => this.F.former('Wraps', r, c, x)); }
    copyTo(P, opt) {
      P.grille((r, c, i, j) => {
        const r0 = this.r + i % this.nr, c0 = this.c + j % this.nc;
        P.F.fond(r, c, this.F.bg.get(cle(r0, c0)));
        if (opt && opt.formatOnly) return;
        P.F.ecrire(r, c, this.F.lire(r0, c0));
        for (const carte of ['notes', 'gras']) if (this.F[carte].has(cle(r0, c0))) P.F[carte].set(cle(r, c), this.F[carte].get(cle(r0, c0))); else P.F[carte].delete(cle(r, c));
      });
      cout('sheet.ecrire', P.nr * P.nc);
      return this;
    }
    getRow() { return this.r; }
    getColumn() { return this.c; }
    getNumRows() { return this.nr; }
    getNumColumns() { return this.nc; }
  }

  for (const [k, defaut] of Object.entries(FORMES)) {
    Plage.prototype['get' + k] = function () { return this.lire((r, c) => { const m = this.F.formes[k]; return m && m.has(cle(r, c)) ? m.get(cle(r, c)) : defaut; }); };
    Plage.prototype['set' + k] = function (t) { this.taille(t); return this.ecrire(this.nr * this.nc, (r, c, i, j) => this.F.former(k, r, c, t[i][j])); };
  }

  class Onglet {
    constructor(F) { this.F = F; }
    getName() { return this.F.nom; }
    setName(n) { this.F.nom = n; return this; }
    getColumnWidth(c) { return this.F.largeurs[c] || 100; }
    setColumnWidth(c, l) { cout('sheet.ecrire', 1); this.F.largeurs[c] = l; return this; }
    getFrozenRows() { return this.F.figees; }
    getFrozenColumns() { return this.F.figeesC; }
    setFrozenRows(n) { this.F.figees = n; }
    setFrozenColumns(n) { this.F.figeesC = n; }
    getDataRange() { return new Plage(this.F, 1, 1, Math.max(1, this.F.dernR()), Math.max(1, this.F.dernC())); }
    getRange(r, c, nr, nc) { return new Plage(this.F, r, c, nr == null ? 1 : nr, nc == null ? 1 : nc); }
    getLastRow() { cout('sheet.meta'); return this.F.dernR(); }
    getLastColumn() { cout('sheet.meta'); return this.F.dernC(); }
    getMaxRows() { return this.F.maxR; }
    getMaxColumns() { return this.F.maxC; }
    appendRow(l) {
      cout('sheet.ajouter', l.length); touche(this.F);
      const r = this.F.dernR() + 1;
      this.F.maxR = Math.max(this.F.maxR, r);
      l.map(saisir).forEach((x, j) => this.F.ecrire(r, j + 1, x));
      return this;
    }
    insertRowAfter(r) { return this.insertRowsAfter(r, 1); }
    insertRowsBefore(r, n) { return this.insertRowsAfter(r - 1, n, r); }
    insertRowsAfter(r, n, comme) {   // les nouvelles lignes reprennent la mise en forme de celle du dessus (insertRowsBefore : de celle du dessous)
      cout('sheet.inserer', n); touche(this.F);
      if (r < 0 || r > this.F.maxR || (comme || r) > this.F.maxR) throw new Error('Ces lignes sont hors limites.');
      const F = this.F, modele = [...F.bg].filter(([k]) => Number(k.split(':')[0]) === (comme || r));
      while (F.v.length < r) F.v.push([]);
      F.v.splice(r, 0, ...Array.from({ length: n }, () => []));
      F.maxR += n; F.decaler((a, c) => [a > r ? a + n : a, c]);
      for (let i = 1; i <= n; i++) for (const [k, x] of modele) F.bg.set(cle(r + i, k.split(':')[1]), x);
      return this;
    }
    insertColumnsAfter(c, n) {
      cout('sheet.inserer', n); touche(this.F);
      for (const l of this.F.v) { while (l.length < c) l.push(''); l.splice(c, 0, ...Array(n).fill('')); }
      this.F.maxC += n; this.F.decaler((r, x) => [r, x > c ? x + n : x]);
      return this;
    }
    deleteColumn(c) {
      cout('sheet.supprimer', 1); touche(this.F);
      if (c < 1 || c > this.F.maxC) throw new Error('Ces colonnes sont hors limites.');
      for (const l of this.F.v) if (l.length >= c) l.splice(c - 1, 1);
      this.F.maxC--; this.F.decaler((r, x) => x === c ? null : [r, x > c ? x - 1 : x]);
      return this;
    }
    deleteRow(r) { return this.deleteRows(r, 1); }
    deleteRows(r, n) {
      cout('sheet.supprimer', n); touche(this.F);
      if (r < 1 || r + n - 1 > this.F.maxR) throw new Error('Ces lignes sont hors limites.');
      if (n >= this.F.maxR - (this.F.figees || 0)) throw new Error('Impossible de supprimer toutes les lignes non figées.');
      this.F.v.splice(r - 1, n);
      this.F.maxR -= n; this.F.decaler((a, c) => a >= r && a < r + n ? null : [a >= r + n ? a - n : a, c]);
      return this;
    }
  }
  M.ajouterOnglet = (nom, lignes) => { M.ordre.push(nom); return (M.onglets[nom] = new Feuille(nom, lignes)); };

  // ---------- Drive ----------
  let rang = 0;
  const identifiant = p => p + (++rang) + crypto.randomBytes(12).toString('hex');
  const ABSENT = "Aucun élément avec l'ID indiqué n'a été trouvé, ou bien vous ne disposez pas de l'autorisation nécessaire pour y accéder.";
  M.dossiers = {}; M.fichiers = {};
  M.dossier = (nom, parent) => {
    const f = { id: identifiant('F'), nom, parent, dossiers: [], fichiers: [], corbeille: false };
    if (parent) parent.dossiers.push(f);
    return (M.dossiers[f.id] = f);
  };
  M.fichier = (nom, mime, parent, octets, maj) => {
    const f = { id: identifiant('D'), nom, mime, parent, octets: Buffer.from(octets), maj: maj || M.maintenant(), corbeille: false };
    if (parent) parent.fichiers.push(f);
    return (M.fichiers[f.id] = f);
  };
  const suite = (liste, api) => { let i = 0; return { hasNext: () => { cout('drive.parcours'); return i < liste.length; }, next: () => api(liste[i++]) }; };
  const presents = liste => liste.filter(x => !x.corbeille);
  const adresses = liste => (liste || []).map(e => ({ getEmail: () => e }));
  const blob = (octets, mime, nom) => ({ nom, mime, octets: Buffer.from(octets), getBytes: () => Array.from(octets), getDataAsString: () => Buffer.from(octets).toString('utf8'), getName: () => nom, getContentType: () => mime });
  const apiDossier = f => ({
    getId: () => f.id, getName: () => { cout('drive.meta'); return f.nom; }, getUrl: () => 'https://drive.test/drive/folders/' + f.id, isTrashed: () => f.corbeille,
    getParents: () => suite(f.parent ? [f.parent] : [], apiDossier), getFolders: () => suite(presents(f.dossiers), apiDossier),
    getFoldersByName: n => { cout('drive.chercher'); return suite(presents(f.dossiers).filter(x => x.nom === n), apiDossier); },
    getFiles: () => { cout('drive.chercher'); return suite(presents(f.fichiers), apiFichier); },
    getFilesByName: n => { cout('drive.chercher'); return suite(presents(f.fichiers).filter(x => x.nom === n), apiFichier); },
    createShortcut: id => { cout('drive.creer'); if (f.lectureSeule) throw new Error(ABSENT); return apiFichier(Object.assign(M.fichier(M.fichiers[id].nom, 'application/vnd.google-apps.shortcut', f, ''), { cible: id })); },
    createFolder: n => { cout('drive.creer'); return apiDossier(M.dossier(n, f)); },
    createFile: (n, contenu, mime) => { cout('drive.creer'); if (f.lectureSeule) throw new Error('Accès refusé : DriveApp.'); return apiFichier(typeof n === 'object' ? M.fichier(n.nom, n.mime, f, n.octets) : M.fichier(n, mime, f, Buffer.from(contenu, 'utf8'))); },
  });
  const apiFichier = d => ({
    getId: () => d.id, getName: () => { cout('drive.meta'); return d.nom; }, getMimeType: () => d.mime, getSize: () => d.octets.length, getUrl: () => 'https://drive.test/file/d/' + d.id,
    getLastUpdated: () => new HDate(d.maj), isTrashed: () => d.corbeille, setTrashed: v => { cout('drive.creer'); d.corbeille = v; },
    getParents: () => suite(d.parent ? [d.parent] : [], apiDossier), getBlob: () => { cout('drive.telecharger', Math.round(d.octets.length / 1000)); return blob(d.octets, d.mime, d.nom); },
    getOwner: () => ({ getEmail: () => d.proprio || o.proprio }), getEditors: () => adresses((d.editeurs || []).concat(d.parent && d.parent.editeurs || [])), getViewers: () => adresses(d.lecteurs), getSharingAccess: () => d.acces || 'PRIVATE',
    getDescription: () => d.description || null, setDescription: t => { d.description = t; },
    makeCopy: (n, dossier) => { cout('drive.creer'); return apiFichier(M.fichier(n, d.mime, dossier ? M.dossiers[dossier.getId()] : d.parent, d.octets)); },
  });
  const ouvrir = (liste, api) => id => { cout('drive.ouvrir'); if (!liste[id]) throw new Error(ABSENT); return api(liste[id]); };
  M.monDrive = M.dossier('Mon Drive', null);
  M.racine = M.dossier('TEST (projet inventé)', null);
  M.fichierSheet = M.fichier(o.nom, 'application/vnd.google-apps.spreadsheet', M.racine, '');

  // ---------- classeur, propriétés, cache ----------
  const classeur = {
    getName: () => o.nom, getId: () => M.fichierSheet.id, getUrl: () => 'https://docs.test/' + M.fichierSheet.id, getSpreadsheetTimeZone: () => 'Europe/Paris',
    getSheets: () => M.ordre.map(n => new Onglet(M.onglets[n])),
    getSheetByName: n => { cout('sheet.meta'); return M.onglets[n] ? new Onglet(M.onglets[n]) : null; },
    insertSheet: n => { cout('sheet.inserer', 1); if (M.onglets[n]) throw new Error('Une feuille nommée « ' + n + ' » existe déjà.'); return new Onglet(M.ajouterOnglet(n, [])); },
  };
  function autreClasseur(id) {
    cout('sheet.ouvrir');
    const x = M.autresClasseurs[id];   // { nom de l'onglet: Feuille }
    if (!x) throw new Error('Autorisation refusée ou document introuvable.');
    const d = M.fichiers[id] || {};
    return { getName: () => d.nom, getId: () => id, getUrl: () => 'https://docs.test/' + id,
      addViewer: e => { cout('drive.creer'); if ((M.adressesRefusees || []).includes(e)) throw new Error('Adresse e-mail non valide : ' + e); d.lecteurs = (d.lecteurs || []).filter(x => x !== e).concat(e); },
      removeViewer: e => { cout('drive.creer'); d.lecteurs = (d.lecteurs || []).filter(x => x !== e); }, getSheets: () => Object.values(x).map(F => new Onglet(F)), getSheetByName: n => x[n] ? new Onglet(x[n]) : null };
  }
  function nouveauClasseur(nom) {   // toujours dans « Mon Drive »
    cout('drive.creer');
    const d = M.fichier(nom, 'application/vnd.google-apps.spreadsheet', M.monDrive, '');
    M.autresClasseurs[d.id] = { 'Feuille 1': Object.assign(new Feuille('Feuille 1', []), { ailleurs: true }) };
    return autreClasseur(d.id);
  }
  const octets = s => Buffer.byteLength(String(s));
  const props = {
    getProperty: k => { cout('props'); return k in M.props ? M.props[k] : null; },
    setProperty: (k, v) => {
      cout('props');
      if (octets(v) > 9 * 1024) throw new Error('Argument too large: value');
      if (Object.entries(M.props).reduce((s, [a, b]) => s + octets(a) + octets(b), octets(v)) > 500 * 1024) throw new Error('You have exceeded the property storage quota.');
      M.props[k] = String(v); return props;
    },
    deleteProperty: k => { cout('props'); delete M.props[k]; return props; },
    getProperties: () => { cout('props'); return Object.assign({}, M.props); }, getKeys: () => Object.keys(M.props),
  };
  const cache = {
    get: k => { cout('cache'); const x = M.cache[k]; if (x && x.fin <= M.maintenant()) delete M.cache[k]; return M.cache[k] ? x.v : null; },
    put: (k, v, s) => {
      cout('cache');
      if (String(k).length > 250) throw new Error('Argument too large: key');
      if (octets(v) > 100 * 1024) throw new Error('Argument too large: value');
      M.cache[k] = { v: String(v), fin: M.maintenant() + 1000 * Math.min(21600, s || 600) };
    },
    remove: k => { cout('cache'); delete M.cache[k]; },
  };

  // ---------- connexion, e-mails, déclencheurs ----------
  function lireJeton(url) {   // réponse de Google à « ce jeton est-il bon ? »
    cout('urlfetch');
    let info = null;
    try {
      const p = JSON.parse(Buffer.from(decodeURIComponent(url.split('id_token=')[1]).split('.')[1], 'base64url').toString());
      info = Object.assign({ aud: CLIENT, iss: 'https://accounts.google.com', email_verified: 'true' }, p, { exp: String(p.exp) });
    } catch (e) { info = null; }
    return { getResponseCode: () => info ? 200 : 400, getContentText: () => JSON.stringify(info || { error: 'invalid_token' }) };
  }
  /** Un appareil abonné, avec ses vraies clés : M.appareil('nom') ; ses notifications, déchiffrées comme le ferait le téléphone, arrivent dans recus. */
  M.pushs = {};
  M.appareil = (nom, hote) => {
    const cles = crypto.createECDH('prime256v1'); cles.generateKeys();
    const auth = crypto.randomBytes(16), a = { nom, cles, auth, recus: [], statut: 201, refuseTexte: false };
    a.abonnement = { endpoint: 'https://' + (hote || 'web.push.apple.com') + '/' + nom, keys: { p256dh: cles.getPublicKey('base64url'), auth: auth.toString('base64url') } };
    return (M.pushs[a.abonnement.endpoint] = a);
  };
  function recevoirPush(url, opt) {
    cout('urlfetch');
    const a = M.pushs[url], h = opt.headers, rep = (c, t) => ({ getResponseCode: () => c, getContentText: () => t || '' });
    if (!a) throw new Error('Adresse inconnue du faux Google : ' + url);
    const [, jeton, cle] = /^vapid t=(.+), k=(.+)$/.exec(h.Authorization), [tete, charge, sceau] = jeton.split('.'), pub = Buffer.from(cle, 'base64url');
    const jwk = { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
    a.vapid = JSON.parse(Buffer.from(charge, 'base64url')); a.jeton = jeton; (a.urgences = a.urgences || []).push(h.Urgency);
    if (!crypto.verify('sha256', Buffer.from(tete + '.' + charge), { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sceau, 'base64url'))) return rep(403, 'BadJwtToken');
    if (a.vapid.aud !== new URL(url).origin || !(Number(h.TTL) >= 0)) return rep(400, 'BadRequest');
    if (a.statut !== 201) return rep(a.statut, '{"reason":"essai"}');
    if (!opt.payload) { a.recus.push(null); return rep(201); }
    if (a.refuseTexte) throw new Error('Attribut fourni avec une valeur incorrecte : Header:Content-Encoding');
    if (h['Content-Encoding'] !== 'aes128gcm') return rep(400, 'BadEncoding');
    const m = tampon(opt.payload), sel = m.subarray(0, 16), as = m.subarray(21, 86), hm = (k, d) => crypto.createHmac('sha256', k).update(d).digest(), un = Buffer.from([1]);
    const prk = hm(sel, hm(hm(a.auth, a.cles.computeSecret(as)), Buffer.concat([Buffer.from('WebPush: info\0'), a.cles.getPublicKey(), as, un])));
    const d = crypto.createDecipheriv('aes-128-gcm', hm(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), un])).subarray(0, 16), hm(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), un])).subarray(0, 12));
    d.setAuthTag(m.subarray(-16));
    const clair = Buffer.concat([d.update(m.subarray(86, -16)), d.final()]);
    a.recus.push(JSON.parse(clair.subarray(0, clair.lastIndexOf(2))));
    return rep(201);
  }
  function envoyerMail(a, sujet, corps) {
    cout('mail');
    const x = typeof a === 'object' ? { a: a.to, sujet: a.subject, corps: a.body, html: a.htmlBody, nom: a.name } : { a, sujet, corps }, n = String(x.a).split(',').length;
    if (M.mailsAujourdhui + n > o.quotaMails) throw new Error('Service appelé trop souvent dans la même journée : email.');
    M.mailsAujourdhui += n; M.mails.push(Object.assign({ le: M.maintenant() }, x));
  }
  function nouveauDeclencheur(fonction) {
    const t = { fonction, getHandlerFunction: () => fonction }, b = {
      timeBased: () => b, everyDays: () => b, everyHours: x => { t.heures = x; return b; }, everyMinutes: x => { t.minutes = x; return b; }, atHour: x => { t.heure = x; return b; },
      create: () => { M.triggers.push(t); return t; },
    };
    return b;
  }
  function formatDate(d, zone, f) {
    const x = new Date(new Date(d.getTime()).toLocaleString('en-US', { timeZone: zone || 'Europe/Paris' }));
    const seul = { H: x.getHours(), m: x.getMinutes(), d: x.getDate(), M: x.getMonth() + 1 }[f];
    if (seul !== undefined) return String(seul);
    return f.replace('yyyy', x.getFullYear()).replace('yy', String(x.getFullYear()).slice(2)).replace('MM', p2(x.getMonth() + 1)).replace('dd', p2(x.getDate()))
      .replace('HH', p2(x.getHours())).replace('mm', p2(x.getMinutes())).replace('ss', p2(x.getSeconds()));
  }
  function attendreVerrou(ms) {
    cout('verrou');
    if (M.verrouOccupe) { M.decalage += ms; throw new Error('Expiration du délai de verrouillage : un autre processus a maintenu le verrou trop longtemps.'); }
  }

  // ---------- une exécution du script ----------
  function contexte() {
    const c = {
      JSON, Math, Date: HDate, String, Number, Object, Array, encodeURIComponent, decodeURIComponent, RegExp, isNaN, parseInt, parseFloat, console,
      SpreadsheetApp: { getActiveSpreadsheet: () => classeur, flush: () => cout('sheet.flush'), openById: autreClasseur, create: nouveauClasseur },
      DriveApp: { getFileById: ouvrir(M.fichiers, apiFichier), getFolderById: ouvrir(M.dossiers, apiDossier), getRootFolder: () => apiDossier(M.monDrive) },
      MimeType: { PDF: 'application/pdf', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet', PLAIN_TEXT: 'text/plain' },
      LockService: { getScriptLock: () => ({ waitLock: attendreVerrou, tryLock: () => !M.verrouOccupe, releaseLock: () => {} }) },
      UrlFetchApp: { fetch: (url, opt) => /oauth2\.googleapis\.com/.test(url) ? lireJeton(url) : recevoirPush(url, opt) },
      CacheService: { getScriptCache: () => cache }, PropertiesService: { getScriptProperties: () => props },
      Utilities: {
        DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
        computeDigest: (a, s) => signes(crypto.createHash(a).update(tampon(s)).digest()), computeHmacSha256Signature: (v, k) => signes(crypto.createHmac('sha256', tampon(k)).update(tampon(v)).digest()),
        base64Encode: b => Buffer.from(b).toString('base64'), base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
        base64Decode: t => signes(Buffer.from(t, 'base64')), base64DecodeWebSafe: t => signes(Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
        getUuid: () => crypto.randomUUID(), newBlob: (b, mime, nom) => blob(Buffer.from(b), mime, nom), sleep: ms => { M.decalage += ms; }, formatDate,
      },
      ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ texte: t }) }) },
      Session: { getEffectiveUser: () => ({ getEmail: () => o.proprio }), getScriptTimeZone: () => 'Europe/Paris' },
      MailApp: { sendEmail: envoyerMail, getRemainingDailyQuota: () => { cout('mail'); return o.quotaMails - M.mailsAujourdhui; } },
      ScriptApp: { getProjectTriggers: () => M.triggers.slice(), deleteTrigger: t => { M.triggers.splice(M.triggers.indexOf(t), 1); }, newTrigger: nouveauDeclencheur },
      Logger: { log: m => { M.journalExec.push(String(m)); } },
    };
    vm.createContext(c); script.runInContext(c);
    return Object.assign(c, M.forcer || {});
  }
  /** contexte neuf, compteurs remis à zéro ; { coupee: true } si Google a arrêté l'exécution */
  M.executer = f => {
    Object.assign(M, { compte: {}, coupee: false, debut: M.maintenant(), blocs: 0, enAttente: false, envoye: M.couperAuBloc ? photo() : null });
    try { return f(contexte()); }
    catch (e) { if (!M.coupee) throw e; return { coupee: true }; }
    finally { M.dernier = { duree: M.maintenant() - M.debut, compte: M.compte, coupee: M.coupee }; M.debut = 0; M.coupee = false; }
  };
  M.recevoir = corps => M.executer(c => c.doPost({ postData: { contents: corps } }).texte);
  M.lancer = nom => M.executer(c => c[nom]());
  M.jeton = (email, dureeS) => 'x.' + Buffer.from(JSON.stringify({ email, exp: Math.floor(M.maintenant() / 1000) + (dureeS || 3600) })).toString('base64url') + '.sig';
  M.appel = (email, action, corps) => { const t = M.recevoir(JSON.stringify(Object.assign({ action, idToken: M.jeton(email) }, corps || {}))); return t && t.coupee ? t : JSON.parse(t); };
  return M;
}
module.exports = { creerMonde };
