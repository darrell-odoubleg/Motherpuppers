// npm run check: every converted page, script and style uses only what Safari 9 has.
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const convert = require('./convert');
const ROOT = path.join(__dirname, '..');
let bad = 0;
const fail = (f, m) => { bad++; console.log(`FAIL ${f}: ${m}`); };
const es5 = (f, code) => { try { acorn.parse(code, { ecmaVersion: 5 }); } catch (e) { fail(f, `not ES5: ${e.message}`); } };
const NO = [/[;{\s]gap\s*:/, /:\s*(inline-)?grid\b/, /grid-(template|row|column|area)/, /var\(/, /[\s:(](min|max|clamp)\(/, /[;{\s]inset\s*:/, /:has\(|:is\(|:where\(|:focus-visible/, /\d[dsl]v[hw]\b/, /env\(/, /color-mix/, /aspect-ratio/, /place-/, /::backdrop/, /#[0-9a-f]{8}\b/i, /fit-content/, /-inline(-start|-end)?\s*:/];
const css = (f, code) => { const c = code.replace(/\/\*[\s\S]*?\*\//g, ''); for (const re of NO) { const m = c.match(re); if (m) fail(f, `CSS: "${c.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}"`); } };
for (const d of ['pack/public', 'public', 'hr/public', 'schedules/public']) {
  for (const n of fs.readdirSync(path.join(ROOT, d))) {
    const f = path.join(d, n), ext = path.extname(n);
    if (!['.js', '.css', '.html'].includes(ext)) continue;
    let out;
    try { out = convert[ext.slice(1)](fs.readFileSync(path.join(ROOT, f), 'utf8'), n); } catch (e) { fail(f, e.message); continue; }
    if (ext === '.js') { es5(f, out); for (const s of out.match(/style=\\?"[^"]*"/g) || []) css(f, s); }
    if (ext === '.css') css(f, out);
    if (ext === '.html') {
      for (const m of out.matchAll(/<script>([\s\S]*?)<\/script>/g)) es5(f, m[1]);
      for (const m of out.matchAll(/<style>([\s\S]*?)<\/style>/g)) css(f, m[1]);
      for (const m of out.matchAll(/style="[^"]*"/g)) css(f, m[0]);
    }
  }
}
for (const p of [require.resolve('core-js-bundle/minified.js'), require.resolve('whatwg-fetch/dist/fetch.umd.js'), require.resolve('dialog-polyfill/dist/dialog-polyfill.js'), path.join(__dirname, 'assets/old-ipad.js')]) es5(path.basename(p), fs.readFileSync(p, 'utf8'));
css('legacy.css', fs.readFileSync(path.join(__dirname, 'assets/legacy.css'), 'utf8'));
console.log(bad ? `${bad} problem(s)` : 'OK: everything converts to Safari 9 code');
process.exit(bad ? 1 : 0);
