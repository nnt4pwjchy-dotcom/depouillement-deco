/* Numéros décalés (version 19). Deux versions d'une même histoire (le tableau et le scénario, l'ancien tableau et le nouveau) se
   suivent dans le même ordre, même quand des numéros ont changé. Elles sont rapprochées par leurs mots, décor et action : une séquence
   rapprochée d'une autre qui porte un autre numéro a sans doute changé de numéro.
   Rien n'est corrigé ici : l'app montre ce rapprochement, un administrateur le valide.
   Une séquence : {num: numéro comparable (parser.js, normId), lieu: décor et sous-décor, texte: action, ou texte de la scène}. */
(function (root) {
  'use strict';
  const VIDES = new Set(('le la les l de du des d un une et en dans sur sous au aux a qui que quoi qu il ils elle elles on son sa ses leur leurs pour par pas ne se s ce cet cette ces c '
    + 'est sont etre avec sans lui y plus tout tous puis mais ou int ext jour nuit').split(' '));
  // SEUIL : ressemblance au-dessous de laquelle deux séquences ne sont pas rapprochées. MEME : à ressemblance égale, le même numéro
  // l'emporte. LOIN : ressemblance demandée à une séquence déplacée, hors de l'ordre des autres. LIEU : poids du décor à côté du texte.
  // PEU : un ou deux mots courants en commun (« INT. VOITURE ») ne suffisent pas à rapprocher deux séquences.
  const SEUIL = 0.3, MEME = 0.25, LOIN = 0.7, LIEU = 0.7, PEU = 3;
  const fold = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mots = t => new Set((fold(t).match(/[a-z]{2,}/g) || []).filter(m => !VIDES.has(m)));
  // 12, 12 A et 12 BIS sont des morceaux de la même séquence : même nombre
  const nombre = num => { const m = /^\d+/.exec(num || ''); return m ? +m[0] : NaN; };

  // poids d'un mot : fort s'il est rare dans les deux versions, faible s'il est partout (« commissariat », le nom du héros)
  function poids(listes) {
    const n = new Map(), total = listes.length || 1;
    listes.forEach(l => l.forEach(m => n.set(m, (n.get(m) || 0) + 1)));
    return m => Math.log(1 + total / (n.get(m) || 1));
  }
  // part des mots du texte le plus court qui se retrouvent dans l'autre (0 à 1) : A[i] et B[j] sont des ensembles de mots
  function communs(A, B) {
    const p = poids(A.concat(B)), somme = l => { let t = 0; l.forEach(m => { t += p(m); }); return t; };
    const index = new Map(), tB = B.map(somme);
    B.forEach((l, j) => l.forEach(m => { if (!index.has(m)) index.set(m, []); index.get(m).push(j); }));
    return A.map(l => {
      const c = new Float64Array(B.length), tA = somme(l);
      l.forEach(m => (index.get(m) || []).forEach(j => { c[j] += p(m); }));
      return c.map((x, j) => x && x / (Math.min(tA, tB[j]) + PEU));
    });
  }
  function notes(A, B) {
    const T = communs(A.map(x => mots(x.texte)), B.map(x => mots(x.texte))), L = communs(A.map(x => mots(x.lieu)), B.map(x => mots(x.lieu)));
    return (i, j) => T[i][j] + LIEU * L[i][j] + (nombre(A[i].num) === nombre(B[j].num) ? MEME : 0);
  }
  // les séquences rapprochées juste avant et juste après A[i]
  function voisines(paire, i) {
    let u = i - 1, v = i + 1;
    while (u >= 0 && paire[u] < 0) u--;
    while (v < paire.length && paire[v] < 0) v++;
    return [u < 0 ? -1 : paire[u], v < paire.length ? paire[v] : -1];
  }

  /**
   * Rapproche deux versions d'un même épisode, chacune dans l'ordre de l'histoire : une séquence de A va avec une seule de B.
   * @returns {number[]} pour chaque séquence de A, l'indice de celle de B, ou -1
   */
  function rapprocher(A, B, note) {
    const na = A.length, nb = B.length, paire = A.map(() => -1), prise = B.map(() => false);
    if (!na || !nb) return paire;
    note = note || notes(A, B);
    const prendre = (i, j) => { paire[i] = j; prise[j] = true; };
    // 1. la meilleure suite de paires qui garde l'ordre des deux côtés ; une séquence peut rester seule
    const M = Array.from({ length: na + 1 }, () => new Float64Array(nb + 1)), gain = (i, j) => Math.max(0, note(i, j) - SEUIL);
    for (let i = na - 1; i >= 0; i--) for (let j = nb - 1; j >= 0; j--) M[i][j] = Math.max(M[i + 1][j], M[i][j + 1], M[i + 1][j + 1] + gain(i, j));
    for (let i = 0, j = 0; i < na && j < nb;) {
      if (gain(i, j) && M[i][j] === M[i + 1][j + 1] + gain(i, j)) prendre(i++, j++);
      else if (M[i][j] === M[i + 1][j]) i++; else j++;
    }
    // 2. celles qui ont changé de place dans l'histoire : très ressemblantes, la meilleure d'abord
    const loin = [];
    A.forEach((a, i) => { if (paire[i] < 0) B.forEach((b, j) => { if (!prise[j] && note(i, j) >= LOIN) loin.push([note(i, j), i, j]); }); });
    loin.sort((x, y) => y[0] - x[0]).forEach(([, i, j]) => { if (paire[i] < 0 && !prise[j]) prendre(i, j); });
    // 3. restées seules des deux côtés avec le même numéro, à leur place dans l'ordre : la même séquence, réécrite
    A.forEach((a, i) => {
      if (paire[i] >= 0 || !a.num) return;
      const j = B.findIndex((b, k) => !prise[k] && b.num === a.num), [avant, apres] = voisines(paire, i);
      if (j >= 0 && avant < j && (apres < 0 || apres > j)) prendre(i, j);
    });
    return paire;
  }

  /**
   * Le tableau T comparé à une référence R (scénario, sinon plan de travail) qui peut écrire en une séquence ce que le tableau coupe en
   * plusieurs lignes (12, 12 A, 12 B…) : seul le nombre compte.
   * @returns {Array<{j: number, decale: boolean}>} pour chaque ligne : la séquence de R qui lui ressemble (-1 : aucune), et si son numéro
   * mène ailleurs. Une ligne sans correspondance n'est décalée que si son numéro ne tient pas entre ceux de ses voisines.
   */
  function comparer(T, R) {
    if (!T.length || !R.length) return T.map(() => ({ j: -1, decale: false }));
    const note = notes(T, R), paire = rapprocher(T, R, note), n = j => nombre(R[j].num);
    return T.map((t, i) => {
      const moi = nombre(t.num);
      if (paire[i] >= 0) return { j: paire[i], decale: n(paire[i]) !== moi };
      const [avant, apres] = voisines(paire, i);
      if ((avant < 0 || n(avant) <= moi) && (apres < 0 || n(apres) >= moi)) return { j: -1, decale: false };
      // morceau d'une séquence voisine : la plus ressemblante, de la précédente à la suivante
      let j = -1, mieux = SEUIL;
      for (let k = Math.max(avant, 0); k <= (apres < 0 ? R.length - 1 : apres); k++) if (note(i, k) > mieux) { mieux = note(i, k); j = k; }
      return { j, decale: true };
    });
  }

  // « 308 », « 308B », « 311BIS » : le nombre et sa lettre. Plusieurs lettres (« 24CD » : la 24 C et la 24 D d'un seul tenant) n'en sont pas une.
  const couper = num => { const m = /^(\d+)(?:([A-Z]|BIS|TER|QUATER|QUINQUIES|SEXIES)(?![A-Z]))?/.exec(num || ''); return m ? { n: m[1], l: m[2] || '' } : { n: '', l: '' }; };

  /**
   * Nouveaux numéros proposés à des lignes décalées : pour chacune, celui de la séquence qui lui ressemble. Si plusieurs lignes vont à la même
   * séquence, ou si son numéro est déjà pris, elles se distinguent par une lettre : la leur (307 A et 307 B deviennent 308 A et 308 B), sinon la
   * première libre. Jamais deux fois le même numéro.
   * @param {Array<{num: string, vers: string}>} L  num : numéro actuel ; vers : numéro de la séquence qui lui ressemble ('' : aucune)
   * @param {Iterable<string>} pris  numéros des lignes qui gardent le leur
   * @returns {string[]} '' : rien à proposer
   */
  function proposer(L, pris) {
    const occupes = new Set(pris), combien = new Map();
    L.forEach(x => combien.set(x.vers, (combien.get(x.vers) || 0) + 1));
    return L.map(x => {
      const v = couper(x.vers), moi = couper(x.num).l;
      if (!v.n) return '';
      const lettres = v.l ? [v.l] : combien.get(x.vers) > 1 && moi ? [moi, ''] : ['', moi];
      const num = lettres.concat(...'BCDEFGHIJKLMNOPQRSTUVWXYZ').map(l => v.n + l).find(n => !occupes.has(n)) || '';
      occupes.add(num);
      return num;
    });
  }

  const api = { rapprocher, comparer, proposer, nombre };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NUMEROS = api;
})(typeof self !== 'undefined' ? self : this);
