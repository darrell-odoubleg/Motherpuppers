// motherpuppers.net: the public website that replaces the WordPress site (2026-12-16).
// Pages are lists of content blocks kept in SQLite (db/site.db) and drawn by render.js.
// Mother Puppers admins (the shared staff login, is_admin) edit text, prices, hours,
// reviews and photos at /admin. The contact form emails CONTACT_TO through Microsoft 365.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const multer = require('multer');
const sharp = require('sharp');
const Database = require('better-sqlite3');
const mpauth = require('../../shared/mpauth');
const { renderPage, render404, url, SITE } = require('./render');
const { sanitize, esc, safeHref } = require('./sanitize');
const { CHOOSABLE } = require('./icons');
const mail = require('./mail');
const fbfeed = require('./fbfeed');

const PORT = Number(process.env.PORT) || 5800;
const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'db');
const MEDIA_DIR = path.join(ROOT, 'media');
const PUBLIC_DIR = path.join(ROOT, 'public');
fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
// Admins stay signed in through 30 idle minutes, like the HR portal.
const AUTH = { adminIdleMs: 30 * 60000 };
// Search engines index the site only on its real address (new.motherpuppers.net is a preview).
const LIVE_HOSTS = new Set(['motherpuppers.net', 'www.motherpuppers.net']);

// ---------- database ----------
const db = new Database(path.join(DB_DIR, 'site.db'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS pages (
    slug TEXT PRIMARY KEY, name TEXT NOT NULL, parent TEXT, title TEXT, description TEXT, og_image TEXT,
    blocks TEXT NOT NULL, updated_at INTEGER, updated_by TEXT);
  CREATE TABLE IF NOT EXISTS page_versions (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL, name TEXT, title TEXT, description TEXT, blocks TEXT NOT NULL,
    saved_at INTEGER NOT NULL, saved_by TEXT);
  CREATE INDEX IF NOT EXISTS page_versions_slug ON page_versions (slug, saved_at);
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY, source TEXT NOT NULL, name TEXT NOT NULL, stars INTEGER, text TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, alt TEXT, width INTEGER, height INTEGER,
    bytes INTEGER, uploaded_at INTEGER, uploaded_by TEXT);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, name TEXT, email TEXT, phone TEXT, subject TEXT, message TEXT,
    ip TEXT, emailed INTEGER NOT NULL DEFAULT 0, error TEXT);
  CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT, what TEXT NOT NULL);
`);

function seed() {
  if (db.prepare('SELECT COUNT(*) n FROM pages').get().n) return;
  const { pages, settings } = require('./seed/pages');
  const meta = require('./seed/meta.json');
  const reviews = require('./seed/reviews.json');
  const now = Date.now();
  db.transaction(() => {
    const ins = db.prepare('INSERT INTO pages (slug, name, parent, title, description, og_image, blocks, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of pages) {
      const m = meta[p.slug || 'home'] || {};
      ins.run(p.slug, p.name, p.parent || null, m.title || `${p.name} | Mother Puppers`, m.description || '', m.og_image || null, JSON.stringify(p.blocks), now, 'Copied from WordPress');
    }
    for (const [k, v] of Object.entries(settings)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
    reviews.forEach((r, i) => db.prepare('INSERT INTO reviews (source, name, stars, text, sort) VALUES (?, ?, ?, ?, ?)').run(r.source, r.name, r.stars || 5, r.text, i));
    db.prepare('INSERT INTO activity (at, who, what) VALUES (?, ?, ?)').run(now, 'Setup', 'Pages, reviews and business details copied from the WordPress site');
  })();
}
seed();

const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
const allPages = () => db.prepare('SELECT slug, name, parent, title, description, og_image, updated_at, updated_by FROM pages').all();
const getPage = (slug) => {
  const p = db.prepare('SELECT * FROM pages WHERE slug = ?').get(slug);
  return p ? { ...p, blocks: JSON.parse(p.blocks) } : null;
};
const visibleReviews = () => db.prepare('SELECT source, name, stars, text FROM reviews WHERE hidden = 0 ORDER BY sort, id').all();
const log = (who, what) => db.prepare('INSERT INTO activity (at, who, what) VALUES (?, ?, ?)').run(Date.now(), who, what);

// ---------- users (the shared Mother Puppers logins) ----------
const users = new Database(process.env.CLEANING_DB || path.join(ROOT, '..', 'db', 'cleaning.db'), { readonly: true, fileMustExist: true, timeout: 5000 });

// ---------- app ----------
const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(compression());

const isLive = (req) => LIVE_HOSTS.has(String(req.hostname || '').toLowerCase());
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "img-src 'self' data: blob: https:", "font-src 'self' https://fonts.gstatic.com",
    "frame-src https://www.facebook.com https://maps.google.com https://www.google.com", "connect-src 'self' https://maps.googleapis.com https://*.googleapis.com https://maps.gstatic.com", "worker-src blob:",
    "frame-ancestors 'self'", "form-action 'self'", "base-uri 'self'", "object-src 'none'",
  ].join('; '));
  if (!isLive(req)) res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// www → bare domain, like the WordPress site.
app.use((req, res, next) => {
  if (String(req.hostname).toLowerCase() === 'www.motherpuppers.net') return res.redirect(301, `https://motherpuppers.net${req.originalUrl}`);
  next();
});

const long = { maxAge: '30d', immutable: false, fallthrough: true };
app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d' }));
app.use('/wp-content', express.static(path.join(PUBLIC_DIR, 'wp-content'), long));
app.use('/media', express.static(MEDIA_DIR, long));
app.use('/admin-assets', express.static(path.join(PUBLIC_DIR, 'admin'), { maxAge: 0 }));

// ---------- search engines ----------
app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  if (!isLive(req)) return res.send('User-agent: *\nDisallow: /\n');
  res.send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
});
app.get(['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml', '/page-sitemap.xml'], (req, res) => {
  if (req.path !== '/sitemap.xml') return res.redirect(301, '/sitemap.xml');
  const rows = allPages().sort((a, b) => (a.slug === '' ? -1 : b.slug === '' ? 1 : a.slug.localeCompare(b.slug)));
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map((p) => `  <url><loc>${SITE}${url(p.slug)}</loc><lastmod>${new Date(p.updated_at || Date.now()).toISOString().slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
});

// ---------- old WordPress addresses ----------
const OLD = { contact: 'contacts', 'contact-us': 'contacts', 'about-us': 'about', faqs: 'faq', 'privacy': 'privacy-policy', terms: 'terms-and-conditions', 'terms-of-service': 'terms-and-conditions', 'bubble-lick': 'bubble', 'etta-says': 'etta', hill: 'hills', "hills-science-diet": 'hills' };
app.get(['/wp-admin', '/wp-admin/*', '/wp-login.php'], (req, res) => res.redirect(302, '/admin'));
app.get(['/feed', '/feed/', '/comments/feed/', '/index.php', '/home', '/home/'], (req, res) => res.redirect(301, '/'));
app.all(['/xmlrpc.php', '/wp-json*', '/wp-includes/*', '/wp-content/plugins/*', '/wp-content/themes/*'], (req, res) => res.status(410).type('text/plain').send('Gone'));

// ---------- contact form ----------
const sentBy = new Map(); // ip → [timestamps], 5 messages an hour
app.post('/contact/send', express.urlencoded({ extended: false, limit: '40kb' }), express.json({ limit: '40kb' }), async (req, res) => {
  const wantsJson = /json/.test(req.get('accept') || '') || req.is('json');
  const done = (status, msg, ok) => (wantsJson ? res.status(status).json(ok ? { ok: true, message: msg } : { error: msg }) : res.redirect(303, `/contacts/?${ok ? 'sent=1' : 'error=1'}#contact`));
  const b = req.body || {};
  const clip = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
  const v = { first: clip(b.first, 80), last: clip(b.last, 80), email: clip(b.email, 160), phone: clip(b.phone, 40), subject: clip(b.subject, 150), message: clip(b.message, 5000) };
  // Bots: the hidden "website" box is filled, or the form came back faster than a person types.
  const started = Number(b.t) || 0;
  if (b.website || (started && Date.now() - started < 2500)) return done(200, 'Thanks! Your message was sent.', true);
  if (!v.first || !v.email || !v.message) return done(400, 'Please fill in your first name, email address and message.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) return done(400, 'Please check your email address.');
  const now = Date.now();
  const recent = (sentBy.get(req.ip) || []).filter((t) => now - t < 3600000);
  if (recent.length >= 5) return done(429, `You've sent several messages already. Please call us at 406.401.PAWS (7297).`);
  sentBy.set(req.ip, [...recent, now]);

  const name = `${v.first} ${v.last}`.trim();
  const id = db.prepare('INSERT INTO messages (at, name, email, phone, subject, message, ip) VALUES (?, ?, ?, ?, ?, ?, ?)').run(now, name, v.email, v.phone, v.subject, v.message, req.ip).lastInsertRowid;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:600px">
<h2 style="color:#7357a4;margin:0 0 10px">Website message from ${esc(name)}</h2>
<table style="border-collapse:collapse;margin-bottom:12px">
<tr><td style="padding:2px 12px 2px 0;color:#777">Name</td><td>${esc(name)}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#777">Email</td><td><a href="mailto:${esc(v.email)}">${esc(v.email)}</a></td></tr>
${v.phone ? `<tr><td style="padding:2px 12px 2px 0;color:#777">Phone</td><td><a href="tel:${esc(v.phone.replace(/[^\d+]/g, ''))}">${esc(v.phone)}</a></td></tr>` : ''}
${v.subject ? `<tr><td style="padding:2px 12px 2px 0;color:#777">Subject</td><td>${esc(v.subject)}</td></tr>` : ''}
</table>
<div style="white-space:pre-wrap;border-left:4px solid #7357a4;padding:8px 12px;background:#f6f3fa">${esc(v.message)}</div>
<p style="color:#777;font-size:13px">Sent from the contact form on motherpuppers.net. Reply to this email to answer ${esc(v.first)}.</p></div>`;
  try {
    await mail.send({ to: process.env.CONTACT_TO, replyTo: { address: v.email, name }, subject: `Website message: ${v.subject || name}`, html });
    db.prepare('UPDATE messages SET emailed = 1 WHERE id = ?').run(id);
    done(200, "Thanks! Your message was sent. We'll get back to you soon.", true);
  } catch (e) {
    console.error('contact email', e.message);
    db.prepare('UPDATE messages SET error = ? WHERE id = ?').run(String(e.message).slice(0, 300), id);
    // The message is kept (admins see it under Messages), so the visitor still gets a thank-you.
    done(200, "Thanks! We got your message. If it's urgent, please call 406.401.PAWS (7297).", true);
  }
});

// ---------- admin ----------
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api', express.json({ limit: '2mb' }));
app.post('/api/login', mpauth.loginRoute(users, null));
app.post('/api/logout', mpauth.logoutRoute(users, AUTH));
app.all('/api/auth/ping', mpauth.pingRoute(users, AUTH));

function requireAdmin(req, res, next) {
  const u = mpauth.userFrom(req, res, users, AUTH);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  if (!u.is_admin) return res.status(403).json({ error: 'Only Mother Puppers admins can edit the website.', no_access: true });
  req.user = u;
  next();
}
app.get(['/admin', '/admin/'], (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(PUBLIC_DIR, 'admin', 'index.html')); });

const A = express.Router();
A.use(requireAdmin);
A.get('/me', (req, res) => res.json({ name: req.user.name, id: req.user.id }));

A.get('/state', (req, res) => {
  const pages = allPages().map((p) => ({ ...p, versions: db.prepare('SELECT COUNT(*) n FROM page_versions WHERE slug = ?').get(p.slug).n }));
  res.json({
    me: { name: req.user.name },
    settings: getSettings(),
    pages,
    reviews: db.prepare('SELECT * FROM reviews ORDER BY sort, id').all(),
    unread: db.prepare('SELECT COUNT(*) n FROM messages WHERE at > ?').get(Date.now() - 7 * 864e5).n,
    icons: CHOOSABLE,
    mail_ready: mail.ready(),
  });
});

// Every block type, with the fields it may keep. Anything else is dropped on save.
const STR = (n) => ['str', n], RICH = ['rich'], IMG = ['img'], NUM = ['num'], BOOL = ['bool'];
const LIST = (fields) => ['list', fields], LINES = ['lines'];
const SCHEMA = {
  intro: { heading: STR(200), image: IMG, image_alt: STR(300), subheading: STR(200), text: RICH, small: BOOL, style: STR(10) },
  heading: { text: STR(300), level: NUM, style: STR(10), align: STR(10) },
  text: { html: RICH, align: STR(10) },
  image: { src: IMG, alt: STR(300), size: STR(10) },
  services: { heading: STR(200), items: LIST({ icon: STR(20), title: STR(100), text: STR(600), link: STR(300), link_label: STR(40) }) },
  features: { heading: STR(200), style: STR(10), items: LIST({ icon: STR(20), title: STR(120), text: STR(1200) }) },
  list: { heading: STR(200), icon: STR(10), items: LINES },
  prices: { items: LIST({ name: STR(150), price: STR(80) }), note: STR(300) },
  cta: { heading: STR(200), join_label: STR(40) },
  gallery: { heading: STR(200), tall: BOOL, images: LIST({ src: IMG, alt: STR(300) }) },
  team: { heading: STR(200), people: LIST({ name: STR(80), role: STR(80), photo: IMG, bio_photo: IMG, bio: RICH }) },
  accordion: { items: LIST({ title: STR(200), body: RICH }) },
  hours: {},
  brands: { items: LIST({ image: IMG, alt: STR(200), title: STR(200), text: STR(600), link: STR(300) }) },
  brand: { image: IMG, alt: STR(200), link: STR(300), heading: STR(200), text: RICH },
  reviews: { image: IMG, image_alt: STR(300) },
  facebook: { heading: STR(200) },
  map: {},
  contact: { heading: STR(200), subheading: STR(300), text: RICH },
};
const imgOk = (s) => { const v = String(s || '').trim(); return /^\/(wp-content|media)\/[\w\-./%]+$/.test(v) && !v.includes('..') ? v : /^https:\/\/[^\s"'<>]+$/.test(v) ? v : ''; };
function clean(value, spec) {
  const [kind, n] = spec;
  if (kind === 'str') return String(value == null ? '' : value).slice(0, n);
  if (kind === 'rich') return sanitize(String(value || '').slice(0, 60000));
  if (kind === 'img') return imgOk(value);
  if (kind === 'num') return Number(value) || 0;
  if (kind === 'bool') return !!value;
  if (kind === 'lines') return (Array.isArray(value) ? value : []).slice(0, 60).map((t) => sanitize(String(t || '').slice(0, 1000)).replace(/^<p>|<\/p>$/g, '')).filter(Boolean);
  if (kind === 'list') return (Array.isArray(value) ? value : []).slice(0, 60).map((it) => cleanFields(it || {}, n));
  return null;
}
function cleanFields(obj, fields) {
  const out = {};
  for (const [k, spec] of Object.entries(fields)) {
    let v = clean(obj[k], spec);
    if (k === 'link' && v) v = safeHref(v) || '';
    out[k] = v;
  }
  return out;
}
function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) throw new Error('blocks must be a list');
  return blocks.slice(0, 80).filter((b) => b && SCHEMA[b.type]).map((b) => ({ type: b.type, ...cleanFields(b, SCHEMA[b.type]) }));
}
function pageFrom(body, slug) {
  const cur = getPage(slug);
  if (!cur) return null;
  return {
    ...cur,
    name: String(body.name || cur.name).trim().slice(0, 60) || cur.name,
    title: String(body.title ?? cur.title).trim().slice(0, 120),
    description: String(body.description ?? cur.description).trim().slice(0, 320),
    blocks: cleanBlocks(body.blocks),
  };
}

A.get('/pages/:slug', (req, res) => {
  const slug = req.params.slug === 'home' ? '' : req.params.slug;
  const p = getPage(slug);
  if (!p) return res.status(404).json({ error: 'No such page' });
  p.versions = db.prepare('SELECT id, saved_at, saved_by FROM page_versions WHERE slug = ? ORDER BY saved_at DESC LIMIT 30').all(slug);
  res.json(p);
});
A.put('/pages/:slug', (req, res) => {
  const slug = req.params.slug === 'home' ? '' : req.params.slug;
  let p;
  try { p = pageFrom(req.body || {}, slug); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!p) return res.status(404).json({ error: 'No such page' });
  const cur = getPage(slug);
  if (req.body.base && cur.updated_at && Number(req.body.base) !== cur.updated_at) {
    return res.status(409).json({ error: `${cur.updated_by || 'Someone'} saved this page after you opened it. Reload it to see their changes, then make yours again.` });
  }
  const now = Date.now();
  db.transaction(() => {
    // Keep the version being replaced, so it can be put back.
    db.prepare('INSERT INTO page_versions (slug, name, title, description, blocks, saved_at, saved_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(slug, cur.name, cur.title, cur.description, JSON.stringify(cur.blocks), cur.updated_at || now, cur.updated_by);
    db.prepare('UPDATE pages SET name = ?, title = ?, description = ?, blocks = ?, updated_at = ?, updated_by = ? WHERE slug = ?')
      .run(p.name, p.title, p.description, JSON.stringify(p.blocks), now, req.user.name, slug);
    // Keep the last 50 versions of each page.
    db.prepare('DELETE FROM page_versions WHERE slug = ? AND id NOT IN (SELECT id FROM page_versions WHERE slug = ? ORDER BY saved_at DESC LIMIT 50)').run(slug, slug);
  })();
  log(req.user.name, `Saved the ${p.name} page`);
  res.json({ ok: true, updated_at: now });
});
A.get('/pages/:slug/versions/:id', (req, res) => {
  const slug = req.params.slug === 'home' ? '' : req.params.slug;
  const v = db.prepare('SELECT * FROM page_versions WHERE id = ? AND slug = ?').get(req.params.id, slug);
  if (!v) return res.status(404).json({ error: 'No such version' });
  res.json({ ...v, blocks: JSON.parse(v.blocks) });
});
// A page drawn from unsaved edits, for the editor's preview pane.
A.post('/preview/:slug', (req, res) => {
  const slug = req.params.slug === 'home' ? '' : req.params.slug;
  let p;
  try { p = pageFrom(req.body || {}, slug); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!p) return res.status(404).json({ error: 'No such page' });
  res.type('html').send(renderPage(p, allPages(), getSettings(), { reviews: visibleReviews(), noindex: true }));
});

// Business details and hours.
const SETTING_KEYS = {
  business_name: STR(80), legal_name: STR(120), tagline: STR(120), street: STR(120), city: STR(80), state: STR(20), zip: STR(20),
  phone_display: STR(40), phone_short: STR(30), phone_tel: STR(20), email: STR(120), maps_url: STR(300), booking_url: STR(300),
  facebook_url: STR(300), instagram_url: STR(300), google_reviews_url: STR(500), google_rating: STR(5), google_review_count: STR(8), facebook_rating: STR(5),
  logo: IMG, copyright_year: STR(4), hours_business: ['plain'], hours_dropoff: ['plain'], holidays: ['plain'], holidays_note: STR(300), paws: ['plain'],
};
A.put('/settings', (req, res) => {
  const b = req.body || {};
  const changed = [];
  db.transaction(() => {
    for (const [k, spec] of Object.entries(SETTING_KEYS)) {
      if (!(k in b)) continue;
      let v = spec[0] === 'plain' ? (Array.isArray(b[k]) ? b[k] : String(b[k] || '').split('\n')).map((s) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 30) : clean(b[k], spec);
      if (/_url$/.test(k) && v) v = /^https:\/\//.test(v) ? v : '';
      if (k === 'phone_tel') v = String(v).replace(/[^\d]/g, '');
      if (k === 'logo' && !v) continue;
      const before = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
      if (before && before.value === JSON.stringify(v)) continue;
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
      changed.push(k);
    }
    // Opening hours for Google come from the business hours lines ("Monday - Friday: 7:30 AM - 6:00 PM").
    if (changed.includes('hours_business')) {
      const oh = parseHours(getSettings().hours_business);
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('opening_hours', JSON.stringify(oh));
    }
  })();
  if (changed.length) log(req.user.name, `Changed business details: ${changed.join(', ').replace(/_/g, ' ')}`);
  res.json({ ok: true, changed });
});
function parseHours(lines) {
  const D = { monday: 'Mo', tuesday: 'Tu', wednesday: 'We', thursday: 'Th', friday: 'Fr', saturday: 'Sa', sunday: 'Su' };
  const t24 = (t) => { const m = String(t).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/i); if (!m) return null; let h = Number(m[1]) % 12; if (/p/i.test(m[3])) h += 12; return `${String(h).padStart(2, '0')}:${m[2] || '00'}`; };
  const out = [];
  for (const line of lines || []) {
    const m = String(line).match(/^([a-z]+)(?:\s*[-–]\s*([a-z]+))?\s*:\s*(.+?)\s*[-–]\s*(.+)$/i);
    if (!m || !D[m[1].toLowerCase()]) continue;
    const opens = t24(m[3]), closes = t24(m[4]);
    if (!opens || !closes) continue;
    const days = m[2] && D[m[2].toLowerCase()] ? `${D[m[1].toLowerCase()]}-${D[m[2].toLowerCase()]}` : D[m[1].toLowerCase()];
    out.push({ days, opens, closes });
  }
  return out;
}

// Reviews (a saved copy, shown on the home page).
A.put('/reviews', (req, res) => {
  const list = Array.isArray(req.body && req.body.reviews) ? req.body.reviews.slice(0, 100) : null;
  if (!list) return res.status(400).json({ error: 'reviews must be a list' });
  db.transaction(() => {
    db.prepare('DELETE FROM reviews').run();
    list.forEach((r, i) => {
      const name = String(r.name || '').trim().slice(0, 80), text = String(r.text || '').trim().slice(0, 3000);
      if (!name || !text) return;
      db.prepare('INSERT INTO reviews (source, name, stars, text, sort, hidden) VALUES (?, ?, ?, ?, ?, ?)')
        .run(r.source === 'Facebook' ? 'Facebook' : 'Google', name, Math.min(5, Math.max(1, Number(r.stars) || 5)), text, i, r.hidden ? 1 : 0);
    });
  })();
  log(req.user.name, 'Saved the reviews');
  res.json({ ok: true });
});

// Photos: uploads are resized (max 2000 px), turned the right way up and saved as JPEG/PNG under /media.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 20 } });
A.post('/media', upload.array('files', 20), async (req, res) => {
  const out = [];
  for (const f of req.files || []) {
    try {
      const img = sharp(f.buffer, { failOn: 'error' }).rotate();
      const meta = await img.metadata();
      if (!['jpeg', 'png', 'webp', 'gif', 'heif', 'avif', 'tiff'].includes(meta.format)) throw new Error('not a picture');
      const keepPng = meta.format === 'png' && meta.hasAlpha;
      const resized = img.resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true });
      const buf = keepPng ? await resized.png({ compressionLevel: 9 }).toBuffer() : await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      const info = await sharp(buf).metadata();
      const d = new Date();
      const dir = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      fs.mkdirSync(path.join(MEDIA_DIR, dir), { recursive: true });
      const base = (path.parse(f.originalname).name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'photo').slice(0, 50);
      const name = `${base}-${crypto.randomBytes(3).toString('hex')}.${keepPng ? 'png' : 'jpg'}`;
      fs.writeFileSync(path.join(MEDIA_DIR, dir, name), buf);
      const p = `/media/${dir}/${name}`;
      const alt = String((req.body && req.body.alt) || '').slice(0, 300);
      db.prepare('INSERT INTO media (path, alt, width, height, bytes, uploaded_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p, alt, info.width, info.height, buf.length, Date.now(), req.user.name);
      out.push({ path: p, width: info.width, height: info.height });
    } catch (e) {
      out.push({ error: `${f.originalname}: this isn't a picture we can use (${e.message})` });
    }
  }
  const good = out.filter((o) => o.path).length;
  if (good) log(req.user.name, `Uploaded ${good} photo${good === 1 ? '' : 's'}`);
  res.json({ files: out });
});
// Every picture: uploads first, then the ones copied from WordPress.
let wpList = null;
function wpImages() {
  if (wpList) return wpList;
  const root = path.join(PUBLIC_DIR, 'wp-content', 'uploads');
  const out = [];
  const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(jpe?g|png|webp|gif)$/i.test(e.name) && !/-(32x32|180x180|192x192|270x270)\./.test(e.name)) out.push({ path: `/wp-content/uploads/${path.relative(root, f).split(path.sep).join('/')}`, mtime: fs.statSync(f).mtimeMs }); } };
  walk(root);
  wpList = out.sort((a, b) => b.mtime - a.mtime).map((o) => ({ path: o.path, from: 'WordPress' }));
  return wpList;
}
A.get('/media', (req, res) => {
  const up = db.prepare('SELECT path, alt, width, height, uploaded_at, uploaded_by FROM media ORDER BY uploaded_at DESC').all().map((m) => ({ ...m, from: 'Uploaded' }));
  res.json({ media: [...up, ...wpImages()] });
});
A.delete('/media', (req, res) => {
  const p = String(req.query.path || '');
  const row = db.prepare('SELECT * FROM media WHERE path = ?').get(p);
  if (!row) return res.status(404).json({ error: 'Only uploaded photos can be deleted' });
  const used = allPages().filter((pg) => db.prepare('SELECT blocks FROM pages WHERE slug = ?').get(pg.slug).blocks.includes(p)).map((pg) => pg.name);
  if (used.length) return res.status(409).json({ error: `This photo is still used on: ${used.join(', ')}. Take it off those pages first.` });
  const file = path.join(MEDIA_DIR, p.replace(/^\/media\//, ''));
  if (file.startsWith(MEDIA_DIR + path.sep) && fs.existsSync(file)) fs.unlinkSync(file);
  db.prepare('DELETE FROM media WHERE id = ?').run(row.id);
  log(req.user.name, `Deleted a photo (${path.basename(p)})`);
  res.json({ ok: true });
});

A.post('/facebook/refresh', async (req, res) => {
  try { const f = await fbfeed.refresh({ db, mediaDir: MEDIA_DIR, pageUrl: getSettings().facebook_url }); res.json({ ok: true, posts: f.posts.length }); }
  catch (e) { res.status(502).json({ error: `Couldn't read the Facebook posts: ${e.message}` }); }
});
A.get('/messages', (req, res) => res.json({ messages: db.prepare('SELECT id, at, name, email, phone, subject, message, emailed, error FROM messages ORDER BY at DESC LIMIT 300').all() }));
A.delete('/messages/:id', (req, res) => { db.prepare('DELETE FROM messages WHERE id = ?').run(req.params.id); res.json({ ok: true }); });
A.get('/activity', (req, res) => res.json({ activity: db.prepare('SELECT at, who, what FROM activity ORDER BY at DESC LIMIT 300').all() }));
app.use('/api/admin', A);

// ---------- public pages ----------
app.get('*', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path;
  // Addresses without the trailing slash, or with WordPress's old names, move to the real one.
  const m = p.match(/^\/([a-z0-9-]+)\/?$/i);
  if (m) {
    const want = OLD[m[1].toLowerCase()] || m[1].toLowerCase();
    if (getPage(want) && (want !== m[1] || !p.endsWith('/'))) {
      const qs = req.originalUrl.slice(req.path.length);
      return res.redirect(301, `/${want}/${qs}`);
    }
  }
  const slug = p === '/' ? '' : m && p.endsWith('/') ? m[1] : null;
  // WordPress's ?p=123 / ?page_id=123 links go to the home page.
  if (p === '/' && (req.query.p || req.query.page_id)) return res.redirect(301, '/');
  const page = slug != null ? getPage(slug) : null;
  const s = getSettings();
  const pages = allPages();
  if (!page) return res.status(404).send(render404(pages, s, {}));
  res.set('Cache-Control', 'public, max-age=60');
  res.send(renderPage(page, pages, s, { reviews: visibleReviews(), noindex: !isLive(req) }));
});

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong' });
});

app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-site on ${PORT}`));
// Facebook posts for the home page, refreshed every 3 hours.
fbfeed.start(() => ({ db, mediaDir: MEDIA_DIR, pageUrl: getSettings().facebook_url }));
