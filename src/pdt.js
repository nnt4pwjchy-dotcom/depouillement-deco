/* Lecture d'un plan de travail (PDT) à partir des lignes extraites par DepParser.pdfToLines (option « morceaux »).
   Une ligne par séquence : numéro, INT ou EXT, effet, décor… pages… ville. Le jour de tournage est écrit dans la bande SOUS ses séquences :
   « --- END OF DAY 38 -- mercredi 28 avril 2027 -- 8:00 ---- 1 1/8p » (ou « FIN DU JOUR 38 »…). Dans une ligne, « J14 » est le jour de
   l'histoire, pas celui du tournage.
   Rien n'est deviné : numéros, décors et villes sont repris tels qu'écrits, et ce qui ne tombe pas juste est signalé (alertes).
   Changer LECTEUR à chaque évolution : un PDT en attente, déjà lu par une version d'avant, est lu à nouveau. */
(function (root) {
  'use strict';
  const LECTEUR = 1;
  const fold = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").toLowerCase();
  const pad = n => String(n).padStart(2, '0');
  const MOIS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const SEMAINE = [['dimanche', 'sunday'], ['lundi', 'monday'], ['mardi', 'tuesday'], ['mercredi', 'wednesday'], ['jeudi', 'thursday'], ['vendredi', 'friday'], ['samedi', 'saturday']];
  const BANDE = /(?:end\s+of\s+(?:shoot(?:ing)?\s+)?day|fin\s+(?:de\s+la\s+|de\s+|du\s+)?(?:journee|jour|j))\s*(?:n\s?°\s*|#\s*)?(\d{1,3})(?!\d)/;
  const IE = /^(?:int|ext|i\s?\/\s?e|e\s?\/\s?i)\b/;
  const EFFET = /^(?:jour|nuit|matin|soir|aube|aurore|crepuscule|midi|apres|debut|fin|day|night|dawn|dusk|morning|evening|j\b|n\b|d\b)/;
  const HUITIEMES = /^(?:(\d+)\s+)?(\d+)\/8$/;

  function moisDe(mot) {
    const m = fold(mot).replace(/\.$/, '');
    if (m.length < 3) return 0;
    const i = MOIS.findIndex(x => m.startsWith(x)), j = MONTHS.findIndex(x => x.startsWith(m) || m === x);
    return (i >= 0 ? i : j) + 1;
  }
  // « mercredi 28 avril 2027 », « Wednesday, April 28, 2027 », « 28/04/2027 » : la date AAAA-MM-JJ, ou '' si elle n'est pas lisible
  function lireDate(texte) {
    let j, m, a, r;
    if ((r = /(\d{1,2})(?:er)?\s+([a-zà-ÿ]+\.?)\s+(\d{4})/i.exec(texte)) && moisDe(r[2])) { j = +r[1]; m = moisDe(r[2]); a = +r[3]; }
    else if ((r = /([a-z]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(texte)) && moisDe(r[1])) { j = +r[2]; m = moisDe(r[1]); a = +r[3]; }
    else if ((r = /(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(texte))) { j = +r[1]; m = +r[2]; a = +r[3]; }
    else return '';
    const d = new Date(a, m - 1, j);
    return d.getFullYear() === a && d.getMonth() === m - 1 && d.getDate() === j ? a + '-' + pad(m) + '-' + pad(j) : '';
  }
  // le jour de la semaine écrit dans la bande est-il bien celui de la date ?
  function semaineFausse(texte, iso) {
    const t = fold(texte), i = SEMAINE.findIndex(n => n.some(x => t.includes(x)));
    if (i < 0 || !iso) return false;
    const [a, m, j] = iso.split('-').map(Number);
    return new Date(a, m - 1, j).getDay() !== i;
  }
  // « 1 1/8 », « 7/8 », « 2 » : en huitièmes de page
  function huitiemes(t) {
    const s = String(t || '').trim(), m = HUITIEMES.exec(s);
    return m ? (+m[1] || 0) * 8 + +m[2] : /^\d{1,2}$/.test(s) ? +s * 8 : 0;
  }
  function pagesTexte(n) { const e = Math.floor(n / 8), r = n % 8; return e && r ? e + ' ' + r + '/8' : r ? r + '/8' : String(e); }

  // morceaux qui se touchent : une seule case (le logiciel de planning coupe parfois un mot en deux)
  function casesDe(l) {
    const out = [];
    for (const p of l.parts || [{ x: l.x, fin: l.x, s: l.text }]) {
      const d = out[out.length - 1];
      if (d && p.x - d.fin < l.h * 0.15) { d.s += p.s; d.fin = Math.max(d.fin, p.fin); } else out.push({ x: p.x, fin: p.fin, s: p.s });
    }
    return out;
  }
  // colonnes : les endroits où commencent les cases d'assez de lignes
  function colonnesDe(rangs) {
    const xs = [].concat(...rangs.map(r => r.cases.map(c => c.x))).sort((a, b) => a - b), out = [];
    const pas = (rangs[0] ? rangs[0].h : 8) * 0.7, assez = Math.max(2, rangs.length * 0.12);
    for (const x of xs) { const d = out[out.length - 1]; if (d && x - d.fin <= pas) { d.fin = x; d.n++; } else out.push({ x, fin: x, n: 1 }); }
    return out.filter(c => c.n >= assez);
  }

  /** @returns {{lignes: Array, jours: Array, alertes: Array}} dates en AAAA-MM-JJ ; numero, decor et ville tels qu'écrits */
  function parsePDT(parsed) {
    const rangs = [], suite = [];
    for (const l of parsed.lines || []) {
      const cases = casesDe(l), i = cases.findIndex((c, k) => k > 0 && k < 4 && IE.test(fold(c.s))), num = /^\d/.test(cases[0].s);
      const b = BANDE.exec(fold(l.text)), reste = b ? l.text.slice(b.index + b[0].length) : '', iso = lireDate(reste);
      // « 307C EXT JOUR RUE Poursuite, fin J6 » est une séquence, pas une bande
      if (b && !(num && (i > 0 || !iso))) {
        const p = /((?:\d+\s+)?\d+\/8|\d+)\s*(?:p|pgs?|pages?)\.?\s*[-–—=]*\s*$/i.exec(reste);
        suite.push({ bande: true, jour: 'J' + +b[1], n: +b[1], date: iso, texte: l.text, annonce: p ? huitiemes(p[1]) : null, page: l.page });
        continue;
      }
      const r = { cases, h: l.h, page: l.page, ie: i, num };
      suite.push(r);
      if (r.num && i > 0) rangs.push(r);
    }
    const res = { lignes: [], jours: [], alertes: [] };
    if (!rangs.length) return res;

    // colonnes communes à toutes les lignes de séquence
    const cols = colonnesDe(rangs), tol = rangs[0].h * 0.7;
    const colDe = c => { let k = -1; cols.forEach((q, j) => { if (c.x >= q.x - tol) k = j; }); return k; };
    const iIE = colDe(rangs[0].cases[rangs[0].ie]);
    const part = (k, test) => { let n = 0, ok = 0; for (const r of rangs) for (const c of r.cases) if (colDe(c) === k) { n++; if (test(c.s.trim())) ok++; } return n ? ok / n : 0; };
    const suivantes = cols.map((c, k) => k).filter(k => k > iIE && part(k, s => /[\p{L}\d]/u.test(s)) > 0.5);
    const iEffet = suivantes.length && part(suivantes[0], s => EFFET.test(fold(s))) > 0.5 ? suivantes[0] : -1;
    const iDecor = suivantes.find(k => k > iEffet);
    const iPages = cols.map((c, k) => [part(k, s => HUITIEMES.test(s)), k]).sort((a, b) => b[0] - a[0]).filter(x => x[0] > 0.3).map(x => x[1])[0];
    // la ville est la dernière colonne de texte, à droite des pages
    const derniere = suivantes[suivantes.length - 1];
    const iVille = iPages != null && derniere > iPages && part(derniere, s => /\p{L}{2}|\?/u.test(s)) > 0.6 ? derniere : -1;
    const xNum = Math.max(...rangs.map(r => r.cases[0].x)) + tol;
    const texte = (r, de, a) => r.cases.filter(c => { const k = colDe(c); return k >= de && k <= a; }).map(c => c.s.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

    let groupe = [], avant = null;
    const fermer = b => {
      const saut = b && avant && b.n > avant.n + 1;
      const surs = saut ? groupe.filter(g => g.page === b.page) : b ? groupe : [];
      // des pages manquent avant cette bande : ce qui est sur une page d'avant peut être d'un autre jour, donc sans date
      groupe.forEach(g => { const ok = surs.includes(g); g.l.date = ok ? b.date : ''; g.l.jour = ok ? b.jour : ''; res.lignes.push(g.l); });
      if (b) {
        const lu = surs.reduce((n, g) => n + huitiemes(g.l.pages), 0);
        res.jours.push({ jour: b.jour, date: b.date, n: surs.length, annonce: b.annonce == null ? '' : pagesTexte(b.annonce), lu: pagesTexte(lu) });
        if (saut) res.alertes.push({ type: 'saut', de: avant.n + 1, a: b.n - 1 });
        else if (!avant && b.n > 1) res.alertes.push({ type: 'debut', n: b.n });
        if (!b.date) res.alertes.push({ type: 'date', jour: b.jour, texte: b.texte });
        else if (semaineFausse(b.texte, b.date)) res.alertes.push({ type: 'semaine', jour: b.jour, date: b.date, texte: b.texte });
        if (b.annonce != null && iPages != null && b.annonce !== lu) res.alertes.push({ type: 'pages', jour: b.jour, date: b.date, annonce: pagesTexte(b.annonce), lu: pagesTexte(lu), moins: lu < b.annonce });
        avant = b;
      }
      groupe = [];
    };
    for (const r of suite) {
      if (r.bande) { fermer(r); continue; }
      // une ligne sans INT ni EXT, mais avec un numéro à la place du numéro et un décor : c'est une séquence aussi
      if (!r.num || !(r.ie > 0 || (r.cases[0].x <= xNum && iDecor != null && r.cases.some((c, k) => k > 0 && colDe(c) === iDecor)))) continue;
      const debut = r.ie > 0 ? r.ie : r.cases.findIndex((c, k) => k > 0 && colDe(c) >= iIE);
      const l = { numero: r.cases.slice(0, debut).map(c => c.s.trim()).join(' ').replace(/\s+/g, ' ').trim(), effet: '', decor: '', pages: '', ville: '', note: '', date: '', jour: '' };
      l.effet = ((r.ie > 0 ? r.cases[r.ie].s.trim() : '') + ' ' + (iEffet >= 0 ? texte(r, iEffet, iEffet) : '')).trim();
      if (iDecor != null) l.decor = texte(r, iDecor, iDecor);
      if (iPages != null) {
        // une note seule de son espèce n'a pas de colonne à elle : elle suit le nombre de pages dans la même case
        const m = /^((?:\d+\s+)?\d+\/8|\d{1,2})(?:\s+(.*))?$/.exec(texte(r, iPages, iPages));
        l.pages = m ? m[1] : '';
        l.note = [m ? m[2] : texte(r, iPages, iPages), texte(r, iPages + 1, iVille >= 0 ? iVille - 1 : cols.length)].filter(Boolean).join(' ');
      }
      if (iVille >= 0) l.ville = texte(r, iVille, cols.length);
      groupe.push({ l, page: r.page });
    }
    if (groupe.length) fermer(null);
    const sans = res.lignes.filter(l => !l.date).length;
    if (sans) res.alertes.push({ type: 'sansDate', n: sans });
    if (iVille < 0) res.alertes.push({ type: 'villes' });
    return res;
  }

  const api = { parsePDT, lireDate, huitiemes, pagesTexte, LECTEUR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PDT = api;
})(typeof self !== 'undefined' ? self : this);
