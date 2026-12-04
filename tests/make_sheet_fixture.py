# Jeu de test Google Sheets du jalon 1 (données inventées) : conversion du jeu de test Numbers
# (tests/fixtures/serie-test.numbers) en contenu de Sheet, avec des couleurs de fond en plus.
# Écrit tests/fixtures/sheet-test.json : le contenu des onglets tel que le script le renvoie à l'app.
# C'est ce contenu qui a été écrit dans le Sheet de test « TEST Jalon 1 » du Drive de Corentin.
# Usage : python3 tests/make_sheet_fixture.py
import json, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
D = json.loads(subprocess.run(['node', str(ROOT / 'tests' / 'lire_numbers.js')], check=True, capture_output=True, text=True).stdout)
aoa = D['aoa']
# en-tête tel qu'écrit dans le Numbers (retour à la ligne compris)
aoa[0] = ['SEQUENCE', 'CHRONO\n-JOUR', 'EFFET', 'LIEU', 'DECOR', 'SOUS-DECOR', 'ACTION', 'MEUBLAGE', 'ACCESSOIRES', 'GRAPHISME', 'ANIMATIONS', 'TELEPHONES', 'ARMES', 'VEHICULE', 'QUESTIONS MES', 'NOTES', 'DATE TOURNAGE', 'REGION']
# texte complet des cellules (le Numbers lu par le parseur, pour ne rien perdre)
dep = D['dep']
for r in dep['rows']:
    row = aoa[r['row'] - 1]
    for k, v in r['cells'].items():
        row[int(k[1:])] = v
DECOR_COL = {'GARAGE': '#f4cccc', 'RUE': '#d9ead3', 'APPARTEMENT LEA': '#cfe2f3', 'PARKING': '#fff2cc', 'COMMISSARIAT': '#d9d2e9', 'QUAI': '#fce5cd', 'HOTEL': '#d0e0e3'}
HEAD_BG = '#d9d9d9'
colors = []  # (ligne 0-based, colonne, hex)
for c in range(len(aoa[0])): colors.append((0, c, HEAD_BG))
for i, row in enumerate(aoa[1:], 1):
    if row[4] in DECOR_COL: colors.append((i, 4, DECOR_COL[row[4]]))
    if row[0] == '202': colors.append((i, 8, '#ffff00'))  # une cellule ACCESSOIRES surlignée
PARAMS = [
 ['PARAMETRE', 'VALEUR', 'EXPLICATION'],
 ['TITRE', 'TEST JALON 1', "Titre affiché en haut de l'app."],
 ['EPISODES', 'CENTAINES', "Règle des épisodes. CENTAINES : série, 1 à 199 = ép. 1, 200 à 299 = ép. 2, etc. FILM : un seul épisode. COLONNE : l'épisode est écrit dans une colonne ÉPISODE du dépouillement."],
 ["NOMBRE D'EPISODES", '3', "Facultatif. Une séquence rattachée à un épisode au-delà de ce nombre est signalée dans l'app."],
 ['FILIGRANE', 'PRENOM FICTIF', "Texte imprimé en filigrane sur les PDF, retiré à la lecture (un par ligne dans la cellule). L'équipe ne le voit jamais."],
 ['DOSSIER SCENARIOS', '', "Vide = le dossier SCENARIOS à côté de ce Sheet. Sinon, lien du dossier Drive."],
 ['', '', ''],
 ['Réalisation', 'Réalisateur Fictif', "Les lignes sous la ligne vide sont les informations du projet (onglet Projet de l'app). Libre."],
 ['Chef·fe décorateur·ice', 'Prénom Fictif', ''],
 ['Version du scénario', 'Scénario test V1', ''],
]
USERS_HEAD = ['EMAIL', 'ROLE', 'NOM']
DECORS = [
 ['LIEU', 'DECOR', 'ADRESSE', 'CONTACT', 'ACCES', 'PARKING', 'HORAIRES', 'NOTES', 'MODIFIE LE', 'PAR'],
 ['LYON', 'GARAGE', '1 rue Inventée, 69000 Lyon', 'Gérant fictif · 00 00 00 00 00', 'Porte latérale', 'Cour', '8 h - 19 h', 'Adresse inventée pour le test.', '04/12/2026', 'Claude'],
]
REMARQUES = [['DATE', 'EMAIL', 'NOM', 'CONCERNE', 'MESSAGE', 'TRAITE']]
SOUMISSIONS = [['ID', 'DATE', 'EMAIL', 'SEQUENCE', 'COLONNE', 'TEXTE ACTUEL', 'NOUVEAU TEXTE', 'MOTIF', 'STATUT', 'DECIDE PAR', 'DECIDE LE', 'TEXTE ECRIT']]
JOURNAL = [['DATE', 'EMAIL', 'ACTION', 'ONGLET', 'LIGNE', 'COLONNE', 'AVANT', 'APRES', 'SOUMISSION']]
LISEZ = [
 ["Sheet de test du jalon 1. Toutes les données sont inventées."],
 ["Ce Sheet est la source du dépouillement : l'app lit ce qui est écrit ici, sans rien deviner ni découper."],
 [""],
 ["DEPOUILLEMENT : une ligne par séquence, ligne 1 = noms des colonnes (libres, dans n'importe quel ordre). Les couleurs de fond sont reprises dans l'app."],
 ["PARAMETRES : titre, règle des épisodes, filigrane des PDF, dossier des scénarios, puis informations du projet."],
 ["UTILISATEURS : une adresse e-mail par ligne (A), son rôle (B : administrateur, contributeur ou lecteur), son nom (C, facultatif)."],
 ["DECORS : fiches décors (adresse, accès…), une ligne par LIEU + DECOR écrits comme dans le dépouillement. Lu par l'app ; modifiable depuis l'app au jalon 4."],
 ["REMARQUES, SOUMISSIONS, JOURNAL : remplis par l'app aux jalons 3 et 4. Ne pas modifier les en-têtes."],
 [""],
 ["Scénarios : un PDF par épisode dans le dossier SCENARIOS à côté de ce Sheet. L'app les lit une fois, le résultat est gardé dans le dossier CACHE (créé par le script, ne pas y toucher)."],
 ["Ne pas partager ce Sheet : l'équipe passe uniquement par l'app. Le script est attaché à ce Sheet (Extensions > Apps Script)."],
]
TABS = {'DEPOUILLEMENT': aoa, 'PARAMETRES': PARAMS, 'DECORS': DECORS, 'REMARQUES': REMARQUES, 'SOUMISSIONS': SOUMISSIONS, 'JOURNAL': JOURNAL, 'LISEZ-MOI': LISEZ}
fonds = {f'{r}:{c}': h for r, c, h in colors}
out = {'tabs': TABS, 'fonds': fonds}
json.dump(out, open(ROOT / 'tests' / 'fixtures' / 'sheet-test.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('tests/fixtures/sheet-test.json :', len(aoa) - 1, 'lignes,', len(fonds), 'cellules colorées')

# même contenu en .xlsx (couleurs de fond comprises) : test d'import .xlsx de l'outil hors ligne,
# et chemin de conversion Numbers > Excel > Google Sheets
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Alignment
wb = Workbook(); ws = wb.active; ws.title = 'DEPOUILLEMENT'
for r, row in enumerate(aoa):
    for c, v in enumerate(row):
        cell = ws.cell(row=r + 1, column=c + 1, value=v if v != '' else None)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
for k, h in fonds.items():
    r, c = map(int, k.split(':'))
    ws.cell(row=r + 1, column=c + 1).fill = PatternFill('solid', fgColor=h.lstrip('#').upper())
wb.save(ROOT / 'tests' / 'fixtures' / 'serie-test.xlsx')
print('tests/fixtures/serie-test.xlsx')
