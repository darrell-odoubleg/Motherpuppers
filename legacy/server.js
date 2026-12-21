// The Pack, Cleaning, HR and Schedule for old iPads (first iPad mini: iOS 9, Safari 9).
// nginx sends only old iPads/iPhones here (map $mp_old in conf.d/mp-legacy.conf), and only for the
// pages, scripts and styles. /api/ always goes to the real apps, and everyone else never comes here.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const express = require('express');
const convert = require('./convert');

const PORT = process.env.PORT || 6200;
const ROOT = path.join(__dirname, '..');
const SITES = {
  'thepack.motherpuppers.net': { dir: 'pack/public', spa: true, csp: "frame-ancestors 'none'" },
  'cleaning.motherpuppers.net': { dir: 'public', pages: { '/admin': 'admin.html' } },
  'hr.motherpuppers.net': { dir: 'hr/public', spa: true, csp: "frame-ancestors 'self' https://app.motherpuppers.net" },
  'schedules.motherpuppers.net': { dir: 'schedules/public', spa: true },
};

const cache = new Map();   // key -> { stamp, body, gz, etag }
function built(key, files, make) {
  const stamp = files.map((f) => fs.statSync(f).mtimeMs).join();
  const hit = cache.get(key);
  if (hit && hit.stamp === stamp) return hit;
  const body = Buffer.from(make());
  const item = { stamp, body, gz: zlib.gzipSync(body), etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"` };
  cache.set(key, item);
  return item;
}
function reply(req, res, type, cc, item) {
  res.set({ 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': cc, ETag: item.etag, Vary: 'Accept-Encoding, User-Agent' });
  if (req.fresh) return res.status(304).end();
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return res.set('Content-Encoding', 'gzip').end(item.gz);
  res.end(item.body);
}
const CONVERTERS = { '.js': [convert.js, 'application/javascript'], '.css': [convert.css, 'text/css'], '.html': [convert.html, 'text/html'] };
function sendConverted(req, res, file) {
  const ext = path.extname(file), [fn, type] = CONVERTERS[ext];
  reply(req, res, type, ext === '.html' ? 'no-store' : 'no-cache', built(file, [file], () => fn(fs.readFileSync(file, 'utf8'), path.basename(file))));
}

const POLYFILLS = [
  require.resolve('core-js-bundle/minified.js'),
  require.resolve('whatwg-fetch/dist/fetch.umd.js'),
  require.resolve('dialog-polyfill/dist/dialog-polyfill.js'),
  path.join(__dirname, 'assets/old-ipad.js'),
];
const DIALOG_CSS = [require.resolve('dialog-polyfill/dist/dialog-polyfill.css')];
const STYLES = [path.join(__dirname, 'assets/legacy.css')];
const joined = (files, sep) => files.map((f) => fs.readFileSync(f, 'utf8').replace(/\/\/# sourceMappingURL=.*$/gm, '')).join(sep);

const app = express();
app.disable('x-powered-by');
app.get('/__legacy/polyfills.js', (req, res) => reply(req, res, 'application/javascript', 'no-cache', built('poly', POLYFILLS, () => joined(POLYFILLS, '\n;\n'))));
app.get('/__legacy/dialog.css', (req, res) => reply(req, res, 'text/css', 'no-cache', built('dialog', DIALOG_CSS, () => joined(DIALOG_CSS, '\n'))));
app.get('/__legacy/legacy.css', (req, res) => reply(req, res, 'text/css', 'no-cache', built('css', STYLES, () => joined(STYLES, '\n'))));

app.get('*', (req, res, next) => {
  const site = SITES[String(req.headers.host || '').split(':')[0]];
  if (!site) return res.status(404).type('text').send('Not found');
  const dir = path.join(ROOT, site.dir);
  res.set('X-Content-Type-Options', 'nosniff');
  if (site.csp) res.set('Content-Security-Policy', site.csp);
  const rel = (site.pages && site.pages[req.path]) || (req.path === '/' ? 'index.html' : null);
  if (rel) return sendConverted(req, res, path.join(dir, rel));
  let p;
  try { p = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
  if (p.includes('\0') || p.split('/').some((s) => s.startsWith('.'))) return res.status(404).end();
  const file = path.join(dir, p);
  if (file.startsWith(dir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    if (CONVERTERS[path.extname(file)]) return sendConverted(req, res, file);
    return res.sendFile(file, { maxAge: '1d' }, next);
  }
  if (site.spa) return sendConverted(req, res, path.join(dir, 'index.html'));
  res.status(404).type('text').send('Not found');
});
app.use((err, req, res, next) => { console.error(err); if (!res.headersSent) res.status(500).type('text').send('Something went wrong'); });   // eslint-disable-line no-unused-vars

if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-legacy on 127.0.0.1:${PORT}`));
module.exports = app;
