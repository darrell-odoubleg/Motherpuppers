// hr.motherpuppers.net: the Mother Puppers HR portal. Staff sign in with the cleaning
// app's logins (shared/mpauth.js); any active login can use it. Cleaning admins
// (is_admin) are HR admins.
//
// Staff: announcements, time-off requests, handbook/policies with sign-off, their own
// contact + emergency info, their certificates, and a staff directory.
// Admins also: approve/deny time off, post announcements, upload policies and see who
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
const { notifyTimeOff } = require('./notify');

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
  CREATE TABLE IF NOT EXISTS timeoff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL,
    kind TEXT NOT NULL, hours REAL, reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending',     -- pending / approved / denied / cancelled
    decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
    created_at INTEGER NOT NULL,
    emailed_at INTEGER, email_error TEXT, email_tries INTEGER NOT NULL DEFAULT 0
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
  CREATE TABLE IF NOT EXISTS staff_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, title TEXT NOT NULL,
    file TEXT NOT NULL, orig_name TEXT NOT NULL, size INTEGER NOT NULL,
    expires TEXT,                               -- e.g. Pet CPR certificate
    staff_visible INTEGER NOT NULL DEFAULT 1,
    uploaded_by INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT, at INTEGER NOT NULL
  );
`);

// Logins are the cleaning app's users, read-only (accounts are managed on cleaning /admin).
const users = new Database(process.env.CLEANING_DB || path.join(__dirname, '..', '..', 'db', 'cleaning.db'), {
  readonly: true, fileMustExist: true,
});
const staffList = () => users.prepare('SELECT id, name, username, color, is_admin FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').all();
const userName = (id) => (users.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || `#${id}`;

const log = (uid, action, detail) => db.prepare('INSERT INTO activity (user_id, action, detail, at) VALUES (?, ?, ?, ?)').run(uid, action, detail || null, Date.now());

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

function requireUser(req, res, next) {
  const u = mpauth.userFrom(req, res, users);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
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
  return { file: name, orig_name: path.basename(f.originalname).slice(0, 200), size: f.size };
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
app.post('/api/login', mpauth.loginRoute(users, null));
app.post('/api/logout', mpauth.logoutRoute(users));
app.all('/api/auth/ping', mpauth.pingRoute(users));

app.get('/api/me', requireUser, (req, res) => {
  const u = req.user;
  res.json({ id: u.id, name: u.name, username: u.username, color: u.color, is_admin: !!u.is_admin, today: today() });
});

// ---- home: what needs attention ----------------------------------------------------
const docsToSign = (uid) => db.prepare(`
  SELECT d.id, d.title, d.version FROM documents d
  WHERE d.archived = 0 AND d.requires_ack = 1
    AND NOT EXISTS (SELECT 1 FROM acks a WHERE a.doc_id = d.id AND a.user_id = ? AND a.version = d.version)
  ORDER BY d.title COLLATE NOCASE`).all(uid);

app.get('/api/home', requireUser, (req, res) => {
  const t = today();
  const out = {
    announcements: db.prepare('SELECT id, title, body, pinned, created_by, created_at, updated_at FROM announcements ORDER BY pinned DESC, created_at DESC LIMIT 20').all()
      .map((a) => ({ ...a, author: userName(a.created_by) })),
    to_sign: docsToSign(req.user.id),
    my_timeoff: db.prepare("SELECT * FROM timeoff WHERE user_id = ? AND status IN ('pending','approved') AND end_date >= ? ORDER BY start_date").all(req.user.id, t),
    off_soon: db.prepare("SELECT user_id, start_date, end_date, kind, hours FROM timeoff WHERE status = 'approved' AND end_date >= ? AND start_date <= ? ORDER BY start_date").all(t, addDays(t, 14))
      .map((r) => ({ ...r, name: userName(r.user_id), kind: req.user.is_admin || r.user_id === req.user.id ? r.kind : null })),
    my_expiring: db.prepare('SELECT id, title, expires FROM staff_files WHERE user_id = ? AND staff_visible = 1 AND expires IS NOT NULL AND expires <= ? ORDER BY expires').all(req.user.id, addDays(t, 30)),
    profile_missing: !db.prepare("SELECT 1 FROM profiles WHERE user_id = ? AND COALESCE(phone,'') <> '' AND COALESCE(emergency_name,'') <> '' AND COALESCE(emergency_phone,'') <> ''").get(req.user.id),
  };
  if (req.user.is_admin) {
    out.admin = {
      pending: db.prepare("SELECT COUNT(*) n FROM timeoff WHERE status = 'pending'").get().n,
      expiring: db.prepare('SELECT id, user_id, title, expires FROM staff_files WHERE expires IS NOT NULL AND expires <= ? ORDER BY expires').all(addDays(t, 30))
        .map((r) => ({ ...r, name: userName(r.user_id) })),
      unsigned: db.prepare('SELECT id, title, version FROM documents WHERE archived = 0 AND requires_ack = 1').all().map((d) => {
        const signed = new Set(db.prepare('SELECT user_id FROM acks WHERE doc_id = ? AND version = ?').all(d.id, d.version).map((r) => r.user_id));
        const missing = staffList().filter((s) => !signed.has(s.id)).map((s) => s.name);
        return { ...d, missing };
      }).filter((d) => d.missing.length),
    };
  }
  res.json(out);
});

// ---- my info ---------------------------------------------------------------------
const PROFILE_FIELDS = { legal_name: 120, phone: 40, email: 160, address: 400, birthday: 10, emergency_name: 120, emergency_phone: 40, emergency_relation: 60, shirt_size: 20 };
function readProfile(id) {
  return db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(id) || { user_id: id, share_contact: 1 };
}
function writeProfile(id, body) {
  const v = {};
  for (const [k, max] of Object.entries(PROFILE_FIELDS)) v[k] = str(body[k], max) || null;
  if (v.birthday && !isDate(v.birthday)) throw httpErr(400, 'Birthday must be a date');
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) throw httpErr(400, 'That email address doesn’t look right');
  v.share_contact = body.share_contact === false || body.share_contact === 0 ? 0 : 1;
  db.prepare(`INSERT INTO profiles (user_id, ${Object.keys(v).join(', ')}, updated_at)
    VALUES (@user_id, ${Object.keys(v).map((k) => '@' + k).join(', ')}, @updated_at)
    ON CONFLICT(user_id) DO UPDATE SET ${Object.keys(v).map((k) => `${k} = excluded.${k}`).join(', ')}, updated_at = excluded.updated_at`)
    .run({ ...v, user_id: id, updated_at: Date.now() });
}
// What a staff member may see of their own employment record (not pay, not notes).
const publicEmployment = (id) => {
  const e = db.prepare('SELECT position, hire_date, emp_type, status FROM employment WHERE user_id = ?').get(id);
  return e || {};
};

app.get('/api/profile', requireUser, (req, res) => {
  res.json({ profile: readProfile(req.user.id), employment: publicEmployment(req.user.id) });
});
app.put('/api/profile', requireUser, h((req, res) => {
  writeProfile(req.user.id, req.body || {});
  log(req.user.id, 'profile', 'Updated my info');
  res.json({ ok: true });
}));

// ---- directory ---------------------------------------------------------------------
app.get('/api/directory', requireUser, (req, res) => {
  res.json(staffList().map((s) => {
    const p = readProfile(s.id);
    const share = p.share_contact || req.user.is_admin;
    return {
      id: s.id, name: s.name, color: s.color,
      position: publicEmployment(s.id).position || null,
      phone: share ? p.phone || null : null,
      email: share ? p.email || null : null,
      birthday: p.birthday ? p.birthday.slice(5) : null,   // month-day only
    };
  }));
});

// ---- time off --------------------------------------------------------------------------
const KINDS = ['Vacation', 'Sick', 'Personal', 'Unpaid', 'Other'];
const withNames = (rows) => rows.map((r) => ({ ...r, name: userName(r.user_id), decided_by_name: r.decided_by ? userName(r.decided_by) : null }));

app.get('/api/timeoff', requireUser, (req, res) => {
  res.json(withNames(db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC, id DESC LIMIT 200').all(req.user.id)));
});

// Everyone's approved time off for a month view (names + dates only).
app.get('/api/timeoff/calendar', requireUser, h((req, res) => {
  const from = optDate(req.query.from) || today();
  const to = optDate(req.query.to) || addDays(from, 42);
  const rows = db.prepare("SELECT id, user_id, start_date, end_date, hours, kind, status FROM timeoff WHERE status IN ('approved','pending') AND end_date >= ? AND start_date <= ? ORDER BY start_date").all(from, to);
  res.json(rows.filter((r) => r.status === 'approved' || req.user.is_admin || r.user_id === req.user.id)
    .map((r) => ({ ...r, name: userName(r.user_id), color: (users.prepare('SELECT color FROM users WHERE id = ?').get(r.user_id) || {}).color, kind: req.user.is_admin || r.user_id === req.user.id ? r.kind : null })));
}));

app.post('/api/timeoff', requireUser, h(async (req, res) => {
  const b = req.body || {};
  const start = optDate(b.start_date), end = optDate(b.end_date) || start;
  if (!start) throw httpErr(400, 'Pick the first day off');
  if (end < start) throw httpErr(400, 'The last day is before the first day');
  if (end > addDays(start, 60)) throw httpErr(400, 'That is more than 60 days — please talk to Tammie');
  if (start < addDays(today(), -30)) throw httpErr(400, 'That date is too far in the past');
  const kind = KINDS.includes(b.kind) ? b.kind : 'Other';
  let hours = b.hours === '' || b.hours == null ? null : Number(b.hours);
  if (hours != null && (!(hours > 0) || hours > 24)) throw httpErr(400, 'Hours must be between 0 and 24');
  if (hours != null && start !== end) hours = null;   // partial day only for one day
  const reason = str(b.reason, 1000) || null;
  const id = db.prepare('INSERT INTO timeoff (user_id, start_date, end_date, kind, hours, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, start, end, kind, hours, reason, Date.now()).lastInsertRowid;
  log(req.user.id, 'timeoff', `Requested ${kind} ${start}${end !== start ? ' to ' + end : ''}`);
  deliver(id);   // email admins in the background
  res.json({ ok: true, id });
}));

app.post('/api/timeoff/:id/cancel', requireUser, h((req, res) => {
  const r = db.prepare('SELECT * FROM timeoff WHERE id = ?').get(Number(req.params.id));
  if (!r || (r.user_id !== req.user.id && !req.user.is_admin)) throw httpErr(404, 'Not found');
  if (!['pending', 'approved'].includes(r.status)) throw httpErr(400, 'That request is already closed');
  if (r.status === 'approved' && r.end_date < today() && !req.user.is_admin) throw httpErr(400, 'That time off is already past');
  db.prepare("UPDATE timeoff SET status = 'cancelled', decided_by = ?, decided_at = ? WHERE id = ?").run(req.user.id, Date.now(), r.id);
  log(req.user.id, 'timeoff', `Cancelled time off #${r.id} (${userName(r.user_id)} ${r.start_date})`);
  res.json({ ok: true });
}));

app.get('/api/admin/timeoff', requireAdmin, (req, res) => {
  const status = ['pending', 'approved', 'denied', 'cancelled'].includes(req.query.status) ? req.query.status : null;
  const rows = status
    ? db.prepare(`SELECT * FROM timeoff WHERE status = ? ORDER BY ${status === 'pending' ? 'start_date ASC' : 'start_date DESC'}, id DESC LIMIT 300`).all(status)
    : db.prepare('SELECT * FROM timeoff ORDER BY start_date DESC, id DESC LIMIT 300').all();
  res.json(withNames(rows));
});

app.post('/api/admin/timeoff/:id/decide', requireAdmin, h((req, res) => {
  const r = db.prepare('SELECT * FROM timeoff WHERE id = ?').get(Number(req.params.id));
  if (!r) throw httpErr(404, 'Not found');
  const status = req.body && req.body.status;
  if (!['approved', 'denied'].includes(status)) throw httpErr(400, 'Approve or deny');
  if (r.status === 'cancelled') throw httpErr(400, 'That request was cancelled');
  const note = str(req.body.note, 1000) || null;
  db.prepare('UPDATE timeoff SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(status, req.user.id, Date.now(), note, r.id);
  log(req.user.id, 'timeoff', `${status === 'approved' ? 'Approved' : 'Denied'} ${userName(r.user_id)} ${r.kind} ${r.start_date}${r.end_date !== r.start_date ? ' to ' + r.end_date : ''}`);
  res.json({ ok: true });
}));

// Emails a new request to NOTIFY_TO; failures retry every 10 minutes for 2 days.
async function deliver(id) {
  const r = db.prepare('SELECT * FROM timeoff WHERE id = ?').get(id);
  if (!r || r.emailed_at || r.status !== 'pending') return;
  try {
    await notifyTimeOff({ ...r, name: userName(r.user_id) });
    db.prepare('UPDATE timeoff SET emailed_at = ?, email_error = NULL, email_tries = email_tries + 1 WHERE id = ?').run(Date.now(), id);
  } catch (err) {
    console.error(`timeoff ${id} email failed:`, err.message);
    db.prepare('UPDATE timeoff SET email_error = ?, email_tries = email_tries + 1 WHERE id = ?').run(String(err.message).slice(0, 500), id);
  }
}
setInterval(async () => {
  const rows = db.prepare("SELECT id FROM timeoff WHERE emailed_at IS NULL AND status = 'pending' AND created_at > ? ORDER BY id").all(Date.now() - 2 * 86400000);
  for (const r of rows) await deliver(r.id);
}, 10 * 60000).unref();

// ---- announcements ----------------------------------------------------------------------
app.post('/api/admin/announcements', requireAdmin, h((req, res) => {
  const title = str(req.body.title, 150), body = str(req.body.body, 5000);
  if (!title || !body) throw httpErr(400, 'Add a title and a message');
  const id = db.prepare('INSERT INTO announcements (title, body, pinned, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(title, body, req.body.pinned ? 1 : 0, req.user.id, Date.now()).lastInsertRowid;
  log(req.user.id, 'announcement', `Posted “${title}”`);
  res.json({ ok: true, id });
}));
app.put('/api/admin/announcements/:id', requireAdmin, h((req, res) => {
  const title = str(req.body.title, 150), body = str(req.body.body, 5000);
  if (!title || !body) throw httpErr(400, 'Add a title and a message');
  const r = db.prepare('UPDATE announcements SET title = ?, body = ?, pinned = ?, updated_at = ? WHERE id = ?').run(title, body, req.body.pinned ? 1 : 0, Date.now(), Number(req.params.id));
  if (!r.changes) throw httpErr(404, 'Not found');
  log(req.user.id, 'announcement', `Edited “${title}”`);
  res.json({ ok: true });
}));
app.delete('/api/admin/announcements/:id', requireAdmin, h((req, res) => {
  const a = db.prepare('SELECT title FROM announcements WHERE id = ?').get(Number(req.params.id));
  if (!a) throw httpErr(404, 'Not found');
  db.prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id));
  log(req.user.id, 'announcement', `Deleted “${a.title}”`);
  res.json({ ok: true });
}));

// ---- handbook + policies -------------------------------------------------------------------
app.get('/api/documents', requireUser, (req, res) => {
  const all = req.user.is_admin && req.query.all === '1';
  const docs = db.prepare(`SELECT id, title, description, category, orig_name, size, requires_ack, version, archived, created_at, updated_at
    FROM documents ${all ? '' : 'WHERE archived = 0'} ORDER BY category COLLATE NOCASE, title COLLATE NOCASE`).all();
  const mine = db.prepare('SELECT doc_id, version, at, typed_name FROM acks WHERE user_id = ?').all(req.user.id);
  res.json(docs.map((d) => {
    const a = mine.filter((x) => x.doc_id === d.id).sort((x, y) => y.version - x.version)[0];
    return { ...d, my_ack: a ? { version: a.version, at: a.at, current: a.version === d.version } : null };
  }));
});

app.get('/api/documents/:id/file', requireUser, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d || (d.archived && !req.user.is_admin)) return res.status(404).json({ error: 'Not found' });
  sendStored(res, d, req.query.dl === '1');
});

app.post('/api/documents/:id/ack', requireUser, h((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ? AND archived = 0').get(Number(req.params.id));
  if (!d || !d.requires_ack) throw httpErr(404, 'Not found');
  const typed = str(req.body.typed_name, 120);
  if (typed.length < 2) throw httpErr(400, 'Type your full name to sign');
  db.prepare('INSERT OR IGNORE INTO acks (doc_id, user_id, version, typed_name, ip, at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(d.id, req.user.id, d.version, typed, req.ip, Date.now());
  log(req.user.id, 'signed', `Signed “${d.title}” v${d.version} as “${typed}”`);
  res.json({ ok: true });
}));

app.post('/api/admin/documents', requireAdmin, takeFile, h((req, res) => {
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title');
  const f = saveUpload(req.file);
  const id = db.prepare(`INSERT INTO documents (title, description, category, file, orig_name, size, requires_ack, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(title, str(req.body.description, 1000) || null, str(req.body.category, 60) || null,
    f.file, f.orig_name, f.size, req.body.requires_ack === '1' ? 1 : 0, req.user.id, Date.now()).lastInsertRowid;
  log(req.user.id, 'document', `Added “${title}”`);
  res.json({ ok: true, id });
}));

// Edit details; a new file makes a new version that everyone must sign again.
app.put('/api/admin/documents/:id', requireAdmin, takeFile, h((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) throw httpErr(404, 'Not found');
  const title = str(req.body.title, 150);
  if (!title) throw httpErr(400, 'Add a title');
  let file = { file: d.file, orig_name: d.orig_name, size: d.size }, version = d.version;
  if (req.file) { file = saveUpload(req.file); version += 1; }
  db.prepare(`UPDATE documents SET title = ?, description = ?, category = ?, requires_ack = ?, archived = ?, file = ?, orig_name = ?, size = ?, version = ?, updated_at = ? WHERE id = ?`)
    .run(title, str(req.body.description, 1000) || null, str(req.body.category, 60) || null, req.body.requires_ack === '1' ? 1 : 0,
      req.body.archived === '1' ? 1 : 0, file.file, file.orig_name, file.size, version, Date.now(), d.id);
  // The old file is kept: signatures on earlier versions still point at what was signed.
  log(req.user.id, 'document', `Updated “${title}”${version !== d.version ? ` (new file, v${version})` : ''}`);
  res.json({ ok: true, version });
}));

app.get('/api/admin/documents/:id/acks', requireAdmin, (req, res) => {
  const d = db.prepare('SELECT id, title, version FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Not found' });
  const acks = db.prepare('SELECT user_id, version, typed_name, at FROM acks WHERE doc_id = ? ORDER BY version DESC').all(d.id);
  res.json({ ...d, staff: staffList().map((s) => {
    const cur = acks.find((a) => a.user_id === s.id && a.version === d.version);
    const old = acks.find((a) => a.user_id === s.id && a.version !== d.version);
    return { id: s.id, name: s.name, signed: cur || null, earlier: old || null };
  }) });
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
  res.json(staffList().map((s) => {
    const e = db.prepare('SELECT * FROM employment WHERE user_id = ?').get(s.id) || {};
    const p = readProfile(s.id);
    return {
      ...s, position: e.position || null, hire_date: e.hire_date || null, emp_type: e.emp_type || null, status: e.status || null,
      phone: p.phone || null, has_emergency: !!(p.emergency_name && p.emergency_phone),
      unsigned: docsToSign(s.id).length,
      expiring: db.prepare('SELECT COUNT(*) n FROM staff_files WHERE user_id = ? AND expires IS NOT NULL AND expires <= ?').get(s.id, addDays(t, 30)).n,
    };
  }));
});

app.get('/api/admin/staff/:id', requireAdmin, (req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const s = users.prepare('SELECT id, name, username, color, is_admin, active FROM users WHERE id = ?').get(id);
  res.json({
    user: s,
    profile: readProfile(id),
    employment: db.prepare('SELECT * FROM employment WHERE user_id = ?').get(id) || {},
    notes: db.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC').all(id).map((n) => ({ ...n, by: userName(n.created_by) })),
    files: db.prepare('SELECT id, title, orig_name, size, expires, staff_visible, uploaded_by, created_at FROM staff_files WHERE user_id = ? ORDER BY created_at DESC').all(id)
      .map((f) => ({ ...f, uploaded_by_name: userName(f.uploaded_by) })),
    timeoff: withNames(db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC LIMIT 50').all(id)),
    unsigned: docsToSign(id),
  });
});

app.put('/api/admin/staff/:id/profile', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  writeProfile(id, req.body || {});
  log(req.user.id, 'profile', `Updated contact info for ${userName(id)}`);
  res.json({ ok: true });
}));

app.put('/api/admin/staff/:id/employment', requireAdmin, h((req, res) => {
  const id = staffId(req, res); if (id == null) return;
  const b = req.body || {};
  let pay = null;
  if (b.pay_rate !== '' && b.pay_rate != null) {
    pay = Math.round(Number(String(b.pay_rate).replace(/[$,]/g, '')) * 100);
    if (!Number.isFinite(pay) || pay < 0) throw httpErr(400, 'Pay rate must be a number');
  }
  const v = {
    position: str(b.position, 80) || null, hire_date: optDate(b.hire_date), end_date: optDate(b.end_date),
    emp_type: str(b.emp_type, 40) || null, status: str(b.status, 40) || null,
    pay_rate_cents: pay, pay_unit: ['hour', 'year', 'week'].includes(b.pay_unit) ? b.pay_unit : 'hour',
  };
  db.prepare(`INSERT INTO employment (user_id, position, hire_date, end_date, emp_type, status, pay_rate_cents, pay_unit, updated_at)
    VALUES (@user_id, @position, @hire_date, @end_date, @emp_type, @status, @pay_rate_cents, @pay_unit, @updated_at)
    ON CONFLICT(user_id) DO UPDATE SET position = excluded.position, hire_date = excluded.hire_date, end_date = excluded.end_date,
      emp_type = excluded.emp_type, status = excluded.status, pay_rate_cents = excluded.pay_rate_cents, pay_unit = excluded.pay_unit, updated_at = excluded.updated_at`)
    .run({ ...v, user_id: id, updated_at: Date.now() });
  log(req.user.id, 'employment', `Updated employment record for ${userName(id)}`);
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

// ---- errors + static -----------------------------------------------------------------------------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
});
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-store'); } }));
app.get('*', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-hr on 127.0.0.1:${PORT}`));
