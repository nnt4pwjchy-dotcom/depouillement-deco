/* Remplacer tout le dépouillement (version 19). Un tableau plus récent prend la place du dépouillement : ses lignes, dans son ordre.
   Chaque ligne du tableau est reliée à celle de la même séquence dans le dépouillement, même si son numéro a changé (numeros.js) : les
   colonnes que le tableau n'a pas, les couleurs et les questions la suivent. Rien n'est écrit ici : l'app montre ce qui va changer, un
   administrateur choisit et confirme.
   Une ligne : {ligne: sa ligne dans le Sheet, seq: numéro tel qu'écrit, ep: épisode de ce numéro, lieu et texte: voir numeros.js,
   textes: [un texte par colonne que le tableau remplit]}. */
(function (root) {
  'use strict';
  const noeud = typeof module !== 'undefined' && module.exports;
  const P = noeud ? require('./parser.js') : root.DepParser, N = noeud ? require('./numeros.js') : root.NUMEROS;
  const numero = l => { const n = P.normId(l.seq); return /^\d/.test(n) ? n : ''; };
  // une ligne sans numéro (« CUT-TO », un titre) suit l'épisode de celle qui la précède
  const avecNumeros = L => { let ep = 0; return L.map(l => { const num = numero(l); return Object.assign({}, l, { num, ep: num ? (ep = l.ep) : ep }); }); };
  const avantDe = (a, b) => a.ep - b.ep || P.cmpId(a.num, b.num);

  /** Pour chaque ligne du tableau B, l'indice de la même séquence dans le dépouillement A, ou -1. */
  function relier(A, B) {
    const de = B.map(() => -1), groupes = new Map();
    // un tableau peut être trié autrement (par jour de tournage) : chaque épisode est comparé dans l'ordre des numéros
    [A, B].forEach((L, k) => L.forEach((l, i) => { if (!l.num) return; if (!groupes.has(l.ep)) groupes.set(l.ep, [[], []]); groupes.get(l.ep)[k].push(i); }));
    groupes.forEach(([a, b]) => {
      a.sort((x, y) => P.cmpId(A[x].num, A[y].num)); b.sort((x, y) => P.cmpId(B[x].num, B[y].num));
      N.rapprocher(b.map(j => B[j]), a.map(i => A[i])).forEach((x, y) => { if (x >= 0) de[b[y]] = a[x]; });
    });
    // sans numéro : la même ligne seulement si elle dit exactement la même chose
    const cle = l => P.fold([l.seq].concat(l.textes).join('\u0001')), libres = new Map();
    A.forEach((l, i) => { if (!l.num) libres.set(cle(l), (libres.get(cle(l)) || []).concat(i)); });
    B.forEach((l, j) => { const L = !l.num && libres.get(cle(l)); if (L && L.length) de[j] = L.shift(); });
    return de;
  }

  /**
   * Ce qui va changer. main : Set de « ligne:colonne » (rang dans textes), les cases écrites à la main depuis le tableau d'avant.
   * @returns {{A, B, de,
   *   nouvelles: number[],                      lignes du tableau sans équivalent
   *   renumerotees: Array<[number, number]>,    [ligne de A, ligne de B] : la même séquence, sous un autre numéro
   *   retirees: Array<{i, libre: boolean}>,     absentes du tableau ; libre : aucune autre ne prend leur numéro, on peut les garder
   *   absents: Array<{ep, L: number[]}>,        épisodes dont le tableau ne contient aucune séquence, et leurs lignes
   *   cases: Array<{i, j, c, avant, apres, genre: 'main'|'vide'|'change'}>,   cases dont le texte change (vide : le tableau n'y écrit rien)
   *   pareilles: number}}
   */
  function preparer(anciennes, nouvelles, main) {
    const A = avecNumeros(anciennes), B = avecNumeros(nouvelles), de = relier(A, B), prises = new Set(de), numeros = new Set(B.map(l => l.num)), eps = new Set(B.filter(l => l.num).map(l => l.ep));
    const plan = { A, B, de, nouvelles: [], renumerotees: [], retirees: [], absents: [], cases: [], pareilles: 0 };
    B.forEach((l, j) => {
      const i = de[j]; if (i < 0) { plan.nouvelles.push(j); return; }
      if (A[i].num !== l.num) plan.renumerotees.push([i, j]);
      l.textes.forEach((apres, c) => {
        const avant = A[i].textes[c];
        if (avant === apres) { if (avant) plan.pareilles++; return; }
        plan.cases.push({ i, j, c, avant, apres, genre: main && main.has(A[i].ligne + ':' + c) ? 'main' : apres ? 'change' : 'vide' });
      });
    });
    const absents = new Map(A.filter(l => l.num && !eps.has(l.ep)).map(l => [l.ep, []]));
    A.forEach((l, i) => {
      if (absents.has(l.ep)) absents.get(l.ep).push(i);
      else if (!prises.has(i)) plan.retirees.push({ i, libre: !l.num || !numeros.has(l.num) });
    });
    plan.absents = [...absents].map(([ep, L]) => ({ ep, L })).sort((x, y) => x.ep - y.ep);
    return plan;
  }

  /**
   * Tout le dépouillement d'après, dans l'ordre : {de: ligne du Sheet d'aujourd'hui (0 : nouvelle), seq, textes}, ou {de} seul pour une ligne
   * gardée telle quelle. choix : garder (Set d'indices de A, séquences absentes du tableau à garder), absents et vides (vrai : garder les
   * épisodes que le tableau n'a pas, les textes qu'il vide), tableau (Set de « ligne:colonne » : cases écrites à la main où il l'emporte),
   * couleurs (vrai : chaque ligne du tableau vient avec ses couleurs, fonds).
   */
  function composer(plan, choix) {
    const { A, B } = plan, out = B.map((l, j) => ({ i: plan.de[j], j })), dit = x => (x.j < 0 ? A[x.i] : B[x.j]);
    const apres = (k, i) => out.splice(k + 1, 0, { i, j: -1 });
    // un épisode absent : en bloc, après la dernière ligne des épisodes qui le précèdent
    if (choix.absents) plan.absents.forEach(({ ep, L }) => { const k = out.reduce((k, x, y) => (dit(x).ep < ep ? y : k), -1); L.forEach((i, n) => apres(k + n, i)); });
    // une séquence : sous la plus grande de celles qui la précèdent, et sous les lignes sans numéro qui les séparaient déjà
    const sous = i => {
      let k = -1; out.forEach((x, y) => { const l = dit(x); if (l.num && avantDe(l, A[i]) <= 0 && (k < 0 || avantDe(l, dit(out[k])) >= 0)) k = y; });
      while (out[k + 1] && !dit(out[k + 1]).num && out[k + 1].i < i) k++;
      return k;
    };
    plan.retirees.forEach(({ i, libre }) => {
      if (!libre || !choix.garder.has(i)) return;
      if (A[i].num) return apres(sous(i), i);
      let k = -1; for (let p = i - 1; p >= 0 && k < 0; p--) k = out.findIndex(x => x.i === p);   // sans numéro : sous la même ligne qu'avant
      apres(k, i);
    });
    const garde = new Set(plan.cases.filter(x => (x.genre === 'main' ? !choix.tableau.has(A[x.i].ligne + ':' + x.c) : x.genre === 'vide' && choix.vides)).map(x => x.j + ':' + x.c));
    return out.map(({ i, j }) => (j < 0 ? { de: A[i].ligne } : Object.assign({ de: i < 0 ? 0 : A[i].ligne, seq: B[j].seq, textes: B[j].textes.map((t, c) => (garde.has(j + ':' + c) ? A[i].textes[c] : t)) }, choix.couleurs ? { fonds: B[j].fonds } : {})));
  }

  const api = { preparer, composer };
  if (noeud) module.exports = api; else root.REMPLACER = api;
})(typeof self !== 'undefined' ? self : this);
