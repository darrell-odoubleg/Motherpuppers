// One sign-in for all the Mother Puppers staff sites (cleaning, schedules, walks and the
// app.motherpuppers.net shell). A signed cookie on .motherpuppers.net carries the user id;
// each site checks it against the cleaning app's users table on every request, so turning
// someone off or changing their password signs them out everywhere.
const crypto = require('crypto');
const Database = require('better-sqlite3');

const COOKIE = 'mp_auth';
// Signed out after 15 minutes with no taps or typing. Only the pages' activity pings
// (POST /api/auth/ping) renew the cookie; their automatic refreshes don't.
const IDLE_MS = 15 * 60000;
// A site can give admins longer by passing { adminIdleMs } (the HR portal: 30 minutes).
const idleFor = (u, opts) => (u && u.is_admin && opts && opts.adminIdleMs) || IDLE_MS;
// The sites a login can be given; admins always get all of them.
// Dog walks is paused (2026-11-17) until PawPartner has an API; add 'walks' back here,
// in public/admin.js + admin.html, and the app shell tab to bring it back.
// Logins and their access are managed on the HR portal's Staff tab (hr.motherpuppers.net).
const APPS = ['cleaning', 'schedule', 'hr'];
const APP_NAMES = { walks: 'Dog walks', cleaning: 'Cleaning', schedule: 'Schedule', hr: 'the HR portal' };

function secret() {
  const s = process.env.MP_AUTH_SECRET;
  if (!s) throw new Error('MP_AUTH_SECRET is not set');
  return s;
}
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');
// A short fingerprint of the password hash: a new password makes old cookies stop working.
const passTag = (hash) => sign(`pw:${hash}`).slice(0, 12);

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function cookieOptions() {
  return {
    domain: process.env.MP_AUTH_DOMAIN || undefined,
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === '1',
  };
}

function issue(res, user) {
  const body = Buffer.from(JSON.stringify({ u: user.id, p: passTag(user.pass_hash), t: Date.now() })).toString('base64url');
  // No maxAge: a browser-session cookie, so closing the browser signs the person out.
  res.cookie(COOKIE, `${body}.${sign(body)}`, cookieOptions());
}

function clear(res) {
  res.clearCookie(COOKIE, cookieOptions());
}

function parseApps(value, isAdmin) {
  if (isAdmin) return [...APPS];
  if (value == null) return [...APPS];
  try {
    const list = JSON.parse(value);
    if (Array.isArray(list)) return APPS.filter((a) => list.includes(a));
  } catch {}
  return [...APPS];
}

// The signed-in user (without pass_hash, with .apps), or null.
function userFrom(req, res, usersDb, opts) {
  const u = signedIn(req, usersDb, opts);
  if (!u) return null;
  const { pass_hash: _, signed_out_at: __, issued_at: ___, apps, ...user } = u;
  return { ...user, apps: parseApps(apps, u.is_admin) };
}

// The users row behind a valid, not-idle cookie (with .issued_at), or null.
function signedIn(req, usersDb, opts) {
  const raw = readCookie(req, COOKIE);
  if (!raw) return null;
  const [body, mac] = raw.split('.');
  if (!body || !mac) return null;
  const good = sign(body);
  if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  let t;
  try { t = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!t || !t.t || Date.now() - t.t > IDLE_MS && !(opts && opts.adminIdleMs)) return null;
  const u = usersDb.prepare('SELECT id, name, username, color, is_admin, pass_hash, apps, signed_out_at FROM users WHERE id = ? AND active = 1').get(t.u);
  if (!u || passTag(u.pass_hash) !== t.p) return null;
  if (Date.now() - t.t > idleFor(u, opts)) return null;
  // Signed out since this cookie was issued (on this or any other phone or browser).
  if (u.signed_out_at && t.t <= u.signed_out_at) return null;
  return { ...u, issued_at: t.t };
}

// /api/auth/ping: POST when someone taps or types (restarts the 15 minutes), GET just
// checks. Pages use the 401 to switch to their sign-in screen.
function pingRoute(usersDb, opts) {
  return (req, res) => {
    res.set('Cache-Control', 'no-store');
    const u = signedIn(req, usersDb, opts);
    if (!u) return res.status(401).json({ error: 'Not signed in' });
    const at = req.method === 'POST' ? Date.now() : u.issued_at;
    if (req.method === 'POST') issue(res, u);
    // How long until the idle sign-out, so the page can warn a minute before.
    const idle = idleFor(u, opts);
    res.json({ ok: true, idle_ms: idle, left_ms: Math.max(0, at + idle - Date.now()) });
  };
}

// Middleware: 401 when signed out, or when this login isn't allowed on this site
// (with a message, which the page shows on its sign-in form).
function requireApp(usersDb, app, opts) {
  return (req, res, next) => {
    const u = userFrom(req, res, usersDb, opts);
    if (!u) return res.status(401).json({ error: 'Not signed in' });
    if (!u.apps.includes(app)) return res.status(401).json({ error: `You don't have access to ${APP_NAMES[app]}. Ask an admin.`, no_access: true });
    req.user = u;
    next();
  };
}

// Same scheme as the cleaning app's db.js (salt:scrypt64).
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(String(pw), salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(String(pw), salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const MAX_FAILS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const fails = new Map();

// POST /api/login for any of the sites. `app` is the site being signed into, or null
// for the app shell, which accepts anyone with at least one site.
function loginRoute(usersDb, app) {
  return (req, res) => {
    const now = Date.now();
    const entry = fails.get(req.ip);
    if (entry && now - entry.first < WINDOW_MS && entry.count >= MAX_FAILS) {
      return res.status(429).json({ error: 'Too many attempts — try again in 15 minutes' });
    }
    const { username, password } = req.body || {};
    const u = usersDb.prepare('SELECT id, pass_hash, is_admin, apps FROM users WHERE username = ? AND active = 1').get(String(username || '').trim());
    if (u && checkPassword(password, u.pass_hash)) {
      fails.delete(req.ip);
      const apps = parseApps(u.apps, u.is_admin);
      if (app ? !apps.includes(app) : !apps.length) {
        return res.status(403).json({ error: app ? `You don't have access to ${APP_NAMES[app]}. Ask an admin.` : "Your login isn't set up for any Mother Puppers app yet. Ask an admin." });
      }
      issue(res, u);
      return res.json({ ok: true, apps });
    }
    if (!entry || now - entry.first >= WINDOW_MS) fails.set(req.ip, { first: now, count: 1 });
    else entry.count += 1;
    res.status(401).json({ error: 'Wrong username or password' });
  };
}

// Signing out ends that person's sign-in everywhere: a home-screen app keeps its own
// cookies apart from the browser, so clearing this cookie alone would leave them signed in there.
// walks and schedules open the users table read-only, so this uses its own writable handle.
let writer = null;
function logoutRoute(usersDb, opts) {
  return (req, res) => {
    const u = userFrom(req, null, usersDb, opts);
    if (u) {
      if (!writer) {
        writer = usersDb.readonly ? new Database(usersDb.name, { fileMustExist: true, timeout: 5000 }) : usersDb;
      }
      writer.prepare('UPDATE users SET signed_out_at = ? WHERE id = ?').run(Date.now(), u.id);
    }
    clear(res);
    res.json({ ok: true });
  };
}

module.exports = { APPS, APP_NAMES, IDLE_MS, issue, clear, userFrom, pingRoute, requireApp, parseApps, hashPassword, checkPassword, loginRoute, logoutRoute };
