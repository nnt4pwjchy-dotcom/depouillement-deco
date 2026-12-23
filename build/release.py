# Nouvelle version : numéro +1, date du jour, note, puis build des trois pages (outil hors ligne, gabarit équipe, app web docs/).
# Usage : python3 build/release.py "ce qui change"
import json, sys, subprocess, datetime
from pathlib import Path
root = Path(__file__).resolve().parents[1]
v = json.load(open(root / 'version.json', encoding='utf-8'))
v['n'] = int(v['n']) + 1
v['date'] = datetime.date.today().isoformat()
v['note'] = ' '.join(sys.argv[1:]) or v.get('note', '')
json.dump(v, open(root / 'version.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
(root / 'dist').mkdir(exist_ok=True)   # hors du dépôt
for script, out in [('build_team.py', 'dist/team-template.html'), ('build_offline.py', 'dist/Depouillement-hors-ligne.html')]:
    subprocess.run([sys.executable, str(root / 'build' / script), str(root / out)], check=True)
subprocess.run([sys.executable, str(root / 'build' / 'build_web.py'), str(root / 'docs')], check=True)
print('Version', v['n'], 'du', v['date'])
