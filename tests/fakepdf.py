# Faux scénario de test (contenu inventé), format français
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
import sys
W,H=A4
scenes=[
 ("1","Ext.","VOITURE EDGAR","JOUR",[("a","Une route de campagne. Le RANGE ROVER file. EDGAR conduit, MATHILDE à côté."),("c","EDGAR"),("d","Tu vois, je maîtrise."),("a","Un vélo surgit. Choc. Le cycliste roule sur le capot, son casque rebondit.")]),
 ("2","Int.","TRIBUNAL - BUREAU JUGE","JOUR",[("a","Un bureau austère. Une imprimante crachote. MELANIE fait face à LA JUGE."),("c","LA JUGE"),("d","Si vous ne trouvez pas de travail, c'est le retour en prison."),("c","MELANIE (OFF)"),("d","J'ai compris.")]),
 ("3","Int.","APPARTEMENT EDGAR - ENTRÉE","JOUR",[("a","EDGAR entre, jette ses clés sur la console. Son téléphone vibre. Le chien DAMOCLÈS accourt."),("c","EDGAR"),("d","Damoclès ! Mon grand !")]),
 ("25 B","Int.","APPARTEMENT EDGAR - SALON","JOUR",[("a","MELANIE lit un magazine. Le babyphone grésille. EDGAR traverse le salon, nu."),("c","MELANIE"),("d","Sérieusement ?")]),
 ("26","Int.","APPARTEMENT EDGAR - CUISINE","NUIT",[("a","MELANIE prépare la seringue en suivant un tuto sur son téléphone.")]+[("a","Elle hésite, recommence, lit à voix basse la notice. La lumière du frigo éclaire la pièce.")]*14),
 ("103","Int.","SALON RECEPTION","JOUR",[("a","Une scène inventée pour tester le format. Un lustre immense, des invités."),("c","AUDREY"),("d","Tout le monde est là ?")]),
]
c=canvas.Canvas(sys.argv[1],pagesize=A4)
y=H-70; page=1
def nl(h=14):
    global y,page
    y-=h
    if y<70:
        c.setFont("Courier",10); c.drawRightString(W-60,H-40,f"{page}."); c.showPage(); page+=1; y=H-70
for num,ie,decor,jn,body in scenes:
    nl(24); c.setFont("Courier-Bold",12)
    c.drawString(70,y,f"{num} {ie} {decor} {jn}")
    for kind,txt in body:
        if kind=="c":
            nl(20); c.setFont("Courier",12); c.drawString(250,y,txt)
        else:
            x=70 if kind=="a" else 160; width=70 if kind=="a" else 45
            c.setFont("Courier",12)
            words=txt.split(); line=""
            for w in words:
                if len(line)+len(w)+1>width: nl(); c.drawString(x,y,line); line=w
                else: line=(line+" "+w).strip()
            nl(); c.drawString(x,y,line)
c.setFont("Courier",10); c.drawRightString(W-60,H-40,f"{page}."); c.save()
