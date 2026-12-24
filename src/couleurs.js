/* Couleurs de fond d'un tableau Excel (version 20). SheetJS donne les textes, mais laisse de côté beaucoup de couleurs : celles d'un fichier
   exporté de Numbers (rangées dans une palette propre au fichier), celles du thème d'Excel, celles d'une ligne ou d'une colonne entière. Elles
   sont donc lues ici, dans les fichiers du classeur (.xlsx, .xlsm).
   Rien n'est deviné : une case a la couleur de fond que le fichier lui donne, ou aucune. Blanc = aucune couleur, comme dans le Sheet. Une
   couleur posée par une règle (mise en forme conditionnelle) n'est pas lue : regles dit qu'il y en a. */
(function (root) {
  'use strict';
  // les 64 couleurs numérotées d'Excel, pour un fichier qui n'a pas sa propre palette
  const PALETTE = ('000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 800080 008080 '
    + 'c0c0c0 808080 9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff '
    + 'ff99cc cc99ff ffcc99 3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333').split(' ');
  // couleurs du thème, dans l'ordre où les cases les numérotent (le thème, lui, écrit dk1 avant lt1)
  const THEME = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

  // ---------- lire le XML d'un classeur (sans DOMParser : ce module tourne aussi dans les tests) ----------
  const ATTRS = '((?:[^>"\']|"[^"]*"|\'[^\']*\')*)';          // un « > » peut être écrit entre guillemets
  const attributs = t => { const out = {}; for (const m of t.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = m[2] == null ? m[3] : m[2]; return out; };
  const balise = nom => new RegExp('<(?:\\w+:)?(' + nom + ')(?=[\\s/>])' + ATTRS + '>', 'g');
  const balises = (xml, nom) => [...xml.matchAll(balise(nom))].map(m => attributs(m[2]));
  // contenu de chaque élément de ce nom ; '' s'il est vide
  const elements = (xml, nom) => [...xml.matchAll(balise(nom))].map(m => {
    if (m[2].endsWith('/')) return '';
    const debut = m.index + m[0].length, fin = new RegExp('</(?:\\w+:)?' + nom + '\\s*>', 'g'); fin.lastIndex = debut;
    const f = fin.exec(xml); return f ? xml.slice(debut, f.index) : '';
  });
  const element = (xml, nom) => elements(xml, nom)[0] || '';
  const vrai = v => v === '1' || v === 'true';

  // ---------- une couleur ----------
  /** Éclaircie (t > 0) ou assombrie (t < 0) : la luminosité change, ni la teinte ni la saturation. Excel arrondit autrement (2 / 255 d'écart au plus). */
  function nuancer(hex, t) {
    const v = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(...v), min = Math.min(...v), l = (max + min) / 2, ecart = max - min;
    const s = ecart ? ecart / (1 - Math.abs(2 * l - 1)) : 0, l2 = t < 0 ? l * (1 + t) : l + (1 - l) * t, ecart2 = s * (1 - Math.abs(2 * l2 - 1)), min2 = l2 - ecart2 / 2;
    return v.map(x => Math.round(255 * Math.min(1, Math.max(0, min2 + (ecart ? (x - min) / ecart : 0) * ecart2))).toString(16).padStart(2, '0')).join('');
  }
  /** Couleur de fond de chaque style de case du classeur ('' : aucune). */
  function couleursDesStyles(styles, theme) {
    const propre = balises(element(styles, 'indexedColors'), 'rgbColor').map(a => (a.rgb || '').slice(-6)), palette = PALETTE.map((c, i) => propre[i] || c);
    const themes = THEME.map(nom => { const a = balises(element(theme, nom), 'srgbClr|sysClr')[0] || {}; return a.lastClr || a.val || ''; });
    const couleur = a => {
      let c = (a.rgb ? a.rgb.slice(-6) : a.theme ? themes[+a.theme] : a.indexed ? palette[+a.indexed] : '') || '';
      if (!/^[0-9a-f]{6}$/i.test(c)) return '';
      if (+a.tint) c = nuancer(c, +a.tint);
      return /^f{6}$/i.test(c) ? '' : '#' + c.toLowerCase();
    };
    // un fond uni seulement : les hachures et les dégradés n'ont pas une couleur
    const fonds = elements(element(styles, 'fills'), 'fill').map(x => ((balises(x, 'patternFill')[0] || {}).patternType === 'solid' ? couleur(balises(x, 'fgColor')[0] || {}) : ''));
    return balises(element(styles, 'cellXfs'), 'xf').map(a => fonds[+a.fillId || 0] || '');
  }

  // ---------- une feuille ----------
  const rang = lettres => [...lettres].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
  /**
   * wb : classeur lu par SheetJS avec bookFiles ; taille : { lignes, colonnes } de la grille des textes, qui commence comme elle en haut à
   * gauche de la zone utilisée. Renvoie { fonds: {"ligne:colonne": "#rrggbb"}, regles }, ou null pour un fichier dont les couleurs ne se
   * lisent pas (.xls, .csv, .ods).
   */
  function lire(wb, onglet, taille) {
    const lu = chemin => { const f = wb.files && wb.files[chemin]; return f && f.content ? new TextDecoder().decode(Uint8Array.from(f.content)) : ''; };
    // fichiers liés à celui-ci : { id: { type, chemin } }
    const liens = chemin => {
      const i = chemin.lastIndexOf('/') + 1, out = {};
      balises(lu(chemin.slice(0, i) + '_rels/' + chemin.slice(i) + '.rels'), 'Relationship').forEach(a => {
        const L = []; ((a.Target || '')[0] === '/' ? a.Target : chemin.slice(0, i) + a.Target).split('/').forEach(x => { if (x === '..') L.pop(); else if (x && x !== '.') L.push(x); });
        out[a.Id] = { type: (a.Type || '').split('/').pop(), chemin: L.join('/') };
      });
      return out;
    };
    const deType = (L, type) => (Object.values(L).find(x => x.type === type) || {}).chemin || '';
    const classeur = deType(liens(''), 'officeDocument'), L = liens(classeur), feuille = balises(lu(classeur), 'sheet')[wb.SheetNames.indexOf(onglet)] || {};
    const cle = Object.keys(feuille).find(k => /:id$/.test(k)), xml = cle && L[feuille[cle]] ? lu(L[feuille[cle]].chemin) : '', styles = lu(deType(L, 'styles'));
    if (!xml || !styles) return null;
    const couleurs = couleursDesStyles(styles, lu(deType(L, 'theme'))), debut = /^([A-Z]+)(\d+)/.exec((wb.Sheets[onglet] || {})['!ref'] || 'A1'), l0 = +debut[2] - 1, c0 = rang(debut[1]);
    // le fichier n'écrit pas toutes les cases : une case absente a la couleur de sa ligne, sinon celle de sa colonne
    const colonnes = [], lignes = [], cases = {};
    let l = -1, c = -1;
    for (const m of xml.matchAll(balise('col|row|c'))) {
      const a = attributs(m[2]);
      if (m[1] === 'col') for (let k = Math.max(+a.min - 1 - c0, 0); k < Math.min(+a.max - c0, taille.colonnes); k++) colonnes[k] = couleurs[+a.style || 0] || '';
      else if (m[1] === 'row') { l = a.r ? +a.r - 1 - l0 : l + 1; c = -1 - c0; if (vrai(a.customFormat)) lignes[l] = couleurs[+a.s || 0] || ''; }
      else { c = a.r ? rang(a.r.replace(/\d+$/, '')) - c0 : c + 1; cases[l + ':' + c] = couleurs[+a.s || 0] || ''; }
    }
    const fonds = {};
    for (l = 0; l < taille.lignes; l++) for (c = 0; c < taille.colonnes; c++) {
      const k = l + ':' + c, v = cases[k] != null ? cases[k] : lignes[l] != null ? lignes[l] : colonnes[c];
      if (v) fonds[k] = v;
    }
    const remplies = elements(element(styles, 'dxfs'), 'dxf').map(x => balises(x, 'fill').length > 0);
    return { fonds, regles: balises(xml, 'cfRule').some(a => a.type === 'colorScale' || remplies[+a.dxfId]) };
  }

  const api = { lire, nuancer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.COULEURS = api;
})(typeof self !== 'undefined' ? self : this);
