# Jeu de test inventé (aucune donnée réelle) : un dépouillement de série en 3 épisodes et un PDF par épisode.
# Les en-têtes des PDF reprennent les formats déjà rencontrés : classique, lieu avant INT/EXT,
# numéro collé au lieu (« 307GAND »), suffixe bis, numéro répété en fin de ligne.
# Usage : python3 tests/make_fixtures.py   (écrit dans tests/fixtures/)
import json
from pathlib import Path
from numbers_parser import Document
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent / 'fixtures'
OUT.mkdir(exist_ok=True)
COLS = ['SEQUENCE', 'CHRONO\n-JOUR', 'EFFET', 'LIEU', 'DECOR', 'SOUS-DECOR', 'ACTION', 'MEUBLAGE', 'ACCESSOIRES', 'GRAPHISME',
        'ANIMATIONS', 'TELEPHONES', 'ARMES', 'VEHICULE', 'QUESTIONS MES', 'NOTES', 'DATE TOURNAGE', 'REGION']
ARA, IDF, BE = 'AUVERGNE-RHONE-ALPES', 'ILE-DE-FRANCE', 'BELGIQUE'
# séquence, chrono, effet, lieu, décor, sous-décor, action, meublage, accessoires, graphisme, animations, téléphones, armes, véhicule, question, notes, date, région
ROWS = [
 ('1', 'J1', 'INT / JOUR', 'LYON', 'GARAGE', 'ATELIER', 'LEA répare une moto.', 'Établi, pneus.', 'Clé à molette, chiffon.', '', '', 'TEL LEA', '', '', '', '', '01/03/2027', ARA),
 ('2', 'J1', 'INT / JOUR', 'LYON', 'GARAGE', 'BUREAU', 'MARC appelle LEA.', 'Bureau métal.', 'Agenda.', 'Calendrier garage.', 'Appel MARC vers LEA', 'TEL LEA, TEL MARC', '', '', 'Quel modèle de téléphone ?', '', '01/03/2027', ARA),
 ('3', 'J1', 'EXT / JOUR', 'LYON', 'RUE', '', 'LEA sort du garage.', '', '', 'Enseigne GARAGE DU PONT.', '', '', '', 'VOITURE LEA', '', '', '02/03/2027', ARA),
 ('4', 'J2', 'INT / NUIT', 'LYON', 'APPARTEMENT LEA', 'SALON', 'LEA reçoit un SMS.', 'Canapé, table basse.', 'Verre de vin.', '', 'SMS de MARC\nNotification banque', 'TEL LEA', '', '', '', '', '', ARA),
 ('4 B', 'J2', 'INT / NUIT', 'LYON', 'APPARTEMENT LEA', 'CUISINE', 'LEA cache une enveloppe.', '', 'Enveloppe kraft.', '', '', '', '', '', '', 'Raccord 4.', '', ARA),
 ('201', 'J3', 'INT / NUIT', 'LYON', 'GARAGE', 'BUREAU', 'Effraction au garage.', 'Bureau métal.', 'Pied de biche.', '', '', '', 'Pistolet factice', '', '', '', '', ARA),
 ('202', 'J3', 'EXT / NUIT', 'PARIS', 'PARKING', '', 'MARC attend dans sa voiture.', '', 'Thermos.', '', 'Appli GPS', 'TEL MARC', '', 'VOITURE MARC', '', '', '', IDF),
 ('203', 'J4', 'INT / JOUR', 'PARIS', 'COMMISSARIAT', 'BUREAU', 'Interrogatoire de MARC.', 'Bureau, chaises.', 'Dossier.', 'Fiche signalement.', '', 'ORDI FIXE COMMISSARIAT', '', '', '', '', '', IDF),
 ('204', 'J4', '', 'PARIS', 'COMMISSARIAT', 'COULOIR', 'MARC croise LEA.', '', '', '', '', '', '', '', '', '', '', IDF),
 ('301', 'J5', 'EXT / JOUR', 'GAND', 'QUAI', '', 'Arrivée en Belgique.', '', 'Valise.', '', '', 'TEL LEA', '', '', '', '', '', BE),
 ('302', 'J5', 'INT / JOUR', 'GAND', 'HOTEL', 'CHAMBRE', 'LEA vide la valise.', 'Lit, bureau.', 'Valise, enveloppe kraft.', '', '', '', '', '', '', '', '', BE),
 ('307', 'J6', 'EXT / JOUR', 'GAND', 'RUE', '', 'Poursuite à pied.', '', '', '', 'Appel entrant INCONNU', 'TEL LEA', '', '', '', '', '', BE),
 ('311 BIS', 'J6', 'INT / NUIT', 'GAND', 'HOTEL', 'CHAMBRE', 'LEA dort.', '', '', '', '', '', '', '', '', '', '', BE),
]
# en-tête du PDF pour chaque séquence (formats différents selon l'épisode)
# v4.1 : écarts volontaires avec le dépouillement, que l'outil doit signaler sans remplacer la valeur du dépouillement :
#   202 (dépouillement EXT, scénario INT), 302 (dépouillement JOUR, scénario NUIT) ; 204 : cellule EFFET vide (valeur du scénario, marquée)
HEAD = {
 '1': '1 INT. GARAGE - ATELIER - JOUR 1', '2': '2 INT. GARAGE - BUREAU - JOUR 2', '3': '3 EXT. RUE - JOUR 3',
 '4': '4 INT. APPARTEMENT LEA - SALON - NUIT 4', '4 B': '4B INT. APPARTEMENT LEA - CUISINE - NUIT 4B',
 '201': '201 LYON - INT. GARAGE - BUREAU - NUIT 201', '202': '202 PARIS - INT. PARKING - NUIT 202',
 '203': '203 PARIS - INT. COMMISSARIAT - BUREAU - JOUR 203', '204': '204 PARIS - INT. COMMISSARIAT - COULOIR - JOUR 204',
 '301': '301GAND - QUAI - JOUR 301', '302': '302GAND - INT. HOTEL - CHAMBRE - NUIT 302', '307': '307GAND - RUE - JOUR 307',
 '311 BIS': '311bis GAND - INT. HOTEL - CHAMBRE - NUIT 311bis',
}

NOISY = {'3': 2.9999999999999996, '202': 202.00000000000003}

def numbers():
    doc = Document()
    t = doc.sheets[0].tables[0]
    for c, name in enumerate(COLS): t.write(0, c, name)
    for r, row in enumerate(ROWS, start=1):
        for c, v in enumerate(row):
            if v == '': continue
            # séquences 3 et 202 : bruit d'arrondi comme dans un vrai Numbers (12.999999999999998)
            if c == 0 and v in NOISY: t.write(r, c, NOISY[v]); continue
            t.write(r, c, int(v) if v.isdigit() else v)
    doc.save(OUT / 'serie-test.numbers')

WATERMARK = 'PRENOM FICTIF'

def pdf(ep, ids):
    W, H = A4
    c = canvas.Canvas(str(OUT / f'ep{ep}.pdf'), pagesize=A4)
    y, page = H - 70, 1
    def mark():  # filigrane nominatif inventé, en diagonale au milieu de la page
        c.saveState(); c.setFont('Helvetica', 40); c.setFillGray(0.85)
        c.translate(W / 2, H / 2); c.rotate(45); c.drawCentredString(0, 0, WATERMARK); c.restoreState()
    mark()
    def nl(h=14):
        nonlocal y, page
        y -= h
        if y < 70:
            c.setFont('Courier', 10); c.drawRightString(W - 60, H - 40, f'{page}.'); c.showPage(); page += 1; y = H - 70; mark()
    for sid in ids:
        row = next(r for r in ROWS if r[0] == sid)
        nl(26); c.setFont('Courier-Bold', 12); c.drawString(70, y, HEAD[sid])
        c.setFont('Courier', 12)
        nl(); c.drawString(70, y, row[6])
        nl(20); c.drawString(250, y, 'LEA')
        nl(); c.drawString(160, y, 'Réplique inventée.')
    c.setFont('Courier', 10); c.drawRightString(W - 60, H - 40, f'{page}.'); c.save()

if __name__ == '__main__':
    numbers()
    eps = {1: [], 2: [], 3: []}
    for r in ROWS: eps[max(1, int(''.join(ch for ch in r[0] if ch.isdigit())) // 100)].append(r[0])
    for e, ids in eps.items(): pdf(e, ids)
    # valeurs attendues, contrôlées par tests/run_tests.py
    json.dump({
        'sequences': len(ROWS), 'episodes': 3,
        'lieux': 3, 'decors': len({(r[3], r[4]) for r in ROWS}),
        'ecrans': len({x.strip().upper() for r in ROWS for x in r[11].split(',') if x.strip()}),
        'avec_animation': sum(1 for r in ROWS if r[10]),
        'scenes_pdf': list(HEAD.keys()),
        'filigrane': WATERMARK,
        'ecarts': {'202': 'INT/EXT : dépouillement EXT, scénario INT', '302': 'JOUR/NUIT : dépouillement JOUR, scénario NUIT'},
        'effet_vide': '204',
    }, open(OUT / 'attendu.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('fixtures écrites dans', OUT)
