require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const express = require('express');
const { db, getSettings } = require('./db');
const mpauth = require('../shared/mpauth');
const { periodsAt, periodsForDate } = require('./periods');

const PORT = process.env.PORT || 4100;
const app = express();
app.set('trust proxy', 1);
app.use(express.json());
// Browsers must not keep signed-in pages or data: Chrome redraws a saved copy on Back or when
// reopening a tab, which looked signed in after Sign out.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// ---------- auth (one sign-in across the Mother Puppers sites, see shared/mpauth.js) ----------
const requireUser = mpauth.requireApp(db, 'cleaning');
// The app shell (app.motherpuppers.net) and The Pack give admins 30 idle minutes, like HR;
// the cleaning site itself stays at 15 for everyone.
const SHELL_AUTH = { adminIdleMs: 30 * 60000 };

function requireAdmin(req, res, next) {
  requireUser(req, res, () => {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only' });
    next();
  });
}

// 2026-12-17 (Darrell): no direct sign-in on the cleaning site any more; staff sign in at The Pack
// (which uses /api/app/login below) and the shared cookie lets them in here.
app.post('/api/login', (req, res) => res.status(410).json({ error: 'Please sign in at thepack.motherpuppers.net' }));
app.post('/api/logout', mpauth.logoutRoute(db, SHELL_AUTH));
app.all('/api/auth/ping', mpauth.pingRoute(db));
app.all('/api/app/ping', mpauth.pingRoute(db, SHELL_AUTH));
app.get('/api/me', requireUser, (req, res) => res.json(req.user));

// For the app.motherpuppers.net shell (proxied there by nginx): who is signed in and
// which sites they can open. Works for any active login, whatever their sites.
app.post('/api/app/login', mpauth.loginRoute(db, null));
app.get('/api/app/session', (req, res) => {
  const u = mpauth.userFrom(req, res, db, SHELL_AUTH);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  res.set('Cache-Control', 'no-store').json(u);
});

// ---------- board ----------
function seasonActive(season, month, settings) {
  if (!season) return true;
  const months = season === 'summer' ? settings.summer_months : settings.winter_months;
  return months.includes(month);
}

// Who sees which areas (2026-12-15): groomers only the groomers-only areas (the Grooming list),
// everyone else never sees those, admins see everything.
const isGroomer = (uid) => !!(db.prepare('SELECT grooming FROM users WHERE id = ?').get(uid) || {}).grooming;
const areaVisible = (area, user) => (user.is_admin ? true : isGroomer(user.id) ? !!area.groomers_only : !area.groomers_only);

function buildBoard(periods, settings, user) {
  const keys = { daily: periods.daily.key, weekly: periods.weekly.key, monthly: periods.monthly.key };
  const checks = db.prepare(`
    SELECT c.task_id, c.box, c.period_key, c.checked_at, u.id user_id, u.name, u.color
    FROM checks c JOIN users u ON u.id = c.user_id
    WHERE c.period_key IN (?, ?, ?)`).all(keys.daily, keys.weekly, keys.monthly);
  const checkMap = new Map();
  for (const c of checks) checkMap.set(`${c.task_id}|${c.box}|${c.period_key}`, { user_id: c.user_id, name: c.name, color: c.color, at: c.checked_at });

  const areas = db.prepare('SELECT * FROM areas ORDER BY sort, id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY sort, id').all();
  const tasks = db.prepare('SELECT * FROM tasks ORDER BY sort, id').all();

  return areas.filter((a) => areaVisible(a, user)).map((a) => ({
    id: a.id,
    name: a.name,
    sections: sections
      .filter((s) => s.area_id === a.id && seasonActive(s.season, periods.month, settings))
      .map((s) => ({
        id: s.id, period: s.period, season: s.season, title: s.title, note: s.note,
        tasks: tasks
          .filter((t) => t.section_id === s.id)
          .filter((t) => !t.months || JSON.parse(t.months).includes(periods.month))
          .map((t) => {
            const boxes = JSON.parse(t.boxes);
            const pk = keys[s.period];
            const done = {};
            for (const b of boxes) {
              const c = checkMap.get(`${t.id}|${b}|${pk}`);
              if (c) done[b] = c;
            }
            return { id: t.id, label: t.label, note: t.note, boxes, done };
          }),
      }))
      .filter((s) => s.period === 'info' || s.tasks.length),
  }));
}

app.get('/api/board', requireUser, (req, res) => {
  const settings = getSettings();
  const today = periodsAt(settings.timezone);
  let periods = today;
  let readOnly = false;
  if (req.query.date && req.query.date !== today.date) {
    if (!req.user.is_admin) return res.status(403).json({ error: 'Only admins can view past lists' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) return res.status(400).json({ error: 'Bad date' });
    periods = periodsForDate(req.query.date);
    readOnly = true;
  }
  // The color key: people who use the cleaning lists (not, say, groomers with HR only).
  // Groomers see the groomers (and owners); everyone else sees everyone but the groomers.
  const meGroomer = !req.user.is_admin && isGroomer(req.user.id);
  const staff = db.prepare('SELECT id, name, color, is_admin, apps, grooming FROM users WHERE active = 1 ORDER BY name').all()
    .filter((u) => mpauth.parseApps(u.apps, u.is_admin).includes('cleaning'))
    .filter((u) => req.user.is_admin || u.is_admin || !!u.grooming === meGroomer)
    .map(({ id, name, color }) => ({ id, name, color }));
  res.json({ me: req.user, periods, today: today.date, timezone: settings.timezone, readOnly, staff, areas: buildBoard(periods, settings, req.user) });
});

app.post('/api/check', requireUser, (req, res) => {
  const taskId = Number(req.body && req.body.task_id);
  const box = String((req.body && req.body.box) || '');
  const task = db.prepare('SELECT t.boxes, s.period, a.groomers_only FROM tasks t JOIN sections s ON s.id = t.section_id JOIN areas a ON a.id = s.area_id WHERE t.id = ?').get(taskId);
  if (!task || task.period === 'info' || !JSON.parse(task.boxes).includes(box) || !areaVisible(task, req.user)) return res.status(400).json({ error: 'Unknown task' });
  // The period is always decided by the server clock, so a stale page can't check into yesterday.
  const pk = periodsAt(getSettings().timezone)[task.period].key;
  const r = db.prepare('INSERT OR IGNORE INTO checks (task_id, box, period_key, user_id) VALUES (?, ?, ?, ?)').run(taskId, box, pk, req.user.id);
  if (!r.changes) {
    const by = db.prepare('SELECT u.name FROM checks c JOIN users u ON u.id = c.user_id WHERE task_id = ? AND box = ? AND period_key = ?').get(taskId, box, pk);
    return res.status(409).json({ error: `Already checked off by ${by ? by.name : 'someone'}` });
  }
  res.json({ ok: true });
});

// ---------- admin: staff ----------
// Logins and their access are managed on the HR portal (hr/server/index.js, /api/admin/logins) since 2026-12-06.

// ---------- admin: settings ----------
app.get('/api/admin/settings', requireAdmin, (req, res) => res.json(getSettings()));

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const months = (v) => Array.isArray(v) && v.every((m) => Number.isInteger(m) && m >= 1 && m <= 12);
  if (b.timezone) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: b.timezone }); } catch { return res.status(400).json({ error: 'Unknown timezone' }); }
  }
  if (b.summer_months && !months(b.summer_months)) return res.status(400).json({ error: 'Bad summer months' });
  if (b.winter_months && !months(b.winter_months)) return res.status(400).json({ error: 'Bad winter months' });
  const set = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
  if (b.timezone) set.run(b.timezone, 'timezone');
  if (b.summer_months) set.run(JSON.stringify(b.summer_months), 'summer_months');
  if (b.winter_months) set.run(JSON.stringify(b.winter_months), 'winter_months');
  res.json(getSettings());
});

// ---------- admin: task editor ----------
const PERIODS = ['daily', 'weekly', 'monthly', 'info'];

function cleanBoxes(v) {
  const arr = (Array.isArray(v) ? v : String(v || '').split(',')).map((s) => String(s).trim()).filter(Boolean);
  return [...new Set(arr)].length ? [...new Set(arr)] : ['Done'];
}
function cleanMonths(v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  const arr = (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);
  return arr.length ? JSON.stringify([...new Set(arr)].sort((a, b) => a - b)) : null;
}

app.get('/api/admin/tasks', requireAdmin, (req, res) => {
  const areas = db.prepare('SELECT * FROM areas ORDER BY sort, id').all();
  const sections = db.prepare('SELECT * FROM sections ORDER BY sort, id').all();
  const tasks = db.prepare('SELECT * FROM tasks ORDER BY sort, id').all();
  res.json(areas.map((a) => ({
    ...a,
    sections: sections.filter((s) => s.area_id === a.id).map((s) => ({
      ...s,
      tasks: tasks.filter((t) => t.section_id === s.id).map((t) => ({ ...t, boxes: JSON.parse(t.boxes), months: t.months ? JSON.parse(t.months) : null })),
    })),
  })));
});

app.post('/api/admin/sections', requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.area_id || !b.title || !PERIODS.includes(b.period)) return res.status(400).json({ error: 'Area, title and period are required' });
  const sort = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 n FROM sections WHERE area_id = ?').get(b.area_id).n;
  const r = db.prepare('INSERT INTO sections (area_id, period, season, title, note, sort) VALUES (?, ?, ?, ?, ?, ?)')
    .run(b.area_id, b.period, ['summer', 'winter'].includes(b.season) ? b.season : null, String(b.title).trim(), b.note || '', sort);
  res.json({ id: r.lastInsertRowid });
});

// Saves the order sections appear in: ids is the area's sections, top to bottom.
app.put('/api/admin/sections-order', requireAdmin, (req, res) => {
  const ids = (req.body && req.body.ids) || [];
  if (!Array.isArray(ids) || !ids.every(Number.isInteger)) return res.status(400).json({ error: 'Bad order' });
  const set = db.prepare('UPDATE sections SET sort = ? WHERE id = ?');
  db.transaction(() => ids.forEach((id, i) => set.run(i, id)))();
  res.json({ ok: true });
});

app.put('/api/admin/sections/:id', requireAdmin, (req, res) => {
  const s = db.prepare('SELECT * FROM sections WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (b.period && !PERIODS.includes(b.period)) return res.status(400).json({ error: 'Bad period' });
  db.prepare('UPDATE sections SET title = ?, note = ?, period = ?, season = ?, sort = ? WHERE id = ?').run(
    b.title != null ? String(b.title).trim() : s.title,
    b.note != null ? String(b.note) : s.note,
    b.period || s.period,
    b.season !== undefined ? (['summer', 'winter'].includes(b.season) ? b.season : null) : s.season,
    b.sort != null ? Number(b.sort) : s.sort,
    s.id,
  );
  res.json({ ok: true });
});

app.delete('/api/admin/sections/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM sections WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// A section break (2026-12-26) is a row in the tasks list with no boxes: label = its heading, note = its
// notes (either may be blank, not both). It sits among the jobs and is never checked off or counted.
app.post('/api/admin/breaks', requireAdmin, (req, res) => {
  const b = req.body || {}, label = String(b.label || '').trim(), note = String(b.note || '').trim();
  if (!label && !note) return res.status(400).json({ error: 'Enter a heading or some notes' });
  const sec = db.prepare('SELECT id, period FROM sections WHERE id = ?').get(Number(b.section_id));
  if (!sec || sec.period === 'info') return res.status(404).json({ error: 'Section not found' });
  const ids = db.prepare('SELECT id FROM tasks WHERE section_id = ? ORDER BY sort, id').all(sec.id).map((t) => t.id);
  // after: the row it goes below, 0 = the top of the section, anything else = the bottom.
  const at = b.after === 0 ? 0 : ids.includes(b.after) ? ids.indexOf(b.after) + 1 : ids.length;
  const id = db.transaction(() => {
    const n = Number(db.prepare("INSERT INTO tasks (section_id, label, note, boxes, sort) VALUES (?, ?, ?, '[]', 0)").run(sec.id, label, note).lastInsertRowid);
    ids.splice(at, 0, n);
    const set = db.prepare('UPDATE tasks SET sort = ? WHERE id = ?');
    ids.forEach((x, i) => set.run(i, x));
    return n;
  })();
  res.json({ id });
});

app.post('/api/admin/tasks', requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.section_id || !b.label) return res.status(400).json({ error: 'Section and label are required' });
  const sort = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 n FROM tasks WHERE section_id = ?').get(b.section_id).n;
  const r = db.prepare('INSERT INTO tasks (section_id, label, note, boxes, months, sort) VALUES (?, ?, ?, ?, ?, ?)')
    .run(b.section_id, String(b.label).trim(), b.note || '', JSON.stringify(cleanBoxes(b.boxes)), cleanMonths(b.months), sort);
  res.json({ id: r.lastInsertRowid });
});

// Saves drag-and-drop moves: each entry is a section and its task ids, top to bottom.
// A task listed under a different section moves into it.
app.put('/api/admin/tasks-order', requireAdmin, (req, res) => {
  const secs = (req.body && req.body.sections) || [];
  if (!Array.isArray(secs) || !secs.every((s) => s && Number.isInteger(s.id) && Array.isArray(s.tasks) && s.tasks.every(Number.isInteger))) {
    return res.status(400).json({ error: 'Bad order' });
  }
  for (const s of secs) {
    const row = db.prepare('SELECT period FROM sections WHERE id = ?').get(s.id);
    if (!row) return res.status(404).json({ error: 'Section not found' });
    if (row.period === 'info') return res.status(400).json({ error: 'Info sections have no tasks' });
  }
  const set = db.prepare('UPDATE tasks SET section_id = ?, sort = ? WHERE id = ?');
  db.transaction(() => secs.forEach((s) => s.tasks.forEach((id, i) => set.run(s.id, i, id))))();
  res.json({ ok: true });
});

app.put('/api/admin/tasks/:id', requireAdmin, (req, res) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {}, isBreak = t.boxes === '[]';
  const text = (k) => (b[k] != null ? String(b[k]).trim() : t[k]);
  if (isBreak && !text('label') && !text('note')) return res.status(400).json({ error: 'Keep a heading or some notes, or delete the break' });
  db.prepare('UPDATE tasks SET label = ?, note = ?, boxes = ?, months = ?, sort = ? WHERE id = ?').run(
    b.label != null ? String(b.label).trim() : t.label,
    b.note != null ? String(b.note) : t.note,
    b.boxes != null && !isBreak ? JSON.stringify(cleanBoxes(b.boxes)) : t.boxes,
    b.months !== undefined ? cleanMonths(b.months) : t.months,
    b.sort != null ? Number(b.sort) : t.sort,
    t.id,
  );
  res.json({ ok: true });
});

app.delete('/api/admin/tasks/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- pages ----------
app.get('/admin', (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, '..', 'public', 'admin.html')));
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-store'); } }));

app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-cleaning on :${PORT}`));
