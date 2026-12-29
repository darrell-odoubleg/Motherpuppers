require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const { db, hashPassword, checkPassword } = require('./db');

const PORT = process.env.PORT || 4200;
const app = express();
app.set('trust proxy', 1);
app.use(express.json());
// Browsers must not keep signed-in pages or data: Chrome redraws a saved copy on Back or when
// reopening a tab, which looked signed in after Sign out.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Sessions live in SQLite so restarts don't sign everyone out.
class SqliteStore extends session.Store {
  get(sid, cb) {
    const row = db.prepare('SELECT data, expires FROM sessions WHERE sid = ?').get(sid);
    if (!row || row.expires < Date.now()) return cb(null, null);
    cb(null, JSON.parse(row.data));
  }
  set(sid, sess, cb) {
    const expires = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
    db.prepare('INSERT OR REPLACE INTO sessions (sid, data, expires) VALUES (?, ?, ?)').run(sid, JSON.stringify(sess), expires);
    cb && cb(null);
  }
  destroy(sid, cb) {
    db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
    cb && cb(null);
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 3600000).unref();

app.use(session({
  store: new SqliteStore(),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === '1', maxAge: 14 * 86400000 },
}));

// ---------- auth ----------
const MAX_FAILS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const fails = new Map();

function currentUser(req) {
  if (!req.session || !req.session.userId) return null;
  return db.prepare('SELECT id, name, username, is_admin, can_edit FROM users WHERE id = ? AND active = 1').get(req.session.userId) || null;
}

function requireUser(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  req.user = u;
  next();
}

function requireEditor(req, res, next) {
  requireUser(req, res, () => {
    if (!req.user.can_edit && !req.user.is_admin) return res.status(403).json({ error: 'View-only account' });
    next();
  });
}

function requireAdmin(req, res, next) {
  requireUser(req, res, () => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
    next();
  });
}

app.post('/api/login', (req, res) => {
  const now = Date.now();
  const entry = fails.get(req.ip);
  if (entry && now - entry.first < WINDOW_MS && entry.count >= MAX_FAILS) {
    return res.status(429).json({ error: 'Too many attempts — try again in 15 minutes' });
  }
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT id, pass_hash FROM users WHERE username = ? AND active = 1').get(String(username || '').trim());
  if (u && checkPassword(password, u.pass_hash)) {
    fails.delete(req.ip);
    return req.session.regenerate(() => {
      req.session.userId = u.id;
      res.json({ ok: true });
    });
  }
  if (!entry || now - entry.first >= WINDOW_MS) fails.set(req.ip, { first: now, count: 1 });
  else entry.count += 1;
  res.status(401).json({ error: 'Wrong username or password' });
});

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get('/api/me', requireUser, (req, res) => res.json(req.user));

// ---------- project ----------
const STATUSES = ['', 'Not started', 'In progress', 'On hold', 'Complete', 'N/A'];
const TEXT_FIELDS = ['task', 'assigned', 'start_date', 'end_date', 'status', 'comments'];
const MONEY_FIELDS = ['budget', 'paid'];

function fmtMoney(c) { return c == null ? '' : '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }); }

function logChange(projectId, user, section, task, field, oldV, newV) {
  db.prepare('INSERT INTO activity (project_id, user_id, user_name, section, task, field, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(projectId, user.id, user.name, section, task, field, oldV == null ? '' : String(oldV), newV == null ? '' : String(newV));
}

const listProjects = () => db.prepare('SELECT id, name FROM projects WHERE deleted_at IS NULL ORDER BY sort, id').all();

// Which project a request is about; with none given it's the first one.
function withProject(req, res, next) {
  const id = req.query.project || (req.body || {}).project_id;
  const list = listProjects();
  req.project = id ? list.find((p) => p.id === Number(id)) : list[0];
  if (!req.project) return res.status(404).json({ error: 'Project not found' });
  next();
}

app.get('/api/project', requireUser, withProject, (req, res) => {
  const sections = db.prepare('SELECT * FROM sections WHERE project_id = ? ORDER BY sort, id').all(req.project.id);
  const tasks = db.prepare(`
    SELECT t.*, u.name updated_by_name FROM tasks t LEFT JOIN users u ON u.id = t.updated_by
    ORDER BY t.sort, t.id`).all();
  res.json({
    projects: listProjects(),
    project: req.project,
    statuses: STATUSES,
    sections: sections.map((s) => ({ ...s, tasks: tasks.filter((t) => t.section_id === s.id), files: sectionFiles(s.id) })),
  });
});

function projectName(req, res, exceptId) {
  const name = String((req.body || {}).name || '').trim().slice(0, 100);
  if (!name) { res.status(400).json({ error: 'Name is required' }); return null; }
  if (db.prepare('SELECT 1 FROM projects WHERE name = ? AND id <> ?').get(name, exceptId || 0)) {
    res.status(400).json({ error: 'There is already a project with that name' });
    return null;
  }
  return name;
}

// copy_from: id of a project to copy every section and line item from; leave out for a blank one.
app.post('/api/projects', requireEditor, (req, res) => {
  const name = projectName(req, res);
  if (!name) return;
  const from = req.body.copy_from ? listProjects().find((p) => p.id === Number(req.body.copy_from)) : null;
  if (req.body.copy_from && !from) return res.status(404).json({ error: 'The project to copy was not found' });
  const id = db.transaction(() => {
    const sort = (db.prepare('SELECT MAX(sort) m FROM projects').get().m || 0) + 10;
    const pid = db.prepare('INSERT INTO projects (name, sort) VALUES (?, ?)').run(name, sort).lastInsertRowid;
    if (from) {
      const cols = 'task, assigned, start_date, end_date, status, budget, paid, comments, sort, updated_at, updated_by';
      const insS = db.prepare('INSERT INTO sections (project_id, name, sort) VALUES (?, ?, ?)');
      const copyT = db.prepare(`INSERT INTO tasks (section_id, ${cols}) SELECT ?, ${cols} FROM tasks WHERE section_id = ? ORDER BY sort, id`);
      const fcols = 'name, stored, size, note, uploaded_at, uploaded_by';
      const copyF = db.prepare(`INSERT INTO attachments (section_id, ${fcols}) SELECT ?, ${fcols} FROM attachments WHERE section_id = ? ORDER BY id`);
      for (const s of db.prepare('SELECT * FROM sections WHERE project_id = ? ORDER BY sort, id').all(from.id)) {
        const sid = insS.run(pid, s.name, s.sort).lastInsertRowid;
        copyT.run(sid, s.id);
        copyF.run(sid, s.id);
      }
    }
    logChange(pid, req.user, '', '', 'project added', from ? `copy of ${from.name}` : '', name);
    return pid;
  })();
  res.json({ id, name });
});

app.patch('/api/projects/:id', requireEditor, (req, res) => {
  const p = listProjects().find((x) => x.id === Number(req.params.id));
  if (!p) return res.status(404).json({ error: 'Project not found' });
  const name = projectName(req, res, p.id);
  if (!name) return;
  db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, p.id);
  if (name !== p.name) logChange(p.id, req.user, '', '', 'project renamed', p.name, name);
  res.json({ id: p.id, name });
});

app.delete('/api/projects/:id', requireAdmin, (req, res) => {
  const list = listProjects();
  const p = list.find((x) => x.id === Number(req.params.id));
  if (!p) return res.status(404).json({ error: 'Project not found' });
  if (list.length === 1) return res.status(400).json({ error: "You can't delete the only project" });
  db.transaction(() => {
    // the name changes too, so it's free to use again
    db.prepare("UPDATE projects SET deleted_at = datetime('now'), name = ? WHERE id = ?").run(`${p.name} (deleted #${p.id})`, p.id);
    logChange(p.id, req.user, '', '', 'project deleted', p.name, '');
  })();
  res.json({ ok: true });
});

// Money comes in as dollars (string or number); "" / null clears it.
function parseMoney(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n)) throw new Error('Not a number');
  return Math.round(n * 100);
}

function cleanText(field, v) {
  v = String(v == null ? '' : v).trim().slice(0, 2000);
  if ((field === 'start_date' || field === 'end_date') && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Bad date');
  if (field === 'status' && !STATUSES.includes(v)) throw new Error('Bad status');
  if (field === 'task' && !v) throw new Error('Task name is required');
  return v;
}

app.patch('/api/tasks/:id', requireEditor, (req, res) => {
  const t = db.prepare('SELECT t.*, s.name section_name, s.project_id FROM tasks t JOIN sections s ON s.id = t.section_id WHERE t.id = ? AND s.project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  const body = req.body || {};
  const updates = {};
  try {
    for (const f of TEXT_FIELDS) if (f in body) updates[f] = cleanText(f, body[f]);
    for (const f of MONEY_FIELDS) if (f in body) updates[f] = parseMoney(body[f]);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const changed = Object.keys(updates).filter((f) => updates[f] !== t[f]);
  if (changed.length) {
    db.transaction(() => {
      db.prepare(`UPDATE tasks SET ${changed.map((f) => `${f} = @${f}`).join(', ')},
        updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now'), updated_by = @uid WHERE id = @id`)
        .run({ ...Object.fromEntries(changed.map((f) => [f, updates[f]])), uid: req.user.id, id: t.id });
      for (const f of changed) {
        const money = MONEY_FIELDS.includes(f);
        logChange(t.project_id, req.user, t.section_name, updates.task || t.task, f, money ? fmtMoney(t[f]) : t[f], money ? fmtMoney(updates[f]) : updates[f]);
      }
    })();
  }
  res.json(db.prepare('SELECT t.*, u.name updated_by_name FROM tasks t LEFT JOIN users u ON u.id = t.updated_by WHERE t.id = ?').get(t.id));
});

app.post('/api/sections/:id/tasks', requireEditor, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  let name;
  try { name = cleanText('task', (req.body || {}).task); } catch (e) { return res.status(400).json({ error: e.message }); }
  const sort = (db.prepare('SELECT MAX(sort) m FROM tasks WHERE section_id = ?').get(s.id).m || 0) + 10;
  const id = db.prepare(`INSERT INTO tasks (section_id, task, sort, updated_at, updated_by)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now'), ?)`).run(s.id, name, sort, req.user.id).lastInsertRowid;
  logChange(s.project_id, req.user, s.name, name, 'added', '', name);
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});

app.delete('/api/tasks/:id', requireEditor, (req, res) => {
  const t = db.prepare('SELECT t.*, s.name section_name, s.project_id FROM tasks t JOIN sections s ON s.id = t.section_id WHERE t.id = ? AND s.project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);
  logChange(t.project_id, req.user, t.section_name, t.task, 'deleted', `${t.assigned} ${fmtMoney(t.budget)}`.trim(), '');
  res.json({ ok: true });
});

// Drag-to-arrange: ids is the full new order of one section. A task coming from
// another section is moved into it; the source section's order is still valid.
app.put('/api/sections/:id/order', requireEditor, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number) : null;
  if (!ids || !ids.length || new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Bad order' });
  const find = db.prepare('SELECT t.id, t.task, t.section_id, s.name section_name, s.project_id FROM tasks t JOIN sections s ON s.id = t.section_id WHERE t.id = ? AND s.project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)');
  const before = ids.map((id) => find.get(id));
  if (before.some((t) => !t || t.project_id !== s.project_id)) return res.status(400).json({ error: 'Unknown line item — reload the page' });
  const current = db.prepare('SELECT id FROM tasks WHERE section_id = ?').all(s.id).map((r) => r.id);
  if (current.some((id) => !ids.includes(id))) return res.status(409).json({ error: 'This section changed — reload the page' });

  const moved = before.find((t) => t.id === Number(req.body.moved));
  const oldPos = moved && moved.section_id === s.id
    ? db.prepare('SELECT COUNT(*) n FROM tasks WHERE section_id = ? AND (sort < (SELECT sort FROM tasks WHERE id = ?) OR (sort = (SELECT sort FROM tasks WHERE id = ?) AND id < ?))').get(s.id, moved.id, moved.id, moved.id).n + 1
    : null;
  const upd = db.prepare('UPDATE tasks SET section_id = ?, sort = ? WHERE id = ?');
  db.transaction(() => {
    ids.forEach((id, i) => upd.run(s.id, (i + 1) * 10, id));
    if (moved) {
      const from = moved.section_id === s.id ? `#${oldPos}` : `${moved.section_name}`;
      logChange(s.project_id, req.user, s.name, moved.task, 'moved', from, `#${ids.indexOf(moved.id) + 1}${moved.section_id === s.id ? '' : ` in ${s.name}`}`);
    }
  })();
  res.json({ ok: true });
});

app.post('/api/sections', requireEditor, withProject, (req, res) => {
  const name = String((req.body || {}).name || '').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'Name is required' });
  const sort = (db.prepare('SELECT MAX(sort) m FROM sections WHERE project_id = ?').get(req.project.id).m || 0) + 10;
  const id = db.prepare('INSERT INTO sections (project_id, name, sort) VALUES (?, ?, ?)').run(req.project.id, name, sort).lastInsertRowid;
  logChange(req.project.id, req.user, name, '', 'section added', '', name);
  res.json({ id, name, sort, tasks: [], files: [] });
});

app.patch('/api/sections/:id', requireEditor, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const name = String((req.body || {}).name || '').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'Name is required' });
  db.prepare('UPDATE sections SET name = ? WHERE id = ?').run(name, s.id);
  if (name !== s.name) logChange(s.project_id, req.user, name, '', 'section renamed', s.name, name);
  res.json({ ok: true });
});

app.delete('/api/sections/:id', requireAdmin, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const n = db.prepare('SELECT COUNT(*) n FROM tasks WHERE section_id = ?').get(s.id).n;
  const files = db.prepare('SELECT stored FROM attachments WHERE section_id = ?').all(s.id);
  db.prepare('DELETE FROM sections WHERE id = ?').run(s.id);
  files.forEach((f) => removeUnused(f.stored));
  logChange(s.project_id, req.user, s.name, '', 'section deleted', `${n} line items${files.length ? `, ${files.length} files` : ''}`, '');
  res.json({ ok: true });
});

// ---------- files attached to a section (quotes) ----------
const FILES_DIR = path.join(__dirname, '..', 'files');
fs.mkdirSync(FILES_DIR, { recursive: true });
const MAX_FILE = 50 * 1024 * 1024;
// Only these open in the browser; anything else downloads, so an uploaded page can't run as this site.
const INLINE = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

const FILE_COLS = 'id, section_id, name, size, note, uploaded_at, uploaded_by';
function sectionFiles(sectionId) {
  return db.prepare(`SELECT ${FILE_COLS} FROM attachments WHERE section_id = ? ORDER BY id`).all(sectionId);
}
function removeUnused(stored) {
  if (!db.prepare('SELECT 1 FROM attachments WHERE stored = ?').get(stored)) fs.unlink(path.join(FILES_DIR, stored), () => {});
}
function findFile(id) {
  return db.prepare(`SELECT a.*, s.name section_name, s.project_id FROM attachments a JOIN sections s ON s.id = a.section_id
    WHERE a.id = ? AND s.project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)`).get(id);
}

// The request body is the file itself; its name is in ?name=
app.post('/api/sections/:id/files', requireEditor, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE deleted_at IS NULL)').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const name = String(req.query.name || '').replace(/[\u0000-\u001f\u007f/\\]/g, ' ').trim().slice(-200);
  if (!name) return res.status(400).json({ error: 'The file needs a name' });
  if (Number(req.headers['content-length']) > MAX_FILE) return res.status(413).json({ error: 'Files can be up to 50 MB' });

  const stored = crypto.randomUUID();
  const full = path.join(FILES_DIR, stored);
  const out = fs.createWriteStream(full, { flags: 'wx' });
  let size = 0;
  let finished = false;
  const fail = (code, error) => {
    if (finished) return;
    finished = true;
    req.unpipe(out);
    out.destroy();
    fs.unlink(full, () => {});
    req.resume();
    if (!res.headersSent && !res.destroyed) res.status(code).json({ error });
  };
  req.on('data', (c) => { size += c.length; if (size > MAX_FILE) fail(413, 'Files can be up to 50 MB'); });
  req.on('aborted', () => fail(400, 'Upload stopped'));
  req.on('error', () => fail(400, 'Upload stopped'));
  out.on('error', (e) => { if (finished) return; console.error('file upload', e); fail(500, 'Could not save the file'); });
  out.on('finish', () => {
    if (finished) return;
    if (!size) return fail(400, 'That file is empty');
    try {
      const id = db.prepare('INSERT INTO attachments (section_id, name, stored, size, uploaded_by) VALUES (?, ?, ?, ?, ?)')
        .run(s.id, name, stored, size, req.user.name).lastInsertRowid;
      logChange(s.project_id, req.user, s.name, '', 'file added', '', name);
      finished = true;
      res.json(db.prepare(`SELECT ${FILE_COLS} FROM attachments WHERE id = ?`).get(id));
    } catch (e) {
      console.error('file upload', e);
      fail(500, 'Could not save the file');
    }
  });
  req.pipe(out);
});

app.get('/api/files/:id', requireUser, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).send('File not found');
  const type = INLINE[path.extname(f.name).toLowerCase()];
  res.attachment(f.name); // sets a safe filename for any characters
  if (type && !('download' in req.query)) res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
  res.set('Content-Type', type || 'application/octet-stream');
  res.set('X-Content-Type-Options', 'nosniff');
  res.sendFile(f.stored, { root: FILES_DIR, cacheControl: false }, (err) => {
    if (err && !res.headersSent) res.status(404).send('File not found');
  });
});

app.patch('/api/files/:id', requireEditor, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'Not found' });
  const note = String((req.body || {}).note || '').trim().slice(0, 500);
  if (note !== f.note) {
    db.prepare('UPDATE attachments SET note = ? WHERE id = ?').run(note, f.id);
    logChange(f.project_id, req.user, f.section_name, f.name, 'file note', f.note, note);
  }
  res.json({ ok: true, note });
});

app.delete('/api/files/:id', requireEditor, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM attachments WHERE id = ?').run(f.id);
  removeUnused(f.stored);
  logChange(f.project_id, req.user, f.section_name, '', 'file deleted', [f.name, f.note].filter(Boolean).join(' · '), '');
  res.json({ ok: true });
});

// Exports only carry line items that have a price (budget or paid) filled in.
function pricedRows(projectId) {
  return db.prepare(`SELECT s.name section, t.* FROM tasks t JOIN sections s ON s.id = t.section_id
    WHERE s.project_id = ? AND (t.budget IS NOT NULL OR t.paid IS NOT NULL) ORDER BY s.sort, s.id, t.sort, t.id`).all(projectId)
    .map((r) => ({ ...r, due: (r.budget || 0) - (r.paid || 0) }));
}
const exportName = (project, ext) => `mother-puppers-construction-${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.${ext}`;

app.get('/api/export.csv', requireUser, withProject, (req, res) => {
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const m = (c) => (c == null ? '' : (c / 100).toFixed(2));
  const lines = [['Section', 'Task', 'Assigned To', 'Start Date', 'End Date', 'Status', 'Budget', 'Already Paid', 'Due', 'Comments'].map(q).join(',')];
  for (const r of pricedRows(req.project.id)) {
    lines.push([r.section, r.task, r.assigned, r.start_date, r.end_date, r.status, m(r.budget), m(r.paid), m(r.due), r.comments].map(q).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${exportName(req.project, 'csv')}"`);
  res.send(lines.join('\r\n'));
});

app.get('/api/export.pdf', requireUser, withProject, (req, res) => {
  const PDFDocument = require('pdfkit');
  const rows = pricedRows(req.project.id);
  const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margin: 36, bufferPages: true,
    info: { Title: 'Mother Puppers Construction — Priced Line Items' } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${exportName(req.project, 'pdf')}"`);
  doc.pipe(res);

  const PURPLE = '#7357a4', LINE = '#e5e0ec', MUTED = '#6b6775', INK = '#2a2a2a';
  const left = 36, width = 720, bottom = 612 - 36 - 14;
  const cols = [
    { k: 'task', h: 'Task', w: 180 },
    { k: 'assigned', h: 'Assigned to', w: 110 },
    { k: 'status', h: 'Status', w: 66 },
    { k: 'budget', h: 'Budget', w: 72, money: true },
    { k: 'paid', h: 'Already paid', w: 72, money: true },
    { k: 'due', h: 'Due', w: 72, money: true },
    { k: 'comments', h: 'Comments', w: 148 },
  ];
  const PAD = 4;
  const cellText = (r, c) => (c.money ? fmtMoney(r[c.k]) : String(r[c.k] || ''));
  const sums = (list) => list.reduce((a, r) => ({ budget: a.budget + (r.budget || 0), paid: a.paid + (r.paid || 0), due: a.due + r.due }), { budget: 0, paid: 0, due: 0 });

  function drawRow(cells, { bold, fill, color = INK, size = 8.5, header = true } = {}) {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    const h = Math.max(...cols.map((c, i) => doc.heightOfString(cells[i] || ' ', { width: c.w - PAD * 2 }))) + PAD * 2;
    if (doc.y + h > bottom) { doc.addPage(); if (header) drawHeader(); doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size); }
    const y = doc.y;
    if (fill) doc.rect(left, y, width, h).fill(fill);
    let x = left;
    cols.forEach((c, i) => {
      doc.fillColor(color).text(cells[i] || '', x + PAD, y + PAD, { width: c.w - PAD * 2, align: c.money ? 'right' : 'left' });
      x += c.w;
    });
    doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.x = left;
    doc.y = y + h;
  }
  const drawHeader = () => drawRow(cols.map((c) => c.h), { bold: true, fill: PURPLE, color: '#ffffff', size: 8 });

  // title block
  const logo = path.join(__dirname, '..', 'public', 'logo.png');
  doc.image(logo, left, 30, { height: 48 });
  doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text(`Construction project (${req.project.name}) — priced line items`, left + 110, 38, { width: width - 110, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED)
    .text(`${rows.length} line items · exported ${new Date().toLocaleDateString('en-US', { timeZone: 'America/Denver', month: 'long', day: 'numeric', year: 'numeric' })}`, left + 110, 60, { width: width - 110, align: 'right' });
  doc.x = left;
  doc.y = 92;

  const total = sums(rows);
  if (!rows.length) {
    doc.font('Helvetica').fontSize(11).fillColor(MUTED).text('No line items have a price yet.', left, doc.y);
  } else {
    drawHeader();
    let i = 0;
    while (i < rows.length) {
      const section = rows[i].section;
      const group = [];
      while (i < rows.length && rows[i].section === section) group.push(rows[i++]);
      if (doc.y + 40 > bottom) { doc.addPage(); drawHeader(); }
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(PURPLE).text(section, left + PAD, doc.y + 6, { width: width - PAD * 2 });
      doc.x = left;
      doc.y += 2;
      for (const r of group) drawRow(cols.map((c) => cellText(r, c)));
      const s = sums(group);
      drawRow(['Section total', '', '', fmtMoney(s.budget), fmtMoney(s.paid), fmtMoney(s.due), ''], { bold: true, fill: '#faf8fc' });
    }
    doc.y += 8;
    drawRow(['Grand total', '', '', fmtMoney(total.budget), fmtMoney(total.paid), fmtMoney(total.due), ''], { bold: true, fill: PURPLE, color: '#ffffff', size: 9.5, header: false });
  }

  // page numbers
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
      .text(`Mother Puppers · page ${p + 1} of ${range.count}`, left, 612 - 30, { width, align: 'right', lineBreak: false });
  }
  doc.end();
});

// ---------- admin ----------
app.get('/api/activity', requireUser, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 1000);
  res.json(db.prepare('SELECT a.*, p.name project FROM activity a LEFT JOIN projects p ON p.id = a.project_id ORDER BY a.id DESC LIMIT ?').all(limit));
});

app.get('/api/admin/users', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id, name, username, is_admin, can_edit, active, created_at FROM users ORDER BY active DESC, name').all());
});

app.post('/api/admin/users', requireAdmin, (req, res) => {
  const { name, username, password, can_edit, is_admin } = req.body || {};
  if (!String(name || '').trim() || !String(username || '').trim()) return res.status(400).json({ error: 'Name and username are required' });
  if (String(password || '').length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  try {
    db.prepare('INSERT INTO users (name, username, pass_hash, can_edit, is_admin) VALUES (?, ?, ?, ?, ?)')
      .run(String(name).trim(), String(username).trim(), hashPassword(password), can_edit ? 1 : 0, is_admin ? 1 : 0);
  } catch (e) {
    return res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'That username is taken' : e.message });
  }
  res.json({ ok: true });
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (u.id === req.user.id && (b.active === false || b.is_admin === false)) return res.status(400).json({ error: "You can't remove your own admin access" });
  if ('name' in b && String(b.name).trim()) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(b.name).trim(), u.id);
  if ('can_edit' in b) db.prepare('UPDATE users SET can_edit = ? WHERE id = ?').run(b.can_edit ? 1 : 0, u.id);
  if ('is_admin' in b) db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(b.is_admin ? 1 : 0, u.id);
  if ('active' in b) db.prepare('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, u.id);
  if (b.password) {
    if (String(b.password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(b.password), u.id);
  }
  res.json({ ok: true });
});

// ---------- static ----------
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-store'); } }));

app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-project on 127.0.0.1:${PORT}`));
