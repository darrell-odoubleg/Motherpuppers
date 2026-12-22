// hr.motherpuppers.net: the Mother Puppers HR portal. Staff sign in with the cleaning
// app's logins (shared/mpauth.js); any active login can use it. Cleaning admins
// (is_admin) are HR admins.
//
// Staff: time-off requests (2026-12-15), handbook/policies with sign-off, their own
// contact + emergency info, their certificates, and a staff directory.
// Admins also: upload policies and see who
// has signed, and keep employee records (position, hire date, pay, private notes, files).
//
// On purpose this keeps no SSNs, bank details or tax forms: those stay with payroll.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const mpauth = require('../../shared/mpauth');
// Admins (Darrell, Tammie) are signed out after 30 idle minutes here; everyone else after 15.
const AUTH = { adminIdleMs: 30 * 60000 };
const pawpartner = require('./pawpartner');
const signedCopies = require('./signed');
const mw4Forms = require('./mw4');
const i9Forms = require('./i9');
const exitForms = require('./exitform');
const notify = require('./notify');
const timeoffMod = require('./timeoff');
const noticesMod = require('./notices');
const adminNotesMod = require('./adminnotes');

const PORT = Number(process.env.PORT) || 5300;
const TZ = process.env.TZ_NAME || 'America/Denver';
const DB_DIR = path.join(__dirname, '..', 'db');
const FILE_DIR = path.join(DB_DIR, 'files');
fs.mkdirSync(FILE_DIR, { recursive: true });

const db = new Database(path.join(DB_DIR, 'hr.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS profiles (
    user_id INTEGER PRIMARY KEY,
    legal_name TEXT, phone TEXT, email TEXT, address TEXT, birthday TEXT,
    emergency_name TEXT, emergency_phone TEXT, emergency_relation TEXT,
    shirt_size TEXT,
    share_contact INTEGER NOT NULL DEFAULT 1,   -- phone/email shown in the staff directory
    updated_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS employment (
    user_id INTEGER PRIMARY KEY,
    position TEXT, hire_date TEXT, emp_type TEXT, status TEXT,
    pay_rate_cents INTEGER, pay_unit TEXT,     -- admin only
    end_date TEXT,
    updated_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS notes (            -- admin only: reviews, write-ups, praise
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, body TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, description TEXT, category TEXT,
    file TEXT NOT NULL, orig_name TEXT NOT NULL, size INTEGER NOT NULL,
    requires_ack INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,         -- a new file = a new version = sign again
    archived INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS acks (
    doc_id INTEGER NOT NULL REFERENCES documents(id),
    user_id INTEGER NOT NULL, version INTEGER NOT NULL,
    typed_name TEXT NOT NULL, ip TEXT, at INTEGER NOT NULL,
    UNIQUE (doc_id, user_id, version)
  );
  CREATE TABLE IF NOT EXISTS doc_versions (    -- every file a document has had, so a signature points at what was signed
    doc_id INTEGER NOT NULL REFERENCES documents(id), version INTEGER NOT NULL,
    file TEXT NOT NULL, orig_name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (doc_id, version)
  );
  CREATE TABLE IF NOT EXISTS doc_assignees (   -- documents meant for particular people (documents.assign_all = 0)
    doc_id INTEGER NOT NULL REFERENCES documents(id), user_id INTEGER NOT NULL,
    PRIMARY KEY (doc_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS staff_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, title TEXT NOT NULL,
    file TEXT NOT NULL, orig_name TEXT NOT NULL, size INTEGER NOT NULL,
    expires TEXT,                               -- e.g. Pet CPR certificate
    staff_visible INTEGER NOT NULL DEFAULT 1,
    uploaded_by INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pp_events (       -- PawPartner schedule, replaced on every sync
    uid TEXT PRIMARY KEY, person TEXT NOT NULL, kind TEXT NOT NULL, job TEXT, note TEXT,
    start_date TEXT NOT NULL, start_time TEXT, end_date TEXT NOT NULL, end_time TEXT
  );
  CREATE INDEX IF NOT EXISTS pp_events_person ON pp_events (person, start_date);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT, at INTEGER NOT NULL
  );
`);

// Logins live in the cleaning app's users table (shared by every Mother Puppers site).
// Since 2026-12-06 they are managed here, on the Staff tab: who they are, their password,
// and which sites they can open (users.apps; admins get all of them).
const users = new Database(process.env.CLEANING_DB || path.join(__dirname, '..', '..', 'db', 'cleaning.db'), {
  fileMustExist: true, timeout: 5000,
});
// Groomers (users.grooming), ticked on the Schedule tab here: left off the HR staff schedule.
if (!users.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'grooming'").get()) {
  users.exec('ALTER TABLE users ADD COLUMN grooming INTEGER NOT NULL DEFAULT 0');
}
const hasHr = (u) => mpauth.parseApps(u.apps, u.is_admin).includes('hr');
// Everyone who uses the HR portal: directory, "everyone" documents, schedules.
const staffList = () => users.prepare('SELECT id, name, username, color, is_admin, apps FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').all()
  .filter(hasHr).map(({ apps, ...u }) => u);
// Every login, for the admin Staff tab (including people turned off or without HR access).
const allLogins = () => users.prepare('SELECT id, name, username, color, is_admin, active, apps, created_at FROM users ORDER BY name COLLATE NOCASE').all()
  .map((u) => ({ ...u, apps: mpauth.parseApps(u.apps, u.is_admin), email: emailOf(u.id) }));
const userName = (id) => (users.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || `#${id}`;

// Each employee's email (2026-12-08), for "you have documents to sign" emails. Kept in the
// HR profiles table (its old My info email column), not in the shared logins database.
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const cleanEmail = (v) => {
  const e = String(v == null ? '' : v).trim().toLowerCase();
  if (e && (e.length > 200 || !EMAIL_RE.test(e))) throw httpErr(400, 'That email address doesn’t look right');
  return e;
};
const emailOf = (uid) => (db.prepare('SELECT email FROM profiles WHERE user_id = ?').get(uid) || {}).email || '';
const setEmail = (uid, email) => db.prepare(`INSERT INTO profiles (user_id, email, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at`).run(uid, email || null, Date.now());

// Older databases: the PawPartner name a login goes by, when the first name doesn't match.
if (!db.prepare("SELECT 1 FROM pragma_table_info('employment') WHERE name = 'pawpartner_name'").get()) {
  db.exec('ALTER TABLE employment ADD COLUMN pawpartner_name TEXT');
}
// Older databases: documents meant for everyone vs. picked people, and a version row per file.
if (!db.prepare("SELECT 1 FROM pragma_table_info('documents') WHERE name = 'assign_all'").get()) {
  db.exec('ALTER TABLE documents ADD COLUMN assign_all INTEGER NOT NULL DEFAULT 1');
}
// Contracts etc.: initial every page, and a Mother Puppers (admin) signature after the employee's.
const addCol = (table, col, type) => {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
};
addCol('documents', 'initial_pages', 'INTEGER NOT NULL DEFAULT 0');
addCol('documents', 'admin_sign', 'INTEGER NOT NULL DEFAULT 0');
addCol('acks', 'initials', 'TEXT');
addCol('acks', 'admin_id', 'INTEGER');
addCol('acks', 'admin_typed', 'TEXT');
addCol('acks', 'admin_at', 'INTEGER');
addCol('acks', 'admin_ip', 'TEXT');
addCol('acks', 'admin_initials', 'TEXT');
addCol('documents', 'sign_statement', 'TEXT');   // printed at the top of the signature page
// The signing wording each person actually agreed to (2026-12-17): the document's wording can be
// corrected later without changing anyone's signed copy. Signatures from before this get the
// wording the document had then (there had been no change to it before this column was added).
if (!db.prepare("SELECT 1 FROM pragma_table_info('acks') WHERE name = 'sign_statement'").get()) {
  db.exec('ALTER TABLE acks ADD COLUMN sign_statement TEXT');
  db.exec('UPDATE acks SET sign_statement = (SELECT d.sign_statement FROM documents d WHERE d.id = acks.doc_id)');
}
db.exec(`CREATE TABLE IF NOT EXISTS admin_initials (   -- the Mother Puppers initials on each page of one employee's copy
  doc_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version INTEGER NOT NULL, page INTEGER NOT NULL,
  admin_id INTEGER NOT NULL, initials TEXT NOT NULL, ip TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (doc_id, user_id, version, page)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS page_initials (   -- one row per page initialed, before the final signature
  doc_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version INTEGER NOT NULL, page INTEGER NOT NULL,
  initials TEXT NOT NULL, ip TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (doc_id, user_id, version, page)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS doc_views (   -- when each person opened a document they were given (since 2026-12-15)
  doc_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version INTEGER NOT NULL,
  first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (doc_id, user_id, version)
)`);
db.exec(`INSERT OR IGNORE INTO doc_versions (doc_id, version, file, orig_name, size, created_at)
  SELECT id, version, file, orig_name, size, COALESCE(updated_at, created_at) FROM documents`);
const getSetting = (k) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(k) || {}).value || null;
const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v == null ? null : String(v));

const mw4 = mw4Forms({ db, tz: TZ, getSetting, setSetting });
// Staff an admin marked as not needing an MW-4 (contractors): ids in settings.mw4_not_needed.
const mw4NotNeeded = () => { try { return new Set(JSON.parse(getSetting('mw4_not_needed') || '[]')); } catch { return new Set(); } };
const mw4Missing = (uid) => mw4.enabled() && !mw4NotNeeded().has(uid) && !mw4.latest(uid);

const i9 = i9Forms({ db, tz: TZ, getSetting, setSetting, fileDir: FILE_DIR });
const exitf = exitForms({ db, tz: TZ });   // Exit Feedback Form (2026-12-15)
const EXIT_ITEM = 'Exit Feedback Form (to fill out)';
// Staff an admin marked as not needing an I-9 here (contractors, or a paper I-9 already on file).
const i9NotNeeded = () => { try { return new Set(JSON.parse(getSetting('i9_not_needed') || '[]')); } catch { return new Set(); } };
// Missing = none yet, or an owner asked for a brand-new one (rehired 3+ years later) that isn't in yet.
const i9Missing = (uid) => { if (!i9.enabled() || i9NotNeeded().has(uid)) return false; const l = i9.latest(uid); return !l || (!!l.s2_at && i9.allowNew().has(uid)); };
const loginMap = () => Object.fromEntries(users.prepare('SELECT id, username FROM users').all().map((u) => [u.id, u.username]));
const loginOf = (id) => (users.prepare('SELECT username FROM users WHERE id = ?').get(id) || {}).username || '';

const log = (uid, action, detail) => db.prepare('INSERT INTO activity (user_id, action, detail, at) VALUES (?, ?, ?, ?)').run(uid, action, detail || null, Date.now());

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  // Shown as a tab inside the staff app (app.motherpuppers.net).
  res.set('Content-Security-Policy', "frame-ancestors 'self' https://app.motherpuppers.net");
  next();
});
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

function requireUser(req, res, next) {
  const u = mpauth.userFrom(req, res, users, AUTH);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  if (!u.apps.includes('hr')) return res.status(401).json({ error: "You don't have access to the HR portal. Ask an admin.", no_access: true });
  req.user = u;
  next();
}
function requireAdmin(req, res, next) {
  requireUser(req, res, () => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
    next();
  });
}
const staffId = (req, res) => {
  const id = Number(req.params.id);
  if (!users.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) { res.status(404).json({ error: 'No such staff member' }); return null; }
  return id;
};

// ---- small helpers -------------------------------------------------------------
const str = (v, max = 200) => {
  const s = String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (s.length > max) throw httpErr(400, `Too long (${max} characters max)`);
  return s;
};
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const optDate = (v) => { const s = str(v, 10); if (s && !isDate(s)) throw httpErr(400, 'Dates must look like 2026-12-31'); return s || null; };
function today() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// Wrap async/throwing handlers so errors become JSON.
const h = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);

// ---- uploads: only plain document and picture types are kept or served --------------
const TYPES = {
  '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.heic': 'image/heic', '.gif': 'image/gif', '.txt': 'text/plain; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const INLINE = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.txt']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 20, fieldSize: 20000 } });
const takeFile = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is too big (25 MB max).' : 'Upload failed — try again.' });
  next();
});
function saveUpload(f) {
  if (!f) throw httpErr(400, 'Please choose a file.');
  const ext = path.extname(f.originalname || '').toLowerCase();
  if (!TYPES[ext]) throw httpErr(400, 'Use a PDF, picture, Word, Excel or text file.');
  const name = `${crypto.randomBytes(16).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(FILE_DIR, name), f.buffer);
  return { file: name, orig_name: path.basename(f.originalname).slice(0, 200), size: f.size,
    sha256: crypto.createHash('sha256').update(f.buffer).digest('hex') };
}
function sendStored(res, row, download) {
  const ext = path.extname(row.file).toLowerCase();
  const full = path.join(FILE_DIR, row.file);
  if (!TYPES[ext] || !fs.existsSync(full)) return res.status(404).json({ error: 'File not found' });
  const how = download || !INLINE.has(ext) ? 'attachment' : 'inline';
  res.set('Content-Type', TYPES[ext]);
  res.set('Content-Disposition', `${how}; filename*=UTF-8''${encodeURIComponent(row.orig_name)}`);
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.set('Cache-Control', 'private, no-store');
  fs.createReadStream(full).pipe(res);
}
const removeStored = (file) => { try { fs.unlinkSync(path.join(FILE_DIR, file)); } catch {} };

// ---- sign-in ---------------------------------------------------------------------
// 2026-12-17 (Darrell): no sign-in here any more; staff sign in at The Pack (shared mp_auth cookie).
app.post('/api/login', (req, res) => res.status(410).json({ error: 'Please sign in at thepack.motherpuppers.net' }));
app.post('/api/logout', mpauth.logoutRoute(users, AUTH));
app.all('/api/auth/ping', mpauth.pingRoute(users, AUTH));

app.put('/api/me/email', requireUser, h((req, res) => {
  const e = cleanEmail((req.body || {}).email);
  setEmail(req.user.id, e);
  log(req.user.id, 'email', e ? 'Set their email' : 'Removed their email');
  res.json({ ok: true, email: e });
}));
app.get('/api/me', requireUser, (req, res) => {
  const u = req.user;
  res.json({ id: u.id, name: u.name, username: u.username, color: u.color, is_admin: !!u.is_admin, today: today(), email: emailOf(u.id),
    exit: exitf.open(u.id) ? 'open' : exitf.rows(u.id).length ? 'done' : null });
});

// ---- who a document is for ------------------------------------------------------------
// assign_all = 1: everyone. Otherwise only the people in doc_assignees (admins still see it all).
const FOR_USER = '(d.assign_all = 1 OR EXISTS (SELECT 1 FROM doc_assignees x WHERE x.doc_id = d.id AND x.user_id = ?))';
const docFor = (d, uid) => !!(d.assign_all || db.prepare('SELECT 1 FROM doc_assignees WHERE doc_id = ? AND user_id = ?').get(d.id, uid));
const assigneeIds = (docId) => db.prepare('SELECT user_id FROM doc_assignees WHERE doc_id = ?').all(docId).map((r) => r.user_id);
const staffFor = (d) => { const ids = d.assign_all ? null : new Set(assigneeIds(d.id)); return staffList().filter((s) => !ids || ids.has(s.id)); };
// From the add/edit form: assign = 'all' | 'some', assignees = JSON list of login ids.
function readAssign(body) {
  if (body.assign !== 'some') return { all: 1, ids: [] };
  let ids = [];
  try { ids = JSON.parse(body.assignees || '[]'); } catch { throw httpErr(400, 'Pick who this is for'); }
  ids = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter((id) => users.prepare('SELECT 1 FROM users WHERE id = ?').get(id));
  if (!ids.length) throw httpErr(400, 'Pick at least one person, or choose Everyone');
  return { all: 0, ids };
}
function writeAssign(docId, a) {
  db.prepare('UPDATE documents SET assign_all = ? WHERE id = ?').run(a.all, docId);
  db.prepare('DELETE FROM doc_assignees WHERE doc_id = ?').run(docId);
  const ins = db.prepare('INSERT INTO doc_assignees (doc_id, user_id) VALUES (?, ?)');
  for (const id of a.ids) ins.run(docId, id);
}
// Initials and an admin signature only make sense on something the employee signs.
const signFlags = (b) => {
  const initial_pages = b.initial_pages === '1' ? 1 : 0, admin_sign = b.admin_sign === '1' ? 1 : 0;
  return { requires_ack: b.requires_ack === '1' || initial_pages || admin_sign ? 1 : 0, initial_pages, admin_sign };
};
const assignText = (a) => (a.all ? 'everyone' : a.ids.map(userName).join(', '));
const addVersion = (docId, version, f) => db.prepare(`INSERT OR REPLACE INTO doc_versions (doc_id, version, file, orig_name, size, sha256, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)`).run(docId, version, f.file, f.orig_name, f.size, f.sha256, Date.now());

const signer = signedCopies({ fileDir: FILE_DIR, logoPath: path.join(__dirname, '..', 'public', 'logo.png'), tz: TZ });

// ---- home: what needs attention ----------------------------------------------------
const docsToSign = (uid) => db.prepare(`
  SELECT d.id, d.title, d.version FROM documents d
  WHERE d.archived = 0 AND d.requires_ack = 1 AND ${FOR_USER}
    AND NOT EXISTS (SELECT 1 FROM acks a WHERE a.doc_id = d.id AND a.user_id = ? AND a.version = d.version)
  ORDER BY d.title COLLATE NOCASE`).all(uid, uid);

// ---- "you have documents to sign" emails (2026-12-08) ----
// Time-off requests (2026-12-15): see server/timeoff.js.
const timeoff = timeoffMod({ db, tz: TZ, userName, emailOf, notify, log, str, httpErr, optDate, today, addDays });
// Notices (2026-12-15): see server/notices.js. Read on The Pack, written on the Notices tab.
const notices = noticesMod({ db, users, userName, notify, log, str, httpErr });
const adminNotes = adminNotesMod({ db, userName, log, httpErr });   // owners' notes on The Pack (2026-12-22)

// Everything someone still has to sign: documents, plus their MW-4 if it's missing.
const signTodo = (uid) => [...docsToSign(uid).map((d) => d.title), ...(mw4Missing(uid) ? ['Montana MW-4 (state tax withholding form)'] : []), ...(i9Missing(uid) ? ['Form I-9, Section 1 (employment eligibility)'] : []), ...(exitf.open(uid) ? [EXIT_ITEM] : [])];
// Who currently has a given document to sign.
const needingDoc = (docId) => new Set(staffList().filter((s) => docsToSign(s.id).some((x) => x.id === docId)).map((s) => s.id));
// Email each person their whole to-sign list. Never throws: the result says who got one.
async function remind(ids, byUid, why) {
  const out = { sent: [], no_email: [], nothing: [], failed: [], ready: notify.staffReady() };
  const hr = new Map(staffList().map((s) => [s.id, s]));
  for (const id of new Set(ids)) {
    const st = hr.get(id);
    if (!st) continue;
    const items = signTodo(id);
    if (!items.length) { out.nothing.push(st.name); continue; }
    const to = emailOf(id);
    if (!to) { out.no_email.push(st.name); continue; }
    if (!out.ready) { out.failed.push(st.name); continue; }
    try {
      await notify.remindToSign({ to, name: st.name, items });
      out.sent.push(st.name);
      log(byUid, 'email', `Emailed ${st.name} about ${items.length} to sign (${why})`);
    } catch (err) {
      out.failed.push(st.name);
      console.error(`Reminder to ${st.name} failed:`, err.message);
      log(byUid, 'email', `Email to ${st.name} failed: ${err.message}`.slice(0, 300));
    }
  }
  return out;
}
app.post('/api/admin/remind', requireAdmin, h(async (req, res) => {
  const b = req.body || {};
  let ids = [], why = 'reminder';
  if (b.doc_id) { ids = [...needingDoc(Number(b.doc_id))]; why = `reminder: ${(db.prepare('SELECT title FROM documents WHERE id = ?').get(Number(b.doc_id)) || {}).title || 'document'}`; }
  else if (b.mw4) { ids = staffList().filter((x) => mw4Missing(x.id)).map((x) => x.id); why = 'MW-4 reminder'; }
  else if (b.i9) { ids = staffList().filter((x) => i9Missing(x.id)).map((x) => x.id); why = 'I-9 reminder'; }
  else if (Array.isArray(b.user_ids)) ids = b.user_ids.map(Number);
  if (!notify.staffReady()) throw httpErr(503, 'Staff email isn’t set up yet (Mother Puppers Microsoft 365 sign-in needed)');
  res.json(await remind(ids, req.user.id, why));
}));

app.get('/api/home', requireUser, (req, res) => {
  const t = today();
  const out = {
    to_sign: docsToSign(req.user.id),
    my_expiring: db.prepare('SELECT id, title, expires FROM staff_files WHERE user_id = ? AND staff_visible = 1 AND expires IS NOT NULL AND expires <= ? ORDER BY expires').all(req.user.id, addDays(t, 30)),
    my_shifts: scheduleFor(req.user.id, t, addDays(t, 13)),
    my_source: scheduleSource(req.user.id),
    mw4_missing: mw4Missing(req.user.id),
    i9_missing: i9Missing(req.user.id),
    exit_open: !!exitf.open(req.user.id),
    i9_docs: (() => { const l = i9.enabled() && !i9NotNeeded().has(req.user.id) && i9.latest(req.user.id); return !!l && !l.s2_at; })(),   // Section 1 signed, Section 2 not done
    my_timeoff: timeoff.upcoming(req.user.id, t),
    timeoff_decided: timeoff.recentDecisions(req.user.id, Date.now() - 14 * 864e5),
  };
  if (req.user.is_admin) {
    out.admin = {
      expiring: db.prepare('SELECT id, user_id, title, expires FROM staff_files WHERE expires IS NOT NULL AND expires <= ? ORDER BY expires').all(addDays(t, 30))
        .map((r) => ({ ...r, name: userName(r.user_id) })),
      unsigned: db.prepare('SELECT id, title, version, assign_all FROM documents WHERE archived = 0 AND requires_ack = 1').all().map((d) => {
        const signed = new Set(db.prepare('SELECT user_id FROM acks WHERE doc_id = ? AND version = ?').all(d.id, d.version).map((r) => r.user_id));
        const missing = staffFor(d).filter((s) => !signed.has(s.id)).map((s) => s.name);
        return { id: d.id, title: d.title, version: d.version, missing };
      }).filter((d) => d.missing.length),
      countersign: db.prepare(`SELECT a.doc_id, a.user_id, a.version, a.at, d.title, d.initial_pages, COALESCE(a.sign_statement, d.sign_statement) AS sign_statement FROM acks a JOIN documents d ON d.id = a.doc_id
        WHERE d.admin_sign = 1 AND d.archived = 0 AND a.admin_at IS NULL AND a.version = d.version ORDER BY a.at`).all()
        .map((a) => ({ ...a, name: userName(a.user_id), mine: a.user_id === req.user.id })),
      timeoff_pending: timeoff.pending().length,
      off_soon: timeoff.offSoon(t, addDays(t, 14)).map(({ id, user_id, name, start_date, end_date, start_time, end_time }) => ({ id, user_id, name, start_date, end_date, start_time, end_time })),
      exit_open: exitf.allOpen().map((r) => ({ id: r.id, user_id: r.user_id, name: userName(r.user_id), assigned_at: r.assigned_at })),
      exit_done: exitf.recent(Date.now() - 14 * 864e5).map((r) => ({ id: r.id, user_id: r.user_id, name: userName(r.user_id), submitted_at: r.submitted_at })),
      i9_section2: i9.enabled() ? i9.pendingS2().map((r) => ({ id: r.id, user_id: r.user_id, name: userName(r.user_id), s1_at: r.s1_at, mine: r.user_id === req.user.id })) : [],
      i9_auth_ending: i9.enabled() ? i9.authEnding(addDays(t, 90)).filter((r) => staffList().some((x) => x.id === r.user_id))
        .map((r) => ({ id: r.id, user_id: r.user_id, name: userName(r.user_id), auth_exp: r.auth_exp })) : [],
    };
  }
  res.json(out);
});

// Contact, emergency and employment details (pay, position, hire date) were removed
// 2026-12-06: they are kept in the payroll system. The old profiles/employment tables stay
// (employment.pawpartner_name is still used to match logins to PawPartner).

// ---- handbook + policies -------------------------------------------------------------------
app.get('/api/documents', requireUser, (req, res) => {
  const all = req.user.is_admin && req.query.all === '1';
  const docs = db.prepare(`SELECT id, title, description, category, orig_name, size, requires_ack, initial_pages, admin_sign, sign_statement, version, archived, assign_all, created_at, updated_at
    FROM documents d WHERE ${all ? '1' : `d.archived = 0 AND ${req.user.is_admin ? '1' : FOR_USER}`}
    ORDER BY category COLLATE NOCASE, title COLLATE NOCASE`).all(...(all || req.user.is_admin ? [] : [req.user.id]));
  const mine = db.prepare('SELECT doc_id, version, at, typed_name, admin_at FROM acks WHERE user_id = ?').all(req.user.id);
  res.json(docs.map((d) => {
    const a = mine.filter((x) => x.doc_id === d.id).sort((x, y) => y.version - x.version)[0];
    const out = { ...d, for_me: docFor(d, req.user.id), my_ack: a ? { version: a.version, at: a.at, current: a.version === d.version, admin_at: a.admin_at || null } : null };
    if (req.user.is_admin) {
      out.assignees = d.assign_all ? null : assigneeIds(d.id).map((id) => ({ id, name: userName(id) }));
      if (d.admin_sign) {
        // Where this document stands for the current version: who still needs the Mother Puppers signature.
        const people = staffFor(d).map((s) => s.id);
        const acks = db.prepare('SELECT user_id, admin_at FROM acks WHERE doc_id = ? AND version = ?').all(d.id, d.version);
        const done = acks.filter((a) => a.admin_at && people.includes(a.user_id)).map((a) => a.user_id);
        out.sign_status = { people: people.length, waiting: acks.filter((a) => !a.admin_at).length, done: done.length, done_user: people.length === 1 && done.length === 1 ? done[0] : null };
      }
    }
    return out;
  }));
});

// Note that someone opened a document meant for them (admins looking at other people's documents aren't counted).
// Page pictures (initial every page) count once per minute, so stepping through pages isn't many opens.
function noteView(d, uid, { quiet = false } = {}) {
  if (!docFor(d, uid)) return;
  const now = Date.now();
  const row = db.prepare('SELECT first_at, last_at FROM doc_views WHERE doc_id = ? AND user_id = ? AND version = ?').get(d.id, uid, d.version);
  if (!row) {
    db.prepare('INSERT INTO doc_views (doc_id, user_id, version, first_at, last_at) VALUES (?, ?, ?, ?, ?)').run(d.id, uid, d.version, now, now);
    log(uid, 'document', `Opened “${d.title}”${d.version > 1 ? ` (v${d.version})` : ''}`);
  } else if (!quiet || now - row.last_at > 60000) {
    db.prepare('UPDATE doc_views SET last_at = ?, count = count + 1 WHERE doc_id = ? AND user_id = ? AND version = ?').run(now, d.id, uid, d.version);
  }
}

app.get('/api/documents/:id/file', requireUser, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d || (!req.user.is_admin && (d.archived || !docFor(d, req.user.id)))) return res.status(404).json({ error: 'Not found' });
  if (!d.archived) noteView(d, req.user.id);
  sendStored(res, d, req.query.dl === '1');
});

// ---- initial every page: page pictures + one initial per page, then the signature ----
const signable = (req) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ? AND archived = 0').get(Number(req.params.id));
  if (!d || !d.requires_ack || !docFor(d, req.user.id)) throw httpErr(404, 'Not found');
  return d;
};
const currentFile = (d) => db.prepare('SELECT * FROM doc_versions WHERE doc_id = ? AND version = ?').get(d.id, d.version) || d;
const myInitials = (d, uid, version) => db.prepare('SELECT page, initials, at FROM page_initials WHERE doc_id = ? AND user_id = ? AND version = ? ORDER BY page')
  .all(d.id, uid, version);
const cleanInitials = (v) => {
  const s = str(v, 8).replace(/\s+/g, '');
  if (!s || s.length > 6) throw httpErr(400, 'Type your initials (up to 6 letters)');
  return s;
};

app.get('/api/documents/:id/pages', requireUser, h(async (req, res) => {
  const d = signable(req);
  const pages = await signer.pageCount(currentFile(d).file);
  if (!pages) throw httpErr(400, 'This file can’t be shown page by page — ask an admin to upload it as a PDF.');
  noteView(d, req.user.id, { quiet: true });
  res.json({ pages, version: d.version, initialed: myInitials(d, req.user.id, d.version) });
}));
app.get('/api/documents/:id/pages/:n', requireUser, h(async (req, res) => {
  const d = signable(req);
  const n = Number(req.params.n);
  if (!Number.isInteger(n) || n < 1 || n > 2000) throw httpErr(404, 'Not found');
  const img = await signer.pageImage(currentFile(d).file, n);
  if (!img) throw httpErr(404, 'No such page');
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'private, max-age=3600');
  fs.createReadStream(img).pipe(res);
}));
app.post('/api/documents/:id/initial', requireUser, h(async (req, res) => {
  const d = signable(req);
  if (!d.initial_pages) throw httpErr(400, 'This document doesn’t need initials');
  const page = Number(req.body.page);
  const pages = await signer.pageCount(currentFile(d).file);
  if (!Number.isInteger(page) || page < 1 || page > pages) throw httpErr(400, 'No such page');
  const initials = cleanInitials(req.body.initials);
  db.prepare(`INSERT INTO page_initials (doc_id, user_id, version, page, initials, ip, at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(doc_id, user_id, version, page) DO UPDATE SET initials = excluded.initials, ip = excluded.ip, at = excluded.at`)
    .run(d.id, req.user.id, d.version, page, initials, req.ip, Date.now());
  res.json({ ok: true, initialed: myInitials(d, req.user.id, d.version) });
}));

app.post('/api/documents/:id/ack', requireUser, h(async (req, res) => {
  const d = signable(req);
  const typed = str(req.body.typed_name, 120);
  if (typed.length < 2) throw httpErr(400, 'Type your full name to sign');
  let initials = null;
  if (d.initial_pages) {
    initials = cleanInitials(req.body.initials);
    const pages = await signer.pageCount(currentFile(d).file);
    const done = myInitials(d, req.user.id, d.version);
    if (!pages || done.length < pages) throw httpErr(400, `Please initial every page first (${done.length} of ${pages} done).`);
    if (done.some((r) => r.initials !== initials)) throw httpErr(400, 'Your initials changed partway through — initial the pages again with the same initials.');
  }
  db.prepare('INSERT OR IGNORE INTO acks (doc_id, user_id, version, typed_name, initials, ip, at, sign_statement) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(d.id, req.user.id, d.version, typed, initials, req.ip, Date.now(), d.sign_statement || null);
  log(req.user.id, 'signed', `Signed “${d.title}” v${d.version} as “${typed}”${initials ? ` (initialed every page “${initials}”)` : ''}`);
  res.json({ ok: true });
}));

// The Mother Puppers initials, page by page, on one employee's signed copy (when the
// document asks for every page to be initialed). ?user= is the employee.
const adminInitials = (docId, uid, version) => db.prepare('SELECT page, initials, admin_id, at FROM admin_initials WHERE doc_id = ? AND user_id = ? AND version = ? ORDER BY page')
  .all(docId, uid, version);
function counterTarget(req, uid) {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d || !d.admin_sign) throw httpErr(404, 'This document doesn’t need an admin signature');
  if (uid === req.user.id) throw httpErr(400, 'Someone else needs to sign for Mother Puppers on your own paperwork.');
  const ack = db.prepare('SELECT * FROM acks WHERE doc_id = ? AND user_id = ? ORDER BY version DESC LIMIT 1').get(d.id, uid);
  if (!ack) throw httpErr(400, 'The employee hasn’t signed yet');
  const ver = db.prepare('SELECT * FROM doc_versions WHERE doc_id = ? AND version = ?').get(d.id, ack.version);
  if (!ver) throw httpErr(404, 'The signed file is missing');
  return { d, ack, ver };
}
app.get('/api/admin/documents/:id/sign-pages', requireAdmin, h(async (req, res) => {
  const uid = Number(req.query.user);
  const { ack, ver } = counterTarget(req, uid);
  const pages = await signer.pageCount(ver.file);
  if (!pages) throw httpErr(400, 'This file can’t be shown page by page.');
  res.json({ pages, version: ack.version, initialed: adminInitials(Number(req.params.id), uid, ack.version) });
}));
app.get('/api/admin/documents/:id/sign-pages/:n', requireAdmin, h(async (req, res) => {
  const { ver } = counterTarget(req, Number(req.query.user));
  const n = Number(req.params.n);
  if (!Number.isInteger(n) || n < 1 || n > 2000) throw httpErr(404, 'Not found');
  const img = await signer.pageImage(ver.file, n);
  if (!img) throw httpErr(404, 'No such page');
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'private, max-age=3600');
  fs.createReadStream(img).pipe(res);
}));
app.post('/api/admin/documents/:id/admin-initial', requireAdmin, h(async (req, res) => {
  const uid = Number(req.body.user_id);
  const { d, ack, ver } = counterTarget(req, uid);
  if (!d.initial_pages) throw httpErr(400, 'This document doesn’t need initials');
  if (ack.admin_at) throw httpErr(400, 'Already signed for Mother Puppers');
  const page = Number(req.body.page);
  const pages = await signer.pageCount(ver.file);
  if (!Number.isInteger(page) || page < 1 || page > pages) throw httpErr(400, 'No such page');
  const initials = cleanInitials(req.body.initials);
  db.prepare(`INSERT INTO admin_initials (doc_id, user_id, version, page, admin_id, initials, ip, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(doc_id, user_id, version, page) DO UPDATE SET admin_id = excluded.admin_id, initials = excluded.initials, ip = excluded.ip, at = excluded.at`)
    .run(d.id, uid, ack.version, page, req.user.id, initials, req.ip, Date.now());
  res.json({ ok: true, initialed: adminInitials(d.id, uid, ack.version) });
}));

// The Mother Puppers signature, after the employee has signed. Not on your own signature.
app.post('/api/admin/documents/:id/countersign', requireAdmin, h(async (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d || !d.admin_sign) throw httpErr(404, 'This document doesn’t need an admin signature');
  const uid = Number(req.body.user_id);
  if (uid === req.user.id) throw httpErr(400, 'Someone else needs to sign for Mother Puppers on your own paperwork.');
  const ack = db.prepare('SELECT * FROM acks WHERE doc_id = ? AND user_id = ? ORDER BY version DESC LIMIT 1').get(d.id, uid);
  if (!ack) throw httpErr(400, 'The employee hasn’t signed yet');
  if (ack.admin_at) throw httpErr(400, 'Already signed for Mother Puppers');
  const typed = str(req.body.typed_name, 120);
  if (typed.length < 2) throw httpErr(400, 'Type your full name to sign');
  let initials = null;
  if (d.initial_pages) {
    initials = cleanInitials(req.body.initials);
    const ver = db.prepare('SELECT * FROM doc_versions WHERE doc_id = ? AND version = ?').get(d.id, ack.version);
    const pages = ver ? await signer.pageCount(ver.file) : 0;
    const done = adminInitials(d.id, uid, ack.version);
    if (!pages || done.length < pages) throw httpErr(400, `Please initial every page first (${done.length} of ${pages} done).`);
    if (done.some((r) => r.initials !== initials || r.admin_id !== req.user.id)) throw httpErr(400, 'Initial every page yourself, with the same initials, before signing.');
  }
  db.prepare('UPDATE acks SET admin_id = ?, admin_typed = ?, admin_initials = ?, admin_at = ?, admin_ip = ? WHERE doc_id = ? AND user_id = ? AND version = ?')
    .run(req.user.id, typed, initials, Date.now(), req.ip, d.id, uid, ack.version);
  log(req.user.id, 'signed', `Signed “${d.title}” v${ack.version} for Mother Puppers (${userName(uid)}’s copy) as “${typed}”`);
  res.json({ ok: true });
}));

// A signed copy (PDF): staff get their own, admins anyone's. ?user= (admins), ?v= version (default: latest signed).
app.get('/api/documents/:id/signed', requireUser, h(async (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  const uid = req.query.user ? Number(req.query.user) : req.user.id;
  if (!d || (uid !== req.user.id && !req.user.is_admin)) throw httpErr(404, 'Not found');
  const ack = req.query.v
    ? db.prepare('SELECT * FROM acks WHERE doc_id = ? AND user_id = ? AND version = ?').get(d.id, uid, Number(req.query.v))
    : db.prepare('SELECT * FROM acks WHERE doc_id = ? AND user_id = ? ORDER BY version DESC LIMIT 1').get(d.id, uid);
  if (!ack) throw httpErr(404, 'Not signed yet');
  const ver = db.prepare('SELECT * FROM doc_versions WHERE doc_id = ? AND version = ?').get(d.id, ack.version);
  if (!ver || !fs.existsSync(path.join(FILE_DIR, ver.file))) throw httpErr(404, 'The signed file is missing');
  const who = userName(uid);
  const pdf = await signer.build({
    doc: { ...d, sign_statement: ack.sign_statement != null ? ack.sign_statement : d.sign_statement }, ver, ack, signer: who,
    admin: ack.admin_id ? userName(ack.admin_id) : null,
    initialed: ack.initials ? myInitials(d, uid, ack.version) : [],
    adminInitialed: ack.admin_initials ? adminInitials(d.id, uid, ack.version) : [],
  });
  const name = `${d.title} - signed by ${who} (v${ack.version}).pdf`.replace(/[\\/:*?"<>|]+/g, '-');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `${req.query.dl === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.set('Cache-Control', 'private, no-store');
  res.send(pdf);
}));

// Delete a document with everything signed on it (for mistakes and tests). Archive it instead to keep the records.
app.delete('/api/admin/documents/:id', requireAdmin, h((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) throw httpErr(404, 'Not found');
  const files = db.prepare('SELECT file FROM doc_versions WHERE doc_id = ?').all(d.id).map((r) => r.file);
  if (!files.includes(d.file)) files.push(d.file);
  const signedCount = db.prepare('SELECT COUNT(*) n FROM acks WHERE doc_id = ?').get(d.id).n;
  db.transaction(() => {
    for (const t of ['acks', 'page_initials', 'admin_initials', 'doc_assignees', 'doc_versions']) db.prepare(`DELETE FROM ${t} WHERE doc_id = ?`).run(d.id);
    db.prepare('DELETE FROM documents WHERE id = ?').run(d.id);
  })();
  for (const f of files) {
    removeStored(f);
    for (const c of fs.readdirSync(path.join(FILE_DIR, 'pdf')).filter((n) => n.startsWith(f))) removeStored(path.join('pdf', c));
  }
  log(req.user.id, 'document', `Deleted “${d.title}”${signedCount ? ` and its ${signedCount} signature${signedCount === 1 ? '' : 's'}` : ''}`);
  res.json({ ok: true });
}));

app.post('/api/admin/documents', requireAdmin, takeFile, h(async (req, res) => {
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title');
  const assign = readAssign(req.body);
  const f = saveUpload(req.file);
  const id = db.transaction(() => {
    const fl = signFlags(req.body);
    const id = db.prepare(`INSERT INTO documents (title, description, category, file, orig_name, size, requires_ack, initial_pages, admin_sign, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(title, str(req.body.description, 1000) || null, str(req.body.category, 60) || null,
      f.file, f.orig_name, f.size, fl.requires_ack, fl.initial_pages, fl.admin_sign, req.user.id, Date.now()).lastInsertRowid;
    addVersion(id, 1, f);
    writeAssign(id, assign);
    db.prepare('UPDATE documents SET sign_statement = ? WHERE id = ?').run(statementFor(req.body), id);
    return id;
  })();
  log(req.user.id, 'document', `Added “${title}” for ${assignText(assign)}`);
  // Everyone who now has it to sign gets an email (not the admin who added it).
  const emailed = await remind([...needingDoc(Number(id))].filter((u) => u !== req.user.id), req.user.id, `new: ${title}`);
  res.json({ ok: true, id, emailed });
}));

// Signature-page wording: what was typed, else the standard wording for the section (Contracts, Handbook).
const CONTRACT_STATEMENT = 'By signing below, both parties acknowledge that they have read, understood, and agree to all terms of this complete Grooming Services Contract, including Sections 1 through 10. Each party confirms they are signing the complete, unaltered Contract as presented and have initialed each page.';
const HANDBOOK_STATEMENT = `EMPLOYEE ACKNOWLEDGMENT AND RECEIPT

I have received and read a copy of Mother Puppers, LLC's Employee Handbook, including the Non-Harassment Policy (Section 1.5). I understand that the policies, rules, and benefits described in it may be changed at any time at the sole discretion of the Company.

I understand that during the probationary period my employment is at will and may be ended by me or the Company at any time, with or without cause or notice, subject to the Montana Wrongful Discharge from Employment Act, and that only the Owner may change this, in a signed writing.

My signature below confirms that I have read and understand these statements.`;
// Section → default wording (Contract(s), Handbook(s)).
const defaultStatement = (category) => {
  const c = String(category || '').trim();
  return /^contracts?$/i.test(c) ? CONTRACT_STATEMENT : /^handbooks?$/i.test(c) ? HANDBOOK_STATEMENT : null;
};
const statementFor = (body) => str(body.sign_statement, 3000) || defaultStatement(body.category);

// Edit details; a new file makes a new version that everyone must sign again.
app.put('/api/admin/documents/:id', requireAdmin, takeFile, h(async (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) throw httpErr(404, 'Not found');
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title');
  const assign = readAssign(req.body);
  const before = d.assign_all ? 'everyone' : assignText({ all: 0, ids: assigneeIds(d.id) });
  const neededBefore = needingDoc(d.id);
  let file = { file: d.file, orig_name: d.orig_name, size: d.size }, version = d.version;
  if (req.file) { file = saveUpload(req.file); version += 1; }
  db.transaction(() => {
    const fl = signFlags(req.body);
    db.prepare(`UPDATE documents SET title = ?, description = ?, category = ?, requires_ack = ?, initial_pages = ?, admin_sign = ?, archived = ?, file = ?, orig_name = ?, size = ?, version = ?, updated_at = ? WHERE id = ?`)
      .run(title, str(req.body.description, 1000) || null, str(req.body.category, 60) || null, fl.requires_ack, fl.initial_pages, fl.admin_sign,
        req.body.archived === '1' ? 1 : 0, file.file, file.orig_name, file.size, version, Date.now(), d.id);
    // The old file is kept (doc_versions): signatures on earlier versions still point at what was signed.
    if (version !== d.version) addVersion(d.id, version, file);
    writeAssign(d.id, assign);
    db.prepare('UPDATE documents SET sign_statement = ? WHERE id = ?').run(statementFor(req.body), d.id);
  })();
  const after = assignText(assign);
  log(req.user.id, 'document', `Updated “${title}”${version !== d.version ? ` (new file, v${version})` : ''}${after !== before ? ` — now for ${after}` : ''}`);
  // Email only the people who didn't have it to sign before this change (new file, newly assigned, signing turned on).
  const emailed = await remind([...needingDoc(d.id)].filter((u) => !neededBefore.has(u) && u !== req.user.id), req.user.id, `updated: ${title}`);
  res.json({ ok: true, version, emailed });
}));

app.get('/api/admin/documents/:id/acks', requireAdmin, (req, res) => {
  const d = db.prepare('SELECT id, title, version, assign_all, admin_sign, initial_pages, sign_statement FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Not found' });
  const acks = db.prepare('SELECT user_id, version, typed_name, initials, at, admin_id, admin_typed, admin_initials, admin_at FROM acks WHERE doc_id = ? ORDER BY version DESC').all(d.id)
    .map((a) => ({ ...a, admin_name: a.admin_id ? userName(a.admin_id) : null }));
  // The people it's for, plus anyone who signed before it was narrowed down.
  const signedIds = new Set(acks.map((a) => a.user_id));
  const forIds = new Set(staffFor(d).map((s) => s.id));
  res.json({ id: d.id, title: d.title, version: d.version, assign_all: d.assign_all, admin_sign: d.admin_sign, initial_pages: d.initial_pages, sign_statement: d.sign_statement, staff: staffList().filter((s) => forIds.has(s.id) || signedIds.has(s.id)).map((s) => {
    const cur = acks.find((a) => a.user_id === s.id && a.version === d.version);
    const old = acks.find((a) => a.user_id === s.id && a.version !== d.version);
    const views = db.prepare('SELECT version, first_at, last_at, count FROM doc_views WHERE doc_id = ? AND user_id = ? ORDER BY version DESC').all(d.id, s.id);
    const opened = views.find((x) => x.version === d.version) || null;
    return { id: s.id, name: s.name, assigned: forIds.has(s.id), signed: cur || null, earlier: old || null, has_email: !!emailOf(s.id),
      opened, opened_earlier: !opened && views[0] ? views[0] : null };
  }), email_ready: notify.staffReady() });
});

// ---- staff files (certificates, signed paperwork) ---------------------------------------------
app.get('/api/files', requireUser, (req, res) => {
  res.json(db.prepare('SELECT id, title, orig_name, size, expires, uploaded_by, created_at FROM staff_files WHERE user_id = ? AND staff_visible = 1 ORDER BY created_at DESC').all(req.user.id)
    .map((f) => ({ ...f, uploaded_by_name: userName(f.uploaded_by), mine: f.uploaded_by === req.user.id })));
});
app.post('/api/files', requireUser, takeFile, h((req, res) => {
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title (for example “Pet CPR certificate”)');
  const expires = optDate(req.body.expires);
  const f = saveUpload(req.file);
  db.prepare('INSERT INTO staff_files (user_id, title, file, orig_name, size, expires, staff_visible, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .run(req.user.id, title, f.file, f.orig_name, f.size, expires, req.user.id, Date.now());
  log(req.user.id, 'file', `Uploaded “${title}”`);
  res.json({ ok: true });
}));
app.get('/api/files/:id', requireUser, (req, res) => {
  const f = db.prepare('SELECT * FROM staff_files WHERE id = ?').get(Number(req.params.id));
  if (!f || (!req.user.is_admin && (f.user_id !== req.user.id || !f.staff_visible))) return res.status(404).json({ error: 'Not found' });
  sendStored(res, f, req.query.dl === '1');
});
app.delete('/api/files/:id', requireUser, h((req, res) => {
  const f = db.prepare('SELECT * FROM staff_files WHERE id = ?').get(Number(req.params.id));
  // Staff can remove only what they uploaded themselves.
  if (!f || (!req.user.is_admin && (f.user_id !== req.user.id || f.uploaded_by !== req.user.id))) throw httpErr(404, 'Not found');
  db.prepare('DELETE FROM staff_files WHERE id = ?').run(f.id);
  removeStored(f.file);
  log(req.user.id, 'file', `Deleted “${f.title}” (${userName(f.user_id)})`);
  res.json({ ok: true });
}));

// ---- admin: employee records --------------------------------------------------------------------
app.get('/api/admin/staff', requireAdmin, (req, res) => {
  const t = today();
  res.json(allLogins().map((s) => {
    return {
      ...s, hr: s.apps.includes('hr'),
      unsigned: docsToSign(s.id).length,
      mw4_missing: s.active && s.apps.includes('hr') && mw4Missing(s.id),
      i9_missing: s.active && s.apps.includes('hr') && i9Missing(s.id),
      exit_open: !!exitf.open(s.id),
      i9_section2: s.active && i9.enabled() && (() => { const l = i9.latest(s.id); return !!(l && !l.s2_at); })(),
      pawpartner: personFor(s.id),
      grooming: isGroomer(s.id),
      next_shift: scheduleSource(s.id) === 'none' ? null : (() => { const p = personFor(s.id); return p ? db.prepare("SELECT start_date, start_time, end_time, job FROM pp_events WHERE person = ? AND kind = 'shift' AND start_date >= ? ORDER BY start_date, start_time LIMIT 1").get(p, t) || null : null; })(),
      expiring: db.prepare('SELECT COUNT(*) n FROM staff_files WHERE user_id = ? AND expires IS NOT NULL AND expires <= ?').get(s.id, addDays(t, 30)).n,
    };
  }));
});

app.get('/api/admin/staff/:id', requireAdmin, (req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const s = allLogins().find((u) => u.id === id);
  res.json({
    user: s,
    pawpartner_name: (db.prepare('SELECT pawpartner_name FROM employment WHERE user_id = ?').get(id) || {}).pawpartner_name || null,
    notes: db.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC').all(id).map((n) => ({ ...n, by: userName(n.created_by) })),
    files: db.prepare('SELECT id, title, orig_name, size, expires, staff_visible, uploaded_by, created_at FROM staff_files WHERE user_id = ? ORDER BY created_at DESC').all(id)
      .map((f) => ({ ...f, uploaded_by_name: userName(f.uploaded_by) })),
    unsigned: docsToSign(id),
    mw4: mw4.rows(id),
    to_sign: signTodo(id),
    email_ready: notify.staffReady(),
    mw4_not_needed: mw4NotNeeded().has(id),
    i9: i9.rows(id).map(i9.summary),
    i9_not_needed: i9NotNeeded().has(id),
    exit: exitf.rows(id).map((r) => ({ ...r, ip: undefined, assigned_by_name: userName(r.assigned_by) })),
    timeoff: timeoff.forUser(id),
    signed: db.prepare(`SELECT a.doc_id, a.version, a.typed_name, a.initials, a.at, a.admin_at, a.admin_typed, d.admin_sign, d.initial_pages, COALESCE(a.sign_statement, d.sign_statement) AS sign_statement, d.title, d.version AS current_version, d.archived
      FROM acks a JOIN documents d ON d.id = a.doc_id WHERE a.user_id = ? ORDER BY a.at DESC`).all(id),
    pawpartner: personFor(id),
    pawpartner_names: ppPeople(),
    grooming: isGroomer(id),
    source: scheduleSource(id),
    schedule: scheduleFor(id, addDays(today(), -14), addDays(today(), 70)),
  });
});

// ---- logins + access (moved here from the cleaning admin page 2026-12-06) -------------------
const HEX = /^#[0-9a-fA-F]{6}$/;
const cleanApps = (v) => JSON.stringify(mpauth.APPS.filter((a) => Array.isArray(v) && v.includes(a)));
function loginFields(b, { creating }) {
  const v = {
    name: str(b.name, 60), username: str(b.username, 40).toLowerCase(),
    color: b.color || '#3b82f6', is_admin: b.is_admin ? 1 : 0, apps: cleanApps(b.apps),
    email: cleanEmail(b.email),
  };
  if (!v.name) throw httpErr(400, 'Add a name');
  if (!/^[a-z0-9._-]{2,40}$/.test(v.username)) throw httpErr(400, 'Usernames are 2–40 letters or numbers (no spaces)');
  if (!HEX.test(v.color)) throw httpErr(400, 'Pick a color');
  const pw = String(b.password || '');
  if (creating && !pw) throw httpErr(400, 'Give them a password');
  if (pw && pw.length < 6) throw httpErr(400, 'Passwords need at least 6 characters');
  if (!v.is_admin && !JSON.parse(v.apps).length) throw httpErr(400, 'Tick at least one site they can use');
  v.password = pw || null;
  return v;
}
const appsText = (u) => (u.is_admin ? 'admin (everything)' : mpauth.parseApps(u.apps, 0).map((a) => mpauth.APP_NAMES[a].replace(/^the /, '')).join(', '));
const uniqueErr = (e) => { if (/UNIQUE/.test(e.message)) throw httpErr(400, 'That username is taken'); throw e; };

app.post('/api/admin/logins', requireAdmin, h((req, res) => {
  const v = loginFields(req.body || {}, { creating: true });
  let id;
  try {
    id = users.prepare('INSERT INTO users (name, username, pass_hash, color, is_admin, apps) VALUES (?, ?, ?, ?, ?, ?)')
      .run(v.name, v.username, mpauth.hashPassword(v.password), v.color, v.is_admin, v.apps).lastInsertRowid;
  } catch (e) { uniqueErr(e); }
  if (v.email) setEmail(Number(id), v.email);
  log(req.user.id, 'login', `Added login ${v.name} (${v.username}) — ${appsText(v)}`);
  res.json({ ok: true, id: Number(id) });
}));

app.put('/api/admin/logins/:id', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const u = users.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const b = req.body || {};
  const v = loginFields(b, { creating: false });
  const active = b.active === false ? 0 : 1;
  if (id === req.user.id && (!v.is_admin || !active)) throw httpErr(400, 'You can’t take away your own admin access or turn yourself off');
  try {
    users.prepare('UPDATE users SET name = ?, username = ?, color = ?, is_admin = ?, active = ?, apps = ? WHERE id = ?')
      .run(v.name, v.username, v.color, v.is_admin, active, v.apps, id);
  } catch (e) { uniqueErr(e); }
  // A new password signs them out everywhere (the sign-in cookie carries a password fingerprint).
  if (v.password) users.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(mpauth.hashPassword(v.password), id);
  const changes = [];
  if (u.name !== v.name) changes.push(`name ${u.name} → ${v.name}`);
  if (u.username !== v.username) changes.push(`username ${u.username} → ${v.username}`);
  if (u.color !== v.color) changes.push('color');
  if (appsText(u) !== appsText(v)) changes.push(`access: ${appsText(v)}`);
  if (u.active !== active) changes.push(active ? 'turned back on' : 'turned off');
  if (v.password) changes.push('new password');
  if (b.email !== undefined && emailOf(id) !== v.email) { setEmail(id, v.email); changes.push(v.email ? `email ${v.email}` : 'email removed'); }
  log(req.user.id, 'login', `Updated login for ${v.name}${changes.length ? `: ${changes.join('; ')}` : ''}`);
  res.json({ ok: true });
}));

// ---- groomers: who is one ----
app.get('/api/admin/grooming', requireAdmin, (req, res) => {
  res.json(users.prepare('SELECT id, name, color, is_admin, apps, grooming FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').all()
    .map((u) => ({ id: u.id, name: u.name, color: u.color, grooming: !!u.grooming, can_view: mpauth.parseApps(u.apps, u.is_admin).includes('schedule') })));
});
app.put('/api/admin/grooming', requireAdmin, h((req, res) => {
  const ids = new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number));
  const before = users.prepare('SELECT id, name, grooming FROM users WHERE active = 1').all();
  users.transaction(() => {
    for (const u of before) users.prepare('UPDATE users SET grooming = ? WHERE id = ?').run(ids.has(u.id) ? 1 : 0, u.id);
  })();
  const added = before.filter((u) => !u.grooming && ids.has(u.id)).map((u) => u.name);
  const removed = before.filter((u) => u.grooming && !ids.has(u.id)).map((u) => u.name);
  if (added.length || removed.length) log(req.user.id, 'schedule', `Groomers: ${[added.length && `added ${added.join(', ')}`, removed.length && `removed ${removed.join(', ')}`].filter(Boolean).join('; ')}`);
  res.json({ ok: true });
}));

// Everyone with HR access, for picking who a document is for.
app.get('/api/admin/people', requireAdmin, (req, res) => res.json(staffList().map(({ id, name, color }) => ({ id, name, color }))));

// Which PawPartner person a login is, when the first name doesn't match (blank = automatic).
app.put('/api/admin/staff/:id/pawpartner', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const name = str(req.body.pawpartner_name, 120) || null;
  db.prepare(`INSERT INTO employment (user_id, pawpartner_name, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET pawpartner_name = excluded.pawpartner_name, updated_at = excluded.updated_at`).run(id, name, Date.now());
  log(req.user.id, 'schedule', `PawPartner name for ${userName(id)}: ${name || 'automatic'}`);
  res.json({ ok: true });
}));

const NOTE_KINDS = ['Note', 'Praise', 'Review', 'Coaching', 'Write-up'];
app.post('/api/admin/staff/:id/notes', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const body = str(req.body.body, 5000);
  if (!body) throw httpErr(400, 'Write the note first');
  const kind = NOTE_KINDS.includes(req.body.kind) ? req.body.kind : 'Note';
  db.prepare('INSERT INTO notes (user_id, kind, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(id, kind, body, req.user.id, Date.now());
  log(req.user.id, 'note', `Added a ${kind} for ${userName(id)}`);
  res.json({ ok: true });
}));
app.delete('/api/admin/notes/:id', requireAdmin, h((req, res) => {
  const n = db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(req.params.id));
  if (!n) throw httpErr(404, 'Not found');
  db.prepare('DELETE FROM notes WHERE id = ?').run(n.id);
  log(req.user.id, 'note', `Deleted a ${n.kind} for ${userName(n.user_id)}: ${n.body.slice(0, 200)}`);
  res.json({ ok: true });
}));

app.post('/api/admin/staff/:id/files', requireAdmin, takeFile, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title');
  const f = saveUpload(req.file);
  db.prepare('INSERT INTO staff_files (user_id, title, file, orig_name, size, expires, staff_visible, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, title, f.file, f.orig_name, f.size, optDate(req.body.expires), req.body.staff_visible === '1' ? 1 : 0, req.user.id, Date.now());
  log(req.user.id, 'file', `Uploaded “${title}” for ${userName(id)}`);
  res.json({ ok: true });
}));

app.get('/api/admin/activity', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 300').all().map((a) => ({ ...a, name: userName(a.user_id) })));
});

// ---- PawPartner schedule ---------------------------------------------------------------------------
// The PawPartner names seen in the feed.
const ppPeople = () => db.prepare('SELECT DISTINCT person FROM pp_events ORDER BY person COLLATE NOCASE').all().map((r) => r.person);

// The PawPartner name for a login: the one set on their record, else the only feed name
// whose first name matches the login's name ("Megan" → "Megan Munson").
function personFor(userId) {
  const e = db.prepare('SELECT pawpartner_name FROM employment WHERE user_id = ?').get(userId);
  if (e && e.pawpartner_name) return e.pawpartner_name;
  const u = users.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  if (!u) return null;
  const first = u.name.trim().split(/\s+/)[0].toLowerCase();
  const full = u.name.trim().toLowerCase();
  const people = ppPeople();
  const exact = people.filter((p) => p.toLowerCase() === full);
  if (exact.length === 1) return exact[0];
  const hits = people.filter((p) => p.split(/\s+/)[0].toLowerCase() === first);
  return hits.length === 1 ? hits[0] : null;
}

// ---- groomers ----
// Groomers (ticked on the Schedule tab for the schedules site's Grooming tab) have no
// schedule in the HR portal: left out of the staff schedule, no shifts shown.
const isGroomer = (userId) => !!(users.prepare('SELECT grooming FROM users WHERE id = ? AND active = 1').get(userId) || {}).grooming;
const scheduleSource = (userId) => (isGroomer(userId) ? 'none' : 'pawpartner');

const scheduleRows = (person, from, to) => db.prepare(`SELECT uid, person, kind, job, note, start_date, start_time, end_date, end_time
  FROM pp_events WHERE person = ? AND end_date >= ? AND start_date <= ? ORDER BY start_date, start_time`).all(person, from, to);
function scheduleFor(userId, from, to) {
  if (scheduleSource(userId) === 'none') return [];
  const person = personFor(userId);
  return person ? scheduleRows(person, from, to) : [];
}
const syncInfo = () => ({ synced_at: Number(getSetting('pp_synced_at')) || null, error: getSetting('pp_error'), tried_at: Number(getSetting('pp_tried_at')) || null });

let syncing = null;
async function syncSchedule() {
  if (syncing) return syncing;
  syncing = (async () => {
    setSetting('pp_tried_at', Date.now());
    try {
      const events = await pawpartner.fetchSchedule();
      if (!events.length) throw new Error('PawPartner calendar came back empty');
      const ins = db.prepare(`INSERT OR REPLACE INTO pp_events (uid, person, kind, job, note, start_date, start_time, end_date, end_time)
        VALUES (@uid, @person, @kind, @job, @note, @start_date, @start_time, @end_date, @end_time)`);
      db.transaction(() => {
        db.exec('DELETE FROM pp_events');
        for (const e of events) ins.run(e);
      })();
      setSetting('pp_synced_at', Date.now());
      setSetting('pp_error', null);
      return events.length;
    } catch (err) {
      console.error('PawPartner schedule sync failed:', err.message);
      setSetting('pp_error', String(err.message).slice(0, 300));
      throw err;
    } finally { syncing = null; }
  })();
  return syncing;
}
// Every 30 minutes (PawPartner's own feed says to check every 15), and at start-up.
if (process.env.PAWPARTNER_ICS_URL) {
  setTimeout(() => syncSchedule().catch(() => {}), 3000).unref();
  setInterval(() => syncSchedule().catch(() => {}), 30 * 60000).unref();
}

app.get('/api/schedule', requireUser, h((req, res) => {
  const from = optDate(req.query.from) || addDays(today(), -7);
  const to = optDate(req.query.to) || addDays(from, 70);
  if (to > addDays(from, 400)) throw httpErr(400, 'That range is too long');
  // Admins can look at anyone's: ?user=<login id>, or ?pp=<PawPartner name> for someone with no login.
  if (req.user.is_admin && req.query.pp) {
    const name = String(req.query.pp);
    if (!ppPeople().includes(name)) throw httpErr(404, 'Not in PawPartner');
    return res.json({ source: 'pawpartner', person: name, name, events: scheduleRows(name, from, to), sync: syncInfo() });
  }
  let uid = req.user.id;
  if (req.user.is_admin && req.query.user) {
    uid = Number(req.query.user);
    if (!users.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) throw httpErr(404, 'Not found');
  }
  const source = scheduleSource(uid);
  res.json({ source, person: source === 'none' ? null : personFor(uid), name: userName(uid), events: scheduleFor(uid, from, to), sync: syncInfo() });
}));

// Everyone's week (admins): each login with their PawPartner shifts.
app.get('/api/admin/schedule', requireAdmin, h((req, res) => {
  const from = optDate(req.query.from) || today();
  const to = optDate(req.query.to) || addDays(from, 6);
  if (to > addDays(from, 62)) throw httpErr(400, 'That range is too long');
  const matched = new Set();
  const rows = staffList().flatMap((s) => {
    const person = personFor(s.id);
    if (person) matched.add(person); // a groomer's PawPartner shifts are left out, not listed as someone else
    if (scheduleSource(s.id) === 'none') return [];   // groomers: not on the staff schedule
    return [{ id: s.id, name: s.name, color: s.color, person, source: 'pawpartner', events: person ? scheduleRows(person, from, to) : [] }];
  });
  // PawPartner people with no login here still show, so nobody's shifts go missing.
  for (const p of ppPeople()) if (!matched.has(p)) rows.push({ id: null, name: p, color: '#9a94a6', person: p, events: scheduleRows(p, from, to) });
  res.json({ from, to, rows, sync: syncInfo() });
}));

app.post('/api/admin/schedule/refresh', requireAdmin, h(async (req, res) => {
  const last = Number(getSetting('pp_tried_at')) || 0;
  if (Date.now() - last < 60000) throw httpErr(429, 'It just refreshed — try again in a minute');
  const n = await syncSchedule().catch((err) => { throw httpErr(502, `PawPartner: ${err.message}`); });
  log(req.user.id, 'schedule', `Refreshed the PawPartner schedule (${n} entries)`);
  res.json({ ok: true, count: n, sync: syncInfo() });
}));

// ---- Montana MW-4 (state withholding) ----------------------------------------------------------
// ---- Exit Feedback Form (2026-12-15): owners assign it, the person fills it in ----------------
// ---- time off ----------------------------------------------------------------------------
app.get('/api/timeoff', requireUser, (req, res) => res.json({ mine: timeoff.mine(req.user.id), email: !!emailOf(req.user.id) }));
app.post('/api/timeoff', requireUser, h((req, res) => res.json({ ok: true, request: timeoff.create(req.user.id, req.body || {}) })));
app.post('/api/timeoff/:id/cancel', requireUser, h((req, res) => { timeoff.cancel(Number(req.params.id), req.user); res.json({ ok: true }); }));
app.get('/api/admin/timeoff', requireAdmin, (req, res) => {
  const withEmail = (rows) => rows.map((r) => ({ ...r, email: !!emailOf(r.user_id) }));
  res.json({ pending: withEmail(timeoff.pending()), decided: withEmail(timeoff.all(addDays(today(), -60))), email_ready: notify.staffReady() });
});
app.post('/api/admin/timeoff/:id/decide', requireAdmin, h(async (req, res) => {
  const b = req.body || {};
  res.json({ ok: true, ...(await timeoff.decide(Number(req.params.id), req.user, b.status, b.note)) });
}));
// Paper requests (2026-12-17): an owner enters one for an employee, optionally with a scan/photo.
app.post('/api/admin/timeoff', requireAdmin, takeFile, h(async (req, res) => {
  const b = req.body || {};
  const uid = Number(b.user_id);
  const who = allLogins().find((u) => u.id === uid && u.active);
  if (!who) throw httpErr(400, 'Pick the employee');
  const paper = req.file ? saveUpload(req.file) : null;
  try { res.json({ ok: true, ...(await timeoff.createPaper(req.user, uid, b, paper)) }); } catch (err) { if (paper) removeStored(paper.file); throw err; }
}));
app.post('/api/admin/timeoff/:id/paper', requireAdmin, takeFile, h((req, res) => {
  const paper = saveUpload(req.file);
  let old;
  try { old = timeoff.setPaper(Number(req.params.id), req.user, paper); } catch (err) { removeStored(paper.file); throw err; }
  if (old) removeStored(old);
  res.json({ ok: true });
}));
app.delete('/api/admin/timeoff/:id/paper', requireAdmin, h((req, res) => {
  const old = timeoff.setPaper(Number(req.params.id), req.user, null);
  if (old) removeStored(old);
  res.json({ ok: true });
}));
app.get('/api/admin/timeoff/:id/paper', requireAdmin, (req, res) => {
  const r = timeoff.raw(Number(req.params.id));
  if (!r || !r.paper_file) return res.status(404).json({ error: 'No paper copy' });
  log(req.user.id, 'timeoff', `Opened the paper copy of ${userName(r.user_id)}’s time off: ${timeoff.when(r)}`);
  sendStored(res, { file: r.paper_file, orig_name: r.paper_name || 'time-off-request' }, req.query.download === '1');
});
app.post('/api/admin/timeoff/:id/email', requireAdmin, h(async (req, res) => {   // resend the decision
  const r = timeoff.get(Number(req.params.id));
  if (!r || !['approved', 'denied'].includes(r.status)) throw httpErr(400, 'Nothing to send');
  res.json({ ok: true, ...(await timeoff.tellStaff(r.id, req.user.id)) });
}));

// ---- notices ----------------------------------------------------------------------------
// /api/notices/* is also reached from thepack.motherpuppers.net (nginx proxies it here), so it
// works for any signed-in login, HR access or not.
function requireLogin(req, res, next) {
  const u = mpauth.userFrom(req, res, users, AUTH);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  req.user = u;
  next();
}
app.get('/api/notices', requireLogin, (req, res) => res.json(req.user.is_admin ? notices.ownerView() : notices.mine(req.user.id)));
app.post('/api/notices/:id/open', requireLogin, h((req, res) => { notices.open(Number(req.params.id), req.user.id); res.json({ ok: true }); }));
app.post('/api/notices/:id/ack', requireLogin, h((req, res) => { notices.ack(Number(req.params.id), req.user, req.ip); res.json({ ok: true, ...notices.mine(req.user.id) }); }));
app.get('/api/admin/notices', requireAdmin, (req, res) => res.json({ notices: notices.adminList(), staff: notices.staff(), email_ready: notify.ready() }));
app.post('/api/admin/notices', requireAdmin, h((req, res) => res.json({ ok: true, id: notices.create(req.body || {}, req.user) })));
app.put('/api/admin/notices/:id', requireAdmin, h((req, res) => { notices.update(Number(req.params.id), req.body || {}, req.user); res.json({ ok: true }); }));
app.put('/api/admin/notices/:id/archive', requireAdmin, h((req, res) => { notices.archive(Number(req.params.id), !!(req.body && req.body.archived), req.user); res.json({ ok: true }); }));
app.delete('/api/admin/notices/:id', requireAdmin, h((req, res) => { notices.remove(Number(req.params.id), req.user); res.json({ ok: true }); }));

// ---- admin notes: owners only, shown on The Pack (nginx sends /api/admin-notes there to this app) ----
const requireOwner = (req, res, next) => requireLogin(req, res, () => (req.user.is_admin ? next() : res.status(403).json({ error: 'Admins only' })));
app.get('/api/admin-notes', requireOwner, (req, res) => res.json(adminNotes.list()));
app.post('/api/admin-notes', requireOwner, h((req, res) => { adminNotes.create(req.body || {}, req.user); res.json(adminNotes.list()); }));
app.put('/api/admin-notes/:id', requireOwner, h((req, res) => { adminNotes.update(Number(req.params.id), req.body || {}, req.user); res.json(adminNotes.list()); }));
app.delete('/api/admin-notes/:id', requireOwner, h((req, res) => { adminNotes.remove(Number(req.params.id), req.user); res.json(adminNotes.list()); }));

app.get('/api/exit', requireUser, (req, res) => {
  const o = exitf.open(req.user.id);
  res.json({ form: exitf.FORM, open: o ? { id: o.id, assigned_at: o.assigned_at } : null, prefill_name: req.user.name,
    mine: exitf.rows(req.user.id).filter((r) => r.submitted_at).map((r) => ({ id: r.id, submitted_at: r.submitted_at, name: r.name })) });
});
app.post('/api/exit', requireUser, h((req, res) => {
  const r = exitf.submit(req.user.id, req.body || {}, req.ip);
  log(req.user.id, 'exit', 'Filled out their exit feedback form');
  notify.notifyExit({ name: req.user.name, userId: req.user.id, at: r.submitted_at, tz: TZ })
    .catch((err) => { console.error('Exit form email failed:', err.message); log(req.user.id, 'exit', `Email to Tammie about this exit form failed: ${err.message}`.slice(0, 300)); });
  res.json({ ok: true, id: r.id });
}));
app.get('/api/exit/:id/pdf', requireUser, h(async (req, res) => {
  const r = exitf.byId(Number(req.params.id));
  if (!r || !r.submitted_at || (r.user_id !== req.user.id && !req.user.is_admin)) throw httpErr(404, 'Not found');
  const buf = await exitf.pdf(r);
  if (r.user_id !== req.user.id) log(req.user.id, 'exit', `Opened ${userName(r.user_id)}'s exit feedback form`);
  const fname = `Exit Feedback Form - ${userName(r.user_id)}.pdf`.replace(/[^\w .-]/g, '');
  res.set('Content-Type', 'application/pdf');
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Disposition', `${req.query.dl === '1' ? 'attachment' : 'inline'}; filename="${fname}"`);
  res.send(buf);
}));
app.post('/api/admin/staff/:id/exit', requireAdmin, h(async (req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const u = allLogins().find((x) => x.id === id);
  if (!u) throw httpErr(404, 'Not found');
  exitf.assign(id, req.user.id, (req.body || {}).note);
  log(req.user.id, 'exit', `Gave ${u.name} the exit feedback form`);
  const hasHr = u.is_admin || u.apps.includes('hr');
  const emailed = req.body && req.body.email === false || !hasHr || !u.active ? null : await remind([id], req.user.id, 'exit feedback form');
  res.json({ ok: true, emailed, no_access: !hasHr || !u.active });
}));
app.delete('/api/admin/exit/:id', requireAdmin, (req, res) => {
  const r = exitf.unassign(Number(req.params.id));
  log(req.user.id, 'exit', `Took back the exit feedback form from ${userName(r.user_id)}`);
  res.json({ ok: true });
});

app.get('/api/mw4', requireUser, h((req, res) => {
  res.json({
    enabled: mw4.enabled(), form_version: mw4.FORM_VERSION, not_needed: mw4NotNeeded().has(req.user.id),
    mine: mw4.rows(req.user.id), prefill: mw4.enabled() ? mw4.prefill(req.user.id) : null,
  });
}));
app.post('/api/mw4', requireUser, h((req, res) => {
  const replaced = !!mw4.latest(req.user.id);
  const r = mw4.submit(req.user.id, req.body || {}, req.ip);
  log(req.user.id, 'mw4', 'Signed a Montana MW-4 (state withholding)');
  // Tell Tammie (NOTIFY_TO); a failed email never stops the signing.
  notify.notifyMw4({ name: req.user.name, userId: req.user.id, signedAt: r.signed_at, tz: TZ, replaced })
    .catch((err) => { console.error('MW-4 email failed:', err.message); log(req.user.id, 'mw4', `Email to Tammie about this MW-4 failed: ${err.message}`.slice(0, 300)); });
  res.json({ ok: true, ...r });
}));
app.get('/api/mw4/:id/pdf', requireUser, h(async (req, res) => {
  const row = mw4.byId(Number(req.params.id));
  if (!row || (row.user_id !== req.user.id && !req.user.is_admin)) throw httpErr(404, 'Not found');
  const buf = await mw4.pdf(row);
  if (row.user_id !== req.user.id) log(req.user.id, 'mw4', `Opened ${userName(row.user_id)}'s MW-4`);
  const d = new Date(row.signed_at).toLocaleDateString('en-CA', { timeZone: TZ });
  const name = `MW-4 ${userName(row.user_id)} ${d}.pdf`.replace(/[^\w .-]/g, '');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${name}"`);
  res.send(buf);
}));
app.get('/api/admin/mw4', requireAdmin, (req, res) => {
  const skip = mw4NotNeeded();
  res.json({
    enabled: mw4.enabled(), form_version: mw4.FORM_VERSION, employer: mw4.employer(),
    email_ready: notify.staffReady(),
    staff: staffList().map((s) => ({ id: s.id, name: s.name, color: s.color, email: emailOf(s.id), not_needed: skip.has(s.id), latest: mw4.summary(mw4.latest(s.id)) })),
  });
});
app.put('/api/admin/mw4/employer', requireAdmin, h((req, res) => {
  const e = mw4.saveEmployer(req.body || {});
  log(req.user.id, 'mw4', 'Updated the employer details printed on MW-4 forms');
  res.json({ ok: true, employer: e });
}));
app.put('/api/admin/mw4/needed/:id', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const skip = mw4NotNeeded();
  if (req.body && req.body.needed === false) skip.add(id); else skip.delete(id);
  setSetting('mw4_not_needed', JSON.stringify([...skip]));
  log(req.user.id, 'mw4', `${userName(id)}: MW-4 ${skip.has(id) ? 'not needed' : 'needed'}`);
  res.json({ ok: true });
}));

// ---- Form I-9 (employment eligibility, 2026-12-09) ----------------------------------------------
app.get('/api/i9', requireUser, h((req, res) => {
  const e = i9.employer();
  let fallback = null;   // first time: name and address from their MW-4
  if (i9.enabled() && !i9.latest(req.user.id) && mw4.enabled()) {
    const m = mw4.prefill(req.user.id);
    if (m) fallback = { first: m.first.replace(/\s+[A-Za-z]\.?$/, ''), mi: (m.first.match(/\s([A-Za-z])\.?$/) || [])[1] || '', last: m.last, address: m.address, city: m.city, state: m.state, zip: m.zip };
  }
  res.json({
    enabled: i9.enabled(), form_version: i9.FORM_VERSION, not_needed: i9NotNeeded().has(req.user.id), everify: !!e.everify,
    new_requested: i9.allowNew().has(req.user.id),
    attest: i9.S1_ATTEST, email: emailOf(req.user.id),
    mine: i9.rows(req.user.id).map(i9.summary), prefill: i9.enabled() ? i9.prefill(req.user.id, fallback) : null,
  });
}));
app.post('/api/i9', requireUser, h((req, res) => {
  const r = i9.submitS1(req.user.id, req.body || {}, req.ip);
  log(req.user.id, 'i9', `Signed Section 1 of ${r.fresh ? 'a new ' : ''}Form I-9${r.replaced ? ' (replacing their unfinished one)' : ''}`);
  notify.notifyI9({ name: req.user.name, userId: req.user.id, signedAt: r.s1_at, tz: TZ, replaced: r.replaced })
    .catch((err) => { console.error('I-9 email failed:', err.message); log(req.user.id, 'i9', `Email to Tammie about this I-9 failed: ${err.message}`.slice(0, 300)); });
  res.json({ ok: true, ...r });
}));
app.get('/api/i9/:id/pdf', requireUser, h(async (req, res) => {
  const row = i9.byId(Number(req.params.id));
  if (!row || (row.user_id !== req.user.id && !req.user.is_admin)) throw httpErr(404, 'Not found');
  // Owners can add the document copies (?copies=1); employees never get them.
  const copies = req.user.is_admin && !!req.query.copies;
  const buf = await i9.pdf(row, { employeeLogin: loginOf(row.user_id), adminLogin: row.s2_admin_id ? loginOf(row.s2_admin_id) : '', logins: loginMap(), copies });
  if (row.user_id !== req.user.id) log(req.user.id, 'i9', `Opened ${userName(row.user_id)}'s I-9${copies ? ' with document copies' : ''}`);
  const d = new Date(row.s1_at).toLocaleDateString('en-CA', { timeZone: TZ });
  const name = `I-9 ${userName(row.user_id)} ${d}.pdf`.replace(/[^\w .-]/g, '');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${name}"`);
  res.send(buf);
}));
app.get('/api/admin/i9', requireAdmin, (req, res) => {
  const skip = i9NotNeeded();
  res.json({
    enabled: i9.enabled(), form_version: i9.FORM_VERSION, employer: i9.employer(), email_ready: notify.staffReady(),
    staff: staffList().map((s) => ({ id: s.id, name: s.name, color: s.color, email: emailOf(s.id), not_needed: skip.has(s.id), latest: i9.summary(i9.latest(s.id)) })),
  });
});
// Section 1 for an owner to complete Section 2 (SSN left out). Each open is logged.
app.get('/api/admin/i9/:id', requireAdmin, h((req, res) => {
  const row = i9.byId(Number(req.params.id));
  if (!row) throw httpErr(404, 'Not found');
  log(req.user.id, 'i9', `Opened ${userName(row.user_id)}'s I-9 Section 1`);
  const cur = i9.latest(row.user_id);
  res.json({ ...i9.forReview(row), name: userName(row.user_id), mine: row.user_id === req.user.id, current: !!cur && cur.id === row.id,
    s2_by: row.s2_admin_id ? userName(row.s2_admin_id) : null, everify: !!i9.employer().everify, attest: i9.S2_ATTEST, sb_attest: i9.SB_ATTEST, employer: i9.employer(),
    auth_exp_now: row.auth_exp, new_requested: i9.allowNew().has(row.user_id),
    supps: i9.supps(row.id).map(i9.suppView), files: i9.files(row.id).map((f) => ({ ...f, by: userName(f.uploaded_by) })) });
}));
// Supplement B: reverification, rehire (within 3 years) or a new name.
app.post('/api/admin/i9/:id/supplement', requireAdmin, h((req, res) => {
  const row = i9.byId(Number(req.params.id));
  if (!row) throw httpErr(404, 'Not found');
  const r = i9.addSupp(row, req.user, req.body || {}, req.ip);
  log(req.user.id, 'i9', `Signed Supplement B (reverification/rehire) on ${userName(row.user_id)}'s I-9`);
  res.json({ ok: true, ...r });
}));
// Ask someone for a brand-new I-9 (or take the request back).
app.put('/api/admin/i9/new/:id', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const on = !!(req.body && req.body.on);
  const l = i9.latest(id);
  if (on && !(l && l.s2_at)) throw httpErr(409, 'Their current I-9 isn’t finished yet: they can already correct Section 1');
  i9.setAllowNew(id, on);
  log(req.user.id, 'i9', `${on ? 'Asked' : 'Stopped asking'} ${userName(id)} ${on ? 'for' : 'about'} a new I-9`);
  res.json({ ok: true });
}));
// Copies of the documents the employee presented.
app.post('/api/admin/i9/:id/files', requireAdmin, takeFile, h(async (req, res) => {
  const row = i9.byId(Number(req.params.id));
  if (!row) throw httpErr(404, 'Not found');
  const r = await i9.addFile(row, req.user, req.file, req.body || {});
  log(req.user.id, 'i9', `Added a document copy to ${userName(row.user_id)}'s I-9`);
  res.json({ ok: true, ...r });
}));
app.get('/api/admin/i9/files/:fid', requireAdmin, h((req, res) => {
  const f = i9.fileById(Number(req.params.fid));
  if (!f) throw httpErr(404, 'Not found');
  const row = i9.byId(f.i9_id);
  const buf = i9.readFile(f);
  log(req.user.id, 'i9', `Opened a document copy on ${row ? userName(row.user_id) : 'an'}'s I-9`);
  const ext = f.mime === 'application/pdf' ? 'pdf' : 'jpg';
  res.set('Content-Type', f.mime);
  res.set('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${`I-9 copy ${f.label}`.replace(/[^\w .-]/g, '').slice(0, 80)}.${ext}"`);
  res.send(buf);
}));
app.delete('/api/admin/i9/files/:fid', requireAdmin, h((req, res) => {
  const f = i9.fileById(Number(req.params.fid));
  if (!f) throw httpErr(404, 'Not found');
  const row = i9.byId(f.i9_id);
  i9.deleteFile(f);
  log(req.user.id, 'i9', `Deleted the document copy “${f.label}” from ${row ? userName(row.user_id) : 'an'}'s I-9`);
  res.json({ ok: true });
}));
app.post('/api/admin/i9/:id/section2', requireAdmin, h((req, res) => {
  const row = i9.byId(Number(req.params.id));
  if (!row) throw httpErr(404, 'Not found');
  const r = i9.submitS2(row, req.user, req.body || {}, req.ip);
  log(req.user.id, 'i9', `Completed Section 2 of ${userName(row.user_id)}'s I-9`);
  res.json({ ok: true, ...r });
}));
app.put('/api/admin/i9/employer', requireAdmin, h((req, res) => {
  const e = i9.saveEmployer(req.body || {});
  log(req.user.id, 'i9', 'Updated the employer details printed on I-9 forms');
  res.json({ ok: true, employer: e });
}));
app.put('/api/admin/i9/needed/:id', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const skip = i9NotNeeded();
  if (req.body && req.body.needed === false) skip.add(id); else skip.delete(id);
  setSetting('i9_not_needed', JSON.stringify([...skip]));
  log(req.user.id, 'i9', `${userName(id)}: I-9 ${skip.has(id) ? 'not needed here' : 'needed'}`);
  res.json({ ok: true });
}));

// Owners' Claude assistant (2026-12-17): see server/assistant.js.
require('./assistant')({ app, db, requireAdmin, h, httpErr, str, userName, log, today, tz: TZ, fileDir: FILE_DIR, signer, port: PORT });

// ---- errors + static -----------------------------------------------------------------------------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
});
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-store'); } }));
app.get('*', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-hr on 127.0.0.1:${PORT}`));
