# Tests de l'app web (jalons 1 à 4) : le Google Sheet est la source ; rôles et écran Personnes ; propositions et validation ;
# mode Modifier, questions, fiches décors, remarques, informations du projet, FDS, app installable.
#   python3 tests/test_web.py        (PW_CHROMIUM=/chemin/chrome si besoin)
# Construit l'app web dans un dossier temporaire, la sert à une adresse simulée (https://app.test/), simule Google
# (bouton de connexion) et le script Apps Script (réponses calculées comme script/Code.gs à partir du Sheet de test
# tests/fixtures/sheet-test.json et des PDF tests/fixtures/ep1-3.pdf). Compare ensuite chaque vue avec l'outil v4
# (hors ligne) alimenté par le .numbers du même jeu de test : les chiffres doivent être identiques.
import asyncio, base64, copy, hashlib, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / 'tests' / 'fixtures'
A = json.load(open(FIX / 'attendu.json', encoding='utf-8'))
V = json.load(open(ROOT / 'version.json', encoding='utf-8'))
SHEET0 = json.load(open(FIX / 'sheet-test.json', encoding='utf-8'))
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
def b64u(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
def jwt(email, exp=None, nonce=None):
    c = {'email': email, 'exp': exp or int(time.time()) + 3600}
    if nonce: c['nonce'] = nonce
    return b64u({'alg': 'RS256'}) + '.' + b64u(c) + '.sig'

# ---------- script Google simulé (mêmes règles que script/Code.gs) ----------
class Script:
    def __init__(self):
        self.tabs = copy.deepcopy(SHEET0['tabs']); self.fonds = dict(SHEET0['fonds'])
        self.users = {'admin@test.fr': 'administrateur', 'lect@test.fr': 'lecteur'}
        self.pdfs = [{'id': f'PDF{e}xxxxxxxxxxxxxxxxxxxx', 'nom': f'TEST episode {e}.pdf', 'maj': 1733300000000 + e, 'path': FIX / f'ep{e}.pdf'} for e in (1, 2, 3)]
        self.cache = {}; self.calls = []; self.delay = 0; self.down = False
        self.noms = {}; self.journal = []; self.proprio = 'admin@test.fr'
        self.soum = []; self.jrnl = []; self.photos = []; self.fds = []; self.fdslu = {}
    def projet(self, connu):
        d = {'sheet': {'nom': 'TEST Jalon 1', 'fuseau': 'Europe/Paris'},
             'dep': {'onglet': 'DEPOUILLEMENT', 'valeurs': self.tabs['DEPOUILLEMENT'], 'fonds': self.fonds},
             'parametres': self.tabs['PARAMETRES'], 'decors': self.tabs['DECORS'], 'questions': self.tabs.get('QUESTIONS', []),
             'scenarios': {'dossier': True, 'nom': 'SCENARIOS', 'fichiers': [{'id': p['id'], 'nom': p['nom'], 'maj': p['maj'], 'taille': 2000,
                'lus': [k for k in self.cache if k.startswith(p['id'] + '-' + str(p['maj']) + '-')]} for p in self.pdfs]}}
        emp = hashlib.md5(json.dumps(d, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        hors = {'attente': self.attente(), 'photos': [{k: v for k, v in ph.items() if k != 'json'} for ph in reversed(self.photos)]}
        if connu == emp: return {'inchange': True, 'empreinte': emp, 'lu': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), **hors}
        d['empreinte'] = emp; d['lu'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()); return {**d, **hors}
    def handle(self, body):
        c = json.loads(body); a = c.get('action'); self.calls.append(a)
        try:
            p = json.loads(base64.urlsafe_b64decode(c['idToken'].split('.')[1] + '==='))
        except Exception:
            return {'ok': False, 'code': 'NON_CONNECTE', 'message': 'Aucun jeton'}
        if p.get('exp', 0) < time.time(): return {'ok': False, 'code': 'JETON_EXPIRE', 'message': 'Connexion expirée'}
        email = p['email']; role = self.users.get(email)
        if not role: return {'ok': False, 'code': 'NON_AUTORISE', 'email': email, 'message': 'non autorisé'}
        base = {'ok': True, 'email': email, 'role': role, 'droits': DROITS[role], 'version': 'jalon2-test', 'dureeScriptMs': 5}
        requis = ACTIONS.get(a)
        if not requis: return {'ok': False, 'code': 'ACTION_INCONNUE', 'message': 'inconnue'}
        if requis not in DROITS[role]: return {'ok': False, 'code': 'REFUSE', 'message': 'Ton rôle (' + role + ') ne permet pas cette action.'}
        if a in ('ajouterPersonne', 'modifierPersonne', 'retirerPersonne'): return self.personne(base, a, c)
        if a == 'personnes': return {**base, **self.liste()}
        if a in J3: return getattr(self, 'j3_' + a)(base, c)
        if a in J4: return getattr(self, 'j4_' + a)(base, c)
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
            if actuel != c.get('avant', '').strip(): return ko('CONFLIT', 'Cette cellule a changé dans le Sheet depuis ta dernière lecture.', actuel=actuel)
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
                return {'ok': False, 'code': 'CONFLIT', 'message': 'La cellule a changé dans le Sheet depuis la proposition. Rien n’a été écrit.', 'actuel': actuel, 'avant': p['avant']}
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
            e = dict(e); e['annulable'] = e['action'] in ('réponse à une question', 'modification directe', 'proposition validée', 'proposition validée avec correction') and str(e['n']) not in annul
            e['annulePar'] = 'admin@test.fr' if str(e['n']) in annul else ''; out.append(e)
        return {'journal': out}
    def j3_journal(self, base, c): return {**base, **self.lj()}
    def j3_annuler(self, base, c):
        e = next(x for x in self.jrnl if x['n'] == c['n'])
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
            if c.get('avant', {}).get(k, '') != actuel[k]: return {'ok': False, 'code': 'CONFLIT', 'message': 'Quelqu’un a modifié cette fiche entre-temps. Voici sa version : refais ta modification si besoin.', 'actuel': actuel}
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
    RES = ['TITRE', 'EPISODES', "NOMBRE D'EPISODES", 'FILIGRANE', 'DOSSIER SCENARIOS', 'DOSSIER FDS', 'LIMITE ENVOIS PAR JOUR', 'ALERTE A CHAQUE PROPOSITION', 'ADRESSE APP']
    def j4_modifierInfos(self, base, c):
        p = self.tabs['PARAMETRES']
        for l in c['lignes']:
            if l['label'].strip().upper() in self.RES: return {'ok': False, 'code': 'INVALIDE', 'message': '« ' + l['label'] + ' » est un réglage : il se change dans l’onglet PARAMETRES du Sheet.'}
        info = [r for r in range(1, len(p)) if p[r][0].strip() and p[r][0].strip().upper() not in self.RES]
        lt = next(r for r in range(1, len(p)) if p[r][0] == 'TITRE')
        av = c['avant']
        if av['titre'] != p[lt][1] or [(l['label'], l['value']) for l in av['lignes']] != [(p[r][0], p[r][1]) for r in info]:
            return {'ok': False, 'code': 'CONFLIT', 'message': 'Les informations ont changé dans le Sheet depuis ton ouverture. Elles sont relues : refais ta modification si besoin.', 'parametres': p}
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
                'lu': f['id'] in self.fdslu} for k, f in enumerate(self.fds)]}
    def j4_listeFds(self, base, c): return {**base, **self.fds_liste()}
    def j4_fdsPdf(self, base, c):
        f = next(x for x in self.fds if x['id'] == c['id']); return {**base, 'base64': base64.b64encode(f['bytes']).decode()}
    def j4_fdsLues(self, base, c): return {**base, 'lues': {x['id']: self.fdslu[x['id']] for x in c['ids'] if x['id'] in self.fdslu}}
    def j4_enregistrerFds(self, base, c): self.fdslu[c['id']] = c['json']; return {**base, 'enregistre': True}
    def j4_deposerFds(self, base, c):
        b = base64.b64decode(c['base64'])
        if not c['nom'].lower().endswith('.pdf') or not b.startswith(b'%PDF'): return {'ok': False, 'code': 'INVALIDE', 'message': 'Seul un PDF peut être déposé.'}
        self.fds.append({'id': 'FDS%dxxxxxxxxxxxxxxxxxxxx' % (len(self.fds) + 1), 'name': c['nom'], 'bytes': b})
        self.jr(email=base['email'], action='FDS déposée', onglet='FDS', ligne='', colonne='', avant='', apres=c['nom'], soumission='', propose='', seq='')
        return {**base, 'fait': 'deposee', **self.fds_liste()}

    def liste(self):
        return {'proprietaire': self.proprio, 'personnes': [{'ligne': i + 2, 'email': e, 'role': r, 'roleEcrit': r, 'nom': self.noms.get(e, ''), 'note': ''} for i, (e, r) in enumerate(self.users.items())]}
    def personne(self, base, a, c):
        e = str(c.get('email', '')).strip().lower(); r = str(c.get('role', '')).strip().lower()
        ko = lambda code, m: {'ok': False, 'code': code, 'message': m}
        if not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', e): return ko('INVALIDE', 'Adresse e-mail invalide.')
        admins = [x for x, y in self.users.items() if y == 'administrateur']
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
DC = DL + ['journal', 'proposerCellule', 'proposerContexte', 'proposerSequence', 'repondreQuestion', 'noteFiche', 'commenter']
DROITS = {'lecteur': DL, 'contributeur': DC, 'administrateur': DC + ['valider', 'colonnes', 'deposerScenario', 'deposerFds', 'personnes', 'projets', 'enregistrerLecture', 'infosProjet']}
J3 = {'proposer': 'proposerCellule', 'retirerProposition': 'proposerCellule', 'propositions': 'journal', 'commenterProposition': 'commenter',
      'journal': 'journal', 'decider': 'valider', 'annuler': 'valider', 'photo': 'consulter', 'prendrePhoto': 'valider'}
J4 = {'proposerLot': 'proposerCellule', 'poserQuestion': 'poserQuestion', 'repondreQuestion': 'repondreQuestion', 'ficheDecor': 'ficheDecor', 'remarque': 'remarque',
      'modifierInfos': 'infosProjet', 'listeFds': 'consulter', 'fdsPdf': 'consulter', 'fdsLues': 'consulter', 'enregistrerFds': 'enregistrerLecture', 'deposerFds': 'deposerFds'}
ACTIONS = {'moi': 'consulter', 'lignes': 'consulter', 'projet': 'consulter', 'scenarioPdf': 'consulter', 'scenarioLu': 'consulter', 'enregistrerLecture': 'enregistrerLecture',
           'personnes': 'personnes', 'ajouterPersonne': 'personnes', 'modifierPersonne': 'personnes', 'retirerPersonne': 'personnes', **J3, **J4}
# boutons réservés aux administrateurs : aucun ne doit être visible pour un contributeur
MODIF_ADMIN = ('[data-act=webPAdd],[data-act=webPSave],[data-act=webPDel],select[data-pemail],#pEmail,#webPersLink,[data-act=webPValider],[data-act=webPForcer],'
               '[data-act=webPRefuser],[data-act=webJAnnuler],[data-act=webJForcer],[data-act=webPhoto],#webAtt:not([hidden]),[data-act=saveProj],[data-act=import],#btnImport,#propQueue,'
               '#infoEdit,[data-act=webInfoEdit],.fdsdep,#fdsFile')
# boutons qui modifient quelque chose (données, personnes, fiches, propositions) : aucun ne doit être visible pour un lecteur
# (jalon 4 : un lecteur complète les fiches décors, envoie des remarques et pose des questions : ces boutons-là lui restent)
MODIF = ('[data-act^=webProp],[data-act=webPCommenter],[data-act=webPRetirer],textarea,#webPropLink,#webJLink,' + MODIF_ADMIN + ',[data-act=webPAdd],[data-act=webPSave],[data-act=webPDel],select[data-pemail],#pEmail,#webPersLink,'
         '[data-act=saveProj],[data-act=addField],[data-act=delField],[data-act=restore],[data-act=import],#btnImport,#modOn,[data-act=webModOn],[data-act=webQRep]')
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

async def login(pg, email):
    await pg.wait_for_selector('#fakeg', timeout=8000)
    await pg.evaluate('j => { window.__next = j; }', jwt(email))
    await pg.click('#fakeg')

async def wait_text(pg, sel, pat, timeout=15000):
    t0 = time.time()
    while time.time() - t0 < timeout / 1000:
        try:
            if re.search(pat, await pg.inner_text(sel)): return True
        except Exception: pass
        await pg.wait_for_timeout(150)
    return False

# texte des vues, pour comparer l'outil v4 et l'app web (mêmes données)
NORM = [(r'Calculés sur (la version (publiée|enregistrée)|le Sheet)', 'Calculés'), (r'\n+', '\n')]
async def view_text(pg, base, h):
    await pg.goto(base + '#' + h); await pg.wait_for_timeout(250)
    t = await pg.evaluate("""() => { const m = document.querySelector('#main').cloneNode(true);
      m.querySelectorAll('.addr,.bfoot,.dfiche,.dinfo,.fields,.meta,.maplinks,.recent,.propbtn,.propzone,.qblock').forEach(x => x.remove()); return m.innerText; }""")
    for a, b in NORM: t = re.sub(a, b, t)
    return t.strip()

async def v4_texts(b, hashes_out):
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
        check('premier lancement : écran de connexion, aucune donnée', 'séquence' not in await pg.inner_text('#projSub') and await pg.locator('#wlRedir').is_visible())
        await login(pg, 'admin@test.fr')
        ok = await wait_text(pg, '#projSub', r'3 épisodes · 13 séquences')
        check('connexion admin : le Sheet est lu (3 épisodes, 13 séquences)', ok, await pg.inner_text('#projSub'))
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
        web = {'sub': await pg.inner_text('#projSub')}
        for v in ['sequences', 'decors', 'chiffres', 'ecrans', 'questions'] + list(hashes.values()):
            web[v] = await view_text(pg, base, v)
        check('en-tête : mêmes chiffres que la v4', '3 épisodes · 13 séquences' in web['sub'] and '3 épisodes · 13 séquences' in v4['sub'], (web['sub'], v4['sub']))
        sub = lambda a, b: (lambda it: all(l in it for l in a))(iter(b))   # a : lignes de b, dans l'ordre, sans en ajouter
        lignes = lambda t: [re.sub(r' · [^·]*\(estimé\)', '', l).strip() for l in t.split('\n') if l.strip()]
        check('vue chiffres : identique à la v4, sans « Compter en pages (estimé) » ni « Personnages (estimé) » (jalon 4)', sub(lignes(web['chiffres']), lignes(v4['chiffres'])) and 'estimé' not in web['chiffres'] and 'estimé' in v4['chiffres'],
              next((l for l in lignes(web['chiffres']) if l not in lignes(v4['chiffres'])), ''))
        check('vue questions : colonnes QUESTIONS du dépouillement reprises telles quelles sous l’onglet QUESTIONS (jalon 4)', sub(lignes(v4['questions'])[1:], lignes(web['questions'])), web['questions'][:300])
        for v in ['sequences', 'decors']:
            check(f'vue {v} : texte identique à la v4', web[v] == v4[v], next((f'{i}: web «{a}» / v4 «{b2}»' for i, (a, b2) in enumerate(zip(web[v].split('\n'), v4[v].split('\n'))) if a != b2), (len(web[v]), len(v4[v]))))
        diff = [h for h in hashes.values() if web[h] != v4[h]]
        check('pages séquence : identiques à la v4 (13)', not diff, diff[:3])
        # v4.1 repris : écarts, estimé
        await pg.goto(base + '#' + hashes['202']); await pg.wait_for_timeout(250)
        check('v4.1 · séq. 202 : EXT · NUIT du dépouillement et alerte d’écart', 'EXT · NUIT' in await pg.inner_text('.sband .bmeta') and await pg.locator('.ecartbox').count() == 1)
        await pg.goto(base + '#' + hashes['2']); await pg.wait_for_timeout(250)
        check('v4.1 · durée et personnages « (estimé) »', '(estimé)' in await pg.inner_text('.sband .bmeta') and 'Personnages (estimé)' in await pg.inner_text('.sband'))
        # couleurs du Sheet
        col = await pg.evaluate("getComputedStyle(document.querySelector('.sband .seqnum')).backgroundColor")
        check('couleurs : numéro de séquence à la couleur de la cellule DECOR du Sheet', col == 'rgb(244, 204, 204)', col)
        await pg.goto(base + '#sequences'); await pg.wait_for_timeout(300)
        yel = await pg.evaluate("""() => { const tr = document.querySelector('tr[data-h="%s"]'); return [...tr.querySelectorAll('td')].some(td => getComputedStyle(td).backgroundColor === 'rgb(255, 255, 0)' && td.textContent.includes('Thermos')); }""" % hashes['202'])
        check('couleurs : cellule ACCESSOIRES surlignée en jaune dans le tableau', yel)
        # fiche décor : onglet DECORS
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250)
        await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('fiche décor GARAGE : adresse lue dans l’onglet DECORS', '1 rue Inventée, 69000 Lyon' in t and 'Porte latérale' in t)
        # Projet
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        t = (await pg.inner_text('#main')).lower()
        check('Projet : connexion, rôle, informations de PARAMETRES', 'admin@test.fr' in t and 'administrateur' in t and 'réalisateur fictif' in t)
        check('Projet : 3 PDF lus, épisode et filigrane', t.count('séquences ·') >= 3 and 'ép. 2' in t and 'filigrane retiré' in t, t[-600:])
        # vues sur téléphone
        await pg.set_viewport_size({'width': 390, 'height': 844})
        for v in ['recherche', 'sequences', 'decors', 'chiffres', 'ecrans', 'plus', 'projet']:
            await pg.goto(base + '#' + v); await pg.wait_for_timeout(200)
            txt = await pg.inner_text('#main')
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
        check('copie de l’appareil affichée tout de suite (script lent)', '13 séquences' in await pg.inner_text('#projSub') and 'Agenda rouge' in await pg.inner_text('#main'))
        check('bandeau « Mise à jour depuis le Sheet… » pendant la lecture', 'Mise à jour' in await pg.inner_text('#webMsg'))
        await pg.wait_for_timeout(3500); S.delay = 0
        check('bandeau effacé après la lecture', await pg.locator('#webMsg').is_hidden())
        n_pdf = S.calls.count('scenarioPdf')
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('rechargement : les PDF ne sont pas relus (copie de l’appareil)', S.calls.count('scenarioPdf') == n_pdf and S.calls.count('scenarioLu') == 0)
        # script injoignable
        S.down = True
        await pg.evaluate("document.querySelector('[data-act=webReload]') || null")
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200); await pg.click('[data-act=webReload]'); await pg.wait_for_timeout(800)
        check('script injoignable : message et copie de l’appareil gardée', 'ne répond pas' in await pg.inner_text('#webMsg') and '13 séquences' in await pg.inner_text('#projSub'))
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
        sub = await pg.inner_text('#projSub')
        check('règle FILM : un seul épisode, plus de filtre d’épisode', 'épisodes' not in sub and '15 séquences' in sub and await pg.locator('#epSel').is_hidden(), sub)
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds'])
        check('app ordinateur et téléphone : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # lecteur sur un autre appareil : les scénarios viennent du CACHE, pas des PDF
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        S.calls.clear()
        await pg.goto(base); await login(pg, 'lect@test.fr')
        await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1500)
        check('lecteur : scénarios relus depuis CACHE, aucun PDF téléchargé', S.calls.count('scenarioLu') == 3 and S.calls.count('scenarioPdf') == 0, S.calls)
        check('lecteur : n’écrit rien sur le Drive', S.calls.count('enregistrerLecture') == 0)
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        check('lecteur : rôle affiché, aucun bouton de modification', 'lecteur' in (await pg.inner_text('#main')).lower() and await pg.locator('#btnImport').is_hidden() and await pg.locator('[data-act=saveProj]').count() == 0)
        # retiré de la liste : copie effacée, accès refusé
        del S.users['lect@test.fr']
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('adresse retirée de UTILISATEURS : refus et message', await pg.locator('#webLogin').is_visible() and 'pas dans la liste' in await pg.inner_text('#wlErr'))
        await pg.reload(); await pg.wait_for_timeout(1200)
        check('adresse retirée : plus rien sur l’appareil après rechargement', 'séquence' not in await pg.inner_text('#projSub') and await pg.locator('#webLogin').is_visible())
        S.users['lect@test.fr'] = 'lecteur'
        check('lecteur : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # ---------- jalon 2 : rôles ----------
        # lecteur et contributeur : aucun bouton de modification, dans aucune vue, sur ordinateur et téléphone
        for email, role in [('lect@test.fr', 'lecteur'), ('contrib@test.fr', 'contributeur')]:
            S.users[email] = role
            ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(base); await login(pg, email); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
            S.calls.clear()
            vues = ['recherche', 'sequences', 'decors', 'chiffres', 'ecrans', 'questions', 'fds', 'projet', 'plus', 'personnes', 'propositions', 'journal', hashes['202'], 'decor-garage']
            sel = MODIF if role == 'lecteur' else MODIF_ADMIN
            trouves = {}
            for w, h in [(1280, 900), (390, 844)]:
                await pg.set_viewport_size({'width': w, 'height': h})
                for v in vues:
                    await pg.goto(base + '#' + v); await pg.wait_for_timeout(150)
                    bm = await boutons_modif(pg, sel)
                    if bm: trouves[f'{w}:{v}'] = bm
            check(f'critère jalon 2 · {role} : aucun bouton {"de modification" if role == "lecteur" else "réservé aux administrateurs"} dans les {len(vues)} vues (ordinateur et téléphone)', not trouves, trouves)
            await pg.goto(base + '#personnes'); await pg.wait_for_timeout(200)
            check(f'{role} : #personnes affiche « Réservé aux administrateurs », sans appel au script', 'réservé aux administrateurs' in (await pg.inner_text('#main')).lower() and 'personnes' not in S.calls)
            await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
            check(f'{role} : pas d’entrée Personnes dans Plus', await pg.locator('a.plusrow[href="#personnes"]').count() == 0)
            await pg.goto(base + '#projet'); await pg.wait_for_timeout(150)
            check(f'{role} : rôle et ce qu’il permet affichés dans Projet', role.capitalize() + ' :' in await pg.inner_text('#webRoleTxt'))
            r = await pg.evaluate("window.__web.peut('personnes')")
            check(f'{role} : droits reçus du script, sans « personnes »', r is False and await pg.evaluate("window.__web.peut('consulter')"))
            check(f'{role} : aucune erreur JavaScript', not errs, errs[:3])
            await ctx.close()
        S.users['lect@test.fr'] = 'lecteur'; del S.users['contrib@test.fr']

        # administrateur : écran Personnes, nommer un 2e administrateur sans ouvrir le Sheet
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
        check('admin (téléphone) : entrée Personnes dans Plus', await pg.locator('a.plusrow[href="#personnes"]').count() == 1)
        await pg.click('a.plusrow[href="#personnes"]')
        ok = await wait_text(pg, '#main', r'(?i)Liste · 2 personnes')
        check('admin : liste lue dans UTILISATEURS (2 personnes, propriétaire signalé)', ok and 'propriétaire du sheet' in (await pg.inner_text('#pList')).lower(), await pg.inner_text('#main'))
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
        await pg.fill('#pEmail', 'admin2@test.fr'); await pg.select_option('#pRole', 'lecteur'); await pg.click('#pAdd'); await pg.wait_for_timeout(400)
        check('doublon : refus du script affiché', 'déjà dans la liste' in await pg.inner_text('#pErr'))
        await pg.fill('#pEmail', ''); await pg.dispatch_event('#pEmail', 'input')
        # changer un rôle : lecteur -> contributeur
        sel = '.li.pers[data-email="lect@test.fr"]'
        await pg.select_option(sel + ' select', 'contributeur'); await pg.wait_for_timeout(100)
        await pg.click(sel + ' [data-act=webPSave]')
        ok = await wait_text(pg, '#pOk', r'lect@test.fr est maintenant contributeur')
        check('changer un rôle depuis l’app (lecteur → contributeur)', ok and S.users['lect@test.fr'] == 'contributeur')
        # retirer : demande une confirmation
        sel = '.li.pers[data-email="lect@test.fr"]'
        await pg.click(sel + ' [data-act=webPDel]'); await pg.wait_for_timeout(100)
        check('retirer : un premier appui demande confirmation, rien n’est retiré', 'lect@test.fr' in S.users and 'confirmer' in (await pg.inner_text(sel + ' [data-act=webPDel]')).lower())
        await pg.click(sel + ' [data-act=webPDel]')
        ok = await wait_text(pg, '#main', r'(?i)Liste · 2 personnes')
        check('retirer : confirmé, la personne n’est plus dans la liste', ok and 'lect@test.fr' not in S.users)
        S.users['lect@test.fr'] = 'lecteur'
        check('chaque changement passe par le script (JOURNAL côté script)', [j[1] for j in S.journal] == ['ajouterPersonne', 'modifierPersonne', 'retirerPersonne'], S.journal)
        check('admin : aucune erreur JavaScript', not errs, errs[:3])
        # le 2e administrateur se connecte sur un autre appareil et voit l'écran Personnes
        ctx2 = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx2, app_dir, S)
        pg2 = await ctx2.new_page()
        await pg2.goto(base + '#projet'); await login(pg2, 'admin2@test.fr'); await wait_text(pg2, '#projSub', r'13 séquences')
        await pg2.wait_for_timeout(400)
        check('le 2e administrateur voit « Personnes et rôles » dans Projet', await pg2.locator('#webPersLink').is_visible() and 'administrateur' in (await pg2.inner_text('#main')).lower())
        # il rétrograde le premier ? Non : propriétaire protégé
        await pg2.goto(base + '#personnes'); await wait_text(pg2, '#main', r'(?i)Liste · 3 personnes')
        r = await pg2.evaluate("fetch('%s', {method: 'POST', body: JSON.stringify({action: 'modifierPersonne', idToken: window.__web.jeton, email: 'admin@test.fr', role: 'lecteur'})}).then(r => r.json())" % SCRIPT_URL)
        check('même en contournant l’app, le propriétaire reste administrateur', not r['ok'] and r['code'] == 'PROTEGE' and S.users['admin@test.fr'] == 'administrateur')
        # le 1er admin rétrograde le 2e : celui-ci perd l'écran à la relecture
        S.users['admin2@test.fr'] = 'lecteur'
        await pg2.goto(base + '#projet'); await pg2.click('[data-act=webReload]'); await pg2.wait_for_timeout(800)
        check('rétrogradé en lecteur : le lien Personnes disparaît après relecture', await pg2.locator('#webPersLink').count() == 0 and 'Lecteur :' in await pg2.inner_text('#webRoleTxt'))
        await pg2.goto(base + '#personnes'); await pg2.wait_for_timeout(200)
        check('rétrogradé : #personnes réservé, aucun bouton de modification', 'réservé aux administrateurs' in (await pg2.inner_text('#main')).lower() and not await boutons_modif(pg2))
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
        n_ta = await pg.locator('.deppanel textarea[data-mod]').count()
        check('mode Modifier : tous les champs permis deviennent modifiables d’un coup (vides compris)', n_ta >= 10, n_ta)
        t = await pg.inner_text('.deppanel')
        check('mode Modifier : DATE TOURNAGE en lecture seule (vient des FDS), numéro non modifiable', 'vient des FDS' in t and await pg.locator('textarea[aria-label="DATE TOURNAGE"]').count() == 0 and await pg.locator('textarea[aria-label="SEQUENCE"]').count() == 0)
        check('mode Modifier (contributeur) : bouton « Envoyer » en bas, rien envoyé avant', await pg.locator('#modSend').text_content() == 'Envoyer' and not S.soum)
        check('mode Modifier : texte actuel repris dans la saisie', await pg.input_value('textarea[aria-label="ACCESSOIRES"]') == 'Clé à molette, chiffon.')
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Clé à molette, chiffon, bidon d’huile.'); await pg.fill('textarea[aria-label="NOTES"]', 'Note du contributeur.')
        await pg.fill('#modMotif', 'Vu à la lecture')
        check('mode Modifier : « Avant » affiché sous chaque champ modifié, compteur « 2 propositions »', '2 propositions' in await pg.inner_text('#modCount') and 'Clé à molette, chiffon.' in await pg.inner_text('[data-modavant]:not([hidden]) >> nth=0'))
        await notoast(pg); await pg.click('#modSend')
        ok = await wait_text(pg, '#webToast', r'Propositions envoyées')
        check('deux propositions envoyées en un seul appel, en attente', ok and len(S.soum) == 2 and S.calls.count('proposerLot') == 1 and S.soum[0]['texte'] == 'Clé à molette, chiffon, bidon d’huile.' and S.soum[0]['avant'] == 'Clé à molette, chiffon.' and S.soum[0]['motif'] == 'Vu à la lecture' and S.soum[1]['colonne'] == 'NOTES', S.soum)
        check('rien n’est écrit dans le Sheet avant validation', cel('1', 'ACCESSOIRES') == 'Clé à molette, chiffon.' and cel('1', 'NOTES') == '')
        await pg.wait_for_timeout(300)
        check('la page séquence signale les propositions en attente, mode Modifier refermé', 'proposition en attente' in (await pg.inner_text('.deppanel')).lower() and await pg.locator('#modBar').count() == 0)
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
        check('conflit dès l’envoi : mode Modifier rouvert, saisie gardée, état actuel affiché', ok and await pg.input_value('textarea[aria-label="ACCESSOIRES"]') == 'Thermos rouge.' and 'Thermos bleu.' in await pg.inner_text('.deppanel') and len(S.soum) == 3)
        await pg.click('[data-act=webModCancel]'); await pg.wait_for_timeout(100)
        check('Annuler referme le mode Modifier', await pg.locator('#modBar').count() == 0 and await pg.locator('#modOn').count() == 1)
        # propositions vues par le contributeur
        await pg.goto(base + '#plus'); await pg.wait_for_timeout(150)
        check('Plus : entrées Propositions et Journal pour le contributeur', await pg.locator('a.plusrow[href="#propositions"]').count() == 1 and await pg.locator('a.plusrow[href="#journal"]').count() == 1)
        await pg.goto(base + '#propositions'); ok = await wait_text(pg, '#main', r'(?i)En attente · 3')
        check('contributeur : ses propositions en attente, sans bouton Valider', ok and await pg.locator('[data-act=webPValider]').count() == 0 and await pg.locator('[data-act=webPRetirer]').count() == 3)
        await pg.fill('[data-pcom="P1"]', 'Le bidon est dans la séq. 201 aussi.'); await pg.click('[data-act=webPCommenter][data-id="P1"]')
        ok = await wait_text(pg, '.pcard[data-pid="P1"]', r'séq\. 201 aussi')
        check('contributeur : commentaire sur une proposition', ok and 'séq. 201 aussi' in S.soum[0]['commentaires'])
        check('contributeur (téléphone) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()

        # l'administrateur valide sur ordinateur
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        check('admin : bandeau « 3 propositions à valider »', await pg.locator('#webAtt').is_visible() and '3 propositions à valider' in await pg.inner_text('#webAtt'))
        await pg.click('#webAtt'); ok = await wait_text(pg, '#main', r'(?i)À valider · 3')
        t = await pg.inner_text('#pAtt')
        check('admin : file d’attente avec avant / proposé, motif, commentaire et réponse à une question', ok and all(x in t for x in ['Clé à molette, chiffon.', 'bidon d’huile', 'Vu à la lecture', 'séq. 201 aussi', 'Quel modèle de téléphone', 'vieux modèle à clapet']), t[:400])
        await pg.click('[data-act=webPValider][data-id="P1"]')
        ok = await wait_text(pg, '.pcard[data-pid="P1"]', r'Validée : écrite dans le Sheet')
        check('critère jalon 3 : proposition faite sur téléphone, validée sur ordinateur, écrite dans la bonne cellule', ok and cel('1', 'ACCESSOIRES') == 'Clé à molette, chiffon, bidon d’huile.' and S.soum[0]['statut'] == 'validée')
        check('critère jalon 3 : … et notée dans JOURNAL', (lambda j: j['action'] == 'proposition validée' and j['avant'] == 'Clé à molette, chiffon.' and j['apres'] == 'Clé à molette, chiffon, bidon d’huile.' and j['soumission'] == S.soum[0]['id'])(S.jrnl[-1]))
        await pg.click('[data-act=webPValider][data-id="P2"]'); await wait_text(pg, '.pcard[data-pid="P2"]', r'Validée')
        await pg.click('[data-act=webPValider][data-id="P3"]'); ok = await wait_text(pg, '.pcard[data-pid="P3"]', r'Validée')
        check('jalon 4 : réponse du contributeur validée, écrite dans QUESTIONS à son nom', ok and qt[1][6] == 'Un vieux modèle à clapet.' and qt[1][7] == 'contrib@test.fr' and S.jrnl[-1]['action'] == 'réponse validée', qt)
        await pg.wait_for_timeout(300)
        check('bandeau « à valider » disparu', await pg.locator('#webAtt').is_hidden())
        await pg.goto(base + '#' + hashes['1']); ok = await wait_text(pg, '.deppanel', r'bidon d’huile')
        check('le texte validé s’affiche sur la page séquence', ok)
        await pg.goto(base + '#' + hashes['2']); ok = await wait_text(pg, '#qBlock', r'(?i)Réponse · contrib@test.fr')
        check('la réponse s’affiche sous la question, avec son auteur et sa date', ok and '04/12/2026' in await pg.inner_text('#qBlock'))
        # écran Questions : filtres
        await pg.goto(base + '#questions'); await pg.wait_for_timeout(300)
        check('écran Questions : 0 ouverte, la question répondue en vert dans « Répondues »', 'aucune question ouverte' in (await pg.inner_text('#main')).lower())
        await pg.click('[data-act=webQF][data-k=etat][data-val=repondues]'); await pg.wait_for_timeout(150)
        check('écran Questions : filtre Répondues et Pour la MES', await pg.locator('#qList .qitem.rep').count() == 1 and 'pour la mes · 1' in (await pg.inner_text('#main')).lower())
        # l'administrateur répond directement (« Modifier la réponse »)
        await pg.click('#qList [data-act=webQRep]'); await pg.wait_for_timeout(150)
        await pg.fill('#qmTexte', 'Un modèle à clapet, gris.'); await notoast(pg); await pg.click('#qmSend')
        ok = await wait_text(pg, '#webToast', r'Réponse écrite dans le Sheet')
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
        await pg.fill('[data-pedit]', 'Pied de biche (modifié dans le Sheet), lampe torche.')
        await pg.click('[data-act=webPForcer]'); await pg.wait_for_timeout(100)
        check('conflit : « Valider quand même » demande confirmation', 'Confirmer' in await pg.text_content('[data-act=webPForcer]') and S.soum[-1]['statut'] == 'en attente')
        await pg.click('[data-act=webPForcer]')
        ok = await wait_text(pg, '#main', r'Validée avec ta correction')
        check('conflit : l’admin corrige et écrit en connaissance de cause ; le journal garde les deux textes', ok and cel('201', 'ACCESSOIRES') == 'Pied de biche (modifié dans le Sheet), lampe torche.' and S.jrnl[-1]['propose'] == 'Pied de biche, lampe torche.' and S.soum[-1]['statut'] == 'validée avec correction')
        # refuser
        S.handle(json.dumps({'action': 'proposer', 'idToken': jwt('contrib@test.fr'), 'type': 'cellule', 'seqColonne': 'SEQUENCE', 'seq': '203', 'colonne': 'ACCESSOIRES', 'avant': 'Dossier.', 'texte': 'Dossier rouge.'}))
        await pg.click('[data-act=webPList]'); await wait_text(pg, '#main', r'(?i)À valider · 1')
        await pg.fill('[data-praison]', 'Raccord : dossier bleu.'); await pg.click('[data-act=webPRefuser]')
        ok = await wait_text(pg, '#main', r'Refusée\.')
        check('refuser : rien écrit, raison gardée', ok and cel('203', 'ACCESSOIRES') == 'Dossier.' and 'dossier bleu' in S.soum[-1]['commentaires'])
        # mode Modifier de l'administrateur : écriture directe, plus de « file d'attente »
        await pg.goto(base + '#' + hashes['204']); await pg.wait_for_timeout(300)
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        check('admin : « Écrire dans le Sheet », plus de « Mettre en file d’attente »', await pg.locator('#modSend').text_content() == 'Écrire dans le Sheet' and await pg.locator('#propQueue').count() == 0 and 'file d’attente' not in (await pg.inner_text('.deppanel')).lower())
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Menottes.'); await notoast(pg); await pg.click('#modSend')
        ok = await wait_text(pg, '#webToast', r'Écrit dans le Sheet')
        check('admin : modification directe écrite et journalisée', ok and cel('204', 'ACCESSOIRES') == 'Menottes.' and S.jrnl[-1]['action'] == 'modification directe')
        # vitesse : affichage immédiat (A), cellule renvoyée par le script sans relecture complète (B)
        await pg.wait_for_timeout(300)
        n_projet = S.calls.count('projet'); S.delay = 2
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        await pg.fill('textarea[aria-label="ACCESSOIRES"]', 'Menottes, gyrophare.'); await notoast(pg); await pg.click('#modSend'); await pg.wait_for_timeout(400)
        check('vitesse : la modification s’affiche tout de suite, avant la réponse du script', 'gyrophare' in await pg.inner_text('.deppanel') and cel('204', 'ACCESSOIRES') == 'Menottes.' and await pg.locator('#modBar').count() == 0)
        check('vitesse : bandeau « Enregistrement dans le Sheet… » pendant l’envoi', 'Enregistrement dans le Sheet' in await pg.inner_text('#webMsg'))
        ok = await wait_text(pg, '#webToast', r'Écrit dans le Sheet', 6000)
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
        await pg.click('[data-act=webModCancel]'); await pg.wait_for_timeout(100)
        # ajouter une séquence (depuis le mode Modifier)
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        await pg.click('#modOn'); await pg.wait_for_timeout(150)
        await pg.click('[data-act=webPropAjout]'); await pg.wait_for_timeout(150)
        check('ajout de séquence : le formulaire remplace le mode Modifier (un seul bouton d’envoi)', await pg.locator('#modBar').count() == 0 and await pg.locator('#propSend').count() == 1)
        await pg.fill('textarea[data-pv="c0"]', '1 A'); await pg.fill('textarea[data-pv="c4"]', 'GARAGE'); await pg.fill('textarea[data-pv="c6"]', 'LEA téléphone.')
        await pg.click('#propSend')
        ok = await wait_text(pg, '#projSub', r'14 séquences')
        check('admin : séquence ajoutée juste après la séq. 1', ok and S.ligne('1 A') == S.ligne('1') + 1 and S.jrnl[-1]['action'] == 'séquence ajoutée')
        # journal et annulation
        await pg.goto(base + '#journal'); ok = await wait_text(pg, '#jList', r'réponse à une question')
        check('journal : toutes les écritures, la plus récente en haut', ok and (await pg.locator('.jrow').count()) == len(S.jrnl) and 'séquence ajoutée' in await pg.inner_text('.jrow >> nth=0'))
        sel = '.jrow[data-n="%d"]' % next(e['n'] for e in S.jrnl if e['action'] == 'modification directe')
        await pg.click(sel + ' [data-act=webJAnnuler]'); await pg.wait_for_timeout(100)
        check('annuler : demande confirmation', 'Confirmer' in await pg.text_content(sel + ' [data-act=webJAnnuler]'))
        n_j = len(S.jrnl); await pg.click(sel + ' [data-act=webJAnnuler]')
        ok = await wait_text(pg, '#jMsg', r'Annulé|changé')
        check('annuler : la modification directe passe par le script (annulée, ou conflit si la cellule a encore changé)', ok and len(S.jrnl) >= n_j)
        # photos et comparaison de versions
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(300)
        check('Projet : photo du dépouillement listée avec « Comparer »', 'Photo du dépouillement' in await pg.inner_text('#main') and await pg.locator('[data-act=compare]').count() == 1)
        await pg.click('[data-act=compare]'); ok = await wait_text(pg, '#cmp', r'modifiée')
        t = await pg.inner_text('#cmp')
        check('comparaison avec la photo : séquence ajoutée et cellules modifiées', ok and '1 ajoutée' in t and re.search(r'[1-9]\d* modifiées?', t), t[:300])
        await pg.click('[data-act=webPhoto]'); ok = await wait_text(pg, '#webPhotoMsg', r'gardée')
        check('admin : « Prendre une photo maintenant »', ok and len(S.photos) == 2)
        check('admin (ordinateur) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # lecteur : rien à proposer
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page()
        await pg.goto(base); await login(pg, 'lect@test.fr'); await wait_text(pg, '#projSub', r'14 séquences'); await pg.wait_for_timeout(800)
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        check('lecteur : ni bouton Modifier ni panneau de proposition sur la page séquence', await pg.locator('.propbtn,.propzone,#modOn').count() == 0)
        check('lecteur : peut poser une question (pas répondre)', await pg.locator('#qPoser').count() == 1 and await pg.locator('[data-act=webQRep]').count() == 0)
        await pg.goto(base + '#propositions'); await pg.wait_for_timeout(200)
        check('lecteur : #propositions réservé', 'réservé' in (await pg.inner_text('#main')).lower())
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
        check('chargement (première ouverture) : barre en % et étapes nommées', '%' in t and 'Connexion' in t and 'Lecture du Sheet' in t and 'Scénarios' in t, t)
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
        check('critère jalon 4 : l’admin modifie la carte Informations, écrite dans PARAMETRES et notée au journal', ok and ['Réalisation', 'Réalisateur Fictif 2'] == par[7][:2] and par[-1][:2] == ['Production', 'Production fictive'] and S.jrnl[-1]['action'] == 'informations du projet', par)
        ok = await wait_text(pg, '#infoCard', r'Production fictive')
        check('la carte affiche les nouvelles informations', ok and 'Réalisateur Fictif 2' in await pg.inner_text('#infoCard'))
        # fiche décor : onglet DECORS
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(250)
        await pg.click('.sband h1.bdec a'); await pg.wait_for_timeout(300)
        decor_url = pg.url
        await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        check('fiche décor : plus de prénom à taper (compte Google)', await pg.locator('#df-author').get_attribute('type') == 'hidden')
        await pg.fill('#df-parking', 'Cour intérieure'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#main', r'onglet DECORS')
        dec = S.tabs['DECORS']
        check('fiche décor écrite dans l’onglet DECORS, signée, notée au journal', ok and dec[1][5] == 'Cour intérieure' and dec[1][9] == 'admin@test.fr' and S.jrnl[-1]['action'] == 'fiche décor', dec[1])
        dec[1][6] = '7 h - 20 h'
        await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        await pg.fill('#df-horaires', '9 h - 18 h'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#main', r'modifié cette fiche entre-temps')
        check('fiche décor : conflit si la fiche a changé dans le Sheet, rien écrit', ok and dec[1][6] == '7 h - 20 h')
        await pg.click('[data-act=cancelDecor]')
        # remarques : onglet REMARQUES
        await pg.click('#rmBtn'); await pg.wait_for_timeout(150)
        if await pg.locator('#rmName').is_visible(): await pg.fill('#rmName', 'Admin')
        await pg.fill('#rmMsg', 'Remarque de test.'); await pg.click('#rmSend')
        ok = await wait_text(pg, '#rmPanel', r'Envoyé')
        rm = S.tabs.get('REMARQUES', [])
        check('remarque écrite dans l’onglet REMARQUES avec l’adresse Google', ok and rm[-1][1] == 'admin@test.fr' and rm[-1][4] == 'Remarque de test.' and 'GARAGE' in rm[-1][3].upper(), rm[-1:])
        await pg.click('#rmClose')
        # FDS lues dans le dossier FDS du Drive
        await pg.goto(base + '#fds'); ok = await wait_text(pg, '#main', r'14 janvier 2027', 20000)
        check('FDS : lues dans le dossier FDS (jour, date, séquences)', ok and 'J3' in await pg.inner_text('#main'), (await pg.inner_text('#main'))[:300])
        t0 = time.time()
        while not S.fdslu and time.time() - t0 < 5: await pg.wait_for_timeout(200)
        check('FDS : lecture gardée sur le Drive (CACHE) par l’administrateur', 'FDS1xxxxxxxxxxxxxxxxxxxx' in S.fdslu and '2027-01-14' in S.fdslu['FDS1xxxxxxxxxxxxxxxxxxxx'])
        check('FDS : bouton « Déposer une FDS » (administrateur)', await pg.locator('.fdsdep').count() == 1)
        await pg.set_input_files('#fdsFile', str(FIX / 'fds-test.pdf'))
        ok = await wait_text(pg, '#webToast', r'FDS déposée')
        check('FDS : dépôt d’un PDF dans le dossier FDS, noté au journal', ok and len(S.fds) == 2 and S.jrnl[-1]['action'] == 'FDS déposée')
        await pg.goto(base + '#' + hashes['1']); await pg.wait_for_timeout(300)
        # écrans et chiffres
        await pg.goto(base + '#ecrans'); await pg.wait_for_timeout(300)
        tels = [r[H.index('TELEPHONES')] for r in S.tabs['DEPOUILLEMENT'][1:] if r[H.index('TELEPHONES')].strip()]
        cells = await pg.evaluate("[...document.querySelectorAll('td.telcell')].map(td => td.textContent)")
        check('Écrans : vue « Par séquence » seule, cellule TELEPHONES recopiée telle quelle', 'Par appareil' not in await pg.inner_text('#main') and [c for c in cells if c] == tels, (cells, tels))
        await pg.goto(base + '#chiffres'); await pg.wait_for_timeout(300)
        t = await pg.inner_text('#main')
        check('Chiffres : « Pages (estimé) » et « Personnages (estimé) » retirés', 'estimé' not in t and 'Personnages' not in t, [l for l in t.split('\n') if 'estim' in l or 'Personnages' in l][:4])
        check('jalon 4 · admin : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        # lecteur : complète une fiche décor (pas les notes), pose une question, voit les FDS sans les relire ni pouvoir en déposer
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        S.calls.clear()
        await pg.goto(base); await login(pg, 'lect@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1200)
        await pg.goto(base + '#fds'); ok = await wait_text(pg, '#main', r'14 janvier 2027', 20000)
        check('lecteur : FDS lues depuis CACHE (aucun PDF téléchargé), pas de dépôt', ok and S.calls.count('fdsLues') >= 1 and 'FDS1xxxxxxxxxxxxxxxxxxxx' not in str([c for c in S.calls if c == 'fdsPdf']) and await pg.locator('.fdsdep').count() == 0, S.calls)
        await pg.goto(decor_url); await pg.wait_for_timeout(300)
        await pg.click('[data-act=editDecor]'); await pg.wait_for_timeout(150)
        check('lecteur : notes de la fiche en lecture seule', await pg.locator('#df-notes').get_attribute('readonly') is not None)
        await pg.fill('#df-contact', 'Gérant fictif · 01 02 03 04 05'); await pg.click('[data-act=saveDecor]')
        ok = await wait_text(pg, '#main', r'onglet DECORS')
        check('lecteur : complète une fiche décor (écrit directement)', ok and S.tabs['DECORS'][1][3] == 'Gérant fictif · 01 02 03 04 05')
        await pg.goto(base + '#projet'); await pg.wait_for_timeout(200)
        check('lecteur : carte Informations sans bouton Modifier', await pg.locator('#infoEdit').count() == 0)
        check('lecteur (téléphone) : aucune erreur JavaScript', not errs, errs[:3])
        await ctx.close()
        S.tabs = copy.deepcopy(SHEET0['tabs']); S.fonds = dict(SHEET0['fonds']); S.fds = []; S.fdslu = {}

        # connexion expirée : données gardées, invitation à se reconnecter
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await serve(ctx, app_dir, S)
        pg = await ctx.new_page()
        await pg.goto(base); await login(pg, 'admin@test.fr'); await wait_text(pg, '#projSub', r'13 séquences'); await pg.wait_for_timeout(1500)
        await pg.evaluate("j => localStorage.setItem('dep-web:jeton', JSON.stringify({t: j, exp: Math.floor(Date.now()/1000) + 3600}))", jwt('admin@test.fr', exp=int(time.time()) - 5))
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('jeton expiré : copie affichée, bandeau « Connexion expirée »', '13 séquences' in await pg.inner_text('#projSub') and 'expirée' in await pg.inner_text('#webMsg') and await pg.locator('#webLogin').count() == 0, await pg.inner_text('#webMsg'))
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
        await b.close()
    bad = [r for r in results if not r[0]]
    print(f"\n{len(results) - len(bad)} / {len(results)} tests réussis (app web)")
    sys.exit(1 if bad else 0)

asyncio.run(main())
