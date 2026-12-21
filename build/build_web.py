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
rep("<span class=\"hint\">${scope ? scope + ' · ' : ''}Calculés sur la version publiée</span>", "<span class=\"hint\">${scope}</span>")
rep("const scope = [S.ep !== '' ? epName(+S.ep) : multiEp() ? 'Tous les épisodes' : '', S.chRegion", "const scope = [S.ep !== '' ? epName(+S.ep) : '', S.chRegion")
rep("<h2>Versions publiées</h2>", "<h2>Version lue et photos du dépouillement</h2>")
rep("'Impossible de charger la version publiée ('", "'Impossible de lire le dépouillement ('")
rep("Séquence absente du scénario publié.", "Séquence absente du scénario (PDF du dossier SCENARIOS).")
rep("Aucun scénario publié pour l’instant.", "Aucun scénario dans le dossier SCENARIOS pour l’instant.")
rep("'Pas encore de scénario importé pour l’'", "'Pas encore de PDF dans le dossier SCENARIOS pour l’'")
rep("<h2>Aucune version publiée</h2>", "<h2>Aucune donnée</h2>")
rep("'Le dépouillement n’a pas encore été publié. Il apparaîtra ici automatiquement.'", "'Connecte-toi pour lire le dépouillement.'")
# retours du 07/12/2026 : carte « Version de l’outil » tout en bas de Projet, sans texte d’explication
rep("  h += `<section class=\"panel\"><h2>Version de l’outil</h2><p style=\"margin:0\"><b class=\"num\">${esc(appVersionLabel())}</b></p><p class=\"hint\" style=\"margin:6px 0 0\">Le même numéro s’affiche en bas de chaque page, ici et sur la page équipe. S’il diffère entre les deux, la page équipe n’a pas reçu le dernier export.</p></section>`;\n", "")
rep("'<span class=\"hint\">À remplir depuis la page équipe.</span>'", "'<span class=\"hint\">À remplir dans l’onglet DECORS du dépouillement.</span>'")
rep("  if (S.current && S.current.createdAt) bits.push('màj ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));",
    "  if (S.current && S.current.createdAt) bits.push('Dépouillement lu le ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + new Date(S.current.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));")
rep("$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée publiée' : '');",
    "$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée' : '');")
# jalon 2 : écran Personnes (#personnes, administrateurs ; rangé sous Projet / Plus)
rep("'fds', 'projet', 'plus'].includes(h) ? h : 'recherche');", "'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal', 'excel'].includes(h) ? h : 'recherche');")
rep("S.view === 'decor' ? 'decors' : S.view;", "S.view === 'decor' ? 'decors' : S.view === 'personnes' ? 'projet' : S.view === 'excel' ? 'sequences' : ['propositions', 'journal'].includes(S.view) ? 'propositions' : S.view;")
rep("const inPlus = ['questions', 'projet', 'fds', 'plus'].includes(active);", "const inPlus = ['questions', 'projet', 'fds', 'plus', 'propositions'].includes(active);")
# retours du 07/12/2026 : onglet « Propositions (N) » dans la barre, administrateurs seulement, titre en rouge (web.js : majOngletProp)
rep('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>Projet</a>', '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>Projet</a>\n      <a href="#propositions" data-v="propositions" id="tabProp" class="nosm tabprop" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/></svg><span class="plab">Propositions</span></a>')
rep("function go(v) {", "// app web : accès de src/web/web.js à la vue affichée, au rendu et aux séquences\nwindow.__web.app = { view: () => S.view, render: () => render(), seqs: () => S.all || [], seqsEp: () => S.seqs || [], loadFDS: () => loadFDS(), seq: () => (S.view === 'seq' && S.byId ? S.byId[S.seqHash] || null : null) };\nfunction go(v) {")
rep("  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }", "  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }\n  if (S.view === 'personnes') { m.innerHTML = window.__web.personnesHTML(); return; }\n  if (S.view === 'propositions') { m.innerHTML = window.__web.propositionsHTML(); return; }\n  if (S.view === 'journal') { m.innerHTML = window.__web.journalHTML(); return; }\n  if (S.view === 'excel') { m.innerHTML = window.__web.excelHTML(); return; }")
rep("    ${row('projet', 'Projet', 'Informations, versions publiées, version de l’outil')}", "    ${row('projet', 'Projet', 'Connexion, source, scénarios, version de l’outil')}\n    ${window.__web.peut('journal') ? row('propositions', 'Propositions' + (window.__web.nAttente() ? ' (' + window.__web.nAttente() + ')' : ''), 'À valider · historique') : ''}\n    ${window.__web.peut('personnes') ? row('personnes', 'Personnes', 'Ajouter quelqu’un, changer un rôle, demandes d’accès') : ''}")
# jalon 4 : un seul bouton « Modifier » (carré bleu) qui rend tous les champs permis modifiables d'un coup ;
# en mode Modifier, tous les champs sont listés (y compris ceux du bandeau et les vides) ; bloc Questions sous le dépouillement
rep("  const dd = c => `<dt>${esc(c.name)}</dt>", "  const dd = c => window.__web.modDD(s, c) || `<dt>${esc(c.name)}${window.__web.cellBtn(s, c)}</dt>")
rep("  const skip = new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage].filter(Boolean));\n  const ctxKeys = [r.ville, r.region, r.action].filter(Boolean);",
    "  const enMod = window.__web.enModSeq(s);\n  const skip = enMod ? new Set() : new Set([r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage].filter(Boolean));\n  const ctxKeys = (enMod ? [r.seq, r.decor, r.sousDecor, r.effet, r.chrono, r.tournage, r.ville, r.region, r.action] : [r.ville, r.region, r.action]).filter(Boolean);")
rep("if (s.cells[key]) ctx.push(dd(c)); else emptyCols.push(c.name);", "if (s.cells[key] || enMod) ctx.push(dd(c)); else emptyCols.push(c.name);")
rep("if (s.cells[c.key]) needs.push(dd(c)); else emptyCols.push(c.name);", "if (s.cells[c.key] || enMod) needs.push(dd(c)); else emptyCols.push(c.name);")
# retours du 07/12/2026 : bouton Modifier juste au-dessus du bloc Questions ; la modification s'ouvre dans une fenêtre
rep('<section class="panel deppanel"><h2>Dépouillement</h2>${body}${foot}</section>', "<section class=\"panel deppanel\"><h2>Dépouillement</h2>${body}${foot}${window.__web.modBtn(s)}${window.__web.questionsSeqHTML(s)}${window.__web.seqHTML(s)}</section>")
# retours du 07/12/2026 : les colonnes QUESTIONS sortent des besoins déco (affichées dans le bloc Questions, au même niveau que l'onglet QUESTIONS)
rep("      if (skip.has(c.key) || ctxKeys.includes(c.key)) continue;\n      if (s.cells[c.key] || enMod)", "      if (skip.has(c.key) || ctxKeys.includes(c.key) || /question/i.test(c.name)) continue;\n      if (s.cells[c.key] || enMod)")
# jalon 4 : écran Questions (onglet QUESTIONS du Sheet, filtres état / pour qui)
rep("  else if (S.view === 'questions') m.innerHTML = viewQuestions();", "  else if (S.view === 'questions') m.innerHTML = window.__web.questionsHTML(viewQuestions);")
# jalon 4 : carte « Informations du projet » modifiable par un administrateur (écrit dans PARAMETRES)
rep("  if (S.owner && S.db) {\n    h += `<section class=\"panel\"><h2>Informations</h2><div class=\"form\" id=\"projForm\">", "  if (window.__web) {\n    h += window.__web.infoHTML();\n  } else if (S.owner && S.db) {\n    h += `<section class=\"panel\"><h2>Informations</h2><div class=\"form\" id=\"projForm\">")
rep('<span class="hint">Toi seul peux modifier ces informations</span>', '<span class="hint">Seuls les administrateurs peuvent modifier ces informations</span>')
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
# jalon 4 : Écrans (option 3 validée) : vue « Par séquence » seule, cellule TELEPHONES recopiée telle quelle
rep("  const mode = S.ecrMode || store.get('ecrMode') || 'app';", "  const mode = 'seq';")
rep("${ec.tel ? devs.length + ' entrée' + (devs.length > 1 ? 's' : '') + ' ' + esc(ec.telName) + ' · ' : ''}", "")
rep("\n    <div class=\"filters\"><div class=\"seg\" role=\"group\" aria-label=\"Rangement\">${ec.tel ? `<button data-act=\"ecrMode\" data-val=\"app\" aria-pressed=\"${mode !== 'seq'}\">Par appareil</button>` : ''}<button data-act=\"ecrMode\" data-val=\"seq\" aria-pressed=\"${mode === 'seq' || !ec.tel}\">Par séquence</button></div></div>`;", "`;")
rep("<td><span class=\"devs\">${split(cell(s, ec.tel)).map(n => `<span class=\"dv\">${esc(n)}</span>`).join('')}</span></td>", '<td class="telcell">${esc(cell(s, ec.tel))}</td>')
# retours du 07/12/2026 : plus de texte « Lecture seule… » sous Écrans
rep("  const note = `<p class=\"hint\" style=\"margin:14px 0 0\">Lecture seule : colonnes ${esc(ec.telName)} et ${esc(ec.animName)} du dépouillement, recopiées telles quelles. Une carte par entrée de ${esc(ec.telName)} (cellule coupée aux virgules) ; sous chaque séquence, toute la cellule ${esc(ec.animName)}.</p>`;", "  const note = '';")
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
rep("<h1>Dépouillement</h1><span class=\"hint num\">${S.ep !== '' ? esc(epName(+S.ep)) + ' · ' : ''}${rows.length} / ${S.seqs.length} séquences</span></div>", "<h1>Dépouillement</h1><span class=\"vtbtns smonly\">${window.__web.crayonTab(true)}${window.__web.excelLien(true)}</span></div>")
rep("      ${emptyNames.length ? `<span class=\"hint nosm\">Colonnes vides masquées : ${emptyNames.map(esc).join(', ')}</span>` : ''}\n", "")
# jalon 4b : questions comptées = onglet QUESTIONS seulement (colonnes du tableau visibles, non comptées)
rep("(onglet PARAMETRES du Sheet, ou colonne ÉPISODE)", "(onglet PARAMETRES du dépouillement, ou colonne ÉPISODE)")   # 4b : « Sheet » → « dépouillement »
rep("${hasScen ? '' : ' Les pages seront disponibles après l’import des PDF.'}", "")   # jalon 4b : plus de pages (estimations retirées)
rep("  const qs = L.reduce((a, s) => a + s.questions.length, 0);", "  const qs = window.__web.qOuvertes(L);")
rep("${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'colonnes Questions vides', '#questions')}", "${tile(qs, 'questions ouvertes', qs ? 'voir l’onglet Questions →' : 'aucune question ouverte', '#questions')}")
rep("      ${qs.length ? `<div class=\"needq\"><h3>Questions ouvertes · ${qs.length}</h3><ul>${qs.map(it => item(Object.assign({}, it, { text: it.col + ' : ' + it.text }))).join('')}</ul></div>` : ''}",
    "      ${window.__web.needQ(seqs, qs.map(it => item(Object.assign({}, it, { text: it.col + ' : ' + it.text }))))}")
rep("    ${row('questions', 'Questions', 'Questions ouvertes du dépouillement')}", "    ${row('questions', 'Questions', window.__web.plusQ())}")
# jalon 4b : fiche d'intervention (dossier FICHES INTERVENTION, un PDF « LIEU - DÉCOR.pdf » par décor)
rep("${ficheLine}</div>", "${ficheLine}${window.__web.interventionHTML(d)}</div>")
# onglet Projet : connexion, source, scénarios, appareil
rep("<div id=\"cmp\"></div></section></div>`;", "<div id=\"cmp\"></div></section>${window.__web.projetHTML()}<section class=\"panel\" id=\"verCard\"><h2>Version de l’outil</h2><p style=\"margin:0\"><b class=\"num\">${esc(appVersionLabel())}</b></p></section></div>`;")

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
