// Tests de la version 20 : les couleurs de fond d'un tableau, lues dans le fichier, écrites dans le dépouillement, annulées.
// Lancer : node tests/test_couleurs.js
// Le lecteur (src/couleurs.js) sur des classeurs fabriqués ici, puis le vrai script/Code.gs dans le faux Google de tests/banc/. Données inventées.
'use strict';
const X = require('../src/vendor/xlsx.full.min.js'), C = require('../src/couleurs.js'), { composer } = require('../src/remplacer.js'), { petitMonde } = require('./banc/donnees.js');

let ok = 0, ko = 0;
function test(nom, vrai, detail) {
  if (vrai) ok++; else ko++;
  console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + nom + (vrai || detail === undefined ? '' : '  · ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700)));
}
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// même couleur, à 2 / 255 près sur chaque composante : l'arrondi d'Excel pour les nuances du thème
const proche = (a, b) => a === b || (a.length === 7 && b.length === 7 && [1, 3, 5].every(i => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 2));

// ---------- le lecteur : ce que des logiciels différents écrivent dans un .xlsx ----------
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '"';
const feuille = (dimension, corps) => `<worksheet ${NS}><dimension ref="${dimension}"/>${corps}</worksheet>`;
/** feuilles : [nom, XML] ; plus : { styles, theme, et des fichiers à remplacer } */
function classeur(feuilles, plus) {
  const p = Object.assign({ styles: '<styleSheet/>', theme: '' }, plus), z = X.CFB.utils.cfb_new({ fileType: 'zip' });
  const T = [['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + feuilles.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
    ['_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook ${NS}><sheets>${feuilles.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${feuilles.map((f, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId90" Type="${REL}/styles" Target="styles.xml"/>${p.theme ? `<Relationship Id="rId91" Type="${REL}/theme" Target="theme/theme1.xml"/>` : ''}</Relationships>`],
    ['xl/styles.xml', p.styles]].concat(p.theme ? [['xl/theme/theme1.xml', p.theme]] : [], feuilles.map(([, xml], i) => [`xl/worksheets/sheet${i + 1}.xml`, xml]));
  for (const [chemin, xml] of T) X.CFB.utils.cfb_add(z, '/' + chemin, Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n' + (p[chemin] || xml)));
  return new Uint8Array(X.CFB.write(z, { fileType: 'zip', type: 'buffer' }));
}
/** les couleurs d'un onglet, et la grille de ses textes, lues comme dans l'app */
function lire(octets, onglet) {
  const wb = X.read(octets, { type: 'array', bookFiles: true }), nom = onglet || wb.SheetNames[0], g = X.utils.sheet_to_json(wb.Sheets[nom], { header: 1, raw: false, defval: '', blankrows: true });
  const r = C.lire(wb, nom, { lignes: g.length, colonnes: Math.max(0, ...g.map(l => l.length)) });
  return r && Object.assign(r, { grille: g });
}
const styles = (fonds, xfs, plus) => `<styleSheet ${NS}><fills count="${fonds.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fonds.map(f => `<fill>${f[0] === '<' ? f : `<patternFill patternType="solid"><fgColor ${f}/><bgColor indexed="64"/></patternFill>`}</fill>`).join('')}</fills>`
  + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs>${(xfs || [0, ...fonds.map((f, i) => i + 2)]).map(i => `<xf numFmtId="0" fontId="0" fillId="${i}" borderId="0" xfId="0"${i ? ' applyFill="1"><alignment wrapText="1"/></xf>' : '/>'}`).join('')}</cellXfs>${plus || ''}</styleSheet>`;
const t = (ref, texte, s) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t>${texte}</t></is></c>`;
{
  // Numbers : une première ligne vide au-dessus du tableau, des couleurs rangées dans une palette propre au fichier, d'autres écrites en clair
  const palette = ['ff000000', 'ffffffff', 'ffff0000', 'ff00ff00', 'ff0000ff', 'ffffff00', 'ffff00ff', 'ff00ffff', 'ff000000', 'ffffd932', 'ff16e7cf', 'fffefefe', 'ffffffff'];
  const S = styles(['indexed="9"', 'indexed="10"', 'rgb="ffd5e8d4"', 'indexed="12"', 'indexed="40"'], null, `<colors><indexedColors>${palette.map(c => `<rgbColor rgb="${c}"/>`).join('')}</indexedColors></colors>`);
  const r = lire(classeur([['Feuille 1', feuille('A2:C4', `<sheetData><row r="2">${t('A2', 'SEQUENCE', 1)}${t('B2', 'DECOR', 1)}${t('C2', 'MEUBLAGE', 2)}</row><row r="3">${t('A3', '1', 3)}${t('B3', 'GARAGE', 3)}<c r="C3" s="3"/></row><row r="4">${t('A4', '2')}${t('B4', 'CAFE', 4)}${t('C4', 'Zinc', 5)}</row></sheetData>`)]], { styles: S }));
  test('fichier Numbers : couleurs de sa palette et couleurs en clair, à la place des textes', egal(r.grille[0], ['SEQUENCE', 'DECOR', 'MEUBLAGE']) && egal(r.fonds, { '0:0': '#ffd932', '0:1': '#ffd932', '0:2': '#16e7cf', '1:0': '#d5e8d4', '1:1': '#d5e8d4', '1:2': '#d5e8d4', '2:2': '#00ccff' }), r);
  test('fichier Numbers : le blanc n’est pas une couleur, aucune règle', !('2:1' in r.fonds) && r.regles === false, r);
}
{
  // Excel : couleurs du thème, claires ou foncées ; couleurs numérotées ; hachures, dégradé
  const theme = '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme></a:themeElements></a:theme>';
  const F = [['theme="0"', ''], ['theme="1"', '#000000'], ['theme="2"', '#e7e6e6'], ['theme="3"', '#44546a'], ['theme="4"', '#4472c4'], ['theme="9"', '#70ad47'], ['theme="4" tint="0.79998168889431442"', '#d9e1f2'], ['theme="4" tint="0.39997558519241921"', '#8ea9db'], ['theme="4" tint="-0.249977111117893"', '#305496'],
    ['theme="0" tint="-0.14999847407452621"', '#d9d9d9'], ['indexed="13"', '#ffff00'], ['indexed="64"', ''], ['rgb="FFFFF2CC"', '#fff2cc'], ['rgb="FFFFFFFF"', ''], ['auto="1"', ''], ['<patternFill patternType="lightGray"><fgColor rgb="FFFF0000"/></patternFill>', ''],
    ['<gradientFill degree="90"><stop position="0"><color rgb="FFFF0000"/></stop><stop position="1"><color rgb="FF00FF00"/></stop></gradientFill>', ''], ['<patternFill patternType="solid"><fgColor rgb="FFCFE2F3"/></patternFill>', '#cfe2f3']];
  const col = i => String.fromCharCode(65 + i), r = lire(classeur([['Dépouillement', feuille('A1:' + col(F.length - 1) + '1', `<sheetData><row r="1">${F.map((f, i) => t(col(i) + '1', 'x', i + 1)).join('')}</row></sheetData>`)]], { styles: styles(F.map(f => f[0])), theme }));
  const vu = F.map((f, i) => r.fonds['0:' + i] || '');
  test('fichier Excel : couleurs du thème et leurs nuances, couleurs numérotées, en clair ; ni hachures ni dégradé', F.every((f, i) => (/tint/.test(f[0]) ? proche(vu[i], f[1]) : vu[i] === f[1])), F.map((f, i) => [f[0].slice(0, 50), vu[i], f[1]]).filter(x => x[1] !== x[2]));
  // les nuances que propose le menu des couleurs d'Excel
  const N = [['4472C4', .7999816888943144, 'd9e1f2'], ['4472C4', .5999938962981048, 'b4c6e7'], ['4472C4', .3999755851924192, '8ea9db'], ['4472C4', -.249977111117893, '305496'], ['4472C4', -.499984740745262, '203764'], ['FFFFFF', -.0499893185216834, 'f2f2f2'], ['FFFFFF', -.1499984740745262, 'd9d9d9'], ['FFFFFF', -.3499862666707358, 'a6a6a6'], ['000000', .4999847407452621, '808080'],
    ['ED7D31', .7999816888943144, 'fce4d6'], ['70AD47', .7999816888943144, 'e2efda']];
  test('nuances du thème : celles qu’Excel affiche', N.every(([c, k, veut]) => proche('#' + C.nuancer(c, k), '#' + veut)), N.map(([c, k, veut]) => [c, k, C.nuancer(c, k), veut]).filter(x => x[2] !== x[3]));
}
{
  // une ligne et une colonne colorées en entier : le fichier n'écrit pas leurs cases vides ; une case écrite sans couleur n'en a pas
  const xml = `<cols><col min="1" max="1" width="9"/><col min="3" max="16384" width="9" style="2"/></cols><sheetData><row r="1">${t('A1', 'SEQUENCE')}${t('B1', 'DECOR')}${t('C1', 'NOTES')}${t('D1', 'SFX')}</row><row r="2" s="1" customFormat="1">${t('A2', '1', 1)}${t('C2', 'Pluie')}</row><row r="3" s="1">${t('A3', '2')}${t('B3', 'CAFE')}</row></sheetData>`;
  const r = lire(classeur([['Dep', feuille('A1:D3', xml)]], { styles: styles(['rgb="FFF4CCCC"', 'rgb="FFD9EAD3"']) }));
  test('ligne ou colonne colorée en entier : ses cases vides aussi, une case écrite garde ce qui est posé sur elle', egal(r.fonds, { '1:0': '#f4cccc', '1:1': '#f4cccc', '1:3': '#f4cccc', '2:2': '#d9ead3', '2:3': '#d9ead3' }), r.fonds);
}
{
  // couleurs posées par une règle : signalées, pas lues
  const S = styles(['rgb="FFF4CCCC"'], null, '<dxfs count="3"><dxf><font><b/></font></dxf><dxf><fill><patternFill><bgColor rgb="FFFF0000"/></patternFill></fill></dxf><dxf /></dxfs>'), D = `<sheetData><row r="1">${t('A1', 'SEQUENCE', 1)}</row></sheetData>`;
  const avec = regle => lire(classeur([['Dep', feuille('A1', D + `<conditionalFormatting sqref="A1:A9">${regle}</conditionalFormatting>`)]], { styles: S }));
  const R = ['<cfRule type="cellIs" dxfId="1" priority="1" operator="equal"><formula>1</formula></cfRule>', '<cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><color rgb="FFFF0000"/></colorScale></cfRule>', '<cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>1</formula></cfRule>', '<cfRule type="cellIs" dxfId="2" priority="1" operator="equal"><formula>1</formula></cfRule>'].map(avec);
  test('mise en forme conditionnelle : signalée si elle colore le fond ; les couleurs des cases restent lues', egal(R.map(r => r.regles), [true, true, false, false]) && R.every(r => egal(r.fonds, { '0:0': '#f4cccc' })), R.map(r => [r.regles, r.fonds]));
}
{
  // d'autres logiciels : balises avec un préfixe et des espaces, chemins absolus, plusieurs onglets
  const x = xml => xml.replace(/<(\/?)(?=[a-zA-Z])/g, '<$1x:').replace(/\/>/g, ' />').replace('xmlns=', 'xmlns:x='), S = x(styles(['rgb="FFF4CCCC"', 'rgb="FFD9EAD3"']));
  const F = [['Notes', x(feuille('A1', `<sheetData><row r="1">${t('A1', 'rien', 1)}</row></sheetData>`))], ['Dépouillement &amp; co', x(feuille('A1:B1', `<sheetData><row><c t="inlineStr" s="2"><is><t>SEQUENCE</t></is></c><c s="1"/></row></sheetData>`))]];
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/xl/worksheets/sheet2.xml" Type='${REL}/worksheet' Id="rId2" /><Relationship Target="/xl/worksheets/sheet1.xml" Type="${REL}/worksheet" Id="rId1" /><Relationship Target="/xl/styles.xml" Type="${REL}/styles" Id="rId90" /></Relationships>`;
  const wb = X.read(classeur(F, { styles: S, 'xl/_rels/workbook.xml.rels': rels }), { type: 'array', bookFiles: true }), lu = n => (C.lire(wb, n, { lignes: 1, colonnes: 2 }) || {}).fonds;
  test('autre logiciel, deux onglets : chaque onglet a ses couleurs', egal(lu(wb.SheetNames[0]), { '0:0': '#f4cccc' }) && egal(lu(wb.SheetNames[1]), { '0:0': '#d9ead3', '0:1': '#f4cccc' }), [wb.SheetNames, lu(wb.SheetNames[0]), lu(wb.SheetNames[1])]);
}
{
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['SEQUENCE', 'DECOR'], ['1', 'GARAGE']]), 'Dep');
  const R = ['biff8', 'csv', 'ods'].map(bookType => lire(new Uint8Array(X.write(wb, { bookType, type: 'buffer' }))));
  test('.xls, .csv, .ods : les couleurs ne se lisent pas, les textes si', egal(R, [null, null, null]), R);
  test('.xlsx sans aucune couleur', egal(lire(new Uint8Array(X.write(wb, { bookType: 'xlsx', type: 'buffer' }))).fonds, {}));
}

// ---------- le script : reprendre les couleurs d'un tableau, sans ses textes ----------
const ADMIN = 'admin@test.fr', CONTRIB = 'contrib@test.fr', SC = 'SEQUENCE';
const fonds = M => Object.fromEntries([...M.onglets.DEPOUILLEMENT.bg].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const textes = M => JSON.stringify(['DEPOUILLEMENT', 'QUESTIONS', 'SOUMISSIONS', 'PARAMETRES'].map(n => (M.onglets[n] ? M.onglets[n].txt().slice(n === 'DEPOUILLEMENT' ? 0 : 1) : [])));
const col = (M, nom) => M.onglets.DEPOUILLEMENT.txt()[0].findIndex(x => x.replace(/\s+/g, ' ') === nom) + 1;
const empreinte = M => M.appel(ADMIN, 'projet').dep.empreinte, imports = M => M.appel(ADMIN, 'journal').imports;
const annuler = (M, id, plus) => M.appel(ADMIN, 'annulerImport', Object.assign({ import: id, seqColonne: SC }, plus));
const COLS = ['DECOR', 'SOUS-DECOR', 'MEUBLAGE', SC, 'DATE TOURNAGE'];
/** une couleur par ligne du tableau, une autre pour son décor ; MEUBLAGE sans couleur ; 301 n'est pas dans le tableau */
function demande(M, plus) {
  const L = M.onglets.DEPOUILLEMENT.objets().filter(l => l.SEQUENCE !== '301').map((l, i) => ({ ligne: l._ligne, fonds: ['#aa00' + (10 + i), '#00bb' + (10 + i), '', '#00bb' + (10 + i), i ? '#00bb' + (10 + i) : '#ffffff'] }));
  return Object.assign({ fichier: 'Dépouillement V4.xlsx', membre: ADMIN, seqColonne: SC, correspondance: [{ fichier: 'DECOR', colonne: 'DECOR' }], empreinte: empreinte(M), couleurs: { colonnes: COLS, titres: ['#ffd932', '#FFD932', '', '#ffd932', ''] }, lignes: L }, plus);
}
/** les couleurs que la demande doit donner */
function attendu(M, d) {
  const F = fonds(M), mettre = (l, c, x) => { if (x && x !== '#ffffff') F[l + ':' + c] = x; else delete F[l + ':' + c]; };
  d.couleurs.titres.forEach((x, i) => { if (x) mettre(1, col(M, COLS[i]), x.toLowerCase()); });
  d.lignes.forEach(l => l.fonds.forEach((x, i) => mettre(l.ligne, col(M, COLS[i]), x)));
  return Object.fromEntries(Object.entries(F).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}
{
  const M = petitMonde(), D = M.onglets.DEPOUILLEMENT; M.appel(ADMIN, 'poserQuestion', { seq: '202', question: 'Quelle voiture ?', pour: ['DECO'] });
  D.fond(3, col(M, 'MEUBLAGE'), '#123456');
  const avant = fonds(M), T0 = textes(M), d = demande(M), veut = attendu(M, d), r = M.appel(ADMIN, 'reprendreCouleurs', d), blocs = M.dernier.compte['sheet.ecrire'];
  const change = new Set(Object.keys(avant).concat(Object.keys(veut))), n = [...change].filter(k => avant[k] !== veut[k]).length;
  test('couleurs reprises : celles du tableau, aux colonnes reliées ; une case sans couleur dans le tableau perd la sienne', r.ok && egal(fonds(M), veut) && !(('3:' + col(M, 'MEUBLAGE')) in veut), r.ok ? [fonds(M), veut] : r);
  test('couleurs reprises : un titre sans couleur, une séquence ou une colonne absentes du tableau gardent la leur', fonds(M)['1:' + col(M, 'MEUBLAGE')] === '#d9d9d9' && fonds(M)[M.seq('301')._ligne + ':' + col(M, 'DECOR')] === '#fce5cd' && fonds(M)[M.seq('202')._ligne + ':' + col(M, 'ACCESSOIRES')] === '#ffff00');
  test('couleurs reprises : aucun texte ne change, le compte des cases est juste', textes(M) === T0 && r.couleurs === n && n > 40, [r.couleurs, n, textes(M), T0]);
  test('couleurs reprises : écrites en quelques blocs, pas case par case', blocs < 12, blocs);
  const J = M.appel(ADMIN, 'journal'), im = J.imports[0], e = J.journal.find(x => x.import === r.import);
  test('historique : une ligne, dans les imports, avec le nombre de cases ; elle ne s’annule pas comme une case', J.journal.filter(x => x.import === r.import).length === 1 && e.action === 'couleurs reprises' && !e.annulable && im.id === r.import && im.etat === 'terminé' && im.couleurs === n && im.fichier === 'Dépouillement V4.xlsx' && !im.remplace, [im, e]);
  test('historique : colonnes reliées gardées pour le prochain tableau', egal(M.appel(ADMIN, 'correspondances').correspondances[ADMIN], { DECOR: 'DECOR' }), M.appel(ADMIN, 'correspondances').correspondances);

  // écrit après : un texte, une case recolorée à la main, une séquence renumérotée, une autre ajoutée ; l'annulation ne défait que ses couleurs
  M.appel(ADMIN, 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: SC, seq: '3', ligne: M.seq('3')._ligne, colonne: 'NOTES', avant: '', texte: 'Raccord pluie.' });
  M.appel(ADMIN, 'renumeroter', { seqColonne: SC, lignes: [{ de: '204', ligne: M.seq('204')._ligne, a: '206' }] });
  M.appel(ADMIN, 'proposer', { type: 'ajout', seqColonne: SC, apres: '1', apresLigne: M.seq('1')._ligne, direct: true, valeurs: { [SC]: '1 B', DECOR: 'CAVE' } });
  D.fond(M.seq('2')._ligne, col(M, 'DECOR'), '#0000ff');
  const ecrit = textes(M), ajoutee = Object.entries(fonds(M)).filter(([k]) => k.startsWith(M.seq('1 B')._ligne + ':')), a = annuler(M, r.import);
  const l0 = { 1: '1' }; petitMonde().onglets.DEPOUILLEMENT.objets().forEach(l => { l0[l._ligne] = String((M.seq(l.SEQUENCE === '204' ? '206' : l.SEQUENCE) || {})._ligne); });
  const revenu = Object.assign(Object.fromEntries(Object.entries(avant).map(([k, x]) => { const [l, c] = k.split(':'); return [l0[l] + ':' + c, x]; })), { [M.seq('2')._ligne + ':' + col(M, 'DECOR')]: '#0000ff' }, Object.fromEntries(ajoutee));
  test('annuler : les couleurs d’avant reviennent, sur chaque séquence, même déplacée ou renumérotée', a.ok && egal(fonds(M), Object.fromEntries(Object.entries(revenu).sort((x, y) => (x[0] < y[0] ? -1 : 1)))), a.ok ? [fonds(M), revenu] : a);
  test('annuler : les textes écrits depuis restent ; une case recolorée depuis garde sa couleur, et c’est dit', textes(M) === ecrit && egal(a.laisses, ['1 case recolorée depuis, elle garde sa couleur.']) && a.couleurs === n - 1, [a.laisses, a.couleurs, n]);
  test('annuler : noté dans l’Historique, et pas deux fois', imports(M).find(x => x.id === r.import).etat === 'annulé' && annuler(M, r.import).code === 'INTROUVABLE', imports(M));
}
{
  // une colonne enlevée depuis, une autre déplacée : les couleurs suivent les titres
  const M = petitMonde(), D = M.onglets.DEPOUILLEMENT, avant = fonds(M), id = M.appel(ADMIN, 'reprendreCouleurs', demande(M)).import;
  M.executer(c => { const f = c.lignesDep_(SC).f; f.deleteColumn(col(M, 'SOUS-DECOR')); f.insertColumnsAfter(1, 1); });
  D.ecrire(1, 2, 'RACCORD');
  const a = annuler(M, id), vu = fonds(M), c = [col(M, 'DECOR'), col(M, 'DATE TOURNAGE')];
  test('annuler après une colonne enlevée et une autre ajoutée : les couleurs suivent les titres', a.ok && egal(D.objets().map(l => vu[l._ligne + ':' + c[0]]), petitMonde().onglets.DEPOUILLEMENT.objets().map(l => avant[l._ligne + ':5'])) && D.objets().every(l => !vu[l._ligne + ':' + c[1]]) && vu['1:' + c[0]] === '#d9d9d9', a.ok ? vu : a);
}
{
  const M = petitMonde(), avant = fonds(M), d = demande(M), T0 = textes(M), l = d.lignes;
  const refus = (plus, qui) => { const r = M.appel(qui || ADMIN, 'reprendreCouleurs', Object.assign({}, d, plus)); return !r.ok && egal(fonds(M), avant) && textes(M) === T0 && r; };
  const R = [refus({}, CONTRIB), refus({ lignes: [] }), refus({ membre: '' }), refus({ empreinte: 'autre' }), refus({ couleurs: null }), refus({ couleurs: { colonnes: ['INCONNUE'].concat(COLS.slice(1)) } }), refus({ couleurs: { colonnes: ['MEUBLAGE'].concat(COLS.slice(1)) } }), refus({ lignes: l.concat(l[0]) }),
    refus({ lignes: [{ ligne: 1, fonds: l[0].fonds }] }), refus({ lignes: [{ ligne: 99, fonds: l[0].fonds }] }), refus({ lignes: [{ ligne: 2.5, fonds: l[0].fonds }] }), refus({ lignes: [{ ligne: 2, fonds: ['#112233'] }] }), refus({ lignes: [null] })];
  test('couleurs : une demande fausse, ou d’un contributeur, est refusée ; rien n’est écrit', R.every(Boolean) && R[0].code === 'REFUSE' && R[3].code === 'CONFLIT' && !imports(M).length, R.map(r => r && [r.code, r.message]));
  const ko2 = M.appel(ADMIN, 'reprendreCouleurs', Object.assign({}, d, { lignes: [{ ligne: 2, fonds: ['javascript:1', 'red', '#12', '#GGGGGG', '=1+1'] }] }));
  test('couleurs : ce qui n’est pas une couleur vaut « aucune »', ko2.ok && !Object.keys(fonds(M)).some(k => k.startsWith('2:')), fonds(M));
}
{
  const M = petitMonde(), avant = fonds(M), d = demande(M), cf = M.dossier; M.dossiers[M.racine.id].dossiers = []; M.dossier = () => { throw new Error('Drive ne répond pas'); };
  const r = M.appel(ADMIN, 'reprendreCouleurs', d); M.dossier = cf;
  test('couleurs : sans copie des couleurs d’avant, rien n’est écrit', !r.ok && /VERSIONS/.test(r.message) && egal(fonds(M), avant), r);
}
{
  // Google s'arrête en route, où que ce soit : rien n'est écrit, ou l'annulation remet tout ; et l'annulation coupée se relance
  const faux = [], vus = {}; let n = 0, coupee = true;
  while (coupee) {
    const M = petitMonde(), avant = fonds(M), d = demande(M);
    M.couperAuBloc = ++n; M.appel(ADMIN, 'reprendreCouleurs', d); coupee = M.dernier.coupee; M.couperAuBloc = 0; M.avancer(10 * 60000);
    const im = imports(M)[0];
    if (!im) { if (!egal(fonds(M), avant)) faux.push([n, 'écrit sans être noté']); continue; }
    vus[im.etat] = (vus[im.etat] || 0) + 1;
    const a = annuler(M, im.id); if (!a.ok || !egal(fonds(M), avant)) faux.push([n, im.etat, a.message, fonds(M)]);
  }
  test('coupure de Google pendant la reprise des couleurs (' + n + ' moments) : rien n’est écrit, ou l’annulation remet tout', !faux.length && n > 4 && (vus['en cours'] || 0) + (vus.incomplet || 0) > 1, [faux, vus]);
  const f2 = []; let k = 0; coupee = true;
  while (coupee) {
    const M = petitMonde(), avant = fonds(M), id = M.appel(ADMIN, 'reprendreCouleurs', demande(M)).import;
    M.couperAuBloc = ++k; annuler(M, id); coupee = M.dernier.coupee; M.couperAuBloc = 0; M.avancer(10 * 60000);
    if (imports(M)[0].etat !== 'annulé') annuler(M, id);
    if (!egal(fonds(M), avant) || imports(M)[0].etat !== 'annulé') f2.push([k, imports(M)[0], fonds(M)]);
  }
  test('annulation des couleurs coupée (' + k + ' moments) : relancée, elle finit', !f2.length && k > 2, f2);
}
{
  // arrêtée par une erreur du Sheet : annoncée, et annulable
  const M = petitMonde(), avant = fonds(M), d = demande(M);
  M.forcer = { colorer_: () => { throw new Error('service indisponible'); } }; const r = M.appel(ADMIN, 'reprendreCouleurs', d); M.forcer = null;
  test('couleurs : arrêtées par une erreur, l’app le sait et l’annulation reste possible', r.code === 'IMPORT_COUPE' && imports(M)[0].etat === 'incomplet' && annuler(M, r.import).ok && egal(fonds(M), avant), r);
}

// ---------- remplacer tout le dépouillement, avec les couleurs du tableau ----------
const TEXTES = ['LIEU', 'DECOR', 'ACTION', 'MEUBLAGE'];
/** 202 est nouvelle, 202 à 204 deviennent 203 à 205, 301 disparaît, 302 est gardée telle quelle ; le tableau colore le décor et l'action */
function remplacement(M, plus) {
  const l = {}; M.onglets.DEPOUILLEMENT.objets().forEach(x => { l[x.SEQUENCE] = x; });
  const L = [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['4 B', '4 B'], ['201', '201'], ['', '202'], ['202', '203'], ['203', '204'], ['204', '205'], ['302'], ['307', '307'], ['311 BIS', '311 BIS']];
  return Object.assign({ fichier: 'Dépouillement V5.xlsx', membre: ADMIN, seqColonne: SC, correspondance: [], colonnesCreees: ['PATINE'], colonnes: TEXTES.concat('PATINE'), empreinte: empreinte(M), version: '5', couleurs: { colonnes: ['DECOR', 'ACTION', 'PATINE'], titres: ['#ffd932', '', '#16e7cf'] },
    lignes: L.map(([de, seq], i) => (seq ? { de: de ? l[de]._ligne : 0, seq, textes: TEXTES.map(c => (l[de] || { DECOR: 'CAFE' })[c] || '').concat(''), fonds: ['#aa00' + (10 + i), i === 1 ? '' : '#00bb' + (10 + i), '#cc00' + (10 + i)] } : { de: l[de]._ligne })) }, plus);
}
{
  const M = petitMonde(), avant = fonds(M), T0 = textes(M), d = remplacement(M), r = M.appel(ADMIN, 'remplacerDepouillement', d), F = fonds(M), de = (seq, nom) => F[M.seq(seq)._ligne + ':' + col(M, nom)] || '';
  const dites = d.lignes.filter(l => l.seq).every(l => ['DECOR', 'ACTION', 'PATINE'].every((c, i) => de(l.seq, c) === l.fonds[i]));
  test('remplacer avec les couleurs : chaque séquence a celles du tableau, la nouvelle aussi, dans la colonne créée aussi', r.ok && r.couleurs > 30 && dites && de('202', 'DECOR') === '#aa0016' && de('202', 'PATINE') === '#cc0016', r.ok ? F : r);
  test('remplacer avec les couleurs : une ligne gardée telle quelle et une colonne absente du tableau gardent les leurs', de('302', 'DECOR') === '#d0e0e3' && de('203', 'ACCESSOIRES') === '#ffff00' && F['1:' + col(M, 'DECOR')] === '#ffd932' && F['1:' + col(M, 'ACTION')] === '#d9d9d9', F);
  const a = annuler(M, r.import);
  test('remplacer avec les couleurs, puis annuler : textes et couleurs d’avant, titres compris', a.ok && a.remplace && egal(fonds(M), avant) && egal(JSON.parse(textes(M))[0], JSON.parse(T0)[0]), a.ok ? fonds(M) : a);
  const s = M.appel(ADMIN, 'remplacerDepouillement', remplacement(M, { couleurs: undefined })), G = fonds(M);
  test('remplacer sans les couleurs : chaque séquence garde les siennes', s.ok && s.couleurs === undefined && G[M.seq('203')._ligne + ':5'] === '#fff2cc' && G[M.seq('205')._ligne + ':5'] === '#d9d2e9' && !Object.keys(G).some(k => k.startsWith(M.seq('202')._ligne + ':')), s.ok ? G : s);
}
{
  const M = petitMonde(), avant = fonds(M), T0 = textes(M), l = remplacement(M).lignes, refus = plus => { const r = M.appel(ADMIN, 'remplacerDepouillement', remplacement(M, plus)); return !r.ok && egal(fonds(M), avant) && textes(M) === T0 && r; };
  const R = [refus({ couleurs: { colonnes: ['INCONNUE', 'ACTION', 'PATINE'] } }), refus({ couleurs: { colonnes: ['ACTION'] } }), refus({ lignes: l.map(x => (x.seq === '1' ? Object.assign({}, x, { fonds: 'rouge' }) : x)) })];
  test('remplacer avec des couleurs qui ne vont pas avec le tableau : refusé, rien n’est écrit', R.every(Boolean), R.map(r => r && r.message));
}
{
  const faux = []; let n = 0, coupee = true;
  while (coupee) {
    const M = petitMonde(), avant = fonds(M), T0 = JSON.parse(textes(M))[0], d = remplacement(M);
    M.couperAuBloc = ++n; M.appel(ADMIN, 'remplacerDepouillement', d); coupee = M.dernier.coupee; M.couperAuBloc = 0; M.avancer(10 * 60000);
    const im = imports(M)[0]; if (im) { const a = annuler(M, im.id); if (!a.ok) { faux.push([n, a.message]); continue; } }
    if (!egal(fonds(M), avant) || !egal(JSON.parse(textes(M))[0], T0)) faux.push([n, im && im.etat, fonds(M)]);
  }
  test('coupure de Google pendant un remplacement avec couleurs (' + n + ' moments) : rien n’est écrit, ou l’annulation remet tout', !faux.length && n > 10, faux);
}
{
  // couleurs reprises, puis un tableau remplace tout : elles ne s'annulent plus seules ; le remplacement annulé, elles le redeviennent
  const M = petitMonde(), avant = fonds(M), c = M.appel(ADMIN, 'reprendreCouleurs', demande(M)).import, colorees = fonds(M), r = M.appel(ADMIN, 'remplacerDepouillement', remplacement(M)).import;
  const non = annuler(M, c), etat = imports(M).find(x => x.id === c).etat, oui = annuler(M, r);
  test('couleurs reprises avant un remplacement : s’annulent après lui, pas avant', non.code === 'CONFLIT' && etat === 'remplacé' && oui.ok && egal(fonds(M), colorees) && annuler(M, c).ok && egal(fonds(M), avant), [non, etat, oui.message]);
}
{
  // la liste envoyée par l'app : les couleurs vont avec les lignes du tableau, pas avec celles gardées telles quelles
  const plan = { A: [{ ligne: 2, textes: ['a'] }, { ligne: 3, textes: ['b'] }], B: [{ seq: '1', textes: ['c'], fonds: ['#112233'] }], de: [0], cases: [], retirees: [{ i: 1, libre: true }], absents: [], nouvelles: [], renumerotees: [] }, choix = couleurs => ({ garder: new Set([1]), absents: true, vides: false, tableau: new Set(), couleurs });
  const L = [composer(plan, choix(true)), composer(plan, choix(false))];
  test('liste du remplacement : avec ou sans les couleurs', egal(L[0], [{ de: 2, seq: '1', textes: ['c'], fonds: ['#112233'] }, { de: 3 }]) && egal(L[1], [{ de: 2, seq: '1', textes: ['c'] }, { de: 3 }]), L);
}

console.log(`\n${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
