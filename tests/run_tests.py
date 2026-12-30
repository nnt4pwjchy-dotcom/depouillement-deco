# Tests automatiques : à lancer avant chaque livraison.
#   python3 tests/run_tests.py
# Construit les deux pages, importe le jeu de test inventé (tests/fixtures, recréé par make_fixtures.py),
# ouvre chaque onglet sur ordinateur et sur téléphone, contrôle les chiffres clés, exporte la page équipe,
# la passe au nettoyage de Google (google_strip.py) et la rouvre. Lance ensuite les suites de l'app web : test_script.js, test_numeros.js,
# test_couleurs.js, test_reperage.js, test_version24.js, test_version25.js, test_version26.js, test_lecteurs.js, test_web.py et test_banc.py. Sortie : liste OK / ÉCHEC, code 1 si un test échoue.
import asyncio, json, os, subprocess, sys, tempfile, re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / 'tests' / 'fixtures'
OFF = ROOT / 'dist' / 'Depouillement-hors-ligne.html'
A = json.load(open(FIX / 'attendu.json', encoding='utf-8'))
V = json.load(open(ROOT / 'version.json', encoding='utf-8'))
results = []
def check(name, ok, detail=''):
    results.append((bool(ok), name, detail))
    print(('OK     ' if ok else 'ÉCHEC  ') + name + (('  · ' + str(detail)) if detail and not ok else ''))

VIEWS = ['recherche', 'sequences', 'decors', 'chiffres', 'ecrans', 'questions', 'projet']

async def views_ok(pg, label, errs):
    for v in VIEWS:
        await pg.goto(pg.url.split('#')[0] + '#' + v); await pg.wait_for_timeout(250)
        txt = await pg.inner_text('#main')
        check(f'{label} · onglet {v} s’affiche', len(txt.strip()) > 20 and not re.search(r'\bundefined\b|\bNaN\b', txt), txt[:80])

async def main():
    (ROOT / 'dist').mkdir(exist_ok=True)   # hors du dépôt : pages construites
    subprocess.run([sys.executable, str(ROOT / 'build' / 'build_team.py'), str(ROOT / 'dist' / 'team-template.html')], check=True, capture_output=True)
    subprocess.run([sys.executable, str(ROOT / 'build' / 'build_offline.py'), str(OFF)], check=True, capture_output=True)
    check('construction des deux pages', OFF.exists())
    async with async_playwright() as p:
        # PW_CHROMIUM : chemin d'un Chromium déjà installé (environnement cloud), sinon celui de Playwright
        b = await p.chromium.launch(**({'executable_path': os.environ['PW_CHROMIUM']} if os.environ.get('PW_CHROMIUM') else {}))
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(OFF.as_uri()); await pg.wait_for_timeout(700)
        await pg.click('#btnImport')
        await pg.set_input_files('#fileDep', str(FIX / 'serie-test.numbers'))
        await pg.set_input_files('#filePdf', [str(FIX / f'ep{e}.pdf') for e in (1, 2, 3)])
        await pg.fill('#impStrip', A['filigrane'].lower())
        await pg.click('#impAnalyse'); await pg.wait_for_timeout(4000)
        prev = await pg.inner_text('#impPreview')
        check('filigrane : retiré à la lecture et compté', re.search(r'Filigrane retiré : [1-9]', prev), prev[:200])
        await pg.click('#impPublish'); await pg.wait_for_timeout(1500)
        sub = await pg.inner_text('#projSub')
        check('en-tête : 3 épisodes et toutes les séquences', f"{A['episodes']} épisodes · {A['sequences']} séquences" in sub, sub)
        foot = await pg.inner_text('#appVer')
        check('numéro de version en bas de page', f"v{V['n']}" in foot, foot)
        # chaque séquence retrouve sa scène dans le PDF de son épisode
        missing, marked = [], []
        await pg.goto(pg.url.split('#')[0] + '#sequences'); await pg.wait_for_timeout(300)
        hashes = await pg.evaluate('Object.fromEntries([...document.querySelectorAll("table.dep tr[data-h]")].map(tr => [tr.querySelector("td.first").textContent.trim(), tr.dataset.h]))')
        for sid in A['scenes_pdf']:
            h = hashes.get(sid)
            if not h: missing.append(sid); continue
            await pg.goto(pg.url.split('#')[0] + '#' + h); await pg.wait_for_timeout(150)
            if await pg.locator('.script .slugline').count() != 1: missing.append(sid)
            elif A['filigrane'] in (await pg.inner_text('.script')).upper(): marked.append(sid)
        check('lecture PDF : chaque séquence a sa scène (formats d’en-tête variés)', not missing, missing)
        check('filigrane : absent du scénario affiché', not marked, marked)
        await views_ok(pg, 'ordinateur', errs)
        # Décors : nombres, filtre par nom, modes
        await pg.goto(pg.url.split('#')[0] + '#decors'); await pg.wait_for_timeout(300)
        hint = await pg.inner_text('.view-title .hint')
        check('Décors : nombre de lieux et de décors', f"{A['lieux']} lieux" in hint.lower() and f"{A['decors']} décors" in hint.lower(), hint)
        await pg.fill('#decQ', 'garage'); await pg.wait_for_timeout(450)
        n = await pg.evaluate('document.querySelectorAll("details.drow2").length')
        check('Décors : filtre par nom (garage → 1 décor) et le champ garde le focus', n == 1 and await pg.evaluate('document.activeElement.id') == 'decQ', n)
        await pg.fill('#decQ', ''); await pg.wait_for_timeout(450)
        for m in ['liste', 'ep', 'ville']:
            await pg.click(f'[data-act=decMode][data-val={m}]'); await pg.wait_for_timeout(200)
            check(f'Décors : mode {m}', len((await pg.inner_text('#main')).strip()) > 50)
        # fiche décor et navigation dans l'ordre de la liste
        await pg.click('details.drow2 >> nth=0 >> summary'); await pg.click('details.drow2 >> nth=0 >> .dbody a[href^="#decor-"]'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('Fiche décor : bandeau, séquences et besoins', 'BESOINS DÉCO' in t.upper() and await pg.locator('.dsrow').count() > 0)
        check('Fiche décor : décor suivant', await pg.locator('.dnav a').count() >= 1)
        # page séquence
        await pg.goto(pg.url.split('#')[0] + '#seq-2'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('Page séquence : volets contexte et besoins, scène du PDF', 'BESOINS DÉCO' in t.upper() and 'GARAGE' in t and await pg.locator('.script .slugline').count() == 1)
        # v4.1 : INT/EXT et JOUR/NUIT tels qu'écrits dans le dépouillement, écart avec le scénario signalé
        base = pg.url.split('#')[0]
        async def seqmeta(sid):
            await pg.goto(base + '#' + hashes[sid]); await pg.wait_for_timeout(250)
            return await pg.inner_text('.sband .bmeta'), (await pg.inner_text('.ecartbox') if await pg.locator('.ecartbox').count() else '')
        m, box = await seqmeta('202')
        check('v4.1 · séq. 202 : effet du dépouillement affiché (EXT · NUIT), pas celui du scénario', 'EXT · NUIT' in m and 'INT' not in m, m)
        check('v4.1 · séq. 202 : alerte d’écart INT/EXT avec le scénario', 'INT/EXT' in box and 'EXT' in box and 'INT' in box, box)
        m, box = await seqmeta('302')
        check('v4.1 · séq. 302 : JOUR du dépouillement affiché, alerte JOUR/NUIT', 'INT · JOUR' in m and 'JOUR/NUIT' in box and 'NUIT' in box, (m, box))
        m, box = await seqmeta(A['effet_vide'])
        check('v4.1 · séq. 204 (EFFET vide) : valeur du scénario marquée « scénario », sans alerte', 'INT · JOUR (scénario)' in m and not box, (m, box))
        m, box = await seqmeta('2')
        check('v4.1 · séq. 2 : pas d’alerte quand dépouillement et scénario concordent', not box and 'INT · JOUR' in m, (m, box))
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        n = await pg.locator('table.dep .ecart').count()
        check('v4.1 · tableau : pastille d’écart sur les 2 séquences concernées', n == len(A['ecarts']), n)
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        labs = await pg.evaluate('[...document.querySelectorAll(".ecartpanel .seqlink")].map(a => a.textContent.trim())')
        txt = await pg.inner_text('.ecartpanel') if labs else ''
        check('v4.1 · Chiffres : panneau des écarts avec le scénario (202, 302)', sorted(labs) == sorted(A['ecarts']) and all(v in txt for v in A['ecarts'].values()), (labs, txt[:200]))
        await seqmeta('202'); await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        band, rows = await pg.inner_text('.dband'), await pg.inner_text('.dseqs')
        check('v4.1 · fiche décor PARKING : INT/EXT tel qu’écrit (EXT) et écart signalé', 'EXT 1' in band and 'écart' in band.lower() and 'EXT / NUIT' in rows and await pg.locator('.dseqs .ecart').count() == 1, (band, rows[:120]))
        # v4.1 : durées et personnages tirés du PDF marqués « estimé »
        m, _ = await seqmeta('2')
        check('v4.1 · page séquence : durée « (estimé) »', re.search(r'Durée [^·]*p\. \(estimé\)', m), m)
        check('v4.1 · page séquence : personnages « (estimé) »', 'Personnages (estimé)' in await pg.inner_text('.sband .chars'))
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        check('v4.1 · tableau : colonne « Pages (estimé) »', 'PAGES (ESTIMÉ)' in (await pg.inner_text('table.dep thead')).upper())
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        u = await pg.locator('[data-act=chUnit][data-val=pages]').inner_text()
        check('v4.1 · Chiffres : unité « Pages (estimé) »', u.strip().upper() == 'PAGES (ESTIMÉ)', u)
        # écrans
        await pg.goto(pg.url.split('#')[0] + '#ecrans'); await pg.wait_for_timeout(300)
        check('Écrans : une carte par entrée TELEPHONES', await pg.locator('article.ecr').count() == A['ecrans'], await pg.locator('article.ecr').count())
        await pg.click('[data-act=ecrMode][data-val=seq]'); await pg.wait_for_timeout(200)
        check('Écrans : vue par séquence', await pg.locator('table.ecrtable tbody tr').count() > 0)
        await pg.click('[data-act=ecrMode][data-val=app]')
        # recherche
        await pg.fill('#q', 'enveloppe'); await pg.wait_for_timeout(500)
        check('Recherche : « enveloppe » trouve 2 séquences', await pg.locator('#main .result').count() == 2, await pg.locator('#main .result').count())
        await pg.fill('#q', '')
        # ordinateur : les éléments réservés au téléphone restent cachés
        check('ordinateur : barre d’outils et volets du téléphone invisibles', not await pg.locator('.mtools').first.is_visible() if await pg.locator('.mtools').count() else True)
        # téléphone
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
        await views_ok(pg, 'téléphone', errs)
        base = pg.url.split('#')[0]
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        await pg.click('.mtools [data-val=table]'); await pg.wait_for_timeout(200)
        check('téléphone : le bouton Filtres ouvre le volet', await pg.locator('.fsheet.open').is_visible())
        await pg.select_option('#fVille', index=1); await pg.wait_for_timeout(200)
        foot = await pg.inner_text('.fsheet.open .sfoot')
        check('téléphone : le volet reste ouvert et compte les séquences', 'VOIR' in foot.upper() and await pg.locator('.fsheet.open').count() == 1, foot)
        await pg.click('.fsheet.open .sfoot .btn'); await pg.wait_for_timeout(200)
        check('téléphone : filtre actif signalé sur le bouton', '· 1' in await pg.inner_text('.mtools .btn >> nth=0'))
        await pg.click('.activef [data-act=clearFilters]'); await pg.wait_for_timeout(200)
        await pg.goto(base + '#' + hashes['2']); await pg.wait_for_timeout(300)
        check('téléphone : barre précédent / suivant sur la page séquence', await pg.locator('.seqbar').is_visible())
        await pg.click('[data-act=seqTab][data-val=scn]'); await pg.wait_for_timeout(200)
        check('téléphone : onglet Scénario', await pg.locator('.scriptpanel').is_visible() and not await pg.locator('.deppanel').is_visible())
        await pg.click('[data-act=seqTab][data-val=dep]'); await pg.wait_for_timeout(200)
        await pg.click('.sband .bdec a'); await pg.wait_for_timeout(300)
        check('téléphone : le nom du décor ouvre la fiche', pg.url.split('#')[1].startswith('decor-'))
        await pg.click('[data-act=ficheTab][data-val=need]'); await pg.wait_for_timeout(200)
        check('téléphone : onglets de la fiche décor', await pg.locator('.fbody .needs').is_visible() and not await pg.locator('.fbody .dseqs').is_visible())
        await pg.goto(base + '#recherche'); await pg.wait_for_timeout(300)
        check('téléphone : récemment ouverts', await pg.locator('.recent a').count() >= 2)
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(300)
        check('téléphone : onglet Plus (Questions, Projet)', await pg.locator('.plusrow').count() >= 3)
        check('téléphone : pas de bulle de remarques hors page Google', await pg.locator('#rmBtn').count() == 0)
        # v4.1 : Sauvegarder dans ce navigateur, Restaurer dans un autre (stockage vide)
        tmpb = Path(tempfile.mkdtemp())
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(500)
        nver = await pg.locator('.ver').count()
        async with pg.expect_download() as d: await pg.click('[data-act=backup]')
        dl = await d.value; await dl.save_as(str(tmpb / 'sauvegarde.json'))
        bk = json.load(open(tmpb / 'sauvegarde.json', encoding='utf-8'))
        nv = len([k for k in bk.get('docs', {}) if k.startswith('versions/')])
        check('v4.1 · Sauvegarder : fichier avec toutes les versions et leurs données', bk.get('format') == 'depouillement-deco-sauvegarde' and nv == nver >= 1 and all(bk['docs'][k]['assetId'] in bk['blobs'] for k in bk['docs'] if k.startswith('versions/')) and dl.suggested_filename.startswith('Depouillement-sauvegarde-'), (nv, nver, dl.suggested_filename))
        check('v4.1 · Sauvegarder : pas de code d’accès équipe dans le fichier', 'codetest123' not in open(tmpb / 'sauvegarde.json', encoding='utf-8').read() and 'teamcode' not in json.dumps(bk.get('docs')))
        check('v4.1 · Sauvegarder : date de la dernière sauvegarde affichée', 'Sauvegarde téléchargée' in await pg.inner_text('#backupMsg'))
        check('v4.1 · stockage persistant demandé (état affiché dans Projet)', 'Stockage persistant' in await pg.inner_text('#main'))
        cx2 = await b.new_context(viewport={'width': 1280, 'height': 900}); r2 = await cx2.new_page(); r2e = []
        r2.on('pageerror', lambda e: r2e.append(str(e)))
        await r2.goto(OFF.as_uri()); await r2.wait_for_timeout(700)
        check('v4.1 · autre navigateur : vide au départ, lien vers Restaurer', 'Restaurer' in await r2.inner_text('#main') and 'séquence' not in await r2.inner_text('#projSub'))
        await r2.goto(OFF.as_uri() + '#projet'); await r2.wait_for_timeout(400)
        (tmpb / 'pas-une-sauvegarde.json').write_text('{"a": 1}', encoding='utf-8')
        await r2.set_input_files('#restoreFile', str(tmpb / 'pas-une-sauvegarde.json')); await r2.wait_for_timeout(300)
        check('v4.1 · Restaurer : fichier étranger refusé avec un message', 'pas une sauvegarde' in await r2.inner_text('#restInfo') and await r2.locator('[data-act=restoreGo]').count() == 0)
        await r2.set_input_files('#restoreFile', str(tmpb / 'sauvegarde.json')); await r2.wait_for_timeout(300)
        info = await r2.inner_text('#restInfo')
        check('v4.1 · Restaurer : résumé avant confirmation', f"{nver} version" in info and f"{A['sequences']} séquences" in info, info)
        await r2.click('[data-act=restoreGo]'); await r2.wait_for_timeout(2000)
        sub2 = await r2.inner_text('#projSub')
        check('v4.1 · Restaurer : les données reviennent dans l’autre navigateur', f"{A['episodes']} épisodes · {A['sequences']} séquences" in sub2, sub2)
        await r2.goto(OFF.as_uri() + '#projet'); await r2.wait_for_timeout(500)
        check('v4.1 · Restaurer : toutes les versions présentes', await r2.locator('.ver').count() == nver)
        h202 = hashes['202']
        await r2.goto(OFF.as_uri() + '#' + h202); await r2.wait_for_timeout(400)
        check('v4.1 · Restaurer : séquence 202 identique, écart toujours signalé', await r2.locator('.ecartbox').count() == 1 and await r2.locator('.script .slugline').count() == 1)
        await r2.goto(OFF.as_uri() + '#projet'); await r2.wait_for_timeout(400)
        await r2.set_input_files('#restoreFile', str(tmpb / 'sauvegarde.json')); await r2.wait_for_timeout(300)
        await r2.click('[data-act=restoreGo]'); await r2.wait_for_timeout(2000)
        await r2.goto(OFF.as_uri() + '#projet'); await r2.wait_for_timeout(500)
        t2 = await r2.inner_text('#restInfo')
        check('v4.1 · Restaurer deux fois : rien en double, rien d’effacé', '0 version ajoutée' in t2 and await r2.locator('.ver').count() == nver, (t2, await r2.locator('.ver').count(), nver))
        check('v4.1 · Restaurer : aucune erreur JavaScript', not r2e, r2e[:2])
        await cx2.close()
        # export de la page équipe, nettoyage Google, ouverture
        await pg.set_viewport_size({'width': 1280, 'height': 900})
        await pg.goto(pg.url.split('#')[0] + '#projet'); await pg.wait_for_timeout(600)
        tmp = Path(tempfile.mkdtemp())
        await pg.fill('#teamCode', 'codetest123')
        async with pg.expect_download() as d: await pg.click('[data-act=exportTeam]')
        await (await d.value).save_as(str(tmp / 'equipe.html'))
        subprocess.run([sys.executable, '-I', str(ROOT / 'tests' / 'google_strip.py'), str(tmp / 'equipe.html'), str(tmp / 'equipe-g.html')], check=True)
        for f in ['equipe.html', 'equipe-g.html']:
            q = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page(); qe = []
            q.on('pageerror', lambda e: qe.append(str(e)))
            await q.goto((tmp / f).as_uri()); await q.wait_for_timeout(800)
            await q.fill('input[type=password]', 'codetest123'); await q.keyboard.press('Enter'); await q.wait_for_timeout(2500)
            await views_ok(q, 'page équipe ' + ('après nettoyage Google' if '-g' in f else 'brute'), qe)
            check(f'page équipe {f} : même numéro de version', f"v{V['n']}" in await q.inner_text('#appVer'))
            check(f'page équipe {f} : aucune erreur JavaScript', not qe, qe[:2])
        # bulle de remarques avec un script Google simulé
        mock = '''(() => { window.__rem = []; function R(h) { this.h = h || {}; }
          R.prototype.withSuccessHandler = function (f) { return new R(Object.assign({}, this.h, { ok: f })); };
          R.prototype.withFailureHandler = function (f) { return new R(Object.assign({}, this.h, { ko: f })); };
          const api = { getVersion: async () => ({ updated: 'v1', url: 'x' }), getDecors: async () => ({}), listFDS: async () => ({ files: [], parsed: {} }),
            addRemark: async (t, a, b, c) => { if (!t) throw new Error('jeton'); window.__rem.push([a, b, c]); return { ok: true }; } };
          Object.keys(api).forEach(n => { R.prototype[n] = function (...x) { const h = this.h; api[n](...x).then(r => h.ok && h.ok(r), e => h.ko && h.ko(e)); }; });
          window.__DEP_SERVED_VERSION = 'v1'; window.google = { script: { run: new R({}) } }; })();'''
        for vw, lab in [({'width': 1280, 'height': 900}, 'ordinateur'), ({'width': 390, 'height': 844}, 'téléphone')]:
            cx = await b.new_context(viewport=vw); await cx.add_init_script(mock)
            q = await cx.new_page(); qe = []; q.on('pageerror', lambda e: qe.append(str(e)))
            await q.goto((tmp / 'equipe-g.html').as_uri()); await q.wait_for_timeout(800)
            await q.fill('input[type=password]', 'codetest123'); await q.keyboard.press('Enter'); await q.wait_for_timeout(2500)
            await q.goto((tmp / 'equipe-g.html').as_uri() + '#' + hashes['2']); await q.wait_for_timeout(800)
            check(f'bulle ({lab}) : visible sur la page Google', await q.locator('#rmBtn').is_visible())
            await q.click('#rmBtn'); await q.wait_for_timeout(200)
            check(f'bulle ({lab}) : « Concerne » pré-rempli avec la séquence', await q.input_value('#rmAbout') == 'séq. 2', await q.input_value('#rmAbout'))
            await q.fill('#rmMsg', 'Les pistolets sont des Kalachnikov.'); await q.fill('#rmName', 'Thierry'); await q.click('#rmSend'); await q.wait_for_timeout(600)
            rem = await q.evaluate('window.__rem')
            check(f'bulle ({lab}) : message transmis au script', rem == [['Thierry', 'séq. 2', 'Les pistolets sont des Kalachnikov.']], rem)
            if lab == 'ordinateur':
                await q.fill('#rmAbout', '412'); await q.fill('#rmMsg', 'Autre.'); await q.click('#rmSend'); await q.wait_for_timeout(600)
                rem = await q.evaluate('window.__rem')
                check('bulle : prénom mémorisé et numéro tapé à la main', rem[-1] == ['Thierry', 'séq. 412', 'Autre.'] and await q.locator('#rmWho').is_visible(), rem[-1])
            check(f'bulle ({lab}) : aucune erreur JavaScript', not qe, qe[:2])
            await cx.close()
        # jalon 1 : import d'un .xlsx (même jeu de test, avec couleurs de fond), chemin Numbers > Excel > Google Sheets
        cx = await b.new_context(viewport={'width': 1280, 'height': 900}); x = await cx.new_page(); xe = []
        x.on('pageerror', lambda e: xe.append(str(e)))
        await x.goto(OFF.as_uri() + '?xlsx'); await x.wait_for_timeout(700)
        await x.click('#btnImport'); await x.set_input_files('#fileDep', str(FIX / 'serie-test.xlsx'))
        await x.click('#impAnalyse'); await x.wait_for_timeout(2500)
        prev = await x.inner_text('#impPreview')
        check('.xlsx : 13 lignes, 18 colonnes, couleurs reprises', '13 lignes, 18 colonnes, couleurs reprises' in prev, prev[:200])
        await x.click('#impPublish'); await x.wait_for_timeout(1200)
        check('.xlsx : 3 épisodes, 13 séquences', f"{A['episodes']} épisodes · {A['sequences']} séquences" in await x.inner_text('#projSub'))
        xb = x.url.split('#')[0]
        await x.goto(xb + '#sequences'); await x.wait_for_timeout(300)
        xh = await x.evaluate('Object.fromEntries([...document.querySelectorAll("table.dep tr[data-h]")].map(tr => [tr.querySelector("td.first").textContent.trim(), tr.dataset.h]))')
        check('.xlsx : mêmes séquences, même ordre que le .numbers', list(xh) == list(hashes), list(xh))
        await x.goto(xb + '#' + xh['1']); await x.wait_for_timeout(250)
        check('.xlsx : couleur de la cellule DECOR reprise', await x.evaluate("getComputedStyle(document.querySelector('.sband .seqnum')).backgroundColor") == 'rgb(244, 204, 204)')
        await x.goto(xb + '#decors'); await x.wait_for_timeout(300)
        hint = await x.inner_text('.view-title .hint')
        check('.xlsx : nombre de lieux et de décors', f"{A['lieux']} lieux" in hint.lower() and f"{A['decors']} décors" in hint.lower(), hint)
        await x.goto(xb + '#' + xh['2']); await x.wait_for_timeout(250)
        check('.xlsx : texte des cellules tel qu’écrit', 'Quel modèle de téléphone ?' in await x.inner_text('#main'))
        check('.xlsx : aucune erreur JavaScript', not xe, xe[:2])
        await cx.close()
        check('aucune erreur JavaScript (ordinateur et téléphone)', not errs, errs[:3])
        await b.close()
    # jalon 1 : script Google (services simulés) et app web (Sheet simulé, comparée à la v4)
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_script.js')], capture_output=True, text=True)
    check('script Google (tests/test_script.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 19 : tout remplacer, renuméroter, annuler (vrai script dans un faux Google)
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_numeros.js')], capture_output=True, text=True)
    check('remplacement et numéros (tests/test_numeros.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 20 : les couleurs d'un tableau, lues dans le fichier, écrites puis annulées (vrai script dans un faux Google)
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_couleurs.js')], capture_output=True, text=True)
    check('couleurs d’un tableau (tests/test_couleurs.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 23 : notes de repérage, dossiers réglables, tableau de consultation
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_reperage.js')], capture_output=True, text=True)
    check('repérage, dossiers et consultation (tests/test_reperage.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 24 : réponses aux questions du tableau, import pendant un travail dans le Sheet, consultation en échec
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_version24.js')], capture_output=True, text=True)
    check('questions, import et consultation (tests/test_version24.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 25 : mails, chef déco, notifications
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_version25.js')], capture_output=True, text=True)
    check('mails et notifications (tests/test_version25.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_version26.js')], capture_output=True, text=True)
    check('suivi des notifications (tests/test_version26.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # version 18 : lecteurs de PDF et de tableaux
    r = subprocess.run(['node', str(ROOT / 'tests' / 'test_lecteurs.js')], capture_output=True, text=True)
    check('lecteurs (tests/test_lecteurs.js) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-500:] + r.stderr[-300:])
    # test_web.py : app avec un script simulé ; test_banc.py (version 18) : app et vrai script, dans un faux Google
    # Lancées ensemble (indépendantes) : chacune a son navigateur et son serveur
    suites = (('app web', 'test_web.py', ''), ('app et script ensemble, 1re moitié', 'test_banc.py', '1/2'), ('app et script ensemble, 2e moitié', 'test_banc.py', '2/2'))
    with ThreadPoolExecutor() as ex: faits = list(ex.map(lambda x: subprocess.run([sys.executable, str(ROOT / 'tests' / x[1])] + ([x[2]] if x[2] else []), capture_output=True, text=True), suites))
    for (nom, fichier, _), r in zip(suites, faits):
        print(''.join(l + '\n' for l in r.stdout.splitlines() if l.startswith('ÉCHEC')), end='')
        check(f'{nom} (tests/{fichier}) : ' + (r.stdout.strip().splitlines() or ['?'])[-1], r.returncode == 0, r.stdout[-800:] + r.stderr[-300:])
    bad = [r for r in results if not r[0]]
    print(f"\n{len(results) - len(bad)} / {len(results)} tests réussis")
    sys.exit(1 if bad else 0)

asyncio.run(main())
