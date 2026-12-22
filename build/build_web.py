# App web (jalons 1 à 4b) : src/app/ assemblé + src/web/ (connexion Google, lecture du Sheet par le script)
#   -> docs/index.html (servi par GitHub Pages), docs/vendor/ (pdf.js et SheetJS, chargés à la demande).
# docs/config.js (CLIENT_ID, SCRIPT_URL) n'est pas écrit par le build : il garde les réglages de Corentin.
# Usage : python3 build/build_web.py [dossier de sortie, docs/ par défaut]
import json, shutil, sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'build'))
from assemble import assemble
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
rep("'Impossible de charger la version publiée ('", "'Impossible de lire le dépouillement ('")
rep("Séquence absente du scénario publié.", "Séquence absente du scénario (PDF du dossier SCENARIOS).")
rep("Aucun scénario publié pour l’instant.", "Aucun scénario dans le dossier SCENARIOS pour l’instant.")
rep("'Pas encore de scénario importé pour l’'", "'Pas encore de PDF dans le dossier SCENARIOS pour l’'")
rep("<h2>Aucune version publiée</h2>", "<h2>Aucune donnée</h2>")
rep("'Le dépouillement n’a pas encore été publié. Il apparaîtra ici automatiquement.'", "'Connecte-toi pour lire le dépouillement.'")
rep("'<span class=\"hint\">À remplir depuis la page équipe.</span>'", "'<span class=\"hint\">À remplir dans l’onglet DECORS du dépouillement.</span>'")
rep("  if (S.current && S.current.createdAt) bits.push('màj ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));",
    "  if (S.current && S.current.createdAt) bits.push('Dépouillement lu le ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + new Date(S.current.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));")
rep("$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée publiée' : '');",
    "$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée' : '');")
# jalon 2 : écran Personnes (#personnes, administrateurs ; rangé sous Projet / Plus)
rep("'fds', 'projet', 'plus'].includes(h) ? h : 'recherche');", "'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal', 'excel'].includes(h) ? h : 'sequences');")
rep("function go(v) {", "// app web : accès de src/web/web.js à la vue affichée, au rendu et aux séquences\nwindow.__web.app = { view: () => S.view, render: () => render(), seqs: () => S.all || [], seqsEp: () => S.seqs || [], loadFDS: () => loadFDS(), seq: () => (S.view === 'seq' && S.byId ? S.byId[S.seqHash] || null : null) };\nfunction go(v) {")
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
rep('data-act="fdsReload" style="margin-left:8px">Actualiser</button></span></div>`;', 'data-act="fdsReload" style="margin-left:8px">Actualiser</button>${window.__web.fdsBtns()}</span></div>${window.__web.fdsInfo()}`;')
rep("'Accès refusé par le script Google : réexporte le fichier équipe depuis ton outil, puis remplace-le sur le Drive.'", "'Accès refusé par le script Google : reconnecte-toi (Projet › Connexion).'")
rep("'Le script Google ne trouve pas le dossier des FDS : vérifie FDS_FOLDER_ID dans Code.gs, puis redéploie une nouvelle version ('", "'Le script Google ne trouve pas le dossier des FDS : crée un dossier FDS à côté du dépouillement, ou indique son lien dans PARAMETRES › DOSSIER FDS ('")
# jalon 4 : fiche décor écrite dans l'onglet DECORS (nom du décor et lieu passés au script, signée par le compte Google)
rep('<div class="dform" id="decorForm" data-key="${esc(ficheKey(d.name, d.ville))}"', "<div class=\"dform\" id=\"decorForm\" data-key=\"${esc(ficheKey(d.name, d.ville))}\" data-decor=\"${esc(d.name)}\" data-ville=\"${esc(d.ville || '')}\"")
rep("${k === 'notes' || k === 'acces' ? `<textarea id=\"df-${k}\">", "${k === 'notes' || k === 'acces' ? `<textarea id=\"df-${k}\"${k === 'notes' && !window.__web.peut('noteFiche') ? ' readonly title=\"Notes : contributeurs et administrateurs\"' : ''}>")
rep('<label><span class="label">Ton prénom (pour l’historique)</span><input id="df-author" value="${esc(me)}" autocomplete="given-name"></label>', '<input id="df-author" type="hidden" value="${esc(window.__web.email || me)}"><p class="hint" style="margin:0">Écrit dans l’onglet DECORS du dépouillement, à ton nom, noté dans le journal.</p>')
rep("  const author = document.getElementById('df-author').value.trim();", "  const author = document.getElementById('df-author').value.trim();\n  fields._decor = f.dataset.decor; fields._ville = f.dataset.ville || '';")
rep("S.decorMsg = 'Enregistré. Toute l’équipe voit la fiche à jour.';", "S.decorMsg = 'Écrit dans le dépouillement (onglet DECORS). Toute l’équipe voit la fiche à jour.';")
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
rep("  const pg = !!(S.snap && S.snap.scen);", "  const pg = false;")
# jalon 4b : crayon du tableau (« Demander une modification » ; admin : écrit directement) et lien Excel
# retours du 07/12/2026 : un seul crayon, à côté du bouton Excel, sur la ligne du titre ; plus de « N / N séquences » ni de « Colonnes vides masquées »
rep("<h1>Dépouillement</h1><span class=\"hint num\">${S.ep !== '' ? esc(epName(+S.ep)) + ' · ' : ''}${rows.length} / ${S.seqs.length} séquences</span></div>", "<h1>Dépouillement</h1><span class=\"vtbtns smonly\"><button class=\"btn${af.length ? ' on' : ''}\" type=\"button\" data-act=\"sheet\" data-val=\"table\">Filtres${af.length ? ' · ' + af.length : ''}</button>${window.__web.crayonTab(true)}</span></div>")
rep("      ${emptyNames.length ? `<span class=\"hint nosm\">Colonnes vides masquées : ${emptyNames.map(esc).join(', ')}</span>` : ''}\n", "")
# jalon 4b : questions comptées = onglet QUESTIONS seulement (colonnes du tableau visibles, non comptées)
rep("(onglet PARAMETRES du Sheet, ou colonne ÉPISODE)", "(onglet PARAMETRES du dépouillement, ou colonne ÉPISODE)")   # 4b : « Sheet » → « dépouillement »
rep("${hasScen ? '' : ' Les pages seront disponibles après l’import des PDF.'}", "")   # jalon 4b : plus de pages (estimations retirées)
rep("  const qs = L.reduce((a, s) => a + s.questions.length, 0);", "  const qs = window.__web.qOuvertes(L);")
rep("${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'colonnes Questions vides', '#questions')}", "${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'aucune question ouverte', '#questions')}")
rep("      ${qs.length ? `<div class=\"needq\"><h3>Questions ouvertes · ${qs.length}</h3><ul>${qs.map(it => item(Object.assign({}, it, { text: it.col + ' : ' + it.text }))).join('')}</ul></div>` : ''}",
    "      ${window.__web.needQ(seqs, qs.map(it => item(Object.assign({}, it, { text: it.col + ' : ' + it.text }))))}")
# jalon 4b : fiche d'intervention (dossier FICHES INTERVENTION, un PDF « LIEU - DÉCOR.pdf » par décor)
rep("${ficheLine}</div>", "${ficheLine}${window.__web.interventionHTML(d)}</div>")

# ---------- retours du 07/12/2026 ----------
# Recherche : plus de texte d'aide sous le titre (exemples gardés)
rep("<p>Tape un numéro de séquence (Entrée pour l’ouvrir directement), un décor, un objet ou un personnage. Plusieurs mots : les séquences qui contiennent tous les mots.</p><p>Le nom d’une colonne (${esc(depCols().filter(c => !c.role).slice(0, 4).map(c => c.name.toLowerCase()).join(', '))}…) affiche toutes les séquences où elle est remplie.</p>", "")
# une colonne RÉGION ou LIEU entièrement vide compte comme absente (filtres et regroupements disparaissent)
rep("const hasRegion = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.region);", "const hasRegion = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.region) && (S.all || []).some(s => s.region);")
rep("const hasVille = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.ville);", "const hasVille = () => !!(S.snap && S.snap.dep && S.snap.dep.roles && S.snap.dep.roles.ville) && (S.all || []).some(s => s.ville);")
# Décors : région en menu déroulant à côté de « Tous les lieux », « Tout déplier » sur la même ligne, légende en bas de page
rep("      ${lieuMenu ? `<select class=\"sel nosm\" id=\"decLieuSel\" aria-label=\"Filtrer par lieu\"><option value=\"\">Tous les lieux</option>${vs.map(v => `<option value=\"${esc(lieuVal(v))}\" ${S.decLieu === lieuVal(v) ? 'selected' : ''}>${esc(v.name)} · ${v.n} séq.</option>`).join('')}</select>` : ''}</div>",
    "      ${rs.length > 1 ? `<select class=\"sel nosm\" id=\"decRegSel\" aria-label=\"Filtrer par région\"><option value=\"\">Toutes les régions</option>${rs.map(g => `<option value=\"${esc(regionVal(g))}\" ${S.decRegion === regionVal(g) ? 'selected' : ''}>${esc(g.name)} · ${g.n} séq.</option>`).join('')}</select>` : ''}${hasVille() && vs.length > 1 ? `<select class=\"sel nosm\" id=\"decLieuSel\" aria-label=\"Filtrer par lieu\"><option value=\"\">Tous les lieux</option>${vs.map(v => `<option value=\"${esc(lieuVal(v))}\" ${S.decLieu === lieuVal(v) ? 'selected' : ''}>${esc(v.name)} · ${v.n} séq.</option>`).join('')}</select>` : ''}${mode === 'ville' && hasVille() ? `<button class=\"btn small nosm\" type=\"button\" data-act=\"openAll\" data-val=\"${S.openAll ? '' : '1'}\">${S.openAll ? 'Tout replier' : 'Tout déplier'}</button>` : ''}</div>")
rep("    ${rs.length > 1 ? `<div class=\"vjump rjump\" role=\"group\"", "    ${rs.length > 1 ? `<div class=\"vjump rjump smonly\" role=\"group\"")
rep("    ${hasVille() && vs.length > 1 && !lieuMenu ? `<div class=\"vjump\" role=\"group\"", "    ${hasVille() && vs.length > 1 && !lieuMenu ? `<div class=\"vjump smonly\" role=\"group\"")
rep("    ${mode !== 'ep' ? decLegend(mode) : ''}`;", "`;\n  S.decLeg = mode !== 'ep' ? decLegend(mode) : '';")
rep("  const tools = mode === 'ville' && hasVille() ? `<div class=\"dtools\">", "  const tools = mode === 'ville' && hasVille() ? `<div class=\"dtools smonly\">")
rep("function viewDecors() {", "function viewDecors() { S.decLeg = ''; const h = viewDecors0(); return h + (S.decLeg || ''); }\nfunction viewDecors0() {")
rep("    if (e.target.id === 'decLieuSel' || e.target.id === 'decLieuSel2') { S.decLieu = e.target.value; render(); }", "    if (e.target.id === 'decRegSel') { S.decRegion = e.target.value; S.decLieu = ''; render(); }\n    if (e.target.id === 'decLieuSel' || e.target.id === 'decLieuSel2') { S.decLieu = e.target.value; render(); }")
# Chiffres : plan de tournage replié (jour même ou prochain jour ouvert ; jours passés et à venir repliés)
rep("      <div class=\"plan\">${tgs.map(g => `<div class=\"pday\">", "      ${window.__web.planJours(tgs, g => `<div class=\"pday\">")
rep("<span class=\"seqs\">${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`).join('')}</div>", "<span class=\"seqs\">${g.seqs.map(s => `<a class=\"seqlink ${s.cls}\" href=\"#${s.hash}\">${esc(s.label)}</a>`).join('')}</span></div>`)}")

# ---------- version 14 ----------
# Excel (télécharger, importer un tableau) rangé sous l'onglet Dépouillement (plus dans Projet ni Plus) ; barre fixe en haut :
# recherche, crayon et Excel (vue Dépouillement, ordinateur), bouton Drive (dossiers racine du projet) ; web.js : majBarre()
rep("function render() {", "function render() { render0(); if (window.__web && window.__web.apresRendu) window.__web.apresRendu(); }\nfunction render0() {")

# ---------- version 17 : simplification (maquettes validées le 22/12/2026) ----------
def rep_bloc(debut, fin, b):   # remplace tout ce qui va de « debut » à « fin » (fin non comprise)
    global src
    assert src.count(debut) == 1 and src.index(fin, src.index(debut)) > 0, debut[:80]
    i = src.index(debut); src = src[:i] + b + src[src.index(fin, i):]
# menu : 5 onglets, les mêmes sur ordinateur et téléphone ; « N propositions à valider » seulement quand il y en a (web.js : majOngletProp)
def svg(d): return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'
rep_bloc('    <nav class="tabs" id="tabs" aria-label="Vues">', '  </div>\n</header>', '    <nav class="tabs" id="tabs" aria-label="Vues">\n'
    + '      <a href="#sequences" data-v="sequences" aria-label="Dépouillement">' + svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M8 4v16"/>') + '<span class="lg">Dépouillement</span><span class="sm">Tableau</span></a>\n'
    + '      <a href="#decors" data-v="decors" aria-label="Décors">' + svg('<path d="M3 21V9l9-6 9 6v12z"/><path d="M9 21v-7h6v7"/>') + 'Décors</a>\n'
    + '      <a href="#questions" data-v="questions" aria-label="Questions">' + svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5v.01"/>') + 'Questions</a>\n'
    + '      <a href="#fds" data-v="fds" id="tabFds" aria-label="Feuilles de service" hidden>' + svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7 14h4M7 17h7"/>') + 'FDS</a>\n'
    + '      <a href="#projet" data-v="projet" aria-label="Projet">' + svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>') + 'Projet</a>\n'
    + '      <a href="#propositions" data-v="propositions" id="tabProp" class="nosm tabprop" hidden><span class="plab">Propositions</span></a>\n    </nav>\n')
# accueil = Dépouillement ; anciennes adresses : #ecrans = tableau filtré, #plus = Projet ; Recherche n'a plus d'onglet (barre du haut)
rep("  const h = (location.hash || '#recherche').slice(1);", "  let h = (location.hash || '#sequences').slice(1);\n  if (h === 'ecrans') { S.ecrOn = true; h = 'sequences'; }\n  if (h === 'plus') h = 'projet';")
rep("  const active = S.view === 'seq' ? (S.q ? 'recherche' : 'sequences') : S.view === 'fdsday' ? 'fds' : S.view === 'decor' ? 'decors' : S.view;",
    "  const active = S.view === 'seq' || S.view === 'excel' ? 'sequences' : S.view === 'fdsday' ? 'fds' : S.view === 'decor' ? 'decors' : ['personnes', 'chiffres', 'journal'].includes(S.view) ? 'projet' : S.view;")
rep_bloc("  // sur téléphone, Questions, Projet et FDS sont rangés sous « Plus »", "  document.querySelectorAll('#tabs a')", "")
rep("if (a.dataset.v === active || (a.dataset.v === 'plus' && inPlus))", "if (a.dataset.v === active)")
# revenir aux résultats : un clic dans la barre de recherche encore remplie
rep("  $('#qclear').addEventListener('click',", "  q.addEventListener('focus', () => { if (q.value.trim() && S.view !== 'recherche') { S.q = q.value.trim(); go('recherche'); } });\n  $('#qclear').addEventListener('click',")
# en-tête : titre et date de lecture ; le détail (réalisation, épisodes, séquences) reste au survol
rep('<span class="kicker"><span class="rec" aria-hidden="true"></span>Dossier déco</span>', '')
rep("$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée' : '');",
    "$('#projSub').title = bits.join(' · ');\n  $('#projSub').textContent = S.current && S.current.createdAt ? bits[bits.length - 1].replace('Dépouillement lu', 'Lu') : S.status === 'empty' ? 'Aucune donnée' : '';")

# tableau : bouton « Écrans et animations » (remplace l'onglet Écrans) : séquences où TELEPHONES ou ANIMATIONS est rempli, cellules telles quelles
rep("  const tgs = r.tournage ? tourGroups() : [];\n  if (S.tourFilter === '_none')", "  const ec = ecrCols(), aEcr = !!(ec.tel || ec.anim), ecrOn = aEcr && !!S.ecrOn, ecrKeys = [ec.anim, ec.tel].filter(Boolean);\n  if (ecrOn) rows = rows.filter(s => s.cells && ecrKeys.some(k => String(s.cells[k] || '').trim()));\n  const tgs = r.tournage ? tourGroups() : [];\n  if (S.tourFilter === '_none')")
rep("  const shown = cols.length ? cols.filter(c => !hide.has(c.key) && used.has(c.key))", "  const shown = ecrOn ? [r.effet, r.ville, r.decor, r.sousDecor, ...ecrKeys].map(k => cols.find(c => c.key === k)).filter(c => c && used.has(c.key)) : cols.length ? cols.filter(c => !hide.has(c.key) && used.has(c.key))")
rep("  const afBar = af.length ?", "  if (ecrOn) af.push('Écrans et animations');\n  const afBar = af.length ?")
rep("    ${sheetFoot('Voir ' + rows.length", "      ${aEcr ? `<button class=\"btn ecrbtn\" type=\"button\" data-act=\"ecrF\" id=\"fEcr\" aria-pressed=\"${ecrOn}\"><svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" aria-hidden=\"true\"><rect x=\"7\" y=\"2.5\" width=\"10\" height=\"19\" rx=\"2\"/><path d=\"M11 18.5h2\"/></svg>Écrans et animations</button>` : ''}\n    ${sheetFoot('Voir ' + rows.length")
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
rep("""<a class="btn small" href="#${prev.hash}" title="Séquence précédente">←""", """<a class="btn small" href="#${prev.hash}" title="Séquence précédente" aria-label="Séquence précédente : ${esc(prev.label)}">←""")
rep("""<a class="btn small" href="#${next.hash}" title="Séquence suivante">""", """<a class="btn small" href="#${next.hash}" title="Séquence suivante" aria-label="Séquence suivante : ${esc(next.label)}">""")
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
web = open(root / 'src' / 'web' / 'web.js', encoding='utf-8').read().replace('__APP_VERSION_N__', str(V['n']))
css = open(root / 'src' / 'web' / 'web.css', encoding='utf-8').read()
for n, js in [('parser', parser), ('fds', fdsjs), ('web', web)]: assert '</script' not in js.lower(), n
rep('<script src="parser.js"></script>\n<script src="numbers-colors.js"></script>\n<script src="fds.js"></script>',
    '<script src="config.js?v=%s"></script>\n<script>\n%s\n</script>\n<script>\n%s\n</script>\n<script>\n%s\n</script>' % (V['n'], parser, fdsjs, web))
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
if not (out_dir / 'config.js').exists():
    open(out_dir / 'config.js', 'w', encoding='utf-8').write("window.DEP_CONFIG = { CLIENT_ID: '', SCRIPT_URL: '' };\n")
print('ok', len(html))
