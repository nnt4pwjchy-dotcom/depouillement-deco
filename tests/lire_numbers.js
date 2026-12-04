// Lit tests/fixtures/serie-test.numbers avec le code de l'outil (parser.js + SheetJS + numbers-colors.js)
// et écrit sur la sortie : {dep, aoa}. Utilisé par make_sheet_fixture.py.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const R = path.join(__dirname, '..');
const ctx = { window: {}, console, Uint8Array, TextDecoder, DataView, ArrayBuffer, Date, Math, JSON };
ctx.self = ctx.window; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['src/vendor/xlsx.full.min.js', 'src/parser.js', 'src/numbers-colors.js']) vm.runInContext(fs.readFileSync(path.join(R, f), 'utf8'), ctx);
const XLSX = ctx.XLSX || ctx.window.XLSX || ctx.self.XLSX, P = ctx.DepParser || ctx.self.DepParser, NC = ctx.NumbersColors || ctx.window.NumbersColors;
const buf = new Uint8Array(fs.readFileSync(path.join(R, process.argv[2] || 'tests/fixtures/serie-test.numbers')));
const dep = P.parseDepouillement(XLSX, buf, { numbersColors: (r, c) => { const t = NC.tableColors(XLSX, buf, { rows: r, cols: c }); return t ? t.colors : null; } });
const aoa = XLSX.utils.sheet_to_json(XLSX.read(buf, { type: 'array' }).Sheets[dep.sheet], { header: 1, defval: '', raw: false });
process.stdout.write(JSON.stringify({ dep, aoa }));
