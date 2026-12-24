# Plans de travail (PDT) inventés pour les tests (version 18) : des « strips », une ligne par séquence, comme les lit src/pdt.js.
# Usage : python3 tests/make_pdt_fixture.py  ->  tests/fixtures/pdt-3.0.pdf, pdt-3.1.pdf et pdt-ep1.pdf
# Contenu entièrement inventé (séquences du jeu de test). Volontairement dedans : un numéro absent du dépouillement (12pel), une ville
# vide, « LYON ? » et « XXX (Suisse) » à reprendre tels quels, des pages qui ne tombent pas juste (J6), les jours 7 et 8 qui manquent,
# une séquence à lettres tournée sur deux jours (307A, 307C), une séquence après la dernière bande (311 BIS, sans date).
# pdt-ep1.pdf (version 19) : l'épisode 1 écrit 101, 102… pour les séquences 1, 2… ; la 104 n'a pas le décor de la séquence 4, et 104A
# n'est pas dans le dépouillement.
from pathlib import Path
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
W, H = landscape(A4)
dossier = Path(__file__).resolve().parent / 'fixtures'
COLONNES = [30, 75, 105, 165, 330, 470, 510, 560, 610, 700]   # numéro, INT/EXT, effet, décor, résumé, jour de l'histoire, durée, pages, notes, ville

def strips(nom, jours, reste):
    c = canvas.Canvas(str(dossier / nom), pagesize=(W, H), invariant=1)
    y = [H - 40]
    def ligne(cases, gras=False, taille=8):
        c.setFont('Helvetica-Bold' if gras else 'Helvetica', taille)
        for x, t in cases:
            if t: c.drawString(x, y[0], t)
        y[0] -= 15
        if y[0] < 40: c.showPage(); y[0] = H - 40
    ligne([(30, 'SERIE TEST'), (330, nom[:-4].upper().replace('-', ' ')), (700, '12/01/2027')], True, 9)
    y[0] -= 6
    sequence = lambda s: ligne(list(zip(COLONNES, s)))
    for n, date, total, seqs in jours:
        for s in seqs: sequence(s)
        ligne([(30, f'--- END OF DAY {n} -- {date} -- 8:00 ---- {total}p')], True)
        y[0] -= 6
    for s in reste: sequence(s)
    c.showPage(); c.save()
    print('ok', dossier / nom)

def seq(num, ie, effet, decor, resume, histoire, duree, pages, note, ville): return (num, ie, effet, decor, resume, histoire, duree, pages, note, ville)
S1 = seq('1', 'INT', 'JOUR', 'GARAGE - ATELIER', 'LEA répare une moto', 'J1', '1:10', '1', '', 'GRENOBLE')
S2 = seq('2', 'INT', 'JOUR', 'GARAGE - BUREAU', 'MARC appelle LEA', 'J1', '0:40', '6/8', '', 'GRENOBLE')
S3 = seq('3', 'EXT', 'JOUR', 'RUE', 'LEA sort du garage', 'J1', '0:30', '4/8', 'Voiture', 'GRENOBLE')
S201 = seq('201', 'INT', 'NUIT', 'GARAGE - BUREAU', 'Effraction', 'J3', '1:20', '1 2/8', '', 'GRENOBLE')
S4 = seq('4', 'INT', 'NUIT', 'APPARTEMENT LEA', 'LEA reçoit un SMS', 'J2', '0:50', '7/8', '', 'LYON ?')
S4B = seq('4 B', 'INT', 'NUIT', 'APPARTEMENT LEA', 'LEA cache une enveloppe', 'J2', '0:20', '2/8', '', 'LYON ?')
S202 = seq('202', 'EXT', 'NUIT', 'PARKING', 'MARC attend', 'J3', '1:00', '1 1/8', '', 'LYON')
S203 = seq('203', 'INT', 'JOUR', 'COMMISSARIAT', 'Interrogatoire', 'J4', '1:30', '6/8', '', '')
S12 = seq('12pel', 'INT', 'JOUR', 'COMMISSARIAT', 'Pellicule', 'J4', '0:10', '2/8', '', 'LYON')
S301 = seq('301', 'EXT', 'JOUR', 'QUAI', 'Arrivée', 'J5', '0:40', '5/8', '', 'XXX (Suisse)')
S307A = seq('307A', 'EXT', 'JOUR', 'RUE', 'Poursuite, début', 'J6', '0:30', '3/8', '', 'XXX (Suisse)')
S302 = seq('302', 'INT', 'JOUR', 'HOTEL', 'LEA vide la valise', 'J5', '0:50', '7/8', '', 'XXX (Suisse)')
S307C = seq('307C', 'EXT', 'JOUR', 'RUE', 'Poursuite, fin', 'J6', '0:30', '1/8', '', 'XXX (Suisse)')
S311 = seq('311 BIS', 'INT', 'NUIT', 'HOTEL', 'LEA dort', 'J6', '0:20', '2/8', '', '')

strips('pdt-3.0.pdf', [
    (3, 'jeudi 14 janvier 2027', '1 6/8', [S1, S2]),
    (4, 'vendredi 15 janvier 2027', '1 6/8', [S3, S201]),
    (5, 'lundi 18 janvier 2027', '1 1/8', [S4, S4B]),
    (6, 'mardi 19 janvier 2027', '2 4/8', [S202, S203, S12]),
    (9, 'vendredi 22 janvier 2027', '1', [S301, S307A]),
    (10, 'lundi 25 janvier 2027', '1', [S302, S307C]),
], [S311])
# version 3.1 : l'appartement passe au mercredi 20 et change de ville, la séquence 311 BIS reçoit une date, le jour 6 tombe juste
S4b, S4Bb = S4[:-1] + ('LYON',), S4B[:-1] + ('LYON',)
strips('pdt-3.1.pdf', [
    (3, 'jeudi 14 janvier 2027', '1 6/8', [S1, S2]),
    (4, 'vendredi 15 janvier 2027', '1 6/8', [S3, S201]),
    (5, 'lundi 18 janvier 2027', '2 1/8', [S202, S203, S12]),
    (6, 'mardi 19 janvier 2027', '1', [S301, S307A]),
    (7, 'mercredi 20 janvier 2027', '1 1/8', [S4b, S4Bb]),
    (8, 'jeudi 21 janvier 2027', '1 2/8', [S302, S307C, S311]),
], [])
# épisode 1 écrit à partir de 101 ; décor coupé par la largeur de la colonne (« GARAGE - ATEL »)
S101, S102, S103 = ('101',) + S1[1:3] + ('GARAGE - ATEL',) + S1[4:], ('102',) + S2[1:], ('103',) + S3[1:]
S104, S104A, S104B = ('104',) + S4[1:3] + ('COMMISSARIAT',) + S4[4:], ('104A',) + S4[1:], ('104 B',) + S4B[1:]
strips('pdt-ep1.pdf', [
    (3, 'jeudi 14 janvier 2027', '1 6/8', [S101, S102]),
    (4, 'vendredi 15 janvier 2027', '1 6/8', [S103, S201]),
    (5, 'lundi 18 janvier 2027', '1 1/8', [S104, S104B]),
    (6, 'mardi 19 janvier 2027', '7/8', [S104A]),
], [])
