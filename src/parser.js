/* Lecture du scénario (PDF) et du dépouillement (.numbers / .xlsx / .csv).
   Partagé entre la page et les tests Node. */
(function (root) {
  'use strict';

  // ---------- utilitaires ----------
  function fold(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[’`]/g, "'").toLowerCase();
  }
  // "25 B" / "25b" / 25 / "25.0" -> "25B" ; « 12-13 » reste entier (un trait ou un point entre deux chiffres fait partie du numéro)
  function normId(v) {
    if (v == null) return '';
    // 12.000000000000002 / 12.999999999999998 : bruit d'arrondi d'un tableur, c'est 12 / 13
    if (typeof v === 'number' && Math.abs(v - Math.round(v)) < 1e-6) v = Math.round(v);
    let s = String(v).trim();
    if (/^\d+\.\d+$/.test(s) && Math.abs(+s - Math.round(+s)) < 1e-6) s = String(Math.round(+s));
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
    return s.toUpperCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, '')
      .replace(/[.\-_]+/g, (m, i, t) => /\d/.test(t[i - 1] || '') && /\d/.test(t[i + m.length] || '') ? m[0] : '');
  }
  // un numéro écrit : chiffres, puis BIS, TER, QUATER…, une ou deux lettres, ou une suite de lettres collée (« 431ABC »)
  const LATIN = 'BIS|TER|QUATER|QUINQUIES|SEXIES';
  const SUITE = '(?=[A-H]{3,8}(?![A-Z]))A?B?C?D?E?F?G?H?', RE_SUITE = new RegExp('^' + SUITE + '$', 'i');
  function leadNum(id) { const m = /^(\d+)/.exec(id); return m ? parseInt(m[1], 10) : Infinity; }
  // épisode d'après le numéro de séquence : 1 à 199 = ép. 1, 200 à 299 = ép. 2, 300 à 399 = ép. 3…
  // 0 = pas de numéro lisible
  function epOf(id) { const n = leadNum(String(id || '')); return isFinite(n) ? Math.max(1, Math.floor(n / 100)) : 0; }
  // ordre des numéros : 12, 12 en double, 12 A, 12 B, 12 BIS, 12 TER, 12 QUATER, 13. Le script Google suit le même (rangSeq_).
  const RANG_LATIN = { BIS: '{2', TER: '{3', QUATER: '{4', QUINQUIES: '{5', SEXIES: '{6' };
  function cmpId(a, b) {
    const na = leadNum(a), nb = leadNum(b);
    if (na !== nb) return na - nb;
    const cle = id => { const m = /^\d*([^~]*)(~\d+)?$/.exec(id) || [id, id]; return (RANG_LATIN[m[1]] || m[1]) + (m[2] ? '\u0001' + m[2] : ''); };
    const x = cle(a), y = cle(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  // ---------- numéros écrits dans une FDS ou un plan de travail ----------
  // Chaque numéro est lu en entier (« 4 B », « 311 BIS », « 431ABC », « 12-13 », « 347pel ») : l'app cherche ensuite exactement ce
  // numéro dans le dépouillement et liste ceux qu'elle ne trouve pas. Rien n'est coupé ni corrigé.
  const NUMERO = (() => {
    const un = '\\d{1,4}(?:[A-Za-z]{1,8}|\\s?(?:' + LATIN + ')|\\s[A-Z](?![\'’.]|\\/[A-Za-z]))?(?![A-Za-z0-9])';
    return un + '(?:[-.]' + un + ')*(?!:\\d)';
  })();
  const MOT_NUM = /(^|[^A-Za-zÀ-ÿ])(?:S[ÉE]Q(?:UENCES?)?|SC[ÈE]NES?|S|N\s?[°ºo])\s*\.?\s*(?=\d)/gi;
  // liste de numéros séparés par des espaces, des virgules, « / », « + » ou « et » : « 59B 60 B », « 12, 13 A et 14 »
  function numeros(texte) {
    const t = String(texte == null ? '' : texte).replace(/\s+/g, ' ').replace(MOT_NUM, '$1 ');
    const re = new RegExp('(^|[^A-Za-z0-9.:-])(' + NUMERO + ')', 'gi'), out = [];
    for (let m; (m = re.exec(t));) out.push(m[2].trim());
    return out;
  }
  // la première case d'une ligne, reconnue au blanc qui la suit ou à la position de la colonne suivante (xMax)
  function premiereCase(ligne, xMax) {
    const h = ligne.h || 10, L = ligne.parts || [{ x: ligne.x, fin: ligne.x, s: ligne.text }];
    let t = '', fin = null, seule = false;
    for (const p of L) {
      if (fin != null && (p.x - fin > h * 0.75 || p.x >= (xMax || Infinity))) { seule = true; break; }
      t += (fin != null && p.x - fin > h * 0.15 ? ' ' : '') + p.s; fin = p.fin;
      if (/\s{2,}/.test(p.s)) { seule = true; break; }
    }
    return { brut: t.split(/\s{2,}/)[0].trim(), seule };
  }
  // les numéros de cette case. Si elle contient aussi du texte (« 4 B BAR », « 12/13 BAR » sans colonnes séparées), seuls les numéros du
  // début comptent, et J ou N y est l'effet (jour, nuit) : « 4 J BAR » est la séquence 4. aVoir : la case n'est pas un simple numéro, à signaler.
  function numerosEnTete(ligne, xMax) {
    const { brut, seule } = premiereCase(ligne, xMax), t = brut.replace(MOT_NUM, '$1 ').trim();
    const entre = '\\s*[,;/&+]\\s*|\\s+et\\s+', liste = (sep, fin) => new RegExp('^(?:' + NUMERO + ')(?:(?:' + sep + ')(?:' + NUMERO + '))*' + fin, 'i');
    if (liste(entre + '|\\s+', '$').test(t)) return { brut, nums: numeros(t), aVoir: false };
    const m = liste(entre, '').exec(t);
    return { brut, nums: m ? numeros(m[0].replace(/(\d)\s[JN]$/i, '$1')) : [], aVoir: /^\d/.test(t) && (!m || seule) && !/^\d{1,2}\s*[hH:]/.test(t) };
  }

  // ---------- PDF -> lignes ----------
  // texte à retirer (filigrane nominatif) : correspondance exacte, sans tenir compte
  // des majuscules ni des espaces. Rien n'est deviné : seul le texte saisi est retiré.
  function stripRegex(list) {
    const words = (list || []).map(t => String(t).trim()).filter(Boolean);
    if (!words.length) return null;
    const esc = t => t.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
    return new RegExp(words.map(esc).join('|'), 'gi');
  }
  async function pdfToLines(pdfjsLib, data, onProgress, opts) {
    const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const out = [];
    const re = stripRegex(opts && opts.strip);
    // mots isolés d'un filigrane écrit en biais (un mot par morceau de texte)
    const wordSet = new Set((opts && opts.strip || []).flatMap(t => String(t).trim().toUpperCase().split(/\s+/)).filter(Boolean));
    let removed = 0;
    const cut = s => { if (!re) return s; return s.replace(re, () => { removed++; return ' '; }); };
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const rows = [];
      // page tournée (plan de travail en paysage) : le texte est remis à l'endroit, comme à l'écran
      const v = vp.transform, tourne = (page.rotate || 0) % 360 !== 0;
      const droit = t => [v[0] * t[0] + v[2] * t[1], -(v[1] * t[0] + v[3] * t[1]), v[0] * t[2] + v[2] * t[3], -(v[1] * t[2] + v[3] * t[3]), v[0] * t[4] + v[2] * t[5] + v[4], vp.height - (v[1] * t[4] + v[3] * t[5] + v[5])];
      for (const brut of tc.items) {
        if (!brut.str || !brut.str.trim()) continue;
        const it0 = tourne ? Object.assign({}, brut, { transform: droit(brut.transform) }) : brut;
        const tilted = Math.abs(it0.transform[1]) > 0.01 || Math.abs(it0.transform[2]) > 0.01;
        if (re && tilted && wordSet.has(it0.str.trim().toUpperCase())) { removed++; continue; }
        const it = re ? Object.assign({}, it0, { str: cut(it0.str) }) : it0;
        if (!it.str.trim()) continue;
        const x = it.transform[4], y = it.transform[5];
        const h = Math.abs(it.transform[3]) || it.height || 10;
        let row = rows.find(r => Math.abs(r.y - y) < Math.max(2, h * 0.4));
        if (!row) { row = { y, h, items: [] }; rows.push(row); }
        row.items.push({ x, w: it.width || 0, s: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) {
        r.items.sort((a, b) => a.x - b.x);
        let txt = '', end = null;
        for (const it of r.items) {
          if (end != null && it.x - end > r.h * 0.15 && !/\s$/.test(txt) && !/^\s/.test(it.s)) txt += ' ';
          txt += it.s; end = it.x + it.w;
        }
        txt = cut(txt).replace(/\s+/g, ' ').trim();
        if (!txt) continue;
        const ligne = { page: p, y: r.y, x: r.items[0].x, h: r.h, text: txt, pageW: vp.width, pageH: vp.height };
        // FDS et PDT : les morceaux de la ligne et leur position, pour retrouver les colonnes
        if (opts && opts.morceaux) ligne.parts = r.items.map(it => ({ x: it.x, fin: it.x + it.w, s: cut(it.s).trim() })).filter(it => it.s);
        out.push(ligne);
      }
      if (onProgress) onProgress(p, doc.numPages);
    }
    return { lines: out, numPages: doc.numPages, removed };
  }

  // ---------- découpage en séquences ----------
  const IE = '(INT\\s*\\.?\\s*\\/\\s*EXT|EXT\\s*\\.?\\s*\\/\\s*INT|INT|EXT|I\\s*\\/\\s*E)';
  const MOMENT = '(JOUR|NUIT|SOIR|MATIN|MATINEE|MATINÉE|AUBE|AURORE|CREPUSCULE|CRÉPUSCULE|FIN DE JOURNEE|FIN DE JOURNÉE|FIN DE JOUR|MIDI|APRES-MIDI|APRÈS-MIDI|NUIT AMERICAINE|NUIT AMÉRICAINE|CONTINU|CONTINUITE|CONTINUITÉ|PLUS TARD|J|N)';
  // 103 Int. SALON RECEPTION JOUR   |  25 B - INT/JOUR - HOPITAL   |  12. EXT. RUE - NUIT 12
  // version 18 : 12 QUATER, 431ABC
  const HEAD = new RegExp(
    '^\\s*(\\d{1,4}(?:\\s?[A-Z]{1,2}\\b|\\s?(?:' + LATIN + ')\\b|' + SUITE + '\\b)?)\\s*[.\\-–—):]?\\s+' + IE + '\\b\\.?\\s*[\\/\\-–—.,:]?\\s*(.*)$', 'i');
  const MOMENT_END = new RegExp('(?:^|[\\s\\/\\-–—.,(])' + MOMENT + '\\s*\\)?\\s*(?:\\d{1,4}\\s?(?:' + LATIN + '|' + SUITE + '|[A-Z]{0,2}))?\\s*$', 'i');
  const MOMENT_START = new RegExp('^' + MOMENT + '\\b\\s*[\\/\\-–—.,:]?\\s*(.*)$', 'i');
  const NOISE = [
    /^\(?\s*suite\s*\)?\s*:?$/i, /^\(?\s*continued\s*\)?$/i, /^\d{1,4}\s*\.?$/, /^page\s*\d+/i,
    /^\(?\s*(more|à suivre|a suivre)\s*\)?$/i,
  ];
  const TRANSITIONS = /^(FONDU|CUT|NOIR|FIN|OUVERTURE|FERMETURE|ENCHAINE|ENCHAÎNE|RETOUR|INSERT|FLASH|GENERIQUE|GÉNÉRIQUE|CARTON|TITRE|SUR L'?ECRAN|SUR L'?ÉCRAN|PLAN|SÉQUENCE|SEQUENCE|INTERCUT|MONTAGE|SUITE|OFF|V\.?O\.?)\b/;

  // intitulés hors du format « 103 INT. DÉCOR - JOUR » :
  //   « 307ANDERLECHT - RUE - JOUR 307 »          (pas d'INT/EXT, numéro collé)
  //   « 301 MARSEILLE - INT. COMMISSARIAT - JOUR 301 » (lieu avant INT/EXT)
  //   « 317 MARSEILLE - INT. VOITURE SOCRATE 317 »  (pas de moment)
  //   « 311bis MARSEILLE - INT. BAR - SOIR 311bis »   (suffixe en minuscules)
  //   « 212 SÉQUENCE DE MONTAGE ! 212 »             (numéro répété de chaque côté)
  // Texte en capitales obligatoire. Intitulé « fort » : INT/EXT présent ou numéro répété en fin de ligne.
  // Intitulé « faible » (seulement un moment en fin de ligne) : vérifié ensuite sur la numérotation.
  const LOOSE = new RegExp('^\\s*(\\d{1,4})(?:\\s?(' + casse(LATIN) + '|[A-Za-z]{1,2})(?=[\\s.\\-–—):])|(' + SUITE + ')(?=[\\s.\\-–—):])|(' + LATIN.toLowerCase() + '|[a-z])(?=[A-ZÀ-Þ]))?\\s*[.\\-–—):]?\\s*(\\S.*)$');
  // « bis », « BIS » ou « Bis » sans rendre toute l'expression insensible aux majuscules
  function casse(t) { return t.replace(/[A-Z]/g, c => '[' + c + c.toLowerCase() + ']'); }
  // « SÉQUENCE 12 », « SÉQ. 12 », « SCÈNE 12 », « S12 » : le mot est retiré, le numéro est lu comme les autres
  const MOT_SEQ = /^\s*(?:S[ÉE]Q(?:UENCES?)?|SC[ÈE]NE|SC|S)\s*\.?\s*(?:N\s*[°ºo]\s*)?[:\-–—]?\s*(?=\d)/i;
  const IE_ANY = /(^|[\s\-–—.,:\/])(INT\s*\.?\s*\/\s*EXT|EXT\s*\.?\s*\/\s*INT|INT|EXT)\b\.?/i;
  // « 6 LE LENDEMAIN : 6 » : « LE » n'est pas un suffixe. On essaie avec et sans suffixe, on garde la lecture la plus sûre.
  // « 301 LA VALENTINE - INT. … 301 » : « LA » est le début du lieu, pas un suffixe comme dans « 25 B » ou « 311bis ».
  // On garde la lecture dont le numéro se retrouve en fin de ligne ; à défaut, un suffixe de deux lettres
  // (LA, LE, DU…) n'est retenu que si c'est bis ou ter.
  function parseLooseHeading(text) {
    const mm = LOOSE.exec(text);
    if (!mm) return null;
    const suf = mm[2] || mm[3] || mm[4] || '';
    const a = looseTry(text, false);
    if (!suf) return a;
    const b = looseTry(text, true);
    if (a && a.repeated) return a;
    if (b && b.repeated) return b;
    if (suf.length > 1 && !mm[3] && !new RegExp('^(?:' + LATIN + ')$', 'i').test(suf)) return b || null;
    return a || b;
  }
  function looseTry(text, noSuffix) {
    const m = LOOSE.exec(text);
    if (!m) return null;
    if (noSuffix) { m[5] = text.slice(text.indexOf(m[1]) + m[1].length).replace(/^\s*[.\-–—):]?\s*/, ''); m[2] = m[3] = m[4] = ''; }
    const suf = m[2] || m[3] || m[4] || '';
    const label = m[1] + (suf ? (RE_SUITE.test(suf) ? '' : ' ') + suf.toUpperCase() : '');
    let rest = m[5].trim();
    const again = new RegExp('\\s+' + m[1] + (suf ? '\\s?' + suf : '') + '\\s*\\.?\\s*$', 'i');
    const repeated = again.test(rest);
    rest = rest.replace(again, '').trim();
    if (/[a-zß-öø-ÿ]/.test(rest)) return null; // texte d'action ou de dialogue
    if (!/[A-ZÀ-Þ]{2}/.test(rest)) return null;
    let lieu = '', ie = '', body = rest;
    const im = IE_ANY.exec(rest);
    if (im) {
      lieu = rest.slice(0, im.index + im[1].length).replace(/[\s\-–—.,:\/]+$/, '').trim();
      const t = im[2].toUpperCase().replace(/[\s.]/g, '');
      ie = t === 'EXT/INT' ? 'EXT/INT' : t;
      body = rest.slice(im.index + im[0].length);
    }
    let moment = '';
    const me = MOMENT_END.exec(body);
    if (me && me[1].length >= 3) { moment = me[1].toUpperCase(); body = body.slice(0, me.index); }
    if (!moment && !ie && !repeated) return null;
    body = body.replace(/^[\s\-–—.,:\/]+|[\s\-–—.,:\/!?…]+$/g, '').trim();
    if (!body && !lieu) return null;
    let decor = body || lieu, sous = '';
    const sp = body.split(/\s+[-–—\/]\s+|\s*[\/–—]\s*|\s+-\s*|\s*-\s+/).map(x => x.trim()).filter(Boolean);
    if (sp.length > 1) { decor = sp[0]; sous = sp.slice(1).join(' - '); }
    return {
      label, id: normId(label), intExt: ie === 'EXT/INT' ? 'INT/EXT' : ie, lieu: lieu.toUpperCase(),
      moment, decor: decor.toUpperCase(), sousDecor: sous.toUpperCase(),
      heading: text.trim(), loose: true, strong: !!ie || repeated, repeated,
    };
  }

  function parseHeading(entier) {
    const text = entier.replace(MOT_SEQ, ''), h = lireIntitule(text);
    if (h && text !== entier) h.heading = entier.trim();
    return h;
  }
  function lireIntitule(text) {
    const m = HEAD.exec(text);
    if (!m) return parseLooseHeading(text);
    let rest = m[3].trim();
    let moment = '';
    // moment éventuellement en tête ("INT/JOUR - HOPITAL")
    const ms = MOMENT_START.exec(rest);
    if (ms && ms[1].length > 1) { moment = ms[1]; rest = ms[2]; }
    else {
      const me = MOMENT_END.exec(rest);
      if (me) { moment = me[1]; rest = rest.slice(0, me.index).trim(); }
    }
    // numéro répété en fin de ligne
    rest = rest.replace(new RegExp('\\s+' + m[1].replace(/\s/g, '\\s?') + '\\s*$', 'i'), '').trim();
    rest = rest.replace(/[\s\-–—.,:\/]+$/, '').trim();
    if (!rest && !moment) return null;
    const ie = m[2].toUpperCase().replace(/[\s.]/g, '');
    let decor = rest, sous = '';
    const sp = rest.split(/\s+[-–—\/]\s+|\s*[\/–—]\s*|\s+-\s*|\s*-\s+/).map(s => s.trim()).filter(Boolean);
    if (sp.length > 1) { decor = sp[0]; sous = sp.slice(1).join(' - '); }
    return {
      label: m[1].replace(/\s+/g, ' ').toUpperCase(),
      id: normId(m[1]),
      intExt: ie === 'I/E' ? 'INT/EXT' : ie,
      moment: moment.toUpperCase().replace(/^J$/, 'JOUR').replace(/^N$/, 'NUIT'),
      decor: decor.toUpperCase(), sousDecor: sous.toUpperCase(),
      heading: text.trim(),
    };
  }

  function isCharacterCue(line, pageW) {
    const t = line.text.trim();
    if (t.length < 2 || t.length > 40) return null;
    const core = t.replace(/\s*\(.*?\)\s*/g, ' ').replace(/[.:]+$/, '').trim();
    if (!core || core.length > 30) return null;
    if (!/^[A-ZÀ-ÖØ-Þ0-9' .\-]+$/.test(core)) return null;
    if (!/[A-ZÀ-ÖØ-Þ]{2}/.test(core)) return null;
    if (core.split(/\s+/).length > 4) return null;
    if (TRANSITIONS.test(core)) return null;
    if (pageW && line.x < pageW * 0.25) return null; // les noms sont décalés vers le centre
    return core.replace(/\s+/g, ' ');
  }

  // numéros de séquence posés dans la marge, un peu au-dessus ou au-dessous de la ligne d'intitulé :
  // le PDF les sort sur une ligne à part (« 307 » puis « ANDERLECHT - RUE - JOUR »). On les recolle.
  // « 307 », « 307 A », « 12. », ou le même numéro des deux côtés de la page (« 307 307 »)
  const BARE = new RegExp('^\\s*(\\d{1,4})(?:\\s?([A-Z]{1,2}|' + LATIN + '|' + SUITE + '))?\\s*\\.?(?:\\s+\\1(?:\\s?(?:[A-Z]{1,2}|' + LATIN + '|' + SUITE + '))?\\s*\\.?)?\\s*$');
  // « SÉQUENCE 12 » seule sur sa ligne, l'intitulé dessous : même recollage, avec un peu plus de blanc entre les deux
  const seulNumero = t => { const s = t.replace(MOT_SEQ, ''); return { m: BARE.exec(s), mot: s !== t }; };
  function mergeMarginNumbers(lines) {
    const merged = {}, drop = {};
    for (let i = 0; i < lines.length; i++) {
      const { m, mot } = seulNumero(lines[i].text);
      if (!m || drop[i]) continue;
      const L = lines[i], num = m[1] + (m[2] ? (RE_SUITE.test(m[2]) ? '' : ' ') + m[2] : '');
      const tol = mot ? Math.max((L.h || 12) * 3.2, 40) : Math.max((L.h || 12) * 1.6, 16);
      for (const j of mot ? [i + 1] : [i + 1, i - 1, i + 2, i - 2]) {
        const N = lines[j];
        if (!N || drop[j] || merged[j] != null || N.page !== L.page || Math.abs(N.y - L.y) > tol || BARE.test(N.text)) continue;
        if (parseHeading(N.text)) break; // la ligne voisine est déjà un intitulé complet
        if (parseHeading(num + ' ' + N.text)) { merged[j] = num + ' ' + N.text; drop[i] = true; break; }
      }
    }
    const out = [];
    lines.forEach((l, i) => { if (!drop[i]) out.push(merged[i] != null ? Object.assign({}, l, { text: merged[i] }) : l); });
    return out;
  }

  // aperçu anonyme de la mise en page (pour comprendre un PDF mal lu sans partager le scénario) :
  // lettres remplacées par A / a, sauf les mots d'intitulé (INT, EXT, JOUR, NUIT…), chiffres et ponctuation gardés.
  const KEEP = /^(INT|EXT|I|E|JOUR|NUIT|SOIR|MATIN|MATINEE|MATINÉE|AUBE|AURORE|CREPUSCULE|CRÉPUSCULE|MIDI|CONTINU|CONTINUITE|CONTINUITÉ|SUITE|FIN|DE|JOURNEE|JOURNÉE|APRES|APRÈS|PLUS|TARD|J|N)$/i;
  function maskText(t) {
    return String(t).replace(/[A-Za-zÀ-ÖØ-öø-ÿ]+/g, w => KEEP.test(w) ? w : w.replace(/[A-ZÀ-ÖØ-Þ]/g, 'A').replace(/[a-zß-öø-ÿ]/g, 'a'));
  }
  function diagLines(parsed, max) {
    const out = [];
    const lines = mergeMarginNumbers(parsed.lines), heads = detectHeads(lines);
    for (const [i, l] of lines.entries()) {
      const t = l.text;
      const cand = /^\s*\d/.test(t) || new RegExp('(?:^|[\\s\\/\\-–—.,(])' + MOMENT + '\\b', 'i').test(t) || /\b(INT|EXT)\b/i.test(t);
      if (!cand) continue;
      out.push('p' + l.page + ' x' + Math.round(l.x / (l.pageW || 600) * 100) + '% y' + Math.round(l.y) + ' h' + Math.round(l.h || 0) + (heads[i] && heads[i] !== 'skip' ? ' [INTITULÉ] ' : ' ') + maskText(t).slice(0, 90));
      if (out.length >= (max || 40)) break;
    }
    return out;
  }

  function detectHeads(lines) {
    // intitulés candidats. Ceux sans INT/EXT (« loose ») doivent en plus suivre la numérotation :
    // pas de recul, pas de doublon, et pas de numéro isolé hors de la centaine principale du PDF
    // (« 2 POLICIERS EN CIVIL - NUIT » au milieu de l'épisode 3 reste du texte).
    const heads = lines.map(ln => NOISE.some(r => r.test(ln.text)) || BARE.test(ln.text) ? 'skip' : parseHeading(ln.text));
    const byHundred = {};
    heads.forEach(h => { if (h && h !== 'skip') { const c = Math.floor(leadNum(h.id) / 100); byHundred[c] = (byHundred[c] || 0) + 1; } });
    // si le PDF a des intitulés sûrs (INT/EXT, ou numéro répété en fin de ligne), les intitulés faibles sont ignorés
    const hasSure = heads.some(h => h && h !== 'skip' && (!h.loose || h.strong));
    if (hasSure) heads.forEach((h, i) => { if (h && h !== 'skip' && h.loose && !h.strong) heads[i] = null; });
    let lastN = -Infinity, lastId = null;
    heads.forEach((h, i) => {
      if (!h || h === 'skip') return;
      const n = leadNum(h.id);
      if (h.loose && !h.strong && (n < lastN || h.id === lastId || (byHundred[Math.floor(n / 100)] || 0) < 3 && Object.values(byHundred).some(v => v >= 3))) { heads[i] = null; return; }
      lastN = n; lastId = h.id;
    });
    return heads;
  }

  function splitScenes(parsed) {
    const lines = mergeMarginNumbers(parsed.lines);
    const scenes = [];
    const pre = [];
    let cur = null;
    const heads = detectHeads(lines);
    for (const [li, ln] of lines.entries()) {
      if (heads[li] === 'skip') continue;
      const h = heads[li];
      if (h) {
        delete h.loose; delete h.strong; delete h.repeated;
        cur = Object.assign(h, { page: ln.page, lines: [], chars: {} });
        scenes.push(cur); continue;
      }
      if (!cur) { pre.push(ln.text); continue; }
      cur.lines.push(ln);
      const ch = isCharacterCue(ln, ln.pageW);
      if (ch) cur.chars[ch] = (cur.chars[ch] || 0) + 1;
    }
    // longueur approximative en pages (huitièmes) d'après la position verticale
    const usable = lines.length ? (lines[0].pageH - 140) : 700;
    scenes.forEach((s, i) => {
      const next = scenes[i + 1];
      const startPos = s.page + (1 - (lineY(s, lines) - 70) / usable);
      const endPos = next ? next.page + (1 - (lineY(next, lines) - 70) / usable)
        : (s.lines.length ? s.lines[s.lines.length - 1].page + 1 - (s.lines[s.lines.length - 1].y - 70) / usable : startPos + 0.125);
      const len = Math.max(0.125, endPos - startPos);
      s.eighths = Math.max(1, Math.round(len * 8));
      // texte : paragraphes en recollant les lignes consécutives
      const paras = [];
      let buf = '', prev = null;
      for (const l of s.lines) {
        const isCue = isCharacterCue(l, l.pageW);
        const gap = prev ? (prev.page === l.page ? prev.y - l.y : 99) : 0;
        if (prev && (isCue || gap > 18 || Math.abs(prev.x - l.x) > 20 || isCharacterCue(prev, prev.pageW))) {
          if (buf) paras.push(buf); buf = '';
        }
        buf = buf ? (buf.endsWith('-') ? buf.slice(0, -1) + l.text : buf + ' ' + l.text) : l.text;
        prev = l;
      }
      if (buf) paras.push(buf);
      s.text = paras.join('\n');
      s.characters = Object.keys(s.chars).map(n => n.replace(/\s*\((OFF|O\.S\.|V\.O\.|VO|SUITE|CONT'D|CONT)\)\s*/gi, '').trim())
        .filter((v, k, a) => v && a.indexOf(v) === k);
      delete s.lines; delete s.chars;
    });
    // doublons d'id (numérotation répétée) : on suffixe
    const seen = {};
    for (const s of scenes) {
      if (seen[s.id]) { seen[s.id]++; s.id = s.id + '~' + seen[s.id]; } else seen[s.id] = 1;
    }
    return { scenes, preamble: pre.join('\n') };

    function lineY(s, all) {
      // y de l'intitulé : on le retrouve dans les lignes
      const l = all.find(x => x.page === s.page && x.text.trim() === s.heading);
      return l ? l.y : (s.pageH || 800) - 70;
    }
  }

  // ---------- dépouillement ----------
  // Version 18 : le titre entier doit dire le rôle, le titre le plus précis passe d'abord, et un rôle va à une seule colonne.
  // « ACTION DÉCO », « N° DE PLAN », « SCÈNE DE CRIME », « EFFETS SPÉCIAUX » ou « RÉSUMÉ DÉCO » restent des besoins déco.
  const NO = '(?:n°|no|num|numero)', JN = '(?: (?:jour|nuit|j|n|jn))';
  const TITRES = {
    seq: ['(?:' + NO + ' ?(?:de |des )?)?seq(?:s|uences?)?(?: ' + NO + ')?', '(?:' + NO + ' ?(?:de |des )?)?scenes?(?: ' + NO + ')?', NO, '(?:' + NO + ' ?(?:de )?)?seq.*'],
    effet: ['effets?' + JN + '*', '(?:effets? )?(?:int ?ext|i ?e)' + JN + '*'],
    decor: ['decors?', 'lieux?'],
    sousDecor: ['sous ?decors?', 'sous ?lieux?'],
    chrono: ['chrono(?:logie)?(?: j(?:our)?)?', 'jour(?:nee)?s? (?:de |du |d )?(?:recit|histoire)', 'journees?'],
    action: ['actions?', 'resumes?', 'synopsis', '(?:actions?|resumes?|synopsis)(?: (?:actions?|resumes?|synopsis|de|du|des|la|l|sequences?|scenes?|et|ou))*'],
    ville: ['villes?', 'lieu geographique'],
    region: ['regions?', 'pays', 'zones?(?: geographiques?)?'],
    tournage: ['(?:dates?|jours?) (?:de |du )?tourn(?:age)?', 'tournage', 'dates?'],
    // jalon 1 : colonne ÉPISODE (règle des épisodes COLONNE)
    episode: ['episodes?', 'ep', NO + ' ?(?:d )?episode'],
  };
  for (const k in TITRES) TITRES[k] = TITRES[k].map(t => new RegExp('^(?:' + t + ')$'));
  const titreNu = h => fold(h).replace(/º/g, '°').replace(/[^a-z0-9°]+/g, ' ').trim();
  function roleOf(h) {
    const t = titreNu(h);
    for (const k in TITRES) if (t && TITRES[k].some(r => r.test(t))) return k;
    return null;
  }

  // rôles des colonnes d'après leur nom. « LIEU » sert de décor dans les anciens dépouillements ;
  // s'il y a aussi une colonne DÉCOR, LIEU est le lieu géographique (rôle ville).
  function assignRoles(cols) {
    const roleKey = {}, libre = (r, sauf) => cols.find(c => !c.role && c !== sauf && r.test(titreNu(c.name)));
    cols.forEach(c => { c.role = null; });
    for (const k in TITRES) for (const r of TITRES[k]) {
      const c = roleKey[k] ? null : libre(r);
      if (c) { c.role = k; roleKey[k] = c.key; }
      if (k === 'ville' && !roleKey.ville && roleKey.decor) { const l = libre(TITRES.decor[1]); if (l) { l.role = 'ville'; roleKey.ville = l.key; } }
    }
    return roleKey;
  }
  // relit les rôles d'un dépouillement déjà enregistré (versions importées avec des règles plus anciennes)
  function refreshRoles(dep) { if (dep && dep.columns) dep.roles = assignRoles(dep.columns); return dep; }

  // couleur de fond d'une cellule xlsx (SheetJS, cellStyles)
  function xlsxFill(ws, XLSX, r, c) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    const s = cell && cell.s;
    if (!s || (s.patternType && s.patternType !== 'solid')) return null;
    const rgb = s.fgColor && s.fgColor.rgb;
    return rgb && /^[0-9a-f]{6,8}$/i.test(rgb) ? '#' + rgb.slice(-6).toLowerCase() : null;
  }

  // dates : objet Date (Numbers) ou numéro de série Excel (colonne DATE TOURNAGE) -> "01/03/2027"
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(d) {
    const t = new Date(d.getTime() + 12 * 3600e3); // arrondi au jour le plus proche (décalages de fuseau)
    return pad2(t.getDate()) + '/' + pad2(t.getMonth() + 1) + '/' + t.getFullYear();
  }
  function serialToDate(n) { return new Date(Math.round((n - 25569) * 86400e3) + new Date().getTimezoneOffset() * 60e3); }
  // "01/03/2027", "1/3/27", "01.03" -> clé triable "2027-03-01" (année manquante : ?)
  function dateKey(v) {
    const m = /^\s*(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\s*$/.exec(String(v || ''));
    if (!m) return '';
    let y = m[3] ? parseInt(m[3], 10) : 0; if (y && y < 100) y += 2000;
    return (y ? y : '0000') + '-' + pad2(parseInt(m[2], 10)) + '-' + pad2(parseInt(m[1], 10));
  }

  // en-tête : première ligne (parmi les 10 premières) qui a une colonne SEQUENCE et une colonne DECOR ou EFFET
  function findHeader(rows) {
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const roles = (rows[r] || []).map(roleOf);
      if (roles.includes('seq') && (roles.includes('decor') || roles.includes('effet'))) return r;
    }
    return -1;
  }
  // tableau (lignes de cellules) -> dépouillement. Commun au .numbers / .xlsx / .csv et au Google Sheets (jalon 1).
  // colorAt(r, i) : couleur de fond de la cellule (ligne r du tableau, colonne i), ou null.
  function depFromGrid(name, rows, headerRow, colorAt) {
    const header = rows[headerRow].map(h => String(h).replace(/\s+/g, ' ').trim());
    const cols = [];
    header.forEach((h, i) => { if (h) cols.push({ key: 'c' + i, idx: i, name: h, role: roleOf(h) }); });
    const roleKey = assignRoles(cols);
    const col = (r, i) => { const v = colorAt ? colorAt(r, i) : null; return v && v !== '#ffffff' ? v : null; };
    const headerColors = {};
    cols.forEach(c => { const v = col(headerRow, c.idx); if (v) headerColors[c.key] = v; });
    const out = [];
    const seen = {};
    for (let r = headerRow + 1; r < rows.length; r++) {
      const raw = rows[r] || [];
      const cells = {};
      let any = false;
      for (const c of cols) {
        let v = raw[c.idx];
        if (v instanceof Date && !isNaN(v)) v = fmtDate(v);
        else if (c.role === 'tournage' && typeof v === 'number' && v > 20000 && v < 80000) v = fmtDate(serialToDate(v));
        if (typeof v === 'number' && Math.abs(v - Math.round(v)) < 1e-6) v = String(Math.round(v)); // bruit d'arrondi du tableur
        v = v == null ? '' : String(v).replace(/\r/g, '').trim();
        if (v) any = true;
        cells[c.key] = v;
      }
      if (!any) continue;
      const label = cells[roleKey.seq] || '';
      let id = normId(label) || ('L' + (r + 1));
      if (seen[id]) { seen[id]++; id = id + '~' + seen[id]; } else seen[id] = 1;
      const colors = {};
      let anyColor = false;
      for (const c of cols) { const v = col(r, c.idx); if (v) { colors[c.key] = v; anyColor = true; } }
      const row = { id, label: label || '?', row: r + 1, cells };
      if (anyColor) row.colors = colors;
      out.push(row);
    }
    // version 18 : une colonne sans titre ne s'affiche nulle part ; ses textes sont comptés pour être signalés
    const sansTitre = [];
    for (let i = 0; i < Math.max(0, ...rows.slice(headerRow).map(r => (r || []).length)); i++) {
      if (header[i]) continue;
      const n = rows.slice(headerRow + 1).filter(r => String((r || [])[i] == null ? '' : r[i]).trim()).length;
      if (n) sansTitre.push({ idx: i, n });
    }
    return { sheet: name, columns: cols.map(({ key, name, role }) => ({ key, name, role })), roles: roleKey, rows: out, headerColors, sansTitre };
  }

  function parseDepouillement(XLSX, data, opts) {
    opts = opts || {};
    const wb = XLSX.read(data, { type: 'array', cellStyles: true });
    let best = null;
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true });
      const r = findHeader(rows);
      if (r < 0) continue;
      const score = rows[r].map(roleOf).filter(Boolean).length * 1000 + rows.length;
      if (!best || score > best.score) best = { name, rows, headerRow: r, score, ws: wb.Sheets[name] };
    }
    if (!best) throw new Error("Je ne trouve pas de tableau avec une colonne SEQUENCE et une colonne DECOR ou EFFET.");
    // couleurs : grille Numbers fournie par l'appelant, sinon styles xlsx
    const rng = best.ws['!ref'] ? XLSX.utils.decode_range(best.ws['!ref']) : { s: { r: 0, c: 0 } };
    let grid = null;
    if (opts.numbersColors) {
      try { grid = opts.numbersColors(best.rows.length, best.rows[best.headerRow].length); } catch (e) { grid = null; }
    }
    const colorAt = (r, i) => {
      const rr = r + rng.s.r, cc = i + rng.s.c;
      return grid ? (grid[rr] && grid[rr][cc]) : xlsxFill(best.ws, XLSX, rr, cc);
    };
    return depFromGrid(best.name, best.rows, best.headerRow, colorAt);
  }

  // Google Sheets (jalon 1) : {onglet, valeurs: [[texte affiché]], fonds: {"ligne:colonne": "#rrggbb"}} renvoyé par le script.
  // Les valeurs sont le texte affiché dans le Sheet : rien n'est converti ni interprété.
  function parseSheetGrid(g) {
    const rows = g.valeurs || [];
    const h = findHeader(rows);
    if (h < 0) throw new Error("L'onglet " + (g.onglet || 'DEPOUILLEMENT') + " n'a pas de colonne SEQUENCE et une colonne DECOR ou EFFET dans ses 10 premières lignes.");
    const fonds = g.fonds || {};
    return depFromGrid(g.onglet || 'DEPOUILLEMENT', rows, h, (r, i) => fonds[r + ':' + i] || null);
  }

  // ---------- assemblage ----------
  function buildSnapshot(dep, scen) {
    const byId = {};
    const order = [];
    function slot(id) {
      if (!byId[id]) { byId[id] = { id }; order.push(id); }
      return byId[id];
    }
    if (dep) for (const r of dep.rows) Object.assign(slot(r.id), { label: r.label, row: r.row, cells: r.cells, colors: r.colors || null });
    const poser = (id, s) => {
      const o = slot(id);
      o.scene = { ep: s.ep, label: s.label, heading: s.heading, intExt: s.intExt, moment: s.moment, decor: s.decor, sousDecor: s.sousDecor, page: s.page, eighths: s.eighths, characters: s.characters, text: s.text };
      if (!o.label) o.label = s.label;
    };
    // les numéros identiques d'abord ; ensuite la correspondance souple ("70" du scénario, "70 PAY OFF" du dépouillement), seulement
    // avec une ligne restée sans scène : la scène 12 ne disparaît pas quand seule la 12 A est dans le tableau
    const reste = scen ? scen.scenes.filter(s => { if (dep && !byId[s.id]) return true; poser(s.id, s); return false; }) : [];
    for (const s of reste) {
      const alt = dep.rows.find(r => r.id.startsWith(s.id) && !/^\d/.test(r.id.slice(s.id.length)) && !byId[r.id].scene);
      poser(alt ? alt.id : s.id, s);
    }
    // Lignes sans numéro (CUT-TO…) : gardées à leur place dans le dépouillement, juste après la ligne qui les
    // précède. Les séquences numérotées restent triées par numéro, comme avant.
    const numbered = order.filter(id => !/^L\d+(~\d+)?$/.test(id) || !(byId[id].row));
    numbered.sort(cmpId);
    if (dep) {
      const free = dep.rows.filter(r => /^L\d+(~\d+)?$/.test(r.id));
      for (const r of free) {
        const k = dep.rows.indexOf(r);
        const prev = k > 0 ? dep.rows[k - 1].id : null;
        const at = prev == null ? -1 : numbered.indexOf(prev);
        numbered.splice(at + 1, 0, r.id);
      }
    }
    return { sequences: numbered.map(id => byId[id]) };
  }

  const api = { fold, normId, numeros, numerosEnTete, cmpId, dateKey, epOf, leadNum, refreshRoles, diagLines, maskText, pdfToLines, splitScenes, parseHeading, parseDepouillement, parseSheetGrid, buildSnapshot };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DepParser = api;
})(typeof self !== 'undefined' ? self : this);
