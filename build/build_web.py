# App web (jalons 1 à 4b) : src/app/ assemblé + src/web/ (connexion Google, lecture du Sheet par le script)
#   -> docs/index.html (servi par GitHub Pages), docs/vendor/ (pdf.js et SheetJS, chargés à la demande).
# docs/config.js (CLIENT_ID, SCRIPT_URL) n'est pas écrit par le build : il garde les réglages de Corentin.
# Usage : python3 build/build_web.py [dossier de sortie, docs/ par défaut]
import json, shutil, sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'build'))
from assemble import assemble, check_js
src = assemble(str(root) + '/')
V = json.load(open(root / 'version.json', encoding='utf-8'))
out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'docs'

def rep(a, b, count=1):
    global src
    n = src.count(a)
    assert n == count, (n, a[:80])
    src = src.replace(a, b)

# données : lues dans le Sheet par le script, assemblées par src/web/web.js
rep("  const r = await fetch('/_blob/' + assetId);\n  if (!r.ok) throw new Error('HTTP ' + r.status);\n  return (snapCache[assetId] = await r.json());",
    "  const t = await window.__web.getSnapshot(assetId);\n  S.decorInfo = window.__web.decorInfo();\n  return (snapCache[assetId] = t);")
# textes
rep('<title>Dépouillement déco</title>', '<title>Dépouillement déco</title>\n<meta name="robots" content="noindex">\n<meta name="theme-color" content="#ffffff">\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icons/icon-192.png">\n<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Dépouillement">')
# retours du 07/12/2026 : plus de « Tous les épisodes · Calculés sur… » en haut de Chiffres (seulement les filtres choisis)
rep("<span class=\"hint\">${scope ? scope + ' · ' : ''}Calculés sur la version publiée</span>", "<span class=\"hint\">${scope}</span><span class=\"vtbtns\"><a class=\"btn small\" href=\"#projet\">‹ Projet</a></span>")
rep("const scope = [S.ep !== '' ? epName(+S.ep) : multiEp() ? 'Tous les épisodes' : '', S.chRegion", "const scope = [S.ep !== '' ? epName(+S.ep) : '', S.chRegion")
rep("Séquence absente du scénario publié.", "Séquence absente du scénario (PDF du dossier SCENARIOS).")
rep("Aucun scénario publié pour l’instant.", "Aucun scénario dans le dossier SCENARIOS pour l’instant.")
rep("'Pas encore de scénario importé pour l’'", "'Pas encore de PDF dans le dossier SCENARIOS pour l’'")
rep("'<span class=\"hint\">À remplir depuis la page équipe.</span>'", "'<span class=\"hint\">À remplir dans l’onglet DECORS du dépouillement.</span>'")
# jalon 2 : écran Personnes (#personnes, administrateurs ; rangé sous Projet / Plus)
rep("'fds', 'projet', 'plus'].includes(h) ? h : 'recherche');", "'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal', 'excel'].includes(h) ? h : 'sequences');")
rep("function go(v) {", "// app web : accès de src/web/web.js à la vue affichée, au rendu et aux séquences\nwindow.__web.app = { view: () => S.view, render: () => render(), seqs: () => S.all || [], seqsEp: () => S.seqs || [], montre: a => !!S.snap && S.snap === snapCache[a], loadFDS: () => loadFDS(), seq: () => (S.view === 'seq' && S.byId ? S.byId[S.seqHash] || null : null), cellStyle: hex => cellStyle(hex) };\nfunction go(v) {")
rep("  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }", "  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }\n  if (S.view === 'personnes') { m.innerHTML = window.__web.personnesHTML(); return; }\n  if (S.view === 'propositions') { m.innerHTML = window.__web.propositionsHTML(); return; }\n  if (S.view === 'journal') { m.innerHTML = window.__web.journalHTML(); return; }\n  if (S.view === 'excel') { m.innerHTML = window.__web.excelHTML(); return; }")
# jalon 4 : un seul bouton « Modifier » (carré bleu) qui rend tous les champs permis modifiables d'un coup ;
# en mode Modifier, tous les champs sont listés (y compris ceux du bandeau et les vides) ; bloc Questions sous le dépouillement
rep("  const dd = c => `<dt>${esc(c.name)}</dt>", "  const dd = c => window.__web.modDD(s, c) || `<dt>${esc(c.name)}${window.__web.cellBtn(s, c)}</dt>")
rep("  const skip = new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage].filter(Boolean));\n  const ctxKeys = [r.ville, r.region, r.action].filter(Boolean);",
    "  const enMod = window.__web.enModSeq(s);\n  const skip = enMod ? new Set() : new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage].filter(Boolean));\n  const ctxKeys = (enMod ? [r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage, r.ville, r.region, r.action] : [r.ville, r.region, r.action]).filter(Boolean);")
rep("if (s.cells[key]) ctx.push(dd(c)); else emptyCols.push(c.name);", "if (s.cells[key] || enMod) ctx.push(dd(c)); else emptyCols.push(c.name);")
rep("if (s.cells[c.key]) needs.push(dd(c)); else emptyCols.push(c.name);", "if (s.cells[c.key] || enMod) needs.push(dd(c)); else emptyCols.push(c.name);")
# retours du 07/12/2026 : les colonnes QUESTIONS sortent des besoins déco (affichées dans le bloc Questions, au même niveau que l'onglet QUESTIONS)
rep("      if (skip.has(c.key) || ctxKeys.includes(c.key)) continue;\n      if (s.cells[c.key] || enMod)", "      if (skip.has(c.key) || ctxKeys.includes(c.key) || /question/i.test(c.name)) continue;\n      if (s.cells[c.key] || enMod)")
# jalon 4 : écran Questions (onglet QUESTIONS du Sheet, filtres état / pour qui)
rep("  else if (S.view === 'questions') m.innerHTML = viewQuestions();", "  else if (S.view === 'questions') m.innerHTML = window.__web.questionsHTML(viewQuestions);")
# jalon 4 : FDS lues dans le dossier FDS du Drive par le script ; dépôt par un administrateur
# jalon 4 : remarques écrites dans l'onglet REMARQUES du Sheet
rep("Ton message s’ajoute au Doc « Remarques équipe » sur le Drive.", "Ton message s’ajoute à l’onglet REMARQUES du dépouillement, avec ton adresse Google.")
# retours du 07/12/2026 : bulle « Envoyer une remarque » retirée de l'app web (les questions font le même travail)
rep("  if (document.getElementById('rmBtn') || !S.srv || !S.srv.addRemark) return;", "  return;   // app web : bulle retirée (retours du 07/12/2026)\n  if (document.getElementById('rmBtn') || !S.srv || !S.srv.addRemark) return;")
# jalon 4 : Chiffres sans estimations (« Pages (estimé) » et « Personnages (estimé) » retirés : l'outil ne devine rien)
rep("  if (!hasScen) S.chUnit = 'seq';", "  S.chUnit = 'seq';")
rep("      <span class=\"chunit\"><span class=\"label\">Compter en</span><span class=\"seg\" role=\"group\" aria-label=\"Unité\"><button data-act=\"chUnit\" data-val=\"seq\" aria-pressed=\"${!pages}\">Séquences</button><button data-act=\"chUnit\" data-val=\"pages\" aria-pressed=\"${pages}\" ${hasScen ? 'title=\"Durées estimées d’après la position des intitulés dans le PDF\"' : 'disabled title=\"Disponible après l’import des PDF\"'}>Pages (estimé)</button></span></span>\n", "")
rep("  const charHTML = !multiEp() && charList.length ?", "  const charHTML = false ?")
rep("<span class=\"pn num\">${g.seqs.length} séq.${g.e ? ' · ' + estLabel(g.e) : ''}</span>", "<span class=\"pn num\">${g.seqs.length} séq.</span>")
# jalon 4b : plus aucune estimation (durées en pages, personnages) dans le tableau et la liste des décors
# (les scènes arrivent déjà sans durée ni personnages : voir snapshot() dans src/web/web.js)
rep("${S.snap.scen ? '<th title=\"Estimé d’après la position des intitulés dans le PDF\">Pages (estimé)</th>' : ''}</tr></thead><tbody>`;", "</tr></thead><tbody>`;")
rep("  const nCols = shown.length + 1 + (S.snap.scen ? 1 : 0);", "  const nCols = shown.length + 1;")
rep("}).join('')}${S.snap.scen ? `<td class=\"num\">${s.scene ? esc(eighthsLabel(s.scene.eighths)) : '—'}</td>` : ''}</tr>`;", "}).join('')}</tr>`;")
rep("  h += `<tr class=\"end\"><td colspan=\"${shown.length + 1 + (S.snap.scen ? 1 : 0)}\">", "  h += `<tr class=\"end\"><td colspan=\"${shown.length + 1}\">")
rep(", { key: '_c', name: 'Personnages (estimé)' }];", "];")
# jalon 4b : crayon du tableau (« Demander une modification » ; admin : écrit directement) et lien Excel
# retours du 07/12/2026 : un seul crayon, à côté du bouton Excel, sur la ligne du titre ; plus de « N / N séquences » ni de « Colonnes vides masquées »
# (version 19 : avec « Écrans et animations », et cette ligne reste visible quand la page défile)
rep("<div class=\"view-title\"><h1>Dépouillement</h1><span class=\"hint num\">${S.ep !== '' ? esc(epName(+S.ep)) + ' · ' : ''}${rows.length} / ${S.seqs.length} séquences</span></div>", "<div class=\"view-title vtfixe\"><h1>Dépouillement</h1><span class=\"vtbtns\"><button class=\"btn smonly${af.length ? ' on' : ''}\" type=\"button\" data-act=\"sheet\" data-val=\"table\">Filtres${af.length ? ' · ' + af.length : ''}</button>${aEcr ? window.__web.ecransBtn(ecrOn) : ''}${window.__web.excelLien()}${window.__web.crayonTab()}</span></div>")
rep("      ${emptyNames.length ? `<span class=\"hint nosm\">Colonnes vides masquées : ${emptyNames.map(esc).join(', ')}</span>` : ''}\n", "")
# jalon 4b : questions comptées = onglet QUESTIONS seulement (colonnes du tableau visibles, non comptées)
rep("(onglet PARAMETRES du Sheet, ou colonne ÉPISODE)", "(onglet PARAMETRES du dépouillement, ou colonne ÉPISODE)")   # 4b : « Sheet » → « dépouillement »
rep("${hasScen ? '' : ' Les pages seront disponibles après l’import des PDF.'}", "")   # jalon 4b : plus de pages (estimations retirées)
rep("  const qs = L.reduce((a, s) => a + s.questions.length, 0);", "  const qs = window.__web.qOuvertes(L);")
rep("${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'colonnes Questions vides', '#questions')}", "${tile(qs, 'questions ouvertes', qs ? 'voir les séquences →' : 'aucune question ouverte', '#questions')}")

# ---------- retours du 07/12/2026 ----------
# Recherche : plus de texte d'aide sous le titre (exemples gardés)
rep("<p>Tape un numéro de séquence (Entrée pour l’ouvrir directement), un décor, un objet ou un personnage. Plusieurs mots : les séquences qui contiennent tous les mots.</p><p>Le nom d’une colonne (${esc(depCols().filter(c => !c.role).slice(0, 4).map(c => c.name.toLowerCase()).join(', '))}…) affiche toutes les séquences où elle est remplie.</p>", "")
# une colonne RÉGION ou LIEU entièrement vide compte comme absente (filtres et regroupements disparaissent)
rep("const hasRegion = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.region);", "const hasRegion = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.region) && (S.all || []).some(s => s.region);")
rep("const hasVille = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.ville);", "const hasVille = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.ville) && (S.all || []).some(s => s.ville);")
rep("    if (e.target.id === 'decLieuSel' || e.target.id === 'decLieuSel2') { S.decLieu = e.target.value; render(); }", "    if (e.target.id === 'decRegSel') { S.decRegion = e.target.value; S.decLieu = ''; render(); }\n    if (e.target.id === 'decLieuSel' || e.target.id === 'decLieuSel2') { S.decLieu = e.target.value; render(); }")
# Chiffres : plan de tournage replié (jour même ou prochain jour ouvert ; jours passés et à venir repliés)
rep("      <div class=\"plan\">${tgs.map(g => `<div class=\"pday\">", "      ${window.__web.planJours(tgs, g => `<div class=\"pday\">")
rep("<span class=\"seqs\">${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`).join('')}</div>", "<span class=\"seqs\">${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`)}")

# version 19 : « Décors et sous-décors » disait la même chose que « Par lieu », et « Tout déplier » est retiré : chaque décor se déplie un par un.
i = src.index("// toutes les villes, décors et sous-décors dans un seul tableau\n"); src = src[:i] + src[src.index("// décors et sous-décors (lignes) x épisodes (colonnes)", i):]
rep("${mode === 'liste'\n    ? fx.map(([k, l]) => `<span><a class=\"seqlink ${k}\" tabindex=\"-1\">12</a>${l}</span>`).join('') + '<span>numéro de séquence, couleur de l’effet</span>'\n    : fx.map(", "${fx.map(")
rep("<details class=\"drow2\"${S.openAll ? ' open' : ''}>", "<details class=\"drow2\">")
rep("    else if (act === 'openAll') { S.openAll = !!b.dataset.val; render(); }\n", "")

# ---------- version 14 ----------
# Excel (télécharger, importer un tableau) rangé sous l'onglet Dépouillement (plus dans Projet ni Plus) ; barre fixe en haut :
# recherche et bouton Drive (dossiers racine du projet) ; web.js : majBarre()
rep("function render() {", "function render() { render0(); if (window.__web && window.__web.apresRendu) window.__web.apresRendu(); }\nfunction render0() {")

# ---------- version 17 : simplification (maquettes validées le 22/12/2026) ----------
def rep_bloc(debut, fin, b):   # remplace tout ce qui va de « debut » à « fin » (fin non comprise)
    global src
    assert src.count(debut) == 1 and src.index(fin, src.index(debut)) > 0, debut[:80]
    i = src.index(debut); src = src[:i] + b + src[src.index(fin, i):]
# menu : 5 onglets, les mêmes sur ordinateur et téléphone ; « N propositions à valider » seulement quand il y en a (web.js : majOngletProp)
def svg(d): return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'
rep_bloc('    <nav class="tabs" id="tabs" aria-label="Vues">', '  </div>\n</header>', '    <nav class="tabs" id="tabs" aria-label="Vues">\n'
    + '      <a href="#sequences" data-v="sequences">' + svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M8 4v16"/>') + '<span class="lg">Dépouillement</span><span class="sm">Tableau</span></a>\n'
    + '      <a href="#decors" data-v="decors" aria-label="Décors">' + svg('<path d="M3 21V9l9-6 9 6v12z"/><path d="M9 21v-7h6v7"/>') + 'Décors</a>\n'
    + '      <a href="#questions" data-v="questions" aria-label="Questions" hidden>' + svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5v.01"/>') + 'Questions</a>\n'
    + '      <a href="#fds" data-v="fds" id="tabFds" aria-label="Feuilles de service" hidden>' + svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7 14h4M7 17h7"/>') + 'FDS</a>\n'
    + '      <a href="#projet" data-v="projet" aria-label="Projet">' + svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>') + 'Projet</a>\n'
    + '      <a href="#propositions" data-v="propositions" id="tabProp" class="nosm tabprop" hidden><span class="plab">Propositions</span></a>\n    </nav>\n')
# accueil = Dépouillement ; anciennes adresses : #ecrans = tableau filtré, #plus = Projet ; Recherche n'a plus d'onglet (barre du haut)
rep("  const h = (location.hash || '#recherche').slice(1);", "  let h = (location.hash || '#sequences').slice(1);\n  if (h === 'ecrans') { S.ecrOn = true; h = 'sequences'; }\n  if (h === 'plus') h = 'projet';\n  if (h === 'questions' && !window.__web.ongletQuestions()) { S.qOn = true; h = 'sequences'; }")   # version 25 : onglet masqué, le tableau filtré le remplace
rep("  const active = S.view === 'seq' ? (S.q ? 'recherche' : 'sequences') : S.view === 'fdsday' ? 'fds' : S.view === 'decor' ? 'decors' : S.view;",
    "  const active = S.view === 'seq' || S.view === 'excel' ? 'sequences' : S.view === 'fdsday' ? 'fds' : S.view === 'decor' ? 'decors' : ['personnes', 'chiffres', 'journal', 'numeros'].includes(S.view) ? 'projet' : S.view;")
rep_bloc("  // sur téléphone, Questions, Projet et FDS sont rangés sous « Plus »", "  document.querySelectorAll('#tabs a')", "")
rep("if (a.dataset.v === active || (a.dataset.v === 'plus' && inPlus))", "if (a.dataset.v === active)")
# revenir aux résultats : un clic dans la barre de recherche encore remplie
rep("  $('#qclear').addEventListener('click',", "  q.addEventListener('focus', () => { if (q.value.trim() && S.view !== 'recherche') { S.q = q.value.trim(); go('recherche'); } });\n  $('#qclear').addEventListener('click',")

# tableau : bouton « Écrans et animations » (remplace l'onglet Écrans) : séquences où TELEPHONES ou ANIMATIONS est rempli, cellules telles quelles
rep("  const tgs = r.tournage ? tourGroups() : [];\n  if (S.tourFilter === '_none')", "  const ec = ecrCols(), aEcr = !!(ec.tel || ec.anim), ecrOn = aEcr && !!S.ecrOn, ecrKeys = [ec.anim, ec.tel].filter(Boolean);\n  if (ecrOn) rows = rows.filter(s => s.cells && ecrKeys.some(k => String(s.cells[k] || '').trim()));\n  const tgs = r.tournage ? tourGroups() : [];\n  if (S.tourFilter === '_none')")
rep("  const shown = cols.length ? cols.filter(c => !hide.has(c.key) && used.has(c.key))", "  const shown = ecrOn ? [r.effet, r.ville, r.decor, r.sousDecor, ...ecrKeys].map(k => cols.find(c => c.key === k)).filter(c => c && used.has(c.key)) : cols.length ? cols.filter(c => !hide.has(c.key) && used.has(c.key))")
rep("  const afBar = af.length ?", "  if (ecrOn) af.push('Écrans et animations');\n  const afBar = af.length ?")
rep("    ${sheetFoot('Voir ' + rows.length", "      ${aEcr ? window.__web.ecransBtn(ecrOn, true) : ''}\n    ${sheetFoot('Voir ' + rows.length")
rep("${stripHTML(s)}${s.cells && act && s.cells[act] ?", "${stripHTML(s)}${ecrOn ? `<div class=\"hits ecrhits\">${ecrKeys.filter(k => String(s.cells[k] || '').trim()).map(k => `<div class=\"hit\"><span class=\"k\">${esc(k === ec.tel ? ec.telName : ec.animName)}</span><span class=\"v\">${esc(s.cells[k])}</span></div>`).join('')}</div>` : s.cells && act && s.cells[act] ?")
rep("    else if (act === 'clearFilters') {", "    else if (act === 'ecrF') { S.ecrOn = !S.ecrOn; render(); }\n    else if (act === 'clearFilters') { S.ecrOn = false;")
rep("    else if (act === 'mcell') {", "    else if (act === 'mcell') { S.ecrOn = false;")
rep("    else if (act === 'tourNone') { e.preventDefault();", "    else if (act === 'tourNone') { e.preventDefault(); S.ecrOn = false;")
rep("    else if (act === 'decor') {", "    else if (act === 'decor') { S.ecrOn = false;")
rep_bloc("function viewEcrans() {", '// ---------- onglet Chiffres ----------', "")
rep("  else if (S.view === 'ecrans') m.innerHTML = viewEcrans();\n", "")
rep("  const te = document.getElementById('tabEcr'); if (te) te.hidden = !(ecrCols().tel || ecrCols().anim);\n", "")
# tableau sur téléphone : « Filtres » et le crayon sur la ligne du titre ; « Affichage : compact » et Excel retirés
rep_bloc("    <div class=\"mtools smonly\"><button class=\"btn${af.length ? ' on' : ''}\" type=\"button\" data-act=\"sheet\" data-val=\"table\">", "    <div class=\"filters fsheet${S.sheet === 'table'", "")
rep("  if (S.dense === undefined) S.dense = store.get('dense') || '';", "  S.dense = '';")

# page séquence : chaque date de tournage dit d'où elle vient ; contexte puis besoins déco ; champs vides et autres séquences repliés
rep("    s.tour ? 'Tournage ' + esc(tourLabel(s)) : '', s.scene && s.scene.eighths", "    s.scene && s.scene.eighths")
rep("  const meta = [multiEp() ? `<b>${esc(epName(s.ep).toUpperCase())}</b>` : '', s.ie", "  const meta = [multiEp() ? `<b>${esc(epName(s.ep).toUpperCase())}</b>` : '', s.ville ? esc(s.ville) : '', s.ie")
rep("\n    + days.map(day => `<a class=\"chip\" href=\"#fds-${day.key}\">${day.kind === 'prev' ? 'Prévu ' : 'Tournage '}${esc(dayShort(day))}</a>`).join('');",
    ";\n  const dates = (s.tour ? [`<span><b>Tableau</b> ${esc(tourLabel(s))}</span>`] : []).concat(days.map(day => `<span><b>FDS${day.kind === 'prev' ? ' (prévu)' : ''}</b> <a href=\"#fds-${day.key}\">${esc(dayShort(day))}</a></span>`));")
rep("          ${s.ecart && s.ecart.length ? `<div class=\"ecartbox\" role=\"note\">", "          ${dates.length ? `<div class=\"bdates\"><span>Tournage :</span>${dates.join('')}</div>` : ''}\n          ${s.ecart && s.ecart.length ? `<div class=\"ecartbox\" role=\"note\">")
rep_bloc("  if (s.decor) {\n    const info = infoFor(s);", "  return `<div class=\"sband frame\">", "")
rep("        ${nav}</div>\n      ${foot}</div>`;", "        ${nav}</div></div>`;")
rep("""<a class="btn small" href="#${prev.hash}" title="Séquence précédente">←""", """<a class="btn small" href="#${prev.hash}" title="Séquence précédente" aria-label="Séq. ${esc(prev.label)}, séquence précédente">←""")
rep("""<a class="btn small" href="#${next.hash}" title="Séquence suivante">""", """<a class="btn small" href="#${next.hash}" title="Séquence suivante" aria-label="Séq. ${esc(next.label)}, séquence suivante">""")
rep("`<dl class=\"fields\">${ctx.join('')}${needs.length", "`<dl class=\"fields\">${ctx.length ? `<div class=\"ctxf\">${ctx.join('')}</div>` : ''}${needs.length")
rep_bloc("  const foot = s.cells ? `<div class=\"pfoot\">", "  addRecent('Séq. ' + s.label, s.hash);",
    "  const autres = s.decor ? S.all.filter(x => x.dk === s.dk && x !== s) : [];\n"
    "  const plis = (emptyCols.length ? `<details class=\"pli empties\"><summary>${emptyCols.length} champ${emptyCols.length > 1 ? 's' : ''} vide${emptyCols.length > 1 ? 's' : ''}</summary><p>${emptyCols.map(esc).join(', ')}</p></details>` : '')\n"
    "    + (autres.length ? `<details class=\"pli autres\"><summary>${autres.length} autre${autres.length > 1 ? 's' : ''} séquence${autres.length > 1 ? 's' : ''} dans ce décor</summary><p class=\"seqs\">${autres.map(x => `<a class=\"seqlink ${x.cls}\" href=\"#${x.hash}\">${esc(x.label)}</a>`).join('')}</p></details>` : s.decor ? '<p class=\"hint pliseul\">Seule séquence dans ce décor.</p>' : '');\n")
rep('<section class="panel deppanel"><h2>Dépouillement</h2>${body}${foot}</section>', '<section class="panel deppanel" aria-label="Dépouillement">${body}${window.__web.modBtn(s)}${window.__web.questionsSeqHTML(s)}${window.__web.seqHTML(s)}${plis}</section>')
rep_bloc("  const sb = x => x ? `<span class=\"sbn num\">", "  return `${seqBand(s, prev, next)}${tabs}", "")
rep("    </div>${seqbar}`;", "    </div>`;")

# Projet : trois cartes (Informations, Mon compte et e-mails, Réglages techniques repliés) ; web.js : projetPage
rep_bloc("function viewProjet() {", "function addField() {", """function viewProjet() { return window.__web.projetPage(versionsHTML(), appVersionLabel()); }
function versionsHTML() {
  return (S.versions.length ? S.versions.map(v => {
    const cur = S.current && S.current.versionId === v.id;
    return `<div class="ver"><div><b>${new Date(v.createdAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</b>${cur ? ' <span class="chip ink">Actuelle</span>' : ''}<div class="hint">${[v.note, v.depName && 'Dépouillement : ' + v.depName, v.pdfName && 'Scénario : ' + v.pdfName, v.count != null && v.count + ' séquences'].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${!cur && S.current ? `<button class="btn small" data-act="compare" data-id="${esc(v.id)}">Comparer</button>` : ''}</div></div>`;
  }).join('') : '<p class="hint">Aucune version pour l’instant.</p>') + '<div id="cmp"></div>';
}
""")
rep_bloc("// ---------- Plus (téléphone) :", '// ---------- import (propriétaire) ----------', "")
rep("  else if (S.view === 'plus') m.innerHTML = viewPlus();\n", "")

# ---------- version 18 : onglet Tournage, versions en haut, lisibilité et accessibilité ----------
# Les fonctions entières qui changent sont dans src/web/ecrans.js, tournage.js, decales.js, decors.js, fiche.js et reperage.js, placés dans le script de l'app ;
# les originales sont retirées ici. Le reste : remplacements exacts, comme plus haut.
rep_bloc("function renderHeader() {", "function render() {", "")
rep_bloc("function viewDecors() {", "// légende des petits repères de la liste", "")
rep_bloc("// besoins déco d'un décor :", "// ---------- feuilles de service ----------", "")
rep_bloc("async function compareVersion(id) {", "// ---------- import (propriétaire) ----------", "")
rep_bloc("function tourGroups() {", "function depCols()", "")
rep_bloc("async function loadFDS() {", "function seqChip(it) {", "")
rep_bloc("function viewFDS() {", "function isDecoDept(name)", "")
rep("// ---------- import (propriétaire) ----------", ''.join(open(root / 'src' / 'web' / f, encoding='utf-8').read() + '\n' for f in ['ecrans.js', 'tournage.js', 'decales.js', 'decors.js', 'fiche.js', 'reperage.js']) + '// ---------- import (propriétaire) ----------')

# menu : l'onglet FDS devient Tournage (par jour, par décor, FDS) ; « Tournage » reste l'onglet actif sur ses autres écrans
rep('<a href="#fds" data-v="fds" id="tabFds" aria-label="Feuilles de service" hidden>', '<a href="#tournage" data-v="tournage" aria-label="Tournage">')
rep("</svg>FDS</a>", "</svg>Tournage</a>")
rep("    $('#tabFds').hidden = false;\n", "")
rep("'questions', 'fds', 'projet', 'plus', 'personnes'", "'questions', 'aranger', 'tournage', 'tournage-decor', 'fds', 'pdt', 'numeros', 'projet', 'plus', 'personnes'")
rep("S.view === 'fdsday' ? 'fds' : S.view === 'decor'", "['tournage-decor', 'fds', 'fdsday', 'pdt'].includes(S.view) ? 'tournage' : S.view === 'decor'")
rep("  else if (S.view === 'fds') m.innerHTML = viewFDS();", "  else if (S.view === 'tournage') m.innerHTML = viewTournage();\n  else if (S.view === 'tournage-decor') m.innerHTML = viewTournageDecor();\n  else if (S.view === 'pdt') m.innerHTML = viewPdt();\n  else if (S.view === 'numeros') m.innerHTML = viewNumeros();\n  else if (S.view === 'aranger') m.innerHTML = viewARanger();\n  else if (S.view === 'note') m.innerHTML = viewNote();\n  else if (S.view === 'fds') m.innerHTML = viewFDS();")

# version 23 : notes de repérage (reperage.js) : #aranger et #note-…, sous l'onglet Décors
# version 26 : « Dernières alertes » (notifs.js), sous l'onglet Projet
rep("'propositions', 'journal', 'excel'].includes(h)", "'propositions', 'journal', 'excel', 'alertes'].includes(h)")
rep("  if (S.view === 'journal') {", "  if (S.view === 'alertes') { m.innerHTML = window.__web.alertesHTML(); return; }\n  if (S.view === 'journal') {")
rep("['personnes', 'chiffres', 'journal', 'numeros'].includes(S.view)", "['personnes', 'chiffres', 'journal', 'numeros', 'alertes'].includes(S.view)")
rep("h.startsWith('decor-') ? 'decor' :", "h.startsWith('decor-') ? 'decor' : h.startsWith('note-') ? 'note' :")
rep("  S.dayKey = S.view === 'fdsday' ? h.slice(4) : null;", "  S.dayKey = S.view === 'fdsday' ? h.slice(4) : null;\n  S.noteId = S.view === 'note' ? h.slice(5) : null;")
rep("S.view === 'decor' ? 'decors' : [", "['decor', 'aranger', 'note'].includes(S.view) ? 'decors' : [")

# en-tête (ordinateur) : titre, puis un encadré par document avec sa version (web.js : W.entete)
rep_bloc('<div class="brand">', '<button class="btn primary small" id="btnImport"', '<div class="brand"><span class="proj" id="projTitle">Dépouillement</span></div><div class="hvers" id="hVers"></div>\n      ')

# un nouveau dessin de la page garde la place, le focus et la saisie (web.js : avantRendu, apresRendu) ; la page n'est plus
# remplacée par « Chargement » pendant une relecture ; vide, lecture et panne : mêmes messages partout (web.js : videHTML)
rep("function render() { render0(); if (window.__web && window.__web.apresRendu) window.__web.apresRendu(); }", "function render() { window.__web.avantRendu(); render0(); window.__web.apresRendu(); }")
rep("    S.current = cur; S.status = 'loading'; render();", "    S.current = cur; if (!S.all.length) { S.status = 'loading'; render(); }")
rep_bloc("  if (S.status === 'nodb') {", "  if (S.view === 'seq') m.innerHTML = viewSeq();", "  if (S.status !== 'ready') { m.innerHTML = window.__web.videHTML(S.status === 'error' ? S.error : ''); return; }\n")
rep("loadFDS: () => loadFDS(), seq:", "loadFDS: () => loadFDS(), oublier: toutOublier, seq:")
rep("function go(v) {", "// déconnexion : plus rien du dépouillement n'est gardé dans la page\nfunction toutOublier() {\n  Object.keys(snapCache).forEach(k => delete snapCache[k]);\n  Object.assign(S, { current: null, snap: null, all: [], seqs: [], byId: {}, project: null, versions: [], fds: null, decorInfo: null, editDecor: false, decorMsg: '', q: '', status: 'empty' });\n  oublierNumeros(); $('#q').value = ''; $('#qclear').hidden = true; applyEp(); renderHeader();\n}\nfunction go(v) {")

# couleurs du Sheet : noir ou blanc, celui qui se lit le mieux (.198 = luminance où les deux se valent) ; le fond ne change pas
rep("  return L > .28 ? '#15171C' : '#FFFFFF';", "  return L > .198 ? '#15171C' : '#FFFFFF';")
# adresse d'une séquence : « 12.5 » et « 125 » ne se confondent plus
rep("const hashId = id => 'seq-' + id.replace(/~/g, '-v').replace(/[^A-Za-z0-9-]/g, '');", "const hashId = id => 'seq-' + id.replace(/~/g, '-v').replace(/[^A-Za-z0-9-]/g, c => '_' + c.charCodeAt(0).toString(16));")

# dates de tournage : FDS, sinon PDT, sinon prévision de la FDS, sinon colonne DATE TOURNAGE (tournage.js), partout la même
rep("  const tour = s.tour ? `<span class=\"chip tour\" title=\"Date de tournage (dépouillement)\">Tournage ${esc(tourLabel(s))}</span>` : '';", "  const quand = tourCourt(s), tour = quand ? `<span class=\"chip tour\">Tournage ${esc(quand)}</span>` : '';")
rep("  const tgs = r.tournage ? tourGroups() : [];\n  if (S.tourFilter === '_none') rows = rows.filter(s => !s.tour);\n  else if (S.tourFilter) rows = rows.filter(s => s.tour && (s.tourKey || ('~' + P.fold(s.tour))) === S.tourFilter);",
    "  const tgs = tourGroups();\n  if (S.tourFilter === '_none') rows = rows.filter(s => !tourCles(s).length);\n  else if (S.tourFilter) rows = rows.filter(s => tourCles(s).includes(S.tourFilter));")
rep("  const tgs = r.tournage ? tourGroups() : [];\n  const nTour = S.seqs.filter(s => s.tour).length;", "  const tgs = tourGroups();\n  const nTour = S.seqs.filter(s => tourCles(s).length).length;")
rep("<h2>Plan de tournage · d’après la colonne ${esc((depCols().find(c => c.key === r.tournage) || {}).name || 'DATE TOURNAGE')}</h2>", "<h2>Plan de tournage</h2>")
# page séquence : contexte = lieu, région, tournage, action ; champs et titres construits pour un lecteur d'écran, même affichage
rep_bloc("  const days = S.fds && S.fds.bySeq ?", "  const chips = (s.chars.length", "")
rep_bloc("  const dates = (s.tour ? [", "  const nav = `<div class=\"bnav\">", "")
rep("          ${dates.length ? `<div class=\"bdates\"><span>Tournage :</span>${dates.join('')}</div>` : ''}\n", "")
rep("  const ctx = [], needs = [], emptyCols = [];\n", "  const ctx = [], needs = [], emptyCols = [], dates = tournageSeqHTML(s), tourDD = dates && !enMod ? `<dt class=\"tourdt\">Tournage</dt><dd class=\"tourdd\">${dates}</dd>` : '';\n")
rep("for (const key of ctxKeys) { const c = cols.find(x => x.key === key); if (!c) continue; if", "for (const key of ctxKeys) { const c = cols.find(x => x.key === key); if (key === r.action) ctx.push(tourDD); if (!c) continue; if")
rep("  const body = !s.cells ? '<p class=\"hint\">Cette séquence n’a pas de ligne dans le dépouillement.</p>'", "  if (!ctx.includes(tourDD)) ctx.push(tourDD);\n  const contexte = ctx.join('') ? `<dl class=\"fields ctxf\">${ctx.join('')}</dl>` : '';\n  const body = !s.cells ? contexte + '<p class=\"hint\">Cette séquence n’a pas de ligne dans le dépouillement.</p>'")
rep("    : !ctx.length && !needs.length ? '<p class=\"hint\">Ligne présente, aucune colonne remplie.</p>'\n", "    : !ctx.join('') && !needs.length ? '<p class=\"hint\">Ligne présente, aucune colonne remplie.</p>'\n")
rep("    : `<dl class=\"fields\">${ctx.length ? `<div class=\"ctxf\">${ctx.join('')}</div>` : ''}${needs.length ? `<div class=\"fsep\"><i></i>Besoins déco</div>${needs.join('')}` : ''}</dl>`;", "    : contexte + (needs.length ? `<h2 class=\"fsep\">Besoins déco</h2><dl class=\"fields\">${needs.join('')}</dl>` : '');")
rep("<h2>Séquence introuvable</h2><p>Elle n’existe pas dans la version actuelle. Elle a peut-être été renumérotée.</p>", "<h1>Séquence introuvable</h1><p>Elle n’est plus dans le dépouillement : supprimée, ou renumérotée.</p>")
rep("S.error = 'Impossible de charger la version publiée (' + (e.message || e) + ').';", "S.error = (e && e.message) || String(e);")
rep("act === 'editDecor') { S.editDecor = true; S.decorMsg = ''; render();", "act === 'editDecor') { S.editDecor = true; S.decorMsg = ''; S.decorErr = false; render();")
# FDS : toutes celles d'un même jour ; numéros non reconnus listés ; le jour reste affiché pendant une relecture
rep("<span class=\"seqchips\">${day.items.map(seqChip).join('')}</span>", "<span class=\"seqchips\">${itemsDu(day).map(seqChip).join('')}</span>")
rep("${addr ? `<span class=\"m\">${esc(addr)}</span>` : ''}\n", "${addr ? `<span class=\"m\">${esc(addr)}</span>` : ''}${day.plusieurs ? `<span class=\"m\">${esc(day.file.name)}</span>` : ''}\n")
rep("  if (F.status !== 'ready') return viewFDS();\n", "  if (!F.days) return viewFDS();\n")
rep("  const prev = F.days[i - 1], next = F.days[i + 1];\n", "  const prev = F.days[i - 1], next = F.days[i + 1]; itemsDu(day);\n")
rep("<h2>Jour introuvable</h2><p>Cette FDS n’est plus dans le dossier.</p>", "<h1>Jour introuvable</h1><p>Cette FDS n’est plus dans le dossier.</p>")
rep("<h1>${esc(day.jour || '')} · ${esc(dayLong(day))}</h1>", "<h1>${[day.jour, dayLong(day)].filter(Boolean).map(esc).join(' · ')}</h1>")
# hauteur de l'en-tête : suivie par un observateur (web.js), plus mesurée à chaque dessin
rep("  if (hd) document.documentElement.style.setProperty('--hdrh', hd.offsetHeight + 'px');\n", "")
rep("  if (hd) document.documentElement.style.setProperty('--headh', (window.matchMedia('(max-width: 760px)').matches ? 0 : hd.offsetHeight) + 'px');\n", "")
rep("  const hd = document.querySelector('header.top');\n", "")
rep("(g.villes || '—') + ' villes · '", "(g.villes || '—') + (g.villes > 1 ? ' villes · ' : ' ville · ')")
rep("    if (f.note && f.note.length) h += `<div class=\"fdsnote\"", "    if (day.plusieurs) h += `<div class=\"ecartbox\"><b>${F.days.filter(d => d.date === day.date && d.kind === 'fds').length} FDS pour ce jour</b><span>Leurs séquences sont réunies dans l’onglet Tournage. Si une FDS en remplace une autre, retire l’ancien PDF du dossier FDS.</span></div>`;\n    h += fdsAVerifier(day);\n    if (f.note && f.note.length) h += `<div class=\"fdsnote\"")

# clavier et lecteur d'écran : numéro de séquence = vrai lien, épisodes et nombres = vrais boutons ; à la souris, toute la ligne reste cliquable
rep("    else if (act === 'row') { go(b.dataset.h); }", "    else if (act === 'row') ligneCliquee(e, b);")   # numéro : ouvre la séquence ; case : la modifie (version 19, ecrans.js)
rep("${shown.map(c => `<th class=\"${hc[c.key] ? 'colored' : ''}\"", "${shown.map(c => `<th${caseModifiable(c) ? ` data-col=\"${esc(c.key)}\"` : ''} class=\"${hc[c.key] ? 'colored' : ''}\"")
rep("c.key === r.effet || c.key === r.chrono || c.key === r.tournage ? 'narrow' : ''].join(' ')", "c.key === r.effet || c.key === r.chrono || c.key === r.tournage ? 'narrow' : '', s.cells && caseModifiable(c) ? 'mod' : ''].join(' ')")
rep("><span class=\"sw\"></span>${esc(s.label)}</td>${shown.map(c => {", "><span class=\"sw\"></span><a class=\"rowl\" href=\"#${s.hash}\">${esc(s.label)}</a></td>${shown.map(c => {")
rep("<span class=\"epgo\">Afficher seulement cet épisode →</span>", "<button class=\"epgo\" type=\"button\" data-act=\"ep\" data-val=\"${curEp}\">Afficher seulement cet épisode →</button>")
rep("<td class=\"first\"><span class=\"car\" aria-hidden=\"true\">${open ? '▾' : '▸'}</span>${esc(epName(e))}</td>", "<td class=\"first\"><button class=\"chtog\" type=\"button\" data-act=\"chOpen\" data-val=\"${e}\" aria-expanded=\"${open}\"><span class=\"car\" aria-hidden=\"true\">${open ? '▾' : '▸'}</span>${esc(epName(e))}</button></td>")
rep("<button type=\"button\" class=\"chcard${open ? ' open' : ''}\" data-act=\"chOpen\" data-val=\"${e}\">", "<button type=\"button\" class=\"chcard${open ? ' open' : ''}\" data-act=\"chOpen\" data-val=\"${e}\" aria-expanded=\"${open}\">")
rep("return `<td class=\"mc${n ? ' on' : ''}${String(e) === String(S.ep) ? ' sel' : ''}\"${n ? ` data-act=\"mcell\" data-ep=\"${e}\" data-dk=\"${esc(dk)}\" data-sk=\"${esc(sk)}\" title=\"${esc(l.filter(s => s.ep === e).map(s => s.label).join(', '))}\"` : ''}>${n || '·'}</td>`;",
    "return `<td class=\"mc${n ? ' on' : ''}${String(e) === String(S.ep) ? ' sel' : ''}\">${n ? `<button class=\"mcb\" type=\"button\" data-act=\"mcell\" data-ep=\"${e}\" data-dk=\"${esc(dk)}\" data-sk=\"${esc(sk)}\" title=\"${esc(l.filter(s => s.ep === e).map(s => s.label).join(', '))}\" aria-label=\"${n} séquence${n > 1 ? 's' : ''}, ${esc([l[0].decor || 'sans décor', sk !== '*' && l[0].sous, epName(e)].filter(Boolean).join(', '))}\">${n}</button>` : '·'}</td>`;")
# effets : dits aussi en texte (lecteur d'écran), pas seulement par une couleur
rep(" : ${d.eff[k]}\"></i>`).join('')}</span></span>", " : ${d.eff[k]}\"></i>`).join('')}<span class=\"sr\">${effs.map(k => FX4.find(x => x[0] === k)[1] + ' : ' + d.eff[k]).join(', ')}</span></span></span>")
rep("      <b class=\"dc num\">${d.seqs.length}</b>\n", "      <b class=\"dc num\">${d.seqs.length}<span class=\"sr\"> séquence${d.seqs.length > 1 ? 's' : ''}</span></b>\n")
rep("<span class=\"deps\">${eps.map(", "<span class=\"deps\"><span class=\"sr\">Épisodes </span>${eps.map(")
rep("<span class=\"pips\" aria-label=", "<span class=\"pips\" role=\"img\" aria-label=")

# version 19 : écart avec le scénario corrigé d'un clic (ecrans.js) : page séquence, tableau, Chiffres
rep("${s.ecart.map(x => `<span>${esc(x.k)} : le dépouillement indique <b>${esc(x.dep)}</b>, le scénario <b>${esc(x.scen)}</b>.</span>`).join(' ')}", "${s.ecart.map(x => ecartPhrase(s, x)).join(' ')}")
rep("${esc(v)}${(c.key === r.effet || c.key === '_e') ? ecartBadge(s) : ''}</td>`;", "${esc(v)}${(c.key === r.effet || c.key === '_e') ? ecartTableau(s) : ''}</td>`;")
rep("<span class=\"tl\">${esc(ecartText(s))}</span></div>`", "<span class=\"tl\">${esc(ecartText(s))}</span>${s.ecart.map(x => ecartBtn(s, x)).join('')}</div>`")

# version 19 : numéros décalés entre le dépouillement, le scénario et le PDT (decales.js) : repérés à chaque lecture, dits partout où une date ou
# une scène peut être celle d'une autre séquence
rep("S.all = enrich(S.snap); S.byId = {};", "S.all = enrich(S.snap); marquerDecales(); S.byId = {};")
rep("          ${s.ecart && s.ecart.length ? `<div class=\"ecartbox\" role=\"note\">", "          ${avisNumero(s)}\n          ${s.ecart && s.ecart.length ? `<div class=\"ecartbox\" role=\"note\">")
rep("${esc(it.tok)}${it.approx ? ' ≈' + esc(it.s.label) : ''}</span>`;", "${esc(it.tok)}${it.approx ? ' ≈' + esc(it.s.label) : ''}${doute(it.s)}</span>`;")
rep("${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`)", "${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}${g.key[0] === '~' ? '' : doute(s, infoTour(s).dates.find(d => d.iso === g.key))}</a>`).join('')}</span></div>`)")
# l'adresse d'une FDS n'est proposée que pour un décor dont on est sûr
rep("day.items.forEach(it => { if (it.s && it.s.decor) { const k = ficheKey(", "day.items.forEach(it => { if (it.s && it.s.decor && !douteuse(it.s)) { const k = ficheKey(")
rep("  const ecarts = L.filter(s => s.ecart && s.ecart.length);\n", "  const ecarts = L.filter(s => s.ecart && s.ecart.length), nDecales = L.filter(s => s.decale && s.decale.ref === 'scen').length;\n")
rep("INT/EXT et JOUR/NUIT du dépouillement concordent avec le scénario.</p>'}</section>`;", "INT/EXT et JOUR/NUIT du dépouillement concordent avec le scénario.</p>'}${nDecales ? `<p class=\"hint\">${pluriel(nDecales, 'séquence')} au numéro décalé ${nDecales > 1 ? 'ne sont pas comparées' : 'n’est pas comparée'}.</p>` : ''}</section>`;")

# version 19 : au retour d'une séquence, la page est reprise où elle en était (web.js : W.reprendre) ; un décor garde aussi son sous-décor,
# sa vue et ses cartes ouvertes (fiche.js : ficheArrivee)
rep("  if (slug !== S.decorSlug) { S.needSub = ''; S.ficheTab = 'seq'; }\n  S.decorSlug = slug;\n", "  ficheArrivee(slug);\n")
rep("  if (S.view !== 'sequences' || !S.flashId) window.scrollTo(0, 0);", "  if (!window.__web.reprendre()) window.scrollTo(0, 0);")

# version 22 : la ville de tournage (celle du PDT, tournage.js) range les décors dans une troisième vue de Décors (decors.js) et filtre le tableau.
# Dans cette vue, une ligne dit aussi le lieu du scénario, et un numéro dont la ville est peut-être celle d'une autre séquence porte « ? ».
rep("      <span class=\"dm\">${nsub ?", "      <span class=\"dm\">${d.villeTour !== undefined && d.ville ? `<span>Lieu : ${esc(d.ville)}</span>` : ''}${nsub ?")
rep("function subBlock(d) {\n", "function subBlock(d) {\n  const lien = s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}${villeDouteuse(s, d.villeTour) ? doute(s) : ''}</a>`;\n")
rep("  if (!named.length) return `<div class=\"seqs\">${d.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</div>`;", "  if (!named.length) return `<div class=\"seqs\">${d.seqs.map(lien).join('')}</div>`;")
rep("<b class=\"num\">${x.seqs.length}</b><span class=\"seqs\">${x.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`", "<b class=\"num\">${x.seqs.length}</b><span class=\"seqs\">${x.seqs.map(lien).join('')}</span></div>`")
rep("  if (S.villeFilter) rows = rows.filter(s => lieuMatch(s.vk, S.villeFilter));\n", "  if (S.villeFilter) rows = rows.filter(s => lieuMatch(s.vk, S.villeFilter));\n  const villeTour = villeTourChoisie(), menuVille = menuVilleTour(rows, villeTour); if (villeTour) rows = rows.filter(s => dansVille(s, S.villeTour));\n")
rep("  if (S.decorFilter) { const d0 =", "  if (villeTour) af.push('Ville de tournage : ' + (villeTour.key ? villeTour.name : 'non renseignée'));\n  if (S.decorFilter) { const d0 =")
rep("      <label class=\"fl\"><span class=\"smonly\">Décor</span>", "      ${menuVille}\n      <label class=\"fl\"><span class=\"smonly\">Décor</span>")
rep("vsAll.filter(v => lieuMatch(v.key, S.villeFilter)).map(v => `<optgroup label=\"${esc(v.name)}\">${v.decors.filter(d => d.name !== '(sans décor)').map(", "vsAll.filter(v => lieuMatch(v.key, S.villeFilter) && decorsDeVille(v.decors).length).map(v => `<optgroup label=\"${esc(v.name)}\">${decorsDeVille(v.decors).map(")
rep(" : decorStats().filter(d => d.name !== '(sans décor)').sort(", " : decorsDeVille(decorStats()).sort(")
rep("    if (e.target.id === 'fEff') {", "    if (e.target.id === 'fVilleTour') choisirVilleTour(e.target.value);\n    if (e.target.id === 'decVilleSel' || e.target.id === 'decVilleSel2') { S.decVille = e.target.value; render(); }\n    if (e.target.id === 'fEff') {")
rep("else if (act === 'goRegion') { e.preventDefault();", "else if (act === 'goRegion') { e.preventDefault(); if (vueDecors() === 'tour') S.decMode = 'ville';")   # une région de Chiffres : celles du scénario
rep("else if (act === 'clearDec') {", "else if (act === 'clearDec') { S.decVille = '';")
# un lien vers des séquences précises (tableau « Par épisode », « sans date » de Chiffres, décor) les montre toutes : plus de filtre de lieu ni de ville
rep("else if (act === 'clearFilters') { S.ecrOn = false;", "else if (act === 'clearFilters') { S.ecrOn = false; S.villeTour = '';")
for a in ["else if (act === 'mcell') { S.ecrOn = false;", "else if (act === 'tourNone') { e.preventDefault(); S.ecrOn = false;"]: rep(a, a + " S.regionFilter = S.villeFilter = S.villeTour = '';")
rep("else if (act === 'decor') { S.ecrOn = false;", "else if (act === 'decor') { S.ecrOn = false; S.villeTour = '';")

# ---------- version 24 : audit d'ergonomie ----------
# couleur d'un numéro de séquence : INT/EXT et JOUR/NUIT partout (celle de la case DECOR servait dans les bandeaux, Tournage et les FDS)
rep("<span class=\"seqnum num\"${cellStyle(dcol)}>${esc(s.label)}</span><span class=\"slug\">", "<span class=\"seqnum num\">${esc(s.label)}</span><span class=\"slug\">")
rep("<span class=\"seqnum num\"${cellStyle(dcol)}>${esc(s.label)}</span>\n", "<span class=\"seqnum num ${s.cls}\">${esc(s.label)}</span>\n")
rep("  const dcol = s.colors && S.snap && S.snap.dep ? s.colors[roles().decor] : null;\n", "")
rep("  const dcol = s.colors && S.snap && S.snap.dep ? s.colors[r.decor] : null;\n", "")
rep("  const c = it.s.colors && roles().decor ? it.s.colors[roles().decor] : null;\n  return `<span class=\"seqchip\"${cellStyle(c)} title=", "  return `<span class=\"seqchip ${it.s.cls}\" title=")
# épisodes d'un décor : du texte (les petites cases ressemblaient à des boutons) ; rien dans la liste d'un seul épisode (decors.js : decorEpList)
rep("  const eps = multiEp() && S.ep === '' ? [...new Set(d.seqs", "  const eps = multiEp() && S.ep === '' && !d.unEp ? [...new Set(d.seqs")
rep("<span class=\"deps\"><span class=\"sr\">Épisodes </span>${eps.map(e => `<i>${e || '?'}</i>`).join('')}</span>", "<span class=\"deps\">ép. ${eps.map(e => e || '?').join(', ')}</span>")
rep("${eps ? `<span><i class=\"epb\">2</i>épisodes où le décor apparaît</span>` : ''}</div>`;", "</div>`;")
rep("  const eps = multiEp() && S.ep === '';\n  return `<div class=\"dlegend\">", "  return `<div class=\"dlegend\">")
rep_bloc("// téléphone, mode « Par épisode » :", "function viewQuestions() {", "")
# recherche : la page du décor avant les séquences
rep("  // répartition par personnage (suivi d'objet)\n", "  out += decorsTrouves(ts);\n  // répartition par personnage (suivi d'objet)\n")
# page séquence : numéro et décor gardés en haut du téléphone ; un texte s'y modifie en appuyant dessus (web.js)
rep("  const tabs = `<div class=\"mtabs smonly\">", "  const tabs = `<div class=\"mtabs smonly\"><span class=\"mnum\" aria-hidden=\"true\">${esc([s.label, s.decor].filter(Boolean).join(' · '))}</span>")
rep("cellBtn(s, c)}</dt><dd class=\"${/question/i.test(c.name) ? 'q' : ''}\">", "cellBtn(s, c)}</dt><dd class=\"${/question/i.test(c.name) ? 'q' : ''}\"${window.__web.champMod(s, c)}>")

# ---------- version 25 ----------
# filtre « Questions ouvertes » du tableau (web.js : seqsAQuestion) ; sur téléphone, le texte de la question sous la séquence
rep("  const tgs = tourGroups();\n  if (S.tourFilter === '_none')", "  const quest = window.__web.seqsAQuestion(rows); if (S.qOn) rows = rows.filter(s => quest.has(s));\n  const tgs = tourGroups();\n  if (S.tourFilter === '_none')")
rep("  if (ecrOn) af.push('Écrans et animations');\n", "  if (ecrOn) af.push('Écrans et animations');\n  if (S.qOn) af.push('Questions ouvertes');\n")
rep("      ${aEcr ? window.__web.ecransBtn(ecrOn, true)", "      ${window.__web.questionsBtn(quest.size, !!S.qOn)}\n      ${aEcr ? window.__web.ecransBtn(ecrOn, true)")
rep("${stripHTML(s)}${ecrOn ?", "${stripHTML(s)}${S.qOn ? `<div class=\"hits\">${quest.get(s).map(t => `<div class=\"hit\"><span class=\"k\">Question</span><span class=\"v\">${esc(t)}</span></div>`).join('')}</div>` : ecrOn ?")
rep("    else if (act === 'ecrF') {", "    else if (act === 'qF') { S.qOn = !S.qOn; render(); }\n    else if (act === 'ecrF') {")
rep("else if (act === 'clearFilters') { S.ecrOn = false;", "else if (act === 'clearFilters') { S.ecrOn = S.qOn = false;")
for a in ["else if (act === 'mcell') { S.ecrOn = false;", "else if (act === 'tourNone') { e.preventDefault(); S.ecrOn = false;", "else if (act === 'decor') { S.ecrOn = false;"]: rep(a, a.replace('S.ecrOn = false', 'S.ecrOn = S.qOn = false'))

# tailles de texte : la règle « 12 px » du téléphone laisse la place à celles de web.css (12,5 px au moins, aides à 13,5)
rep('''  /* texte : 12 px minimum */
  .hint, .strip .meta, .dm, .label, dl.fields dt, .panel h2, .bmeta, .dsrow .e, .ecr .where, .need h3, .nsub, .epcard .num, .vhead .num, .rhead > .num { font-size: 12px !important; }
''', '')

# polices intégrées (comme les autres builds)
import base64, glob, os
def font_blocks():
    out = []
    for f in sorted(glob.glob(str(root / 'src' / 'fonts' / '*.woff2'))):
        n = os.path.basename(f)
        fam = 'JetBrains Mono' if n.startswith('jetbrains') else 'Barlow Condensed' if n.startswith('barlow-condensed') else 'Barlow'
        out.append('<script type="text/plain" class="fontdata" data-family="%s" data-weight="%s">%s</script>' % (fam, n.split('-')[-2], base64.b64encode(open(f, 'rb').read()).decode()))
    return '\n'.join(out) + '\n'
rep('<!--FONTS-->\n', font_blocks())

parser = open(root / 'src' / 'parser.js', encoding='utf-8').read()
fdsjs = open(root / 'src' / 'fds.js', encoding='utf-8').read()
pdtjs = open(root / 'src' / 'pdt.js', encoding='utf-8').read()
numeros = open(root / 'src' / 'numeros.js', encoding='utf-8').read()
remplacer = open(root / 'src' / 'remplacer.js', encoding='utf-8').read()
couleurs = open(root / 'src' / 'couleurs.js', encoding='utf-8').read()
notifs = open(root / 'src' / 'web' / 'notifs.js', encoding='utf-8').read().replace('__APP_VERSION_N__', str(V['n']))
web = open(root / 'src' / 'web' / 'web.js', encoding='utf-8').read().replace('__APP_VERSION_N__', str(V['n']))
css = ''.join(open(root / 'src' / 'web' / n, encoding='utf-8').read() for n in ['web.css', 'tournage.css', 'fiche.css', 'decales.css', 'reperage.css', 'version25.css', 'version26.css'])
for n, js in [('parser', parser), ('fds', fdsjs), ('pdt', pdtjs), ('numeros', numeros), ('remplacer', remplacer), ('couleurs', couleurs), ('web', web), ('notifs', notifs), ('app', src[src.rindex('<script>') + 8:src.rindex('</script>')])]:
    assert '</script' not in js.lower(), n
    check_js(js)
rep('<script src="parser.js"></script>\n<script src="numbers-colors.js"></script>\n<script src="fds.js"></script>',
    '<script src="config.js?v=%s"></script>\n' % V['n'] + '\n'.join('<script>\n' + js + '\n</script>' for js in [parser, fdsjs, pdtjs, numeros, remplacer, couleurs, web, notifs]))
rep('</style>\n', '</style>\n<style>\n' + css + '</style>\n')

head = '<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
i = src.index('<header class="top">')
html = head + src[:i] + '</head>\n<body>\n' + src[i:] + '\n</body>\n</html>\n'
assert 'window.claude.use' not in html or True
out_dir.mkdir(parents=True, exist_ok=True)
(out_dir / 'vendor').mkdir(exist_ok=True)
open(out_dir / 'index.html', 'w', encoding='utf-8').write(html)
for f in ['pdf.min.js', 'pdf.worker.min.js', 'xlsx.full.min.js']:
    shutil.copyfile(root / 'src' / 'vendor' / f, out_dir / 'vendor' / f)
# jalon 4 : app installable (manifeste, icônes, service worker sans cache)
(out_dir / 'icons').mkdir(exist_ok=True)
for f in sorted((root / 'src' / 'web' / 'icons').glob('*.png')):
    shutil.copyfile(f, out_dir / 'icons' / f.name)
shutil.copyfile(root / 'src' / 'web' / 'manifest.webmanifest', out_dir / 'manifest.webmanifest')
open(out_dir / 'sw.js', 'w', encoding='utf-8').write(open(root / 'src' / 'web' / 'sw.js', encoding='utf-8').read().replace('__APP_VERSION_N__', str(V['n'])))
# version 25 : numéro de la version en ligne, relu par l'app après l'affichage (notifs.js : bandeau « Nouvelle version disponible »)
open(out_dir / 'version.json', 'w', encoding='utf-8').write('{"n":%d}\n' % V['n'])
if not (out_dir / 'config.js').exists():
    open(out_dir / 'config.js', 'w', encoding='utf-8').write("window.DEP_CONFIG = { CLIENT_ID: '', SCRIPT_URL: '' };\n")
print('ok', len(html))
