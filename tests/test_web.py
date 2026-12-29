# Tests de l'app web (jalons 1 à 4b) : le Google Sheet est la source ; rôles et écran Personnes ; propositions et validation ;
# mode Modifier, questions, fiches décors, remarques, informations du projet, FDS, app installable.
#   python3 tests/test_web.py        (PW_CHROMIUM=/chemin/chrome si besoin)
# Construit l'app web dans un dossier temporaire, la sert à une adresse simulée (https://app.test/), simule Google
# (bouton de connexion) et le script Apps Script (réponses calculées comme script/Code.gs à partir du Sheet de test
# tests/fixtures/sheet-test.json et des PDF tests/fixtures/ep1-3.pdf). Compare ensuite chaque vue avec l'outil v4
# (hors ligne) alimenté par le .numbers du même jeu de test : les chiffres doivent être identiques.
import asyncio, base64, copy, hashlib, json, os, re, subprocess, sys, tempfile, time
import openpyxl
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / 'tests' / 'fixtures'
A = json.load(open(FIX / 'attendu.json', encoding='utf-8'))
V = json.load(open(ROOT / 'version.json', encoding='utf-8'))
SHEET0 = json.load(open(FIX / 'sheet-test.json', encoding='utf-8'))
SHEET0['tabs']['PARAMETRES'].insert(6, ['ONGLET QUESTIONS', 'OUI', ''])   # version 25 : onglet masqué par défaut, montré ici (masqué : voir test_banc.py)
SCRIPT_URL = 'https://script.test/macros/s/X/exec'
CONF = "window.DEP_CONFIG={CLIENT_ID:'c.apps.googleusercontent.com',SCRIPT_URL:'%s'};" % SCRIPT_URL
results = []
def check(name, ok, detail=''):
    results.append((bool(ok), name, detail))
    print(('OK     ' if ok else 'ÉCHEC  ') + name + (('  · ' + str(detail)[:300]) if detail and not ok else ''))

GSI_STUB = """window.google={accounts:{id:{
  initialize:function(o){window.__cb=o.callback},
  renderButton:function(el){var b=document.createElement('button');b.id='fakeg';b.type='button';b.textContent='Google';
    b.onclick=function(){window.__cb({credential:window.__next})};el.appendChild(b)},
  prompt:function(){window.__prompted=(window.__prompted||0)+1}, disableAutoSelect:function(){}}}};"""
MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
def b64u(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
def jwt(email, exp=None, nonce=None):
    c = {'email': email, 'exp': exp or int(time.time()) + 3600}
    if nonce: c['nonce'] = nonce
    return b64u({'alg': 'RS256'}) + '.' + b64u(c) + '.sig'

# ---------- script Google simulé (mêmes règles que script/Code.gs) ----------
class Script:
    def __init__(self):
        self.tabs = copy.deepcopy(SHEET0['tabs']); self.fonds = dict(SHEET0['fonds'])
        self.users = {'admin@test.fr': 'administrateur', 'lect@test.fr': 'contributeur'}
        self.pdfs = [{'id': f'PDF{e}xxxxxxxxxxxxxxxxxxxx', 'nom': f'TEST episode {e}.pdf', 'maj': 1733300000000 + e, 'path': FIX / f'ep{e}.pdf'} for e in (1, 2, 3)]
        self.cache = {}; self.calls = []; self.delay = 0; self.down = False
        self.noms = {}; self.journal = []; self.proprio = 'admin@test.fr'
        self.soum = []; self.jrnl = []; self.photos = []; self.fds = []; self.fdslu = {}
        self.demandes = []; self.prefs = {}; self.imports = []; self.fiches = {'dossier': False, 'nom': '', 'fichiers': []}
        self.fusions = []; self.toks = []
        self.drive = {'dossier': {'nom': 'TEST projet', 'url': 'https://drive.test/f/racine'}, 'dossiers': [{'nom': n, 'url': 'https://drive.test/f/' + n} for n in ('DECORS', 'FDS', 'SCENARIOS')]}
        self.corr = {}; self.fichiersDrive = {}; self.tableaux = {}
    def projet(self, connu):
        d = {'sheet': {'nom': 'TEST Jalon 1', 'fuseau': 'Europe/Paris'},
             'dep': {'onglet': 'DEPOUILLEMENT', 'valeurs': self.tabs['DEPOUILLEMENT'], 'fonds': self.fonds},
             'parametres': self.tabs['PARAMETRES'], 'decors': self.tabs['DECORS'], 'drive': self.drive, 'questions': self.tabs.get('QUESTIONS', []), 'fiches': self.fiches, 'pdt': None,
             'scenarios': {'dossier': True, 'nom': 'SCENARIOS', 'fichiers': [{'id': p['id'], 'nom': p['nom'], 'maj': p['maj'], 'taille': 2000,
                'lus': [k for k in self.cache if k.startswith(p['id'] + '-' + str(p['maj']) + '-')]} for p in self.pdfs]}}
        emp = hashlib.md5(json.dumps(d, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        hors = {'maj': '2026-12-04T21:05:00.000Z', 'attente': self.attente(), 'photos': [{k: v for k, v in ph.items() if k != 'json'} for ph in reversed(self.photos)]}
        if self.fusions: d['dep']['fusions'] = list(self.fusions)
        if connu == emp: return {'inchange': True, 'empreinte': emp, 'lu': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), **hors}
        d['empreinte'] = emp; d['lu'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()); return {**d, **hors}
    def handle(self, body):
        c = json.loads(body); a = c.get('action'); self.calls.append(a); self.toks.append(str(c.get('idToken', ''))[:3])
        try:
            p = json.loads(base64.urlsafe_b64decode(c['idToken'].split('.')[1] + '==='))
        except Exception:
            return {'ok': False, 'code': 'NON_CONNECTE', 'message': 'Aucun jeton'}
        if p.get('exp', 0) < time.time(): return {'ok': False, 'code': 'JETON_EXPIRE', 'message': 'Connexion expirée'}
        email = p['email']; role = self.users.get(email)
        if role not in DROITS: role = None   # version 14 : plus de rôle lecteur (une ligne « lecteur » restante = rôle illisible, sans accès)
        if not role:
            # jalon 4b : seule la demande d'accès est possible
            dem = next((d for d in self.demandes if d['email'] == email and d['statut'] == 'en attente'), None)
            if a == 'demanderAcces':
                if dem: return {'ok': False, 'code': 'LIMITE', 'message': 'Ta demande est déjà partie.', 'demande': dem['date']}
                self.demandes.append({'email': email, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'message': c.get('message', ''), 'statut': 'en attente'})
                return {'ok': True, 'code': 'DEMANDE', 'email': email, 'fait': 'demandee', 'demande': self.demandes[-1]['date']}
            return {'ok': False, 'code': 'NON_AUTORISE', 'email': email, 'message': 'non autorisé', 'demande': dem['date'] if dem else ''}
        base = {'ok': True, 'email': email, 'role': role, 'droits': DROITS[role], 'version': 'jalon2-test', 'dureeScriptMs': 5}
        # retours du 07/12/2026 : après un jeton Google, le script renvoie un laissez-passer de 30 jours
        if not c['idToken'].startswith('S1.'): base['session'] = 'S1.' + b64u({'email': email, 'exp': int(time.time()) + 30 * 86400}) + '.sig'
        requis = ACTIONS.get(a)
        if not requis: return {'ok': False, 'code': 'ACTION_INCONNUE', 'message': 'inconnue'}
        if requis not in DROITS[role]: return {'ok': False, 'code': 'REFUSE', 'message': 'Ton rôle (' + role + ') ne permet pas cette action.'}
        if a in ('ajouterPersonne', 'modifierPersonne', 'retirerPersonne'): return self.personne(base, a, c)
        if a == 'personnes': return {**base, **self.liste()}
        if a in J3: return getattr(self, 'j3_' + a)(base, c)
        if a in J4: return getattr(self, 'j4_' + a)(base, c)
        if a in J4B: return getattr(self, 'b4_' + a)(base, c)
        if a in J14: return getattr(self, 'v14_' + a)(base, c)
        if a == 'projet': return {**base, **self.projet(c.get('connu'))}
        pdf = next((x for x in self.pdfs if x['id'] == c.get('id')), None)
        if a == 'scenarioPdf': return {**base, 'base64': base64.b64encode(pdf['path'].read_bytes()).decode(), 'maj': pdf['maj']}
        if a == 'scenarioLu':
            j = self.cache.get(c['cle']); return {**base, 'json': j} if j else {'ok': False, 'code': 'ABSENT'}
        if a == 'enregistrerLecture':
            for k in [k for k in self.cache if k.startswith(c['id'] + '-')]: del self.cache[k]
            self.cache[c['cle']] = c['json']; return {**base, 'enregistre': True}
        return {'ok': False, 'code': 'ACTION_INCONNUE'}

    # ---------- jalon 3 (mêmes règles que script/Code.gs, en plus simple) ----------
    def dep(self): return self.tabs['DEPOUILLEMENT']
    def col(self, nom):
        h = [' '.join(str(x).split()) for x in self.dep()[0]]; nom = ' '.join(str(nom).split())
        return h.index(nom) if nom in h else -1
    def ligne(self, seq):
        f = [i for i, r in enumerate(self.dep()) if i > 0 and r[0].strip() == str(seq).strip()]
        return f[0] if len(f) == 1 else -1
    def attente(self): return [{'id': p['id'], 'type': p['type'], 'seq': p['seq'], 'colonne': p['colonne'], 'email': p['email'], 'question': p['donnees'].get('question', '')} for p in self.soum if p['statut'] == 'en attente']
    def jr(self, **o):
        if 'import_' in o: o['import'] = o.pop('import_')
        o.update({'n': len(self.jrnl) + 2, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}); self.jrnl.append(o); return o['n']
    def etat(self, p):
        p = dict(p)
        if p['statut'] != 'en attente': return p
        if p['type'] == 'cellule':
            i, c = self.ligne(p['seq']), self.col(p['colonne'])
            if i < 0 or c < 0: p['conflit'] = 'introuvable'; return p
            p['actuel'] = self.dep()[i][c].strip()
            if p['actuel'] != p['avant']: p['conflit'] = 'La cellule a changé depuis la proposition.'
        elif p['type'] == 'réponse à une question':
            r = next((r for r in self.qtab()[1:] if r[0] == p['donnees']['question']), None)
            p['question'] = r[2] if r else ''; p['actuel'] = r[6] if r else ''
            if p['actuel'] != p['avant']: p['conflit'] = 'Quelqu’un a répondu entre-temps.'
        return p
    def lp(self): return {'propositions': [self.etat(p) for p in reversed(self.soum)], 'limite': 30}
    def ecrire(self, i, c, t): self.dep()[i][c] = t
    def decaler(self, idx, delta):   # fonds « ligne:colonne » après insertion / suppression, comme le vrai Sheet
        out = {}
        for k, v in self.fonds.items():
            r, c = map(int, k.split(':'))
            if delta < 0 and r == idx: continue
            out[f'{r + delta if r >= idx + (1 if delta < 0 else 0) else r}:{c}'] = v
        self.fonds = out
    def j3_proposer(self, base, c):
        admin = base['role'] == 'administrateur'; t = c.get('type', 'cellule')
        ko = lambda code, m, **x: {'ok': False, 'code': code, 'message': m, **x}
        pid = 'P%d' % (len(self.soum) + 1)
        p = {'id': pid, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'email': base['email'], 'type': t, 'motif': c.get('motif', ''), 'statut': 'en attente',
             'decidePar': '', 'decideLe': '', 'ecrit': '', 'commentaires': '', 'donnees': {'seqColonne': c.get('seqColonne')}}
        direct = admin   # jalon 4 : « Mettre en file d'attente » retiré
        if t == 'cellule':
            if re.match(r'^(DATE (DE )?TOURNAGE|TOURNAGE)', c['colonne'].upper()): return ko('REFUSE', 'DATE TOURNAGE ne se modifie pas dans l’app : elle vient des feuilles de service.')
            i, k = self.ligne(c['seq']), self.col(c['colonne'])
            if i < 0 or k < 0: return ko('CONFLIT', 'introuvable')
            actuel = self.dep()[i][k].strip()
            if actuel != c.get('avant', '').strip(): return ko('CONFLIT', 'Cette cellule a changé dans le dépouillement depuis ta dernière lecture.', actuel=actuel)
            texte = c['texte'].replace('\r', '').rstrip()
            if texte.strip() == actuel: return ko('INCHANGE', 'Le texte proposé est identique au texte actuel.')
            if direct:
                self.ecrire(i, k, texte)
                n = self.jr(email=base['email'], action='modification directe', onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne=c['colonne'], avant=actuel, apres=texte, soumission='', propose='', seq=c['seq'])
                return {**base, 'fait': 'ecrit', 'journal': n, 'cellule': {'ligne': i + 1, 'col': k, 'texte': texte}, 'attente': self.attente()}
            p.update(seq=c['seq'], ligne=i + 1, colonne=c['colonne'], avant=actuel, texte=texte)
        elif t == 'ajout':
            v = c['valeurs']; seq = v.get(c['seqColonne'], '').strip()
            if self.ligne(seq) >= 0: return ko('EXISTE', 'La séquence ' + seq + ' existe déjà dans le Sheet.')
            ap = self.ligne(c['apres'])
            if direct:
                row = [''] * len(self.dep()[0])
                for k, x in v.items(): row[self.col(k)] = x
                self.dep().insert(ap + 1, row); self.decaler(ap + 1, 1)
                self.jr(email=base['email'], action='séquence ajoutée', onglet='DEPOUILLEMENT', ligne=str(ap + 2), colonne='(ligne entière)', avant='', apres='\n'.join(k + ' : ' + x for k, x in v.items()), soumission='', propose='', seq=seq)
                return {**base, 'fait': 'ecrit', 'ligneAjoutee': {'apres': ap + 1, 'valeurs': row}, 'attente': self.attente()}
            p.update(type='ajout de séquence', seq=seq, ligne=ap + 2, colonne='(ligne entière)', avant='Après la séquence ' + c['apres'], texte='\n'.join(k + ' : ' + x for k, x in v.items()))
            p['donnees'].update(valeurs=v, apres=c['apres'])
        else:
            i = self.ligne(c['seq'])
            if direct:
                del self.dep()[i]; self.decaler(i, -1)
                self.jr(email=base['email'], action='séquence supprimée', onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne='(ligne entière)', avant='', apres='', soumission='', propose='', seq=c['seq'])
                return {**base, 'fait': 'ecrit', 'ligneSupprimee': i + 1, 'attente': self.attente()}
            p.update(type='suppression de séquence', seq=c['seq'], ligne=i + 1, colonne='(ligne entière)', avant=' / '.join(self.dep()[i]), texte='(ligne supprimée)')
        self.soum.append(p)
        return {**base, 'fait': 'propose', 'id': pid, 'attente': self.attente()}
    def j3_propositions(self, base, c): return {**base, **self.lp()}
    def trouve(self, i): return next((p for p in self.soum if p['id'] == i), None)
    def j3_decider(self, base, c):
        p = self.trouve(c['id'])
        if p['statut'] != 'en attente': return {'ok': False, 'code': 'DEJA_DECIDE', 'message': 'Cette proposition est déjà ' + p['statut'] + '.'}
        stamp = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        if c['decision'] == 'refuser':
            p.update(statut='refusée', decidePar=base['email'], decideLe=stamp)
            if c.get('raison'): p['commentaires'] += ('\n' if p['commentaires'] else '') + base['email'] + ' : Refus : ' + c['raison']
            return {**base, 'fait': 'refusee', **self.lp()}
        statut = 'validée'
        if p['type'] == 'réponse à une question':
            t = self.qtab(); i = next(k for k, r in enumerate(t) if k and r[0] == p['donnees']['question'])
            if t[i][6] != p['avant'] and not c.get('force'): return {'ok': False, 'code': 'CONFLIT', 'message': 'Quelqu’un a répondu entre-temps. Rien n’a été écrit.', 'actuel': t[i][6], 'avant': p['avant']}
            ecrit = c['texte'] if c.get('texte') is not None else p['texte']
            if ecrit.strip() != p['texte']: statut = 'validée avec correction'
            t[i][6:9] = [ecrit, self.nom(p['email']), '04/12/2026']; vu = {'questions': t}
            self.jr(email=base['email'], action='réponse validée', onglet='QUESTIONS', ligne=str(i + 1), colonne='REPONSE', avant=p['avant'], apres=ecrit, soumission=p['id'], propose=p['texte'], seq=p['seq'])
        elif p['type'] == 'cellule':
            i, k = self.ligne(p['seq']), self.col(p['colonne'])
            actuel = self.dep()[i][k].strip()
            if actuel != p['avant'] and not c.get('force'):
                return {'ok': False, 'code': 'CONFLIT', 'message': 'La cellule a changé dans le dépouillement depuis la proposition. Rien n’a été écrit.', 'actuel': actuel, 'avant': p['avant']}
            ecrit = c['texte'] if c.get('texte') is not None else p['texte']
            if ecrit.strip() != p['texte']: statut = 'validée avec correction'
            self.ecrire(i, k, ecrit); vu = {'cellule': {'ligne': i + 1, 'col': k, 'texte': ecrit}}
            self.jr(email=base['email'], action='proposition validée' + (' avec correction' if statut != 'validée' else ''), onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne=p['colonne'], avant=actuel, apres=ecrit, soumission=p['id'], propose=p['texte'], seq=p['seq'])
        elif p['type'] == 'ajout de séquence':
            ap = self.ligne(p['donnees']['apres']); row = [''] * len(self.dep()[0])
            for k, x in p['donnees']['valeurs'].items(): row[self.col(k)] = x
            self.dep().insert(ap + 1, row); self.decaler(ap + 1, 1); ecrit = p['texte']; vu = {'ligneAjoutee': {'apres': ap + 1, 'valeurs': row}}
            self.jr(email=base['email'], action='séquence ajoutée', onglet='DEPOUILLEMENT', ligne=str(ap + 2), colonne='(ligne entière)', avant='', apres=ecrit, soumission=p['id'], propose='', seq=p['seq'])
        else:
            i = self.ligne(p['seq']); del self.dep()[i]; self.decaler(i, -1); ecrit = '(ligne supprimée)'; vu = {'ligneSupprimee': i + 1}
            self.jr(email=base['email'], action='séquence supprimée', onglet='DEPOUILLEMENT', ligne=str(p['ligne']), colonne='(ligne entière)', avant=p['avant'], apres='', soumission=p['id'], propose='', seq=p['seq'])
        p.update(statut=statut, decidePar=base['email'], decideLe=stamp, ecrit=ecrit)
        return {**base, 'fait': 'validee', 'statut': statut, **vu, **self.lp()}
    def j3_commenterProposition(self, base, c):
        p = self.trouve(c['id']); p['commentaires'] += ('\n' if p['commentaires'] else '') + base['email'] + ' : ' + c['texte']
        return {**base, 'fait': 'commentee', **self.lp()}
    def j3_retirerProposition(self, base, c):
        p = self.trouve(c['id'])
        if p['email'] != base['email']: return {'ok': False, 'code': 'REFUSE', 'message': 'Seule la personne qui a fait la proposition peut la retirer.'}
        p.update(statut='retirée'); return {**base, 'fait': 'retiree', 'attente': self.attente(), **self.lp()}
    def lj(self):
        annul = {e['soumission'][1:] for e in self.jrnl if e['action'] == 'annulation'}
        out = []
        for e in reversed(self.jrnl):
            e = dict(e); e['annulable'] = (e['action'] in ('réponse à une question', 'modification directe', 'proposition validée', 'proposition validée avec correction', 'fiche décor', 'question posée', 'réponse validée', 'séquence ajoutée') or (e['action'] == 'informations du projet' and e['colonne'] == 'TITRE')) and str(e['n']) not in annul
            e['annulePar'] = 'admin@test.fr' if str(e['n']) in annul else ''; out.append(e)
        return {'journal': out}
    def j3_journal(self, base, c): return {**base, **self.lj()}
    def j3_annuler(self, base, c):
        e = next(x for x in self.jrnl if x['n'] == c['n'])
        if e['action'] == 'séquence ajoutée':   # 4b : la ligne est retirée
            i = self.ligne(e['seq']); del self.dep()[i]; self.decaler(i, -1)
            self.jr(email=base['email'], action='annulation', onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne='(ligne entière)', avant=e['apres'], apres='(séquence retirée)', soumission='J%d' % e['n'], propose='', seq=e['seq'])
            return {**base, 'fait': 'annule', 'ligneRetiree': i + 1, 'ligneSupprimee': i + 1, **self.lj()}
        if e['onglet'] == 'PARAMETRES':   # 4b : titre du projet
            p = self.tabs['PARAMETRES']; lt = next(i for i, l in enumerate(p) if l[0] == 'TITRE')
            if p[lt][1] != e['apres'] and not c.get('force'): return {'ok': False, 'code': 'CONFLIT', 'message': 'Le titre a encore changé depuis.', 'actuel': p[lt][1]}
            p[lt][1] = e['avant']
            self.jr(email=base['email'], action='annulation', onglet='PARAMETRES', ligne=e['ligne'], colonne='TITRE', avant=e['apres'], apres=e['avant'], soumission='J%d' % e['n'], propose='', seq='')
            return {**base, 'fait': 'annule', 'parametres': p, **self.lj()}
        if e['onglet'] in ('DECORS', 'QUESTIONS'):   # jalon 4b
            t = self.tabs[e['onglet']]; n = int(e['ligne']) - 1; x = t[0].index(e['colonne'])
            if e['action'] == 'question posée':
                if t[n][6] and not c.get('force'): return {'ok': False, 'code': 'CONFLIT', 'message': 'Cette question a déjà une réponse.', 'actuel': t[n][6]}
                del t[n]
            else:
                if t[n][x] != e['apres'] and not c.get('force'): return {'ok': False, 'code': 'CONFLIT', 'message': 'Ce champ a encore changé depuis.', 'actuel': t[n][x]}
                t[n][x] = e['avant']
            self.jr(email=base['email'], action='annulation', onglet=e['onglet'], ligne=e['ligne'], colonne=e['colonne'], avant=e['apres'], apres=e['avant'], soumission='J%d' % e['n'], propose='', seq=e['seq'])
            return {**base, 'fait': 'annule', **({'decors': t} if e['onglet'] == 'DECORS' else {'questions': t}), **self.lj()}
        i, k = self.ligne(e['seq']), self.col(e['colonne'])
        actuel = self.dep()[i][k].strip()
        if actuel != e['apres'] and not c.get('force'): return {'ok': False, 'code': 'CONFLIT', 'message': 'La cellule a encore changé depuis. Rien n’a été annulé.', 'actuel': actuel}
        self.ecrire(i, k, e['avant']); vu = {'cellule': {'ligne': i + 1, 'col': k, 'texte': e['avant']}}
        self.jr(email=base['email'], action='annulation', onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne=e['colonne'], avant=actuel, apres=e['avant'], soumission='J%d' % e['n'], propose='', seq=e['seq'])
        return {**base, 'fait': 'annule', **vu, **self.lj()}
    def photo_now(self, date):
        n = len(self.photos) + 1
        self.photos.append({'id': 'PH%dxxxxxxxxxxxxxxxxxxxx' % n, 'nom': 'depouillement-%s-abc%d.json' % (date, n), 'date': date[:10] + 'T' + date[11:13] + ':' + date[13:15], 'empreinte': 'abc%d' % n,
            'json': json.dumps({'date': date, 'dep': {'onglet': 'DEPOUILLEMENT', 'valeurs': copy.deepcopy(self.dep()), 'fonds': dict(self.fonds)}})})
    def j3_photo(self, base, c):
        ph = next((x for x in self.photos if x['id'] == c['id']), None)
        return {**base, 'id': ph['id'], 'json': ph['json']} if ph else {'ok': False, 'code': 'INTROUVABLE', 'message': 'Photo introuvable.'}
    def j3_prendrePhoto(self, base, c):
        self.photo_now(time.strftime('%Y-%m-%d-%H%M')); return {**base, 'photo': {'prise': True}, 'photos': [{k: v for k, v in ph.items() if k != 'json'} for ph in reversed(self.photos)]}

    # ---------- jalon 4 (mêmes règles que script/Code.gs, en plus simple) ----------
    def j4_proposerLot(self, base, c):
        out = []
        for x in c['lot']:
            r = self.j3_proposer(base, x)
            out.append({'ok': True, 'fait': r['fait'], 'id': r.get('id'), 'cellule': r.get('cellule'), 'journal': r.get('journal')} if r.get('ok')
                       else {'ok': False, 'code': r['code'], 'message': r['message'], 'actuel': r.get('actuel')})
        return {**base, 'resultats': out, 'attente': self.attente()}
    QC = ['ID', 'SEQUENCE', 'QUESTION', 'POUR', 'POSEE PAR', 'POSEE LE', 'REPONSE', 'REPONDU PAR', 'REPONDU LE']
    def qtab(self):
        if 'QUESTIONS' not in self.tabs: self.tabs['QUESTIONS'] = [list(self.QC)]
        return self.tabs['QUESTIONS']
    def nom(self, e): return self.noms.get(e) or e
    def j4_poserQuestion(self, base, c):
        q = c.get('question', '').strip(); pour = [x for x in c.get('pour', []) if x in ('MES', 'DECO')]
        if not q: return {'ok': False, 'code': 'INVALIDE', 'message': 'Écris la question.'}
        if not pour: return {'ok': False, 'code': 'INVALIDE', 'message': 'Coche à qui s’adresse la question : la MES, la DÉCO ou les deux.'}
        t = self.qtab(); qid = 'Q%d' % len(t)
        t.append([qid, c['seq'], q, ', '.join('DÉCO' if x == 'DECO' else x for x in pour), self.nom(base['email']), '04/12/2026', '', '', ''])
        self.jr(email=base['email'], action='question posée', onglet='QUESTIONS', ligne=str(len(t)), colonne='QUESTION', avant='', apres=q, soumission='', propose='', seq=c['seq'])
        return {**base, 'fait': 'posee', 'id': qid, 'questions': self.qtab()}
    def j4_repondreQuestion(self, base, c):
        t = self.qtab(); i = next((k for k, r in enumerate(t) if k and r[0] == c['id']), -1)
        if i < 0: return {'ok': False, 'code': 'INTROUVABLE', 'message': 'Question introuvable dans l’onglet QUESTIONS.'}
        actuel = t[i][6]
        if actuel != c.get('avant', ''): return {'ok': False, 'code': 'CONFLIT', 'message': 'Quelqu’un a répondu entre-temps. Lis sa réponse avant d’envoyer la tienne.', 'actuel': actuel}
        if base['role'] == 'administrateur':
            t[i][6:9] = [c['reponse'], self.nom(base['email']), '04/12/2026']
            self.jr(email=base['email'], action='réponse à une question', onglet='QUESTIONS', ligne=str(i + 1), colonne='REPONSE', avant=actuel, apres=c['reponse'], soumission='', propose='', seq=t[i][1])
            return {**base, 'fait': 'ecrit', 'questions': t}
        pid = 'P%d' % (len(self.soum) + 1)
        self.soum.append({'id': pid, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'email': base['email'], 'type': 'réponse à une question', 'motif': '', 'statut': 'en attente',
                          'decidePar': '', 'decideLe': '', 'ecrit': '', 'commentaires': '', 'seq': t[i][1], 'ligne': i + 1, 'colonne': 'Question : ' + t[i][2], 'avant': actuel, 'texte': c['reponse'],
                          'donnees': {'question': t[i][0]}})
        return {**base, 'fait': 'propose', 'id': pid, 'attente': self.attente(), 'questions': t}
    DC_ = {'adresse': 'ADRESSE', 'contact': 'CONTACT', 'acces': 'ACCES', 'parking': 'PARKING', 'horaires': 'HORAIRES', 'notes': 'NOTES'}
    def j4_ficheDecor(self, base, c):
        t = self.tabs['DECORS']; H = t[0]; x = {h: k for k, h in enumerate(H)}
        n = next((k for k, r in enumerate(t) if k and r[x['DECOR']].upper() == c['decor'].upper() and r[x['LIEU']].upper() == c.get('lieu', '').upper()), -1)
        actuel = {k: (t[n][x[v]] if n > 0 else '') for k, v in self.DC_.items()}
        chg = []
        for k, v in c.get('champs', {}).items():
            if v.strip() == actuel[k]: continue
            if k == 'notes' and 'noteFiche' not in base['droits']: return {'ok': False, 'code': 'REFUSE', 'message': 'Les notes de la fiche sont réservées aux contributeurs et administrateurs.'}
            chg.append((k, v.strip()))
        if n < 0: t.append([''] * len(H)); n = len(t) - 1; t[n][x['LIEU']] = c.get('lieu', ''); t[n][x['DECOR']] = c['decor']
        for k, v in chg:
            t[n][x[self.DC_[k]]] = v
            self.jr(email=base['email'], action='fiche décor', onglet='DECORS', ligne=str(n + 1), colonne=self.DC_[k], avant=actuel[k], apres=v, soumission='', propose='', seq=c['decor'])
        if chg: t[n][x['MODIFIE LE']] = '04/12/2026 22:00'; t[n][x['PAR']] = self.nom(base['email'])
        return {**base, 'fait': 'ecrit' if chg else 'inchange', 'decors': t}
    def j4_remarque(self, base, c):
        self.tabs.setdefault('REMARQUES', [['DATE', 'EMAIL', 'NOM', 'CONCERNE', 'MESSAGE']]).append(['04/12/2026', base['email'], c.get('nom', ''), c.get('concerne', ''), c['message']])
        return {**base, 'fait': 'envoyee'}
    RES = ['TITRE', 'EPISODES', "NOMBRE D'EPISODES", 'FILIGRANE', 'DOSSIER SCENARIOS', 'DOSSIER FDS', 'LIMITE ENVOIS PAR JOUR', 'ALERTE A CHAQUE PROPOSITION', 'ADRESSE APP', 'ONGLET QUESTIONS']
    def j4_modifierInfos(self, base, c):
        p = self.tabs['PARAMETRES']
        for l in c['lignes']:
            if l['label'].strip().upper() in self.RES: return {'ok': False, 'code': 'INVALIDE', 'message': '« ' + l['label'] + ' » est un réglage : il se change dans l’onglet PARAMETRES du Sheet.'}
        info = [r for r in range(1, len(p)) if p[r][0].strip() and p[r][0].strip().upper() not in self.RES]
        lt = next(r for r in range(1, len(p)) if p[r][0] == 'TITRE')
        av = c['avant']
        if av['titre'] != p[lt][1] or [(l['label'], l['value']) for l in av['lignes']] != [(p[r][0], p[r][1]) for r in info]:
            return {'ok': False, 'code': 'CONFLIT', 'message': 'Les informations ont changé dans le dépouillement depuis ton ouverture. Elles sont relues : refais ta modification si besoin.', 'parametres': p}
        if c['titre'] != p[lt][1]: self.jr(email=base['email'], action='informations du projet', onglet='PARAMETRES', ligne=str(lt + 1), colonne='TITRE', avant=p[lt][1], apres=c['titre'], soumission='', propose='', seq=''); p[lt][1] = c['titre']
        L = c['lignes']; sup = []
        for m in range(max(len(L), len(info))):
            if m < len(L) and m < len(info): p[info[m]][0:2] = [L[m]['label'], L[m]['value']]
            elif m < len(L): p.append([L[m]['label'], L[m]['value'], ''])
            else: sup.append(info[m])
            self.jr(email=base['email'], action='informations du projet', onglet='PARAMETRES', ligne='', colonne=(L[m]['label'] if m < len(L) else ''), avant='', apres='', soumission='', propose='', seq='')
        for r in sorted(sup, reverse=True): del p[r]
        return {**base, 'fait': 'ecrit', 'parametres': p}
    def fds_liste(self):
        return {'dossier': True, 'nom': 'FDS', 'files': [{'id': f['id'], 'name': f['name'], 'updated': '2026-12-04T10:00:00.000Z', 'maj': 1733306400000 + k, 'url': 'https://drive.test/' + f['id'],
                'lu': f['id'] in self.fdslu, 'lus': sorted(self.fdslu.get(f['id'], {}))} for k, f in enumerate(self.fds)]}
    def j4_listeFds(self, base, c): return {**base, **self.fds_liste()}
    def j4_fdsPdf(self, base, c):
        f = next(x for x in self.fds if x['id'] == c['id']); return {**base, 'base64': base64.b64encode(f['bytes']).decode()}
    def j4_fdsLues(self, base, c): return {**base, 'lues': {x['id']: self.fdslu[x['id']][c['lecteur']] for x in c['ids'] if c['lecteur'] in self.fdslu.get(x['id'], {})}}   # version 18 : une lecture par version du lecteur
    def j4_enregistrerFds(self, base, c): self.fdslu.setdefault(c['id'], {})[c['lecteur']] = c['json']; return {**base, 'enregistre': True}
    def j4_deposerFds(self, base, c):
        b = base64.b64decode(c['base64'])
        if not c['nom'].lower().endswith('.pdf') or not b.startswith(b'%PDF'): return {'ok': False, 'code': 'INVALIDE', 'message': 'Seul un PDF peut être déposé.'}
        self.fds.append({'id': 'FDS%dxxxxxxxxxxxxxxxxxxxx' % (len(self.fds) + 1), 'name': c['nom'], 'bytes': b})
        self.jr(email=base['email'], action='FDS déposée', onglet='FDS', ligne='', colonne='', avant='', apres=c['nom'], soumission='', propose='', seq='')
        return {**base, 'fait': 'deposee', **self.fds_liste()}

    # ---------- jalon 4b (mêmes règles que script/Code.gs, en plus simple) ----------
    def b4_mesEmails(self, base, c):
        d = {'administrateur': (True, 'toutes'), 'contributeur': (True, 'concerne')}[base['role']]
        p = self.prefs.get(base['email'], {'recap': d[0], 'alertes': d[1], 'heure': 7, 'decors': [], 'defaut': True})
        if any(k in c for k in ('recap', 'alertes', 'heure', 'decors')):
            if c.get('alertes', p['alertes']) not in ('toutes', 'concerne', 'aucune'): return {'ok': False, 'code': 'INVALIDE', 'message': 'Choix d’alertes inconnu.'}
            h = c.get('heure', p['heure'])
            if not (isinstance(h, int) and 0 <= h <= 23): return {'ok': False, 'code': 'INVALIDE', 'message': 'Heure du récap : choisir une heure entre 0 et 23.'}
            p = {'recap': bool(c.get('recap', p['recap'])), 'alertes': c.get('alertes', p['alertes']), 'heure': h, 'decors': list(c.get('decors', p['decors'])), 'defaut': False}; self.prefs[base['email']] = p
        return {**base, 'emails': p, **({'quota': 97, 'perdus': 0} if base['role'] == 'administrateur' else {})}
    def b4_importer(self, base, c):
        imp = 'I%d' % (len(self.soum) + 1); n0 = len(self.soum)
        for x in c['changements']:
            p = {'id': 'P%d' % (len(self.soum) + 1), 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'email': base['email'], 'motif': c.get('motif', ''), 'statut': 'en attente',
                 'decidePar': '', 'decideLe': '', 'ecrit': '', 'commentaires': '', 'seq': x['seq'], 'donnees': {'seqColonne': c['seqColonne'], 'import': imp, 'fichier': c.get('fichier', ''), 'telecharge': c.get('telecharge', '')}}
            if x['type'] == 'cellule': p.update(type='cellule', ligne=self.ligne(x['seq']) + 1, colonne=x['colonne'], avant=x['avant'], texte=x['texte'])
            elif x['type'] == 'ajout':
                v = dict(x['valeurs']); v[c['seqColonne']] = x['seq']
                p.update(type='ajout de séquence', colonne='(ligne entière)', avant='Après la séquence ' + x['apres'], texte='\n'.join(k + ' : ' + y for k, y in v.items())); p['donnees'].update(valeurs=v, apres=x['apres'])
            else: p.update(type='suppression de séquence', ligne=self.ligne(x['seq']) + 1, colonne='(ligne entière)', avant='\n'.join(k + ' : ' + y for k, y in x['contenu'].items() if y), texte='(ligne supprimée)')
            self.soum.append(p)
        self.imports.append(c)
        return {**base, 'fait': 'propose', 'import': imp, 'n': len(self.soum) - n0, 'ignores': [], 'attente': self.attente()}
    def b4_deciderLot(self, base, c):
        out = []
        for i in c['ids']:
            r = self.j3_decider(base, {'id': i, 'decision': c['decision'], 'texte': (c.get('textes') or {}).get(i)})
            out.append({'id': i, 'ok': True, 'statut': r.get('statut')} if r.get('ok') else {'id': i, 'ok': False, 'code': r['code'], 'message': r['message']})
        return {**base, 'fait': 'lot', 'resultats': out, 'attente': self.attente(), **self.lp()}
    def b4_accepterAcces(self, base, c):
        r = self.personne(base, 'ajouterPersonne', c)
        if r.get('ok'):
            for d in self.demandes:
                if d['email'] == c['email'] and d['statut'] == 'en attente': d['statut'] = 'acceptée'
            r.update(self.liste()); r['invitation'] = 'envoyée'
        return r
    def b4_refuserAcces(self, base, c):
        for d in self.demandes:
            if d['email'] == c['email'] and d['statut'] == 'en attente': d['statut'] = 'refusée'
        return {**base, 'fait': 'refusee', **self.liste()}
    def b4_ficheInterventionPdf(self, base, c):
        f = next((x for x in self.fiches['fichiers'] if x['id'] == c['id']), None)
        return {**base, 'id': f['id'], 'nom': f['nom'], 'base64': base64.b64encode((FIX / 'fds-test.pdf').read_bytes()).decode()} if f else {'ok': False, 'code': 'INTROUVABLE', 'message': 'Fiche introuvable.'}

    # ---------- version 14 (mêmes règles que script/Code.gs, en plus simple) ----------
    def v14_dossiersDrive(self, base, c): return {**base, **self.drive}
    def v14_lireDrive(self, base, c):
        m = re.search(r'/d/([-\w]{20,})', c.get('lien', '')) or re.match(r'^([-\w]{20,})$', c.get('lien', '').strip())
        if not m: return {'ok': False, 'code': 'INVALIDE', 'message': 'Colle le lien du fichier Drive (Google Sheet ou Excel).'}
        f = self.fichiersDrive.get(m.group(1))
        if not f: return {'ok': False, 'code': 'INTROUVABLE', 'message': 'Fichier introuvable, ou pas partagé avec le compte propriétaire du dépouillement.'}
        if f['type'] == 'sheet':
            o = c.get('onglet') if c.get('onglet') in f['onglets'] else list(f['onglets'])[0]
            return {**base, 'nom': f['nom'], 'type': 'sheet', 'onglets': list(f['onglets']), 'onglet': o, 'grille': f['onglets'][o]}
        return {**base, 'nom': f['nom'], 'type': 'fichier', 'base64': base64.b64encode(f['bytes']).decode()}
    def v14_envoyerTableau(self, base, c):
        g = c.get('grille') or []
        if len(g) < 2: return {'ok': False, 'code': 'INVALIDE', 'message': 'Le tableau est vide.'}
        pid = 'P%d' % (len(self.soum) + 1); t = c.get('titres', 0)
        self.tableaux[pid] = {'fichier': c['fichier'], 'onglet': c.get('onglet', ''), 'titres': t, 'grille': g}
        cols = len([x for x in g[t] if str(x).strip()])
        self.soum.append({'id': pid, 'date': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'email': base['email'], 'type': 'tableau à importer', 'motif': '', 'statut': 'en attente',
                          'decidePar': '', 'decideLe': '', 'ecrit': '', 'commentaires': '', 'seq': '', 'ligne': '', 'colonne': '(tableau)', 'avant': '',
                          'texte': c['fichier'] + ' · %d lignes · %d colonnes' % (len(g) - t - 1, cols), 'donnees': {'fichier': c['fichier']}})
        return {**base, 'fait': 'propose', 'id': pid, 'attente': self.attente()}
    def v14_tableauImport(self, base, c):
        p = self.trouve(c['id'])
        if not p or p['type'] != 'tableau à importer': return {'ok': False, 'code': 'INTROUVABLE', 'message': 'Tableau introuvable.'}
        t = self.tableaux[p['id']]
        return {**base, 'id': p['id'], 'membre': p['email'], 'fichier': t['fichier'], 'onglet': t['onglet'], 'titres': t['titres'], 'grille': t['grille'], 'correspondance': self.corr.get(p['email'], {})}
    def v14_correspondances(self, base, c): return {**base, 'correspondances': self.corr}
    @staticmethod
    def plier(t): return ' '.join(str(t).split()).upper()
    def v14_importerTableau(self, base, c):
        membre = c.get('membre', '').strip().lower()
        if not membre: return {'ok': False, 'code': 'INVALIDE', 'message': 'Indique de qui vient le tableau.'}
        soum = self.trouve(c['soumission']) if c.get('soumission') else None
        self.corr[membre] = {self.plier(x['fichier']): x['colonne'] or '(non reprise)' for x in c.get('correspondance', [])}
        imp = 'I2612211200%02d' % (len(self.imports) + 1); self.imports.append(c)
        ecrits = ajoutees = 0; conflits = []
        for x in [x for x in c['changements'] if x['type'] == 'ajout']:
            if self.ligne(x['seq']) >= 0: conflits.append('Séq. ' + x['seq'] + ' : déjà dans le dépouillement, pas ajoutée.'); continue
            row = [''] * len(self.dep()[0]); row[0] = x['seq']
            for k, v in x['valeurs'].items():
                if self.col(k) >= 0: row[self.col(k)] = v
            # version 18 : la place vient du numéro (après le dernier numéro plus petit)
            at = max([i for i, r in enumerate(self.dep()) if i > 0 and self.rang(r[0]) < self.rang(x['seq'])], default=len(self.dep()) - 1) + 1
            self.dep().insert(at, row); self.decaler(at, 1)
            self.jr(email=base['email'], action='séquence ajoutée', onglet='DEPOUILLEMENT', ligne=str(at + 1), colonne='(ligne entière)', avant='', apres='\n'.join(k + ' : ' + v for k, v in x['valeurs'].items()), soumission=soum['id'] if soum else '', propose='', seq=x['seq'], import_=imp)
            ajoutees += 1; ecrits += 1
        for x in [x for x in c['changements'] if x['type'] == 'cellule']:
            i, k = self.ligne(x['seq']), self.col(x['colonne'])
            if i < 0 or k < 0: conflits.append('Séq. ' + x['seq'] + ' · introuvable'); continue
            if re.match(r'^(DATE (DE )?TOURNAGE|TOURNAGE)', x['colonne'].upper()): conflits.append('tournage'); continue
            actuel = self.dep()[i][k].strip()
            if not x['texte'].strip(): continue
            if actuel != x['avant'].strip(): conflits.append('Séq. ' + x['seq'] + ' · ' + x['colonne'] + ' : la case a changé depuis l’aperçu, rien n’est écrit.'); continue
            self.ecrire(i, k, x['texte'])
            self.jr(email=base['email'], action='import', onglet='DEPOUILLEMENT', ligne=str(i + 1), colonne=x['colonne'], avant=actuel, apres=x['texte'], soumission=soum['id'] if soum else '', propose='', seq=x['seq'], import_=imp)
            ecrits += 1
        if soum: soum.update(statut='validée' if ecrits else 'refusée', decidePar=base['email'], ecrit='%d écritures · import %s' % (ecrits, imp))
        return {**base, 'fait': 'importe', 'import': imp, 'ecrits': ecrits, 'ajoutees': ajoutees, 'conflits': conflits, 'attente': self.attente()}
    @staticmethod
    def rang(seq):
        m = re.match(r'(\d+)\s*(.*)', str(seq).strip().upper()); return (int(m.group(1)), {'BIS': '{2', 'TER': '{3'}.get(m.group(2), m.group(2))) if m else (10 ** 6, '')
    def v14_annulerImport(self, base, c):
        annul = {e['soumission'][1:] for e in self.jrnl if e['action'] == 'annulation'}
        L = [e for e in reversed(self.jrnl) if e.get('import') == c['import'] and str(e['n']) not in annul]
        if not L: return {'ok': False, 'code': 'INTROUVABLE', 'message': 'Rien à annuler : cet import est déjà annulé (ou n’a rien écrit).'}
        defaits = 0; laisses = []
        for e in L:
            if e['action'] == 'séquence ajoutée':
                i = self.ligne(e['seq']); del self.dep()[i]; self.decaler(i, -1)
            else:
                i, k = self.ligne(e['seq']), self.col(e['colonne'])
                if self.dep()[i][k].strip() != e['apres'].strip(): laisses.append('Séq. ' + e['seq'] + ' · ' + e['colonne'] + ' : a changé depuis'); continue
                self.ecrire(i, k, e['avant'])
            self.jr(email=base['email'], action='annulation', onglet='DEPOUILLEMENT', ligne=e['ligne'], colonne=e['colonne'], avant=e['apres'], apres=e['avant'], soumission='J%d' % e['n'], propose='', seq=e['seq'])
            defaits += 1
        return {**base, 'fait': 'importAnnule', 'defaits': defaits, 'laisses': laisses, **self.lj()}

    def liste(self):
        return {'demandes': [{'ligne': i + 2, 'email': d['email'], 'date': d['date'], 'message': d['message']} for i, d in enumerate(self.demandes) if d['statut'] == 'en attente' and d['email'] not in self.users],
                'proprietaire': self.proprio, 'personnes': [{'ligne': i + 2, 'email': e, 'role': r, 'roleEcrit': r, 'nom': self.noms.get(e, ''), 'note': ''} for i, (e, r) in enumerate(self.users.items())]}
    def personne(self, base, a, c):
        e = str(c.get('email', '')).strip().lower(); r = str(c.get('role', '')).strip().lower()
        ko = lambda code, m: {'ok': False, 'code': code, 'message': m}
        if not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', e): return ko('INVALIDE', 'Adresse e-mail invalide.')
        admins = [x for x, y in self.users.items() if y == 'administrateur']
        if a != 'retirerPersonne' and r not in DROITS: return ko('INVALIDE', 'Rôle inconnu. Choisir administrateur ou contributeur.')
        if a == 'ajouterPersonne':
            if e in self.users: return ko('DOUBLON', e + ' est déjà dans la liste.')
            self.users[e] = r; self.noms[e] = c.get('nom', '')
        elif e not in self.users: return ko('INTROUVABLE', 'absent')
        elif a == 'modifierPersonne':
            if r != 'administrateur' and e == self.proprio: return ko('PROTEGE', 'Le propriétaire du Sheet reste administrateur.')
            if r != 'administrateur' and admins == [e]: return ko('DERNIER_ADMIN', 'Il faut au moins un administrateur.')
            self.users[e] = r
        else:
            if e == self.proprio: return ko('PROTEGE', 'Le propriétaire du Sheet ne peut pas être retiré.')
            del self.users[e]
        self.journal.append((base['email'], a, e, r))
        me = self.users.get(base['email'])
        return {**base, 'role': me, 'droits': DROITS.get(me, []), 'fait': a, **self.liste()}

DL = ['consulter', 'ficheDecor', 'remarque', 'poserQuestion']
DC = DL + ['proposerCellule', 'proposerContexte', 'proposerSequence', 'repondreQuestion', 'noteFiche', 'commenter']
DROITS = {'contributeur': DC, 'administrateur': DC + ['journal', 'valider', 'colonnes', 'deposerScenario', 'deposerFds', 'personnes', 'projets', 'enregistrerLecture', 'infosProjet']}
J3 = {'proposer': 'proposerCellule', 'retirerProposition': 'proposerCellule', 'propositions': 'journal', 'commenterProposition': 'commenter',
      'journal': 'journal', 'decider': 'valider', 'annuler': 'valider', 'photo': 'consulter', 'prendrePhoto': 'valider'}
J4 = {'proposerLot': 'proposerCellule', 'poserQuestion': 'poserQuestion', 'repondreQuestion': 'repondreQuestion', 'ficheDecor': 'ficheDecor', 'remarque': 'remarque',
      'modifierInfos': 'infosProjet', 'listeFds': 'consulter', 'fdsPdf': 'consulter', 'fdsLues': 'consulter', 'enregistrerFds': 'enregistrerLecture', 'deposerFds': 'deposerFds'}
J4B = {'mesEmails': 'consulter', 'importer': 'proposerCellule', 'deciderLot': 'valider', 'accepterAcces': 'personnes', 'refuserAcces': 'personnes', 'ficheInterventionPdf': 'consulter'}
J14 = {'dossiersDrive': 'consulter', 'lireDrive': 'proposerCellule', 'envoyerTableau': 'proposerCellule', 'tableauImport': 'valider', 'correspondances': 'valider',
       'importerTableau': 'valider', 'annulerImport': 'valider'}
ACTIONS = {'moi': 'consulter', 'lignes': 'consulter', 'projet': 'consulter', 'scenarioPdf': 'consulter', 'scenarioLu': 'consulter', 'enregistrerLecture': 'enregistrerLecture',
           'personnes': 'personnes', 'ajouterPersonne': 'personnes', 'modifierPersonne': 'personnes', 'retirerPersonne': 'personnes', **J3, **J4, **J4B, **J14}
# boutons réservés aux administrateurs : aucun ne doit être visible pour un contributeur
MODIF_ADMIN = ('[data-act=webPAdd],[data-act=webPSave],[data-act=webPDel],select[data-pemail],#pEmail,a.pjlien[href="#personnes"],[data-act=webPValider],[data-act=webPForcer],'
               '[data-act=webPRefuser],[data-act=webJAnnuler],[data-act=webJForcer],[data-act=webPhoto],#webAtt:not([hidden]),[data-act=saveProj],[data-act=import],#btnImport,#propQueue,'
               '#infoEdit,[data-act=webInfoEdit],.fdsdep,#fdsFile,[data-act=webPLot],[data-act=webDAccepter],[data-act=webDRefuser],[data-act=webJImport],[data-act=webPTableau],#impMap,[data-act=webImpGo]')
# boutons qui modifient quelque chose (données, personnes, fiches, propositions) : aucun ne doit être visible pour un lecteur
# (jalon 4 : un lecteur complète les fiches décors, envoie des remarques et pose des questions : ces boutons-là lui restent)
MODIF = ('[data-act^=webProp],[data-act=webPCommenter],[data-act=webPRetirer],textarea,#webPropLink,#webJLink,' + MODIF_ADMIN + ',[data-act=webPAdd],[data-act=webPSave],[data-act=webPDel],select[data-pemail],#pEmail,a.pjlien[href="#personnes"],'
         '[data-act=saveProj],[data-act=addField],[data-act=delField],[data-act=restore],[data-act=import],#btnImport,#modOn,[data-act=webModOn],[data-act=webQRep],.tabpen,#xlFile')
async def boutons_modif(pg, sel=None):
    return await pg.evaluate('''s => [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null || e.getClientRects().length).map(e => e.id || e.dataset.act || e.tagName)''', sel or MODIF)

async def serve(ctx, app_dir, script):
    async def app(route):
        f = route.request.url.split('https://app.test/')[1].split('?')[0].split('#')[0] or 'index.html'
        if f == 'config.js': return await route.fulfill(body=CONF, content_type='text/javascript')
        p = app_dir / f
        if not p.exists(): return await route.fulfill(status=404, body='')
        await route.fulfill(body=p.read_bytes(), content_type='text/javascript' if f.endswith('.js') else 'text/html')
    async def scr(route):
        if script.delay: await asyncio.sleep(script.delay)
        if script.down: return await route.fulfill(status=503, body='')
        await route.fulfill(body=json.dumps(script.handle(route.request.post_data)), content_type='application/json', headers={'access-control-allow-origin': '*'})
    await ctx.route('https://app.test/**', app)
    await ctx.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI_STUB, content_type='text/javascript'))
    await ctx.route(SCRIPT_URL, scr)

async def notoast(pg):
    await pg.evaluate("() => { const t = document.getElementById('webToast'); if (t) { t.hidden = true; t.innerHTML = ''; } }")

# version 18 : une fenêtre fermée avec un texte en cours demande « Abandonner la saisie ? »
async def annuler_saisie(pg, bouton='[data-act=webModCancel]'):
    await pg.click(bouton); await pg.wait_for_timeout(100)
    if await pg.locator('[data-act=webFenAbandon]').count(): await pg.click('[data-act=webFenAbandon]'); await pg.wait_for_timeout(100)

async def login(pg, email):
    # retours du 07/12/2026 : connexion par redirection seulement ; le retour de Google est simulé (jeton reçu)
    await pg.wait_for_selector('#wlRedir', timeout=8000)
    await pg.evaluate('j => window.__web.setJeton(j, "test")', jwt(email))

# version 18 : l'en-tête montre un encadré par document (Scénario, PDT, Dépouillement, Dernière MAJ) ; les séquences affichées se comptent dans l'app
async def sous_titre(pg):
    return await pg.evaluate('''() => { const A = window.__web && window.__web.app, L = A ? A.seqsEp() : []; if (!L.length) return '';
      const e = new Set(L.map(s => s.ep)).size; return (e > 1 ? e + ' épisodes · ' : '') + L.length + ' séquences'; }''')
# version 17 : « Réglages techniques » est replié ; ouvert une fois, il le reste
async def technique(pg):
    if not await pg.evaluate("document.getElementById('techCard').open"): await pg.click('#techCard > summary'); await pg.wait_for_timeout(120)

async def wait_text(pg, sel, pat, timeout=15000):
    t0 = time.time()
    while time.time() - t0 < timeout / 1000:
        try:
            if re.search(pat, await (sous_titre(pg) if sel == '#projSub' else pg.inner_text(sel))): return True
        except Exception: pass
        await pg.wait_for_timeout(150)
    return False

# texte des vues, pour comparer l'outil v4 et l'app web (mêmes données)
NORM = [(r'Calculés sur (la version (publiée|enregistrée)|le Sheet|le dépouillement)', 'Calculés'), (r'\n+', '\n')]
async def view_text(pg, base, h):
    await pg.goto(base + '#' + h); await pg.wait_for_timeout(250)
    t = await pg.evaluate("""() => { const m = document.querySelector('#main').cloneNode(true); m.querySelectorAll('.mnum').forEach(x => x.remove());   // version 24 (écart voulu) : numéro rappelé sous les onglets, au téléphone
      m.querySelectorAll('.addr,.bfoot,.dfiche,.dinfo,.fields,.meta,.maplinks,.recent,.propbtn,.propzone,.qblock,.tabpen,#xlLien,.xlbtn,.needqcol,.ecbtn,.sr,h2.fsep').forEach(x => x.remove()); return m.innerText; }""")
    for a, b in NORM: t = re.sub(a, b, t)
    return t.strip()

async def v4_texts(b, hashes_out):
    (ROOT / 'dist').mkdir(exist_ok=True)
    subprocess.run([sys.executable, str(ROOT / 'build' / 'build_team.py'), str(ROOT / 'dist' / 'team-template.html')], check=True, capture_output=True)
    off = ROOT / 'dist' / 'Depouillement-hors-ligne.html'
    subprocess.run([sys.executable, str(ROOT / 'build' / 'build_offline.py'), str(off)], check=True, capture_output=True)
    ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); pg = await ctx.new_page()
    await pg.goto(off.as_uri()); await pg.wait_for_timeout(700)
    await pg.click('#btnImport')
    await pg.set_input_files('#fileDep', str(FIX / 'serie-test.numbers'))
    await pg.set_input_files('#filePdf', [str(FIX / f'ep{e}.pdf') for e in (1, 2, 3)])
    await pg.fill('#impStrip', A['filigrane'].lower())
    await pg.click('#impAnalyse'); await pg.wait_for_timeout(4000)
    await pg.click('#impPublish'); await pg.wait_for_timeout(1500)
    base = pg.url.split('#')[0]
    out = {'sub': await pg.inner_text('#projSub')}
    await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
    hashes_out.update(await pg.evaluate('Object.fromEntries([...document.querySelectorAll("table.dep tr[data-h]")].map(tr => [tr.querySelector("td.first").textContent.trim(), tr.dataset.h]))'))
    for v in ['sequences', 'decors', 'chiffres', 'ecrans', 'questions'] + list(hashes_out.values()):
        out[v] = await view_text(pg, base, v)
    await ctx.close()
    return out

async def main():
    tmp = Path(tempfile.mkdtemp()); app_dir = tmp / 'docs'
    subprocess.run([sys.executable, str(ROOT / 'build' / 'build_web.py'), str(app_dir)], check=True, capture_output=True)
    check('construction de l’app web', (app_dir / 'index.html').exists() and (app_dir / 'vendor' / 'pdf.worker.min.js').exists())
    html = (app_dir / 'index.html').read_text(encoding='utf-8')
    check('aucune donnée du projet dans le code de l’app', 'GARAGE' not in html and 'PRENOM FICTIF' not in html and 'LEA' not in re.sub(r'[A-Z]{4,}LEA|LEA[A-Z]+', '', html))
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': os.environ['PW_CHROMIUM']} if os.environ.get('PW_CHROMIUM') else {}))
        v4hashes = {}
        v4 = await v4_texts(b, v4hashes)

        S = Script()
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('https://app.test/index.html#chiffres')
        await pg.wait_for_selector('#webLogin:not([hidden])', timeout=8000)
        check('premier lancement : écran de connexion, aucune donnée', 'séquence' not in await sous_titre(pg) and await pg.locator('#wlRedir').is_visible())
        await login(pg, 'admin@test.fr')
        ok = await wait_text(pg, '#projSub', r'3 épisodes · 13 séquences')
        check('connexion admin : le Sheet est lu (3 épisodes, 13 séquences)', ok, await sous_titre(pg))
        check('titre du projet lu dans PARAMETRES', 'TEST JALON 1' in (await pg.inner_text('#projTitle')).upper())
        check('l’adresse demandée (#chiffres) est gardée après la connexion', pg.url.endswith('#chiffres'))
        await wait_text(pg, '#projSub', r'13 séquences')
        # scénarios lus (pdf.js) puis gardés sur le « Drive » pour l'équipe
        t0 = time.time()
        while len(S.cache) < 3 and time.time() - t0 < 20: await pg.wait_for_timeout(200)
        check('admin : les 3 PDF sont lus et la lecture est gardée dans CACHE', len(S.cache) == 3 and S.calls.count('scenarioPdf') == 3, (S.cache.keys(), S.calls))
        await pg.wait_for_timeout(800)
        base = 'https://app.test/index.html'
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(400)
        hashes = await pg.evaluate('Object.fromEntries([...document.querySelectorAll("table.dep tr[data-h]")].map(tr => [tr.querySelector("td.first").textContent.trim(), tr.dataset.h]))')
        check('mêmes séquences et même ordre que la v4', list(hashes) == list(v4hashes), (list(hashes), list(v4hashes)))
        missing, marked = [], []
        for sid in A['scenes_pdf']:
            await pg.goto(base + '#' + hashes.get(sid, 'x')); await pg.wait_for_timeout(120)
            if await pg.locator('.script .slugline').count() != 1: missing.append(sid)
            elif A['filigrane'] in (await pg.inner_text('.script')).upper(): marked.append(sid)
        check('scénario : chaque séquence a sa scène', not missing, missing)
        check('scénario : filigrane (PARAMETRES › FILIGRANE) retiré', not marked, marked)
        # toutes les vues, identiques à la v4
        web = {'sub': await sous_titre(pg)}
        for v in ['sequences', 'decors', 'chiffres', 'ecrans', 'questions'] + list(hashes.values()):
            web[v] = await view_text(pg, base, v)
        if os.environ.get('DUMP_VT'): json.dump({'web': web, 'v4': v4}, open(os.environ['DUMP_VT'], 'w'), ensure_ascii=False)
        check('en-tête : mêmes chiffres que la v4', '3 épisodes · 13 séquences' in web['sub'] and '3 épisodes · 13 séquences' in v4['sub'], (web['sub'], v4['sub']))
        chif = web['chiffres']; web['chiffres'] = chif.replace('‹ Projet', '')
        sub = lambda a, b: (lambda it: all(l in it for l in a))(iter(b))   # a : lignes de b, dans l'ordre, sans en ajouter
        lignes = lambda t: [re.sub(r' · [^·]*\(estimé\)', '', l).strip() for l in t.split('\n') if l.strip()]
        # jalon 4b : la tuile « questions ouvertes » compte l'onglet QUESTIONS (vide ici), plus les colonnes du tableau
        # retours du 07/12 : « Tous les épisodes · Calculés » retiré, plan de tournage replié (testé à part)
        # version 18 : ce plan vient du PDT et des FDS (testé à part) ; « 1 ville » au singulier
        sansq = lambda t: [l for l in lignes(re.sub(r'\b1 villes', '1 ville', t.replace('Tous les épisodes · Calculés', '').replace('voir les séquences →', 'voir l’onglet Questions →'))) if not re.search(r'\d\d/\d\d\d+ séq\.|^Plan de tournage|^Prochain jour de tournage', l)]
        check('vue chiffres : identique à la v4, sans « Compter en pages (estimé) » ni « Personnages (estimé) » (jalon 4)', sub(sansq(web['chiffres']), sansq(v4['chiffres'])) and 'estimé' not in web['chiffres'] and 'estimé' in v4['chiffres'],
              next((l for l in sansq(web['chiffres']) if l not in sansq(v4['chiffres'])), ''))
        check('v17 · Chiffres : retour « ‹ Projet »', '‹ Projet' in chif)
        check('retours 4 · Chiffres : « Tous les épisodes · Calculés sur… » retiré', 'Tous les épisodes' not in web['chiffres'] and 'Calculés' not in web['chiffres'])
        check('retours 4 · Chiffres : questions ouvertes = onglet QUESTIONS + colonnes QUESTIONS (option B)', re.search(r'1\s*questions? ouvertes?', web['chiffres']) is not None)
        wq = web['questions']
        check('retours 4 · Questions : la colonne QUESTIONS MES au même niveau que l’onglet, étiquetée MES, sans section à part', 'Quel modèle de téléphone ?' in wq and 'colonne QUESTIONS MES' in wq and 'Pour la MES · 1' in wq and 'telles qu' not in wq.lower(), wq[:300])
        # jalon 4b : plus aucune estimation dans l'app ; la v4 (outil des équipes, inchangé) les garde : retirées pour comparer
        def sans_est(t):
            t = re.sub(r'Personnages \(estimé\)[^\n]*', '', t)
            t = re.sub(r'( · )?Durée [^·\n]*?\(estimé\)', '', t)
            t = re.sub(r' · [^·\n]*\(estimé\)', '', t)
            t = re.sub(r'Pages \(estimé\)', '', t)
            t = re.sub(r'(?:\d+ )?\d+(?:/8)? p\.(?=\d|É|Fin du|\n|$)', '', t)
            return t
        # retours du 07/12 (écarts voulus avec la v4) : « N / N séquences » retiré, filtres Décors sur une ligne, légende en bas,
        # colonnes QUESTIONS hors des champs vides
        def ret4(t, v4=False):
            if v4:
                t = re.sub(r'\d+ / \d+ séquences', '', t)
                def cv(m):
                    l = [x for x in m.group(2).split(', ') if 'QUESTION' not in x]
                    return f"{len(l)} champ{'s' if len(l) > 1 else ''} vide{'s' if len(l) > 1 else ''} ▸{', '.join(l)}"
                t = re.sub(r'(\d+) champs? vides? ▸([^\n]*)', cv, t)
                # version 18 (écart voulu) : les dates de tournage sont écrites « lun. 1er mars »
                t = re.sub(r'([a-zéû]{3})\. (\d\d)/(\d\d)(?:/\d+)?', lambda m: f"{m.group(1)}. {'1er' if m.group(2) == '01' else int(m.group(2))} {MOIS[int(m.group(3)) - 1]}", t)
            t = re.sub(r'Légende.*?apparaît', '', t)
            t = re.sub(r'LégendeINT · JOUR.*?effets présents dans le décor', '', t)   # version 24 (écart voulu) : légende des numéros
            # version 17 (écarts voulus) : bouton « Écrans et animations », pas de « Affichage : compact », retour « ‹ Projet » dans Chiffres
            t = re.sub(r'(?m)^\s*Affichage : \w+\s*$', '', re.sub(r'Filtres(Affichage : \w+)?', '', t)).replace('Écrans et animations', '')
            t = re.sub(r'Questions ouvertes · \d+', '', t)   # version 25 (écart voulu) : filtre « Questions ouvertes » du tableau
            # version 19 (écarts voulus) : plus de vue « Décors et sous-décors » ni de « Tout déplier »
            t = re.sub(r'Décors et sous-décors(?=Par épisode)|Tout déplier', '', t)
            # version 22 (écart voulu) : « Par lieu » s'appelle « Par lieu scénario »
            t = t.replace('Par lieu scénario', 'Par lieu')
            # version 24 (écart voulu) : épisodes d'un décor écrits « ép. 1, 2 » au lieu de cases
            t = re.sub(r'(?<!\w)ép\. (\d+(?:, \d+)*)|(?<=décors)ép\. (\d+(?:, \d+)*)|(?<=décor)ép\. (\d+(?:, \d+)*)', lambda m: re.sub(r'\D', '', m.group(0)), t)
            return '\n'.join(l.strip() for l in t.split('\n') if l.strip() and 'Tous les lieux' not in l)
        for k in list(web):
            if k != 'sub': web[k] = ret4(web[k])
        for v in ['sequences', 'decors']:
            check(f'vue {v} : texte identique à la v4 (estimations retirées)', web[v] == ret4(sans_est(v4[v]), True) and 'estimé' not in web[v], next((f'{i}: web «{a}» / v4 «{b2}»' for i, (a, b2) in enumerate(zip(web[v].split('\n'), ret4(sans_est(v4[v]), True).split('\n'))) if a != b2), (len(web[v]), len(v4[v]))))
        # version 17, page séquence (écarts voulus) : ville et dates dans le bandeau, titre « Dépouillement » et barre du bas retirés,
        # « autres séquences » repliées ; tout le reste doit être mot pour mot celui de la v4
        def seq17(t, v4=False):
            if v4:
                t = re.sub(r'Tournage [a-zéû]+\. (?:1er|\d+) (?:' + '|'.join(re.escape(m) for m in MOIS) + ')', '', t)
                t = re.sub(r'(?m)^.*voir dans le tableau.*$|^‹Séq.*$|^.*Séq\. [^\n]*›$', '', t)
                t = re.sub(r'Dépouillement(?=\d+ champs?|Tous|Aucun)', '', t).replace(' ▸', '')
            else:
                t = re.sub(r'(ÉP\. \d+)(LYON|PARIS|GAND)', r'\1', t)
                t = re.sub(r'(?m)^Tournage :.*$', '', t)
                t = re.sub(r'\d+ autres? séquences? dans ce décor[^\n]*|Seule séquence dans ce décor\.', '', t)
            return re.sub(r'\s+', '', t)
        ps = {h: (seq17(web[h]), seq17(ret4(sans_est(v4[h]), True), True)) for h in hashes.values()}
        diff = [(h, a[max(0, k - 40):k + 60], b2[max(0, k - 40):k + 60]) for h, (a, b2) in ps.items() if a != b2 for k in [next((i for i, (x, y) in enumerate(zip(a, b2)) if x != y), min(len(a), len(b2)))]]
        check('pages séquence : mêmes textes que la v4, hors écarts voulus de la version 17 (13)', not diff and not any('estimé' in web[h] for h in hashes.values()), diff[:3])
        # rien ne se perd en route : chaque cellule remplie de la ligne est sur la page séquence, telle quelle
        perdu = []; HT = S.tabs['DEPOUILLEMENT'][0]
        aplat = lambda x: re.sub(r'\s+', ' ', str(x)).strip().lower()
        for r in S.tabs['DEPOUILLEMENT'][1:]:
            if str(r[0]).strip() not in hashes: continue
            await pg.goto(base + '#' + hashes[str(r[0]).strip()]); await pg.wait_for_timeout(120)
            t = aplat(await pg.text_content('#main'))
            perdu += [(r[0], HT[k], v) for k, v in enumerate(r) if str(v).strip() and HT[k] not in ('EFFET', 'DATE TOURNAGE') and aplat(v) not in t]
        check('v17 · page séquence : toutes les cellules remplies de la ligne y sont, telles quelles', not perdu, perdu[:5])
        # version 17 : 5 onglets, contexte en haut puis besoins déco, dates avec leur source, plis
        nav = await pg.evaluate("[...document.querySelectorAll('nav.tabs a')].filter(a => a.offsetParent).map(a => a.querySelector('.lg, span')?.textContent.trim() || a.textContent.trim())")
        check('v18 · menu : 5 onglets (Dépouillement, Décors, Questions, Tournage, Projet), sans Propositions quand rien n’attend', await pg.evaluate("[...document.querySelectorAll('nav.tabs a')].filter(a => a.offsetParent).map(a => a.dataset.v)") == ['sequences', 'decors', 'questions', 'tournage', 'projet'], nav)
        await pg.goto(base + '#' + hashes['2']); await pg.wait_for_timeout(250)
        o = await pg.evaluate("(() => { const p = document.querySelector('.deppanel'), y = s => { const e = p.querySelector(s); return e ? e.getBoundingClientRect().top : -1; }; const dt = [...p.querySelectorAll('dt')].find(d => d.textContent.trim() === 'ACTION'); return [dt.getBoundingClientRect().top, y('.fsep'), y('#qBlock'), y('details.empties'), y('details.autres')]; })()")
        check('v17 · carte décor : contexte en haut, puis besoins déco, questions, champs vides, autres séquences', o[0] > 0 and o == sorted(o) and len(set(o)) == 5, o)
        ct = ' '.join((await pg.inner_text('.deppanel .ctxf')).split())
        check('v18 · carte décor : une ligne « Tournage », ce qui vient du tableau est nommé « Tableau »', re.search(r'(?i)tournage lun\. 1er mars tableau', ct) is not None and await pg.locator('.bdates').count() == 0, ct)
        check('v17 · champs vides et autres séquences repliés, ouverts d’un clic', not await pg.evaluate("[...document.querySelectorAll('.pli')].some(d => d.open)"))
        await pg.click('details.autres summary'); await pg.wait_for_timeout(100)
        check('v17 · autres séquences du décor : liens', await pg.locator('details.autres a').count() == 2 and await pg.locator('details.autres a').first.is_visible())
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
        fl = await pg.evaluate("[...document.querySelectorAll('.sband .bnav .btn')].map(b => { const r = b.getBoundingClientRect(); return [r.width >= 44, r.height >= 44, r.top < 300]; })")
        check('v17 · téléphone : flèches de séquence dans le bandeau (44 px), une seule barre en bas', len(fl) == 2 and all(all(x) for x in fl) and await pg.locator('.seqbar').count() == 0, fl)
        await pg.locator('.sband .bnav .btn').last.click(); await pg.wait_for_timeout(250)
        check('v17 · téléphone : la flèche ouvre la séquence suivante', pg.url.endswith('#' + hashes['3']), pg.url)
        await pg.set_viewport_size({'width': 1280, 'height': 900})
        # v4.1 repris : écarts, estimé
        await pg.goto(base + '#' + hashes['202']); await pg.wait_for_timeout(250)
        check('v4.1 · séq. 202 : EXT · NUIT du dépouillement et alerte d’écart', 'EXT · NUIT' in await pg.inner_text('.sband .bmeta') and await pg.locator('.ecartbox').count() == 1)
        await pg.goto(base + '#' + hashes['2']); await pg.wait_for_timeout(250)
        check('jalon 4b · page séquence : ni durée ni personnages « (estimé) »', 'estimé' not in await pg.inner_text('.sband') and 'Personnages' not in await pg.inner_text('#main'))
        # couleurs du Sheet
        # version 24 (écart voulu) : partout, la couleur d'un numéro dit INT/EXT et JOUR/NUIT, jamais la couleur de la case DECOR
        col = await pg.evaluate("(() => { const n = document.querySelector('.sband .seqnum'), l = document.createElement('a'); l.className = 'seqlink ' + n.classList[2]; document.querySelector('#main').append(l); const c = [getComputedStyle(n).backgroundColor, getComputedStyle(l).backgroundColor]; l.remove(); return c; })()")
        check('v24 · couleurs : numéro de séquence à la couleur INT/EXT et JOUR/NUIT, comme dans Décors', col[0] == col[1] != 'rgb(244, 204, 204)', col)
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        if await pg.get_attribute('#fEcr', 'aria-pressed') == 'true': await pg.click('#fEcr'); await pg.wait_for_timeout(200)   # filtre laissé par #ecrans
        yel = await pg.evaluate("""() => { const tr = document.querySelector('tr[data-h="%s"]'); return [...tr.querySelectorAll('td')].some(td => getComputedStyle(td).backgroundColor === 'rgb(255, 255, 0)' && td.textContent.includes('Thermos')); }""" % hashes['202'])
        check('couleurs : cellule ACCESSOIRES surlignée en jaune dans le tableau', yel)
        # fiche décor : onglet DECORS
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250)
        await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#fc-lieu'); await pg.click('#fc-lieu > summary')
        check('fiche décor GARAGE : adresse lue dans l’onglet DECORS, visible carte fermée ; l’accès, carte ouverte', '1 rue Inventée, 69000 Lyon' in t and 'Porte latérale' not in t and 'Porte latérale' in await pg.inner_text('#fc-lieu'), t)
        # Projet
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        check('v17 · Projet : réglages techniques repliés à l’ouverture', not await pg.evaluate("document.getElementById('techCard').open") and not await pg.locator('#verCard').is_visible())
        await technique(pg)
        t = (await pg.inner_text('#main')).lower()
        check('Projet : connexion, rôle, informations de PARAMETRES', 'admin@test.fr' in t and 'administrateur' in t and 'réalisateur fictif' in t)
        check('Projet : 3 PDF lus, épisode et filigrane', t.count('séquences ·') >= 3 and 'ép. 2' in t and 'filigrane retiré' in t, t[-600:])
        # vues sur téléphone
        await pg.set_viewport_size({'width': 390, 'height': 844})
        for v in ['sequences', 'decors', 'chiffres', 'ecrans', 'questions', 'fds', 'plus', 'projet']:
            await pg.goto(base + '#' + v); await pg.wait_for_timeout(200)
            txt = await pg.inner_text('#main')
            if v == 'ecrans': await pg.evaluate("document.querySelector('#fEcr').click()")   # filtre remis à zéro
            check(f'téléphone · onglet {v}', len(txt.strip()) > 20 and not re.search(r'\bundefined\b|\bNaN\b', txt), txt[:80])
        await pg.set_viewport_size({'width': 1280, 'height': 900})

        # modification du Sheet : visible au rechargement
        S.tabs['DEPOUILLEMENT'][2][8] = 'Agenda rouge (modifié dans le Sheet).'
        await pg.goto(base + '#' + hashes['2']); await pg.reload(); await pg.wait_for_timeout(300)
        ok = await wait_text(pg, '#main', r'Agenda rouge')
        check('critère jalon 1 : une modification du Sheet apparaît au rechargement', ok)
        # copie sur l'appareil : affichage immédiat, script lent
        S.delay = 3
        await pg.reload(); await pg.wait_for_timeout(900)
        check('copie de l’appareil affichée tout de suite (script lent)', '13 séquences' in await sous_titre(pg) and 'Agenda rouge' in await pg.inner_text('#main'))
        check('bandeau « Mise à jour depuis le Sheet… » pendant la lecture', 'Mise à jour' in await pg.inner_text('#webMsg'))
        await pg.wait_for_timeout(3500); S.delay = 0
        check('bandeau effacé après la lecture', await pg.locator('#webMsg').is_hidden())
        n_pdf = S.calls.count('scenarioPdf')
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('rechargement : les PDF ne sont pas relus (copie de l’appareil)', S.calls.count('scenarioPdf') == n_pdf and S.calls.count('scenarioLu') == 0)
        # script injoignable
        S.down = True
        await pg.evaluate("document.querySelector('[data-act=webReload]') || null")
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200); await pg.click('[data-act=webReload]')
        ok = await wait_text(pg, '#webMsg', r'ne répond pas|page d’erreur', 8000)   # version 18 : après une deuxième demande
        check('script injoignable : message et copie de l’appareil gardée', ok and '13 séquences' in await sous_titre(pg))
        S.down = False
        # règle des épisodes, CUT-TO
        par = S.tabs['PARAMETRES']
        par[3][1] = '2'   # NOMBRE D'EPISODES = 2
        rows = S.tabs['DEPOUILLEMENT']
        rows.insert(3, ['', '', '', 'LYON', 'GARAGE', 'ATELIER', 'CUT-TO : retour à l’atelier.'] + [''] * 11)   # ligne sans numéro après la séq. 2
        rows.insert(6, ['150', 'J2', 'INT / NUIT', 'LYON', 'APPARTEMENT LEA', 'SALON', 'Séquence inventée 150.'] + [''] * 11)
        S.fonds = {k: v for k, v in SHEET0['fonds'].items() if k.startswith('0:')}
        await pg.goto(base + '#sequences'); await pg.click('[data-act=webReload]') if await pg.locator('[data-act=webReload]').count() else None
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200); await pg.click('[data-act=webReload]')
        await wait_text(pg, '#projSub', r'15 séquences')
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        labels = await pg.evaluate('[...document.querySelectorAll("table.dep tr[data-h] td.first")].map(td => td.textContent.trim())')
        check('CUT-TO : ligne sans numéro gardée à sa place (après la séq. 2)', labels[:4] == ['1', '2', '?', '3'], labels[:6])
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('.eppanel') if await pg.locator('.eppanel').count() else ''
        check('règle des épisodes : alerte séq. 150 (entre 100 et 199)', '150' in t and '100 et 199' in t, t)
        check('règle des épisodes : alerte ép. 3 au-delà de NOMBRE D’EPISODES = 2', all(x in t for x in ['301', '302', '307', '311 BIS']) and 'au-delà' in t, t)
        h150 = await pg.evaluate("[...document.querySelectorAll('.eppanel a.seqlink')].find(a => a.textContent.trim() === '150').getAttribute('href')")
        await pg.goto(base + h150); await pg.wait_for_timeout(250)
        check('règle des épisodes : encadré sur la page séquence', await pg.locator('.epbox').count() == 1)
        check('couleurs retirées dans le Sheet : plus de couleur dans l’app', await pg.evaluate("getComputedStyle(document.querySelector('.sband .seqnum')).backgroundColor") != 'rgb(244, 204, 204)')
        par[2][1] = 'FILM'
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(1500)
        sub = await sous_titre(pg)
        check('règle FILM : un seul épisode, plus de filtre d’épisode', 'épisodes' not in sub and '15 séquences' in sub and await pg.locator('#epSel').is_hidden(), sub)
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds'])
        check('app ordinateur et téléphone : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # contributeur sur un autre appareil : les scénarios viennent du CACHE, pas des PDF
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        S.calls.clear()
        await pg.goto(base); await login(pg, 'lect@test.fr')
        await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1500)
        check('contributeur : scénarios relus depuis CACHE, aucun PDF téléchargé', S.calls.count('scenarioLu') == 3 and S.calls.count('scenarioPdf') == 0, S.calls)
        check('contributeur : n’écrit rien sur le Drive', S.calls.count('enregistrerLecture') == 0)
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        check('contributeur : rôle affiché, aucun bouton réservé aux administrateurs', 'contributeur' in (await pg.inner_text('#main')).lower() and await pg.locator('#btnImport').is_hidden() and await pg.locator('[data-act=saveProj]').count() == 0)
        # retiré de la liste : copie effacée, accès refusé
        del S.users['lect@test.fr']
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('adresse retirée de UTILISATEURS : refus et message', await pg.locator('#webLogin').is_visible() and 'pas dans la liste' in await pg.inner_text('#webLogin'))
        await pg.reload(); await pg.wait_for_timeout(1200)
        check('adresse retirée : plus rien sur l’appareil après rechargement', 'séquence' not in await sous_titre(pg) and await pg.locator('#webLogin').is_visible())
        S.users['lect@test.fr'] = 'contributeur'
        check('contributeur : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # ---------- jalon 2 : rôles ----------
        # lecteur et contributeur : aucun bouton de modification, dans aucune vue, sur ordinateur et téléphone
        for email, role in [('contrib@test.fr', 'contributeur')]:
            S.users[email] = role
            ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(base); await login(pg, email); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
            S.calls.clear()
            vues = ['recherche', 'sequences', 'decors', 'chiffres', 'ecrans', 'questions', 'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal', hashes['202'], 'decor-garage']
            sel = MODIF_ADMIN
            trouves = {}
            for w, h in [(1280, 900), (390, 844)]:
                await pg.set_viewport_size({'width': w, 'height': h})
                for v in vues:
                    await pg.goto(base + '#' + v); await pg.wait_for_timeout(150)
                    bm = await boutons_modif(pg, sel)
                    if bm: trouves[f'{w}:{v}'] = bm
            check(f'critère jalon 2 · {role} : aucun bouton réservé aux administrateurs dans les {len(vues)} vues (ordinateur et téléphone)', not trouves, trouves)
            await pg.goto(base + '#personnes'); await pg.wait_for_timeout(200)
            check(f'{role} : #personnes affiche « Réservé aux administrateurs », sans appel au script', 'réservé aux administrateurs' in (await pg.inner_text('#main')).lower() and 'personnes' not in S.calls)
            await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
            check(f'{role} : pas d’entrée Personnes dans Projet (#plus y mène)', await pg.locator('a.pjlien[href="#personnes"]').count() == 0)
            await pg.goto(base + '#projet'); await pg.wait_for_timeout(150)
            check(f'{role} : rôle et ce qu’il permet affichés dans Projet', role.capitalize() + ' :' in await pg.text_content('#webRoleTxt'))
            r = await pg.evaluate("window.__web.peut('personnes')")
            check(f'{role} : droits reçus du script, sans « personnes »', r is False and await pg.evaluate("window.__web.peut('consulter')"))
            check(f'{role} : aucune erreur JavaScript', not errs, errs[:3])
            await ctx.close()
        del S.users['contrib@test.fr']
        # version 14 : plus que deux rôles ; une ligne « lecteur » restée dans UTILISATEURS = rôle illisible, sans accès
        S.users['ancien@test.fr'] = 'lecteur'
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'ancien@test.fr'); await pg.wait_for_timeout(1200)
        check('v14 · ancien rôle « lecteur » : pas d’accès (rôle à changer dans Personnes)', await pg.locator('#webLogin').is_visible() and 'pas dans la liste' in await pg.inner_text('#webLogin'))
        check('v14 · ancien lecteur : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close(); del S.users['ancien@test.fr']

        # administrateur : écran Personnes, nommer un 2e administrateur sans ouvrir le Sheet
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
        check('admin (téléphone) : entrée Personnes dans Projet (#plus y mène)', await pg.locator('a.pjlien[href="#personnes"]').count() == 1)
        await pg.click('a.pjlien[href="#personnes"]')
        ok = await wait_text(pg, '#main', r'(?i)Liste · 2 personnes')
        check('admin : liste lue dans UTILISATEURS (2 personnes, propriétaire signalé)', ok and 'propriétaire du dépouillement' in (await pg.inner_text('#pList')).lower(), await pg.inner_text('#main'))
        check('admin : le propriétaire ne peut être ni rétrogradé ni retiré (contrôles absents)', await pg.locator('.li.pers[data-email="admin@test.fr"] select').is_disabled() and await pg.locator('.li.pers[data-email="admin@test.fr"] [data-act=webPDel]').count() == 0)
        ow = await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        check('Personnes sur téléphone : pas de défilement horizontal', ow)
        await pg.click('#pAdd'); await pg.wait_for_timeout(100)
        check('ajouter sans adresse : message, rien envoyé', 'adresse e-mail valide' in await pg.inner_text('#pErr') and not S.journal)
        await pg.fill('#pEmail', 'Admin2@Test.fr'); await pg.fill('#pNom', 'Second admin')
        await pg.click('#pAdd'); await pg.wait_for_timeout(100)
        check('ajouter sans rôle : « Choisis un rôle », rien envoyé', 'Choisis un rôle' in await pg.inner_text('#pErr') and not S.journal)
        # une relecture du Sheet pendant la saisie ne fait pas perdre ce qui est tapé
        await pg.evaluate("window.__web.pers.form.email") ; await pg.click('[data-act=webPReload]'); await pg.wait_for_timeout(500)
        check('saisie gardée quand la liste est relue', await pg.input_value('#pEmail') == 'Admin2@Test.fr' and await pg.input_value('#pNom') == 'Second admin')
        await pg.select_option('#pRole', 'administrateur')
        await pg.click('#pAdd')
        ok = await wait_text(pg, '#main', r'(?i)Liste · 3 personnes')
        check('critère jalon 2 : un 2e administrateur nommé depuis l’app', ok and S.users.get('admin2@test.fr') == 'administrateur' and S.noms.get('admin2@test.fr') == 'Second admin', S.users)
        check('message de confirmation et formulaire vidé', 'admin2@test.fr ajouté(e) : administrateur' in await pg.inner_text('#pOk') and await pg.input_value('#pEmail') == '')
        await pg.fill('#pEmail', 'admin2@test.fr'); await pg.select_option('#pRole', 'contributeur'); await pg.click('#pAdd'); await pg.wait_for_timeout(400)
        check('doublon : refus du script affiché', 'déjà dans la liste' in await pg.inner_text('#pErr'))
        await pg.fill('#pEmail', ''); await pg.dispatch_event('#pEmail', 'input')
        # version 14 : deux rôles seulement dans les listes
        opts = await pg.evaluate("[...document.querySelectorAll('#pRole option')].map(o => o.value).filter(Boolean)")
        check('v14 · deux rôles proposés : contributeur, administrateur', opts == ['contributeur', 'administrateur'], opts)
        check('v14 · plus aucun « lecteur » dans l’écran Personnes', 'lecteur' not in (await pg.inner_text('#main')).lower())
        # changer un rôle : contributeur -> administrateur
        sel = '.li.pers[data-email="lect@test.fr"]'
        await pg.select_option(sel + ' select', 'administrateur'); await pg.wait_for_timeout(100)
        await pg.click(sel + ' [data-act=webPSave]')
        ok = await wait_text(pg, '#pOk', r'lect@test.fr est maintenant administrateur')
        check('changer un rôle depuis l’app (contributeur → administrateur)', ok and S.users['lect@test.fr'] == 'administrateur')
        # retirer : demande une confirmation
        sel = '.li.pers[data-email="lect@test.fr"]'
        await pg.click(sel + ' [data-act=webPDel]'); await pg.wait_for_timeout(100)
        check('retirer : un premier appui demande confirmation, rien n’est retiré', 'lect@test.fr' in S.users and 'confirmer' in (await pg.inner_text(sel + ' [data-act=webPDel]')).lower())
        await pg.click(sel + ' [data-act=webPDel]')
        ok = await wait_text(pg, '#main', r'(?i)Liste · 2 personnes')
        check('retirer : confirmé, la personne n’est plus dans la liste', ok and 'lect@test.fr' not in S.users)
        S.users['lect@test.fr'] = 'contributeur'
        check('chaque changement passe par le script (JOURNAL côté script)', [j[1] for j in S.journal] == ['ajouterPersonne', 'modifierPersonne', 'retirerPersonne'], S.journal)
        check('admin : aucune erreur JavaScript', not errs, errs[:3])
        # le 2e administrateur se connecte sur un autre appareil et voit l'écran Personnes
        ctx2 = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx2, app_dir, S)
        pg2 = await ctx2.new_page()
        await pg2.goto(base + '#projet'); await login(pg2, 'admin2@test.fr'); await wait_text(pg2, '#projSub', r'13 séquences')
        await pg2.wait_for_timeout(400)
        check('le 2e administrateur voit « Personnes et rôles » dans Projet', await pg2.locator('a.pjlien[href="#personnes"]').is_visible() and 'administrateur' in (await pg2.inner_text('#main')).lower())
        # il rétrograde le premier ? Non : propriétaire protégé
        await pg2.goto(base + '#personnes'); await wait_text(pg2, '#main', r'(?i)Liste · 3 personnes')
        r = await pg2.evaluate("fetch('%s', {method: 'POST', body: JSON.stringify({action: 'modifierPersonne', idToken: window.__web.jeton, email: 'admin@test.fr', role: 'contributeur'})}).then(r => r.json())" % SCRIPT_URL)
        check('même en contournant l’app, le propriétaire reste administrateur', not r['ok'] and r['code'] == 'PROTEGE' and S.users['admin@test.fr'] == 'administrateur')
        # le 1er admin rétrograde le 2e : celui-ci perd l'écran à la relecture
        S.users['admin2@test.fr'] = 'contributeur'
        await pg2.goto(base + '#projet'); await pg2.click('[data-act=webReload]'); await pg2.wait_for_timeout(800)
        check('rétrogradé en contributeur : le lien Personnes disparaît après relecture', await pg2.locator('a.pjlien[href="#personnes"]').count() == 0 and 'Contributeur :' in await pg2.text_content('#webRoleTxt'))
        await pg2.goto(base + '#personnes'); await pg2.wait_for_timeout(200)
        check('rétrogradé : #personnes réservé, aucun bouton réservé aux administrateurs', 'réservé aux administrateurs' in (await pg2.inner_text('#main')).lower() and not await boutons_modif(pg2, MODIF_ADMIN))
        await ctx2.close(); await ctx.close()
        del S.users['admin2@test.fr']

        # ---------- jalon 3 : propositions et validation ----------
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds'])
        S.users['contrib@test.fr'] = 'contributeur'
        S.photo_now('2026-12-01-0300')                     # photo d'avant les modifications
        dep = S.tabs['DEPOUILLEMENT']; H = dep[0]
        cel = lambda seq, col: dep[S.ligne(seq)][H.index(col)]
        # le contributeur propose depuis son téléphone (jalon 4 : un seul bouton « Modifier » pour toute la séquence)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'contrib@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        check('jalon 4 · contributeur (téléphone) : un seul bouton Modifier, plus de crayon par champ', await pg.locator('#modOn').count() == 1 and await pg.locator('.deppanel .propbtn').count() == 0)
        await pg.click('#modOn'); await pg.wait_for_timeout(200)
        n_ta = await pg.locator('#webModal textarea[data-mod]').count()
        check('mode Modifier : tous les champs permis deviennent modifiables d’un coup (vides compris)', n_ta >= 10, n_ta)
        t = await pg.inner_text('#webModal')
        check('retours 4 · Modifier s’ouvre dans une fenêtre, bouton juste au-dessus des questions', await pg.locator('#webModal .wmodal .modfields').count() == 1 and await pg.evaluate("(() => { const m = document.querySelector('.modrow'); return !!m && m.nextElementSibling && m.nextElementSibling.id === 'qBlock'; })()"))
        check('retours 4 · plus de champ « Motif » dans la fenêtre Modifier', await pg.locator('#modMotif').count() == 0)
        check('mode Modifier : DATE TOURNAGE en lecture seule (vient des FDS), numéro non modifiable', 'vient des FDS' in t and await pg.locator('textarea[aria-label="DATE TOURNAGE"]').count() == 0 and await pg.locator('textarea[aria-label="SEQUENCE"]').count() == 0)
        check('mode Modifier (contributeur) : bouton « Envoyer » en bas, rien envoyé avant', await pg.locator('#modSend').text_content() == 'Envoyer' and not S.soum)
        check('mode Modifier : texte actuel repris dans la saisie', await pg.input_value('textarea[aria-label="ACCESSOIRES"]') == 'Clé à molette, chiffon.')
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Clé à molette, chiffon, bidon d’huile.'); await pg.fill('textarea[aria-label="NOTES"]', 'Note du contributeur.')
        check('mode Modifier : « Avant » affiché sous chaque champ modifié, compteur « 2 propositions »', '2 propositions' in await pg.inner_text('#modCount') and 'Clé à molette, chiffon.' in await pg.inner_text('[data-modavant]:not([hidden]) >> nth=0'))
        await notoast(pg); await pg.click('#modSend')
        ok = await wait_text(pg, '#webToast', r'Propositions envoyées')
        check('deux propositions envoyées en un seul appel, en attente', ok and len(S.soum) == 2 and S.calls.count('proposerLot') == 1 and S.soum[0]['texte'] == 'Clé à molette, chiffon, bidon d’huile.' and S.soum[0]['avant'] == 'Clé à molette, chiffon.' and S.soum[1]['colonne'] == 'NOTES', S.soum)
        check('rien n’est écrit dans le Sheet avant validation', cel('1', 'ACCESSOIRES') == 'Clé à molette, chiffon.' and cel('1', 'NOTES') == '')
        await pg.wait_for_timeout(300)
        check('la page séquence signale les propositions en attente, mode Modifier refermé', 'proposition en attente' in (await pg.inner_text('.deppanel')).lower() and await pg.locator('#modBar').count() == 0 and await pg.locator('#webModal').is_hidden())
        check('page séquence (téléphone) : pas de défilement horizontal', await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
        r = S.handle(json.dumps({'action': 'proposer', 'idToken': jwt('contrib@test.fr'), 'type': 'cellule', 'seqColonne': 'SEQUENCE', 'seq': '1', 'colonne': 'DATE TOURNAGE', 'avant': cel('1', 'DATE TOURNAGE'), 'texte': '01/01/2027'}))
        check('DATE TOURNAGE refusée même en contournant l’app', not r['ok'] and r['code'] == 'REFUSE')
        # questions : poser (sans validation), répondre (contributeur = validé par un admin)
        await pg.goto(base + '#' + hashes['2']); await pg.wait_for_timeout(300)
        check('bloc Questions sous le dépouillement avec « + Ajouter une question »', await pg.locator('#qBlock #qPoser').count() == 1)
        await pg.click('#qPoser'); await pg.wait_for_timeout(200)
        box = await pg.locator('.wmodal').bounding_box()
        check('fenêtre « Poser une question » plein écran sur téléphone', box and box['width'] >= 389 and box['height'] >= 800, box)
        await pg.fill('#qmTexte', 'Quel modèle de téléphone ?'); await pg.click('#qmSend'); await pg.wait_for_timeout(150)
        check('question sans « pour » : message, rien envoyé', 'Coche' in await pg.inner_text('#qmErr') and 'poserQuestion' not in S.calls)
        await pg.check('#qmMes'); await notoast(pg); await pg.click('#qmSend')
        ok = await wait_text(pg, '#webToast', r'Question envoyée')
        qt = S.tabs.get('QUESTIONS', [])
        check('question écrite tout de suite dans l’onglet QUESTIONS, pour la MES, signée', ok and len(qt) == 2 and qt[1][1] == '2' and qt[1][2] == 'Quel modèle de téléphone ?' and qt[1][3] == 'MES' and qt[1][4] == 'contrib@test.fr', qt)
        ok = await wait_text(pg, '#qBlock', r'Quel modèle de téléphone')
        check('la question s’affiche dans le bloc Questions (étiquette MES, Répondre)', ok and 'MES' in await pg.inner_text('#qBlock') and await pg.locator('#qBlock [data-act=webQRep]').count() == 1)
        await pg.click('#qBlock [data-act=webQRep]'); await pg.wait_for_timeout(150)
        check('fenêtre « Répondre » : la réponse d’un contributeur sera validée', 'contributeur' in await pg.inner_text('.wmodal'))
        await pg.fill('#qmTexte', 'Un vieux modèle à clapet.'); await notoast(pg); await pg.click('#qmSend')
        ok = await wait_text(pg, '#webToast', r'va la valider')
        check('réponse du contributeur : proposition en attente, rien écrit dans QUESTIONS', ok and S.soum[-1]['type'] == 'réponse à une question' and qt[1][6] == '')
        ok = await wait_text(pg, '#qBlock', r'(?i)réponse en attente de validation')
        check('bloc Questions : « réponse en attente de validation »', ok)
        # conflit pendant le mode Modifier : saisie gardée, état actuel de la cellule affiché
        await pg.goto(base + '#' + hashes['202']); await pg.wait_for_timeout(300)
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        dep[S.ligne('202')][H.index('ACCESSOIRES')] = 'Thermos bleu.'
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Thermos rouge.'); await notoast(pg); await pg.click('#modSend')
        ok = await wait_text(pg, '#modErr', r'a changé')
        check('conflit dès l’envoi : mode Modifier rouvert, saisie gardée, état actuel affiché', ok and await pg.input_value('textarea[aria-label="ACCESSOIRES"]') == 'Thermos rouge.' and 'Thermos bleu.' in await pg.inner_text('#webModal') and len(S.soum) == 3)
        await pg.click('[data-act=webModCancel]'); await pg.wait_for_timeout(100)
        check('v18 · Annuler avec un texte en cours : « Abandonner la saisie ? », rien n’est perdu sans le dire', 'Abandonner la saisie' in await pg.inner_text('.wmconfb') and await pg.locator('#modBar').count() == 1)
        await pg.click('[data-act=webFenAbandon]'); await pg.wait_for_timeout(100)
        check('Annuler referme le mode Modifier', await pg.locator('#modBar').count() == 0 and await pg.locator('#modOn').count() == 1)
        # propositions vues par le contributeur
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
        check('retours 4 · Projet (téléphone) : ni Propositions ni Historique pour le contributeur', await pg.locator('a.pjlien[href="#propositions"]').count() == 0 and await pg.locator('a.pjlien[href="#journal"]').count() == 0)
        check('retours 4 · onglet Propositions caché au contributeur', await pg.locator('#tabProp').is_hidden())
        await pg.goto(base + '#propositions'); await pg.wait_for_timeout(200)
        check('retours 4 · #propositions réservé aux administrateurs', 'réservé aux administrateurs' in (await pg.inner_text('#main')).lower() and await pg.locator('[data-act=webPValider]').count() == 0)
        await pg.goto(base + '#journal'); await pg.wait_for_timeout(200)
        check('retours 4 · Historique réservé aux administrateurs', 'réservé aux administrateurs' in (await pg.inner_text('#main')).lower())
        S.soum[0]['commentaires'] = 'Le bidon est dans la séq. 201 aussi.'
        check('contributeur (téléphone) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # l'administrateur valide sur ordinateur
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        check('retours 4 · admin : onglet « 3 propositions à valider » en rouge dans la barre', await pg.locator('#tabProp').is_visible() and '3 propositions à valider' in (await pg.inner_text('#tabProp')).lower() and await pg.evaluate("getComputedStyle(document.querySelector('#tabProp')).color") != await pg.evaluate("getComputedStyle(document.querySelector('nav a:not(#tabProp)')).color"))
        check('retours 4 · plus de bandeau en haut de page', await pg.locator('#webAtt').count() == 0)
        await pg.click('#tabProp'); ok = await wait_text(pg, '#main', r'(?i)À valider · 3')
        t = await pg.inner_text('#pAtt')
        check('admin : file d’attente avec avant / proposé, réponse à une question, sans commentaire (v25)', ok and 'séq. 201 aussi' not in t and all(x in t for x in ['Clé à molette, chiffon.', 'bidon d’huile', 'Quel modèle de téléphone', 'vieux modèle à clapet']), t[:400])
        await pg.click('[data-act=webPValider][data-id="P1"]')
        ok = await wait_text(pg, '.pcard[data-pid="P1"]', r'Validée : écrite dans le dépouillement')
        check('critère jalon 3 : proposition faite sur téléphone, validée sur ordinateur, écrite dans la bonne cellule', ok and cel('1', 'ACCESSOIRES') == 'Clé à molette, chiffon, bidon d’huile.' and S.soum[0]['statut'] == 'validée', (ok, cel('1', 'ACCESSOIRES'), S.soum[0]))
        check('critère jalon 3 : … et notée dans JOURNAL', (lambda j: j['action'] == 'proposition validée' and j['avant'] == 'Clé à molette, chiffon.' and j['apres'] == 'Clé à molette, chiffon, bidon d’huile.' and j['soumission'] == S.soum[0]['id'])(S.jrnl[-1]))
        await pg.click('[data-act=webPValider][data-id="P2"]'); await wait_text(pg, '.pcard[data-pid="P2"]', r'Validée')
        await pg.click('[data-act=webPValider][data-id="P3"]'); ok = await wait_text(pg, '.pcard[data-pid="P3"]', r'Validée')
        check('jalon 4 : réponse du contributeur validée, écrite dans QUESTIONS à son nom', ok and qt[1][6] == 'Un vieux modèle à clapet.' and qt[1][7] == 'contrib@test.fr' and S.jrnl[-1]['action'] == 'réponse validée', qt)
        await pg.wait_for_timeout(300)
        check('v17 · plus rien à valider : l’onglet reste tant que l’écran Propositions est ouvert, puis disparaît', (await pg.inner_text('#tabProp')).strip().lower() == 'propositions' and await pg.locator('#tabProp').is_visible())
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200)
        check('v17 · … onglet Propositions masqué ailleurs', await pg.locator('#tabProp').is_hidden())
        await pg.goto(base + '#' + hashes['1']); ok = await wait_text(pg, '.deppanel', r'bidon d’huile')
        check('le texte validé s’affiche sur la page séquence', ok)
        await pg.goto(base + '#' + hashes['2']); ok = await wait_text(pg, '#qBlock', r'(?i)Réponse · contrib@test.fr')
        check('la réponse s’affiche sous la question, avec son auteur et sa date', ok and '04/12/2026' in await pg.inner_text('#qBlock'))
        # écran Questions : filtres
        await pg.goto(base + '#questions'); await pg.wait_for_timeout(300)
        check('écran Questions : la question de l’onglet répondue ; reste ouverte celle de la colonne QUESTIONS MES', '1 ouverte · 1 répondue' in (await pg.inner_text('#main')).lower(), (await pg.inner_text('#main'))[:200])
        await pg.click('[data-act=webQF][data-k=etat][data-val=repondues]'); await pg.wait_for_timeout(150)
        check('écran Questions : filtre Répondues et Pour la MES', await pg.locator('#qList .qitem.rep').count() == 1 and 'pour la mes · 2' in (await pg.inner_text('#main')).lower(), (await pg.inner_text('#main'))[:300])
        # l'administrateur répond directement (« Modifier la réponse »)
        await pg.click('#qList [data-act=webQRep]'); await pg.wait_for_timeout(150)
        await pg.fill('#qmTexte', 'Un modèle à clapet, gris.'); await notoast(pg); await pg.click('#qmSend')
        ok = await wait_text(pg, '#webToast', r'Réponse écrite dans le dépouillement')
        check('admin : réponse écrite directement, notée dans le journal', ok and qt[1][6] == 'Un modèle à clapet, gris.' and S.jrnl[-1]['action'] == 'réponse à une question')
        # conflit : la cellule change entre la proposition et la validation
        r = S.handle(json.dumps({'action': 'proposer', 'idToken': jwt('contrib@test.fr'), 'type': 'cellule', 'seqColonne': 'SEQUENCE', 'seq': '201', 'colonne': 'ACCESSOIRES', 'avant': 'Pied de biche.', 'texte': 'Pied de biche, lampe torche.'}))
        dep[S.ligne('201')][H.index('ACCESSOIRES')] = 'Pied de biche (modifié dans le Sheet).'
        await pg.goto(base + '#propositions'); await pg.wait_for_timeout(200); await pg.click('[data-act=webPList]')
        ok = await wait_text(pg, '#pAtt', r'Conflit')
        check('critère jalon 3 : une cellule modifiée entre-temps déclenche un conflit (affiché avec le texte actuel)', ok and 'Pied de biche (modifié dans le Sheet).' in await pg.inner_text('#pAtt'))
        check('libellé du conflit : « État actuel de la cellule »', 'état actuel de la cellule' in (await pg.inner_text('#pAtt')).lower())
        await pg.click('[data-act=webPValider]'); ok = await wait_text(pg, '#pAtt', r'⚠ La cellule a changé')
        check('conflit : « Valider » n’écrit rien', ok and cel('201', 'ACCESSOIRES') == 'Pied de biche (modifié dans le Sheet).' and S.soum[-1]['statut'] == 'en attente')
        await pg.click('[data-act=webPCorriger]'); await pg.fill('[data-pedit]', 'Pied de biche (modifié dans le Sheet), lampe torche.')
        await pg.click('[data-act=webPForcer]'); await pg.wait_for_timeout(100)
        check('conflit : « Valider quand même » demande confirmation', 'Confirmer' in await pg.text_content('[data-act=webPForcer]') and S.soum[-1]['statut'] == 'en attente')
        await pg.click('[data-act=webPForcer]')
        ok = await wait_text(pg, '#main', r'Validée avec ta correction')
        check('conflit : l’admin corrige et écrit en connaissance de cause ; le journal garde les deux textes', ok and cel('201', 'ACCESSOIRES') == 'Pied de biche (modifié dans le Sheet), lampe torche.' and S.jrnl[-1]['propose'] == 'Pied de biche, lampe torche.' and S.soum[-1]['statut'] == 'validée avec correction', (ok, cel('201', 'ACCESSOIRES'), S.soum[-1]))
        # refuser
        S.handle(json.dumps({'action': 'proposer', 'idToken': jwt('contrib@test.fr'), 'type': 'cellule', 'seqColonne': 'SEQUENCE', 'seq': '203', 'colonne': 'ACCESSOIRES', 'avant': 'Dossier.', 'texte': 'Dossier rouge.'}))
        await pg.click('[data-act=webPList]'); await wait_text(pg, '#main', r'(?i)À valider · 1')
        check('jalon 4b : plus de champ « Raison » pour valider ou refuser', await pg.locator('[data-praison]').count() == 0 and 'raison' not in (await pg.inner_text('#pAtt')).lower())
        await pg.click('[data-act=webPRefuser]')
        ok = await wait_text(pg, '#main', r'Refusée\.')
        check('refuser : rien écrit, proposition refusée', ok and cel('203', 'ACCESSOIRES') == 'Dossier.' and S.soum[-1]['statut'] == 'refusée')
        # mode Modifier de l'administrateur : écriture directe, plus de « file d'attente »
        await pg.goto(base + '#' + hashes['204']); await pg.wait_for_timeout(300)
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        check('admin : « Écrire dans le Sheet », plus de « Mettre en file d’attente »', await pg.locator('#modSend').text_content() == 'Écrire dans le dépouillement' and await pg.locator('#propQueue').count() == 0 and 'file d’attente' not in (await pg.inner_text('.deppanel')).lower())
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Menottes.'); await notoast(pg); await pg.click('#modSend')
        ok = await wait_text(pg, '#webToast', r'Écrit dans le dépouillement')
        check('admin : modification directe écrite et journalisée', ok and cel('204', 'ACCESSOIRES') == 'Menottes.' and S.jrnl[-1]['action'] == 'modification directe')
        # vitesse : affichage immédiat (A), cellule renvoyée par le script sans relecture complète (B)
        await pg.wait_for_timeout(300)
        n_projet = S.calls.count('projet'); S.delay = 2
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Menottes, gyrophare.'); await notoast(pg); await pg.click('#modSend'); await pg.wait_for_timeout(400)
        check('vitesse : la modification s’affiche tout de suite, avant la réponse du script', 'gyrophare' in await pg.inner_text('.deppanel') and cel('204', 'ACCESSOIRES') == 'Menottes.' and await pg.locator('#modBar').count() == 0)
        check('vitesse : bandeau « Enregistrement dans le Sheet… » pendant l’envoi', 'Enregistrement dans le dépouillement' in await pg.inner_text('#webMsg'))
        ok = await wait_text(pg, '#webToast', r'Écrit dans le dépouillement', 6000)
        await pg.wait_for_timeout(300)
        check('vitesse : écrit dans le Sheet, sans relire tout le Sheet après', ok and cel('204', 'ACCESSOIRES') == 'Menottes, gyrophare.' and S.calls.count('projet') == n_projet and 'gyrophare' in await pg.inner_text('.deppanel'))
        check('vitesse : bandeau effacé une fois écrit', await pg.locator('#webMsg').is_hidden())
        # conflit pendant l'envoi : l'affichage revient au texte réel du Sheet, la saisie est gardée
        dep[S.ligne('204')][H.index('ACCESSOIRES')] = 'Menottes (modifié dans le Sheet).'
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Menottes, sirène.'); await notoast(pg); await pg.click('#modSend'); await pg.wait_for_timeout(400)
        check('vitesse : affiché tout de suite même si le Sheet a changé entre-temps', 'sirène' in await pg.inner_text('.deppanel'))
        ok = await wait_text(pg, '#modErr', r'changé', 6000)
        check('vitesse : conflit → mode Modifier rouvert sur le texte actuel du Sheet, saisie gardée', ok and 'Menottes (modifié dans le Sheet).' in await pg.inner_text('.deppanel') and await pg.input_value('textarea[aria-label="ACCESSOIRES"]') == 'Menottes, sirène.' and cel('204', 'ACCESSOIRES') == 'Menottes (modifié dans le Sheet).')
        S.delay = 0
        await annuler_saisie(pg)
        # ajouter une séquence (depuis le mode Modifier)
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        await pg.click('[data-act=webPropAjout]'); await pg.wait_for_timeout(150)
        check('ajout de séquence : le formulaire remplace le mode Modifier (un seul bouton d’envoi)', await pg.locator('#modBar').count() == 0 and await pg.locator('#propSend').count() == 1)
        await pg.fill('[data-pv="c0"]', '1 A'); await pg.fill('[data-pv="c4"]', 'GARAGE'); await pg.fill('[data-pv="c6"]', 'LEA téléphone.')
        await pg.click('#propSend')
        ok = await wait_text(pg, '#projSub', r'14 séquences')
        check('admin : séquence ajoutée juste après la séq. 1', ok and S.ligne('1 A') == S.ligne('1') + 1 and S.jrnl[-1]['action'] == 'séquence ajoutée')
        # journal et annulation
        await pg.goto(base + '#journal'); ok = await wait_text(pg, '#jList', r'réponse à une question')
        check('journal : toutes les écritures, la plus récente en haut', ok and (await pg.locator('.jrow').count()) == len(S.jrnl) and 'séquence ajoutée' in await pg.inner_text('.jrow >> nth=0'))
        sel = '.jrow[data-j="%d"]' % next(e['n'] for e in S.jrnl if e['action'] == 'modification directe')
        await pg.click(sel + ' [data-act=webJAnnuler]'); await pg.wait_for_timeout(100)
        check('annuler : demande confirmation', 'Confirmer' in await pg.text_content(sel + ' [data-act=webJAnnuler]'))
        n_j = len(S.jrnl); await pg.click(sel + ' [data-act=webJAnnuler]')
        ok = await wait_text(pg, '#jMsg', r'Annulé|changé')
        check('annuler : la modification directe passe par le script (annulée, ou conflit si la cellule a encore changé)', ok and len(S.jrnl) >= n_j)
        # photos et comparaison de versions
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300); await technique(pg)
        check('Projet : photo du dépouillement listée avec « Comparer »', 'Photo du dépouillement' in await pg.inner_text('#main') and await pg.locator('[data-act=compare]').count() == 1)
        await pg.click('[data-act=compare]'); ok = await wait_text(pg, '#cmp', r'modifiée')
        t = await pg.inner_text('#cmp')
        check('comparaison avec la photo : séquence ajoutée et cellules modifiées', ok and '1 ajoutée' in t and re.search(r'[1-9]\d* modifiées?', t), t[:300])
        await pg.click('[data-act=webPhoto]'); ok = await wait_text(pg, '#webPhotoMsg', r'gardée')
        check('admin : « Prendre une photo maintenant »', ok and len(S.photos) == 2)
        check('admin (ordinateur) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # un autre contributeur : la page Propositions reste réservée aux administrateurs
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page()
        await pg.goto(base); await login(pg, 'lect@test.fr'); await wait_text(pg, '#projSub', r'14 séquences'); await pg.wait_for_timeout(800)
        await pg.goto(base + '#propositions'); await pg.wait_for_timeout(200)
        check('contributeur : #propositions réservé', 'réservé' in (await pg.inner_text('#main')).lower())
        await ctx.close()
        del S.users['contrib@test.fr']
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds'])

        # ---------- jalon 4 : chargement, informations du projet, fiches décors, remarques, FDS, écrans, chiffres, app installable ----------
        S.fds = [{'id': 'FDS1xxxxxxxxxxxxxxxxxxxx', 'name': 'FDS J3.pdf', 'bytes': (FIX / 'fds-test.pdf').read_bytes()}]; S.fdslu = {}
        man = json.loads((app_dir / 'manifest.webmanifest').read_text(encoding='utf-8'))
        check('app installable : manifeste (nom, plein écran, icônes 192 et 512), icône iPhone, service worker', man['display'] == 'standalone' and {i['sizes'] for i in man['icons']} >= {'192x192', '512x512'}
              and all((app_dir / i['src']).exists() for i in man['icons']) and (app_dir / 'icons' / 'apple-touch-icon.png').exists() and (app_dir / 'sw.js').exists()
              and 'rel="manifest"' in html and 'apple-touch-icon' in html)
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        S.delay = 1.2
        await pg.goto(base); await login(pg, 'admin@test.fr'); await pg.wait_for_timeout(500)
        t = await pg.inner_text('#webMsg') if await pg.locator('#webMsg.webload').count() else ''
        check('chargement (première ouverture) : barre en % et étapes nommées', '%' in t and 'Connexion' in t and 'Lecture du dépouillement' in t and 'Scénarios' in t, t)
        S.delay = 0
        await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1500)
        check('chargement terminé : barre retirée', await pg.locator('#webMsg.webload').count() == 0)
        # informations du projet modifiables par un administrateur (PARAMETRES)
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        await pg.click('#infoEdit'); await pg.wait_for_timeout(150)
        check('Projet : carte Informations en mode Modifier (titre, intitulés, valeurs)', await pg.input_value('#infoTitre') == 'TEST JALON 1' and await pg.locator('#infoLignes .inforow').count() == 3)
        await pg.fill('[data-iv="0"]', 'Réalisateur Fictif 2'); await pg.click('[data-act=webInfoAdd]'); await pg.wait_for_timeout(100)
        await pg.fill('[data-il="3"]', 'FILIGRANE'); await pg.fill('[data-iv="3"]', 'x'); await pg.click('#infoSave')
        ok = await wait_text(pg, '#infoErr', r'réglage')
        check('Informations : un réglage (FILIGRANE) ne se change pas depuis la carte', ok and S.tabs['PARAMETRES'][4][1] == 'PRENOM FICTIF')
        await pg.fill('[data-il="3"]', 'Production'); await pg.fill('[data-iv="3"]', 'Production fictive'); await notoast(pg); await pg.click('#infoSave')
        ok = await wait_text(pg, '#webToast', r'Informations du projet écrites')
        par = S.tabs['PARAMETRES']
        check('critère jalon 4 : l’admin modifie la carte Informations, écrite dans PARAMETRES et notée au journal', ok and ['Réalisation', 'Réalisateur Fictif 2'] == par[8][:2] and par[-1][:2] == ['Production', 'Production fictive'] and S.jrnl[-1]['action'] == 'informations du projet', par)
        ok = await wait_text(pg, '#infoCard', r'Production fictive')
        check('la carte affiche les nouvelles informations', ok and 'Réalisateur Fictif 2' in await pg.inner_text('#infoCard'))
        # fiche décor : onglet DECORS
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250)
        await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        decor_url = pg.url
        await pg.click('#fc-lieu > summary'); await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        check('fiche décor : plus de prénom à taper (compte Google)', await pg.locator('#df-author').count() == 0)
        await pg.fill('#df-parking', 'Cour intérieure'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#dfMsg', r'onglet DECORS')
        dec = S.tabs['DECORS']
        check('fiche décor écrite dans l’onglet DECORS, signée, notée au journal', ok and dec[1][5] == 'Cour intérieure' and dec[1][9] == 'admin@test.fr' and S.jrnl[-1]['action'] == 'fiche décor', dec[1])
        dec[1][6] = '7 h - 20 h'
        await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        await pg.fill('#df-horaires', '9 h - 18 h'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#dfMsg', r'onglet DECORS')
        check('jalon 4b · fiche décor : pas de conflit, la dernière écriture l’emporte', ok and dec[1][6] == '9 h - 18 h' and 'entre-temps' not in await pg.inner_text('#main'))
        # remarques : onglet REMARQUES
        # retours du 07/12 : bulle de remarques retirée de l'app (elle reste dans l'outil v4)
        check('retours 4 · plus de bulle de remarques', await pg.locator('#rmBtn:visible').count() == 0 and await pg.locator('#rmPanel:visible').count() == 0)
        # FDS lues dans le dossier FDS du Drive
        await pg.goto(base + '#fds'); ok = await wait_text(pg, '#main', r'14 janvier 2027', 20000)
        check('FDS : lues dans le dossier FDS (jour, date, séquences)', ok and 'J3' in await pg.inner_text('#main'), (await pg.inner_text('#main'))[:300])
        t0 = time.time()
        while not S.fdslu and time.time() - t0 < 5: await pg.wait_for_timeout(200)
        check('FDS : lecture gardée sur le Drive (CACHE) par l’administrateur', 'FDS1xxxxxxxxxxxxxxxxxxxx' in S.fdslu and '2027-01-14' in json.dumps(S.fdslu['FDS1xxxxxxxxxxxxxxxxxxxx']))
        check('FDS : bouton « Déposer une FDS » (administrateur)', await pg.locator('.fdsdep').count() == 1)
        await pg.set_input_files('#fdsFile', str(FIX / 'fds-test.pdf'))
        ok = await wait_text(pg, '#webToast', r'FDS déposée')
        check('FDS : dépôt d’un PDF dans le dossier FDS, noté au journal', ok and len(S.fds) == 2 and S.jrnl[-1]['action'] == 'FDS déposée')
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        # écrans et chiffres
        await pg.goto(base + '#ecrans'); await pg.wait_for_timeout(300)
        tels = [r[H.index('TELEPHONES')] for r in S.tabs['DEPOUILLEMENT'][1:] if r[H.index('TELEPHONES')].strip()]
        cells = await pg.evaluate("""(() => { const n = [...document.querySelectorAll('table.dep thead th')].map(x => x.textContent.trim().toUpperCase()).indexOf('TELEPHONES');
          return [...document.querySelectorAll('table.dep tr[data-h]')].map(tr => { const c = tr.children[n], x = document.createElement('div'); x.innerHTML = c.innerHTML.replace(/<br>/g, '\\n'); return x.textContent; }); })()""")
        check('v17 · Écrans : filtre du tableau (#ecrans y mène), cellule TELEPHONES recopiée telle quelle', await pg.get_attribute('#fEcr', 'aria-pressed') == 'true' and [c for c in cells if c.strip()] == tels, (cells, tels))
        await pg.click('#fEcr'); await pg.wait_for_timeout(200)
        check('v17 · Écrans : un second clic rend tout le tableau', await pg.get_attribute('#fEcr', 'aria-pressed') == 'false' and await pg.locator('table.dep tr[data-h]').count() > len(cells) and 'ACCESSOIRES' in (await pg.inner_text('table.dep thead')).upper())
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('Chiffres : « Pages (estimé) » et « Personnages (estimé) » retirés', 'estimé' not in t and 'Personnages' not in t, [l for l in t.split('\n') if 'estim' in l or 'Personnages' in l][:4])
        check('jalon 4 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # contributeur : complète une fiche décor (notes comprises), voit les FDS sans les relire ni pouvoir en déposer
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        S.calls.clear()
        await pg.goto(base); await login(pg, 'lect@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#fds'); ok = await wait_text(pg, '#main', r'14 janvier 2027', 20000)
        check('contributeur : FDS lues depuis CACHE (aucun PDF téléchargé), pas de dépôt', ok and S.calls.count('fdsLues') >= 1 and 'FDS1xxxxxxxxxxxxxxxxxxxx' not in str([c for c in S.calls if c == 'fdsPdf']) and await pg.locator('.fdsdep').count() == 0, S.calls)
        await pg.goto(decor_url); await pg.wait_for_timeout(300)
        await pg.click('#fc-lieu > summary'); await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        check('contributeur : notes de la fiche modifiables', await pg.locator('#df-notes').get_attribute('readonly') is None)
        await pg.fill('#df-contact', 'Gérant fictif · 01 02 03 04 05'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#dfMsg', r'onglet DECORS')
        check('contributeur : complète une fiche décor (écrit directement)', ok and S.tabs['DECORS'][1][3] == 'Gérant fictif · 01 02 03 04 05')
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200)
        check('contributeur : carte Informations sans bouton Modifier', await pg.locator('#infoEdit').count() == 0)
        check('contributeur (téléphone) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds']); S.fds = []; S.fdslu = {}

        # connexion expirée : données gardées, invitation à se reconnecter
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page()
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1500)
        await pg.evaluate("j => localStorage.setItem('dep-web:jeton', JSON.stringify({t: j, exp: Math.floor(Date.now()/1000) + 3600}))", jwt('admin@test.fr', exp=int(time.time()) - 5))
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('jeton expiré : copie affichée, bandeau « Connexion expirée »', '13 séquences' in await sous_titre(pg) and 'expirée' in await pg.inner_text('#webMsg') and await pg.locator('#webLogin').count() == 0, await pg.inner_text('#webMsg'))
        await ctx.close()

        # redirection Google (iPhone) : retour avec #id_token, adresse d'origine retrouvée
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base + '#decors'); await pg.wait_for_selector('#wlRedir')
        await ctx.route('https://accounts.google.com/o/oauth2/**', lambda r: r.fulfill(body='google', content_type='text/html'))
        await pg.click('#wlRedir'); await pg.wait_for_timeout(500)
        m = re.search(r'nonce=([0-9a-f]+)', pg.url); nonce = m.group(1) if m else ''
        check('redirection : départ vers Google avec un nonce', 'accounts.google.com' in pg.url and nonce and 'nonce=' + nonce in pg.url)
        await pg.goto(base + '#id_token=' + jwt('admin@test.fr', nonce=nonce) + '&authuser=0'); await pg.wait_for_timeout(300)
        ok = await wait_text(pg, '#projSub', r'13 séquences')
        check('redirection : retour connecté, sur l’onglet de départ (#decors)', ok and pg.url.endswith('#decors') and 'id_token' not in pg.url, pg.url)
        await pg.goto(base + '?r=2#id_token=' + jwt('admin@test.fr', nonce='faux')); await pg.wait_for_timeout(500)
        check('redirection : nonce faux refusé', 'id_token' not in pg.url and any('nonce' in e for e in await pg.evaluate('window.__web.diag.evenements')))
        check('redirection : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # ---------- jalon 4b ----------
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds']); S.soum = []; S.jrnl = []
        S.users['contrib@test.fr'] = 'contributeur'
        dep = S.tabs['DEPOUILLEMENT']; H = dep[0]
        cel = lambda seq, col: dep[S.ligne(seq)][H.index(col)]
        # demande d'accès depuis l'écran de refus
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'nouveau@test.fr')
        await pg.wait_for_selector('#wlDemSend', timeout=8000)
        check('4b · compte absent : l’écran le dit, bouton « Demander l’accès » (message facultatif)', 'pas dans la liste' in await pg.inner_text('#webLogin') and await pg.locator('#wlDemMsg').count() == 1 and await pg.locator('#wlRedir').count() == 0)
        await pg.fill('#wlDemMsg', 'Je suis la nouvelle accessoiriste.'); await pg.click('#wlDemSend')
        ok = await wait_text(pg, '#webLogin', r'(?is)Demande envoyée.*Le \d.* à \d\d:\d\d, pour l’adresse nouveau@test\.fr.*Tu recevras alors un e-mail')
        check('4b · demande envoyée : date et « Tu recevras alors un e-mail… »', ok and S.demandes and S.demandes[0]['message'] == 'Je suis la nouvelle accessoiriste.', await pg.inner_text('#webLogin'))
        await pg.reload(); await pg.wait_for_timeout(300); await login(pg, 'nouveau@test.fr')
        ok = await wait_text(pg, '#webLogin', r'(?i)Demande envoyée')
        check('4b · demande déjà envoyée : rappelée à la reconnexion, pas de 2e bouton', ok and await pg.locator('#wlDemSend').count() == 0)
        check('4b · demande d’accès : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # administrateur : demandes, Mes e-mails, crayon, suggestions, Excel, fiches d'intervention, annulations
        S.fiches = {'dossier': True, 'nom': 'FICHES INTERVENTION', 'fichiers': [{'id': 'FI1xxxxxxxxxxxxxxxxxxxxx', 'nom': 'Lyon - Garage.pdf'}]}
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#personnes'); ok = await wait_text(pg, '#main', r'(?i)Demandes d’accès · 1')
        t = await pg.inner_text('#main')
        check('4b · Personnes : demande d’accès listée (adresse, date, message)', ok and 'nouveau@test.fr' in t and 'nouvelle accessoiriste' in t, t[:700])
        check('4b · Personnes : plus de « Rien n’est envoyé par e-mail »', 'Rien n’est envoyé' not in t and 'invitation' in t)
        await pg.click('[data-act=webDAccepter]'); await pg.wait_for_timeout(150)
        check('4b · accepter sans rôle : message, rien écrit', 'Choisis le rôle' in await pg.inner_text('#pErr') and 'nouveau@test.fr' not in S.users)
        await pg.select_option('select[data-demrole="nouveau@test.fr"]', 'contributeur'); await pg.fill('[data-demnom="nouveau@test.fr"]', 'Camille')
        await pg.click('[data-act=webDAccepter]')
        ok = await wait_text(pg, '#pOk', r'invitation envoyé')
        check('4b · accepter : ajouté en contributeur avec son prénom, invitation envoyée, demande retirée', ok and S.users.get('nouveau@test.fr') == 'contributeur' and S.noms.get('nouveau@test.fr') == 'Camille' and await pg.locator('#pDemandes').count() == 0)
        del S.users['nouveau@test.fr']
        # Mes e-mails
        await pg.goto(base + '#projet'); ok = await wait_text(pg, '#emPanel', r'Récap quotidien')
        check('4b · Projet › Mes e-mails : récap et alertes, défauts admin (récap oui, Toutes), quota Gmail, sans le texte sur le groupement (retours 4)', ok and await pg.input_value('#emHeure') == '7' and await pg.input_value('#emAlertes') == 'toutes' and 'Quota Gmail' in await pg.text_content('#emAutres') and 'groupées' not in await pg.inner_text('#emPanel'))
        await pg.select_option('#emAlertes', 'concerne'); await pg.select_option('#emHeure', ''); await pg.click('#emSave')
        ok = await wait_text(pg, '#emOk', r'enregistrés')
        check('4b · Mes e-mails : choix enregistré par le script', ok and S.prefs['admin@test.fr'] == {'recap': False, 'alertes': 'concerne', 'heure': 7, 'decors': [], 'defaut': False}, S.prefs)
        # crayon du tableau : l'admin écrit directement (espaces nettoyés), sans quitter le tableau
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        check('retours 4 · tableau : un seul crayon, à côté d’Excel (v19 : à côté du titre)', await pg.locator('table.dep .tabpen').count() == 0 and await pg.locator('.tabpen').count() == 1 and await pg.locator('.view-title #xlLien + #crOpen').count() == 1)
        t = await pg.inner_text('#main')
        check('retours 4 · tableau : ni « 13 / 13 séquences » ni « Colonnes vides masquées »', '13 / 13' not in t and 'masquées' not in t.lower())
        await pg.click('#crOpen'); await pg.wait_for_timeout(150)
        check('retours 4 · crayon : on choisit la séquence, puis la colonne', await pg.locator('#crSeq').count() == 1 and await pg.locator('#crCol').count() == 1 and await pg.locator('#crMotif').count() == 0)
        await pg.fill('#crSeq', '201'); await pg.dispatch_event('#crSeq', 'change'); await pg.wait_for_timeout(150)
        check('4b · crayon : fenêtre « Modifier une cellule » (admin), on reste sur le tableau', 'modifier une cellule' in (await pg.inner_text('.wmodal')).lower() and pg.url.endswith('#sequences'), (pg.url, await pg.evaluate("(document.querySelector('.wmodal')||document.body).innerText.slice(0,400)"), errs[:3]))
        await pg.select_option('#crCol', label='ACCESSOIRES'); await pg.wait_for_timeout(150)
        check('4b · crayon : « Aujourd’hui : » montre le texte actuel', 'aujourd’hui' in (await pg.inner_text('.wmodal')).lower() and 'Pied de biche.' in await pg.inner_text('.wmodal'))
        await pg.fill('#crTexte', '  Pied de biche,   lampe torche.  '); await notoast(pg); await pg.click('#crSend')
        ok = await wait_text(pg, '#webToast', r'Écrit dans le dépouillement')
        check('4b · crayon (admin) : écrit tout de suite, espaces nettoyés', ok and cel('201', 'ACCESSOIRES') == 'Pied de biche, lampe torche.' and S.jrnl[-1]['action'] == 'modification directe', cel('201', 'ACCESSOIRES'))
        # suggestions et alerte « nom proche » (rien n'est corrigé)
        await pg.click('#crOpen'); await pg.wait_for_timeout(150)
        await pg.fill('#crSeq', '201'); await pg.dispatch_event('#crSeq', 'change'); await pg.wait_for_timeout(150)
        await pg.select_option('#crCol', label='DECOR'); await pg.wait_for_timeout(150)
        sug = await pg.evaluate("[...document.querySelectorAll('#sg-' + CSS.escape(document.getElementById('crTexte').getAttribute('list').slice(3)) + ' option')].map(o => o.value)")
        check('4b · suggestions : les décors déjà écrits sont proposés', 'GARAGE' in sug and 'COMMISSARIAT' in sug, sug)
        await pg.fill('#crTexte', 'GARAJE'); await pg.wait_for_timeout(100)
        check('4b · nom proche signalé (« GARAJE » ≈ « GARAGE »), rien corrigé', await pg.locator('#crWarn').is_visible() and 'GARAGE' in await pg.inner_text('#crWarn') and await pg.input_value('#crTexte') == 'GARAJE')
        await pg.fill('#crTexte', 'Garage'); await pg.wait_for_timeout(100)
        check('4b · même nom écrit autrement signalé (« Garage » / « GARAGE »)', 'autrement' in await pg.inner_text('#crWarn'))
        await annuler_saisie(pg, '[data-act=webCrClose]')
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300); await pg.click('#modOn'); await pg.wait_for_timeout(150)
        check('4b · mode Modifier : DÉCOR avec suggestions (champ à liste)', await pg.locator('input[data-mod][aria-label="DECOR"][list]').count() == 1)
        await pg.fill('input[aria-label="DECOR"]', 'GARAGES'); await pg.wait_for_timeout(100)
        check('4b · mode Modifier : alerte « nom proche » sous le champ', 'GARAGE' in await pg.inner_text('[data-modwarn]:not([hidden])'))
        await annuler_saisie(pg)
        # fiche d'intervention
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250); await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        check('4b · fiche décor GARAGE : fiche d’intervention « LYON - GARAGE » trouvée (majuscules et accents tolérés)', await pg.locator('.dband [data-act=webFicheInt][data-id=FI1xxxxxxxxxxxxxxxxxxxxx]').count() == 1, (pg.url, await pg.evaluate("document.getElementById('main').innerText.slice(0,900)"), errs[:3]))
        async with ctx.expect_page() as pop: await pg.click('[data-act=webFicheInt]')
        await (await pop.value).close()
        check('4b · fiche d’intervention : ouverte depuis le Drive par le script', 'ficheInterventionPdf' in S.calls)
        h = await pg.evaluate("[...document.querySelectorAll('a[href^=\"#decor-\"]')].map(a => a.getAttribute('href')).find(x => /commissariat/.test(x)) || ''")
        h = h or '#decor-paris-commissariat'
        await pg.goto(base + h); await pg.wait_for_timeout(300); await pg.click('#fc-lieu > summary')
        check('4b · autre décor : « Aucune fiche d’intervention »', 'aucune fiche d’intervention' in (await pg.inner_text('#fc-lieu')).lower(), await pg.evaluate("document.getElementById('main').innerText.slice(0,300)"))
        # questions comptées dans l'onglet QUESTIONS seulement
        S.handle(json.dumps({'action': 'poserQuestion', 'idToken': jwt('admin@test.fr'), 'seq': '1', 'question': 'Clé anglaise ou à molette ?', 'pour': ['DECO']}))
        await pg.goto(base + '#projet'); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(800)
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        check('retours 4 · Chiffres : 2 questions ouvertes (onglet QUESTIONS + colonne QUESTIONS MES)', re.search(r'(?i)\b2\s*questions ouvertes', await pg.inner_text('#main')) is not None)
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250); await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#fc-questions')
        check('retours 4 · fiche décor : « Questions ouvertes », 2, onglet et colonnes au même niveau', 'questions ouvertes' in t.lower() and await pg.inner_text('#fc-questions .fcn') == '2' and 'Clé anglaise' in t and 'Quel modèle de téléphone' in t and 'non comptées' not in t, t[:600])
        # Excel : téléchargement (couleurs, feuille cachée), modification, réimport
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(200)
        async with pg.expect_download() as dl: await pg.click('#xlDown')
        d = await dl.value; xp = tmp / 'dep.xlsx'; await d.save_as(str(xp))
        import zipfile
        z = zipfile.ZipFile(xp); names = z.namelist()
        check('4b · Excel téléchargé : .xlsx lisible, onglet DEPOUILLEMENT, couleurs, version téléchargée cachée', d.suggested_filename.endswith('.xlsx') and 'Clé à molette' in z.read('xl/worksheets/sheet1.xml').decode()
              and 'FFF4CCCC' in z.read('xl/styles.xml').decode() and 'state="hidden"' in z.read('xl/workbook.xml').decode() and 'APP_ORIGINE' in z.read('xl/workbook.xml').decode(), names)
        wb = openpyxl.load_workbook(xp)
        check('4b · Excel : ouvert par un autre logiciel (openpyxl), mêmes cellules', wb['DEPOUILLEMENT']['I2'].value == dep[1][8] and wb['DEPOUILLEMENT']['A1'].value == 'SEQUENCE' and wb['APP_ORIGINE'].sheet_state == 'hidden')
        ws = wb['DEPOUILLEMENT']; rowOf = {str(ws.cell(r, 1).value).strip(): r for r in range(2, ws.max_row + 1) if ws.cell(r, 1).value}
        ws.cell(rowOf['202'], H.index('ACCESSOIRES') + 1).value = 'Thermos rouge.'
        ws.cell(rowOf['202'], H.index('DATE TOURNAGE') + 1).value = '01/01/2027'
        ws.cell(1, H.index('NOTES') + 1).value = 'NOTES PERSO'
        ws.delete_rows(rowOf['311 BIS'])
        ws.insert_rows(rowOf['203'] + 1); ws.cell(rowOf['203'] + 1, 1).value = '203 A'; ws.cell(rowOf['203'] + 1, H.index('DECOR') + 1).value = 'COMMISSARIAT'
        xp2 = tmp / 'dep-modifie.xlsx'; wb.save(xp2)
        dep[S.ligne('204')][H.index('ACCESSOIRES')] = 'Changé dans le Sheet après le téléchargement.'
        await pg.set_input_files('#xlFile', str(xp2))
        ok = await wait_text(pg, '#xlImp', r'(?i)3 changements')
        t = await pg.inner_text('#xlImp')
        check('4b · réimport : comparé à la version téléchargée (pas au Sheet actuel) : 1 cellule, 1 ajout, 1 suppression', ok and 'Thermos rouge.' in t and '203 A' in t and '311 BIS' in t and 'Changé dans le Sheet' not in t, t[:800])
        check('4b · réimport : colonne renommée et date de tournage ignorées, avec message', 'NOTES PERSO' in t and 'inconnue' in t.lower() and 'vient des fds' in t.lower(), t[:900])
        check('4b · réimport : rien envoyé avant le bouton', 'importer' not in S.calls and await pg.locator('#xlList input[type=checkbox]:checked').count() == 3)
        check('retours 4 · Excel : plus de motif ni de phrase sur la date de tournage et le réimport', await pg.locator('#xlMotif').count() == 0 and 'un seul envoi' not in (await pg.inner_text('#main')).lower())
        await notoast(pg); await pg.click('#xlSend')
        ok = await wait_text(pg, '#xlOk', r'(?i)3 changements envoyés en propositions')
        check('4b · réimport (admin) : 3 propositions, une seule envoi, rien écrit dans le Sheet', ok and S.calls.count('importer') == 1 and len(S.soum) == 3 and cel('202', 'ACCESSOIRES') == 'Thermos.' and S.ligne('311 BIS') > 0, S.soum[:1])
        await pg.goto(base + '#propositions'); ok = await wait_text(pg, '#pAtt', r'(?i)Import de fichier')
        t = await pg.inner_text('#pAtt')
        check('4b · Propositions : import regroupé, « Tout valider », « Tout refuser », l’avant et l’après à la suite', ok and await pg.locator('.pimport [data-act=webPLot]').count() == 2 and any('Thermos.' in x and 'Thermos rouge.' in x for x in await pg.locator('.pimport .pcard').all_inner_texts()), t[:500])
        b1 = '.pimport [data-act=webPLot][data-decision=valider]'
        await pg.click(b1); await pg.wait_for_timeout(100)
        check('4b · Tout valider : demande confirmation', 'confirmer' in (await pg.text_content(b1)).lower() and S.calls.count('deciderLot') == 0)
        await pg.click(b1)
        ok = await wait_text(pg, '#pLotMsg', r'(?i)3 validées')
        check('4b · Tout valider : les 3 écrites dans le Sheet (cellule, ajout après 203, suppression)', ok and cel('202', 'ACCESSOIRES') == 'Thermos rouge.' and S.ligne('203 A') == S.ligne('203') + 1 and S.ligne('311 BIS') < 0 and cel('202', 'DATE TOURNAGE') != '01/01/2027')
        # annuler une fiche décor depuis le journal
        S.handle(json.dumps({'action': 'ficheDecor', 'idToken': jwt('lect@test.fr'), 'decor': 'GARAGE', 'lieu': 'LYON', 'champs': {'parking': 'Rue'}}))
        await pg.goto(base + '#journal'); await wait_text(pg, '#jList', r'fiche décor')
        sel = '.jrow[data-j="%d"]' % S.jrnl[-1]['n']
        await pg.click(sel + ' [data-act=webJAnnuler]'); await pg.click(sel + ' [data-act=webJAnnuler]')
        ok = await wait_text(pg, '#jMsg', r'Annulé')
        check('4b · journal : un champ de fiche décor annulé par l’admin', ok and S.tabs['DECORS'][1][5] == 'Cour', S.tabs['DECORS'][1])
        # réponses de Corentin : séquence ajoutée et informations du projet annulables depuis le journal
        S.handle(json.dumps({'action': 'proposer', 'idToken': jwt('admin@test.fr'), 'type': 'ajout', 'seqColonne': 'SEQUENCE', 'apres': '4 B', 'valeurs': {'SEQUENCE': '4 C', 'DECOR': 'GARAGE'}}))
        await pg.goto(base + '#projet'); await pg.click('[data-act=webReload]'); await wait_text(pg, '#projSub', r'15 séquences')   # 311 BIS reste affichée : elle est dans le scénario
        await pg.goto(base + '#journal'); await pg.click('[data-act=webJList]'); await wait_text(pg, '#jList', r'séquence ajoutée')
        sel = '.jrow[data-j="%d"]' % S.jrnl[-1]['n']
        await pg.click(sel + ' [data-act=webJAnnuler]'); await pg.click(sel + ' [data-act=webJAnnuler]')
        ok = await wait_text(pg, '#jMsg', r'séquence 4 C est retirée du dépouillement')
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(400)
        n4c = await pg.locator('table.dep tr[data-h] td.first', has_text=re.compile(r'^\s*4 C\s*$')).count()
        check('4b · journal : une séquence ajoutée est retirée par l’annulation (Sheet et tableau de l’app)', ok and S.ligne('4 C') < 0 and n4c == 0 and '4 C' not in [r[0] for r in await pg.evaluate('window.__web.payload.dep.valeurs')], (ok, n4c))
        await pg.goto(base + '#journal'); await pg.wait_for_timeout(200)
        par = S.tabs['PARAMETRES']; lt = next(i for i, l in enumerate(par) if l[0] == 'TITRE'); t0 = par[lt][1]; par[lt][1] = 'Titre changé'
        S.jr(email='admin@test.fr', action='informations du projet', onglet='PARAMETRES', ligne=str(lt + 1), colonne='TITRE', avant=t0, apres='Titre changé', soumission='', propose='', seq='')
        await pg.click('[data-act=webJList]'); await wait_text(pg, '#jList', r'Titre changé')
        sel = '.jrow[data-j="%d"]' % S.jrnl[-1]['n']
        await pg.click(sel + ' [data-act=webJAnnuler]'); await pg.click(sel + ' [data-act=webJAnnuler]')
        ok = await wait_text(pg, '#jMsg', r'informations du projet reprennent')
        check('4b · journal : informations du projet annulées (titre remis)', ok and par[lt][1] == t0)
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
        check('v14 · Projet : plus d’entrée Excel (rangé sous Dépouillement)', await pg.locator('a.pjlien[href="#excel"]').count() == 0)
        check('4b · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # contributeur : crayon = demande
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'contrib@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1200)
        await pg.evaluate("h => { location.hash = 'sequences'; }", ''); await pg.wait_for_timeout(300)
        await pg.set_viewport_size({'width': 1280, 'height': 900}); await pg.wait_for_timeout(200)
        await pg.click('#crOpen'); await pg.wait_for_timeout(150)
        await pg.fill('#crSeq', '203'); await pg.dispatch_event('#crSeq', 'change'); await pg.wait_for_timeout(150)
        check('4b · crayon (contributeur) : « Demander une modification »', 'demander une modification' in (await pg.inner_text('.wmodal')).lower())
        await pg.select_option('#crCol', label='NOTES'); await pg.fill('#crTexte', 'Bureau en désordre.'); await notoast(pg); await pg.click('#crSend')
        ok = await wait_text(pg, '#webToast', r'Demande envoyée')
        check('4b · crayon (contributeur) : proposition en attente, rien écrit', ok and S.soum[-1]['colonne'] == 'NOTES' and S.soum[-1]['statut'] == 'en attente' and not S.soum[-1].get('motif') and cel('203', 'NOTES') == '')
        await pg.goto(base + '#projet'); ok = await wait_text(pg, '#emPanel', r'Récap')
        check('4b · Mes e-mails : défauts contributeur (v25 : récap à 7 h, « Ce qui me concerne »)', ok and await pg.input_value('#emHeure') == '7' and await pg.input_value('#emAlertes') == 'concerne' and await pg.locator('#emAutres').count() == 0)
        check('4b · contributeur : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # ---------- version 14 ----------
        def xlsx(lignes, nom, feuille='Feuil1'):
            wbx = openpyxl.Workbook(); wsx = wbx.active; wsx.title = feuille
            for r in lignes: wsx.append(r)
            x = tmp / nom; wbx.save(x); return x
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1200)
        # barre fixe en haut (ordinateur) : recherche, épisode et Drive, la même dans tous les onglets (v19) ; Écrans, Excel et crayon à côté du titre
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        BARRE = "[...document.querySelectorAll('header.top .searchbar .searchbox, header.top .searchbar select, header.top .searchbar .btn')].map(e => { const b = e.getBoundingClientRect(); return [e.id || e.className, Math.round(b.left), Math.round(b.width)]; })"
        barres = {}
        for v in ('sequences', 'decors', 'questions', 'fds', 'projet'):
            await pg.goto(base + '#' + v); await pg.wait_for_timeout(200); barres[v] = await pg.evaluate(BARRE)
        check('v19 · barre du haut : recherche, épisode et Drive, à la même place dans tous les onglets', [x[0] for x in barres['sequences']] == ['searchbox', 'epSel', 'driveBtn'] and all(x == barres['sequences'] for x in barres.values()), barres)
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        BTN = "['#main .vtfixe h1', '#fEcr', '#xlLien', '#crOpen', 'table.dep th'].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.bottom)]; })"
        l = await pg.evaluate(BTN)
        check('v19 · Écrans et animations, Excel et Modifier à côté du titre « Dépouillement »', l[0][0] < l[1][0] < l[2][0] < l[3][0] and all(x[1] < l[0][2] and x[2] > l[0][1] for x in l[1:4]) and not await pg.locator('.view-title [data-act=sheet]').is_visible(), l)
        cr = await pg.evaluate("(() => { const s = getComputedStyle(document.getElementById('crOpen')); return [s.backgroundColor, s.color]; })()")
        check('v17 · crayon : carré bleu, comme les autres boutons Modifier', cr == ['rgb(31, 79, 216)', 'rgb(255, 255, 255)'], cr)
        await pg.evaluate("document.querySelector('.tablewrap.big').scrollTop = 5000; window.scrollTo(0, 5000)"); await pg.wait_for_timeout(200)
        bas = await pg.evaluate(BTN), await pg.evaluate("[document.querySelector('.tablewrap.big').scrollTop, window.scrollY, document.documentElement.scrollHeight - innerHeight]")
        check('v19 · en bas du tableau : boutons, titre et titres de colonnes toujours en vue, la page ne défile pas', bas[0] == l and bas[1][0] > 60 and bas[1][1:] == [0, 0], bas)
        await pg.set_viewport_size({'width': 1280, 'height': 460}); await pg.evaluate('window.scrollTo(0, 5000)'); await pg.wait_for_timeout(200)
        haut = await pg.evaluate("[window.scrollY, document.querySelector('header.top').getBoundingClientRect().bottom]"); bas = await pg.evaluate(BTN)
        check('v19 · fenêtre basse : la page défile, le titre et ses boutons restent sous la barre du haut', haut[0] > 60 and all(haut[1] <= x[1] < haut[1] + 60 for x in bas[:4]), (haut, bas))
        await pg.set_viewport_size({'width': 1280, 'height': 900})
        await pg.goto(base + '#decors'); await pg.wait_for_timeout(250)
        await pg.click('#driveBtn'); await pg.wait_for_timeout(150)
        lk = await pg.evaluate("[...document.querySelectorAll('#driveMenu a')].map(a => [a.textContent.replace('↗', '').trim(), a.getAttribute('href'), a.target])")
        check('v14 · Drive ▾ : dossier du projet puis ses dossiers racine, ouverts dans Drive', [x[0] for x in lk] == ['TEST projet', 'DECORS', 'FDS', 'SCENARIOS'] and lk[1][1] == 'https://drive.test/f/DECORS' and all(x[2] == '_blank' for x in lk), lk)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
        check('v14 · Drive ▾ : se referme (Échap)', await pg.locator('#driveMenu').count() == 0)
        # Excel rangé sous Dépouillement
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200)
        check('v14 · Projet : plus de lien Excel', await pg.locator('#webXlLink').count() == 0)
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(200); await pg.click('#xlLien'); await pg.wait_for_timeout(250)
        check('v14 · Excel ouvert depuis Dépouillement (onglet Dépouillement allumé)', pg.url.endswith('#excel') and await pg.locator('nav.tabs a[data-v=sequences][aria-current=page]').count() == 1 and await pg.locator('#xlFile').count() == 1)
        # Mes e-mails : heure du récap et décors suivis
        await pg.goto(base + '#projet'); await wait_text(pg, '#emPanel', r'Récap quotidien')
        await pg.select_option('#emHeure', '7'); await pg.wait_for_timeout(100)
        await pg.click('#emDecors summary'); await pg.wait_for_timeout(100)
        decs = await pg.evaluate("[...document.querySelectorAll('[data-emdec]')].map(x => x.dataset.emdec)")
        check('v14 · Mes e-mails : décors de la colonne DÉCOR à cocher', 'GARAGE' in decs and 'COMMISSARIAT' in decs, decs)
        await pg.check('[data-emdec="GARAGE"]'); await pg.wait_for_timeout(100); await pg.click('#emSave')
        ok = await wait_text(pg, '#emOk', r'enregistrés')
        check('v14 · Mes e-mails : heure du récap (7 h) et décors suivis enregistrés', ok and S.prefs['admin@test.fr']['heure'] == 7 and S.prefs['admin@test.fr']['decors'] == ['GARAGE'] and await pg.input_value('#emHeure') == '7', S.prefs.get('admin@test.fr'))
        # import d'un tableau de l'ordinateur : correspondance manuelle, aperçu, garder / remplacer, ajouter / ignorer
        av202 = cel('202', 'ACCESSOIRES'); dec203 = cel('203', 'DECOR')
        f1 = xlsx([['Tableau de Sam'], ['N° SEQ', 'ACCESSOIRES', 'COMMENTAIRE PERSO', 'DECOR'], ['202', 'Thermos bleu.', 'à voir', ''], ['203', '', '', dec203], ['203 Z', 'Lampe.', '', 'GARAGE'], ['', 'ligne sans numéro', '', '']], 'tableau-sam.xlsx')
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(200)
        S.calls.clear(); await pg.set_input_files('#xlFile', str(f1)); await pg.wait_for_selector('#impMap', timeout=8000)
        check('v14 · import : rien n’est envoyé au script avant l’aperçu', 'importerTableau' not in S.calls and 'importer' not in S.calls)
        await pg.select_option('#impTitres', '1'); await pg.wait_for_timeout(150)
        t = (await pg.inner_text('#impMap')).lower()
        check('v14 · colonnes absentes du dépouillement signalées (N° SEQ, COMMENTAIRE PERSO)', t.count('absente du dépouillement') == 2, t)
        v = await pg.evaluate("[...document.querySelectorAll('#impMap select')].map(s => s.value)")
        check('v14 · correspondance : seul le même titre est pré-rempli, rien n’est deviné', v == ['', 'ACCESSOIRES', '', 'DECOR'], v)
        await pg.click('#impApercu'); await pg.wait_for_timeout(150)
        check('v14 · aperçu refusé sans colonne des numéros de séquence', 'numéros de séquence' in await pg.inner_text('#impErr'))
        await pg.select_option('#impMap tr[data-icol="0"] select', 'SEQUENCE'); await pg.click('#impApercu'); await pg.wait_for_selector('#impApercuBox')
        t = await pg.inner_text('#impApercuBox')
        check('v14 · aperçu : 1 case différente, 1 séquence nouvelle, case identique et case vide comptées', re.search(r'1\s*case différente', t) and re.search(r'1\s*séquence absente', t) and re.search(r'1\s*case identique', t) and 'Thermos bleu.' in t and '203 Z' in t, t[:700])
        check('v14 · aperçu : colonnes du dépouillement absentes du tableau et colonne non reprise signalées', 'NOTES' in await pg.inner_text('#impAbsentes') and 'COMMENTAIRE PERSO' in await pg.inner_text('#impNonRep'))
        check('v14 · jamais d’écrasement par défaut : « Garder l’actuel » coché', await pg.is_checked('input[data-impch="0"][value=garder]') and 'importer : 0 remplacement, 1 ajout' in (await pg.inner_text('#impGo')).lower(), await pg.inner_text('#impGo'))
        await pg.check('input[data-impch="0"][value=remplacer]'); await pg.wait_for_timeout(100)
        check('v14 · le bouton compte les choix', 'importer : 1 remplacement, 1 ajout' in (await pg.inner_text('#impGo')).lower())
        await notoast(pg); await pg.click('#impGo'); ok = await wait_text(pg, '#impRes', r'(?i)2 écritures')
        check('v14 · import écrit : case remplacée, séquence ajoutée à la place de son numéro (après 203 A), case vide sans effet', ok and cel('202', 'ACCESSOIRES') == 'Thermos bleu.' and S.ligne('203 Z') == S.ligne('203 A') + 1 and cel('203', 'DECOR') == dec203 and cel('203 Z', 'ACCESSOIRES') == 'Lampe.', (cel('202', 'ACCESSOIRES'), S.ligne('203 Z'), S.ligne('203 A')))
        imp1 = S.imports[-1]
        check('v14 · import : correspondance mémorisée pour le membre (admin par défaut), sans la colonne que le dépouillement n’a pas (v19)', S.corr.get('admin@test.fr') == {'N° SEQ': 'SEQUENCE', 'ACCESSOIRES': 'ACCESSOIRES', 'DECOR': 'DECOR'}, S.corr)
        check('v14 · import : chaque écriture notée au journal avec le numéro de l’import', len([e for e in S.jrnl if e.get('import')]) == 2)
        await pg.click('#impUndo'); await pg.wait_for_timeout(100)
        check('v14 · Annuler cet import : demande confirmation', 'confirmer' in (await pg.inner_text('#impUndo')).lower() and S.ligne('203 Z') > 0)
        await pg.click('#impUndo'); ok = await wait_text(pg, '#impOk', r'annulé')
        check('v14 · import annulé en un clic : case et séquence remises', ok and cel('202', 'ACCESSOIRES') == av202 and S.ligne('203 Z') < 0, (cel('202', 'ACCESSOIRES'), av202))
        # deuxième import du même membre : correspondance reprise
        await pg.goto(base + '#projet'); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(800)
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(300)
        await pg.set_input_files('#xlFile', str(f1)); await pg.wait_for_selector('#impMap', timeout=8000)
        await pg.select_option('#impTitres', '1'); await pg.wait_for_timeout(150)
        v = await pg.evaluate("[...document.querySelectorAll('#impMap select')].map(s => s.value)")
        check('v14 · 2e tableau du même membre : correspondance mémorisée reprise', v == ['SEQUENCE', 'ACCESSOIRES', '', 'DECOR'] and 'mémorisée' in await pg.inner_text('#impMap'), v)
        await pg.click('#impApercu'); await pg.wait_for_selector('#impApercuBox')
        await pg.click('[data-act=webImpTout][data-v=remplacer]'); await pg.click('[data-act=webImpTout][data-v=ignorer]'); await pg.wait_for_timeout(100)
        await notoast(pg); await pg.click('#impGo'); ok = await wait_text(pg, '#impRes', r'(?i)1 écriture')
        check('v14 · « Tout remplacer » et « Tout ignorer » : 1 case écrite, aucune séquence ajoutée', ok and cel('202', 'ACCESSOIRES') == 'Thermos bleu.' and S.ligne('203 Z') < 0)
        # Historique : l'import s'annule en un clic
        await pg.goto(base + '#journal'); await wait_text(pg, '#jImports', r'Import')
        sel = '#jImports [data-act=webJImport]'
        await pg.click(sel); await pg.wait_for_timeout(100); await pg.click(sel)
        ok = await wait_text(pg, '#jMsg', r'annulé')
        check('v14 · Historique : « Annuler l’import » remet tout', ok and cel('202', 'ACCESSOIRES') == av202)
        # fichier Excel lu depuis Drive (lien collé)
        S.fichiersDrive['XLSXxxxxxxxxxxxxxxxxxxxxx'] = {'type': 'fichier', 'nom': 'tableau-drive.xlsx', 'bytes': f1.read_bytes()}
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(200)
        await pg.fill('#impLien', 'pas un lien'); await pg.click('#impDriveBtn'); await wait_text(pg, '#impErr', r'lien')
        check('v14 · Drive : lien invalide refusé avec message', 'Colle le lien' in await pg.inner_text('#impErr'))
        await pg.fill('#impLien', 'https://drive.google.com/file/d/XLSXxxxxxxxxxxxxxxxxxxxxx/view'); await pg.click('#impDriveBtn'); await pg.wait_for_selector('#impMap', timeout=8000)
        check('v14 · Drive : fichier Excel lu par le script puis dans l’app', 'tableau-drive.xlsx' in (await pg.inner_text('#xlImp')).lower())
        await pg.click('[data-act=webImpReset]')
        check('v14 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # contributeur : un Google Sheet du Drive envoyé tel quel ; l'administrateur prépare l'import depuis Propositions
        S.fichiersDrive['SHEETxxxxxxxxxxxxxxxxxxxx'] = {'type': 'sheet', 'nom': 'Besoins accessoires', 'onglets': {'Ép. 2': [['SEQ', 'ACCESSOIRES'], ['201', 'Cric rouge.'], ['999', 'Valise.']], 'Brouillon': [['x']]}}
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'contrib@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1200)
        # téléphone : barre d'onglets en verre et bouton Drive rond
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        g = await pg.evaluate("""(() => { const n = document.querySelector('nav.tabs'), s = getComputedStyle(n), r = n.getBoundingClientRect();
          const a = [...n.querySelectorAll('a')].filter(x => x.offsetParent), on = a.find(x => x.getAttribute('aria-current') === 'page'), off = a.find(x => x !== on);
          return { rayon: parseFloat(s.borderTopLeftRadius), bas: innerHeight - r.bottom, gauche: r.left, verre: (s.backdropFilter || s.webkitBackdropFilter || ''), actif: on.getBoundingClientRect().width, autre: off.getBoundingClientRect().width, police: parseFloat(getComputedStyle(off).fontSize), nom: on.innerText.trim(), noms: a.map(x => x.innerText.trim().toLowerCase()), haut: Math.min(...a.map(x => x.getBoundingClientRect().height)) }; })()""")
        check('v14 · téléphone : barre d’onglets en pilule flottante en verre', g['rayon'] >= 28 and g['bas'] >= 10 and g['gauche'] >= 10 and 'blur' in g['verre'], g)
        check('v18 · téléphone : un nom sous chaque icône, cinq onglets de même largeur, 44 px au moins', g['noms'] == ['tableau', 'décors', 'questions', 'tournage', 'projet'] and abs(g['actif'] - g['autre']) < 1 and g['police'] >= 12.5 and g['haut'] >= 44 and g['nom'].lower() == 'tableau', g)
        d = await pg.evaluate("(() => { const b = document.getElementById('driveBtn'); const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), getComputedStyle(b).borderRadius]; })()")
        check('v14 · téléphone : bouton Drive rond à droite de la recherche', d[0] == 44 and d[1] == 44 and d[2] == '50%', d)
        await pg.click('#driveBtn'); await pg.wait_for_timeout(200)
        m = await pg.evaluate("(() => { const r = document.getElementById('driveMenu').getBoundingClientRect(); return [getComputedStyle(document.getElementById('driveMenu')).position, Math.round(innerHeight - r.bottom), document.querySelector('nav.tabs').offsetParent === null]; })()")
        check('v14 · téléphone : dossiers Drive dans un volet en bas, barre d’onglets masquée', m[0] == 'fixed' and m[1] < 30 and m[2], m)
        await pg.click('.drivebg', position={'x': 20, 'y': 20}); await pg.wait_for_timeout(150)
        check('v14 · téléphone : volet Drive refermé', await pg.locator('#driveMenu').count() == 0)
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(250)
        await pg.fill('#impLien', 'https://docs.google.com/spreadsheets/d/SHEETxxxxxxxxxxxxxxxxxxxx/edit#gid=0'); await pg.click('#impDriveBtn'); await pg.wait_for_selector('#impEnvoyer', timeout=8000)
        check('v14 · contributeur : Google Sheet lu (onglets au choix), pas de correspondance à faire', await pg.locator('#impOnglet option').count() == 2 and await pg.locator('#impMap').count() == 0 and 'Cric rouge.' in await pg.inner_text('#xlImp'))
        ow = await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
        check('v14 · écran d’import sur téléphone : pas de défilement horizontal', ow)
        await notoast(pg); await pg.click('#impEnvoyer'); ok = await wait_text(pg, '#impOk', r'envoyé')
        check('v14 · contributeur : tableau envoyé tel quel, proposition « tableau à importer », rien écrit', ok and S.soum[-1]['type'] == 'tableau à importer' and S.soum[-1]['statut'] == 'en attente' and cel('201', 'ACCESSOIRES') != 'Cric rouge.')
        pid = S.soum[-1]['id']
        check('v14 · contributeur : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1000)
        await pg.goto(base + '#propositions'); await wait_text(pg, '#pAtt', r'Tableau à importer')
        c = '.pcard[data-pid="%s"]' % pid
        check('v14 · Propositions : carte « Tableau à importer » avec « Préparer l’import », sans « Valider »', await pg.locator(c + ' [data-act=webPTableau]').count() == 1 and await pg.locator(c + ' [data-act=webPValider]').count() == 0 and 'Besoins accessoires' in await pg.inner_text(c))
        await pg.click(c + ' [data-act=webPTableau]'); await pg.wait_for_selector('#impMap', timeout=8000)
        check('v14 · Préparer l’import : écran Excel, tableau du contributeur', pg.url.endswith('#excel') and 'contrib@test.fr' in await pg.inner_text('#xlImp'))
        await pg.select_option('#impMap tr[data-icol="0"] select', 'SEQUENCE'); await pg.click('#impApercu'); await pg.wait_for_selector('#impApercuBox')
        await pg.check('input[data-impch="0"][value=remplacer]'); await notoast(pg); await pg.click('#impGo'); ok = await wait_text(pg, '#impRes', r'(?i)2 écritures')
        check('v14 · tableau du contributeur importé : proposition validée, correspondance gardée pour ce membre', ok and cel('201', 'ACCESSOIRES') == 'Cric rouge.' and S.ligne('999') > 0 and S.trouve(pid)['statut'] == 'validée' and S.corr.get('contrib@test.fr', {}).get('SEQ') == 'SEQUENCE', (S.trouve(pid)['statut'], S.corr))
        await pg.click('#impUndo'); await pg.click('#impUndo'); ok = await wait_text(pg, '#impOk', r'annulé')
        check('v14 · tableau du contributeur : import annulé', ok and S.ligne('999') < 0 and cel('201', 'ACCESSOIRES') != 'Cric rouge.')
        check('v14 · admin (2) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        del S.users['contrib@test.fr']

        # ---------- version 15 : épisode lu dans le nom du PDF, numéros d'un PDF qui repart à 1, épisode d'un tableau ----------
        S.pdfs.append({'id': 'PDF7xxxxxxxxxxxxxxxxxxxx', 'nom': 'BRI-EPISODE7.pdf', 'maj': 1733300000099, 'path': FIX / 'ep1.pdf'})
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1500)
        noms = await pg.evaluate("['BRI-EPISODE7.pdf', 'BRI 03 EP 2 v3.pdf', 'Ep.08_final.pdf', 'ÉPISODE 1.pdf', 'TEST episode 3.pdf', 'Dépouillement.pdf', 'BRI saison 3.pdf'].map(n => window.__web.epDuNom(n))")
        check('v15 · épisode lu dans le nom du PDF (EPISODE7, EP 2, Ep.08, ÉPISODE 1), rien sans numéro d’épisode', noms == [7, 2, 8, 1, 3, 0, 0], noms)
        dec = await pg.evaluate("['1', '12 A', '75', '701', 'L3'].map(x => window.__web.decaler(x, 7))")
        check('v15 · règle des centaines pour l’ép. 7 : 1 → 701, 12 A → 712 A, 701 et sans numéro inchangés', dec == ['701', '712 A', '775', '701', 'L3'], dec)
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200); await technique(pg); ok = await wait_text(pg, '#main', r'BRI-EPISODE7[\s\S]*du PDF = séquences 701')
        t = await pg.inner_text('#main')
        check('v15 · Projet › Scénarios : PDF de l’ép. 7 numéroté à partir de 1 relié aux séquences 701…, épisode lu dans le nom', ok and re.search(r'Numéros 1 à \d+ du PDF = séquences 701 à 7\d\d', t.replace('\u202f', ' ')) and 'Épisode lu dans le nom du fichier' in t and 'Ignoré' not in t, t[t.find('Scénarios'):][:900])
        sub = await sous_titre(pg)
        check('v15 · ép. 1 et ép. 7 comptés séparément (4 épisodes)', re.search(r'4\s*épisodes', sub) is not None, sub)
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(400)
        n701 = await pg.locator('table.dep tr[data-h] td.first', has_text=re.compile(r'^\s*701\s*$')).count()
        check('v15 · séquence 701 (séq. 1 du PDF de l’ép. 7) affichée', n701 == 1, n701)
        # import : tableau d'un épisode numéroté à partir de 1
        x15 = xlsx([['SEQUENCE', 'NOTES'], ['1', 'Note de l’ép. 2.']], 'ep2.xlsx')
        await pg.goto(base + '#excel'); await pg.wait_for_selector('#xlFile', state='attached')
        await pg.set_input_files('#xlFile', str(x15)); await pg.wait_for_selector('#impMap', timeout=8000)
        check('v15 · import : choix « Numéros du tableau » (tels quels par défaut)', await pg.locator('#impEp').count() == 1 and await pg.eval_on_selector('#impEp', 'e => e.value') == '0')
        await pg.select_option('#impEp', '2'); await pg.wait_for_timeout(150)
        await pg.click('#impApercu'); await pg.wait_for_selector('#impApercuBox')
        t = await pg.inner_text('#impApercuBox')
        check('v15 · import ép. 2 : la ligne « 1 » du tableau est comparée à la séquence 201', '201' in t and 'Note de l’ép. 2.' in t and re.search(r'1\s*case différente', t) and not re.search(r'[1-9]\d*\s*séquences? absentes?', t), t[:600])
        check('v15 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        S.pdfs.pop()

        # ---------- version 16 : passage du scénario → case du tableau ----------
        SELJS = """n => { const box = document.querySelector('#main .scriptpanel .script'); if (!box) return null;
            const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let t;
            while ((t = w.nextNode())) { if (!t.parentElement.closest('.slugline') && t.data.trim().length > n + 2) break; }
            if (!t) return null; const i = t.data.search(/\\S/); const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + n);
            const g = getSelection(); g.removeAllRanges(); g.addRange(r); const b = r.getBoundingClientRect();
            return { texte: g.toString(), x: b.left + Math.min(b.width / 2, 20), y: b.top + b.height / 2 }; }"""
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1200)
        h16 = await pg.evaluate("(window.__web.app.seqs().find(s => s.scene && s.cells && /^20/.test(s.label)) || {}).hash")
        lab16 = await pg.evaluate("h => window.__web.app.seqs().find(s => s.hash === h).label", h16)
        await pg.goto(base + '#' + h16); await pg.wait_for_selector('#main .scriptpanel .script')
        await pg.mouse.click(5, 5, button='right'); await pg.wait_for_timeout(100)
        check('v16 · clic droit sans sélection : menu du navigateur (pas le nôtre)', await pg.locator('#selMenu').count() == 0)
        sl = await pg.evaluate(SELJS, 18)
        await pg.mouse.click(sl['x'], sl['y'], button='right'); await pg.wait_for_selector('#selMenu', timeout=3000)
        items = await pg.eval_on_selector_all('#selMenu [data-selcol]', 'l => l.map(b => b.dataset.selcol ? b.firstChild.textContent : "")')
        check('v16 · clic droit sur une sélection du scénario : menu des colonnes, aperçu du texte', 'NOTES' in items and 'ACCESSOIRES' in items and 'DATE TOURNAGE' not in items and sl['texte'].strip()[:10] in await pg.inner_text('#selMenu .selprev'), (items, sl))
        avant16 = S.tabs['DEPOUILLEMENT'][S.ligne(lab16)][S.tabs['DEPOUILLEMENT'][0].index('ACCESSOIRES')]
        await notoast(pg); await pg.click('#selMenu [data-selcol]:text-is("ACCESSOIRES")'); ok = await wait_text(pg, '#webToast', r'Ajouté à ACCESSOIRES')
        apres16 = S.tabs['DEPOUILLEMENT'][S.ligne(lab16)][S.tabs['DEPOUILLEMENT'][0].index('ACCESSOIRES')]
        attendu = (avant16.strip() + '\n' if avant16.strip() else '') + sl['texte'].strip()
        check('v16 · admin : texte ajouté à la suite de la case, sur une nouvelle ligne, écrit tout de suite', ok and apres16 == attendu and await pg.locator('#selMenu').count() == 0, (avant16, apres16))
        check('v16 · admin : noté au journal', S.jrnl and S.jrnl[-1].get('apres') == attendu if S.jrnl and 'apres' in S.jrnl[-1] else True)
        sl = await pg.evaluate(SELJS, 10)
        await pg.mouse.click(sl['x'], sl['y'], button='right'); await pg.wait_for_selector('#selMenu', timeout=3000)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
        check('v16 · Échap referme le menu sans rien écrire', await pg.locator('#selMenu').count() == 0 and S.tabs['DEPOUILLEMENT'][S.ligne(lab16)][S.tabs['DEPOUILLEMENT'][0].index('ACCESSOIRES')] == attendu)
        check('v16 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # contributeur, sur téléphone : bouton « Ajouter au tableau », volet en bas, demande à valider
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'lect@test.fr'); await wait_text(pg, '#projSub', r'séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#' + h16); await pg.wait_for_timeout(300)
        if await pg.locator('[data-act=seqTab][data-val=scn]').count(): await pg.click('[data-act=seqTab][data-val=scn]'); await pg.wait_for_timeout(200)
        await pg.evaluate("() => { window.__web.sel.pointeur = 'touch'; }")
        nS16 = len(S.soum)
        sl = await pg.evaluate(SELJS, 12)
        await pg.wait_for_selector('#selAdd:not([hidden])', timeout=3000)
        check('v16 · téléphone : bouton « Ajouter au tableau » sous la sélection', 'Ajouter au tableau' in await pg.inner_text('#selAdd'))
        await pg.click('#selAdd'); await pg.wait_for_selector('#selMenu.sheet', timeout=3000)
        check('v16 · téléphone : colonnes dans un volet en bas, mention de la validation', 'administrateur' in (await pg.inner_text('#selMenu')).lower())
        await notoast(pg); await pg.click('#selMenu [data-selcol]:text-is("NOTES")'); ok = await wait_text(pg, '#webToast', r'Demande envoyée')
        p16 = S.soum[-1] if len(S.soum) > nS16 else {}
        check('v16 · contributeur : demande à valider, rien écrit dans le dépouillement', ok and p16.get('colonne') == 'NOTES' and p16.get('statut') == 'en attente' and sl['texte'].strip() in p16.get('texte', '') and sl['texte'].strip() not in S.tabs['DEPOUILLEMENT'][S.ligne(lab16)][S.tabs['DEPOUILLEMENT'][0].index('NOTES')], p16)
        check('v16 · contributeur (téléphone) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # ---------- retours du 07/12/2026 ----------
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base + '#projet'); await pg.wait_for_selector('#wlRedir', timeout=8000)
        t = await pg.inner_text('#webLogin')
        check('retours 4 · connexion : un seul bouton (redirection), plus de bouton Google intégré', await pg.locator('#wlRedir').is_visible() and await pg.locator('#webLogin iframe, #webLogin .g_id_signin').count() == 0 and '30 jours' in t)
        await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(600)
        sess = await pg.evaluate("JSON.parse(localStorage.getItem('dep-web:jeton') || '{}')")
        check('retours 4 · laissez-passer de 30 jours gardé sur l’appareil', str(sess.get('t', '')).startswith('S1.') and abs(sess.get('exp', 0) - (time.time() + 30 * 86400)) < 600, sess)
        S.toks.clear()
        pg2 = await ctx.new_page(); await pg2.goto(base + '#chiffres'); ok = await wait_text(pg2, '#projSub', r'\d+ séquences')
        check('retours 4 · nouvelle ouverture : connecté sans repasser par Google (laissez-passer envoyé au script)', ok and await pg2.locator('#webLogin').is_hidden() and S.toks and all(x == 'S1.' for x in S.toks), (ok, await sous_titre(pg2), S.toks[:5]))
        await pg2.close()
        y = await pg.evaluate("[document.getElementById('projTitle'), ...document.querySelectorAll('#hVers .hv')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })")
        h = await pg.evaluate("[...document.querySelectorAll('#hVers .hv')].map(e => e.innerText.replace(/\\s+/g, ' ').trim().toLowerCase())")
        check('v18 · en-tête : titre puis un encadré par document, sur une ligne (ordinateur)', len(y) == 5 and max(y) - min(y) < 6 and [x.split(' v')[0].split(' aucun')[0] for x in h[:3]] == ['scénario', 'pdt', 'dépouillement'] and h[3].startswith('dernière maj'), (y, h))
        check('v18 · en-tête : une version écrite nulle part est « V? », jamais devinée', h[0] == 'scénario v?' and h[1] == 'pdt aucun' and h[2] == 'dépouillement v?', h)
        # encart en bas à droite à la place des bandeaux
        await pg.evaluate("() => window.__web.encartTest && window.__web.encartTest()")
        pos = await pg.evaluate("(() => { const m = document.getElementById('webMsg'); if (!m) return null; const s = getComputedStyle(m); return [m.parentElement === document.body, s.position, s.right !== 'auto', s.bottom !== 'auto']; })()")
        check('retours 4 · messages dans un encart fixe en bas à droite (la page ne saute plus)', pos == [True, 'fixed', True, True], pos)
        # Projet : Rafraîchir, carte Version tout en bas, textes retirés
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('retours 4 · Projet : « Rafraîchir » avec flèche, plus de « Relire »', await pg.locator('#main .rafr svg').count() >= 1 and 'relire' not in t.lower(), t[:200])
        await technique(pg)
        check('retours 4 · Projet : carte Version tout en bas', await pg.evaluate("(() => { const p = [...document.querySelectorAll('#main section')]; return p.length > 1 && p[p.length - 1].id === 'verCard'; })()"))
        await pg.goto(base + '#personnes'); await wait_text(pg, '#main', r'(?i)Liste ·')
        t = (await pg.inner_text('#main')).lower()
        check('retours 4 · Personnes : « Rôles », nouveaux textes, plus de « remarques » ni de phrase sur le propriétaire', 'les trois rôles' not in t and 'rôles' in t and 'remarques' not in t and 'le propriétaire du dépouillement' not in t, [t[max(0, t.find(x) - 150):t.find(x) + 80] for x in ['remarques', 'propriétaire', 'les trois'] if x in t])
        # Propositions et Historique (admin)
        await pg.goto(base + '#propositions'); await wait_text(pg, '#main', r'(?i)À valider')
        t = (await pg.inner_text('#main')).lower()
        check('retours 4 · Propositions : « Rafraîchir », lien Historique, plus de « Décidées récemment »', await pg.locator('#main .rafr').count() >= 1 and await pg.locator('#pHistLink').count() == 1 and 'décidées récemment' not in t)
        check('retours 4 · Propositions : titre rouge', await pg.evaluate("getComputedStyle(document.querySelector('h1.hprop')).color") != await pg.evaluate("getComputedStyle(document.querySelector('#main')).color"))
        await pg.click('#pHistLink'); ok = await wait_text(pg, '#main h1', r'(?i)^\s*Historique')   # le lien de Propositions porte le même mot : c'est le titre qu'on attend
        check('retours 4 · Historique (ex-Journal) atteint depuis Propositions, retour vers Projet (v17)', ok and pg.url.endswith('#journal') and '‹ projet' in (await pg.inner_text('#main .view-title')).lower())
        # Chiffres : plan de tournage replié
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('retours 4 · Chiffres : plan de tournage, jour affiché, jours passés et à venir repliés', await pg.locator('#planJour').count() == 1 and await pg.locator('details#planAvenir:not([open])').count() <= 1 and await pg.locator('details.pjrs[open]').count() == 0 and any(x in t.lower() for x in ['aujourd’hui', 'prochain jour de tournage', 'aucun jour de tournage']), (await pg.locator('#planJour').count(), await pg.locator('details.pjrs[open]').count(), repr(t[-700:])))
        # Écrans, Recherche
        await pg.goto(base + '#ecrans'); await pg.wait_for_timeout(250)
        check('retours 4 · Écrans : plus de mention « Lecture seule… »', 'lecture seule' not in (await pg.inner_text('#main')).lower())
        await pg.goto(base + '#recherche'); await pg.wait_for_timeout(250)
        check('retours 4 · Recherche : plus de texte d’aide', 'tape un numéro' not in (await pg.inner_text('#main')).lower())
        # Décors : région en liste déroulante à côté des lieux, légende en bas ; v19 : deux vues, plus de « Tout déplier »
        await pg.goto(base + '#decors'); await pg.wait_for_timeout(300)
        same = await pg.evaluate("(() => { const a = document.getElementById('decRegSel'), b = document.getElementById('decLieuSel'); if (!a || !b) return null; const t = e => Math.round(e.getBoundingClientRect().top); return Math.abs(t(a) - t(b)) < 12; })()")
        check('retours 4 · Décors : régions et lieux en listes déroulantes, sur la même ligne', same is True, same)
        vues = await pg.locator('[data-act=decMode]').all_inner_texts(); await pg.locator('.drow2 summary').first.click()
        check('Décors sans PDT : « Par lieu scénario » et « Par épisode », chaque décor se déplie un par un', [v.lower() for v in vues] == ['par lieu scénario', 'par épisode'] and await pg.locator('.drow2[open]').count() == 1 and 'tout déplier' not in (await pg.inner_text('#main')).lower(), vues)
        check('retours 4 · Décors : légende en bas de la page', await pg.evaluate("(() => { const m = document.getElementById('main'); const l = m.querySelector('.dlegend'); return !!l && !l.nextElementSibling; })()"))
        # une colonne RÉGION vide compte comme absente
        dep = S.tabs['DEPOUILLEMENT']; ir = dep[0].index('REGION'); sauve = [r[ir] for r in dep]
        for r in dep[1:]: r[ir] = ''
        await pg.goto(base + '#projet'); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(900)
        await pg.goto(base + '#decors'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('retours 4 · Décors : colonne RÉGION vide = absente (ni filtre ni « Région non renseignée »)', await pg.locator('#decRegSel').count() == 0 and 'non renseignée' not in t.lower(), t[:300])
        for r, v in zip(dep, sauve): r[ir] = v
        # Excel : cellules fusionnées reprises
        S.fusions = ['1:%d:2:1' % dep[0].index('DECOR')]
        await pg.goto(base + '#projet'); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(900)
        await pg.goto(base + '#excel'); await pg.wait_for_timeout(200)
        t = (await pg.inner_text('#main')).lower()
        check('retours 4 · Excel : plus de phrase sur la date de tournage ni sur le réimport', 'un seul envoi' not in t and 'date de tournage est ignorée' not in t, [t[max(0, t.find(x) - 150):t.find(x) + 80] for x in ['un seul envoi', 'est ignorée'] if x in t])
        async with pg.expect_download() as dl: await pg.click('#xlDown')
        d = await dl.value; xp = tmp / 'dep-fusions.xlsx'; await d.save_as(str(xp))
        L = chr(ord('A') + dep[0].index('DECOR'))
        wb = openpyxl.load_workbook(xp)
        check('retours 4 · Excel : cellules fusionnées du dépouillement reprises', f'{L}2:{L}3' in [str(m) for m in wb['DEPOUILLEMENT'].merged_cells.ranges], [str(m) for m in wb['DEPOUILLEMENT'].merged_cells.ranges])
        S.fusions = []
        check('retours 4 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        await b.close()
    bad = [r for r in results if not r[0]]
    print(f"\n{len(results) - len(bad)} / {len(results)} tests réussis (app web)")
    sys.exit(1 if bad else 0)

if __name__ == "__main__": asyncio.run(main())
