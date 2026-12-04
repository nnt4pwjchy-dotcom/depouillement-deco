/* Diagnostic de la page équipe : étapes de démarrage et erreurs techniques, affichées si la page ne démarre pas
   (au bout de 20 s, sauf pendant la saisie du code) ou dès qu'une erreur survient. */
(function () {
  var steps = [], errors = [], t0 = Date.now(), box = null, done = false, timer = null;
  function show() {
    if (done && !errors.length) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', show); return; }
    if (!box) {
      box = document.createElement('div');
      box.setAttribute('style', 'position:fixed;left:8px;right:8px;bottom:8px;z-index:99;background:#fff4ec;color:#5a2500;border:1px solid #e0a37a;border-radius:10px;padding:10px 12px;font:13px/1.4 -apple-system,Helvetica,Arial,sans-serif;max-height:45vh;overflow:auto;white-space:pre-wrap;word-break:break-word;user-select:text;-webkit-user-select:text');
      box.id = 'diagbox';
      document.body.appendChild(box);
    }
    box.textContent = 'Diagnostic (à copier et à envoyer) :\n' + navigator.userAgent + '\n\nÉtapes :\n' + steps.join('\n') + (errors.length ? '\n\nErreurs :\n' + errors.join('\n') : '');
  }
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(function () { var last = steps[steps.length - 1] || ''; if (!done && last.indexOf('écran du code') < 0) show(); }, 20000);
  }
  window.__diagStep = function (m) {
    steps.push(((Date.now() - t0) / 1000).toFixed(1) + ' s  ' + m);
    if (/^déchiffré/.test(m)) arm();
    if (m === 'prêt') { done = true; clearTimeout(timer); if (box && !errors.length) { box.remove(); box = null; } }
    else if (box) show();
  };
  var sourceShown = false;
  function scriptsSummary() {
    try {
      var list = document.getElementsByTagName('script'), out = [];
      for (var i = 0; i < list.length; i++) { var sc = list[i]; out.push((sc.src ? 'externe ' + String(sc.src).slice(-30) : (sc.type || 'js') + ' ' + sc.text.length + ' car. « ' + sc.text.replace(/\s+/g, ' ').slice(0, 30) + ' »')); }
      return out.join('\n');
    } catch (x) { return 'liste indisponible'; }
  }
  function showSource(e) {
    if (sourceShown || !e.lineno) return; sourceShown = true;
    var add = function (txt) {
      var lines = txt.split('\n'), l = lines[e.lineno - 1] || '', c = e.colno || 1;
      errors.push('Code reçu, ligne ' + e.lineno + ' (' + lines.length + ' lignes au total) :\n…' + l.slice(Math.max(0, c - 120), c + 60) + '…\n' + new Array(Math.min(120, c - 1) + 2).join(' ') + '^');
      errors.push('Scripts présents :\n' + scriptsSummary());
      show();
    };
    try {
      fetch(e.filename || location.href, { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(add, function () { add(document.documentElement.outerHTML); });
    } catch (x) { add(document.documentElement.outerHTML); }
  }
  window.addEventListener('error', function (e) { errors.push((e.message || 'erreur') + (e.filename ? ' (' + String(e.filename).slice(-40) + ':' + e.lineno + ':' + e.colno + ')' : '')); show(); if (/SyntaxError/.test(e.message || '')) showSource(e); });
  window.addEventListener('unhandledrejection', function (e) { var r = e.reason; errors.push('Promesse : ' + (r && (r.message || r))); show(); });
  arm();
  window.__diagStep('script de diagnostic chargé');
})();
