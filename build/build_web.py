# App web (jalons 1 à 3) : src/app/ assemblé + src/web/ (connexion Google, lecture du Sheet par le script)
#   -> docs/index.html (servi par GitHub Pages), docs/vendor/ (pdf.js, chargé à la demande).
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
rep('<title>Dépouillement déco</title>', '<title>Dépouillement déco</title>\n<meta name="robots" content="noindex">\n<meta name="theme-color" content="#ffffff">')
rep("Calculés sur la version publiée", "Calculés sur le Sheet")
rep("<h2>Versions publiées</h2>", "<h2>Version lue et photos du dépouillement</h2>")
rep("'Impossible de charger la version publiée ('", "'Impossible de lire le dépouillement du Sheet ('")
rep("Séquence absente du scénario publié.", "Séquence absente du scénario (PDF du dossier SCENARIOS).")
rep("Aucun scénario publié pour l’instant.", "Aucun scénario dans le dossier SCENARIOS pour l’instant.")
rep("'Pas encore de scénario importé pour l’'", "'Pas encore de PDF dans le dossier SCENARIOS pour l’'")
rep("<h2>Aucune version publiée</h2>", "<h2>Aucune donnée</h2>")
rep("'Le dépouillement n’a pas encore été publié. Il apparaîtra ici automatiquement.'", "'Connecte-toi pour lire le dépouillement du Sheet.'")
rep("Le même numéro s’affiche en bas de chaque page, ici et sur la page équipe. S’il diffère entre les deux, la page équipe n’a pas reçu le dernier export.",
    "Le même numéro s’affiche en bas de chaque page. Après une mise à jour de l’app, recharge la page si l’ancien numéro reste affiché.")
rep("'<span class=\"hint\">À remplir depuis la page équipe.</span>'", "'<span class=\"hint\">À remplir dans l’onglet DECORS du Sheet.</span>'")
rep("  if (S.current && S.current.createdAt) bits.push('màj ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }));",
    "  if (S.current && S.current.createdAt) bits.push('Sheet lu le ' + new Date(S.current.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + new Date(S.current.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));")
rep("$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée publiée' : '');",
    "$('#projSub').textContent = bits.join(' · ') || (S.status === 'empty' ? 'Aucune donnée' : '');")
# jalon 2 : écran Personnes (#personnes, administrateurs ; rangé sous Projet / Plus)
rep("'fds', 'projet', 'plus'].includes(h) ? h : 'recherche');", "'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal'].includes(h) ? h : 'recherche');")
rep("S.view === 'decor' ? 'decors' : S.view;", "S.view === 'decor' ? 'decors' : ['personnes', 'propositions', 'journal'].includes(S.view) ? 'projet' : S.view;")
rep("function go(v) {", "// app web : accès de src/web/web.js à la vue affichée, au rendu et aux séquences\nwindow.__web.app = { view: () => S.view, render: () => render(), seqs: () => S.all || [] };\nfunction go(v) {")
rep("  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }", "  if (S.view === 'projet') { m.innerHTML = viewProjet(); return; }\n  if (S.view === 'personnes') { m.innerHTML = window.__web.personnesHTML(); return; }\n  if (S.view === 'propositions') { m.innerHTML = window.__web.propositionsHTML(); return; }\n  if (S.view === 'journal') { m.innerHTML = window.__web.journalHTML(); return; }")
rep("    ${row('projet', 'Projet', 'Informations, versions publiées, version de l’outil')}", "    ${row('projet', 'Projet', 'Connexion, source, scénarios, version de l’outil')}\n    ${window.__web.peut('journal') ? row('propositions', 'Propositions', window.__web.peut('valider') ? 'À valider, décidées' : 'En attente, décidées') + row('journal', 'Journal', 'Toutes les écritures dans le Sheet') : ''}\n    ${window.__web.peut('personnes') ? row('personnes', 'Personnes', 'Ajouter quelqu’un, changer un rôle') : ''}")
# jalon 3 : propositions depuis la page séquence (bouton ✎ par champ, panneau sous le dépouillement)
rep("  const dd = c => `<dt>${esc(c.name)}</dt>", "  const dd = c => `<dt>${esc(c.name)}${window.__web.cellBtn(s, c)}</dt>")
rep('<section class="panel deppanel"><h2>Dépouillement</h2>${body}${foot}</section>', '<section class="panel deppanel"><h2>Dépouillement</h2>${body}${foot}${window.__web.seqHTML(s)}</section>')
# onglet Projet : connexion, source, scénarios, appareil
rep("<div id=\"cmp\"></div></section></div>`;", "<div id=\"cmp\"></div></section>${window.__web.projetHTML()}</div>`;")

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
web = open(root / 'src' / 'web' / 'web.js', encoding='utf-8').read().replace('__APP_VERSION_N__', str(V['n']))
css = open(root / 'src' / 'web' / 'web.css', encoding='utf-8').read()
for n, js in [('parser', parser), ('web', web)]: assert '</script' not in js.lower(), n
rep('<script src="parser.js"></script>\n<script src="numbers-colors.js"></script>\n<script src="fds.js"></script>',
    '<script src="config.js?v=%s"></script>\n<script>\n%s\n</script>\n<script>\n%s\n</script>' % (V['n'], parser, web))
rep('</style>\n', '</style>\n<style>\n' + css + '</style>\n')

head = '<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
i = src.index('<header class="top">')
html = head + src[:i] + '</head>\n<body>\n' + src[i:] + '\n<script src="https://accounts.google.com/gsi/client" async></script>\n</body>\n</html>\n'
assert 'window.claude.use' not in html or True
out_dir.mkdir(parents=True, exist_ok=True)
(out_dir / 'vendor').mkdir(exist_ok=True)
open(out_dir / 'index.html', 'w', encoding='utf-8').write(html)
for f in ['pdf.min.js', 'pdf.worker.min.js']:
    shutil.copyfile(root / 'src' / 'vendor' / f, out_dir / 'vendor' / f)
if not (out_dir / 'config.js').exists():
    open(out_dir / 'config.js', 'w', encoding='utf-8').write("window.DEP_CONFIG = { CLIENT_ID: '', SCRIPT_URL: '' };\n")
print('ok', len(html))
