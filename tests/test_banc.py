# Tests de bout en bout (version 18) : l'app construite depuis src/ et le vrai script/Code.gs, dans un faux Google (tests/banc/).
#   python3 tests/test_banc.py        (Node ; PW_CHROMIUM=/chemin/chrome si besoin)
# tests/test_web.py répond à la place du script ; ici chaque écriture passe par le script et se relit dans le faux Sheet.
# Données inventées (tests/fixtures), aucune sortie réseau.
import asyncio, io, json, os, re, subprocess, sys, tempfile, time, traceback
import openpyxl
from openpyxl.styles import PatternFill
from pathlib import Path
from playwright.async_api import async_playwright, TimeoutError as Delai

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / 'tests' / 'fixtures'
ADMIN, CONTRIB = 'admin@test.fr', 'contrib@test.fr'
ORDI = {'viewport': {'width': 1360, 'height': 900}}
TEL = {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True,
       'user_agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'}
results = []
def check(name, ok, detail=''):
    results.append((bool(ok), name, detail))
    print(('OK     ' if ok else 'ÉCHEC  ') + name + (('  · ' + str(detail)[:400]) if detail and not ok else ''))


class Banc:
    """L'app et le faux Google, servis par Node (tests/banc/serveur.js)."""
    def __init__(self, navigateur, app):
        self.navigateur, self.app, self.erreurs = navigateur, app, []

    async def demarrer(self):
        self.node = await asyncio.create_subprocess_exec('node', str(ROOT / 'tests' / 'banc' / 'serveur.js'), str(self.app),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=2 ** 24)
        self.url = (await self.node.stdout.readline()).decode().strip()

    async def google(self, code):
        """JavaScript exécuté du côté de Google : M est le monde en cours (M.onglets, M.seq('202'), M.appel(email, action, corps)…)."""
        self.node.stdin.write((json.dumps(code) + '\n').encode()); await self.node.stdin.drain()
        r = json.loads(await self.node.stdout.readline())
        if 'erreur' in r: raise RuntimeError(r['erreur'])
        return r['v']

    async def google_devient(self, code, delai=8):
        """vrai dès que l'expression l'est, sinon faux après le délai (en secondes)"""
        fin = time.time() + delai
        while time.time() < fin:
            if await self.google(code): return True
            await asyncio.sleep(.1)
        return False

    async def accueil(self, taille=ORDI):
        """première ouverture de l'app : l'écran de connexion"""
        ctx = await self.navigateur.new_context(**taille, locale='fr-FR', timezone_id='Europe/Paris', service_workers='block')
        await ctx.route(lambda u: not u.startswith(self.url), lambda r: r.fulfill(status=200, content_type='text/html', body=''))
        pg = await ctx.new_page(); pg.set_default_timeout(8000)
        pg.on('pageerror', lambda e: self.erreurs.append(str(e)))
        pg.on('console', lambda m: self.erreurs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        await pg.goto(self.url); await pg.wait_for_selector('#wlRedir')
        return pg

    async def connecter(self, pg, email):
        """retour de Google avec ce compte"""
        await pg.evaluate('j => window.__web.setJeton(j, "test")', await self.google(f'M.jeton({json.dumps(email)})'))

    async def ouvrir(self, email, taille=ORDI):
        pg = await self.accueil(taille); await self.connecter(pg, email); await self.entrer(pg)
        return pg

    async def entrer(self, pg):
        """attend que le dépouillement et les scénarios soient lus"""
        await pg.wait_for_function('() => { const W = window.__web; return W.app && W.app.seqs().length > 0 && Object.keys(W.scen).length === 3 && !W.fetching; }')


async def onglet_questions(g):
    """l'onglet Questions, masqué au départ (version 25), est affiché"""
    await g.google("(() => { const P = M.onglets.PARAMETRES; P.v.splice(P.dernR(), 0, ['ONGLET QUESTIONS', 'OUI']); })()")

async def aller(pg, h):
    await pg.evaluate('h => { location.hash = h; }', h); await pg.wait_for_timeout(250)

async def attendre(pg, sel, motif, delai=8000):
    """vrai dès que le texte affiché par sel contient le motif (majuscules ou non)"""
    try: await pg.wait_for_function("([s, m]) => { const e = document.querySelector(s); return !!e && new RegExp(m, 'i').test(e.innerText); }", arg=[sel, motif], timeout=delai)
    except Delai: return False
    return True

async def lire(pg, sel):
    """texte affiché, sur une ligne et en minuscules (le style met certains titres en capitales)"""
    return re.sub(r'\s+', ' ', await pg.inner_text(sel)).strip().lower()

async def revenir(pg):
    """l'onglet redevient visible après plus d'une minute : l'app relit le Sheet"""
    await pg.evaluate("() => { window.__web.lastFetch = 0; document.dispatchEvent(new Event('visibilitychange')); }")

def pdf(nom, fixture): return {'name': nom, 'mimeType': 'application/pdf', 'buffer': (FIX / fixture).read_bytes()}

async def deposer_pdt(pg, nom, fixture):
    """comme une personne : le bouton, puis la fenêtre du système ; la page peut se redessiner entre les deux (FDS qui arrivent)"""
    async with pg.expect_file_chooser() as choix: await pg.locator('[data-act=pdtDeposer]').first.click()
    await (await choix.value).set_files(pdf(nom, fixture))

async def appliquer_pdt(pg):
    """l'app revient d'elle-même à l'onglet Tournage : aller ailleurs avant croiserait ce retour"""
    await pg.locator('[data-act=pdtAppliquer]').first.click(); await pg.wait_for_function("() => location.hash === '#tournage'")

def classeur(nom, wb):
    f = io.BytesIO(); wb.save(f)
    return {'name': nom, 'mimeType': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'buffer': f.getvalue()}

def xlsx(nom, lignes):
    wb = openpyxl.Workbook()
    for l in lignes: wb.active.append([None if x == '' else x for x in l])
    return classeur(nom, wb)


# ---------- plan de travail et onglet Tournage ----------
async def plan_de_travail(g):
    p = await g.ouvrir(ADMIN)
    v = await lire(p, '#hVers')
    check('en-tête : un encadré par document, « V? » tant que la version n’est pas connue', re.match(r'scénario v2 pdt aucun dépouillement v\? dernière maj ', v), v)
    await aller(p, 'tournage')
    check('Tournage sans PDT : l’écran dit quoi faire', 'aucun pdt importé' in await lire(p, '#main'), await lire(p, '#main'))

    # la version n'est pas dans le nom du fichier : elle est demandée
    await deposer_pdt(p, 'PLAN strips.pdf', 'pdt-3.0.pdf'); await p.wait_for_selector('#pdtVersion')
    await p.fill('#pdtVersion', 'V 3,0'); await p.press('#pdtVersion', 'Enter'); await p.wait_for_selector('.pvers')
    check('PDT déposé : version demandée, puis relecture avant d’appliquer', await lire(p, 'h1') == 'pdt v3.0' and not await g.google('(M.onglets.PDT ? M.onglets.PDT.dernR() : 0) > 1'), await lire(p, 'h1'))
    points = p.locator('.pver'); inconnu = points.filter(has_text='12pel'); choix = await p.locator('.pver select').evaluate_all('l => l.map(s => s.value)')
    check('PDT : les numéros absents du dépouillement sont à relier, sans choix par défaut', choix == ['', '', ''], choix)
    t = await lire(p, '.pvers')
    check('PDT : ce qui manque dans le PDF est signalé', 'commence au jour 3' in t and 'jours 7 à 8 manquent' in t and 'il manque peut-être une séquence' in t and '1 séquence sans date' in t, t)
    await inconnu.locator('select').select_option(label='Autre séquence…')
    await p.keyboard.type('302 Z'); await p.keyboard.press('Enter')
    check('PDT : relier à un numéro qui n’existe pas est refusé', await inconnu.locator('.err').count() == 1)
    await inconnu.locator('input').fill('302'); await p.keyboard.press('Enter'); await p.wait_for_timeout(150)
    for n in ('307A', '307C'): await points.filter(has_text=n).locator('select').select_option('307')
    await appliquer_pdt(p)
    ok = await g.google_devient('!!M.onglets.PDT && M.onglets.PDT.dernR() === 15')
    liens = await g.google("Object.fromEntries(M.onglets.PDT.txt().slice(1).map(l => [l.find(x => /^(12pel|307A|307C|4 B)$/.test(x)), l]).filter(x => x[0]))")
    check('PDT appliqué : 14 lignes dans l’onglet PDT, avec les séquences choisies', ok and '302' in liens['12pel'] and '307' in liens['307A'] and '307' in liens['307C'], liens)
    check('en-tête : version du PDT', await attendre(p, '#hVers', r'PDT\s*V3\.0'))

    # onglet Tournage, page séquence ; la FDS passe avant le PDT
    await aller(p, 'tournage')
    await p.wait_for_function("() => /14 janv/.test(document.querySelector('table.tj').innerText) && document.querySelector('.src-b.fds')")
    jours = p.locator('table.tj tbody'); j15, j14 = await jours.filter(has_text='15 janv').inner_text(), await jours.filter(has_text='14 janv').inner_text()
    check('Tournage par jour : décor, ville et séquences du 15 janvier', re.search(r'J4', j15) and 'GRENOBLE' in j15 and 'RUE' in j15 and re.search(r'\b3\b', j15), j15)
    check('Tournage par jour : la FDS remplace le PDT (201 et 4 B passent au 14 janvier)', re.search(r'\b201\b', j14) and '4 B' in j14 and 'FDS' in j14 and '201' not in j15, (j14, j15))
    await aller(p, 'tournage-decor'); garage = await p.locator('table.tj tr', has_text='GARAGE').inner_text()
    check('Tournage par décor : premier jour du GARAGE', '14 janv' in garage and 'GRENOBLE' in garage, garage)
    await aller(p, 'seq-3'); t = await lire(p, '.deppanel .ctxf')
    check('page séquence : ville de tournage, jour et source', 'grenoble · ven. 15 janv. · j4 pdt' in t, t)
    cadre = """(() => { const e = document.querySelector('.tourb'), c = getComputedStyle(e), b = getComputedStyle(e.querySelector('.src-b')); return [e.innerText.replace(/\\s+/g, ' '), c.borderTopStyle, c.borderTopColor === getComputedStyle(e.querySelector('b')).color, b.borderTopWidth]; })()"""
    v = await p.evaluate(cadre)
    check('page séquence : toute la ligne Tournage est dans un encadré bleu, comme l’étiquette PDT', v == ['GRENOBLE · ven. 15 janv. · J4 PDT', 'dashed', True, '0px'], v)
    await aller(p, 'seq-201'); t = await lire(p, '.deppanel .ctxf')
    check('page séquence : date de la FDS, et ce que le PDT prévoyait', 'jeu. 14 janv.' in t and 'fds' in t and re.search(r'le pdt v3\.0 la prévoyait ven\. 15 janv\.(?!\.)', t), t)
    check('page séquence : trait plein quand la FDS confirme le jour', await p.evaluate("getComputedStyle(document.querySelector('.tourb')).borderTopStyle") == 'solid')

    # nouveau PDT : ce qui a bougé, puis il remplace le précédent
    await g.google('M.avancer(120000)'); await aller(p, 'tournage')
    await deposer_pdt(p, 'PDT 3.1 Strips.pdf', 'pdt-3.1.pdf'); await p.wait_for_selector('table.tb')
    bouge = await p.locator('table.tb tbody tr').all_inner_texts(); appart = [l for l in bouge if 'APPARTEMENT LEA' in l and '18 janv' in l]
    check('nouveau PDT : dates d’avant et d’après', len(appart) == 1 and '20 janv' in appart[0], bouge)
    check('nouveau PDT : les liens choisis pour le précédent sont repris', await p.locator('.pver select:visible').count() == 0 and '3 numéros reliés comme dans le pdt v3.0' in await lire(p, '#main'), await lire(p, '#main'))
    await p.click('[data-act=pdtGarder]'); await p.wait_for_timeout(300); await aller(p, 'tournage')
    check('nouveau PDT mis de côté : le précédent reste, plus d’annonce', await p.locator('.tavis').count() == 0 and await attendre(p, '#hVers', r'PDT\s*V3\.0', 1000), await lire(p, '#main'))
    await deposer_pdt(p, 'PDT 3.1 Strips.pdf', 'pdt-3.1.pdf'); await p.wait_for_selector('table.tb'); await appliquer_pdt(p)
    check('nouveau PDT appliqué : version et dates à jour', await attendre(p, '#hVers', r'PDT\s*V3\.1') and await g.google("M.onglets.PDT.txt().some(l => l.includes('20/01/2027'))"))

    c = await g.ouvrir(CONTRIB, TEL); await aller(c, 'tournage'); await c.wait_for_selector('table.tj')
    check('Tournage d’un contributeur : il consulte, sans déposer', await c.locator('#pdtFile').count() == 0 and '20 janv' in await lire(c, '#main'))
    await aller(c, 'seq-3'); lignes = (await c.locator('.tourb').inner_text()).split('\n')
    check('page séquence au téléphone : la ville, puis la date dessous', lignes[0] == 'GRENOBLE' and re.fullmatch(r'[a-z]+\. \d+ janv\. · J\d+ PDT', lignes[1]) and len(lignes) == 2, lignes)


# ---------- proposition d'un contributeur, validation, annulation ----------
async def propositions(g):
    c = await g.ouvrir(CONTRIB, TEL); await aller(c, 'seq-202')
    await c.locator('[data-act=webModOn]:visible').first.click(); await c.fill('#webModal textarea[aria-label=ACCESSOIRES]', 'Thermos, carte routière.'); await c.click('#modSend')
    ok = await g.google_devient('!!M.onglets.SOUMISSIONS && M.onglets.SOUMISSIONS.objets().length === 1')
    check('contributeur : une proposition part, le Sheet ne change pas', ok and await g.google("M.seq('202').ACCESSOIRES") == 'Thermos.')
    p = await g.ouvrir(ADMIN)
    check('administrateur : l’onglet des propositions apparaît', await p.locator('#tabProp').is_visible() and '1 proposition à valider' in await lire(p, '#tabProp'), await lire(p, '#tabs'))
    await aller(p, 'propositions'); await p.wait_for_selector('.pcard')
    rangs = ('.pcol', '.pinfo', '.pavant', '.pdecor', '.pqui'); t = [await lire(p, '.pcard ' + x) for x in rangs]
    h = [await p.locator('.pcard ' + x).evaluate('e => [e.getBoundingClientRect().top, parseFloat(getComputedStyle(e).fontSize)]') for x in rangs]
    check('à valider : la colonne, l’information, l’avant, le décor, puis la personne et la séquence', t[:3] == ['accessoires', 'thermos, carte routière.', 'avant : thermos.'] and t[3] and re.match(r'cleo · séq\. 202 · ', t[4]) and [x[0] for x in h] == sorted(x[0] for x in h), t)
    check('à valider : l’information est ce qu’il y a de plus gros', all(h[1][1] > x[1] for k, x in enumerate(h) if k != 1), h)
    check('à valider : trois boutons, ni commentaire ni motif, aucun champ ouvert', [x.strip() for x in await p.locator('.pcard .row button').all_inner_texts()] == ['VALIDER', 'CORRIGER', 'REFUSER'] and not await p.locator('.pcard textarea, .pcard input').count() and not re.search('motif|comment', await lire(p, '#main')), await lire(p, '.pcard'))
    await p.click('[data-act=webPCorriger]'); await p.locator('.pcard textarea').fill('x'); await p.click('[data-act=webPCorrFermer]'); await p.click('[data-act=webPCorriger]')
    check('« Annuler la correction » oublie ce qui était tapé', await p.locator('.pcard textarea').input_value() == 'Thermos, carte routière.')
    await p.locator('.pcard textarea').fill('Thermos, carte routière, jumelles.'); await p.click('[data-act=webPValider]')
    ok = await g.google_devient("M.seq('202').ACCESSOIRES === 'Thermos, carte routière, jumelles.'")
    check('administrateur : valider avec une correction écrit le texte corrigé', ok and await attendre(p, '.pcard', 'validée avec ta correction'), await lire(p, '#main'))
    await revenir(c); check('contributeur : le texte validé arrive chez lui', await attendre(c, '#main', 'jumelles'))
    await aller(p, 'journal'); b = p.locator('.jrow [data-act=webJAnnuler]').first; await b.click(); await b.click()
    check('Historique : annuler remet le texte d’avant', await g.google_devient("M.seq('202').ACCESSOIRES === 'Thermos.'"), await g.google("M.seq('202').ACCESSOIRES"))
    # écrans déjà ouverts une fois : ce qui est arrivé depuis s'y trouve sans « Rafraîchir »
    await aller(c, 'seq-203'); await c.locator('[data-act=webModOn]:visible').first.click(); await c.fill('#webModal textarea[aria-label=NOTES]', 'Prévoir deux badges.'); await c.click('#modSend')
    await g.google_devient('M.onglets.SOUMISSIONS.objets().length === 2'); await revenir(p); await attendre(p, '#tabProp', '1 proposition à valider'); await aller(p, 'propositions')
    check('Propositions rouvertes : la nouvelle proposition y est', await attendre(p, '#main', 'Prévoir deux badges'), await lire(p, '#main'))
    await p.click('[data-act=webPValider]'); await g.google_devient("M.seq('203').NOTES === 'Prévoir deux badges.'"); await aller(p, 'journal')
    check('Historique rouvert : la dernière écriture y est', await attendre(p, '#jList .jrow', 'Prévoir deux badges'), await lire(p, '#jList .jrow'))
    # question posée par le contributeur
    await c.locator('#qPoser').click(); await c.fill('#qmTexte', 'Quel modèle de voiture ?'); await c.click('#qmSend')
    if await c.locator('#qmErr:visible').count(): await c.click('#qmDeco'); await c.click('#qmSend')
    check('question posée : écrite dans l’onglet QUESTIONS', await g.google_devient("!!M.onglets.QUESTIONS && M.onglets.QUESTIONS.objets().some(q => q.QUESTION === 'Quel modèle de voiture ?')"))


async def episode_un(g):
    """version 19 : le PDT écrit 101, 102… les séquences 1, 2… de l'épisode 1 ; ni numéro changé, ni lien fait à la main"""
    p = await g.ouvrir(ADMIN); await aller(p, 'tournage')
    await deposer_pdt(p, 'PDT 4.0 Strips.pdf', 'pdt-ep1.pdf'); await p.wait_for_selector('.pvers')
    t = await lire(p, '#main'); doute = p.locator('.pver', has_text='« 104 »')
    check('épisode 1 : 101, 102… du PDT sont les séquences 1, 2… du dépouillement', '4 numéros de l’épisode 1 reliés : 101 à 104 dans le pdt = 1 à 4 dans le dépouillement' in t, t)
    choix = await p.locator('.pvers').first.locator('select').evaluate_all('l => l.map(s => s.value)')
    check('épisode 1 : un autre décor, ou une lettre en plus, reste à relier sans choix par défaut', 'à vérifier · 3 points' in t and choix == ['', ''], (choix, t))
    check('épisode 1 : les deux décors sont montrés, et la séquence 4 est proposée', 'commissariat séquence 4 dans le dépouillement : appartement lea, salon' in re.sub(r'\s+', ' ', (await doute.inner_text()).lower())
          and await doute.locator('option[value="4"]').count() == 1, await doute.inner_text())
    await appliquer_pdt(p); await g.google_devient('!!M.onglets.PDT && M.onglets.PDT.dernR() === 8')
    liens = await g.google("Object.fromEntries(M.onglets.PDT.objets().map(l => [l['NUMERO PDT'], l.SEQUENCE]))")
    check('épisode 1 : l’onglet PDT garde le numéro écrit et la séquence reliée', liens == {'101': '1', '102': '2', '103': '3', '201': '201', '104': '', '104 B': '4B', '104A': ''}, liens)

    # un PDT appliqué avec la version 18, sans ces liens : la règle vaut aussi, sans le déposer à nouveau
    await g.google("{ const D = M.onglets.PDT; for (const l of D.objets()) if (/^1/.test(l['NUMERO PDT'])) D.ecrire(l._ligne, 1, ''); }"); await revenir(p); await p.wait_for_timeout(600)
    await aller(p, 'seq-3'); t = await lire(p, '.deppanel .ctxf')
    check('épisode 1 : date et ville sur la page de la séquence, avec le numéro du PDT', 'grenoble · ven. 15 janv. · j4 pdt écrit « 103 »' in t, t)
    await aller(p, 'tournage'); await p.wait_for_selector('.tavis'); t = await lire(p, '#main')
    check('épisode 1 : seuls les numéros à vérifier sont annoncés', '104 et 104a ne sont pas dans le dépouillement' in t, t)

    # le choix fait à la main passe avant la règle, et se garde
    await aller(p, 'pdt'); await p.locator('.pver', has_text='« 104 »').locator('select').select_option('4')
    await p.locator('summary', has_text='de l’épisode 1 reliés').click(); await p.locator('.pver', has_text='« 102 »').locator('select').select_option('-')
    await appliquer_pdt(p)
    ok = await g.google_devient("(l => l['104'] === '4' && l['102'] === '-' && l['101'] === '1')(Object.fromEntries(M.onglets.PDT.objets().map(l => [l['NUMERO PDT'], l.SEQUENCE])))")
    await aller(p, 'seq-4'); t = await lire(p, '.deppanel .ctxf')
    check('épisode 1 : le choix fait à la main passe avant la règle', ok and 'lun. 18 janv.' in t and 'écrit « 104 »' in t, t)

    # FDS : même écriture, même règle (la lecture gardée sur le Drive, réécrite comme si la FDS disait 101, 102, 201, 104B)
    await g.google("{ const f = Object.values(M.fichiers).find(x => /^fds-.*json$/.test(x.nom)); f.octets = Buffer.from(String(f.octets).replace('\"1\",\"2\",\"201\",\"4B\"', '\"101\",\"102\",\"201\",\"104B\"')); }")
    q = await g.ouvrir(ADMIN); await aller(q, 'fds'); await q.wait_for_selector('.seqchip'); puces = await q.locator('.seqchip').all_inner_texts(); inconnus = await q.locator('.seqchip.unk').all_inner_texts()
    await aller(q, 'seq-1'); t = await lire(q, '.deppanel .ctxf')
    check('épisode 1 : une FDS qui écrit 101 date la séquence 1', puces[:4] == ['101', '102', '201', '104B'] and inconnus == ['999'] and 'jeu. 14 janv.' in t and 'fds écrit « 101 »' in t, (puces, inconnus, t))

    # deux façons d'écrire mélangées, ou un film : 103 n'est plus forcément la séquence 3
    await g.google("{ const D = M.onglets.DEPOUILLEMENT, n = D.dernR() + 1; D.ecrire(n, 1, '150'); D.ecrire(n, D.txt()[0].indexOf('DECOR') + 1, 'QUAI'); for (const l of M.onglets.PDT.objets()) M.onglets.PDT.ecrire(l._ligne, 1, ''); }")
    await revenir(p); await p.wait_for_timeout(600); await aller(p, 'pdt'); t = await lire(p, '#main')
    check('épisode 1 : une séquence 150 dans le dépouillement, et la règle ne joue plus', 'de l’épisode 1' not in t and '« 101 » n’existe pas dans le dépouillement' in t, t)
    await g.google("{ const D = M.onglets.DEPOUILLEMENT, P = M.onglets.PARAMETRES; D.ecrire(D.dernR(), 1, '250'); for (const l of P.objets()) if (l.PARAMETRE === 'EPISODES') P.ecrire(l._ligne, 2, 'FILM'); }")
    await revenir(p); await p.wait_for_timeout(600); t = await lire(p, '#main')
    check('épisode 1 : jamais pour un film', 'de l’épisode 1' not in t and '« 101 » n’existe pas dans le dépouillement' in t, t)


async def ecarts(g):
    """version 19 : INT/EXT ou JOUR/NUIT différent du scénario : un clic met la valeur du scénario, le reste de la case EFFET ne change pas"""
    p = await g.ouvrir(ADMIN)
    CAS = [('EXT / NUIT', 'INT/EXT', 'EXT', 'INT', 'INT / NUIT'), ('Ext. jour', 'INT/EXT', 'EXT', 'INT', 'Int. jour'), ('INT./EXT. JOUR', 'INT/EXT', 'INT/EXT', 'EXT', 'EXT. JOUR'), ('int nuit', 'INT/EXT', 'INT', 'INT/EXT', 'int/ext nuit'),
           ('INT / JOUR (pluie)', 'JOUR/NUIT', 'JOUR', 'NUIT', 'INT / NUIT (pluie)'), ('EXT N', 'JOUR/NUIT', 'NUIT', 'JOUR', 'EXT J'), ('INT / Après-midi', 'JOUR/NUIT', 'JOUR', 'NUIT', 'INT / Nuit'),
           ('INT JOUR / NUIT', 'JOUR/NUIT', 'NUIT', 'JOUR', ''), ('INT JOUR, EXT NUIT', 'INT/EXT', 'INT', 'EXT', ''), ('EXT N', 'JOUR/NUIT', 'NUIT', 'SOIR', '')]
    lus = [await p.evaluate("([t, k, dep, scen]) => window.__web.effetAvec(t, { k, dep, scen })", list(c[:4])) for c in CAS]
    check('écart : seul le mot en cause est remplacé, dans la même casse ; rien si la case dit les deux', lus == [c[4] for c in CAS], lus)

    # page séquence, administrateur : écrit tout de suite, noté à l'historique
    await g.google("{ const D = M.onglets.DEPOUILLEMENT, i = D.txt()[0].indexOf('EFFET') + 1; for (const l of D.objets()) if (l.SEQUENCE === '202') D.ecrire(l._ligne, i, 'EXT / JOUR'); else if (l.SEQUENCE === '1' || l.SEQUENCE === '2') D.ecrire(l._ligne, i, 'EXT / JOUR'); }")
    await revenir(p); await p.wait_for_timeout(600); await aller(p, 'seq-202')
    b = p.locator('.sband .ecartbox [data-act=ecPrendre]'); noms = await b.all_inner_texts()
    ecart = await lire(p, '.sband .ecartbox')
    check('écart : un bouton par différence, sur la page de la séquence', len(noms) == ecart.count('le dépouillement indique') and len(noms) >= 1 and all(re.match(r'mettre (int|ext|int/ext|jour|nuit)$', n.lower()) for n in noms), (noms, ecart))
    for _ in noms: await p.locator('.sband .ecartbox [data-act=ecPrendre]').first.click(); await p.wait_for_timeout(500)
    eff = await g.google("M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === '202').EFFET"); scen = await g.google("JSON.parse(Object.values(M.fichiers).filter(f => /^scenario-/.test(f.nom)).map(f => String(f.octets)).find(x => /\"id\":\"202\"/.test(x))).scenes.find(s => s.id === '202')")
    check('écart : la case EFFET prend la valeur du scénario, et l’écart disparaît', eff == f"{scen['intExt']} / {scen['moment']}" and await p.locator('.sband .ecartbox').count() == 0, (eff, scen['intExt'], scen['moment']))
    j = await g.google("M.onglets.JOURNAL.objets().filter(l => l.SEQUENCE === '202' && l.COLONNE === 'EFFET').map(l => [l.AVANT, l.APRES])")
    check('écart : l’écriture est dans l’historique, donc annulable', len(j) == len(noms) and j[-1][1] == eff, j)

    # tableau : la pastille ouvre une fenêtre avec le même bouton ; Chiffres : un bouton par ligne
    await aller(p, 'sequences'); await p.locator('#row-seq-1 button.ecart').click(); await p.wait_for_selector('.wmodal .ecl')
    t = await lire(p, '.wmodal'); check('écart : dans le tableau, ⚠ montre les deux valeurs et le bouton', 'séq. 1' in t and 'le dépouillement indique ext, le scénario int' in t and 'mettre int' in t and p.url.endswith('#sequences'), t)
    await p.locator('.wmodal [data-act=ecPrendre]').click(); ok = await g.google_devient("M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === '1').EFFET === 'INT / JOUR'"); await p.wait_for_timeout(400)
    check('écart : écrit depuis le tableau, la fenêtre se ferme', ok and await p.locator('.wmodal').count() == 0 and await p.locator('#row-seq-1 .ecart').count() == 0 and await p.evaluate("document.activeElement.className") == 'rowl', await p.evaluate("document.activeElement.outerHTML.slice(0, 80)"))
    await aller(p, 'chiffres'); l = p.locator('.ecartpanel .trow:has(a[href="#seq-2"])')
    await l.locator('[data-act=ecPrendre]').dblclick(); ok = await g.google_devient("M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === '2').EFFET === 'INT / JOUR'"); await p.wait_for_timeout(400)
    check('écart : écrit depuis Chiffres, un double clic ne touche pas la ligne suivante', ok and await l.count() == 0, await lire(p, '.ecartpanel'))

    # contributeur : une demande, pas une écriture
    await g.google("{ const D = M.onglets.DEPOUILLEMENT, i = D.txt()[0].indexOf('EFFET') + 1; for (const l of D.objets()) if (l.SEQUENCE === '1') D.ecrire(l._ligne, i, 'EXT / JOUR'); }")
    q = await g.ouvrir(CONTRIB); await aller(q, 'seq-1'); await q.locator('.sband [data-act=ecPrendre]').click(); await q.wait_for_selector('.sband .ecartbox .chip.warn')
    s = await g.google("[M.onglets.DEPOUILLEMENT.objets().find(l => l.SEQUENCE === '1').EFFET, M.onglets.SOUMISSIONS.objets().filter(l => l.SEQUENCE === '1').map(l => [l.COLONNE, l.STATUT])]")
    check('écart, contributeur : la valeur du scénario est demandée, un administrateur la valide', s[0] == 'EXT / JOUR' and s[1] == [['EFFET', 'en attente']] and 'proposition en attente' in await lire(q, '.sband .ecartbox'), s)


async def versions(g):
    """version 19 : numéros de version tapés par un administrateur ; un numéro ne vaut que pour le fichier en place"""
    await g.google("M.scenarios[0].nom = 'TEST EPISODE1.pdf'")
    p = await g.ouvrir(ADMIN)
    await aller(p, 'tournage'); await deposer_pdt(p, 'PDT 3.0 Strips.pdf', 'pdt-3.0.pdf'); await p.wait_for_selector('.pvers')
    await appliquer_pdt(p); await g.google_devient('!!M.onglets.PDT')
    ok = await attendre(p, '#hVers', r'PDT\s*V3\.0'); v = await lire(p, '#hVers')
    check('versions : un numéro absent du nom d’un scénario se voit', ok and v.startswith('scénario v2, v? pdt v3.0 dépouillement v?'), v)

    # scénario : la fenêtre s'ouvre sur le premier numéro qui manque
    await p.click('#hVers [data-k=scenario]'); await p.wait_for_selector('#vtForm'); await p.wait_for_timeout(60)
    t = await lire(p, '.wmodal'); actif = await p.evaluate("document.activeElement.closest('label').innerText.toLowerCase()")
    check('versions : une ligne par document, avec son fichier ; le champ à remplir est prêt', 'épisode 1' in actif and 'test episode1.pdf' in t and 'test episode2 v2.pdf' in t and 'pdt 3.0 strips.pdf' in t and 'dépouillement' in t, (actif, t))
    await p.keyboard.type('v 4'); await p.mouse.click(5, 5); garde = await p.locator('.wmconfb').count(); await p.click('#wmGarder')
    await p.keyboard.press('Enter'); ok = await attendre(p, '#hVers', r'Scénario\s*V2 à V4\s')
    check('versions : un clic à côté ne perd pas la saisie ; Entrée enregistre', garde == 1 and ok and await p.locator('.wmodal').count() == 0, await lire(p, '#hVers'))
    check('versions : le focus revient à l’encadré', await p.evaluate("document.activeElement.dataset.k") == 'scenario')

    # contributeur : il voit les numéros, il ne les change pas
    c = await g.ouvrir(CONTRIB); await c.click('#hVers summary'); t = await lire(c, '#hVers')
    check('versions, contributeur : il voit le numéro tapé, sans pouvoir le changer', 'scénario v2 à v4' in t and 'épisode 1v4' in t.replace(' v4', 'v4') and await c.locator('#hVers button').count() == 0, t)
    r = await g.google("M.appel('contrib@test.fr', 'noterVersions', { versions: [{ quoi: 'dep', version: '9' }] })")
    check('versions : le script refuse un contributeur', r['code'] == 'REFUSE', r)

    # PDT et dépouillement en une fois ; un PDT garde toujours un numéro
    await p.click('#hVers [data-k=pdt]'); await p.wait_for_selector('#vtForm'); await p.fill('#vtP', ''); await p.click('#vtOk')
    refus = await lire(p, '#vtErr'); await p.fill('#vtP', 'V3,0 b'); await p.fill('#vtD', 'bleue'); await p.click('#vtOk')
    ok = await attendre(p, '#hVers', r'PDT\s*V3\.0 b\s*Dépouillement\s*bleue')
    s = await g.google("[[...new Set(M.onglets.PDT.objets().map(l => l.VERSION))], M.onglets.PARAMETRES.txt().filter(l => /^VERSION/.test(l[0]))]")
    check('versions : PDT et dépouillement écrits dans le Sheet', 'indique la version' in refus and ok and s == [['3.0 b'], [['VERSION DEPOUILLEMENT', 'bleue'] + [''] * (len(s[1][0]) - 2)]], (refus, s, await lire(p, '#hVers')))

    # annulation, puis PDF remplacé : le numéro tapé ne passe pas au nouveau fichier
    await aller(p, 'journal'); await p.wait_for_selector('#jList'); l = p.locator('#jList .jrow', has_text='version du PDT').first
    await l.locator('[data-act=webJAnnuler]').click(); await l.locator('[data-act=webJAnnuler]').click()
    check('versions : l’Historique remet le numéro d’avant', await attendre(p, '#hVers', r'PDT\s*V3\.0\s*Dép') and 'numéro de version d’avant' in await lire(p, '#jMsg'), await lire(p, '#hVers'))
    await g.google("{ M.scenarios[0].maj += 86400000; M.avancer(700000); }"); await revenir(p)
    check('versions : un PDF remplacé ne garde pas le numéro tapé pour l’ancien', await attendre(p, '#hVers', r'Scénario\s*V2, V\?'), await lire(p, '#hVers'))
    await g.google("{ M.scenarios[0].nom = 'TEST EPISODE1 V5.pdf'; M.scenarios[0].maj += 86400000; M.avancer(700000); }"); await revenir(p)
    check('versions : le numéro lu dans le nom du nouveau fichier s’affiche', await attendre(p, '#hVers', r'Scénario\s*V2 à V5'), await lire(p, '#hVers'))


# ---------- import d'un tableau ----------
TABLEAU = [['Séq.', 'Décor', 'Meublage', 'Accessoires à fabriquer', 'Notes'],
           ['1', 'GARAGE', 'Établi neuf', 'Plaque de moto', ''], ['4b', 'APPARTEMENT LEA', '', 'Cadre photo de Léa', ''],
           ['12', 'CAFE', 'Zinc', 'Ardoise du menu', '14 JUILLET'], ['205', 'QUAI', '', '', '']]
NUMEROS = "M.onglets.DEPOUILLEMENT.objets().map(l => l.SEQUENCE).join(' ')"
ETAT = 'JSON.stringify(M.onglets.DEPOUILLEMENT.txt())'

async def deposer_tableau(p):
    await aller(p, 'excel'); await p.set_input_files('#xlFile', xlsx('Tableau déco V3.2.xlsx', TABLEAU)); await p.wait_for_selector('#impMap')

async def voir_apercu(p):
    await p.select_option('[data-impcol="0"]', 'SEQUENCE'); await p.select_option('[data-impcol="3"]', label='Créer cette colonne')
    await p.click('#impApercu'); await p.wait_for_selector('#impGo')

async def import_tableau(g):
    avant = await g.google(ETAT); p = await g.ouvrir(ADMIN)
    await deposer_tableau(p)
    creer = await p.evaluate("[...document.querySelectorAll('[data-impcol]')].map(s => !!s.querySelector('[data-creer]'))")
    check('import : « Créer cette colonne » seulement pour les colonnes absentes du dépouillement', creer == [True, False, False, True, False], creer)
    await voir_apercu(p)
    check('import : rien n’est écrit avant l’accord, version lue dans le nom du fichier', await g.google(ETAT) == avant and await p.input_value('#impVersion') == '3.2')
    await p.locator('.impli', has_text=re.compile(r'Séq\. 1 · MEUBLAGE', re.I)).locator('input[value=remplacer]').check()
    await p.click('#impGo'); await p.wait_for_selector('#impRes')
    t = await g.google("({ titres: M.onglets.DEPOUILLEMENT.txt()[0], numeros: " + NUMEROS + ", un: M.seq('1'), quatreB: M.seq('4 B'), douze: M.seq('12') })")
    check('import : colonne créée à la fin, avec ses textes', t['titres'][-1] == 'Accessoires à fabriquer' and t['un'][t['titres'][-1]] == 'Plaque de moto' and t['quatreB'][t['titres'][-1]] == 'Cadre photo de Léa', t)
    check('import : séquences ajoutées à la place de leur numéro', t['numeros'] == '1 2 3 4 4 B 12 201 202 203 204 205 301 302 307 311 BIS', t['numeros'])
    check('import : les textes restent tels qu’écrits (« 14 JUILLET » n’est pas une date)', t['douze']['NOTES'] == '14 JUILLET' and t['un']['MEUBLAGE'] == 'Établi neuf', t['douze'])
    check('import : version du dépouillement en haut', await attendre(p, '#hVers', r'Dépouillement\s*V3\.2'))
    await p.click('#impUndo'); await p.click('#impUndo'); ok = await attendre(p, '#impOk', 'annulé')
    check('import annulé : tout revient, la colonne créée est retirée', ok and await g.google(ETAT) == avant, await g.google(NUMEROS))
    check('import annulé : version d’avant', await attendre(p, '#hVers', r'Dépouillement\s*V\?'))

async def import_coupe(g):
    """le script s'arrête avant la fin : ce qui est écrit est gardé et noté, le reste s'importe ensuite"""
    await g.google("nouveau({ couts: { 'sheet.ecrire': { fixe: 300 }, 'sheet.inserer': { fixe: 300 }, 'sheet.supprimer': { fixe: 300 } } })")
    avant = await g.google(ETAT); p = await g.ouvrir(ADMIN)
    await deposer_tableau(p); await voir_apercu(p); await p.click('[data-v=remplacer]')
    await g.google('M.forcer = { PAQUET_CASES: 1, PAQUET_LIGNES: 1, TEMPS_IMPORT_MS: 2500 }')
    await p.click('#impGo'); await p.wait_for_selector('[data-act=webImpReste]')
    r = await g.google("(({ ecrits, restees }) => ({ ecrits, restees }))(appels.filter(a => a.action === 'importerTableau').pop().reponse)")
    check('import en deux fois : l’app dit ce qui reste', r['ecrits'] > 0 and r['restees'] > 0, r)
    await g.google('M.forcer = null'); await p.click('[data-act=webImpReste]'); await p.wait_for_selector('#impGo'); await p.click('#impGo')
    ok = await g.google_devient("M.seq('205') && M.seq('1').MEUBLAGE === 'Établi neuf' && M.seq('1')['Accessoires à fabriquer'] === 'Plaque de moto'")
    n = await g.google(NUMEROS)
    check('import en deux fois : tout est écrit, une seule fois', ok and n == '1 2 3 4 4 B 12 201 202 203 204 205 301 302 307 311 BIS', n)
    await p.wait_for_selector('#impRes'); await aller(p, 'journal')
    for _ in range(2):
        b = p.locator('[data-act=webJImport]').first
        await b.click(); await b.click(); await attendre(p, '#jMsg', 'annulé'); await p.wait_for_timeout(300)
    check('import en deux fois : les deux parties s’annulent depuis l’Historique', await g.google_devient(f'{ETAT} === {json.dumps(avant)}'), await g.google(NUMEROS))


# ---------- import : remplacer tout le dépouillement ----------
def tableau_recent(*sans):
    """le tableau de départ, plus récent : 202 est une nouvelle séquence, 202 à 204 deviennent 203 à 205, 301 a disparu ; sans : épisodes retirés"""
    D = json.loads((FIX / 'sheet-test.json').read_text(encoding='utf-8'))['tabs']['DEPOUILLEMENT']; H = D[0]
    col = {' '.join(t.split()): i for i, t in enumerate(H)}; out = [H]
    for l in ([*l, *[''] * (len(H) - len(l))] for l in D[1:]):
        s = l[col['SEQUENCE']]
        if s == '301' or (int(re.match(r'\d+', s)[0]) // 100 or 1) in sans: continue
        if s == '202':
            n = [''] * len(H)
            for t, x in (('SEQUENCE', '202'), ('EFFET', 'INT / JOUR'), ('LIEU', 'PARIS'), ('DECOR', 'CAFE'), ('ACTION', 'MARC boit un café et regarde la rue.')): n[col[t]] = x
            out.append(n)
        if s in ('202', '203', '204'): l[col['SEQUENCE']] = str(int(s) + 1)
        if s == '2': l[col['MEUBLAGE']] = ''
        if s == '203': l[col['ACCESSOIRES']] = 'Dossier, deux classeurs rouges.'
        out.append(l)
    return out

# à la main dans l'app : trois cases, une séquence ; deux questions
A_LA_MAIN = """(() => {
    const cel = (seq, colonne, texte) => M.appel('admin@test.fr', 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: 'SEQUENCE', seq, ligne: M.seq(seq)._ligne, colonne, avant: M.seq(seq)[colonne], texte, direct: true });
    cel('203', 'MEUBLAGE', 'Bureau, canapé vert.'); cel('1', 'ACCESSOIRES', 'Moto rouge, casque.'); cel('301', 'ACCESSOIRES', 'Valise bleue.');
    M.appel('admin@test.fr', 'poserQuestion', { seq: '301', question: 'Quel quai ?', pour: ['MES'] }); M.appel('admin@test.fr', 'poserQuestion', { seq: '203', question: 'Quel canapé ?', pour: ['MES'] });
    M.appel('admin@test.fr', 'proposer', { type: 'ajout', seqColonne: 'SEQUENCE', apres: '302', apresLigne: M.seq('302')._ligne, direct: true, valeurs: { SEQUENCE: '303', DECOR: 'TOIT', ACTION: 'LEA regarde la ville.' } });
  })()"""

async def tout_remplacer(p, nom='Dépouillement V4.xlsx', lignes=None):
    """dépose le tableau et ouvre l'aperçu du remplacement"""
    await aller(p, 'excel'); await p.set_input_files('#xlFile', xlsx(nom, lignes or tableau_recent())); await p.wait_for_selector('#impMap')
    await p.click('#impApercu'); await p.check('#impModes input[value=tout]'); await p.wait_for_selector('#impRemplacer')

async def remplacer_tout(g):
    await g.google(A_LA_MAIN); avant = await g.google(ETAT); p = await g.ouvrir(ADMIN)
    await aller(p, 'excel'); await p.set_input_files('#xlFile', xlsx('Dépouillement V4.xlsx', tableau_recent())); await p.wait_for_selector('#impMap'); await p.click('#impApercu')
    t = await lire(p, '#impDecalees')
    check('import case par case : les numéros décalés sont annoncés', '3 séquences ont changé de numéro' in t and '202 → 203, 203 → 204, 204 → 205' in t, t)
    await p.check('#impModes input[value=tout]'); await p.wait_for_selector('#impRemplacer'); t = await lire(p, '#impApercuBox')
    check('remplacer : l’aperçu donne le compte, avant et après', await lire(p, '#impCompte') == '14 séquences après le remplacement, 14 aujourd’hui' and '1 nouvelle, 2 disparues, 3 changent de numéro' in t, t)
    quai, toit = p.locator('#impRetirees .impli', has_text='Séq. 301'), p.locator('#impRetirees .impli', has_text='Séq. 303'); q = await quai.inner_text()
    check('remplacer : une séquence disparue est montrée avec ce qui se perd (question, texte écrit dans l’app)', 'QUAI' in q and '1 question' in q and 'Valise bleue.' in q and 'écrit dans l’app par admin@test.fr' in q, q)
    check('remplacer : elle est retirée sauf si on la garde ; celle ajoutée dans l’app est gardée d’office', not await quai.locator('input').is_checked() and await toit.locator('input').is_checked())
    main = [re.sub(r'\s+', ' ', x) for x in await p.locator('#impMain .impli').all_inner_texts()]
    check('remplacer : les textes écrits dans l’app et différents du tableau sont gardés d’office', len(main) == 2 and 'Séq. 1 · ACCESSOIRES' in main[0] and 'Séq. 204 · MEUBLAGE aujourd’hui 203' in main[1] and await p.locator('#impMain input[value=""]:checked').count() == 2, main)
    check('remplacer : la case que le tableau vide est annoncée', 'séq. 2 · meublage' in re.sub(r'\s+', ' ', await p.locator('#impVidees').evaluate('e => e.textContent')).lower())
    check('remplacer : rien n’est écrit avant l’accord', await g.google(ETAT) == avant)
    await p.click('#impRemplacer'); arme = await lire(p, '#impRemplacer'); await quai.locator('input').check(); apres = await lire(p, '#impRemplacer')
    check('remplacer : deux clics, et un choix changé redemande la confirmation', arme == 'confirmer : 14 séquences à la place de 14' and apres == 'remplacer tout le dépouillement' and '15 séquences après' in await lire(p, '#impCompte'), (arme, apres))
    await quai.locator('input').uncheck(); await p.locator('#impMain .impli', has_text='Séq. 1 ').locator('input[value="1"]').check(); await p.check('#impVides')
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes'); t = await lire(p, '#impRes')
    check('remplacé : le résultat dit ce qui a été fait', '14 séquences (14 avant). 1 nouvelle, 1 retirée, 3 ont changé de numéro' in t, t)
    n, L = await g.google(NUMEROS), await g.google("['1', '2', '202', '204'].map(n => M.seq(n))")
    check('remplacé : les séquences du tableau, et celle ajoutée dans l’app à sa place', n == '1 2 3 4 4 B 201 202 203 204 205 302 303 307 311 BIS', n)
    check('remplacé : chaque choix est suivi', L[0]['ACCESSOIRES'] == 'Clé à molette, chiffon.' and L[1]['MEUBLAGE'] == 'Bureau métal.' and L[2]['DECOR'] == 'CAFE' and L[3]['MEUBLAGE'] == 'Bureau, canapé vert.' and L[3]['ACCESSOIRES'] == 'Dossier, deux classeurs rouges.', L)
    check('remplacé : version du dépouillement en haut', await attendre(p, '#hVers', r'Dépouillement\s*V4'))
    await aller(p, 'seq-204'); check('remplacé : la question suit sa séquence', await attendre(p, '#main', 'Quel canapé'))
    await aller(p, 'projet'); check('remplacé : la question d’une séquence disparue est à rattacher', await attendre(p, '#aVerifier', 'Quel quai'))
    await aller(p, 'excel'); await p.click('#impUndo'); await p.click('#impUndo'); ok = await attendre(p, '#impOk', 'revenu comme avant')
    check('remplacement annulé en un clic : tout revient', ok and await g.google(ETAT) == avant and await g.google("M.onglets.QUESTIONS.objets().map(q => q.SEQUENCE).join(' ')") == '301 203' and await attendre(p, '#hVers', r'Dépouillement\s*V\?'), await g.google(NUMEROS))

async def remplacer_incidents(g):
    """le dépouillement change pendant l'aperçu, ou après ; Google s'arrête en route"""
    await g.google(A_LA_MAIN); avant = await g.google(ETAT); p = await g.ouvrir(ADMIN); await tout_remplacer(p)
    await p.locator('#impRetirees .impli', has_text='Séq. 301').locator('input').check()
    await g.google("M.onglets.DEPOUILLEMENT.ecrire(M.seq('302')._ligne, 12, 'Une clé')"); change = await g.google(ETAT)
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); ok = await attendre(p, '#impErr', 'a changé depuis l’aperçu')
    check('remplacer : dépouillement changé entre-temps : refusé, rien n’est écrit', ok and await g.google(ETAT) == change)
    await p.click('#impRelance'); await p.wait_for_selector('#impRemplacer'); t = await lire(p, '#impApercuBox')
    check('remplacer : l’aperçu relancé garde les choix, et compte ce qui vient d’être tapé dans le Sheet', await p.locator('#impRetirees .impli', has_text='Séq. 301').locator('input').is_checked() and 'cases vides dans le tableau · 2' in t, t)
    await g.google("M.forcer = { suivreNumeros_: () => { throw new Error('service indisponible'); } }")
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); ok = await attendre(p, '#impErr', 's’est arrêté en route'); await g.google('M.forcer = null')
    check('remplacer : arrêté en route, l’app propose de tout remettre', ok and await g.google(ETAT) != change and await lire(p, '#impUndo') == 'remettre le dépouillement comme avant')
    await p.click('#impUndo'); ok = await attendre(p, '#impOk', 'revenu comme avant')
    check('remplacer : arrêté en route puis annulé : tout revient, l’aperçu peut être relancé', ok and await g.google(ETAT) == change and await p.locator('#impRelance').count() == 1)
    await p.click('#impRelance'); await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes')

    # écrit après le remplacement : le tableau suivant n'écrase rien sans le dire, l'annulation montre d'abord ce qui serait perdu
    await g.google("M.appel('admin@test.fr', 'proposer', { type: 'cellule', champ: 'cellule', seqColonne: 'SEQUENCE', seq: '205', ligne: M.seq('205')._ligne, colonne: 'NOTES', avant: M.seq('205').NOTES, texte: 'Peinture à refaire', direct: true })")
    await g.google("M.onglets.DEPOUILLEMENT.ecrire(M.seq('201')._ligne, 8, 'Bureau scié')"); await p.click('[data-act=webImpReset]'); await tout_remplacer(p); t = await lire(p, '#impMain')
    check('tableau suivant : ce qui a été écrit depuis, dans l’app ou dans le Sheet, est gardé d’office', 'bureau scié' in t and 'changé directement dans le sheet' in t and 'peinture à refaire' in t and await p.locator('#impMain input[value="1"]:checked').count() == 0, t)
    await aller(p, 'journal'); await p.wait_for_selector('#jImports')
    b = p.locator('[data-act=webJImport]').first; await b.click(); await b.click(); ok = await attendre(p, '[data-impconf]', r'Séq\. 205 · NOTES[\s\S]*Séq\. 201 · MEUBLAGE · directement dans le Sheet'); n = await g.google(NUMEROS)
    check('annuler un remplacement : ce qui a été écrit depuis est montré avant', ok and n == '1 2 3 4 4 B 201 202 203 204 205 301 302 303 307 311 BIS', n)
    await p.click('[data-act=webJImpForcer]'); ok = await attendre(p, '#jMsg', 'revenu comme avant')
    check('annuler quand même : le dépouillement d’avant revient', ok and await g.google(ETAT) == change)

async def remplacer_par_episode(g):
    """le tableau d'un contributeur, sans l'épisode 1 ; l'administrateur fait tout au téléphone"""
    c = await g.ouvrir(CONTRIB); await aller(c, 'excel'); await c.set_input_files('#xlFile', xlsx('Épisodes 2 et 3.xlsx', tableau_recent(1))); await c.click('#impEnvoyer'); await attendre(c, '#impOk', 'envoyé')
    check('remplacer : un contributeur n’a pas ce choix', await c.locator('#impModes').count() == 0)
    p = await g.ouvrir(ADMIN, TEL); await aller(p, 'propositions'); await p.click('[data-act=webPTableau]'); await p.wait_for_selector('#impMap')
    await p.click('#impApercu'); await p.check('#impModes input[value=tout]'); await p.wait_for_selector('#impRemplacer'); t = await lire(p, '#impEps')
    check('remplacer : un épisode absent du tableau est annoncé, et gardé d’office', 'épisode absent du tableau : 1' in t and 'leurs 5 lignes telles quelles' in t and await p.is_checked('#impAbsents'), t)
    check('remplacer au téléphone : rien ne dépasse', await p.evaluate('document.documentElement.scrollWidth') <= 390)
    un = await g.google("JSON.stringify(M.onglets.DEPOUILLEMENT.txt().slice(1, 6))")
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes'); n = await g.google(NUMEROS)
    check('remplacé : l’épisode absent n’a pas bougé, les autres sont ceux du tableau', n == '1 2 3 4 4 B 201 202 203 204 205 302 307 311 BIS' and await g.google("JSON.stringify(M.onglets.DEPOUILLEMENT.txt().slice(1, 6))") == un, n)
    check('remplacé : le tableau envoyé n’attend plus', await g.google("M.onglets.SOUMISSIONS.objets().every(s => s.STATUT !== 'en attente')"), await g.google("M.onglets.SOUMISSIONS.objets().map(s => s.STATUT)"))

async def excel_telecharge(g):
    """le fichier téléchargé depuis l'app puis modifié : comparé à la version téléchargée, ou mis à la place de tout le dépouillement"""
    # un autre tableau de la même personne a été importé avant, avec ses colonnes à lui
    await g.google("""M.appel('admin@test.fr', 'importerTableau', { fichier: 'Autre.xlsx', membre: 'admin@test.fr', seqColonne: 'SEQUENCE', changements: [],
      correspondance: [{ fichier: 'N°', colonne: 'SEQUENCE' }, { fichier: 'MEUBLAGE', colonne: '' }] })""")
    avant = await g.google(ETAT); p = await g.ouvrir(ADMIN); await aller(p, 'excel')
    async with p.expect_download() as d: await p.click('#xlDown')
    wb = openpyxl.load_workbook(io.BytesIO((await (await d.value).path()).read_bytes())); ws = wb['DEPOUILLEMENT']; col = {' '.join(str(c.value).split()): c.column for c in ws[1]}
    await p.set_input_files('#xlFile', classeur('Dépouillement.xlsx', wb)); t = await lire(p, '.xlres')
    check('Excel téléchargé, sans changement : l’app le dit, et peut le mettre à la place de tout', 'aucun texte n’a changé' in t and await p.locator('#xlTout').count() == 1 and await p.locator('#impDecalees').count() == 0, t)
    for l in range(2, ws.max_row + 1):
        c = ws.cell(l, col['SEQUENCE'])
        if c.value == '202': ligne = l
        if c.value in ('202', '203', '204'): c.value = str(int(c.value) + 1)
        if c.value == '4 B': ws.cell(l, col['MEUBLAGE']).value = 'Deux chaises.'
    ws.insert_rows(ligne); ws.cell(ligne, col['SEQUENCE']).value = '202'; ws.cell(ligne, col['DECOR']).value = 'CAFE'
    f = classeur('Dépouillement modifié.xlsx', wb)
    c = await g.ouvrir(CONTRIB); await aller(c, 'excel'); await c.set_input_files('#xlFile', f); await c.wait_for_selector('#xlSend')
    check('Excel téléchargé puis modifié : un contributeur envoie ses changements, comme avant', await c.locator('#xlTout').count() == 0)
    await p.set_input_files('#xlFile', f); t = await lire(p, '#impDecalees')
    check('Excel téléchargé puis renuméroté : les numéros décalés sont annoncés', '3 séquences ont changé de numéro' in t and '202 → 203, 203 → 204, 204 → 205' in t, t)
    await p.click('#xlTout'); await p.wait_for_selector('#impRemplacer'); t = await lire(p, '#impApercuBox')
    check('Excel téléchargé : l’aperçu du remplacement, rien d’écrit', '14 séquences après le remplacement, 13 aujourd’hui' in t and '1 nouvelle, 3 changent de numéro, 1 case différente' in t and await g.google(ETAT) == avant, t)
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes')
    n, t = await g.google(NUMEROS), await g.google("M.seq('4 B').MEUBLAGE + ' ' + M.seq('204').ACTION")
    check('Excel téléchargé : il remplace tout, toutes ses colonnes comprises', n == '1 2 3 4 4 B 201 202 203 204 205 301 302 307 311 BIS' and t.startswith('Deux chaises.') and t != 'Deux chaises. ', (n, t))
    # les colonnes de l'autre tableau n'ont pas bougé : elles sont pré-remplies la fois suivante, même avec les titres sur la première ligne
    await p.click('[data-act=webImpReset]'); await p.set_input_files('#xlFile', xlsx('Autre.xlsx', [['N°', 'DECOR', 'MEUBLAGE', 'SFX'], ['202', 'BAR', 'Banc.', 'Fumée']])); await p.wait_for_selector('#impMap')
    ok = True
    try: await p.wait_for_function("() => [...document.querySelectorAll('[data-impcol]')].map(s => s.value).join() === 'SEQUENCE,DECOR,,'")
    except Delai: ok = False
    check('import : les colonnes reliées la dernière fois sont reprises', ok, await p.evaluate("[...document.querySelectorAll('[data-impcol]')].map(s => s.value)"))
    await p.click('#impApercu'); await p.locator('#impApercuBox input[value=remplacer]').check(); await p.click('#impGo'); await p.wait_for_selector('#impRes')
    memo = await g.google("M.onglets.CORRESPONDANCES.objets().map(c => c['COLONNE DU FICHIER'] + ' > ' + c['COLONNE DU DEPOUILLEMENT']).join(', ')")
    check('import : une colonne absente du dépouillement et laissée de côté n’est pas gardée comme un choix', memo == 'N° > SEQUENCE, DECOR > DECOR, MEUBLAGE > (non reprise)', memo)


# ---------- import : les couleurs du tableau ----------
FONDS = "Object.fromEntries([...M.onglets.DEPOUILLEMENT.bg].sort())"
# tout ce qui ne doit pas bouger quand seules les couleurs sont reprises
TEXTES = "JSON.stringify(['DEPOUILLEMENT', 'QUESTIONS', 'PDT', 'PARAMETRES', 'DECORS'].map(n => M.onglets[n] && M.onglets[n].txt()))"
def teinte(seq, colonne):
    """la couleur d'une case du tableau inventé : une par ligne, une plus foncée pour le décor ; MEUBLAGE n'en a pas"""
    n = sum(map(ord, seq)); return '' if colonne == 'MEUBLAGE' else '#%02x%02x%02x' % ((200 + n % 50, 120 + n % 60, 90) if colonne == 'DECOR' else (230 + n % 20, 215 + n % 30, 200 + n % 40))

def colore(nom, lignes):
    """le même tableau que xlsx(), titres et cases colorés"""
    wb = openpyxl.Workbook(); ws = wb.active; H = [' '.join(t.split()) for t in lignes[0]]; i = H.index('SEQUENCE')
    for r, l in enumerate(lignes, 1):
        for c, (x, h) in enumerate(zip([*l, *[''] * (len(H) - len(l))], H), 1):
            if x: ws.cell(r, c).value = x
            k = '#ffd932' if r == 1 else teinte(l[i], h)
            if k: ws.cell(r, c).fill = PatternFill('solid', fgColor='FF' + k[1:].upper())
    return classeur(nom, wb)

async def teintes(g, seqs, colonnes):
    """les couleurs de ces séquences dans le Sheet, et celles du tableau"""
    vu = await g.google("(() => { const D = M.onglets.DEPOUILLEMENT, H = D.txt()[0].map(t => t.replace(/\\s+/g, ' ')); return %s.map(s => %s.map(c => D.bg.get(M.seq(s)._ligne + ':' + (H.indexOf(c) + 1)) || '')); })()" % (json.dumps(seqs), json.dumps(colonnes)))
    return vu, [[teinte(s, c) for c in colonnes] for s in seqs]

async def couleurs(g):
    """version 20 : le tableau a été importé sans ses couleurs et le dépouillement corrigé depuis ; seules ses couleurs sont reprises, et tout s'annule"""
    p = await g.ouvrir(ADMIN); await tout_remplacer(p); await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes')
    # depuis : un texte corrigé, une séquence ajoutée dans l'app, une question ; puis le même fichier, avec ses couleurs et une séquence de plus
    await g.google("""(() => { const A = 'admin@test.fr', cel = { type: 'cellule', champ: 'cellule', seqColonne: 'SEQUENCE', seq: '203', ligne: M.seq('203')._ligne, colonne: 'EFFET', avant: M.seq('203').EFFET, texte: 'EXT / JOUR', direct: true };
      M.appel(A, 'proposer', cel); M.appel(A, 'proposer', { type: 'ajout', seqColonne: 'SEQUENCE', apres: '302', apresLigne: M.seq('302')._ligne, direct: true, valeurs: { SEQUENCE: '303', DECOR: 'TOIT' } }); M.appel(A, 'poserQuestion', { seq: '205', question: 'Quel banc ?', pour: ['MES'] }); })()""")
    avant, textes = await g.google(FONDS), await g.google(TEXTES); lignes = tableau_recent(); de_plus = [''] * len(lignes[0]); de_plus[[' '.join(x.split()) for x in lignes[0]].index('SEQUENCE')] = '999'
    f = colore('Dépouillement V4.xlsx', lignes + [de_plus]); await aller(p, 'excel'); await p.click('[data-act=webImpReset]'); await p.set_input_files('#xlFile', f); await p.wait_for_selector('#impMap'); await p.click('#impApercu')
    await p.check('#impModes input[value=couleurs]'); await p.wait_for_selector('#impColorer'); t = await lire(p, '#impApercuBox')
    check('couleurs seules : l’aperçu compte les cases, et dit ce qui n’a pas de séquence en face', re.search(r'\d+ cases prennent une couleur \d+ cases changent de couleur \d+ séquences reliées', t) and '1 ligne du tableau n’est pas dans le dépouillement' in t and '1 ligne du dépouillement n’est pas dans le tableau' in t, t)
    check('couleurs seules : toutes les colonnes sont reprises, DATE TOURNAGE comprise', await p.locator('#impNonRep').count() == 0, t)
    check('couleurs seules : rien n’est écrit avant l’accord', await g.google(FONDS) == avant)
    # quelqu'un écrit dans le dépouillement pendant l'aperçu : l'app relie de nouveau le tableau, sans rien demander
    await g.google("M.onglets.DEPOUILLEMENT.ecrire(M.seq('1')._ligne, 16, 'Tapé pendant l’aperçu')"); textes = await g.google(TEXTES)
    await p.click('#impColorer'); await p.wait_for_selector('#impRes'); t = await lire(p, '#impRes')
    vu, veut = await teintes(g, ['1', '4 B', '202', '203', '205', '311 BIS'], ['SEQUENCE', 'DECOR', 'ACTION', 'MEUBLAGE', 'DATE TOURNAGE', 'REGION'])
    check('couleurs seules : chaque séquence a celles du tableau, sous son numéro d’aujourd’hui', vu == veut, (vu, veut))
    check('couleurs seules : aucun texte ne change, une séquence absente du tableau garde les siennes', await g.google(TEXTES) == textes and 'aucun texte n’a changé' in t and (await teintes(g, ['303'], ['DECOR']))[0] == [['']], t)
    n = int(re.sub(r'\D', '', re.search(r'reprises : ([\d\s]+) cases', t)[1])); apres = await g.google(FONDS)
    check('couleurs seules : le compte est juste', n == len({k for k in {*avant, *apres} if avant.get(k) != apres.get(k)}), (n, t))
    await aller(p, 'sequences'); c = "getComputedStyle([...document.querySelectorAll('table.dep tbody tr[data-h]')].find(l => l.querySelector('td.first').textContent.trim() === '203').cells[4]).backgroundColor"; r, v, b = (int(teinte('203', 'DECOR')[i:i + 2], 16) for i in (1, 3, 5))
    check('couleurs seules : le tableau de l’app les montre', await p.wait_for_function(f"() => {c} === 'rgb({r}, {v}, {b})'") is not None, await p.evaluate(c))
    await aller(p, 'excel'); await p.click('#impUndo'); await p.click('#impUndo'); ok = await attendre(p, '#impOk', 'Reprise des couleurs annulée')
    check('couleurs seules annulées en un clic : celles d’avant reviennent, les textes ne bougent pas', ok and await g.google(FONDS) == avant and await g.google(TEXTES) == textes, await lire(p, '#impOk'))
    # une deuxième fois, annulée depuis l'Historique ; l'écran se redessine pendant que le fichier se choisit
    async with p.expect_file_chooser() as choix: await p.click('label:has(#xlFile)')
    ouvert = await choix.value; await p.evaluate("() => window.__web.app.render()"); await ouvert.set_files(f)
    check('fichier choisi pendant que l’écran se redessine : il n’est pas perdu', await attendre(p, '#impMap', 'SEQUENCE')); await p.click('#impApercu'); await p.check('#impModes input[value=couleurs]'); await p.click('#impColorer'); await p.wait_for_selector('#impRes')
    await aller(p, 'journal'); await p.wait_for_selector('#jImports'); b = p.locator('[data-act=webJImport]').first; t = await lire(p, '#jImports .jrow >> nth=0'); await b.click(); arme = await b.inner_text(); await b.click(); ok = await attendre(p, '#jMsg', 'Reprise des couleurs annulée')
    check('couleurs : dans l’Historique, avec leur nombre, et annulables de là', f'couleurs reprises : {n} cases' in t and 'remettre les couleurs d’avant' in arme.lower() and ok and await g.google(FONDS) == avant, (t, arme))

async def couleurs_import(g):
    """version 20 : elles arrivent avec le tableau, qu'il remplace tout ou case par case ; ou l'app dit pourquoi elle ne peut pas les reprendre"""
    avant, textes = await g.google(FONDS), await g.google(ETAT); p = await g.ouvrir(ADMIN); lignes = tableau_recent(); f = colore('Dépouillement V4.xlsx', lignes); S, H = ['1', '4 B', '202', '203', '205', '311 BIS'], ['SEQUENCE', 'DECOR', 'ACTION', 'MEUBLAGE', 'REGION']
    async def deposer(fichier, mode='tout'):
        await aller(p, 'excel')
        if await p.locator('[data-act=webImpReset]').count(): await p.click('[data-act=webImpReset]')
        await p.set_input_files('#xlFile', fichier); await p.wait_for_selector('#impMap'); await p.click('#impApercu'); await p.wait_for_selector('#impModes')
        if mode: await p.check(f'#impModes input[value={mode}]'); await p.wait_for_selector('#impRemplacer')
    await deposer(f); coche = await p.is_checked('#impAvecCouleurs'); await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes'); vu, veut = await teintes(g, S, H)
    check('remplacer : les couleurs du tableau sont reprises d’office', coche and vu == veut and 'les couleurs sont celles du tableau' in await lire(p, '#impRes'), (coche, vu, veut))
    await p.click('#impUndo'); await p.click('#impUndo'); await attendre(p, '#impOk', 'revenu comme avant')
    check('remplacement avec couleurs annulé : textes et couleurs d’avant', await g.google(FONDS) == avant and await g.google(ETAT) == textes)
    await deposer(f); await p.uncheck('#impAvecCouleurs'); await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes'); vu, _ = await teintes(g, ['202', '203', '205'], ['DECOR'])
    check('remplacer sans les couleurs : chaque séquence garde les siennes, même renumérotée', vu == [[''], ['#fff2cc'], ['#d9d2e9']], vu)
    # case par case, puis les couleurs du même tableau
    await g.google('nouveau()'); await p.context.close(); p = await g.ouvrir(ADMIN); T = [['SEQUENCE', 'DECOR', 'MEUBLAGE', 'NOTES'], ['1', 'GARAGE', 'Établi neuf', ''], ['205', 'QUAI', '', 'Nuit']]
    await deposer(colore('Correctif.xlsx', T), ''); await p.locator('#impApercuBox input[value=remplacer]').first.check(); await p.click('#impGo'); await p.wait_for_selector('#impAussiCouleurs'); await p.click('#impAussiCouleurs'); await p.wait_for_selector('#impColorer'); await p.click('#impColorer'); await attendre(p, '#impRes', 'Couleurs du tableau reprises'); vu, veut = await teintes(g, ['1', '205'], T[0])
    check('case par case : les couleurs du même tableau se reprennent juste après, séquence ajoutée comprise', vu == veut and (await teintes(g, ['2'], ['DECOR']))[0] == [['#f4cccc']] and await g.google("M.seq('1').MEUBLAGE") == 'Établi neuf', (vu, veut))
    # rien à reprendre, ou pas possible : l'app dit pourquoi
    async def pourquoi(fichier): await deposer(fichier, ''); return await p.is_disabled('#impModes input[value=couleurs]'), await lire(p, '#impModes .impmode >> nth=2')
    sans, csv = await pourquoi(xlsx('Sans couleur.xlsx', T)), await pourquoi({'name': 'Tableau.csv', 'mimeType': 'text/csv', 'buffer': 'SEQUENCE,DECOR\n1,GARAGE\n'.encode()})
    check('couleurs : un tableau qui n’en a pas, ou un format qui ne les donne pas : le choix est fermé et dit pourquoi', sans[0] and 'aucune couleur de fond lue' in sans[1] and csv[0] and '.xlsx' in csv[1], (sans, csv))
    await p.check('#impModes input[value=tout]'); await p.wait_for_selector('#impRemplacer'); t = await lire(p, '#impCouleurs')
    check('remplacer par un tableau sans couleur : dit que chaque séquence garde les siennes', await p.locator('#impAvecCouleurs').count() == 0 and 'garde ses couleurs' in t, t)
    await g.google("M.forcer = { VERSION: 'v19-1' }"); await revenir(p); await p.wait_for_function('() => window.__web.scriptVieux'); vieux = await pourquoi(f); await p.check('#impModes input[value=tout]'); await p.wait_for_selector('#impRemplacer'); await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes')
    envoye = await g.google("(({ corps }) => ['couleurs' in corps, corps.lignes.some(l => 'fonds' in l)])(appels.filter(a => a.action === 'remplacerDepouillement').pop())"); await g.google('M.forcer = null')
    check('couleurs : avec l’ancien script, le choix est fermé, et un remplacement n’en envoie pas', vieux[0] and 'nouveau script' in vieux[1] and envoye == [False, False], (vieux, envoye))

async def couleurs_ailleurs(g):
    """version 20 : tableau envoyé par un contributeur (repris au téléphone), Google Sheet du Drive, Excel téléchargé depuis l'app"""
    lignes = tableau_recent(); H = ['SEQUENCE', 'DECOR', 'ACTION', 'MEUBLAGE']
    c = await g.ouvrir(CONTRIB); await aller(c, 'excel'); await c.set_input_files('#xlFile', colore('Tableau de Cleo.xlsx', lignes)); await c.click('#impEnvoyer'); await attendre(c, '#impOk', 'envoyé')
    p = await g.ouvrir(ADMIN, TEL); await aller(p, 'propositions'); await p.click('[data-act=webPTableau]'); await p.wait_for_selector('#impMap'); await p.click('#impApercu'); await p.check('#impModes input[value=couleurs]'); await p.wait_for_selector('#impColorer')
    bas = await p.evaluate(MESURE, [12.5, True]); await p.click('#impColorer'); await p.wait_for_selector('#impRes'); vu, _ = await teintes(g, ['1', '302'], H)
    check('couleurs d’un tableau envoyé par un contributeur, reprises au téléphone', vu == [[teinte(s, h) for h in H] for s in ('1', '302')], vu)
    check('couleurs au téléphone : rien ne dépasse, textes et boutons assez grands', bas['depasse'] <= 0 and not bas['petits'] and not bas['bas'], bas)
    await g.google('nouveau()'); await p.context.close(); p = await g.ouvrir(ADMIN)
    lien = await g.google("""(() => { const f = M.fichier('Tableau en ligne', 'application/vnd.google-apps.spreadsheet', M.racine, ''), F = new M.Feuille('Feuille 1', [['SEQUENCE', 'DECOR', 'PATINE'], ['1', 'GARAGE', 'Rouille'], ['2', 'GARAGE', '']]);
      F.fond(1, 1, '#ffd932'); F.fond(2, 1, '#aabbcc'); F.fond(2, 2, '#112233'); M.autresClasseurs[f.id] = { 'Feuille 1': F }; return 'https://docs.google.com/spreadsheets/d/' + f.id + '/edit'; })()""")
    await aller(p, 'excel'); await p.fill('#impLien', lien); await p.click('#impDriveBtn'); await p.wait_for_selector('#impMap'); await p.click('#impApercu'); await p.check('#impModes input[value=couleurs]'); await p.wait_for_selector('#impColorer'); t = await lire(p, '#impCompte'); absente = await lire(p, '#impNonRep'); await p.click('#impColorer'); await p.wait_for_selector('#impRes'); vu, _ = await teintes(g, ['1', '2', '3'], ['SEQUENCE', 'DECOR'])
    check('couleurs d’un Google Sheet : reprises ; une case sans couleur dans le tableau perd la sienne, c’est annoncé', vu == [['#aabbcc', '#112233'], ['', ''], ['', '#d9ead3']] and '1 case perd sa couleur' in t, (vu, t))
    check('couleurs : une colonne que le dépouillement n’a pas est annoncée, pas créée', absente.endswith(': patine') and not await g.google("M.onglets.DEPOUILLEMENT.txt()[0].includes('PATINE')"), absente)
    # téléchargé depuis l'app, une couleur changée dans Excel, réimporté
    async with p.expect_download() as d: await p.click('#xlDown')
    wb = openpyxl.load_workbook(io.BytesIO((await (await d.value).path()).read_bytes())); ws = wb['DEPOUILLEMENT']; col = {' '.join(str(x.value).split()): x.column for x in ws[1]}
    l = next(r for r in range(2, ws.max_row + 1) if ws.cell(r, col['SEQUENCE']).value == '302'); ws.cell(l, col['ACTION']).fill = PatternFill('solid', fgColor='FF00FF00'); avant = await g.google(FONDS)
    await p.click('[data-act=webImpReset]'); await p.set_input_files('#xlFile', classeur('Dépouillement.xlsx', wb)); await p.click('#xlCouleurs'); await p.wait_for_selector('#impColorer'); t = await lire(p, '#impCompte'); await p.click('#impColorer'); await p.wait_for_selector('#impRes'); apres = await g.google(FONDS)
    check('Excel téléchargé, une couleur changée : elle seule change dans le dépouillement', '1 case prend une couleur' in t and {k: v for k, v in apres.items() if avant.get(k) != v} == {f'{l}:' + str(col['ACTION']): '#00ff00'} and len(apres) == len(avant) + 1, (t, len(avant), len(apres)))


# ---------- numéros décalés entre le dépouillement et le scénario ----------
# le même tableau, avec cinq numéros en avance sur ceux du scénario
DECALES = {'201': '202', '202': '203', '203': '204', '204': '205', '302': '303'}
DECALER = """(() => { const D = M.onglets.DEPOUILLEMENT, c = D.txt()[0].indexOf('SEQUENCE') + 1, n = %s;
    D.objets().filter(l => n[l.SEQUENCE]).forEach(l => D.ecrire(l._ligne, c, n[l.SEQUENCE])); })()""" % json.dumps(DECALES)
LISTE = "() => [...document.querySelectorAll('.tn tbody tr')].map(l => [l.querySelector('.seqlink').textContent, l.querySelector('[data-nun]').value, l.querySelector('[data-nuc]').checked, l.querySelector('.ni').innerText.replace(/\\s+/g, ' ').trim()])"

def tableau_decale():
    D = json.loads((FIX / 'sheet-test.json').read_text(encoding='utf-8'))['tabs']['DEPOUILLEMENT']; i = [' '.join(t.split()) for t in D[0]].index('SEQUENCE')
    return [D[0]] + [[DECALES.get(x, x) if j == i else x for j, x in enumerate(l)] for l in D[1:]]

async def numeros_decales(g):
    await g.google(DECALER); await g.google("M.appel('admin@test.fr', 'poserQuestion', { seq: '204', question: 'Quelle table ?', pour: ['MES'] })"); avant = await g.google(ETAT)
    p = await g.ouvrir(ADMIN); await aller(p, 'projet'); t = await lire(p, '#aVerifier')
    check('numéros décalés : comptés dans Projet, par épisode', '5 numéros décalés entre le scénario et le dépouillement' in t and '4 dans l’épisode 2 et 1 dans l’épisode 3' in t, t)
    await aller(p, 'seq-203'); t = await lire(p, '.sband .ecartbox')
    check('numéros décalés : la page de la séquence dit ce que le scénario a sous ce numéro, et ce qui lui ressemble', 'la 203 est commissariat, bureau. cette séquence y ressemble à la 202, parking.' in t and 'le dépouillement indique' not in t, t)
    await aller(p, 'chiffres'); t = await lire(p, '.ecartpanel'); check('numéros décalés : pas d’écart annoncé avec la scène d’une autre séquence', '5 séquences au numéro décalé ne sont pas comparées' in t and await p.locator('.ecartpanel .trow').count() == 0, t)

    # la liste, ouverte depuis la 303 : sa ligne est à l'écran ; rien n'est coché d'avance
    await aller(p, 'seq-303'); await p.click('.sband a[href="#numeros"]'); await p.wait_for_selector('#nuGo'); await p.wait_for_timeout(300)
    vue = await p.evaluate("(() => { const b = document.getElementById('nu-seq-303').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()"); L = await p.evaluate(LISTE)
    check('liste des numéros : ancien, nouveau, et ce que le scénario écrit sous le nouveau ; rien de coché', [l[:3] for l in L] == [['202', '201', False], ['203', '202', False], ['204', '203', False], ['205', '204', False], ['303', '302', False]] and [l[3] for l in L][:2] == ['GARAGE, BUREAU', 'PARKING'] and vue and await p.is_disabled('#nuGo'), (vue, L))
    await p.check('#nu-seq-203 [data-nuc]'); L = await p.evaluate(LISTE)
    check('liste des numéros : une ligne qui prendrait le numéro d’une autre est bloquée, avec la raison', 'C’est aujourd’hui le numéro de la 202, GARAGE, BUREAU. Coche-la aussi' in L[1][3] and await p.is_disabled('#nuGo') and await lire(p, '#nuDit') == '1 numéro à corriger', L[1])
    await p.locator('[data-act=nuTout][data-v="1"]').click(); await p.fill('#nu-seq-303 [data-nun]', '301'); L = await p.evaluate(LISTE)
    check('liste des numéros : « Tout cocher » pour l’épisode ; taper un numéro coche sa ligne', all(l[2] for l in L) and 'C’est aujourd’hui le numéro de la 301, QUAI, QUAI. Change celui-ci.' in L[4][3] and not any('⚠' in l[3] for l in L[:4]) and await p.is_disabled('#nuGo'), L)
    faux = []
    for n in ('', 'bis', '303', '202', '302 B'): await p.fill('#nu-seq-303 [data-nun]', n); faux.append((await p.evaluate(LISTE))[4][3])
    check('liste des numéros : numéro vide, sans chiffre, inchangé ou choisi deux fois : refusé ; numéro libre : accepté', 'Tape le nouveau numéro' in faux[0] and 'commence par un chiffre' in faux[1] and 'déjà son numéro' in faux[2] and 'Même nouveau numéro que la 203' in faux[3] and '⚠' not in faux[4], faux)
    check('liste des numéros : rien n’est écrit avant l’accord', await g.google(ETAT) == avant and await p.inner_text('#nuGo') == 'RENUMÉROTER 5 SÉQUENCES', await p.inner_text('#nuGo'))
    await p.fill('#nu-seq-303 [data-nun]', '302'); await p.click('#nuGo'); ok = await attendre(p, '#main', 'Rien à vérifier')
    check('renuméroté : chaque séquence a le numéro du scénario, le reste de sa ligne n’a pas changé', ok and await g.google(NUMEROS) == '1 2 3 4 4 B 201 202 203 204 301 302 307 311 BIS' and await g.google("M.seq('203').DECOR + M.seq('302').ACTION") == 'COMMISSARIATLEA vide la valise.', (ok, await g.google(NUMEROS)))
    check('renuméroté : annoncé, et le curseur est en haut de l’écran', '5 séquences renumérotées' in await lire(p, '#webToast') and await p.evaluate("document.activeElement.id") == 'nuT', await p.evaluate("document.activeElement.outerHTML.slice(0, 90)"))
    await aller(p, 'seq-203'); check('renuméroté : la question suit sa séquence, et l’avis disparaît', await attendre(p, '#main', 'Quelle table') and await p.locator('.sband .ecartbox').count() == 0)
    await aller(p, 'projet'); check('renuméroté : plus rien dans À vérifier', 'numéros décalés' not in await lire(p, '#main'), await lire(p, '#main'))

    # une seule ligne dans l'Historique ; annulée, les numéros d'avant reviennent et l'app les signale de nouveau
    await aller(p, 'journal'); l = p.locator('#jList .jrow', has_text='renumérot').first; b = l.locator('[data-act=webJAnnuler]'); t = await l.inner_text(); await b.click(); await b.click()
    ok = await g.google_devient(f'{ETAT} === {json.dumps(avant)}'); await aller(p, 'seq-204')
    check('renumérotation annulée depuis l’Historique : numéros et question reviennent', ok and '202 → 201' in t and await attendre(p, '#main', 'Quelle table') and await attendre(p, '.sband .ecartbox', 'Numéro à vérifier'), (ok, t))

    # quelqu'un écrit dans le Sheet pendant la saisie : refusé, rien n'est écrit, et les cases cochées restent
    await aller(p, 'numeros'); await p.locator('[data-act=nuTout][data-v="1"]').click(); await g.google("M.onglets.DEPOUILLEMENT.ecrire(M.seq('205')._ligne, 1, '206')"); await p.click('#nuGo')
    ok = await attendre(p, '.nupage .log.err', r'\S'); await p.wait_for_timeout(500); L = await p.evaluate(LISTE)
    check('renuméroter : un numéro changé entre-temps dans le Sheet arrête tout, la liste est relue et ce qui était coché le reste', ok and await g.google("M.seq('202').DECOR") == 'GARAGE' and [l[0] for l in L] == ['202', '203', '204', '206', '303'] and [l[2] for l in L][:3] == [True] * 3, (await lire(p, '#main'), L))

    # téléphone : textes, cibles et largeur ; contributeur : l'avis sans le bouton, et rien à changer
    t = await g.ouvrir(ADMIN, TEL); await aller(t, 'numeros'); await t.locator('[data-act=nuTout][data-v="1"]').click(); m = await t.evaluate(MESURE, [12.5, True])
    check('liste des numéros, téléphone : textes d’au moins 12,5 px, commandes de 44 px, rien ne dépasse', not m['petits'] and not m['bas'] and m['depasse'] <= 0, m)
    c = await g.ouvrir(CONTRIB, TEL); await aller(c, 'seq-203'); avis = await lire(c, '.sband .ecartbox'); n = await c.locator('a[href="#numeros"]').count(); await aller(c, 'numeros')
    check('numéros décalés, contributeur : l’avis sans le bouton, l’écran est réservé', 'numéro à vérifier' in avis and n == 0 and 'réservé aux administrateurs' in await lire(c, '#main'), (avis, n))

async def dates_a_verifier(g):
    """le tableau est décalé et un PDT arrive : il donne la date d'une autre séquence ; un lien fait à la main est sûr"""
    await g.google(DECALER); p = await g.ouvrir(ADMIN); await aller(p, 'tournage')
    await deposer_pdt(p, 'PDT 3.0.pdf', 'pdt-3.0.pdf'); await p.wait_for_selector('.pvers'); t = await lire(p, '.pvers')
    check('PDT à relire : les séquences dont il écrit un autre décor sont nommées', '2 séquences n’ont pas le même décor dans ce pdt et dans le dépouillement' in t and '202 : parking dans ce pdt, garage, bureau dans le dépouillement' in t and '203 : commissariat dans ce pdt, parking dans le dépouillement' in t, t)
    for n, a in (('12pel', '204'), ('307A', '307'), ('307C', '307')):
        x = p.locator('.pver', has_text=n); await x.locator('select').select_option(label='Autre séquence…'); await x.locator('input').fill(a); await p.keyboard.press('Enter'); await p.wait_for_timeout(100)
    await appliquer_pdt(p); await g.google_devient('!!M.onglets.PDT && M.onglets.PDT.dernR() > 5'); await p.wait_for_timeout(400); await aller(p, 'tournage')
    t, j = await lire(p, '.tavis'), re.sub(r'\s+', ' ', await p.locator('table.tj tbody', has_text='19 janv').inner_text())
    check('Tournage : les dates à vérifier sont comptées en haut', '2 séquences ont une date à vérifier' in t and 'le scénario n’a pas la même séquence' in t and 'voir les numéros' in t, t)
    check('Tournage par jour : le décor du PDT à côté du nôtre ; un lien fait à la main n’est pas mis en doute', re.search(r'GARAGE ↳ BUREAU.{0,3}À VÉRIFIER.{0,3}PARKING dans le PDT', j) and re.search(r'PARKING.{0,3}À VÉRIFIER.{0,3}COMMISSARIAT dans le PDT', j) and '202 ?' in j and '203 ?' in j and re.search(r'\b204\b(?! \?)', j), j)
    await aller(p, 'tournage-decor'); L = {l.split(' ')[0]: l for l in [re.sub(r'\s+', ' ', x) for x in await p.locator('table.tj tbody tr').all_inner_texts()] if '19 janv' in l}
    check('Tournage par décor : la date à vérifier est marquée, celle du lien fait à la main ne l’est pas', sorted(L) == ['COMMISSARIAT', 'GARAGE', 'PARKING'] and 'À VÉRIFIER' in L['GARAGE'] and 'À VÉRIFIER' in L['PARKING'] and 'À VÉRIFIER' not in L['COMMISSARIAT'], L)
    dates = {}
    for h in ('seq-203', 'seq-204', 'decor-paris-parking', 'decor-paris-commissariat'): await aller(p, h); dates[h] = 'à vérifier' in re.sub(r'(?i)numéros? à vérifier', '', await p.locator('#main').evaluate('e => e.textContent')).lower()
    check('page de la séquence et fiche décor : même marque', dates == {'seq-203': True, 'seq-204': False, 'decor-paris-parking': True, 'decor-paris-commissariat': False}, dates)

    await aller(p, 'decors'); await p.click('[data-act=decMode][data-val=tour]'); t, L = await lire(p, '.tavis'), {v[0]: dict(v[2]) for v in await p.evaluate(VILLES)}['LYON']
    check('Décors par lieu tournage : la ville qui est peut-être celle d’une autre séquence est dite, pas celle d’un lien fait à la main', '1 séquence a une ville à vérifier' in t and 'la ville est peut-être celle d’une autre' in t and L == {'COMMISSARIAT · PARIS': '204', 'GARAGE · LYON': '202 ? (numéro à vérifier)'}, (t, L))

    # une FDS cite un numéro décalé : son décor n'est pas celui de la ligne
    await g.google("{ const D = M.onglets.DEPOUILLEMENT; D.ecrire(M.seq('4 B')._ligne, D.txt()[0].indexOf('SEQUENCE') + 1, '4 C'); D.ecrire(M.seq('205')._ligne, D.txt()[0].indexOf('SEQUENCE') + 1, '201'); }")
    await revenir(p); await p.wait_for_timeout(700); await aller(p, 'tournage'); await p.locator('a[href^="#fds-"]').first.click(); await p.wait_for_selector('.view-title'); t = await lire(p, '#main')
    check('FDS : les numéros qui mènent peut-être à une autre séquence sont dits en tête de page', re.search(r'201.{0,80}', t.split('note à l’équipe')[0]) and 'numéro' in t.split('note à l’équipe')[0], t[:700])

    # numéros remis d'accord : toutes les marques partent
    await g.google("{ const D = M.onglets.DEPOUILLEMENT, c = D.txt()[0].indexOf('SEQUENCE') + 1, n = { 201: '204', 202: '201', 203: '202', 204: '203', 303: '302', '4 C': '4 B' }; D.objets().filter(l => n[l.SEQUENCE]).forEach(l => D.ecrire(l._ligne, c, n[l.SEQUENCE])); }")
    await revenir(p); await p.wait_for_timeout(700); await aller(p, 'tournage'); t = await p.locator('#main').evaluate('e => e.textContent')
    check('numéros d’accord : plus aucune date à vérifier', 'à vérifier' not in t.lower() and await p.locator('.tavis').count() == 0, t[:600])

async def import_decale(g):
    p = await g.ouvrir(ADMIN); await tout_remplacer(p, 'Ancien tableau.xlsx', tableau_decale()); t = await lire(p, '#impNumeros')
    check('import : les numéros du tableau qui ne sont pas ceux du scénario sont annoncés dans l’aperçu', '5 numéros de ce tableau à vérifier' in t and re.search(r'séq\. 203 · parking[^:]*: dans le scénario, commissariat, bureau', t) and re.search(r'séq\. 205 · commissariat[^:]*: pas dans le scénario', t), t)
    await p.click('#impRemplacer'); await p.click('#impRemplacer'); await p.wait_for_selector('#impRes #impNumeros'); t = await lire(p, '#impNumeros'); await p.click('#impNumeros a[href="#numeros"]'); await p.wait_for_selector('#nuGo')
    check('import : après le remplacement, le résultat mène à la liste des numéros', '5 numéros à vérifier' in t and [l[1] for l in await p.evaluate(LISTE)] == ['201', '202', '203', '204', '302'], t)


# ---------- villes de tournage (version 22) : Décors « Par lieu tournage », filtre du tableau ----------
VILLES = """() => [...document.querySelectorAll('section.ville')].map(v => [v.querySelector('h2').textContent, v.querySelector('.vhead > .num').textContent,
    [...v.querySelectorAll('.drow2')].map(d => [d.querySelector('.dn').textContent + ' · ' + (d.querySelector('.dm').textContent.match(/Lieu : ([A-Z]+)/) || [])[1], [...d.querySelectorAll('.seqlink')].map(x => x.textContent).join(' ')])])"""
VILLES_PDT = [('1', 'GRENOBLE'), ('2', 'Grenoble'), ('3', 'GRENOBLE'), ('201', 'ROUEN'), ('4', 'LYON ?'), ('4 B', 'LYON ?'), ('202', 'LYON'), ('203', ''), ('301', 'XXX (Suisse)'), ('307', 'XXX (Suisse)'), ('307', 'ROUEN'), ('302', 'XXX (Suisse)'), ('311 BIS', '')]
METTRE_PDT = "M.ajouterOnglet('PDT', %s)" % json.dumps([['SEQUENCE', 'DATE', 'JOUR', 'VILLE', 'NUMERO PDT', 'DECOR PDT', 'PAGES', 'NOTE', 'VERSION', 'FICHIER', 'CLE FICHIER']]
    + [[n, f'{4 + i:02}/01/2027', f'J{i + 1}', v, n, '', '', '', '3.0', 'PDT 3.0.pdf', 'cle'] for i, (n, v) in enumerate(VILLES_PDT)])
LIGNES = "() => [...document.querySelectorAll('table.dep tr[data-h] .rowl')].map(e => e.textContent.trim())"

async def villes_tournage(g):
    vues = lambda pg: pg.locator('[data-act=decMode]').all_text_contents()
    async def voir(pg, vue): await aller(pg, 'decors'); await pg.click(f'[data-act=decMode][data-val={vue}]')
    async def filtrer(sel, texte):
        o = p.locator(sel + ' option'); await p.select_option(sel, index=next(i for i, x in enumerate(await o.all_text_contents()) if x.startswith(texte)))
    p = await g.ouvrir(ADMIN); await aller(p, 'sequences'); n = await p.locator('#fVilleTour').count(); await aller(p, 'decors'); v = await vues(p)
    check('sans PDT : pas de vue ni de filtre par ville de tournage', n == 0 and v == ['Par lieu scénario', 'Par épisode'], (n, v))
    await g.google(METTRE_PDT); await revenir(p); await p.wait_for_selector('[data-act=decMode][data-val=tour]'); v = await vues(p); await voir(p, 'tour'); L = await p.evaluate(VILLES)
    check('Décors : « Par lieu scénario », « Par lieu tournage », « Par épisode »', v == ['Par lieu scénario', 'Par lieu tournage', 'Par épisode'], v)
    check('par lieu tournage : les villes écrites dans le PDT (majuscules ou non), un décor tourné dans deux villes est dans les deux, les séquences sans ville à la fin', L == [
        ['GRENOBLE', '2 décors · 3 séq.', [['GARAGE · LYON', '1 2'], ['RUE · LYON', '3']]],
        ['XXX (Suisse)', '3 décors · 3 séq.', [['HOTEL · GAND', '302'], ['QUAI · GAND', '301'], ['RUE · GAND', '307']]],
        ['LYON ?', '1 décor · 2 séq.', [['APPARTEMENT LEA · LYON', '4 B 4']]],
        ['ROUEN', '2 décors · 2 séq.', [['GARAGE · LYON', '201'], ['RUE · GAND', '307']]],
        ['LYON', '1 décor · 1 séq.', [['PARKING · PARIS', '202']]],
        ['Ville non renseignée', '2 décors · 3 séq.', [['COMMISSARIAT · PARIS', '203 204'], ['HOTEL · GAND', '311 BIS']]]], L)
    t = await lire(p, '.view-title'); await p.fill('#decQ', 'gar'); await p.wait_for_timeout(300)
    check('par lieu tournage : villes et décors comptés une fois, y compris avec un mot cherché', '5 villes · 8 décors' in t and '2 villes · 1 décor' in await lire(p, '.view-title') and [x[0] for x in await p.evaluate(VILLES)] == ['GRENOBLE', 'ROUEN'], (t, await lire(p, '.view-title')))
    await p.fill('#decQ', ''); await p.wait_for_timeout(300); await filtrer('#decVilleSel', 'ROUEN'); t, L = await lire(p, '.view-title'), [x[0] for x in await p.evaluate(VILLES)]; await p.select_option('#epSel', '2'); await p.wait_for_timeout(150); L2 = [x[0] for x in await p.evaluate(VILLES)]
    await p.select_option('#epSel', '1'); await p.wait_for_timeout(150); L1 = [x[0] for x in await p.evaluate(VILLES)]; await p.select_option('#epSel', ''); await p.wait_for_timeout(150)
    check('par lieu tournage : une seule ville choisie ; elle le reste dans un épisode qui y tourne, et le filtre tombe dans un autre', 'rouen · 2 décors' in t and L == L2 == ['ROUEN'] and L1 == ['GRENOBLE', 'LYON ?'], (t, L, L2, L1))

    await aller(p, 'chiffres'); await p.locator('[data-act=goRegion]', has_text='BELGIQUE').first.click(); await p.wait_for_selector('.dvues'); v, t = await p.locator('[data-act=decMode][aria-pressed=true]').text_content(), await lire(p, '.view-title')
    check('Chiffres : une région mène à ses décors par lieu scénario, même si l’autre vue était choisie', v == 'Par lieu scénario' and 'belgique' in t and [x[0] for x in await p.evaluate(VILLES)] == ['GAND'], (v, t))

    # la vue choisie est gardée ; « suivant » d'une fiche décor suit son ordre, chaque décor une fois
    await p.reload(); await g.entrer(p); await aller(p, 'decors'); garde = await p.locator('[data-act=decMode][aria-pressed=true]').get_attribute('data-val'); await p.click('.drow2 summary'); await p.click('.drow2[open] .dbody p a'); ordre = []
    while len(ordre) < 12:
        await p.wait_for_selector('.dband h1'); ordre.append(await p.inner_text('.dband h1')); s = p.locator('.dpager a[title^="Décor suivant"]')
        if not await s.count(): break
        await s.click(); await p.wait_for_timeout(120)
    check('par lieu tournage : vue gardée à la prochaine ouverture, et parcourue de fiche en fiche', garde == 'tour' and ordre == ['GARAGE', 'RUE', 'HOTEL', 'QUAI', 'RUE', 'APPARTEMENT LEA', 'PARKING', 'COMMISSARIAT'], (garde, ordre))

    # tableau : la ville limite le menu des décors, et le lieu limite celui des villes
    await aller(p, 'sequences'); menu = await p.locator('#fVilleTour option').all_text_contents(); await filtrer('#fVilleTour', 'XXX'); L, t, D = await p.evaluate(LIGNES), await lire(p, '.activef'), await p.locator('#fDecor option').all_text_contents()
    check('tableau : filtre « Ville de tournage »', menu == ['Toutes les villes de tournage', 'GRENOBLE · 3 séq.', 'XXX (Suisse) · 3 séq.', 'LYON ? · 2 séq.', 'ROUEN · 2 séq.', 'LYON · 1 séq.', 'Ville non renseignée · 3 séq.'] and L == ['301', '302', '307'] and 'ville de tournage : xxx (suisse) · 3 séquences sur 13' in t and D == ['Tous les décors', 'HOTEL', 'QUAI', 'RUE'], (menu, L, t, D))
    await p.select_option('#epSel', '1'); await p.wait_for_timeout(150); a = [await p.locator('#fVilleTour option:checked').text_content(), await p.evaluate(LIGNES)]; await p.select_option('#epSel', ''); await p.click('.activef [data-act=clearFilters]'); b = [await p.input_value('#fVilleTour'), len(await p.evaluate(LIGNES))]
    check('tableau : la ville choisie reste écrite dans un épisode qui n’y tourne pas ; « Tout afficher » l’enlève', a == ['XXX (Suisse) · 0 séq.', []] and b == ['', 13], (a, b))
    await filtrer('#fVille', 'LYON'); menu = await p.locator('#fVilleTour option').all_text_contents(); await p.select_option('#fDecor', label='RUE'); await filtrer('#fVilleTour', 'ROUEN'); t = await lire(p, '.activef'); await filtrer('#fVille', 'Tous'); await filtrer('#fVilleTour', 'Ville non'); L, t2 = await p.evaluate(LIGNES), await lire(p, '.activef')
    check('tableau : lieu et ville se combinent ; un décor qui n’est pas tourné dans la ville choisie n’est plus filtré', menu == ['Toutes les villes de tournage', 'GRENOBLE · 3 séq.', 'LYON ? · 2 séq.', 'ROUEN · 1 séq.'] and 'lieu : lyon · ville de tournage : rouen · 1 séquence sur 13' in t and 'décor' not in t and L == ['203', '204', '311 BIS'] and 'ville de tournage : non renseignée' in t2, (menu, t, L, t2))
    await filtrer('#fVille', 'PARIS'); await voir(p, 'ep'); await p.locator('table.mtable tr', has_text='GARAGE').first.locator('.mcb').first.click(); await p.wait_for_selector('table.dep'); L, t = await p.evaluate(LIGNES), await lire(p, '.activef')
    check('par épisode : un nombre mène à ses séquences, même si le tableau était filtré', L == ['1', '2'] and 'lieu' not in t and 'ville' not in t, (L, t))

    # téléphone : trois noms lisibles, filtres sur une colonne, dernier bouton à l'écran
    for largeur in (390, 320):
        c = await g.ouvrir(CONTRIB, dict(TEL, viewport={'width': largeur, 'height': 664})); await voir(c, 'tour'); m = await c.evaluate(MESURE, [12.5, True]); n = await c.locator('.dvues button').evaluate_all("L => L.filter(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= innerWidth).length"); bas = []
        for h, nom in (('decors', 'decors'), ('sequences', 'table')):
            await aller(c, h); await c.click(f'[data-act=sheet][data-val={nom}]'); await c.wait_for_timeout(250)
            bas.append(await c.evaluate("() => { const f = document.querySelector('.fsheet.open'), b = f.querySelector('.sfoot .btn').getBoundingClientRect(); return [f.scrollWidth <= f.clientWidth, b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, f.innerText.includes('VILLE DE TOURNAGE')]; }")); await c.click('.fsheet.open .sfoot .btn')
        check(f'téléphone de {largeur} px : les trois vues et les filtres tiennent dans l’écran', n == 3 and bas == [[True] * 3] * 2 and not m['petits'] and not m['bas'] and m['depasse'] <= 0, (n, bas, m))

    # le PDT suivant n'écrit plus de ville : la vue et le filtre disparaissent, tout est de nouveau affiché
    await aller(p, 'sequences'); await p.click('.activef [data-act=clearFilters]'); await p.select_option('#epSel', ''); await filtrer('#fVilleTour', 'LYON ?'); await g.google("M.onglets.PDT.txt().forEach((l, i) => { if (i) M.onglets.PDT.ecrire(i + 1, 4, ''); })"); await revenir(p)
    ok = await p.wait_for_function("() => !document.getElementById('fVilleTour')"); n = len(await p.evaluate(LIGNES)), await p.locator('#fDecor optgroup option').count(); await aller(p, 'decors'); v = await vues(p)
    check('PDT sans ville : la vue et le filtre partent, rien ne reste caché', ok and n == (13, 8) and v == ['Par lieu scénario', 'Par épisode'], (n, v))


# ---------- carte « À vérifier » ----------
async def a_verifier(g):
    await g.google("""{ const D = M.onglets.DEPOUILLEMENT, H = D.txt()[0], n = D.dernR() + 1;
      D.ecrire(n, 1, '4B'); D.ecrire(n, H.indexOf('DECOR') + 1, 'RUE');
      D.ecrire(3, H.length + 2, 'Texte perdu'); D.ecrire(5, H.length + 2, 'Autre texte perdu');
      for (const l of D.objets()) if (l.DECOR === 'GARAGE') D.ecrire(l._ligne, H.indexOf('DECOR') + 1, 'ATELIER MOTO');
      M.appel('admin@test.fr', 'poserQuestion', { seq: '398', question: 'Le canapé reste-t-il ?', pour: ['DECO'] }); }""")
    p = await g.ouvrir(ADMIN); await aller(p, 'projet'); await p.wait_for_selector('#aVerifier'); t = await lire(p, '#aVerifier')
    check('À vérifier : numéro en double et textes sans titre de colonne', re.search(r'4 ?b et 4 ?b', t) and '2 textes dans une colonne sans titre' in t, t)
    fiche = p.locator('.pver', has_text='GARAGE'); check('À vérifier : pas de choix par défaut pour une fiche décor détachée', await fiche.locator('button').is_disabled())
    await fiche.locator('select').select_option(label=next(o for o in await fiche.locator('option').all_text_contents() if 'ATELIER MOTO' in o)); await fiche.locator('button').click()
    check('À vérifier : la fiche décor suit le décor choisi', await g.google_devient("M.onglets.DECORS.txt().some(l => l[1] === 'ATELIER MOTO' && l[2] === '1 rue Inventée, 69000 Lyon')"))
    q = p.locator('.pver', has_text='Le canapé'); await q.locator('select').select_option('302'); await q.locator('button').click()
    check('À vérifier : la question suit la séquence choisie', await g.google_devient("M.onglets.QUESTIONS.txt().some(l => l.includes('302'))"))
    c = await g.ouvrir(CONTRIB); await aller(c, 'projet')
    check('À vérifier : réservé aux administrateurs', await c.locator('#aVerifier').count() == 0)


# ---------- rien de tapé ne se perd ----------
GARAGE = """(() => {   // six séquences de plus au garage, épisode 2 : le décor en a neuf
    const D = M.onglets.DEPOUILLEMENT, h = D.txt()[0];
    for (let i = 0; i < 6; i++) { const L = { SEQUENCE: String(210 + i), EFFET: 'INT / JOUR', LIEU: 'LYON', DECOR: 'GARAGE', 'SOUS-DECOR': i < 5 ? 'BUREAU' : '', ACTION: 'Action ' + i, MEUBLAGE: 'Bureau métal.', ACCESSOIRES: 'Objet ' + i, 'QUESTIONS MES': i < 3 ? 'Question ' + i + ' ?' : '' }, r = D.dernR() + 1;
      Object.keys(L).forEach(k => { if (L[k]) D.ecrire(r, h.indexOf(k) + 1, L[k]); }); }
  })()"""
CARTES = "() => ({ ouvertes: [...document.querySelectorAll('.fcarte[open] > summary > h3')].map(x => x.textContent), sous: (document.querySelector('.fsous [aria-pressed=true]') || { dataset: {} }).dataset.val, y: Math.round(scrollY), focus: document.activeElement.getAttribute('href') })"

async def fiche_decor(g):
    """version 19 : page d'un décor en cartes repliables"""
    await g.google(GARAGE); p = await g.ouvrir(ADMIN); await aller(p, 'decor-lyon-garage')
    carte = lambda nom: p.locator('.fcarte', has=p.locator('h3', has_text=re.compile('^' + nom + '$')))
    r = await p.evaluate(CARTES); t = await lire(p, '.fneeds')
    check('décor de neuf séquences : les cartes sont fermées au départ, questions comprises (il y en a quatre)', r['ouvertes'] == [], r)
    check('carte fermée : début de ce qui est écrit et nombre de textes', 'bureau métal.' in t and '7 textes' not in t and await lire(p, '#' + await carte('MEUBLAGE').get_attribute('id') + ' .fcn') == '2 textes', t[:300])
    check('épisode fermé : ses numéros restent des liens', await p.locator('.fepn .seqlink:visible').count() == 9 and not await p.get_by_text('Tout ouvrir').count())
    # le sous-décor choisi vaut pour toute la page
    await p.locator('.fsous button', has_text='BUREAU').click(); await carte('ACCESSOIRES').locator('summary').click()
    r = await p.evaluate("() => ({ num: [...document.querySelectorAll('.fepn .seqlink')].map(x => x.textContent), sous: document.querySelectorAll('.nsub').length, onglet: document.querySelector('.fneeds').innerText })")
    check('sous-décor choisi : besoins et séquences de ce sous-décor seulement', r['num'] == ['2', '201', '210', '211', '212', '213', '214'] and not r['sous'] and 'Établi' not in r['onglet'] and 'Agenda.' in r['onglet'], r)
    # une séquence, puis retour : la page est retrouvée comme elle était
    await p.set_viewport_size({'width': 1360, 'height': 500}); await p.evaluate("addEventListener('click', () => { window.Y = Math.round(scrollY); }, true)"); await p.locator('.fcarte[open] .seqlink', has_text='212').click(); await p.wait_for_selector('.sband')
    haut = await p.evaluate('scrollY'); await p.go_back(); await p.wait_for_selector('.fgrid'); r = await p.evaluate(CARTES)
    check('retour d’une séquence : même endroit, mêmes cartes ouvertes, même sous-décor, focus sur le numéro', not haut and r == {'ouvertes': ['ACCESSOIRES'], 'sous': 'bureau', 'y': await p.evaluate('Y'), 'focus': '#seq-212'} and r['y'] > 100, r)
    # fiche décor : modifier, annuler, enregistrer ; le message ne suit pas sur un autre décor
    await p.click('#fc-lieu > summary'); await p.click('[data-act=editDecor]'); await p.click('[data-act=cancelDecor]')
    check('« Annuler » laisse la carte ouverte', await p.locator('#fc-lieu [data-act=editDecor]').is_visible())
    await p.click('[data-act=editDecor]'); await p.fill('#df-parking', 'Quai B'); await p.click('#dfSave'); await attendre(p, '#dfMsg', 'Écrit dans le dépouillement')
    check('fiche enregistrée : message et texte dans la carte', 'quai b' in await lire(p, '#fc-lieu') and await g.google("M.onglets.DECORS.txt().some(l => l.includes('Quai B'))"), await lire(p, '#fc-lieu'))
    await aller(p, 'decor-paris-commissariat'); r = await p.evaluate(CARTES)
    check('autre décor, deux séquences : tout est ouvert sauf la fiche, sans le message d’avant', 'MEUBLAGE' in r['ouvertes'] and 'Fiche décor' not in r['ouvertes'] and not await p.locator('#dfMsg').count(), r)
    await aller(p, 'decor-lyon-garage'); r = await p.evaluate(CARTES); check('décor rouvert plus tard : cartes et sous-décor repartent de zéro', r['ouvertes'] == [] and r['sous'] == '', r)
    # adresse lue dans une FDS : écrite d'un clic ; la réponse, bonne ou mauvaise, se voit sur la page de la FDS
    await g.google("{ const F = M.onglets.DECORS; F.ecrire(2, F.txt()[0].indexOf('ADRESSE') + 1, ''); pannes.push({ action: 'ficheDecor', quoi: 'html', fois: 9 }); }"); await revenir(p); await p.wait_for_timeout(600)
    await aller(p, 'fds'); await p.locator('a[href^="#fds-"]').first.click(); b = p.locator('[data-act=useAddr]'); await b.click(); rate = await attendre(p, '#webToast', 'La fiche n’est pas enregistrée', 30000)
    await g.google('pannes.length = 0'); await b.click(); ok = await attendre(p, '#webToast', 'Adresse écrite dans la fiche du décor GARAGE')
    check('adresse d’une FDS : l’échec est dit, puis l’écriture', rate and ok and await b.count() == 0 and await g.google("M.onglets.DECORS.txt()[1].includes('1 rue Inventée, 69000 Lyon')"), (rate, ok, await lire(p, '#webToast')))
    # téléphone
    t = await g.ouvrir(CONTRIB, TEL); await aller(t, 'decor-lyon-garage')
    check('téléphone : besoins déco d’abord, sous-décors dans un menu', await t.locator('.fneeds').is_visible() and await t.locator('.fseqs').is_hidden() and await t.locator('.fsous').is_hidden() and await t.locator('#fSous option').all_inner_texts() == ['Tout le décor (9)', 'BUREAU (7)', 'ATELIER (1)', 'Sans sous-décor (1)'], await t.locator('#fSous option').all_inner_texts())
    await t.select_option('#fSous', 'bureau'); await t.click('[data-act=ficheTab][data-val=seq]'); await t.locator('.fep summary').last.click(); await t.locator('.fseq').last.click(); await t.wait_for_selector('.sband'); await t.go_back(); await t.wait_for_selector('.fgrid')
    check('téléphone, retour d’une séquence : même onglet, même sous-décor, épisode resté ouvert', await t.locator('.fseqs').is_visible() and await t.input_value('#fSous') == 'bureau' and await t.locator('.fseq:visible').count() == 6, await t.locator('.fseq:visible').count())

async def tableau(g):
    """version 19 : une case se modifie d'un clic, la place est gardée au retour d'une séquence, le tableau prend toute la largeur"""
    await onglet_questions(g)
    await g.google(GARAGE); p = await g.ouvrir(ADMIN); await aller(p, 'sequences')
    place = "() => { const w = document.querySelector('.tablewrap.big'); return [w.scrollTop, w.scrollLeft].map(Math.round).concat(document.activeElement.getAttribute('href')); }"
    colonne = lambda nom: p.evaluate("n => [...document.querySelectorAll('table.dep th')].findIndex(x => x.textContent === n)", nom)
    case = lambda seq, i: p.locator(f'#row-seq-{seq} td').nth(i)
    await p.evaluate("() => { const w = document.querySelector('.tablewrap.big'); w.scrollTop = 300; w.scrollLeft = 200; }")
    await p.click('#row-seq-201 .rowl'); await p.wait_for_selector('.sband'); await p.go_back(); await p.wait_for_selector('table.dep')
    check('retour d’une séquence : le tableau est au même endroit, focus sur le numéro', await p.evaluate(place) == [300, 200, '#seq-201'], await p.evaluate(place))
    await p.click('#row-seq-201 .rowl'); await p.wait_for_selector('.sband'); await p.click('#tabs a[data-v=sequences]'); await p.wait_for_selector('table.dep')
    check('… par l’onglet Dépouillement aussi', (await p.evaluate(place))[:2] == [300, 200], await p.evaluate(place))
    await p.click('#row-seq-201 .rowl'); await p.wait_for_selector('.sband'); await p.evaluate("location.hash = '#seq-311BIS'"); await p.wait_for_timeout(150); await p.evaluate("location.hash = '#sequences'"); await p.wait_for_selector('table.dep')
    check('… et la dernière séquence vue est à l’écran', await p.evaluate("() => { const r = document.querySelector('#row-seq-311BIS').getBoundingClientRect(), w = document.querySelector('.tablewrap.big').getBoundingClientRect(); return r.top >= w.top && r.bottom <= w.bottom + 1; }"))
    await aller(p, 'questions'); await aller(p, 'sequences'); check('par un autre onglet : le tableau repart du haut', await p.evaluate(place) == [0, 0, None], await p.evaluate(place))
    # clic sur une case
    i = await colonne('ACCESSOIRES'); await case('202', i).click(); await p.wait_for_function("document.activeElement.id === 'crTexte'")
    check('clic sur une case : fenêtre de cette case, texte prêt à modifier, ni séquence ni colonne à choisir', 'accessoires' in await lire(p, '#wmTitre') and 'séq. 202' in await lire(p, '#wmSous') and await p.input_value('#crTexte') == 'Thermos.' and not await p.locator('#crSeq, #crCol').count(), await lire(p, '#webModal'))
    await p.fill('#crTexte', 'Thermos, plaid.'); await p.click('#crSend')
    check('case modifiée : écrite dans le Sheet, affichée, notée dans l’historique', await g.google_devient("M.seq('202').ACCESSOIRES === 'Thermos, plaid.'") and await attendre(p, '#row-seq-202', 'plaid') and await g.google('M.onglets.JOURNAL.objets().length') == 1)
    await case('203', i).click(); await p.fill('#crTexte', 'Autre'); await p.click('[data-act=webCrSeq]')
    check('« Ouvrir la séquence » avec un texte tapé : question avant de le perdre', await attendre(p, '#webModal', 'Abandonner la saisie')); await p.click('[data-act=webFenAbandon]')
    await p.wait_for_selector('.sband'); check('… puis la séquence s’ouvre, rien n’est écrit', await p.evaluate('location.hash') == '#seq-203' and await g.google("M.seq('203').ACCESSOIRES") == 'Dossier.')
    await aller(p, 'sequences'); await case('202', await colonne('DATE TOURNAGE')).click(); await p.wait_for_selector('.sband')
    check('clic sur une case qui ne se modifie pas (date de tournage) : la séquence s’ouvre', await p.evaluate('location.hash') == '#seq-202')
    await aller(p, 'sequences'); await case('202', i).dblclick(position={'x': 20, 'y': 14}, delay=30); await p.wait_for_timeout(100); await p.keyboard.press('Escape')
    b = await case('1', i).bounding_box(); await p.mouse.move(b['x'] + 10, b['y'] + 12); await p.mouse.down(); await p.mouse.move(b['x'] + 70, b['y'] + 14, steps=4); await p.mouse.up(); await p.wait_for_timeout(100)
    check('texte sélectionné dans une case : aucune fenêtre ne s’ouvre', await p.evaluate('String(getSelection()).length') > 3 and await p.locator('#webModal').is_hidden())
    # largeur
    for l in (1700, 1000):
        await p.set_viewport_size({'width': l, 'height': 800}); r = await p.evaluate("[document.querySelector('.tablewrap.big').getBoundingClientRect().width, document.documentElement.scrollWidth - innerWidth, document.querySelector('.searchbox').getBoundingClientRect().left - document.querySelector('.view-title').getBoundingClientRect().left]")
        check(f'fenêtre de {l} px : le tableau prend la largeur, la page ne défile pas de côté', r[0] >= l - 50 and r[1] <= 0 and abs(r[2]) < 12, r)
    # contributeur : une demande
    c = await g.ouvrir(CONTRIB); await aller(c, 'sequences'); await c.locator('#row-seq-203 td').nth(i).click(); await c.fill('#crTexte', 'Dossier rouge.'); await c.click('#crSend')
    check('contributeur : le clic sur une case prépare une demande', await g.google_devient('!!M.onglets.SOUMISSIONS && M.onglets.SOUMISSIONS.objets().length === 1') and await g.google("M.seq('203').ACCESSOIRES") == 'Dossier.')


async def saisie_gardee(g):
    p = await g.ouvrir(ADMIN); await aller(p, 'decor-lyon-garage')
    await p.click('#fc-lieu > summary'); await p.click('[data-act=editDecor]'); await p.fill('#df-notes', 'Note en cours')
    await g.google("M.onglets.DEPOUILLEMENT.ecrire(2, 7, 'Action changée dans le Sheet'); appels.length = 0"); await revenir(p)
    ok = await g.google_devient("appels.some(a => a.action === 'projet' && a.reponse)"); await p.wait_for_timeout(400)
    check('fiche décor en cours de saisie : gardée quand le Sheet est relu', ok and await p.input_value('#df-notes') == 'Note en cours')
    await p.click('[data-act=saveDecor]'); ok = await g.google_devient("M.onglets.DECORS.txt()[1][7] === 'Note en cours'")
    check('fiche décor : seul le champ modifié est envoyé', ok and await g.google("Object.keys(appels.filter(a => a.action === 'ficheDecor').pop().corps.champs)") == ['notes'])
    await aller(p, 'seq-1'); check('le texte changé dans le Sheet est affiché ensuite', await attendre(p, '#main', 'Action changée dans le Sheet'))

    # fenêtre Modifier : Retour, Échap et clic à côté demandent avant de perdre le texte
    await p.locator('[data-act=webModOn]:visible').first.click(); champ = p.locator('#webModal textarea').first; await champ.fill('Un texte tapé')
    for geste, faire in (('Échap', lambda: p.keyboard.press('Escape')), ('clic à côté', lambda: p.mouse.click(5, 450)), ('bouton Retour', lambda: p.evaluate('() => history.back()'))):
        await faire(); demande = await attendre(p, '#webModal', 'Abandonner la saisie', 3000); await p.keyboard.press('Escape'); await p.wait_for_timeout(150)
        check(f'fenêtre Modifier, {geste} : une question avant de perdre le texte', demande and await champ.input_value() == 'Un texte tapé')
    await p.keyboard.press('Escape'); await p.click('[data-act=webFenAbandon]')
    check('fenêtre Modifier abandonnée : rien n’est écrit', await p.locator('#webModal').is_hidden() and await g.google("!appels.some(a => a.action === 'proposerLot')"))


# ---------- réseau : réponse perdue, page d'erreur de Google ----------
async def reseau(g):
    p = await g.ouvrir(ADMIN); await aller(p, 'seq-202')
    await g.google("appels.length = 0; pannes.push({ action: 'proposerLot', quoi: 'apres', fois: 1 })")
    await p.locator('[data-act=webModOn]:visible').first.click(); await p.fill('#webModal textarea[aria-label=ACCESSOIRES]', 'Thermos bleu.'); await p.click('#modSend')
    ok = await g.google_devient("appels.filter(a => a.action === 'proposerLot').length === 2")
    r = await g.google("({ cles: appels.filter(a => a.action === 'proposerLot').map(a => a.corps.cle), texte: M.seq('202').ACCESSOIRES, notes: M.onglets.JOURNAL.objets().length })")
    check('réponse perdue : la demande repart avec la même clé et n’est faite qu’une fois', ok and r['cles'][0] and r['cles'][0] == r['cles'][1] and r['texte'] == 'Thermos bleu.' and r['notes'] == 1, r)

    # le réseau ne revient pas : la saisie reste dans la fenêtre, et l'envoi suivant ne fait la demande qu'une fois
    await aller(p, 'seq-201'); await g.google("appels.length = 0; pannes.push({ action: 'proposerLot', quoi: 'avant', fois: 4 })")
    await p.locator('[data-act=webModOn]:visible').first.click(); champ = p.locator('#webModal textarea[aria-label=NOTES]'); await champ.fill('Vitre à casser.'); await p.click('#modSend')
    dit = await attendre(p, '#modErr', 'ne répond pas', 30000)
    check('réseau coupé : message clair, saisie gardée', dit and await champ.input_value() == 'Vitre à casser.' and await g.google("M.seq('201').NOTES") == '')
    await p.click('#modSend'); ok = await g.google_devient("M.seq('201').NOTES === 'Vitre à casser.'")
    r = await g.google("({ cles: [...new Set(appels.filter(a => a.action === 'proposerLot').map(a => a.corps.cle))].length, notes: M.onglets.JOURNAL.objets().length })")
    check('réseau revenu : « Écrire » aboutit, une seule fois', ok and r == {'cles': 1, 'notes': 2}, r)

    await g.google("pannes.push({ action: 'journal', quoi: 'html', fois: 2 })"); await aller(p, 'journal')
    check('page d’erreur de Google : dite en français', await attendre(p, '#main', 'Google a renvoyé une page d’erreur au lieu de répondre'), await lire(p, '#main'))
    await p.locator('#main [data-act=webJList]').first.click()
    check('… et « Réessayer » suffit', await attendre(p, '#jList', 'Thermos bleu'), await lire(p, '#main'))
    await g.google("appels.length = 0; pannes.push({ action: 'personnes', quoi: 'html', fois: -1 })"); await aller(p, 'personnes')
    dit = await attendre(p, '#main', 'Liste indisponible'); await p.wait_for_timeout(2500)
    check('liste illisible : deux essais, pas de demande en boucle', dit and await g.google("appels.filter(a => a.action === 'personnes').length") == 2, await g.google('appels.map(a => a.action)'))
    await g.google('pannes.length = 0'); await aller(p, 'projet'); await aller(p, 'personnes')
    check('… et l’écran rouvert se lit à nouveau', await attendre(p, '#main', 'contrib@test.fr'), await lire(p, '#main'))

    # la page Projet s'ouvre pendant une relecture lente, qui ne trouve rien de nouveau (les FDS, lues juste avant, ne le sont pas de nouveau)
    await aller(p, 'projet'); await p.click('#webReloadBtn'); await p.wait_for_function('() => !window.__web.fetching'); await aller(p, 'sequences')
    await g.google("pannes.push({ action: 'projet', attente: 700, fois: 1 })"); await revenir(p); await aller(p, 'projet'); pendant = await p.is_disabled('#webReloadBtn')
    await p.wait_for_function('() => !window.__web.fetching'); await p.wait_for_timeout(200)
    check('Projet ouvert pendant une relecture : « Rafraîchir » redevient cliquable quand elle finit', pendant and await p.is_enabled('#webReloadBtn'), pendant)


# ---------- historique complet ----------
async def historique(g):
    await g.google("""for (let i = 0, avant = 'Thermos.'; i < 320; i++) { const texte = 'Thermos n° ' + (i + 1) + '.';
      M.appel('admin@test.fr', 'proposer', { type: 'cellule', seqColonne: 'SEQUENCE', seq: '202', colonne: 'ACCESSOIRES', avant, texte }); avant = texte; }""")
    p = await g.ouvrir(ADMIN); await aller(p, 'journal'); await p.wait_for_selector('#jList .jrow'); n = await p.locator('#jList .jrow').count()
    await p.click('[data-act=webJSuite]'); await p.wait_for_function('n => document.querySelectorAll("#jList .jrow").length > n', arg=n)
    premiere = p.locator('#jList .jrow').last
    check('Historique : les écritures les plus anciennes se chargent à la demande', await p.locator('#jList .jrow').count() == 320 and 'Thermos n° 1.' in await premiere.inner_text(), (n, await premiere.inner_text()))


# ---------- téléphone ----------
VUES = ['recherche', 'sequences', 'seq-202', 'decors', 'decor-lyon-garage', 'questions', 'tournage', 'tournage-decor', 'fds', 'projet', 'chiffres', 'journal']
# textes trop petits, commandes trop basses pour le doigt et largeur qui dépasse, dans l'écran affiché
MESURE = """([mini, doigt]) => {
  const visible = e => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return b.width > 2 && b.height > 2 && c.visibility !== 'hidden'; }, petits = new Set(), bas = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const e = w.currentNode.parentElement, t = w.currentNode.textContent.trim();
    if (t && !e.closest('script, style, option, .sr, .appver') && visible(e) && parseFloat(getComputedStyle(e).fontSize) < mini) petits.add(t.slice(0, 40));
  }
  if (doigt) for (const e of document.querySelectorAll('button, a.btn, select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=file])')) {
    const h = (e.closest('label') || e).getBoundingClientRect().height;   // toucher l'étiquette d'un champ l'ouvre aussi
    if (visible(e) && !e.disabled && h < 43.5) bas.add((e.innerText || e.getAttribute('aria-label') || e.id).trim().slice(0, 40) + ' ' + Math.round(h));
  }
  return { petits: [...petits], bas: [...bas], depasse: document.documentElement.scrollWidth - innerWidth };
}"""

async def lisibilite(g):
    await onglet_questions(g)
    for nom, taille, email in (('ordinateur', ORDI, ADMIN), ('téléphone', TEL, ADMIN), ('téléphone, contributeur', TEL, CONTRIB)):
        p = await g.ouvrir(email, taille); petits, bas, larges = {}, {}, []
        for v in VUES:
            await aller(p, v); await p.evaluate("() => document.querySelectorAll('#main details').forEach(d => { d.open = true; })"); await p.wait_for_timeout(100)
            m = await p.evaluate(MESURE, [12.5, taille is TEL])
            if m['petits']: petits[v] = m['petits']
            if m['bas']: bas[v] = m['bas']
            if m['depasse'] > 0: larges.append(v)
        check(f'{nom} : aucun texte sous 12,5 px', not petits, petits)
        check(f'{nom} : aucun écran ne dépasse en largeur', not larges, larges)
        if taille is TEL: check(f'{nom} : boutons et champs d’au moins 44 px', not bas, bas)


# ---------- connexion et demande d'accès ----------
ECRAN = """() => { const box = document.getElementById('webLogin'), dit = e => e.innerText.replace(/\\s+/g, ' ').trim().toLowerCase();
  return { titre: dit(box.querySelector('#' + box.getAttribute('aria-labelledby'))), boutons: [...box.querySelectorAll('button')].map(dit), texte: dit(box), champ: box.querySelectorAll('textarea').length,
    erreur: [...box.querySelectorAll('.err')].map(dit).join(''), place: document.activeElement.id }; }"""
AUTRE = 'utiliser un autre compte google'

async def ecran(pg, titre):
    """attend l'écran qui porte ce titre et décrit ce qu'il montre"""
    await pg.wait_for_function("t => { const e = document.querySelector('#webLogin:not([hidden]) #wlTitle'); return e && e.innerText.toLowerCase() === t; }", arg=titre); await pg.wait_for_timeout(50)
    return await pg.evaluate(ECRAN)

async def demande_acces(g):
    tailles = {}
    async def mesurer(nom): m = await p.evaluate(MESURE, [12.5, True]); tailles.update({nom: m} if m['petits'] or m['bas'] or m['depasse'] > 0 else {})
    p = await g.accueil(TEL); e = await ecran(p, 'dépouillement déco'); await mesurer('connexion')
    check('connexion : le bouton Google, rien d’autre', e['boutons'] == ['se connecter avec google'] and e['champ'] == 0 and not e['erreur'] and e['place'] == 'wlRedir', e)
    await g.connecter(p, 'camille@test.fr'); e = await ecran(p, 'tu n’as pas encore accès'); await mesurer('accès')
    check('compte absent de la liste : un écran pour demander l’accès, sans bouton de connexion ni message d’erreur',
          e['boutons'] == ['demander l’accès', AUTRE] and 'camille@test.fr' in e['texte'] and e['champ'] == 1 and not e['erreur'] and e['place'] == 'wlTitle', e)

    # l'app se relit quand l'onglet redevient visible : l'écran et le texte tapé ne bougent pas
    mot = 'Je rejoins l’équipe accessoires.'; await p.fill('#wlDemMsg', mot); await revenir(p); await p.wait_for_timeout(200); e = await p.evaluate(ECRAN)
    check('retour sur l’onglet : l’écran et le message tapé restent', e['titre'] == 'tu n’as pas encore accès' and e['place'] == 'wlDemMsg' and await p.input_value('#wlDemMsg') == mot, e)
    await g.google("pannes.push({ action: 'demanderAcces', quoi: 'avant', fois: 1 })"); await p.click('#wlDemSend'); dit = await attendre(p, '#wlErr', 'ne répond pas.*Réessaie')
    e = await p.evaluate(ECRAN); check('envoi raté : dit sous le bouton, message gardé, on peut recommencer', dit and e['place'] == 'wlDemSend' and await p.is_enabled('#wlDemSend') and await p.input_value('#wlDemMsg') == mot, e)
    await g.google("pannes.push({ action: 'demanderAcces', attente: 500, fois: 1 })"); await p.click('#wlDemSend'); pendant = await p.is_disabled('#wlDemSend') and await lire(p, '#wlDemSend') == 'envoi…'
    e = await ecran(p, 'demande envoyée'); await mesurer('envoyée'); d = await g.google('M.onglets.DEMANDES.objets()')
    check('demande envoyée : la date, l’adresse et la suite, plus rien à envoyer', pendant and e['boutons'] == [AUTRE] and re.search(r'le \d+ \S+ \d{4} à \d\d:\d\d, pour l’adresse camille@test\.fr\.', e['texte'])
          and 'tu recevras alors un e-mail' in e['texte'] and e['champ'] == 0 and e['place'] == 'wlTitle' and [x['MESSAGE'] for x in d] == [mot], (pendant, e, d))
    await p.reload(); await p.wait_for_selector('#wlRedir'); await g.connecter(p, 'camille@test.fr'); e2 = await ecran(p, 'demande envoyée')
    check('retour avant la réponse : « Demande envoyée » avec la même date, pas de deuxième demande', e2['texte'] == e['texte'], e2)
    check('téléphone : textes lisibles, boutons d’au moins 44 px, rien ne dépasse', not tailles, tailles)
    await p.click('#wlAutre'); await p.wait_for_url('https://accounts.google.com/**')
    check('« Utiliser un autre compte Google » ouvre le choix du compte', 'prompt=select_account' in p.url, p.url)
    r = await g.google("M.appel('admin@test.fr', 'accepterAcces', { email: 'camille@test.fr', role: 'contributeur', nom: 'Camille' })"); q = await g.ouvrir('camille@test.fr')
    check('demande acceptée : la personne entre dans l’app', r['ok'] and await q.locator('#webLogin').is_hidden(), r.get('message'))

    # la réponse de Google se perd : recommencer montre la demande déjà partie, sans l'écrire deux fois
    q = await g.accueil(); await g.connecter(q, 'alex@test.fr'); await ecran(q, 'tu n’as pas encore accès')
    await g.connecter(q, 'sacha@test.fr'); e = await ecran(q, 'tu n’as pas encore accès'); check('autre compte, absent lui aussi : c’est son adresse qui s’affiche', 'sacha@test.fr' in e['texte'] and 'alex@test.fr' not in e['texte'], e)
    await g.google("pannes.push({ action: 'demanderAcces', quoi: 'apres', fois: 1 })"); await q.click('#wlDemSend'); await attendre(q, '#wlErr', 'ne répond pas'); await q.click('#wlDemSend'); e = await ecran(q, 'demande envoyée')
    check('réponse perdue : recommencer montre la demande déjà partie, écrite une seule fois', await g.google("M.onglets.DEMANDES.objets().filter(d => d.EMAIL === 'sacha@test.fr').length") == 1, e)
    # un administrateur ajoute la personne pendant qu'elle est sur cet écran
    q = await g.accueil(); await g.connecter(q, 'lou@test.fr'); await ecran(q, 'tu n’as pas encore accès')
    await g.google("M.appel('admin@test.fr', 'ajouterPersonne', { email: 'lou@test.fr', role: 'contributeur' })"); await q.click('#wlDemSend'); await g.entrer(q)
    check('accès ouvert entre-temps : « Demander l’accès » fait entrer, sans demande', await q.locator('#webLogin').is_hidden() and await g.google("!M.onglets.DEMANDES.objets().some(d => d.EMAIL === 'lou@test.fr')"))
    # … puis l'en retire : l'app rouverte lit plusieurs choses à la fois, chaque lecture est refusée, une en retard
    await aller(q, '#projet'); await g.google("M.appel('admin@test.fr', 'retirerPersonne', { email: 'lou@test.fr' })"); await g.google("pannes.push({ action: 'mesEmails', attente: 2000, fois: 1 })")
    async with q.expect_response(lambda r: 'mesEmails' in (r.request.post_data or '')) as retard:
        await q.reload(); await ecran(q, 'tu n’as pas encore accès'); await q.wait_for_timeout(400); e = await q.evaluate(ECRAN); await q.evaluate("() => { const b = document.getElementById('wlDemSend'); if (b) b.click(); }"); await q.wait_for_timeout(400)
    await (await retard.value).finished(); await q.wait_for_timeout(200); e2 = await q.evaluate(ECRAN)
    check('personne retirée de la liste : l’écran pour demander l’accès, avec son adresse', e['titre'] == 'tu n’as pas encore accès' and 'lou@test.fr' in e['texte'], e)
    check('sa demande envoyée, un refus arrivé en retard ne ramène pas l’écran d’avant', e2['titre'] == 'demande envoyée' and 'lou@test.fr' in e2['texte'], e2)

    # écran laissé ouvert plus d'une heure : le jeton de Google n'est plus bon
    longue = 'prenom.nom-compose.decoration-et-accessoires@production-de-la-serie.example'
    q = await g.accueil({'viewport': {'width': 320, 'height': 568}}); await g.connecter(q, longue); await ecran(q, 'tu n’as pas encore accès'); large = await q.evaluate('document.documentElement.scrollWidth > innerWidth')
    await q.set_viewport_size({'width': 640, 'height': 320})
    vu = await q.evaluate("() => { const b = document.getElementById('webLogin'), r = s => document.querySelector(s).getBoundingClientRect(); b.scrollTop = 0; const haut = r('#wlTitle').top; b.scrollTop = 9999; return [haut >= 0, r('#wlAutre').bottom <= innerHeight]; }")
    check('petit téléphone, droit ou couché, adresse très longue : tout reste atteignable', not large and vu == [True, True], (large, vu))
    await g.google('M.avancer(2 * 3600e3)'); await q.click('#wlDemSend'); e = await ecran(q, 'dépouillement déco')
    check('connexion expirée : retour au premier écran, qui dit quoi faire', 'la connexion a expiré. reconnecte-toi, puis demande l’accès.' in e['erreur'] and e['boutons'] == ['se connecter avec google'], e)


# ---------- notes de repérage, dossiers de l'équipe, tableau de consultation (version 23) ----------
NOTE = 'Garage, le matin\n\nBureau\n- repeindre le mur du fond\n- remplacer le néon par une suspension\n\nLa porte grince, voir avec le son'
DOSSIERS_EQUIPE = "M.equipe = M.dossier('EQUIPE DECO', null); M.equipe.editeurs = ['contrib@test.fr']; M.photos = M.dossier('Photos repérage à trier', M.equipe); M.lien = d => 'https://drive.google.com/drive/folders/' + d.id; 1"
COCHER = "M.appel('admin@test.fr', 'modifierPersonne', { email: 'contrib@test.fr', role: 'contributeur', reperage: true }).ok"
# sélectionne ces mots dans la note, comme au clavier ; au doigt, l'app attend d'elle-même la fin de la sélection
CHOISIR = """([mots, doigt]) => { const b = document.getElementById('ntexte'), w = document.createTreeWalker(b, 4), i = b.textContent.indexOf(mots), r = document.createRange(); let n, p = 0, de = false;
  while ((n = w.nextNode())) { const l = n.length; if (!de && i < p + l) { r.setStart(n, i - p); de = true; } if (de && i + mots.length <= p + l) { r.setEnd(n, i + mots.length - p); break; } p += l; }
  const s = getSelection(); s.removeAllRanges(); s.addRange(r); if (!doigt) document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' })); }"""
def photo(nom, octets): return {'name': nom, 'mimeType': 'image/jpeg', 'buffer': octets}
async def vue(pg, nom):
    """capture gardée si PHOTOS_BANC donne un dossier"""
    if os.environ.get('PHOTOS_BANC'): await pg.wait_for_timeout(200); await pg.screenshot(path=os.path.join(os.environ['PHOTOS_BANC'], nom + '.png'))

async def dossiers_equipe(g):
    await g.google(DOSSIERS_EQUIPE); p = await g.ouvrir(ADMIN); await aller(p, 'projet')
    t = await lire(p, '#dosCard'); check('Projet : dossier racine par défaut, photos et consultation pas encore là', 'par défaut' in t and t.count('pas encore choisi') == 1 and 'pas encore créé' in t, t)
    await p.click('[data-act=repDos][data-val=photos]'); await p.fill('#rpLien', 'https://docs.google.com/spreadsheets/d/' + 'x' * 30 + '/edit'); await p.click('[data-act=repDosOk]')
    check('lien d’un fichier : refusé, dit sous le champ, la saisie reste', await attendre(p, '#dosCard .err', 'pas à un dossier') and 'spreadsheets' in await p.input_value('#rpLien'))
    await p.fill('#rpLien', await g.google('M.lien(M.photos)')); await p.click('[data-act=repDosOk]')
    check('dossier des photos : enregistré, son nom s’affiche', await attendre(p, '#dosCard', 'Photos repérage à trier ↗'))
    await p.click('[data-act=repDos][data-val=projet]'); await p.fill('#rpLien', await g.google('M.lien(M.equipe)')); await p.click('[data-act=repDosOk]'); ok = await attendre(p, '#dosCard', 'EQUIPE DECO ↗')
    check('dossier racine : le bouton Drive ouvre le dossier de l’équipe', ok and await p.evaluate("() => { document.getElementById('driveBtn').click(); const t = document.getElementById('driveMenu').innerText; document.getElementById('driveBtn').click(); return /EQUIPE DECO/.test(t) && /Photos repérage/.test(t); }"))
    await vue(p, 'projet-dossiers')
    await p.click('[data-act=repConsult]'); ok = await attendre(p, '#dosCard', 'Ouvrir le tableau')
    t = await lire(p, '#dosCard'); check('tableau de consultation : créé, lu par l’équipe, date de mise à jour', ok and 'lu par 1 personne' in t and 'mis à jour' in t, t)
    await vue(p, 'projet-consultation')
    q = await g.ouvrir(CONTRIB); menu = await q.evaluate("() => { document.getElementById('driveBtn').click(); return document.getElementById('driveMenu').innerText; }"); await aller(q, 'projet')
    check('contributeur : le lien du tableau dans le menu Drive, aucun réglage', 'Tableau de consultation' in menu and await q.locator('#dosCard').count() == 0, menu)
    check('sans la case « Repérage » : rien dans Décors', await aller(q, 'decors') is None and await q.locator('[data-act=repNote], #btnRanger').count() == 0)
    await aller(p, 'personnes'); await p.wait_for_selector('[data-prep]')
    check('Personnes : case cochée et grisée pour un administrateur, libre pour les autres', await p.locator('[data-prep="admin@test.fr"]').is_disabled() and await p.locator('[data-prep="admin@test.fr"]').is_checked() and not await p.locator('[data-prep="contrib@test.fr"]').is_checked())
    await vue(p, 'personnes')
    await p.locator('[data-prep="contrib@test.fr"]').check(); ok = await attendre(p, '#pOk', 'peut envoyer des notes')
    check('case cochée : écrite dans UTILISATEURS', ok and await g.google("M.onglets.UTILISATEURS.objets().find(l => l.EMAIL === 'contrib@test.fr').REPERAGE") == 'OUI')
    await revenir(q); await q.wait_for_selector('[data-act=repNote]'); check('la personne a son bouton « ＋ Note » à la relecture, pas « À ranger »', await q.locator('#btnRanger').count() == 0)

async def notes_reperage(g):
    await g.google(DOSSIERS_EQUIPE); await g.google(COCHER); await g.google("M.appel('admin@test.fr', 'reglerDossiers', { photos: M.lien(M.photos) }).ok")
    # au téléphone : une note et trois photos, une coupure au milieu
    p = await g.ouvrir(CONTRIB, TEL); image = await p.screenshot(type='jpeg', quality=30); await aller(p, 'decors'); await vue(p, 'tel-decors')
    dk = await p.evaluate("() => document.querySelector('a[href*=garage]').getAttribute('href')"); await aller(p, dk); await vue(p, 'tel-decor'); await p.click('[data-act=repNote]'); await p.wait_for_selector('#rpNote')
    check('« ＋ Note » depuis la page d’un décor : le décor est déjà choisi', 'garage' in (await p.eval_on_selector('#rpDecor', 'e => e.selectedOptions[0].text')).lower())
    await p.fill('#rpNote', NOTE); await p.set_input_files('#rpFichiers', [photo(f'IMG_{i}.jpg', image + bytes([i])) for i in (1, 2, 3)]); await p.wait_for_selector('.phg li:nth-child(3)'); await vue(p, 'tel-note')
    m = await p.evaluate("() => { const w = document.querySelector('.wmodal'); return [w.scrollWidth - w.clientWidth, [...w.querySelectorAll('button, select, input:not([type=file]), .choix')].filter(x => x.offsetHeight && x.offsetHeight < 44).map(x => x.outerHTML.slice(0, 80))]; }"); check('téléphone : rien ne dépasse, boutons d’au moins 44 px', m == [0, []] or (m[0] <= 0 and not m[1]), m)
    await p.click('[data-act=repFermerNote]'); await p.wait_for_timeout(500); await p.reload(); await g.entrer(p); await aller(p, 'decors'); await p.click('[data-act=repNote]'); await p.wait_for_selector('.phg li:nth-child(3)')
    check('app fermée puis rouverte avant l’envoi : note, décor et photos sont là', await p.input_value('#rpNote') == NOTE and 'garage' in (await p.input_value('#rpDecor')))
    await g.google("pannes.push({ action: 'envoyerPhotoReperage', attente: 0, fois: 1 }, { action: 'envoyerPhotoReperage', quoi: 'avant', fois: 4 }); 1"); await p.click('#rpEnvoyer')
    ok = await p.wait_for_selector('#rpReprendre', timeout=30000); await vue(p, 'tel-pause'); t = await lire(p, '.wmodal')
    check('coupure : l’envoi se met en pause et dit où il en est', ok and '1 photo sur 3' in t and '✓ note envoyée' in t and 'rien ne partira deux fois' in t, t)
    await p.reload(); await g.entrer(p); await aller(p, 'decors'); await p.wait_for_function("() => /Reprendre/.test(document.querySelector('[data-act=repNote]').textContent)"); await p.click('[data-act=repNote]'); await p.click('#rpReprendre')
    ok = await g.google_devient("M.onglets.REPERAGES.objets()[0].PHOTOS.split('\"cle\"').length === 4"); await p.wait_for_function("() => document.getElementById('webModal').hidden")
    v = await g.google("({ notes: M.onglets.REPERAGES.objets().map(n => n.TEXTE), photos: Object.values(M.fichiers).filter(f => /IMG_/.test(f.nom)).map(f => f.nom) })")
    check('envoi repris après avoir rouvert l’app : une seule note, trois photos, sous « date - décor - nom »', ok and v['notes'] == [NOTE] and len(v['photos']) == 3 and all(re.match(r'\d{4}-\d\d-\d\d - GARAGE - IMG_\d\.jpg$', n) for n in v['photos']), v)
    check('plus rien en attente : le bouton redevient « ＋ Note »', await attendre(p, '[data-act=repNote]', '＋ Note'))
    await p.click('[data-act=repNote]'); await p.click('.rform a[href="#aranger"]'); await p.wait_for_selector('.nligne'); await p.click('.nligne'); await p.wait_for_selector('#ntexte')
    check('la personne relit sa note, sans rien pouvoir ranger', await p.locator('.compo').count() == 0 and 'repeindre le mur' in await lire(p, '#ntexte') and '3 photos dans drive' in await lire(p, '.rpphotos'))

    # à l'ordinateur : l'administrateur range
    a = await g.ouvrir(ADMIN); await aller(a, 'decors'); check('administrateur : « À ranger · 1 » dans Décors', await lire(a, '#btnRanger') == 'à ranger · 1'); await vue(a, 'decors')
    await a.click('#btnRanger'); await a.click('.nligne'); await a.wait_for_selector('#ntexte'); await vue(a, 'note')
    await a.evaluate(CHOISIR, ['repeindre le mur du fond', False]); check('passage sélectionné : repris tel quel', await a.input_value('#rpTexte') == 'repeindre le mur du fond')
    bouton = lambda nom: a.locator('.rpdecors button', has_text=re.compile('^' + nom + '$', re.I)).first
    await bouton('bureau').click(); await a.locator('[data-act=repCol]', has_text=re.compile('meublage', re.I)).click()
    v = await a.evaluate("() => [...document.querySelectorAll('.sq')].map(l => [l.querySelector('.seqlink').textContent, l.querySelector('input').checked])")
    check('sous-décor choisi : ses séquences, toutes cochées', v == [['2', True], ['201', True]], v); await vue(a, 'ranger')
    await a.locator('.sq', has_text='201').locator('input').uncheck(); await a.fill('#rpTexte', 'Repeindre le mur du fond')
    check('texte reformulé : l’aperçu de la case suit', await lire(a, '.sq .apercu') == 'bureau métal. repeindre le mur du fond' and 'décor + 1 case' in await lire(a, '#rpValider'))
    await a.click('#rpValider'); await a.wait_for_selector('#webToast .tannul')
    v = await g.google("[M.seq('2').MEUBLAGE, M.seq('201').MEUBLAGE, M.onglets.INTENTIONS.objets()[0].TEXTE]"); check('validé : ajouté à la suite de la case cochée, l’autre ne bouge pas', v == ['Bureau métal.\nRepeindre le mur du fond', 'Bureau métal.', 'Repeindre le mur du fond'], v)
    await vue(a, 'note-rangee'); check('dans la note : le passage est marqué, il reste 4 lignes', await a.get_attribute('.ntexte .rang', 'data-d') == 'BUREAU' and '4 lignes à ranger' in await lire(a, '.rcarte .npied'), await lire(a, '.rcarte .npied'))
    await a.click('#webToast .tannul'); await a.wait_for_function("() => !document.querySelector('.ntexte .rang')")
    check('« Annuler » d’un clic : retiré de la case et du décor', await g.google("M.seq('2').MEUBLAGE") == 'Bureau métal.' and not (await a.evaluate("window.__web.payload.intentions.length")))
    # une case changée entre-temps : rien n'est écrit
    await a.evaluate(CHOISIR, ['repeindre le mur du fond', False]); await a.click('[data-act=repTout][data-v="1"]'); await a.locator('[data-act=repCol]', has_text=re.compile('meublage', re.I)).click()
    await g.google("M.appel('admin@test.fr', 'proposer', { type: 'cellule', seqColonne: 'SEQUENCE', seq: '201', ligne: M.seq('201')._ligne, colonne: 'MEUBLAGE', champ: 'cellule', avant: 'Bureau métal.', texte: 'Bureau en bois.' }).ok"); await a.click('#rpValider')
    ok = await attendre(a, '#rpPied .err', 'a changé depuis'); check('case changée entre-temps : dit sur place, rien n’est écrit', ok and await g.google("M.seq('2').MEUBLAGE") == 'Bureau métal.')
    await a.wait_for_function("() => /Bureau en bois/.test(document.querySelector('.compo').innerText)"); await a.click('#rpValider'); await a.wait_for_function("() => document.querySelector('.ntexte .rang')")
    check('après relecture, le même choix passe', await g.google("[M.seq('2').MEUBLAGE, M.seq('201').MEUBLAGE].join('|')") == 'Bureau métal.\nrepeindre le mur du fond|Bureau en bois.\nrepeindre le mur du fond')
    # un second passage sur deux décors, sans le tableau ; le reste laissé de côté
    await a.evaluate(CHOISIR, ['La porte grince, voir avec le son', False]); await a.click('[data-act=repCote]'); await a.wait_for_selector('.ntexte .cote')
    await a.evaluate(CHOISIR, ['remplacer le néon par une suspension', False]); await bouton('commissariat · paris').click(); await a.locator('[data-act=repCol]', has_text='Pas dans le tableau').click(); await a.click('#rpValider'); await a.wait_for_function("() => document.querySelectorAll('.ntexte .rang').length === 2")
    await aller(a, dk); await a.wait_for_selector('.finten'); await vue(a, 'decor'); t = await lire(a, '.finten')
    check('page du décor : encadré vert, sous-décor, cases où le texte est écrit, autres décors', 'dans le tableau, meublage : 2 201' in t and 'aussi sur : commissariat' in t and 'note du' in t, t)
    await a.locator('.fsous button', has_text=re.compile('atelier', re.I)).click(); check('encadré filtré par sous-décor', await a.locator('.finten').count() == 0)
    await revenir(p); await aller(p, dk); await p.wait_for_selector('.finten'); await vue(p, 'tel-intentions'); check('toute l’équipe voit l’intention ; elle ne peut pas la retirer', await p.locator('.finten [data-act=repRetirer]').count() == 0)
    check('le tableau de l’équipe montre la case complétée', 'repeindre le mur du fond' in await p.evaluate("() => JSON.stringify(window.__web.app.seqs().find(s => s.label === '2').cells)"))
    # depuis l'Historique
    await aller(a, 'journal'); await a.wait_for_selector('#jList'); L = a.locator('.jrow', has_text='intention rangée').filter(has_text='repeindre').locator('[data-act=webJAnnuler]'); await L.click(); await L.click()
    check('Historique : annuler l’intention la retire partout', await attendre(a, '#jMsg', 'retirée des pages décors et de 2 cases') and await g.google("[M.seq('2').MEUBLAGE, M.seq('201').MEUBLAGE].join('|')") == 'Bureau métal.|Bureau en bois.')
    # terminer sans ranger le reste : « À ranger » disparaît
    await aller(a, 'aranger'); await a.click('.nligne'); await a.click('[data-act=repFinir]'); await a.wait_for_function("() => location.hash === '#aranger'"); t = await lire(a, '#main'); await aller(a, 'decors')
    check('note terminée : « À ranger » disparaît de Décors', 'tout est rangé' in t and 'déjà rangées · 1' in t and await a.locator('#btnRanger').count() == 0, t)

async def reperage_telephone(g):
    """ranger au téléphone, puis remplacer tout le dépouillement et rattacher un décor renommé"""
    await g.google(DOSSIERS_EQUIPE); await g.google("M.appel('admin@test.fr', 'envoyerNote', { cleNote: 'note-abcdefgh', lieu: 'LYON', decor: 'GARAGE', jour: '2026-12-24', texte: " + json.dumps(NOTE) + ", nPhotos: 0 }).ok")
    p = await g.ouvrir(ADMIN, TEL); await aller(p, 'decors'); await vue(p, 'tel-admin-decors'); await p.click('#btnRanger'); await p.click('.nligne'); await p.wait_for_selector('#ntexte'); check('téléphone : le panneau reste caché tant que rien n’est choisi', not await p.locator('.compo').is_visible())
    await p.evaluate(CHOISIR, ['repeindre le mur du fond', True]); await p.click('.bfeuille'); await p.wait_for_selector('#rpTexte')
    await p.locator('.rpdecors button', has_text=re.compile('^bureau$', re.I)).first.click(); await p.locator('[data-act=repCol]', has_text=re.compile('meublage', re.I)).click(); await vue(p, 'tel-ranger')
    m = await p.evaluate("() => { const c = document.querySelector('.compo'); return [document.documentElement.scrollWidth - innerWidth, [...c.querySelectorAll('button, input[type=search], textarea, .sq')].filter(x => x.offsetHeight && x.offsetHeight < 44 && !x.classList.contains('small')).map(x => x.outerHTML.slice(0, 80))]; }"); check('téléphone : panneau dans l’écran, boutons d’au moins 44 px', m[0] <= 0 and not m[1], m)
    await p.click('#rpValider'); await p.wait_for_function("() => document.querySelector('.ntexte .rang')"); check('téléphone : passage rangé, le panneau se referme', not await p.locator('.compo').is_visible() and 'repeindre' in await g.google("M.seq('2').MEUBLAGE"))

    a = await g.ouvrir(ADMIN); await aller(a, 'excel'); lignes = await g.google("M.onglets.DEPOUILLEMENT.txt()"); lignes = [[('ATELIER MECANIQUE' if c == 'GARAGE' else c.replace('\nrepeindre le mur du fond', '')) for c in l] for l in lignes]
    await a.set_input_files('#xlFile', xlsx('nouveau.xlsx', lignes)); await a.wait_for_selector('#impApercu, [data-act=webImpApercu]')
    await a.locator('[data-act=webImpApercu]').first.click(); await a.locator('input[name=impmode][value=tout]').check(); await a.wait_for_selector('#impRemplacer')
    for c in await a.locator('[data-impmain]:not([value=""])').all(): await c.check()   # le texte du tableau, plutôt que celui de l'app
    await a.click('#impRemplacer'); await a.click('#impRemplacer')
    ok = await attendre(a, '.rpremettre', '2 cases ont perdu leur intention', 15000); await vue(a, 'import-remettre'); check('après « Remplacer tout » : l’app propose de remettre les intentions', ok, await lire(a, '#main'))
    await a.click('[data-act=repRemettre]'); await a.wait_for_function("() => !document.querySelector('.rpremettre')"); v = await g.google("[M.seq('2').MEUBLAGE, M.seq('201').MEUBLAGE]"); check('remises à la suite des cases', v == ['Bureau métal.\nrepeindre le mur du fond'] * 2, v)
    await aller(a, 'aranger'); await vue(a, 'aranger'); t = await lire(a, '#main'); check('décor renommé : l’intention est à rattacher', 'décor introuvable · 1' in t and 'garage › bureau' in t, t)
    await a.select_option('[id^=rpv]', label='ATELIER MECANIQUE › BUREAU'); await a.click('[data-act=repRattacher]'); await a.wait_for_function("() => !document.getElementById('rpPerdus')")
    await aller(a, await a.evaluate("() => { location.hash = 'decors'; return ''; }") or 'decors'); h = await a.evaluate("() => document.querySelector('a[href*=atelier-mecanique]').getAttribute('href')"); await aller(a, h); check('rattachée : l’encadré est sur le nouveau décor', 'repeindre le mur du fond' in await lire(a, '.finten'))


# ---------- version 24 : un texte tapé n'est jamais perdu en silence ----------
def champ_mod(p, nom): return p.locator(f'#webModal [aria-label="{nom}"]')

async def ouvrir_mod(p, seq): await aller(p, 'seq-' + seq); await p.locator('[data-act=webModOn]:visible').first.click(); await p.wait_for_selector('#modSend')

async def rouvrir(g, p, email, tuer=None):
    """l'app est fermée, puis rouverte sur le même appareil"""
    ctx = p.context; await p.close()
    if tuer: await g.google(tuer)
    q = await ctx.new_page(); q.set_default_timeout(8000); q.on('pageerror', lambda e: g.erreurs.append(str(e))); await q.goto(g.url)
    if not await q.evaluate('!!window.__web.jeton'): await g.connecter(q, email)
    await g.entrer(q); return q

async def envoi_repris(g):
    """défaut 1 : app fermée avant que le texte soit parti"""
    p = await g.ouvrir(ADMIN, TEL)
    await g.google("pannes.push({ action: 'proposerLot', quoi: 'avant', fois: -1 })")
    await ouvrir_mod(p, '201'); await champ_mod(p, 'NOTES').fill('PREMIER'); await p.click('#modSend')
    await ouvrir_mod(p, '202'); await champ_mod(p, 'NOTES').fill('SECOND'); await p.click('#modSend')   # en file, derrière le premier
    await p.wait_for_timeout(500)
    copie = await p.evaluate("""() => new Promise(f => { const r = indexedDB.open('depouillement-deco-web', 1); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('projet'); q.onsuccess = () => f(JSON.stringify(q.result.dep.valeurs)); }; })""")
    check('texte affiché mais pas encore écrit : absent de la copie de l’appareil', 'PREMIER' not in copie and 'SECOND' not in copie and 'SECOND' in await p.inner_text('#main'))
    check('… et rien dans le Sheet', await g.google("M.seq('201').NOTES !== 'PREMIER' && M.seq('202').NOTES !== 'SECOND'"))
    q = await rouvrir(g, p, ADMIN, 'pannes.length = 0; 0')
    check('app rouverte : les deux textes repartent et sont écrits', await g.google_devient("M.seq('201').NOTES === 'PREMIER' && M.seq('202').NOTES === 'SECOND'"))
    await aller(q, 'seq-202'); check('… et affichés', await attendre(q, '#main', 'SECOND'))
    check('… une seule fois dans l’Historique', await g.google("M.onglets.JOURNAL.objets().filter(l => l.APRES === 'PREMIER' || l.APRES === 'SECOND').length") == 2)
    check('… plus rien en attente sur l’appareil', await q.evaluate("Object.keys(localStorage).filter(k => /envoi:|saisies:/.test(k)).length") == 0)

    # réponse perdue, puis app fermée : le script l'avait écrit, il ne l'écrit pas deux fois
    await g.google("pannes.push({ action: 'poserQuestion', quoi: 'apres', fois: -1 })")
    await aller(q, 'seq-203'); await q.click('#qPoser'); await q.fill('#qmTexte', 'Quelle couleur ?'); await q.check('#qmMes'); await q.click('#qmSend'); await g.google_devient("M.onglets.QUESTIONS")
    q = await rouvrir(g, q, ADMIN, 'pannes.length = 0; 0'); await q.wait_for_timeout(600)
    check('question déjà écrite, réponse perdue : pas posée deux fois', await g.google("M.onglets.QUESTIONS.objets().length") == 1 and await q.locator('#webModal').is_hidden())

    # case changée par quelqu'un d'autre entre-temps : rien d'écrasé, le texte revient dans la fenêtre
    await g.google("pannes.push({ action: 'proposerLot', quoi: 'avant', fois: -1 })")
    await ouvrir_mod(q, '204'); await champ_mod(q, 'NOTES').fill('LE MIEN'); await q.click('#modSend'); await q.wait_for_timeout(200)
    q = await rouvrir(g, q, ADMIN, "pannes.length = 0; M.appel('admin@test.fr', 'proposer', { type: 'cellule', seqColonne: 'SEQUENCE', seq: '204', colonne: 'NOTES', avant: M.seq('204').NOTES, texte: 'CELUI D’UN AUTRE' }).ok")
    ok = await attendre(q, '#webModal', 'a changé dans le dépouillement')
    check('case changée entre-temps : rien d’écrasé, le texte est rendu', ok and await champ_mod(q, 'NOTES').input_value() == 'LE MIEN' and await g.google("M.seq('204').NOTES") == 'CELUI D’UN AUTRE')
    await q.click('.wmx'); await q.click('[data-act=webFenAbandon]')

    # trop vieux (le script a oublié la clé) : rien ne part tout seul
    await g.google("pannes.push({ action: 'proposerLot', quoi: 'avant', fois: -1 })")
    await ouvrir_mod(q, '201'); await champ_mod(q, 'NOTES').fill('VIEUX'); await q.click('#modSend'); await q.wait_for_timeout(200)
    await q.evaluate("() => { for (const k of Object.keys(localStorage)) if (/envoi:/.test(k)) { const e = JSON.parse(localStorage[k]); e.le -= 7 * 3600 * 1000; localStorage[k] = JSON.stringify(e); } }")
    q = await rouvrir(g, q, ADMIN, 'pannes.length = 0; 0')
    check('envoi de plus de 5 h 30 : remontré, pas renvoyé tout seul', await attendre(q, '#webModal', 'peut-être pas écrit') and await champ_mod(q, 'NOTES').input_value() == 'VIEUX' and await g.google("M.seq('201').NOTES") == 'PREMIER')
    await q.click('#modSend'); check('… et la personne peut l’envoyer', await g.google_devient("M.seq('201').NOTES === 'VIEUX'"))

    # un autre compte sur le même appareil n'envoie pas le texte du premier
    await g.google("pannes.push({ action: 'proposerLot', quoi: 'avant', fois: -1 })")
    await ouvrir_mod(q, '202'); await champ_mod(q, 'NOTES').fill('À ADA'); await q.click('#modSend'); await q.wait_for_timeout(200)
    ctx = q.context; await q.close(); await g.google('pannes.length = 0; 0'); q = await ctx.new_page(); q.set_default_timeout(8000)
    await q.add_init_script("localStorage.removeItem('dep-web:jeton')"); await q.goto(g.url); await g.connecter(q, CONTRIB); await g.entrer(q); await q.wait_for_timeout(600)
    check('autre compte sur le même appareil : le texte du premier ne part pas', await g.google("M.seq('202').NOTES") == 'SECOND' and await q.locator('#webModal').is_hidden())

async def fenetre_occupee(g):
    """défaut 2 : un envoi refusé ne ferme plus la fenêtre où l'on écrit"""
    p = await g.ouvrir(ADMIN)
    await g.google("M.appel('admin@test.fr', 'proposer', { type: 'cellule', seqColonne: 'SEQUENCE', seq: '201', colonne: 'NOTES', avant: M.seq('201').NOTES, texte: 'Écrit par un autre' }); pannes.push({ action: 'proposerLot', attente: 1500, fois: 1 })")
    await ouvrir_mod(p, '201'); await champ_mod(p, 'NOTES').fill('PREMIER'); await p.click('#modSend')
    await ouvrir_mod(p, '202'); await champ_mod(p, 'NOTES').fill('EN COURS')
    ok = await attendre(p, '#webToast', 'Pas enregistré.*201'); await p.wait_for_timeout(600)
    check('envoi refusé pendant une autre saisie : dit, la saisie reste en place', ok and '202' in await p.inner_text('#wmTitre') and await champ_mod(p, 'NOTES').input_value() == 'EN COURS', await lire(p, '#wmTitre'))
    await p.click('#modSend')
    check('fenêtre envoyée : le texte refusé se rouvre ensuite', await attendre(p, '#wmTitre', '201') and await champ_mod(p, 'NOTES').input_value() == 'PREMIER' and 'écrit par un autre' in await lire(p, '#webModal'))
    check('… et l’autre est écrit', await g.google_devient("M.seq('202').NOTES === 'EN COURS'"))
    await p.click('#modSend'); check('… le texte refusé peut être envoyé à son tour', await g.google_devient("M.seq('201').NOTES === 'PREMIER'"))
    # même chose pendant une question, en contributeur, réseau coupé
    c = await g.ouvrir(CONTRIB, TEL); await g.google("pannes.push({ action: 'proposerLot', quoi: 'avant', fois: 4 })")
    await ouvrir_mod(c, '203'); await champ_mod(c, 'NOTES').fill('PROPOSITION'); await c.click('#modSend')
    await c.click('#qPoser'); await c.fill('#qmTexte', 'Une question longue')
    ok = await attendre(c, '#webToast', 'Pas enregistré.*203', 20000)
    check('contributeur : question en cours gardée', ok and await c.input_value('#qmTexte') == 'Une question longue')
    await c.click('.wmx'); await c.click('[data-act=webFenAbandon]'); check('contributeur : proposition rendue ensuite', await attendre(c, '#wmTitre', '203') and await champ_mod(c, 'NOTES').input_value() == 'PROPOSITION')

async def saisie_rechargee(g):
    """défaut 3 : page rechargée pendant une saisie"""
    await onglet_questions(g)
    p = await g.ouvrir(ADMIN, TEL); await ouvrir_mod(p, '202'); await champ_mod(p, 'NOTES').fill('SAISIE EN COURS')
    p = await rouvrir(g, p, ADMIN)
    ok = await attendre(p, '#webModal', 'Texte retrouvé'); check('« Modifier » rechargé : la fenêtre revient avec le texte, rien n’est écrit', ok and await champ_mod(p, 'NOTES').input_value() == 'SAISIE EN COURS' and await g.google("M.seq('202').NOTES !== 'SAISIE EN COURS'")); await vue(p, 'tel-texte-retrouve')
    await p.click('.wmx'); await p.click('[data-act=webFenAbandon]'); p = await rouvrir(g, p, ADMIN); await p.wait_for_timeout(500)
    check('abandonnée : elle ne revient plus', await p.locator('#webModal').is_hidden())
    await aller(p, 'questions'); await p.click('#qNouvelle'); await p.fill('#qmSeq', '203'); await p.fill('#qmTexte', 'Quel papier peint ?'); await p.check('#qmDeco')
    p = await rouvrir(g, p, ADMIN); await p.wait_for_selector('#qmTexte')
    check('question rechargée : séquence, texte et destinataire gardés', [await p.input_value('#qmSeq'), await p.input_value('#qmTexte'), await p.is_checked('#qmDeco')] == ['203', 'Quel papier peint ?', True])
    await p.click('#qmSend'); check('… elle part normalement', await g.google_devient("M.onglets.QUESTIONS && M.onglets.QUESTIONS.objets().length === 1"))
    await p.wait_for_function("document.getElementById('webModal').hidden"); await ouvrir_mod(p, '204'); await champ_mod(p, 'NOTES').fill('ORPHELIN')
    p = await rouvrir(g, p, ADMIN, "const D = M.onglets.DEPOUILLEMENT; D.v.splice(M.seq('204')._ligne - 1, 1); 0")
    check('séquence supprimée entre-temps : le texte est montré, à copier', await attendre(p, '#webModal', 'n’est plus dans le dépouillement') and await p.input_value('#webModal textarea') == 'ORPHELIN', await p.inner_text('#webModal'))


# ---------- version 24 : audit d'ergonomie ----------
async def audit_telephone(g):
    await onglet_questions(g)
    await g.google(DOSSIERS_EQUIPE); p = await g.ouvrir(ADMIN, TEL)
    await aller(p, 'decors'); haut = await p.evaluate("Math.round(document.querySelector('.drow2').getBoundingClientRect().top)"); check('téléphone, Décors : premier décor dans la moitié haute', haut < 430, haut)
    check('épisodes d’un décor : du texte, plus des cases', await p.locator('.drow2').first.evaluate("e => /ép\\. \\d/.test(e.textContent)"), await p.locator('.drow2').first.inner_text())
    await p.click('[data-act=decMode][data-val=ep]'); await p.wait_for_timeout(200)
    v = await p.evaluate("""() => { const A = window.__web.app.seqs(), vus = [...document.querySelectorAll('#main .drow2 .seqlink')].map(a => a.getAttribute('href')); return [vus.length, new Set(vus).size, A.length]; }""")
    check('« Par épisode » : chaque séquence une seule fois, sous son épisode', v[0] == v[1] <= v[2], v)
    await aller(p, 'projet'); check('Projet, téléphone : versions du scénario et du PDT', re.search('scénario v2', await lire(p, '#main')), (await lire(p, '#main'))[:300])
    await p.click('#driveBtn'); ouvert = await p.locator('#driveMenu').is_visible(); await p.evaluate("() => history.back()"); await p.wait_for_timeout(300)
    check('menu Drive ouvert, « retour » : il se ferme, la page reste', ouvert and await p.locator('#driveMenu').count() == 0 and await p.evaluate('location.hash') == '#projet', await p.evaluate('location.hash'))
    await p.fill('#q', 'garage'); await p.wait_for_timeout(600); check('Recherche : la page du décor en premier', await p.locator('#main a[href^="#decor-"]').count() > 0, await lire(p, '#main')); await p.fill('#q', ''); await p.wait_for_timeout(600)
    await aller(p, 'seq-202'); await p.evaluate("scrollTo(0, document.body.scrollHeight)"); await p.wait_for_timeout(300); check('page séquence défilée : numéro et décor rappelés', await p.locator('.mnum').is_visible() and '202' in await p.inner_text('.mnum'))
    await p.locator('dd[data-champ]').last.click(); await p.wait_for_selector('#modSend'); await p.wait_for_timeout(100); a = await p.evaluate("[document.activeElement.dataset.mod, [...document.querySelectorAll('dd[data-champ]')].pop().dataset.champ]"); check('appuyer sur un texte ouvre « Modifier » sur ce champ', a[0] == a[1], a); await p.click('.wmx')
    await aller(p, 'questions'); await p.click('#qNouvelle'); await p.fill('#qmSeq', '99999'); await p.fill('#qmTexte', 'X'); await p.check('#qmMes'); await p.click('#qmSend'); check('question : numéro inconnu refusé, rien d’envoyé', await attendre(p, '#qmErr', 'pas dans le dépouillement') and await g.google("!M.onglets.QUESTIONS || M.onglets.QUESTIONS.objets().length === 0"))
    await p.fill('#qmSeq', '202'); check('… le décor de la séquence tapée est affiché', len((await p.inner_text('#qmSeqNom')).strip()) > 3); await p.click('#qmSend'); check('question posée depuis l’onglet Questions', await g.google_devient("M.onglets.QUESTIONS && M.onglets.QUESTIONS.objets()[0].SEQUENCE === '202'"))

async def reponse_colonne(g):
    """questions écrites dans une colonne du dépouillement : répondre, valider, annuler"""
    await onglet_questions(g)
    c = await g.ouvrir(CONTRIB, TEL); await aller(c, 'questions'); b = c.locator('.qcol [data-act=webQRep]').first; ref = await b.evaluate("b => [b.dataset.sid, b.dataset.col]"); avant = await g.google("JSON.stringify(M.onglets.DEPOUILLEMENT.txt())")
    await b.click(); await c.fill('#qmTexte', 'Un modèle à clapet'); await c.click('#qmSend'); await c.wait_for_function("document.getElementById('webModal').hidden")
    check('contributeur : réponse en attente, dite sur la question', await attendre(c, '#qList', 'réponse en attente de validation'))
    a = await g.ouvrir(ADMIN); await aller(a, 'propositions'); t = await lire(a, '#main'); check('demande en attente : le prénom, pas l’adresse', 'cleo' in t and 'contrib@test.fr' not in t and 'clapet' in t, t[:500])
    await a.locator('[data-act=webPropOui], [data-act=webPropValider], button:has-text("Valider")').first.click()
    ok = await g.google_devient("M.onglets.QUESTIONS && M.onglets.QUESTIONS.objets().some(l => l.REPONSE === 'Un modèle à clapet' && l.COLONNE)"); check('validée : réponse dans l’onglet QUESTIONS, tableau inchangé', ok and await g.google("JSON.stringify(M.onglets.DEPOUILLEMENT.txt())") == avant)
    await aller(a, 'questions'); await a.click('[data-act=webQF][data-val=repondues]'); check('répondue : affichée avec les autres', await attendre(a, '#qList', 'clapet'), await lire(a, '#main'))


# ---------- déconnexion ----------
COPIE = """async () => { let t = JSON.stringify(localStorage);
  for (const b of await indexedDB.databases()) { const db = await new Promise(f => { const r = indexedDB.open(b.name); r.onsuccess = () => f(r.result); });
    for (const s of db.objectStoreNames) t += JSON.stringify(await new Promise(f => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => f(r.result); }));
    db.close(); }
  return t; }"""

async def deconnexion(g):
    p = await g.ouvrir(CONTRIB); await p.wait_for_timeout(500)
    avant = await p.evaluate(COPIE); await aller(p, 'projet'); await p.click('[data-act=webLogout]'); await p.wait_for_selector('#wlRedir'); await p.wait_for_timeout(300)
    apres = await p.evaluate(COPIE)
    check('déconnexion : la copie du projet quitte l’appareil et l’écran', 'Thermos' in avant and 'Thermos' not in apres and 'GARAGE' not in apres and 'garage' not in (await p.inner_text('body')).lower(), (len(avant), apres[:300]))


# ---------- version 25 ----------
FAUX_PUSH = '''(() => {
  const F = window.__push = { permission: 'default', reponse: 'granted', abo: null, demandes: 0 };
  const abo = (d, cle) => ({ endpoint: d.endpoint, options: { applicationServerKey: cle.buffer }, toJSON: () => ({ endpoint: d.endpoint, keys: d.keys }), unsubscribe: async () => { F.abo = null; return true; } });
  const reg = { pushManager: { getSubscription: async () => F.abo, subscribe: async o => (F.abo = abo(F.appareil, new Uint8Array(o.applicationServerKey))) } };
  window.Notification = class { static get permission() { return F.permission; } static async requestPermission() { F.demandes++; return (F.permission = F.reponse); } };
  window.PushManager = class {};
  Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, ready: Promise.resolve(reg), addEventListener: (t, f) => { F.message = f; } } });
})()'''

async def appareil(g, email, nom, taille=ORDI, installe=True):
    """un appareil inventé : le navigateur l'abonne, tests/banc/google.js reçoit et déchiffre ce que le script lui envoie"""
    ctx = await g.navigateur.new_context(**taille, locale='fr-FR', timezone_id='Europe/Paris', service_workers='block'); await ctx.add_init_script(FAUX_PUSH)
    if taille is TEL: await ctx.add_init_script("Object.defineProperty(navigator, 'standalone', { value: %s })" % ('true' if installe else 'false'))
    await ctx.route(lambda u: not u.startswith(g.url), lambda r: r.fulfill(status=200, content_type='text/html', body=''))
    abo = await g.google("(globalThis.TEL = globalThis.TEL || {}, TEL.%s = M.appareil('%s', 'web.push.apple.com'), JSON.stringify(TEL.%s.abonnement))" % (nom, nom, nom))
    await ctx.add_init_script('window.__push.appareil = ' + abo)
    p = await ctx.new_page(); p.set_default_timeout(8000); p.on('pageerror', lambda e: g.erreurs.append(str(e)))
    await p.goto(g.url); await p.wait_for_selector('#wlRedir'); await g.connecter(p, email); await g.entrer(p); await aller(p, 'projet'); return p

async def notifications(g):
    c = await appareil(g, CONTRIB, 'cleo', TEL)
    check('notifications pas encore ouvertes : un contributeur ne voit rien', not await c.locator('#nfCard').count())
    a = await appareil(g, ADMIN, 'ada')
    check('propriétaire : la carte, le bouton, le réglage pour l’équipe décoché, aucune question posée', await a.locator('#nfActiver').is_visible() and not await a.is_checked('#nfOuvrir') and await a.evaluate('__push.demandes') == 0, await lire(a, '#nfCard'))
    await a.click('#nfActiver'); check('activer : l’appareil est enregistré', await attendre(a, '#nfCard', 'Activées sur cet appareil'), await lire(a, '#nfCard'))
    await a.click('#nfEssai'); ok = await attendre(a, '.nfessais', 'envoyée')
    check('essai : arrivé, signé, déchiffré par l’appareil, et l’écran le dit', ok and await g.google('TEL.ada.recus.length') == 1 and 'Essai réussi' in await g.google('JSON.stringify(TEL.ada.recus)'), await g.google('JSON.stringify(TEL.ada.recus)'))
    await g.google('TEL.ada.statut = 403'); await a.click('#nfEssai'); check('essai refusé : la raison est affichée', await attendre(a, '.nfessais li.ko', 'signature refusée'), await lire(a, '#nfCard')); await g.google('TEL.ada.statut = 201')
    await a.check('#nfOuvrir'); check('ouvrir à l’équipe', await attendre(a, '#nfOk', 'peut maintenant'), await lire(a, '#nfCard'))
    await revenir(c); check('ouvertes : le contributeur voit la carte, pas le réglage', await attendre(c, '#nfCard', 'Activer les notifications') and not await c.locator('#nfOuvrir').count())
    await c.evaluate("__push.reponse = 'denied'"); await c.click('#nfActiver'); check('refusées sur le téléphone : l’écran dit où les autoriser', await attendre(c, '#nfCard', 'bloquées sur cet appareil[^]*Réglages'), await lire(c, '#nfCard'))
    await c.evaluate("__push.permission = 'default'; __push.reponse = 'granted'; window.__web.app.render()"); await c.click('#nfActiver'); await attendre(c, '#nfCard', 'Activées')
    await c.add_init_script("window.__push.permission = 'granted'"); await c.reload(); await g.entrer(c); await aller(c, 'projet')
    check('page rouverte : toujours activées', await attendre(c, '#nfCard', 'Activées sur cet appareil'), await lire(c, '#nfCard'))
    await c.evaluate("__push.message({ data: { quoi: 'ouvrir', hash: 'seq-202' } })"); await c.wait_for_timeout(200); check('notification touchée, app ouverte : la bonne page', await c.evaluate('location.hash') == '#seq-202')
    await c.evaluate("__push.message({ data: { quoi: 'ouvrir', hash: '\"><img src=x>' } })"); check('adresse douteuse : ignorée', await c.evaluate('location.hash') == '#seq-202')
    await aller(c, 'projet'); await c.click('[data-act=webLogout]'); await c.wait_for_selector('#wlRedir')
    reste = await g.google("M.appel('contrib@test.fr', 'notifications', { quoi: 'lire' }).notifs.appareils.length"); check('déconnexion : l’appareil ne reçoit plus rien', reste == 0, reste)
    d = await appareil(g, CONTRIB, 'cleo2', TEL, False); check('iPhone sans l’icône sur l’écran d’accueil : la marche à suivre', await attendre(d, '#nfCard', 'écran d’accueil[^]*Partager') and not await d.locator('#nfActiver').count(), await lire(d, '#nfCard'))

async def notification_affichee(g):
    """le vrai service worker : ce qu'il montre, et ce qu'ouvre un toucher"""
    r = json.loads(subprocess.run(['node', '-e', '''
      const L = {}, vu = [], ouvert = [], ordre = [], posts = [], F = { fenetres: [] };
      const self = { addEventListener: (t, f) => { L[t] = f; }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => F.fenetres, openWindow: async u => ouvert.push(u) },
        registration: { scope: 'https://x.test/app/', showNotification: async (t, o) => { vu.push([t, o.body, o.tag || '', o.data.hash]); ordre.push('vue'); } },
        importScripts: () => { self.window.DEP_CONFIG = { SCRIPT_URL: 'https://script.test/exec' }; }, navigator: { setAppBadge: async n => ordre.push('pastille ' + n) },
        fetch: async (u, o) => { ordre.push('accuse'); posts.push([u, o.mode, o.body]); } };
      new Function('self', process.argv[1])(self);
      const dire = (t, e) => new Promise(f => L[t](Object.assign({ waitUntil: p => Promise.resolve(p).then(f) }, e))), touche = h => ({ notification: { close() {}, data: { hash: h } } });
      (async () => {
        await dire('push', { data: { json: () => ({ titre: 'GARAGE : 1 changement', texte: 'ACCESSOIRES : Mis à jour', hash: 'decor-garage', tag: 'd1' }) } });
        await dire('push', { data: { json: () => ({ titre: 'Note', hash: 'aranger', n: 3, j: 'jeton-1' }) } });
        await dire('push', { data: null }); await dire('push', { data: { json: () => { throw 1; } } });
        await dire('notificationclick', touche('seq-1'));
        const m = []; F.fenetres = [{ url: 'https://x.test/app/#projet', postMessage: x => m.push(x), focus: async () => m.push('avant') }];
        await dire('notificationclick', touche('seq-2'));
        console.log(JSON.stringify({ vu, ouvert, m, ordre, posts }));
      })();''', (Path(g.app) / 'sw.js').read_text(encoding='utf-8')], capture_output=True, text=True, check=True).stdout)
    check('notification : titre, texte, une par décor', r['vu'][0] == ['GARAGE : 1 changement', 'ACCESSOIRES : Mis à jour', 'd1', 'decor-garage'], r)
    check('affichée d’abord, puis le nombre sur l’icône et la confirmation au script', r['ordre'][:4] == ['vue', 'vue', 'pastille 3', 'accuse'] and r['posts'] == [['https://script.test/exec', 'no-cors', '{"action":"accuse","jeton":"jeton-1"}']], r)
    check('sans texte ou illisible : une notification s’affiche quand même', [x[0] for x in r['vu'][2:]] == ['Du nouveau dans le dépouillement'] * 2, r)
    check('toucher : ouvre l’app à la bonne page, ou y mène l’app déjà ouverte', r['ouvert'] == ['https://x.test/app/#seq-1'] and r['m'] == [{'quoi': 'ouvrir', 'hash': 'seq-2'}, 'avant'], r)

async def notifications_suivies(g):
    """version 26 : état des appareils, essai confirmé, dernières alertes, pastille, réactivation au retour sur son compte"""
    accuser = lambda nom: g.google("(() => { const r = TEL.%s.recus, x = r[r.length - 1]; return JSON.parse(M.recevoir(JSON.stringify({ action: 'accuse', jeton: x.j }))).ok; })()" % nom)
    notes = lambda *t: g.google("%s.map((t, i) => M.appel('contrib@test.fr', 'envoyerNote', { cleNote: 'note-' + i + '-' + Math.random().toString(36).slice(2, 12), jour: '2026-12-30', decor: 'GARAGE', lieu: '', texte: t }).ok)" % json.dumps(t))
    await g.google("(M.lancer('installerAutomatismes'), M.appel('admin@test.fr', 'modifierPersonne', { email: 'contrib@test.fr', role: 'contributeur', nom: 'Cleo', reperage: true }).ok)")
    a = await appareil(g, ADMIN, 'ada', TEL)
    check('sans appareil : la carte cite les notes de repérage et l’e-mail de secours', 'note de repérage' in await lire(a, '#nfCard') and '15 minutes' in await lire(a, '#nfCard'), await lire(a, '#nfCard'))
    await a.click('#nfActiver'); check('activé : rien reçu pour l’instant', await attendre(a, '#nfCard', 'Rien reçu pour l’instant'), await lire(a, '#nfCard'))
    await a.click('#nfEssai'); check('essai : en attente de confirmation', await attendre(a, '.nfessais', 'en attente de confirmation'), await lire(a, '#nfCard'))
    ok = await accuser('ada'); check('essai : reçu, l’écran le dit tout seul', ok and await attendre(a, '.nfessais', 'et reçue ✓') and await attendre(a, '.nfici', 'Dernière notification reçue'), await lire(a, '#nfCard'))
    r = await notes('Moquette à changer.', 'Prises à cacher.'); await g.google("(M.avancer(5 * 60000), M.lancer('envoyerAlertes'), 1)")
    await accuser('ada'); await g.google("(M.avancer(5 * 60000), M.lancer('envoyerAlertes'), 1)")
    check('deux notes : deux notifications numérotées', all(r) and await g.google("TEL.ada.recus.slice(1).map(x => x.n).join()") == '1,2', await g.google('JSON.stringify(TEL.ada.recus)'))
    await a.evaluate("window.__badge = 0; navigator.clearAppBadge = async () => { window.__badge++; }")
    await revenir(a); check('app rouverte : la pastille s’efface, le compte repart de zéro', await g.google_devient("M.appel('admin@test.fr', 'projet').notifs.nonLues === 0") and await a.evaluate('__badge') > 0)
    await a.click('.pjliens a[href="#alertes"]'); ok = await attendre(a, '.alliste', 'Moquette'); t = await lire(a, '#main')
    check('dernières alertes : les deux notes, la dernière d’abord, avec ce que l’appareil a répondu', ok and t.index('prises') < t.index('moquette') and t.count('nouveau') == 2 and 'reçue ·' in t and ('pas encore confirmée' in t or 'pas de confirmation' in t) and 'essai' not in t, t)
    check('dernières alertes : rien ne dépasse sur téléphone', await a.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    await a.click('.alliste a'); check('une alerte mène à sa page', await a.evaluate('location.hash') == '#aranger')
    # déconnexion puis retour : réactivées sans rien demander
    await aller(a, 'projet'); await a.click('[data-act=webLogout]'); await a.wait_for_selector('#wlRedir'); await a.evaluate("__push.permission = 'granted'")
    check('déconnexion : l’adresse e-mail n’est gardée nulle part sur l’appareil', not await a.evaluate("JSON.stringify(localStorage).includes('admin@test.fr')"))
    nb = "M.appel('%s', 'notifications', { quoi: 'lire' }).notifs"
    await g.google("M.appel('admin@test.fr', 'notifications', { quoi: 'ouvrir', ouvertes: true }).ok")
    await g.connecter(a, CONTRIB); await g.entrer(a); await a.wait_for_timeout(600)
    check('un autre compte sur le même appareil : rien ne s’active tout seul', await g.google((nb % CONTRIB) + '.appareils.length') == 0)
    await aller(a, 'projet'); await a.click('[data-act=webLogout]'); await a.wait_for_selector('#wlRedir')
    await g.connecter(a, ADMIN); await g.entrer(a); check('retour sur son compte : notifications réactivées, un seul appareil listé', await g.google_devient((nb % ADMIN) + '.appareils.length === 1'), await g.google('JSON.stringify(' + (nb % ADMIN) + ')'))
    await aller(a, 'projet'); await a.click('.nfici [data-act=nfArreter]'); await attendre(a, '#nfCard', 'Activer les notifications')
    await a.click('[data-act=webLogout]'); await a.wait_for_selector('#wlRedir'); await g.connecter(a, ADMIN); await g.entrer(a); await a.wait_for_timeout(600)
    check('désactivées exprès : elles le restent au retour', await g.google((nb % ADMIN) + '.appareils.length') == 0)

async def service_worker_reel(g):
    """le vrai service worker, dans Chromium : une notification reçue est affichée, puis confirmée au script"""
    ctx = await g.navigateur.new_context(**ORDI, permissions=['notifications']); p = await ctx.new_page(); cdp = await ctx.new_cdp_session(p); regs = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: regs.extend(e['registrations'])); await cdp.send('ServiceWorker.enable')
    await p.goto(g.url); await p.evaluate('navigator.serviceWorker.ready.then(() => 1)'); await p.wait_for_timeout(300)
    await g.google("(globalThis.TEL = {}, TEL.ada = M.appareil('ada'), M.appel('admin@test.fr', 'notifications', { quoi: 'abonner', v: 26, abonnement: TEL.ada.abonnement, nom: 'Mac' }), M.appel('admin@test.fr', 'notifications', { quoi: 'essai' }).ok)")
    data = await g.google('JSON.stringify(TEL.ada.recus[0])')
    await cdp.send('ServiceWorker.deliverPushMessage', {'origin': g.url.rstrip('/'), 'registrationId': regs[-1]['registrationId'], 'data': data})
    check('vrai service worker : le script reçoit la confirmation', await g.google_devient("M.appel('admin@test.fr', 'projet').notifs.appareils[0].recu > 0"), [data, regs[-1:]])

async def chef_et_reglages(g):
    p = await g.ouvrir(ADMIN); await aller(p, 'projet'); await attendre(p, '#emPanel', 'Récap quotidien')
    t = await lire(p, '#emPanel'); choix = [x.strip() for x in await p.locator('#emAlertes option').all_text_contents()]
    check('mes e-mails : récap à 7 h, trois choix d’alertes, « Toujours envoyés »', await p.input_value('#emHeure') == '7' and choix == ['Toutes les nouveautés', 'Ce qui me concerne', 'Aucune'] and '10 à 30 minutes' in t and 'toujours envoyés les propositions à valider et les demandes d’accès' in t, t)
    await aller(p, 'personnes'); await p.wait_for_selector('[data-pchef]'); case = f'[data-pchef="{CONTRIB}"]'
    check('Personnes : case « Chef déco » pour un contributeur, pas pour un administrateur', await p.locator('[data-pchef]').count() == await p.locator(case).count() == 1)
    await p.check(case); ok = await g.google_devient("M.onglets.UTILISATEURS.objets().find(l => l.EMAIL === 'contrib@test.fr')['CHEF DECO'] === 'OUI'")
    check('Chef déco : écrit dans UTILISATEURS, et dit', ok and await attendre(p, '#pOk', 'e-mails du chef déco'), await lire(p, '#main'))
    c = await g.ouvrir(CONTRIB); await aller(c, 'projet'); check('chef déco : il lit ce qu’il reçoit toujours', await attendre(c, '.emtoujours', 'propositions en attente'), await lire(c, '#emPanel'))
    await g.google("M.appel('sam@test.fr', 'demanderAcces', { message: 'Bonjour' })"); await p.click('[data-act=webPReload]'); await p.wait_for_selector('[data-act=webDRefuser]')
    check('demande d’accès : le refus annonce un e-mail', 'refuser lui envoie un e-mail court' in await lire(p, '#pDemandes'), await lire(p, '#pDemandes'))
    await p.click('[data-act=webDRefuser]'); await p.click('[data-act=webDRefuser]'); check('refusé : l’e-mail est parti', await attendre(p, '#pOk', 'refusée. Un e-mail court') and await g.google("M.mails.some(m => m.a === 'sam@test.fr')"), await lire(p, '#main'))

async def onglet_questions_masque(g):
    onglets = lambda q: q.evaluate("[...document.querySelectorAll('nav.tabs a')].filter(a => a.offsetParent).map(a => a.dataset.v)")
    lignes = lambda q: q.locator('#main table tbody a.rowl').count()
    await g.google("M.appel('contrib@test.fr', 'poserQuestion', { seq: '203', question: 'Quel badge ?', pour: ['MES'] })")
    p = await g.ouvrir(ADMIN); c = await g.ouvrir(CONTRIB, TEL)
    check('onglet Questions masqué au départ, ordinateur et téléphone', await onglets(p) == await onglets(c) == ['sequences', 'decors', 'tournage', 'projet'], [await onglets(p), await onglets(c)])
    total = await lignes(p); n = int(re.search(r'\d+', await lire(p, '#fQuestions'))[0]); await p.click('#fQuestions'); await p.wait_for_timeout(100)
    vus = await lignes(p); check('filtre « Questions ouvertes » : seulement ces séquences, dont la 203', vus == n < total and '203' in await lire(p, '#main table') and 'questions ouvertes' in await lire(p, '.activef'), [total, n, vus])
    await p.locator('[data-act=clearFilters]:visible').first.click(); check('« Tout afficher » le retire', await lignes(p) == total)
    await aller(p, 'questions'); check('ancienne adresse #questions : le tableau filtré', await lignes(p) == n)
    await aller(c, 'questions'); check('téléphone : le texte de la question sous la séquence', 'quel badge ?' in await lire(c, '#main'), await lire(c, '#main'))
    await aller(c, 'seq-203'); check('page séquence : la question y reste', 'quel badge ?' in await lire(c, '#qBlock') and await c.locator('#qPoser').is_visible())
    await aller(c, 'projet'); check('contributeur : pas de réglage du menu', not await c.locator('#menuCard').count())
    ecrit = lambda v: g.google_devient("M.onglets.PARAMETRES.txt().some(l => l[0] === 'ONGLET QUESTIONS' && l[1] === '%s')" % v)
    await aller(p, 'projet'); await p.check('#mnQuestions'); ok = await ecrit('OUI'); await p.wait_for_timeout(300)
    check('case cochée : écrit dans PARAMETRES, l’onglet apparaît tout de suite', ok and 'questions' in await onglets(p), await onglets(p))
    await revenir(c); await c.wait_for_function("() => document.querySelector('nav.tabs a[data-v=questions]').offsetParent"); await aller(c, 'questions')
    check('puis chez toute l’équipe, avec son écran', await attendre(c, 'h1', 'Questions') and 'quel badge ?' in await lire(c, '#qList'))
    await p.uncheck('#mnQuestions'); ok = await ecrit('NON'); await p.wait_for_timeout(300); check('décochée : l’onglet disparaît', ok and 'questions' not in await onglets(p))

async def numeros_perdus(g):
    """numéros du PDT reliés à des séquences qui ne sont plus dans le dépouillement (défaut vu par Corentin le 26/12/2026)"""
    p = await g.ouvrir(ADMIN); await aller(p, 'tournage')
    await deposer_pdt(p, 'PDT V3.0.pdf', 'pdt-3.0.pdf'); await p.wait_for_selector('[data-act=pdtAppliquer]')
    while await p.evaluate("(() => { const s = [...document.querySelectorAll('select[data-pdtnum]')].find(x => !x.value); if (!s) return false; s.value = '-'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()"): await p.wait_for_timeout(30)
    await appliquer_pdt(p); await p.wait_for_timeout(300); avant = await p.locator('.tavis').count()
    # comme chez lui : deux numéros reliés à eux-mêmes quand le PDT a été appliqué, dont la séquence a disparu depuis (ni tableau, ni scénario)
    a, b, liens = '856A', '862', "M.onglets.PDT.objets().map(l => l.SEQUENCE)"
    await g.google("(() => { const P = M.onglets.PDT, h = P.txt()[0], n = h.findIndex(t => /^NUMERO/.test(t)) + 1, s = h.indexOf('SEQUENCE') + 1; P.objets().filter(l => l.SEQUENCE && l.SEQUENCE !== '-').slice(0, 2).forEach((l, i) => { const x = ['856A', '862'][i]; P.ecrire(l._ligne, n, x); P.ecrire(l._ligne, s, x); }); })()")
    await revenir(p); ok = await attendre(p, '.tavis', f'({a} et {b}|{b} et {a}) ne sont pas dans le dépouillement')
    check('bandeau : les numéros sont nommés', ok and avant == 0, [a, b, await lire(p, '#main')])
    await aller(p, 'pdt'); t = await lire(p, '#main')
    check('même compte sur l’écran « Relier », jamais « Tout est relié »', 'à vérifier · 2 points' in t and 'tout est relié' not in t and t.count('elle n’y est plus') == 2, t)
    await p.locator('select[data-pdtnum]').first.select_option('-'); await p.wait_for_timeout(100); await appliquer_pdt(p)
    ok = await attendre(p, '.tavis', 'n’est pas dans le dépouillement'); t = await lire(p, '.tavis')
    check('l’un laissé de côté : le bandeau ne nomme plus que l’autre', ok and len([x for x in (a, b) if re.search(r'\b' + x + r'\b', t)]) == 1, t)
    L = await g.google(liens); check('le lien de l’autre reste écrit : si la séquence revient, il remarche', len([x for x in (a, b) if x in L]) == 1, L)

async def nouvelle_version(g):
    ctx = await g.navigateur.new_context(**TEL, locale='fr-FR', timezone_id='Europe/Paris', service_workers='block'); lus, pages = [], []
    await ctx.route(lambda u: not u.startswith(g.url), lambda r: r.fulfill(status=200, content_type='text/html', body=''))
    V = json.loads((Path(g.app) / 'version.json').read_text())
    async def version(r): lus.append(time.time()); await r.fulfill(status=200, content_type='application/json', body=json.dumps(V))
    await ctx.route('**/version.json*', version)
    p = await ctx.new_page(); p.set_default_timeout(8000); p.on('pageerror', lambda e: g.erreurs.append(str(e))); p.on('framenavigated', lambda f: pages.append(f.url))
    await p.goto(g.url); await p.wait_for_selector('#wlRedir'); await g.connecter(p, ADMIN); await g.entrer(p); affiche = time.time()
    for _ in range(80):
        if lus: break
        await p.wait_for_timeout(100)
    check('fichier de version : quelques octets, lu une fois, après l’affichage', len(lus) == 1 and lus[0] >= affiche - .3 and (Path(g.app) / 'version.json').stat().st_size < 40, [affiche, lus])
    await p.wait_for_timeout(200); check('à jour : pas de bandeau', not await p.locator('#majBar').count())
    V['n'] += 1; retour = "() => { window.__web.maj.lu = 0; document.dispatchEvent(new Event('visibilitychange')); }"
    await p.evaluate(retour); check('retour sur l’app après une livraison : le bandeau', await attendre(p, '#majBar', 'Nouvelle version disponible'))
    r = await p.evaluate("() => { const a = document.querySelector('#majBar').getBoundingClientRect(), t = document.querySelector('nav.tabs').getBoundingClientRect(); return [a.bottom, t.top, a.left, a.right]; }")
    check('téléphone : au-dessus du menu, dans l’écran', r[0] <= r[1] and r[2] >= 0 and r[3] <= 390, r)
    await p.click('#majTard'); await p.evaluate(retour); await p.wait_for_timeout(400); check('« Plus tard » : il ne revient pas pour cette version', not await p.locator('#majBar').count())
    V['n'] += 1; await p.evaluate(retour); await p.wait_for_selector('#majGo')
    await aller(p, 'projet'); await p.select_option('#emAlertes', 'aucune'); await p.evaluate('window.temoin = 1'); await p.click('#majGo')
    check('réglage pas enregistré : rien n’est rechargé, c’est dit', await attendre(p, '#majBar', 'n’est pas enregistrée') and await p.evaluate('window.temoin') == 1)
    await p.click('[data-act=webEmCancel]')
    await aller(p, 'seq-202'); await p.locator('[data-act=webModOn]:visible').first.click(); await p.fill('#webModal textarea[aria-label=NOTES]', 'Texte en cours')
    check('fenêtre ouverte : le bandeau ne la gêne pas', not await p.locator('#majBar').is_visible())
    async with p.expect_navigation(): await p.evaluate("document.getElementById('majGo').click()")
    try: await p.wait_for_selector('#webModal textarea[aria-label=NOTES]'); v = await p.input_value('#webModal textarea[aria-label=NOTES]')
    except Delai: v = ''
    check('mise à jour : page rechargée, le texte en cours est toujours là', await p.evaluate('window.temoin') is None and v == 'Texte en cours', v)


ESSAIS = (plan_de_travail, episode_un, ecarts, versions, fiche_decor, villes_tournage, tableau, propositions, import_tableau, import_coupe, remplacer_tout, remplacer_incidents, remplacer_par_episode, excel_telecharge, couleurs, couleurs_import, couleurs_ailleurs, numeros_decales, dates_a_verifier, import_decale, a_verifier, saisie_gardee, reseau, historique, lisibilite, demande_acces, dossiers_equipe, notes_reperage, reperage_telephone, envoi_repris, fenetre_occupee, saisie_rechargee, audit_telephone, reponse_colonne, deconnexion,
          notifications, notifications_suivies, notification_affichee, service_worker_reel, chef_et_reglages, onglet_questions_masque, numeros_perdus, nouvelle_version)

async def main():
    # sans argument : tout ; « 1/2 » : une moitié (run_tests.py lance les deux ensemble) ; sinon des noms d'essais
    part = re.fullmatch(r'(\d)/(\d)', sys.argv[1]) if len(sys.argv) > 1 else None
    choisis = [e for i, e in enumerate(ESSAIS) if i % int(part[2]) == int(part[1]) - 1] if part else [e for e in ESSAIS if len(sys.argv) < 2 or e.__name__ in sys.argv]
    with tempfile.TemporaryDirectory() as dossier:
        subprocess.run([sys.executable, str(ROOT / 'build' / 'build_web.py'), dossier], check=True, capture_output=True)
        async with async_playwright() as pw:
            nav = await pw.chromium.launch(**({'executable_path': os.environ['PW_CHROMIUM']} if os.environ.get('PW_CHROMIUM') else {}))
            g = Banc(nav, dossier); await g.demarrer()
            for essai in choisis:
                await g.google('nouveau()'); g.erreurs.clear()
                try: await essai(g)
                except Exception: check(essai.__name__ + ' : va jusqu’au bout', False, traceback.format_exc()[-400:])
                check(essai.__name__ + ' : aucune erreur JavaScript', not g.erreurs, g.erreurs[:3])
                for c in nav.contexts: await c.close()
            g.node.stdin.close(); await g.node.wait(); await nav.close()
    bad = [r for r in results if not r[0]]
    print(f"\n{len(results) - len(bad)} / {len(results)} tests réussis (app et script ensemble)")
    sys.exit(1 if bad else 0)

if __name__ == '__main__': asyncio.run(main())
