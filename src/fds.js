/* Lecture d'une feuille de service (FDS) à partir des lignes extraites par DepParser.pdfToLines.
   Repères : « FEUILLE DE SERVICE DU JEUDI 9 AVRIL 2026 », « J18 », tableau des séquences (N°SÉQ … TOTAL),
   tableau des comédiens (N° Rôle Comédien 59B 60B … PICK UP), blocs par département (« DÉCORATION / ACCESSOIRES : PAT : 09H30 »),
   prévisions (« PRÉVISIONS DU VENDREDI 10 AVRIL 2026 - J19 »).
   Version 18 : les numéros de séquence sont lus en entier (« 4 B », « 311 BIS », « 431ABC », « 12-13 ») ; ce qui, à la place d'un numéro, n'en est
   pas un, ou est suivi d'autre chose, est gardé dans aVerifier pour être montré. Changer LECTEUR à chaque évolution : les FDS déjà lues le sont à nouveau. */
(function (root) {
  'use strict';
  const LECTEUR = 2;
  const P = typeof module !== 'undefined' && module.exports ? require('./parser.js') : root.DepParser;
  const MONTHS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").toLowerCase();
  const pad = n => String(n).padStart(2, '0');

  function parseDate(text) {
    // « JEUDI 9 AVRIL 2026 », « 1ER MAI 2026 »
    const m = /(\d{1,2})(?:er|ER)?\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})/.exec(text);
    if (!m) return null;
    const mo = MONTHS[fold(m[2])];
    if (!mo) return null;
    return m[3] + '-' + pad(mo) + '-' + pad(+m[1]);
  }
  // numéros écrits dans un texte, sous la forme utilisée pour les retrouver dans le dépouillement (« 4 B » : 4B), sans doublon
  const uniques = l => l.filter((x, i) => l.indexOf(x) === i);
  function seqTokens(s) { return uniques(P.numeros(s).map(P.normId)); }
  const FOOTER = /^(merci de contribuer|formulaire dédié|éco-référente\.|eco-referente\.)/i;
  const DEPT = /^([A-ZÀ-ÖØ-Þ0-9'’ .\/&-]{3,60}?)\s*:\s*(?:PAT\s*:\s*(\d{1,2}\s*H\s*\d{2}))?\s*$/;
  const PLACE_KEYS = ['ADRESSE DU DÉCOR & LIEU DE RDV', 'ADRESSE DU DÉCOR', 'LIEU DE RDV', 'TRANSPORT EN COMMUN', 'HMC', 'LOGES COMÉDIENS', 'CANTINE', 'BUREAU PRODUCTION', 'PARKING', 'STATIONNEMENT', 'CAMIONS', 'CANTINE / PARKING'];

  function parseFDS(parsed) {
    const lines = parsed.lines.map(l => ({ page: l.page, x: l.x, y: l.y, h: l.h, parts: l.parts, text: l.text, t: l.text.replace(/\s+/g, ' ').trim() })).filter(l => l.t && !FOOTER.test(l.t));
    const res = { date: null, jour: null, title: '', horaires: '', pause: '', note: [], places: [], sequences: [], lunchAfter: null, depts: [], previsions: [], warnings: [], aVerifier: [], lecteur: LECTEUR };
    const iTitle = lines.findIndex(l => /FEUILLE DE SERVICE/i.test(l.t));
    if (iTitle >= 0) { res.title = lines[iTitle].t; res.date = parseDate(lines[iTitle].t); }
    // numéro de jour : dans l'en-tête (avant le titre), sinon n'importe où sur la page 1
    const head = lines.slice(0, iTitle >= 0 ? iTitle : 20);
    for (const l of head) { const m = /(?:^|\s)J\s?(\d{1,3})\s*$/.exec(l.t) || /(?:^|\s)J(\d{1,3})(?:\s|$)/.exec(l.t); if (m) { res.jour = 'J' + m[1]; break; } }
    const hor = head.map(l => l.t).join(' ');
    let m = /(\d{1,2}\s*H\s*\d{2})\s*-\s*(\d{1,2}\s*H\s*\d{2})/i.exec(hor.replace(/Pause déjeuner.*$/i, ''));
    if (m) res.horaires = (m[1] + ' - ' + m[2]).replace(/\s*H\s*/gi, 'H');
    m = /Pause déjeuner\s*:\s*(\d{1,2}\s*H\s*\d{2}\s*-\s*\d{1,2}\s*H\s*\d{2})/i.exec(hor);
    if (m) res.pause = m[1].replace(/\s*H\s*/gi, 'H');

    // note à l'équipe
    const iNote = lines.findIndex(l => /^NOTE À L.ÉQUIPE/i.test(fold(l.t).toUpperCase()) || /NOTE A L.EQUIPE/i.test(fold(l.t)));
    const iAddr = lines.findIndex(l => /^ADRESSE DU D/i.test(l.t));
    if (iNote >= 0) {
      for (let i = iNote + 1; i < lines.length && i !== iAddr && !/N°\s?S[ÉE]Q/i.test(lines[i].t); i++) {
        if (lines[i].page !== lines[iNote].page) break;
        res.note.push(lines[i].t);
      }
    }
    // lieux (adresse du décor, cantine, HMC…)
    for (const l of lines) {
      if (l.page > 1) break;
      for (const k of PLACE_KEYS) {
        if (l.t.toUpperCase().startsWith(k + ' ') && l.t.length > k.length + 2) { res.places.push({ label: k, value: l.t.slice(k.length).trim() }); break; }
      }
    }
    const addr = res.places.find(p => /^ADRESSE/.test(p.label));
    res.address = addr ? addr.value : '';

    // séquences : tableau principal (colonne de gauche entre N°SÉQ et TOTAL)
    const iSeq = lines.findIndex(l => /N°\s?S[ÉE]Q/i.test(l.t));
    const fromTable = [];
    if (iSeq >= 0) {
      // la colonne des numéros va de « N°SÉQ » au titre suivant, quand les titres sont des cases séparées
      const tete = lines[iSeq], T = tete.parts || [], k = T.findIndex(p => /S[ÉE]Q/i.test(p.s));
      const x0 = tete.x, x1 = k >= 0 && T[k + 1] ? T[k + 1].x - (tete.h || 10) * 0.3 : null;
      for (let i = iSeq + 1; i < lines.length; i++) {
        const l = lines[i];
        if (/^TOTAL\b/i.test(l.t) || l.page !== lines[iSeq].page) break;
        if (/COUPURE D[ÉE]JEUNER/i.test(l.t)) { res.lunchAfter = fromTable.length ? fromTable[fromTable.length - 1] : null; continue; }
        if (l.x >= x0 + 40) continue;
        const { brut, nums, aVoir } = P.numerosEnTete(l, x1);
        nums.map(P.normId).forEach(n => { if (!fromTable.includes(n)) fromTable.push(n); });
        if (aVoir && brut.length <= 24) res.aVerifier.push({ ecrit: brut, lu: nums[0] ? P.normId(nums[0]) : '' });
      }
    }
    // séquences : en-tête du tableau des comédiens ou des animaux
    let fromCast = [];
    for (const l of lines) {
      const mm = /^(?:N°\s+R[ôo]le\s+Com[ée]dien|ANIMAUX)\s+(.+?)\s+(?:PICK\s?UP|S\/\s?PLACE|HMC|P\.A\.T)/i.exec(l.t);
      if (mm) { fromCast = seqTokens(mm[1]); if (fromCast.length) break; }
    }
    const order = fromTable.length ? fromTable.slice() : fromCast.slice();
    for (const s of fromCast) if (!order.includes(s)) order.push(s);
    res.sequences = order;
    if (fromTable.length && fromCast.length && fromTable.join() !== fromCast.join()) res.warnings.push('Ordre ou liste des séquences différents entre le tableau principal et le tableau des comédiens.');

    // blocs par département (page 2 et suivantes, après le tableau des comédiens)
    let cur = null, sub = '';
    const iCast = lines.findIndex(l => /^N°\s+R[ôo]le/i.test(l.t));
    const startDept = iCast >= 0 ? iCast + 1 : (iSeq >= 0 ? iSeq + 1 : 0);
    for (let i = startDept; i < lines.length; i++) {
      const l = lines[i];
      if (/^PR[ÉE]VISIONS DU/i.test(l.t) || /^TRANSPORTS$/i.test(l.t)) { cur = null; if (/^PR[ÉE]VISIONS/i.test(l.t)) break; continue; }
      const d = DEPT.exec(l.t);
      if (d && !/^SEQ/i.test(l.t) && d[1].trim().length > 2 && (d[2] || /[A-Z]{3}/.test(d[1])) && d[1] === d[1].toUpperCase()) {
        const name = d[1].trim();
        if (cur && !d[2] && /^[A-ZÀ-Þ0-9'’ .\/&-]+$/.test(name) && cur.items.length >= 0 && !isDeptName(name)) { sub = name; continue; }
        cur = { name, pat: d[2] ? d[2].replace(/\s*H\s*/i, 'H') : '', items: [] }; sub = '';
        res.depts.push(cur); continue;
      }
      if (!cur) continue;
      const sm = /^S[ée]q(?:uences?)?\.?\s+([0-9A-Z ,;\/&+.-]+?)\s*:\s*(.+)$/i.exec(l.t);
      if (sm) cur.items.push({ seqs: seqTokens(sm[1]), sub, text: sm[2].trim() });
      else cur.items.push({ seqs: [], sub, text: l.t });
    }
    res.depts = res.depts.filter(d => d.items.length);

    // prévisions des jours suivants
    for (let i = 0; i < lines.length; i++) {
      const pm = /^PR[ÉE]VISIONS DU\s+(.+?)(?:\s*-\s*(J\s?\d{1,3}))?\s*$/i.exec(lines[i].t);
      if (!pm) continue;
      const p = { date: parseDate(pm[1]), jour: pm[2] ? pm[2].replace(/\s/g, '') : null, title: lines[i].t, fields: {}, sequences: [] };
      let prev = lines[i];
      for (let j = i + 1; j < lines.length && !/^PR[ÉE]VISIONS DU/i.test(lines[j].t); j++) {
        const l = lines[j];
        if (l.page !== prev.page || prev.y - l.y > 40) break;
        const fm = /^(HORAIRES|SÉQUENCES|SEQUENCES|EFFET|DÉCOR|DECOR|LIEU|RÔLES|ROLES|ANIMAUX|PERSONNEL SUPPLÉMENTAIRE|MOYENS SUPPLÉMENTAIRES|CASCADEURS|VÉHICULES|VEHICULES|FIGURATION)\s+(.+)$/i.exec(l.t);
        if (fm) p.fields[fm[1].toUpperCase()] = fm[2];
        else if (Object.keys(p.fields).length) { const ks = Object.keys(p.fields); p.fields[ks[ks.length - 1]] += ' ' + l.t; }
        prev = l;
      }
      p.sequences = seqTokens((p.fields['SÉQUENCES'] || p.fields['SEQUENCES'] || '').replace(/\s-\s/g, ' , '));
      for (const k in p.fields) if (p.fields[k].length > 400) p.fields[k] = p.fields[k].slice(0, 400) + '…';
      res.previsions.push(p);
    }
    return res;

    function isDeptName(n) {
      return /^(COSTUMES?|MAQUILLAGE|COIFFURE|D[ÉE]CORATION|ACCESSOIRES|IMAGE|[ÉE]LECTRICIT[ÉE]|MACHINERIE|ANIMAUX|SON|CASCADES?|R[ÉE]GIE|PRODUCTION|MISE EN SC[ÈE]NE|EFFETS|SFX|VFX|V[ÉE]HICULES|FIGURATION|SCRIPT|CAM[ÉE]RA|HMC|ARMES|S[ÉE]CURIT[ÉE]|TRANSPORTS?|PLATEAU)/.test(n);
    }
  }

  const api = { parseFDS, parseDate, LECTEUR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FDS = api;
})(typeof self !== 'undefined' ? self : this);
