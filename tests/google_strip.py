# Imitation (naïve) du nettoyage de Google : retire les commentaires /* */ et // des scripts inline,
# en connaissant les chaînes ' et " mais pas les gabarits `...` ni les expressions régulières.
import re, sys
def strip_js(code):
    out=[]; i=0; n=len(code); q=None
    while i<n:
        c=code[i]
        if q:
            out.append(c)
            if c=='\\' and i+1<n: out.append(code[i+1]); i+=2; continue
            if c==q or c=='\n': q=None
            i+=1; continue
        if c in '"\'': q=c; out.append(c); i+=1; continue
        if code.startswith('/*',i):
            j=code.find('*/',i+2); i=(j+2) if j>=0 else n; continue
        if code.startswith('//',i):
            j=code.find('\n',i); i=j if j>=0 else n; continue
        out.append(c); i+=1
    return ''.join(out)
def strip_html(h):
    return re.sub(r'(<script>)(.*?)(</script>)', lambda m: m.group(1)+strip_js(m.group(2))+m.group(3), h, flags=re.S)
if __name__=='__main__':
    h=open(sys.argv[1],encoding='utf-8').read(); open(sys.argv[2],'w',encoding='utf-8').write(strip_html(h))
