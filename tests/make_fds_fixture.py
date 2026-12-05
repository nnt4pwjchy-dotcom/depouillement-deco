# FDS inventée pour les tests (jalon 4) : une feuille de service au format attendu par src/fds.js.
# Usage : python3 tests/make_fds_fixture.py  ->  tests/fixtures/fds-test.pdf
# Contenu entièrement inventé (séquences du jeu de test : 1, 2, 201, 4 B ; 999 n'existe pas dans le dépouillement).
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
W, H = A4
out = Path(__file__).resolve().parent / 'fixtures' / 'fds-test.pdf'
c = canvas.Canvas(str(out), pagesize=A4)
y = H - 60
def line(x, t, size=10, bold=False):
    global y
    c.setFont('Helvetica-Bold' if bold else 'Helvetica', size); c.drawString(x, y, t); y -= size + 8
line(60, 'SERIE TEST · EPISODES 1 ET 2 · J3', 11, True)
line(60, 'FEUILLE DE SERVICE DU JEUDI 14 JANVIER 2027', 13, True)
line(60, '08H00 - 19H00   Pause déjeuner : 13H00 - 14H00')
line(60, 'NOTE À L’ÉQUIPE', 10, True)
line(60, 'Journée inventée pour les tests de l’outil.')
line(60, 'ADRESSE DU DÉCOR 1 rue Inventée, 69000 Lyon')
line(60, 'CANTINE Cour du garage')
y -= 10
line(60, 'N°SÉQ     DÉCOR                        EFFET', 10, True)
for s, d, e in [('1', 'GARAGE', 'INT JOUR'), ('2', 'GARAGE', 'INT JOUR'), ('201', 'APPARTEMENT', 'INT NUIT'), ('4B', 'GARAGE', 'INT JOUR'), ('999', 'DÉCOR INCONNU', 'EXT JOUR')]:
    line(60, f'{s}        {d}        {e}')
line(60, 'TOTAL 5 séquences')
c.showPage(); c.save()
print('ok', out)
