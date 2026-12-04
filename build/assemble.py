# Assemble src/app/ (gabarit + styles + scripts) en une seule page, identique à l'ancien src/index.html.
# Les fichiers de src/app/css et src/app/js sont pris dans l'ordre alphabétique : le préfixe numérique fixe l'ordre.
# L'ordre compte : les règles CSS de fin écrasent celles du début, et le code JS forme une seule fonction.
import os, sys, glob, json, shutil, subprocess, tempfile

def assemble(root):
    app = os.path.join(root, 'src', 'app')
    shell = open(os.path.join(app, 'shell.html'), encoding='utf-8').read()
    css = ''.join(open(f, encoding='utf-8').read() for f in sorted(glob.glob(os.path.join(app, 'css', '*.css'))))
    js = ''.join(open(f, encoding='utf-8').read() for f in sorted(glob.glob(os.path.join(app, 'js', '*.js'))))
    assert shell.count('<!--@css-->\n') == 1 and shell.count('<!--@js-->\n') == 1, 'repères @css / @js manquants dans shell.html'
    v = json.load(open(os.path.join(root, 'version.json'), encoding='utf-8'))
    js = js.replace('__APP_VERSION_N__', str(v['n'])).replace('__APP_VERSION_DATE__', v['date'])
    check_js(js)
    return shell.replace('<!--@css-->\n', css).replace('<!--@js-->\n', js)

def check_js(js):
    # contrôle de syntaxe avec Node s'il est installé : le build s'arrête sur une faute de frappe
    node = shutil.which('node')
    if not node: return
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write('(() => {\n' + js + '\n})();\n'); path = f.name
    r = subprocess.run([node, '--check', path], capture_output=True, text=True)
    os.unlink(path)
    if r.returncode: raise SystemExit('Erreur de syntaxe dans src/app/js :\n' + r.stderr)

if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
    out = assemble(root)
    if len(sys.argv) > 1: open(sys.argv[1], 'w', encoding='utf-8').write(out)
    print('ok', len(out))
