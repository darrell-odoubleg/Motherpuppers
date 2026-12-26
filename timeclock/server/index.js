// Mother Puppers timeclock (2026-12-22, Darrell). Its own app, process and database, so working on it
// never restarts Cleaning, HR, Schedule or The Pack. It only READS their databases (logins, work schedule).
// Reached at thepack.motherpuppers.net/timeclock/ (nginx), with the shared Pack sign-in.
// Open to all staff since 2026-12-22: owners get everything, staff get My clock. To close it again, put
// TIMECLOCK_ONLY=<user ids> in .env and restart: everyone else then gets "not found".
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const express = require('express');
const mpauth = require('../../shared/mpauth');
const T = require('./time');
const { db, users, sched, hr, settings, set } = require('./db');
const email = require('./email');
const splitTips = require('../public/tips');

const PORT = Number(process.env.PORT) || 6300;
const AUTH = { adminIdleMs: 30 * 60000 };
const ONLY = (process.env.TIMECLOCK_ONLY || '').split(',').map(Number).filter(Boolean);
const PRIVATE = process.env.TIMECLOCK_ONLY !== undefined;   // present but empty = nobody
const BOOT = Date.now().toString(36);
const STALE_MS = 16 * 3600000;   // clocked in this long = forgot to clock out
const PUB = path.join(__dirname, '..', 'public');
const DEV = 'mp_clock';
const err = (status, message) => Object.assign(new Error(message), { status });
const h = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };
const text = (v, max, what) => { const s = String(v == null ? '' : v).trim(); if (s.length > max) throw err(400, `${what} is too long (${max} letters at most)`); return s; };

// ---- people ----
const everyone = () => {
  const mine = new Map(db.prepare('SELECT * FROM people').all().map((p) => [p.user_id, p]));
  return users.prepare('SELECT id, name, color, is_admin, grooming, active FROM users ORDER BY name COLLATE NOCASE').all().map((u) => {
    const p = mine.get(u.id) || {};
    return { id: u.id, name: u.name, color: u.color, active: !!u.active, on: !!u.active && (p.on_clock == null ? !u.is_admin && !u.grooming : !!p.on_clock), pin: p.pin || null, sched_person: p.sched_person || null };
  });
};
const person = (id) => everyone().find((p) => p.id === Number(id));
const onClock = (id) => { const p = person(id); if (!p || !p.on) throw err(403, 'You’re not set up on the timeclock yet. Ask an admin.'); return p; };
const history = (by, userId, what) => db.prepare('INSERT INTO history (at, by_id, user_id, what) VALUES (?, ?, ?, ?)').run(Date.now(), by, userId || null, what);
const when = (ms) => (ms ? new Date(ms).toLocaleString('en-US', { timeZone: T.TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'no end');

// ---- shifts ----
const openShift = (uid) => db.prepare('SELECT * FROM shifts WHERE user_id = ? AND out_at IS NULL AND stuck = 0 AND deleted_at IS NULL').get(uid);
const isStale = (s) => !!s && Date.now() - s.in_at > STALE_MS;
const shiftsIn = (from, to, uid) => db.prepare(`SELECT * FROM shifts WHERE deleted_at IS NULL AND in_at < ? AND COALESCE(out_at, in_at) >= ? ${uid ? 'AND user_id = ?' : ''} ORDER BY in_at`)
  .all(...[T.toMs(T.addDays(to, 1), '00:00'), T.toMs(from, '00:00')].concat(uid ? [uid] : []));
// Someone who forgot to clock out can always clock in again; the old shift waits for a fix.
const punch = db.transaction((uid, action, how, g = {}) => {
  const spot = [g.lat, g.lng, g.acc, g.dist].map((v) => (v == null ? null : v));
  const o = openShift(uid), now = Date.now();
  if (action === 'in') {
    if (isStale(o)) db.prepare('UPDATE shifts SET stuck = 1 WHERE id = ?').run(o.id);
    else if (o) throw err(409, `You’re already clocked in since ${when(o.in_at)}.`);
    db.prepare('INSERT INTO shifts (user_id, in_at, in_how, in_lat, in_lng, in_acc, in_dist) VALUES (?, ?, ?, ?, ?, ?, ?)').run(uid, now, how, ...spot);
  } else if (action === 'out') {
    if (!o) throw err(409, 'You’re not clocked in.');
    if (isStale(o)) throw err(409, `You’ve been clocked in since ${when(o.in_at)}. Send in the time you really left instead.`);
    db.prepare('UPDATE shifts SET out_at = ?, out_how = ?, out_lat = ?, out_lng = ?, out_acc = ?, out_dist = ? WHERE id = ?').run(now, how, ...spot, o.id);
  } else throw err(400, 'Clock in or out?');
  return { action, at: now };
});
// Owners may enter shifts ahead of time, up to a year (Darrell 2026-12-22); fix requests may not.
function checkTimes(uid, inAt, outAt, skipId, ahead) {
  if (ahead) { if (Math.max(inAt, outAt || 0) > Date.now() + 366 * 86400000) throw err(400, 'That’s more than a year away. Check the dates.'); }
  else if (inAt > Date.now() + T.MIN || (outAt && outAt > Date.now() + T.MIN)) throw err(400, 'That time hasn’t happened yet');
  if (outAt && outAt <= inAt) throw err(400, 'The end has to be after the start');
  if (outAt && outAt - inAt > 24 * 3600000) throw err(400, 'That’s more than 24 hours. Check the dates.');
  const end = outAt || (isStale({ in_at: inAt }) ? inAt + T.MIN : Math.max(inAt, Date.now()) + T.MIN);   // no end = still working, unless it's an old one
  const clash = db.prepare(`SELECT * FROM shifts WHERE user_id = ? AND deleted_at IS NULL AND id != ? AND in_at < ? AND COALESCE(out_at, CASE WHEN stuck = 1 THEN in_at + 60000 ELSE ? END) > ?`)
    .get(uid, skipId || 0, end, Date.now() + T.MIN, inAt);
  if (clash) throw err(400, `That overlaps another shift: ${when(clash.in_at)} to ${clash.out_at ? when(clash.out_at) : 'no end yet'}`);
}
function readTimes(b) {
  const one = (d, t, what) => { if (!T.isDate(d) || !T.isTime(t)) throw err(400, `Enter the date and time for the ${what}`); return T.toMs(d, t); };
  return { inAt: one(b.in_date, b.in_time, 'start'), outAt: b.out_time || b.out_date ? one(b.out_date, b.out_time, 'end') : null };
}
const getShift = (id) => { const s = db.prepare('SELECT * FROM shifts WHERE id = ? AND deleted_at IS NULL').get(Number(id)); if (!s) throw err(404, 'That shift isn’t there any more'); return s; };
// A time that still shows the same minute keeps its exact punch.
const sameMin = (a, b) => (a && b && T.floorMin(a) === T.floorMin(b) ? b : a);
function saveShift(uid, shiftId, inAt, outAt, by, why) {
  const s = shiftId ? getShift(shiftId) : null;
  if (s && s.user_id !== uid) throw err(400, 'That shift belongs to someone else');
  if (s) { inAt = sameMin(inAt, s.in_at); outAt = sameMin(outAt, s.out_at); }
  // Start only (Darrell 2026-12-22): a recent one is a clock-in, and they clock out as usual; one older than
  // STALE_MS is kept as needing an end time, and isn't counted until it has one.
  const old = !outAt && isStale({ in_at: inAt });
  if (!outAt && inAt > Date.now() + T.MIN) throw err(400, 'That start time hasn’t happened yet, so enter when the shift ends too');
  if (!outAt && !old) {
    const o = openShift(uid), p = person(uid);
    if (o && o.id !== shiftId && !isStale(o)) throw err(400, `${p.name} is already clocked in since ${when(o.in_at)}. Change that shift instead, or enter an end time.`);
    if (!s && !p.on) throw err(400, `${p.name} isn’t on the timeclock, so they couldn’t clock out. Enter an end time too, or tick them on under Setup.`);
    if (o && o.id !== shiftId) db.prepare('UPDATE shifts SET stuck = 1 WHERE id = ?').run(o.id);
  }
  checkTimes(uid, inAt, outAt, shiftId, true);
  if (s) {
    db.prepare("UPDATE shifts SET in_at = ?, out_at = ?, out_how = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(out_how, 'admin') END, stuck = ?, edited = 1 WHERE id = ?").run(inAt, outAt, outAt, old ? 1 : 0, s.id);
    history(by, uid, `Changed ${when(s.in_at)} – ${when(s.out_at)} to ${when(inAt)} – ${when(outAt)}. ${why}`);
  } else {
    db.prepare("INSERT INTO shifts (user_id, in_at, out_at, in_how, out_how, stuck, edited) VALUES (?, ?, ?, 'admin', ?, ?, 1)").run(uid, inAt, outAt, outAt ? 'admin' : null, old ? 1 : 0);
    history(by, uid, `Added ${when(inAt)} – ${when(outAt)}. ${why}`);
  }
}

// ---- fix requests ----
function askFix(uid, b) {
  const reason = text(b.reason, 500, 'The reason');
  if (!reason) throw err(400, 'Say what happened, for example “forgot to clock out”');
  const { inAt, outAt } = readTimes(b);
  const s = b.shift_id ? getShift(b.shift_id) : null;
  if (s && s.user_id !== uid) throw err(404, 'That shift isn’t there any more');
  if (!outAt && !(s && !s.out_at && !s.stuck && !isStale(s))) throw err(400, 'Enter when you left');
  checkTimes(uid, inAt, outAt, s && s.id);
  if (s && db.prepare("SELECT 1 FROM fixes WHERE shift_id = ? AND status = 'pending'").get(s.id)) throw err(409, 'You already asked for a fix to that shift. It’s waiting for an admin.');
  if (!s && db.prepare("SELECT 1 FROM fixes WHERE user_id = ? AND shift_id IS NULL AND want_in = ? AND status = 'pending'").get(uid, inAt)) throw err(409, 'You already sent this. It’s waiting for an admin.');
  const id = db.transaction(() => {
    const n = db.prepare('INSERT INTO fixes (user_id, shift_id, want_in, want_out, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(uid, s ? s.id : null, inAt, outAt, reason, Date.now()).lastInsertRowid;
    if (s && isStale(s) && !s.out_at) db.prepare('UPDATE shifts SET stuck = 1 WHERE id = ?').run(s.id);
    return n;
  })();
  if (!email.ready()) return;   // the request is saved either way; a failed email shows on Fix requests
  email.fixAsked({ name: person(uid).name, says: s && `${when(s.in_at)} – ${s.out_at ? when(s.out_at) : 'no clock out'}`, wants: `${when(inAt)} – ${outAt ? when(outAt) : 'still working'}`, reason })
    .then(() => db.prepare('UPDATE fixes SET emailed_at = ? WHERE id = ?').run(Date.now(), id))
    .catch((e) => { console.error('fix email failed:', e.message); db.prepare('UPDATE fixes SET email_error = ? WHERE id = ?').run(String(e.message).slice(0, 300), id); });
}
const decide = db.transaction((id, b, admin) => {
  const f = db.prepare("SELECT * FROM fixes WHERE id = ?").get(Number(id));
  if (!f) throw err(404, 'Not found');
  if (f.status !== 'pending') throw err(409, `Already ${f.status}`);
  const note = text(b.note, 500, 'The note');
  if (b.approve) {
    // Asked only to fix the start while still working, and has clocked out since: keep that clock-out.
    const end = f.want_out || (f.shift_id && getShift(f.shift_id).out_at) || null;
    saveShift(f.user_id, f.shift_id, f.want_in, end, admin.id, `Asked for: “${f.reason}”`);
  } else history(admin.id, f.user_id, `Said no to a fix (${when(f.want_in)} – ${when(f.want_out)}).${note ? ` “${note}”` : ''}`);
  db.prepare('UPDATE fixes SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?').run(b.approve ? 'approved' : 'denied', admin.id, Date.now(), note || null, f.id);
});

// ---- views ----
// Measured from the building as it's set now, so correcting its location corrects past punches too.
// Phones are often a little off: up to 75 m of the phone's own margin is allowed before it's a flag.
function spotOf(s, w) {
  const lat = s[`${w}_lat`], lng = s[`${w}_lng`], acc = s[`${w}_acc`];
  if (lat == null) return null;
  const b = settings(), dist = T.meters(b.lat, b.lng, lat, lng);
  return { lat, lng, acc, dist, vague: acc > 500, away: acc <= 500 && dist - Math.min(acc, 75) > b.radius };
}
// Entered ahead of time and not over yet.
const isAhead = (s) => !!s.out_at && s.out_at > Date.now() + T.MIN;
// Shifts that run into each other would pay the same time twice, e.g. someone clocks in although an owner already entered it.
function clashes(list) {
  const end = (s) => s.out_at || (s.stuck || isStale(s) ? s.in_at : Date.now()), ids = new Set();
  for (const a of list) for (const b of list) if (a.id < b.id && a.in_at < end(b) && b.in_at < end(a)) { ids.add(a.id); ids.add(b.id); }
  return ids;
}
const shiftView = (s, step = settings().round) => ({ id: s.id, pay: s.out_at && step ? { in: T.parts(T.payTime(s.in_at, step)), out: T.parts(T.payTime(s.out_at, step)) } : null, in_at: s.in_at, out_at: s.out_at, in: T.parts(s.in_at), out: s.out_at ? T.parts(s.out_at) : null, in_how: s.in_how, out_how: s.out_how, in_spot: spotOf(s, 'in'), out_spot: spotOf(s, 'out'),
  edited: !!s.edited, ahead: isAhead(s), open: !s.out_at && !s.stuck && !isStale(s), forgot: !s.out_at && (!!s.stuck || isStale(s)) });
// Owners' notes on a clock-in or clock-out. Only for owners' pages: never add them to shiftView, which staff see too.
const withNotes = (s) => ({ ...shiftView(s), in_note: s.in_note || '', out_note: s.out_note || '' });
const dayNotes = (from, to) => db.prepare('SELECT user_id, date, note FROM day_notes WHERE date >= ? AND date <= ? ORDER BY date').all(from, to);
const clashesByPerson = (all) => { const by = new Map(); for (const x of all) by.set(x.user_id, (by.get(x.user_id) || []).concat(x)); return new Set([...by.values()].flatMap((l) => [...clashes(l)])); };
function report(from, to, uid) {
  const s = settings(), names = new Map(everyone().map((p) => [p.id, p]));
  const all = shiftsIn(T.weekOf(from, s.week_start), to, uid).filter((x) => !uid || !isAhead(x)), twice = clashesByPerson(all), by = new Map();
  for (const x of all) { if (!by.has(x.user_id)) by.set(x.user_id, []); by.get(x.user_id).push(x); }
  const people = [];
  for (const [id, list] of by) {
    const t = T.tally(list, from, to, s), rows = new Map(t.rows.map((r) => [r.id, r]));
    const shown = list.filter((x) => { const r = rows.get(x.id), d = T.parts(x.in_at).date; return r.reg + r.ot > 0 || (d >= from && d <= to); });
    if (!shown.length) continue;
    const p = names.get(id) || { name: `#${id}`, color: '#777' };
    people.push({ id, name: p.name, color: p.color, reg: t.reg, ot: t.ot, open: shown.filter((x) => !x.out_at).length,
      shifts: shown.map((x) => ({ ...(uid ? shiftView(x) : withNotes(x)), clash: twice.has(x.id), reg: rows.get(x.id).reg, ot: rows.get(x.id).ot })) });
  }
  // Tips saved for days in this period; someone with tips but no hours (a groomer, say) is listed too.
  if (!uid) {
    for (const p of people) Object.assign(p, { card: 0, cash: 0, tips: [] });
    for (const t of tipsFor(from, to).values()) {
      let p = t.uid && people.find((x) => x.id === t.uid);
      if (!p) { const n = names.get(t.uid) || t; people.push(p = { id: t.uid, name: n.name, color: n.color || '#777', reg: 0, ot: 0, open: 0, shifts: [] }); }
      Object.assign(p, { card: t.card, cash: t.cash, tips: t.list });
    }
  }
  // Notes on a day, such as a no-show; someone with only a note is listed too.
  if (!uid) {
    for (const p of people) p.notes = [];
    for (const n of dayNotes(from, to)) {
      let p = people.find((x) => x.id === n.user_id);
      if (!p) { const w = names.get(n.user_id) || { name: `#${n.user_id}` }; people.push(p = { id: n.user_id, name: w.name, color: w.color || '#777', reg: 0, ot: 0, open: 0, shifts: [], card: 0, cash: 0, tips: [], notes: [] }); }
      p.notes.push({ date: n.date, note: n.note });
    }
  }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return { from, to, people, pending: db.prepare("SELECT COUNT(*) n FROM fixes WHERE status = 'pending' AND want_in >= ? AND want_in < ?").get(T.toMs(from, '00:00'), T.toMs(T.addDays(to, 1), '00:00')).n };
}
// Work schedule for one day: user id -> [{ start, end }] (half-hour boxes joined up).
function scheduled(date) {
  const link = new Map(everyone().filter((p) => p.sched_person).map((p) => [p.sched_person, p.id]));
  const rows = sched.prepare('SELECT DISTINCT c.slot, c.person_id, p.user_id FROM cells c JOIN people p ON p.id = c.person_id WHERE c.date = ? AND p.is_open = 0 ORDER BY c.slot').all(date);
  const out = new Map();
  const at = (slot) => { const m = 360 + slot * 30; return T.toMs(date, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); };
  for (const r of rows) {
    const uid = link.get(r.person_id) || r.user_id;
    if (!uid) continue;
    const list = out.get(uid) || out.set(uid, []).get(uid), last = list[list.length - 1];
    if (last && last.next >= r.slot) { last.next = r.slot + 1; last.end = at(r.slot + 1); } else list.push({ start: at(r.slot), end: at(r.slot + 1), next: r.slot + 1 });
  }
  return out;
}
function day(date) {
  const plan = scheduled(date), now = Date.now(), grace = settings().grace * T.MIN, rows = [];
  const worked = shiftsIn(date, date), noted = new Map(dayNotes(date, date).map((n) => [n.user_id, n.note]));
  for (const p of everyone().filter((x) => x.on || noted.has(x.id) || worked.some((s) => s.user_id === x.id))) {
    const sh = worked.filter((s) => s.user_id === p.id), pl = plan.get(p.id) || [], flags = [], used = new Set();
    const fits = T.match(pl, sh.map((s) => ({ ...s, end: s.out_at || (s.stuck || isStale(s) ? s.in_at + T.MIN : now), open: !s.out_at && !s.stuck && !isStale(s) })));
    for (const [i, w] of pl.entries()) {
      const hit = fits[i], through = hit.length && used.has(hit[0].id);   // through: already here from the block before
      hit.forEach((s) => used.add(s.id));
      if (!hit.length) {
        if (now > w.end) flags.push({ bad: 1, t: 'Never clocked in' });
        else if (now > w.start + grace) flags.push({ bad: 1, t: `Not in yet, ${Math.round((now - w.start) / T.MIN)} min late` });
        else flags.push({ t: 'Not started yet' });
        continue;
      }
      const late = T.floorMin(hit[0].in_at) - w.start, last = hit[hit.length - 1];
      if (-late > grace && !through) flags.push({ t: `${Math.round(-late / T.MIN)} min early` });
      if (late > grace) flags.push({ bad: 1, t: `${Math.round(late / T.MIN)} min late` });
      if (last.out_at && w.end - last.out_at > grace && now > last.out_at) flags.push({ bad: 1, t: `Left ${Math.round((w.end - T.floorMin(last.out_at)) / T.MIN)} min early` });
    }
    if (sh.some((s) => !used.has(s.id))) flags.push({ bad: 1, t: 'Not on the schedule' });
    if (clashes(sh).size) flags.push({ bad: 1, t: 'Two shifts overlap' });
    if (sh.some(isAhead)) flags.push({ t: 'Entered ahead of time' });
    if (sh.some((s) => shiftView(s).forgot)) flags.push({ bad: 1, t: 'Forgot to clock out' });
    for (const w of ['in', 'out']) {
      const on = sh.filter((s) => s[`${w}_how`] === 'phone').map((s) => spotOf(s, w));
      if (on.some((g) => g && g.away)) flags.push({ bad: 1, t: `Clocked ${w} away from the building` });
      if (on.some((g) => !g || g.vague)) flags.push({ bad: 1, t: `Clocked ${w} without a clear location` });
    }
    if (!pl.length && !sh.length && !noted.has(p.id)) continue;
    rows.push({ id: p.id, name: p.name, color: p.color, plan: pl.map(({ start, end }) => ({ start, end })), shifts: sh.map(withNotes), note: noted.get(p.id) || '', missing: fits.some((l) => !l.length), flags });
  }
  rows.sort((a, b) => ((a.plan[0] || a.shifts[0] || {}).start || a.shifts[0]?.in_at || 0) - ((b.plan[0] || {}).start || b.shifts[0]?.in_at || 0));
  return rows;
}
const nowIn = () => { const n = new Map(everyone().map((p) => [p.id, p])); return db.prepare('SELECT * FROM shifts WHERE out_at IS NULL AND stuck = 0 AND deleted_at IS NULL ORDER BY in_at').all().map((s) => ({ ...shiftView(s), name: (n.get(s.user_id) || {}).name || '?', color: (n.get(s.user_id) || {}).color })); };
// Working now on a shift an owner entered ahead of time.
const underway = () => { const n = new Map(everyone().map((p) => [p.id, p])); return db.prepare('SELECT * FROM shifts WHERE deleted_at IS NULL AND in_at <= ? AND out_at > ? ORDER BY in_at').all(Date.now(), Date.now() + T.MIN).map((s) => ({ ...shiftView(s), name: (n.get(s.user_id) || {}).name || '?', color: (n.get(s.user_id) || {}).color })); };
function mine(uid) {
  const s = settings(), today = T.parts(Date.now()).date, wk = T.weekOf(today, s.week_start), o = openShift(uid), r = report(wk, T.addDays(wk, 6), uid).people[0];
  const p = T.periodFor(today, s);
  return { now: Date.now(), remind: onSchedule(person(uid)) ? remind.mine(uid) : null, open: o ? shiftView(o) : null, week: r ? r.reg + r.ot : 0, today,
    // Today's time that an owner already entered, so they know not to clock in for it.
    entered: shiftsIn(today, today, uid).filter(isAhead).map((x) => shiftView(x)),
    shifts: shiftsIn(T.addDays(today, -21), today, uid).filter((x) => !isAhead(x)).reverse().map((x) => ({ ...shiftView(x), min: x.out_at ? T.segments(x.in_at, x.out_at, s.round).reduce((a, g) => a + g.min, 0) : 0 })),
    period: p, fixes: db.prepare('SELECT * FROM fixes WHERE user_id = ? ORDER BY id DESC LIMIT 15').all(uid) };
}

const remind = require('./reminders')({ db, hr, T, settings, everyone, person, scheduled, openShift, history });
const onSchedule = (p) => !!p.sched_person || !!sched.prepare('SELECT 1 FROM people WHERE user_id = ? AND active = 1 AND is_open = 0').get(p.id);

// ---- web ----
const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use((req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'none'" }); next(); });
app.use(express.json({ limit: '20kb' }));
const r = express.Router();
const allowed = (u) => !!u && (PRIVATE ? ONLY.includes(u.id) : true);
const hidden = (res) => res.status(404).type('text').send('Page not found');
function who(req, res, next) {
  const u = mpauth.userFrom(req, res, users, AUTH);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  if (!allowed(u)) return hidden(res);
  req.user = u;
  next();
}
const admin = (req, res, next) => who(req, res, () => (req.user.is_admin ? next() : res.status(403).json({ error: 'Admins only' })));
const cookie = (req, name) => { for (const c of String(req.headers.cookie || '').split(';')) { const i = c.indexOf('='); if (c.slice(0, i).trim() === name) return c.slice(i + 1).trim(); } return ''; };
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
function deviceOf(req) {
  const t = cookie(req, DEV), d = t && db.prepare('SELECT * FROM devices WHERE token = ? AND revoked_at IS NULL').get(hash(t));
  if (d && Date.now() - (d.last_seen || 0) > 60000) db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(Date.now(), d.id);
  return d || null;
}
const kiosk = (req, res, next) => { req.device = deviceOf(req); if (!req.device) return res.status(401).json({ error: 'This iPad isn’t set up as a clock any more. Ask an admin.' }); next(); };

// ---- phone app: sign in once with the same name and password as The Pack, stay signed in ----
const PHONE = 'mp_clock_phone', PHONE_IDLE = 90 * 86400000, PHONE_COOKIE = { path: '/timeclock', httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === '1' };
const loginBy = (col) => users.prepare(`SELECT id, name, username, is_admin, apps, pass_hash FROM users WHERE ${col} = ? AND active = 1`), byName = loginBy('username'), byId = loginBy('id');
function phoneOf(req) {
  const t = cookie(req, PHONE), d = t && db.prepare('SELECT * FROM phones WHERE token = ? AND revoked_at IS NULL').get(hash(t)), u = d && byId.get(d.user_id);
  if (!u || hash(u.pass_hash) !== d.pass || Date.now() - d.last_seen > PHONE_IDLE || !allowed(u)) return null;
  if (Date.now() - d.last_seen > 60000) db.prepare('UPDATE phones SET last_seen = ? WHERE id = ?').run(Date.now(), d.id);
  return { id: u.id, name: u.name, phone: d.id, row: d };
}
const phoneRaw = (req, res, next) => { req.user = req.get('x-clock') === 'phone' ? phoneOf(req) : null; return req.user ? next() : res.status(401).json({ error: 'Please sign in' }); };
// 423 = signed in, but this phone is waiting for a face, fingerprint or password.
const phone = (req, res, next) => phoneRaw(req, res, () => (keys.locked(req.user.row, req.query.open === '1') ? res.status(423).json({ error: 'Unlock the timeclock first', locked: true }) : next()));
// A person's own clock: the phone app's sign-in, or The Pack's.
const self = (req, res, next) => (req.get('x-clock') === 'phone' ? phone : who)(req, res, next);
const misses = new Map(), WAIT = 15 * 60000;
const missed = (k) => { const m = misses.get(k); if (m && Date.now() - m.at > WAIT) { misses.delete(k); return 0; } return m ? m.n : 0; };
const limits = {
  check: (keys) => { if (keys.some((k) => missed(k) >= 8)) throw err(429, 'Too many wrong tries. Wait 15 minutes and try again.'); },
  miss: (keys) => { for (const k of keys) misses.set(k, { n: missed(k) + 1, at: Date.now() }); },
  clear: (keys) => { for (const k of keys) misses.delete(k); },
};
function newPhone(req, res, u, how) {
  const kind = phoneKind(String(req.get('user-agent') || '')), token = crypto.randomBytes(32).toString('base64url'), now = Date.now();
  const id = db.prepare('INSERT INTO phones (user_id, name, token, pass, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(u.id, kind, hash(token), hash(u.pass_hash), now, now).lastInsertRowid;
  history(u.id, u.id, `Signed in to the phone app${how ? ` ${how}` : ''}: ${kind}`);
  res.cookie(PHONE, token, { ...PHONE_COOKIE, maxAge: 395 * 86400000 });
  return id;
}
function phoneKind(ua) {
  if (/iPhone|iPad/.test(ua)) return /iPad/.test(ua) ? 'iPad' : 'iPhone';
  if (!/Android/.test(ua)) return 'Computer';
  const m = /Android [^;)]*; ([^;)]+?)(?: Build|[;)])/.exec(ua);
  return m && m[1].length > 1 && m[1] !== 'wv' ? `Android (${m[1].slice(0, 40)})` : 'Android';
}
const phoneMe = (u) => ({ v: BOOT, name: u.name, on: !!(person(u.id) || {}).on, mine: mine(u.id) });
// Public, no sign-in: shows Twilio's reviewers how staff agree to texts. Keep its wording the same as TC.remindBox in mine.js.
r.get('/text-signup', (req, res) => res.sendFile(path.join(PUB, 'text-signup.html')));
r.get('/text-signup.png', (req, res) => res.sendFile(path.join(PUB, 'text-signup.png')));
r.get('/phone', (req, res) => res.sendFile(path.join(PUB, 'phone.html')));
const keys = require('./passkeys')({ db, r, h, phone, phoneRaw, admin, byId, allowed, hash, history, phoneKind, newPhone, phoneMe, limits, packUser: (req, res) => mpauth.userFrom(req, res, users, AUTH) });
r.get(/^\/(phone\.js|keys\.js|mine\.js|common\.js|app\.css|phone\.webmanifest|clock-(?:180|192|512|mask)\.png)$/, (req, res) => res.sendFile(path.join(PUB, req.path)));
r.get('/webauthn.js', (req, res) => res.sendFile(path.join(__dirname, '..', '..', 'shared', 'webauthn.js')));
// The version is in the file name, so a new download isn't mixed up with an old one on the phone.
const APP = (/versionName '([\d.]+)'/.exec(fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'build.gradle'), 'utf8')) || [])[1] || 'new';
r.get('/clock.apk', (req, res, next) => { res.type('application/vnd.android.package-archive'); res.download(path.join(__dirname, '..', 'dist', 'clock.apk'), `MP-Timeclock-${APP}.apk`, (e) => { if (e && !res.headersSent) next(err(404, 'Not found')); }); });
r.post('/api/phone/login', h((req, res) => {
  if (req.get('x-clock') !== 'phone') throw err(400, 'Please sign in from the timeclock app');
  const b = req.body || {}, name = String(b.username || '').trim().slice(0, 100), keys = [`ip ${req.ip}`, `who ${name.toLowerCase()}`];
  limits.check(keys);
  const u = byName.get(name);
  if (!u || !mpauth.checkPassword(String(b.password || ''), u.pass_hash)) { limits.miss(keys); throw err(403, 'Wrong username or password'); }
  limits.clear(keys);
  if (!allowed(u)) throw err(403, 'The timeclock isn’t open yet.');
  newPhone(req, res, u);
  res.json(phoneMe(u));
}));
r.get('/api/phone/me', phone, h((req, res) => res.json(phoneMe(req.user))));
// Their own shifts on the work schedule, from this week's Monday.
const WEEKS = 6;
r.get('/api/phone/schedule', phone, h((req, res) => {
  const today = T.parts(Date.now()).date, from = T.weekOf(today, 1), days = [];
  for (let i = 0; i < WEEKS * 7; i++) { const date = T.addDays(from, i); days.push({ date, shifts: (scheduled(date).get(req.user.id) || []).map(({ start, end }) => ({ start, end })) }); }
  res.json({ today, days });
}));
r.post('/api/phone/logout', phoneRaw, h((req, res) => { db.prepare('UPDATE phones SET revoked_at = ? WHERE id = ?').run(Date.now(), req.user.phone); res.clearCookie(PHONE, PHONE_COOKIE); res.json({ ok: true }); }));
r.delete('/api/phones/:id', admin, h((req, res) => { const d = db.prepare('SELECT * FROM phones WHERE id = ? AND revoked_at IS NULL').get(Number(req.params.id)); if (!d) throw err(404, 'Not found'); db.prepare('UPDATE phones SET revoked_at = ? WHERE id = ?').run(Date.now(), d.id); keys.gone(d.id); history(req.user.id, d.user_id, `Signed out their phone: ${d.name}`); res.json({ ok: true }); }));

// The Pack asks this to decide whether to show the tile.
r.get('/api/tile', (req, res) => { const u = mpauth.userFrom(req, res, users, AUTH); if (!allowed(u)) return hidden(res); res.json({ title: 'Timeclock', text: PRIVATE ? 'Being tested: not open to staff yet' : 'Clock in and out, and your hours' }); });
r.get(['/', '/index.html'], (req, res) => { const u = mpauth.userFrom(req, res, users, AUTH); if (!u) return res.redirect('/'); if (!allowed(u)) return hidden(res); res.sendFile(path.join(PUB, 'index.html')); });
r.get('/kiosk', (req, res) => (deviceOf(req) ? res.sendFile(path.join(PUB, 'kiosk.html')) : res.redirect('/')));
r.get(/^\/(app|kiosk|common|tips|scheduling)\.(js|css)$/, (req, res) => (deviceOf(req) || allowed(mpauth.userFrom(req, res, users, AUTH)) ? res.sendFile(path.join(PUB, req.path)) : hidden(res)));

r.all('/api/ping', who, mpauth.pingRoute(users, AUTH));
r.get('/api/me', who, (req, res) => res.json({ id: req.user.id, name: req.user.name, admin: !!req.user.is_admin, on: !!(person(req.user.id) || {}).on, private: PRIVATE }));
r.get('/api/mine', self, h((req, res) => res.json(mine(req.user.id))));
// Shift reminders: each person's own choice, or an owner's for them.
r.put('/api/remind', self, h((req, res) => { if (!settings().remind || !onSchedule(person(req.user.id))) throw err(404, 'Not found'); remind.save(req.user.id, req.body || {}, req.user.id); res.json(mine(req.user.id)); }));
r.put('/api/remind/:id', admin, h((req, res) => { const p = person(req.params.id); if (!p || !p.active) throw err(404, 'Not found'); remind.save(p.id, req.body || {}, req.user.id); res.json({ ok: true }); }));
r.post('/api/punch', self, h((req, res) => {
  const p = onClock(req.user.id), s = settings(), b = req.body || {};
  if (!s.phones) throw err(403, 'Clocking in from a phone is turned off. Please use the iPad at work.');
  // Nobody is turned away for where they are (Darrell 2026-12-22): the place is saved and the admins
  // see a flag when it's away from the building or the phone didn't share it.
  const lat = Number(b.lat), lng = Number(b.lng), acc = Number(b.accuracy);
  const good = b.lat != null && b.lng != null && b.accuracy != null && [lat, lng, acc].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && acc >= 0;
  const spot = good ? { lat, lng, acc, dist: T.meters(s.lat, s.lng, lat, lng) } : {};
  res.json({ ...punch(p.id, b.action, 'phone', spot), mine: mine(p.id) });
}));
r.post('/api/fix', self, h((req, res) => { onClock(req.user.id); askFix(req.user.id, req.body || {}); res.json(mine(req.user.id)); }));

// ---- shared iPad: name + PIN each time, nothing stays signed in ----
const tries = new Map();
function byPin(req) {
  const b = req.body || {}, p = onClock(b.user_id), k = p.id, t = tries.get(k) || { n: 0, until: 0 };
  if (t.until > Date.now()) throw err(429, 'Too many wrong PINs. Wait a minute and try again.');
  if (!p.pin) throw err(403, 'You don’t have a PIN yet. Ask an admin to set one.');
  if (!/^\d{4}$/.test(String(b.pin)) || !mpauth.checkPassword(b.pin, p.pin)) {
    t.n += 1;
    if (t.n >= 5) { t.n = 0; t.until = Date.now() + 60000; }
    tries.set(k, t);
    throw err(403, 'Wrong PIN. Try again.');
  }
  tries.delete(k);
  return p;
}
r.get('/api/kiosk', kiosk, (req, res) => { const inn = new Map(nowIn().map((s) => [s.name, s])); res.json({ v: BOOT, now: Date.now(), device: req.device.name, people: everyone().filter((p) => p.on).map((p) => ({ id: p.id, name: p.name, color: p.color, in: !!(inn.get(p.name) && !inn.get(p.name).forgot), pin: !!p.pin })) }); });
r.post('/api/kiosk/check', kiosk, h((req, res) => { const p = byPin(req); res.json({ name: p.name, ...mine(p.id) }); }));
r.post('/api/kiosk/punch', kiosk, h((req, res) => { const p = byPin(req); res.json({ name: p.name, ...punch(p.id, req.body.action, 'iPad'), week: mine(p.id).week }); }));
r.post('/api/kiosk/fix', kiosk, h((req, res) => { const p = byPin(req); askFix(p.id, req.body); res.json({ ok: true }); }));

// ---- admins ----
r.get('/api/today', admin, h((req, res) => { const today = T.parts(Date.now()).date, d = T.isDate(req.query.date) ? req.query.date : today; res.json({ date: d, today, now: Date.now(), in: nowIn().concat(underway()), rows: day(d) }); }));
const range = (q) => { const s = settings(); if (T.isDate(q.from) && T.isDate(q.to) && q.to >= q.from) return { from: q.from, to: q.to }; return T.periodFor(T.isDate(q.date) ? q.date : T.parts(Date.now()).date, s); };
r.get('/api/hours', admin, h((req, res) => { const p = range(req.query), s = settings(); res.json({ ...report(p.from, p.to), prev: T.addDays(p.from, -1), next: T.addDays(p.to, 1), ot_hours: s.ot_hours, round: s.round, period_set: s.period_set, staff: everyone().filter((x) => x.on).map(({ id, name }) => ({ id, name })) }); }));
r.get('/api/hours.xlsx', admin, h(async (req, res) => {
  const X = require('exceljs'), p = range(req.query), d = report(p.from, p.to), wb = new X.Workbook(), hrs = (m) => Math.round(m / 60 * 100) / 100;
  const sheet = (name, cols, rows) => { const w = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] }); w.columns = cols.map(([header, width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} })); rows.forEach((x) => w.addRow(x)); w.getRow(1).font = { bold: true }; return w; };
  const note = (x) => [x.forgot ? 'Needs an end time (not counted)' : x.open ? 'Still clocked in (not counted)' : '', x.ahead ? 'Entered ahead, not over yet' : '', x.clash ? 'Overlaps another shift' : '', x.edited ? 'Entered or corrected by an admin' : ''].filter(Boolean).join('; ');
  sheet('Totals', [['Employee', 24], ['Regular hours', 15, '0.00'], ['Overtime hours', 15, '0.00'], ['Total hours', 13, '0.00'], ['Card tips', 12, '$#,##0.00'], ['Cash tips', 12, '$#,##0.00'], ['Total tips', 12, '$#,##0.00'], ['Check', 34]], d.people.map((x) => [x.name, hrs(x.reg), hrs(x.ot), hrs(x.reg + x.ot), x.card / 100, x.cash / 100, (x.card + x.cash) / 100, x.open ? `${x.open} shift(s) without an end time` : '']));
  sheet('Shifts', [['Employee', 24], ['Start date', 12], ['Clock in', 10], ['End date', 12], ['Clock out', 10], ['Paid from', 10], ['Paid to', 10], ['Regular hours', 14, '0.00'], ['Overtime hours', 14, '0.00'], ['Note', 40], ['Clock-in note', 40], ['Clock-out note', 40]],
    d.people.flatMap((x) => x.shifts.map((y) => [x.name, y.in.date, y.in.time, y.out ? y.out.date : '', y.out ? y.out.time : '', y.out ? (y.pay || y).in.time : '', y.out ? (y.pay || y).out.time : '', hrs(y.reg), hrs(y.ot), note(y), y.in_note, y.out_note])));
  sheet('Day notes', [['Employee', 24], ['Date', 12], ['Note', 70]], d.people.flatMap((x) => x.notes.map((n) => [x.name, n.date, n.note])));
  sheet('Tips', [['Employee', 24], ['Date', 12], ['Kind', 24], ['Amount', 12, '$#,##0.00']], d.people.flatMap((x) => x.tips.map((t) => [x.name, t.date, KIND[t.kind] + (t.grooming ? ', grooming' : ''), t.cents / 100])));
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="Mother Puppers hours ${p.from} to ${p.to}.xlsx"` });
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}));
const why = (b) => { const w = text(b.reason, 500, 'The reason'); if (!w) throw err(400, 'Say why, so there’s a record'); return `Reason: “${w}”`; };
r.post('/api/shifts', admin, h((req, res) => { const b = req.body || {}, p = person(b.user_id), t = readTimes(b); if (!p) throw err(400, 'Pick a person'); db.transaction(() => saveShift(p.id, null, t.inAt, t.outAt, req.user.id, why(b)))(); res.json({ ok: true }); }));
r.put('/api/shifts/:id', admin, h((req, res) => { const b = req.body || {}, s = getShift(req.params.id), t = readTimes(b); db.transaction(() => saveShift(s.user_id, s.id, t.inAt, t.outAt, req.user.id, why(b)))(); res.json({ ok: true }); }));
r.put('/api/day-notes', admin, h((req, res) => {
  const b = req.body || {}, p = person(b.user_id), n = text(b.note, 500, 'The note');
  if (!p) throw err(400, 'Pick a person');
  if (!T.isDate(b.date)) throw err(400, 'Pick a day');
  const was = (db.prepare('SELECT note FROM day_notes WHERE user_id = ? AND date = ?').get(p.id, b.date) || {}).note || '';
  if (n !== was) db.transaction(() => {
    if (n) db.prepare('INSERT INTO day_notes (user_id, date, note, by_id, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET note = excluded.note, by_id = excluded.by_id, at = excluded.at').run(p.id, b.date, n, req.user.id, Date.now());
    else db.prepare('DELETE FROM day_notes WHERE user_id = ? AND date = ?').run(p.id, b.date);
    history(req.user.id, p.id, n ? `${was ? 'Changed the' : 'Added a'} note for ${b.date}: “${n}”` : `Removed the note for ${b.date}: “${was}”`);
  })();
  res.json({ ok: true });
}));
r.put('/api/shifts/:id/notes', admin, h((req, res) => {
  const b = req.body || {}, s = getShift(req.params.id);
  db.transaction(() => {
    for (const [w, label, at] of [['in', 'clock-in', s.in_at], ['out', 'clock-out', s.out_at]]) {
      if (b[w] === undefined) continue;
      const n = text(b[w], 500, `The ${label} note`), was = s[`${w}_note`] || '';
      if (n === was) continue;
      if (n && !at) throw err(400, 'They haven’t clocked out yet');
      db.prepare(`UPDATE shifts SET ${w}_note = ? WHERE id = ?`).run(n || null, s.id);
      history(req.user.id, s.user_id, n ? `${was ? 'Changed the' : 'Added a'} ${label} note (${when(at)}): “${n}”` : `Removed the ${label} note (${when(at || s.in_at)}): “${was}”`);
    }
  })();
  res.json({ ok: true });
}));
r.delete('/api/shifts/:id', admin, h((req, res) => { const s = getShift(req.params.id), w = why(req.body || {}); db.transaction(() => { db.prepare('UPDATE shifts SET deleted_at = ? WHERE id = ?').run(Date.now(), s.id); db.prepare("UPDATE fixes SET status = 'denied', note = 'The shift was removed', decided_by = ?, decided_at = ? WHERE shift_id = ? AND status = 'pending'").run(req.user.id, Date.now(), s.id); history(req.user.id, s.user_id, `Removed ${when(s.in_at)} – ${when(s.out_at)}. ${w}`); })(); res.json({ ok: true }); }));
r.get('/api/fixes', admin, h((req, res) => {
  const n = new Map(everyone().map((p) => [p.id, p.name])), nm = (id) => (id ? n.get(id) || `#${id}` : '');
  const list = db.prepare("SELECT f.*, s.in_at AS was_in, s.out_at AS was_out FROM fixes f LEFT JOIN shifts s ON s.id = f.shift_id ORDER BY f.status != 'pending', f.id DESC LIMIT 60").all();
  res.json({ fixes: list.map((f) => ({ ...f, name: nm(f.user_id), by: nm(f.decided_by) })), history: db.prepare('SELECT * FROM history ORDER BY id DESC LIMIT 100').all().map((x) => ({ at: x.at, by: nm(x.by_id), name: nm(x.user_id), what: x.what })) });
}));
r.post('/api/fixes/:id', admin, h((req, res) => { decide(req.params.id, req.body || {}, req.user); res.json({ ok: true }); }));
r.get('/api/setup', admin, h((req, res) => res.json({ settings: settings(), remind: remind.setup(onSchedule), here: !!deviceOf(req), people: everyone().filter((p) => p.active).map((p) => ({ ...p, pin: !!p.pin })),
  devices: db.prepare('SELECT id, name, created_at, last_seen FROM devices WHERE revoked_at IS NULL ORDER BY id').all(),
  phones: db.prepare('SELECT id, user_id, name, last_seen, lock FROM phones WHERE revoked_at IS NULL AND last_seen > ? ORDER BY last_seen DESC').all(Date.now() - PHONE_IDLE).map((d) => ({ id: d.id, name: d.name, last_seen: d.last_seen, lock: !!d.lock, who: (person(d.user_id) || {}).name || '?' })),
  passkeys: keys.all().map((k) => ({ id: k.id, name: k.name, created_at: k.created_at, last_used: k.last_used, pack: !!k.pack, who: (person(k.user_id) || {}).name || '?' })),
  sched: sched.prepare('SELECT id, name, user_id FROM people WHERE active = 1 AND is_open = 0 ORDER BY sort').all() })));
// ---- tips (2026-12-22): Darrell's "Tip Calculator.xlsx", its Credit-Debit and Cash sheets ----
// Rows are the people on the work schedule in the week of that date (Darrell 2026-12-22), in the
// spreadsheet's order and colors. Groomers = whoever HR marks as one (users.grooming): on Credit-Debit each
// has their own tip total less 3% (the sheet's second column), on Cash they stand in for its Grooming row.
// Each row keeps the login (uid) and schedule person (pid) it's for, so the Hours report can add it up.
const TIP_ROWS = [['Tammie', '#7030A0'], ['Sky/Tanner', '#00B050'], ['Megan', '#FF66FF'], ['Samantha', '#00B0F0'], ['Kelly', '#000000'], ['Raven', '#FF3F3F'], ['Hailie', '#E97132']];
const tipWeek = (date) => { const from = T.weekOf(date, settings().week_start); return { from, to: T.addDays(from, 6) }; };
function tipRows(kind, date) {
  const place = (n) => { const i = TIP_ROWS.findIndex((x) => x[0] === n); return i < 0 ? 99 : i; };
  const rows = sched.prepare('SELECT DISTINCT p.id, p.user_id, p.name, p.color, p.sort FROM cells c JOIN people p ON p.id = c.person_id WHERE p.is_open = 0 AND c.date BETWEEN ? AND ? ORDER BY p.sort').all(tipWeek(date).from, tipWeek(date).to).map((p) => ({ name: p.name, color: (TIP_ROWS[place(p.name)] || [0, p.color])[1], pid: p.id, uid: tipUser({ pid: p.id, uid: p.user_id }) }));
  rows.sort((a, b) => place(a.name) - place(b.name));
  return kind === 'cash' ? rows.concat(groomers().filter((g) => !rows.some((x) => x.uid === g.uid || x.name === g.name))) : rows;
}
const groomers = () => users.prepare('SELECT id, name, color FROM users WHERE grooming = 1 AND active = 1 ORDER BY name COLLATE NOCASE').all().map((u) => ({ name: u.name, color: u.color, uid: u.id, groomer: 1 }));
// Same link as the work schedule: the one picked under Setup first (Tanner = Sky/Tanner), then the schedule's own.
function tipUser(row) { const p = row.pid && everyone().find((x) => x.sched_person === row.pid); return p ? p.id : row.uid || null; }
// Tips dated from..to for each person: Map of login id (or name, when there's no login) -> { name, uid, color, card, cash, list }
function tipsFor(from, to) {
  const out = new Map();
  for (const t of db.prepare('SELECT * FROM tips WHERE deleted_at IS NULL AND date BETWEEN ? AND ? ORDER BY date, id').all(from, to)) {
    const d = JSON.parse(t.data), add = (p, cents) => {
      if (!cents) return;
      const uid = tipUser(p), key = uid || p.name, x = out.get(key) || out.set(key, { uid, name: p.name, color: p.color, card: 0, cash: 0, list: [] }).get(key);
      x[t.kind] += cents; x.list.push({ date: t.date, kind: t.kind, grooming: !!p.groomer, cents });
    };
    d.rows.forEach((p) => add(p, p.tip)); (d.groomers || []).forEach((p) => add(p, p.net));
  }
  return out;
}
const usd = (c) => `$${(c / 100).toFixed(2)}`;
const KIND = { card: 'Credit-Debit', cash: 'Cash' };
const tipDate = (d) => (T.isDate(d) ? d : T.parts(Date.now()).date);
const tipList = (d) => ({ date: tipDate(d), week: tipWeek(tipDate(d)), rows: { card: tipRows('card', tipDate(d)), cash: tipRows('cash', tipDate(d)) }, groomers: groomers(), pct: settings().tip_pct, groom_pct: settings().groom_pct,
  saved: db.prepare('SELECT * FROM tips WHERE deleted_at IS NULL ORDER BY date DESC, id DESC LIMIT 100').all().map((t) => ({ id: t.id, kind: t.kind, date: t.date, total: t.total, pct: t.pct, ...JSON.parse(t.data), by: (person(t.saved_by) || {}).name || '' })) });
const getTips = (id) => { const t = db.prepare('SELECT * FROM tips WHERE id = ? AND deleted_at IS NULL').get(Number(id)); if (!t) throw err(404, 'Those tips aren’t there any more'); return t; };
function saveTips(b, by, id) {
  if (!KIND[b.kind]) throw err(400, 'Credit-Debit or Cash?');
  if (!T.isDate(b.date)) throw err(400, 'Pick a date');
  const cents = (v, what) => { const n = Number(v || 0); if (!Number.isInteger(n) || n < 0 || n > 10000000) throw err(400, `Enter ${what} as dollars and cents`); return n; };
  const charge = (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 25) throw err(400, 'The card charge should be from 0% to 25%'); return n; };
  const card = b.kind === 'card', total = cents(b.total, 'the tip total'), pct = card ? charge(b.pct) : 0;
  const old = id ? getTips(id) : null, was = old ? JSON.parse(old.data) : null, gPct = card ? charge(b.groom_pct) : 0;
  // Groomers: each has their own total. One already on saved tips stays, even if HR no longer marks them.
  const crew = groomers(); if (was) for (const g of was.groomers || []) if (!crew.some((x) => x.uid === g.uid)) crew.push(g);
  const groomed = [];
  if (card) for (const g of Array.isArray(b.groomers) ? b.groomers : []) {
    const c = cents(g && g.total, 'each grooming tip total'), p = crew.find((x) => x.uid === Number(g && g.uid));
    if (!c) continue;
    if (!p || groomed.some((x) => x.uid === p.uid)) throw err(409, 'The list of groomers changed. Reload the page and try again.');
    const x = splitTips(c, gPct, []); groomed.push({ uid: p.uid, name: p.name, color: p.color, groomer: 1, total: c, fee: x.fee, net: x.net });
  }
  const gTotal = groomed.reduce((a, g) => a + g.total, 0);
  if (!total && !gTotal) throw err(400, 'Enter the tip total');
  // Who can be on it: that week's schedule, plus anyone already on it if it was saved for the same week.
  const names = tipRows(b.kind, b.date);
  if (old && tipWeek(old.date).from === tipWeek(b.date).from) for (const p of was.rows) if (p.walks && !names.some((n) => n.name === p.name)) names.push(p);
  const given = new Map((Array.isArray(b.walks) ? b.walks : []).map((w) => [String(w && w.name), Number(w && w.walks)]));
  if (![...given.values()].every((w) => Number.isFinite(w) && w >= 0 && w <= 10000)) throw err(400, 'Times walked should be numbers');
  for (const [n, w] of given) if (w && !names.some((x) => x.name === n)) throw err(409, `${n} isn’t on the schedule that week any more. Reload the page and try again.`);
  const walks = names.map((n) => given.get(n.name) || 0);
  if (total && !walks.some((w) => w > 0)) throw err(400, 'Enter the times walked');
  const r = splitTips(total, pct, walks);
  const data = JSON.stringify({ rows: names.map((n, i) => ({ name: n.name, color: n.color, pid: n.pid, uid: n.uid, groomer: n.groomer, walks: walks[i], tip: r.each[i] })), fee: r.fee, house: total ? r.house : 0, groomers: groomed, groom_pct: gPct, groom_total: gTotal });
  if (id) {
    if (getTips(id).kind !== b.kind) throw err(400, 'That was saved on the other sheet');
    db.prepare('UPDATE tips SET date = ?, total = ?, pct = ?, data = ?, saved_by = ?, saved_at = ? WHERE id = ?').run(b.date, total, pct, data, by, Date.now(), id);
  } else db.prepare('INSERT INTO tips (kind, date, total, pct, data, saved_by, saved_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(b.kind, b.date, total, pct, data, by, Date.now());
  if (card) { set('tip_pct', pct); set('groom_pct', gPct); }   // start there next time
  history(by, null, `${id ? 'Changed' : 'Saved'} ${KIND[b.kind]} tips for ${b.date}: ${usd(total)}${gTotal ? `, Grooming ${usd(gTotal)}` : ''}`);
}
r.get('/api/tips', admin, h((req, res) => res.json(tipList(req.query.date))));
r.post('/api/tips', admin, h((req, res) => { saveTips(req.body || {}, req.user.id); res.json(tipList(req.body.date)); }));
r.put('/api/tips/:id', admin, h((req, res) => { saveTips(req.body || {}, req.user.id, Number(req.params.id)); res.json(tipList(req.body.date)); }));
r.delete('/api/tips/:id', admin, h((req, res) => { const t = getTips(req.params.id); db.prepare('UPDATE tips SET deleted_at = ? WHERE id = ?').run(Date.now(), t.id); history(req.user.id, null, `Removed ${KIND[t.kind]} tips for ${t.date}: ${usd(t.total + (JSON.parse(t.data).groom_total || 0))}`); res.json(tipList(req.query.date)); }));
const SETTING = { round: 'rounding', grace: 'minutes late', radius: 'phone distance', ot_hours: 'overtime hours', week_start: 'work week', period_type: 'pay period', phones: 'clocking in by phone', remind: 'shift reminders', remind_at: 'reminder times', lat: 'building location' };
r.put('/api/settings', admin, h((req, res) => {
  const b = req.body || {}, put = {}, num = (k, lo, hi, what) => { if (b[k] === undefined) return; const n = Number(b[k]); if (b[k] === null || b[k] === '' || !Number.isFinite(n) || n < lo || n > hi) throw err(400, `${what} should be from ${lo} to ${hi}`); put[k] = n; };
  num('grace', 0, 60, 'Minutes late'); num('radius', 30, 2000, 'Distance'); num('ot_hours', 1, 168, 'Overtime hours'); num('week_start', 0, 6, 'Week start');
  if (b.lat !== undefined) { num('lat', -90, 90, 'Latitude'); num('lng', -180, 180, 'Longitude'); if (put.lng === undefined) throw err(400, 'Location is incomplete'); put.place_set = 1; }
  if (b.round !== undefined) { if (![0, 15].includes(Number(b.round))) throw err(400, 'Pick how to round'); put.round = Number(b.round); }
  if (b.phones !== undefined) put.phones = b.phones ? 1 : 0;
  if (b.remind !== undefined) put.remind = b.remind ? 1 : 0;
  if (b.remind_at !== undefined) put.remind_at = remind.times(b.remind_at);
  if (b.period_type !== undefined) {
    if (!['weekly', 'biweekly', 'semimonthly', 'monthly'].includes(b.period_type)) throw err(400, 'Pick a pay period');
    put.period_type = b.period_type; put.period_set = 1;
    if (/weekly/.test(b.period_type)) { if (!T.isDate(b.period_anchor)) throw err(400, 'Enter the first day of any pay period'); put.period_anchor = b.period_anchor; }
  }
  db.transaction(() => { for (const k of Object.keys(put)) set(k, put[k]); history(req.user.id, null, `Changed settings: ${[...new Set(Object.keys(put).map((k) => SETTING[k]).filter(Boolean))].join(', ')}`); })();
  res.json({ ok: true });
}));
r.put('/api/people/:id', admin, h((req, res) => {
  const p = person(req.params.id), b = req.body || {};
  if (!p || !p.active) throw err(404, 'Not found');
  db.prepare('INSERT OR IGNORE INTO people (user_id) VALUES (?)').run(p.id);
  if (b.on !== undefined) { if (!b.on && openShift(p.id)) throw err(409, `${p.name} is clocked in. Clock them out first.`); db.prepare('UPDATE people SET on_clock = ? WHERE user_id = ?').run(b.on ? 1 : 0, p.id); history(req.user.id, p.id, b.on ? 'Turned on for the timeclock' : 'Turned off for the timeclock'); }
  if (b.pin !== undefined) { if (!/^\d{4}$/.test(String(b.pin))) throw err(400, 'A PIN is 4 numbers'); db.prepare('UPDATE people SET pin = ?, pin_at = ? WHERE user_id = ?').run(mpauth.hashPassword(b.pin), Date.now(), p.id); tries.delete(p.id); history(req.user.id, p.id, 'Set a new PIN'); }
  if (b.sched_person !== undefined) db.prepare('UPDATE people SET sched_person = ? WHERE user_id = ?').run(Number(b.sched_person) || null, p.id);
  res.json({ ok: true });
}));
// Makes the browser this is tapped on a clock, and signs the admin out of that browser only.
r.post('/api/devices', admin, h((req, res) => {
  const name = text((req.body || {}).name, 60, 'The name') || 'Front iPad', token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO devices (name, token, created_by, created_at) VALUES (?, ?, ?, ?)').run(name, hash(token), req.user.id, Date.now());
  history(req.user.id, null, `Set up “${name}” as a clock`);
  res.cookie(DEV, token, { path: '/timeclock', httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', maxAge: 5 * 365 * 86400000 });
  mpauth.clear(res);
  res.json({ ok: true });
}));
r.delete('/api/devices/:id', admin, h((req, res) => { const d = db.prepare('SELECT * FROM devices WHERE id = ? AND revoked_at IS NULL').get(Number(req.params.id)); if (!d) throw err(404, 'Not found'); db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ?').run(Date.now(), d.id); history(req.user.id, null, `Turned off the clock “${d.name}”`); res.json({ ok: true }); }));

require('./scheduling')(r, admin);   // scheduling (trial)
app.get('/timeclock', (req, res, next) => (req.path === '/timeclock' ? res.redirect('/timeclock/') : next()));
app.use('/timeclock', r);
app.use((req, res) => hidden(res));
app.use((e, req, res, next) => { if (!e.status) console.error(e); res.status(e.status || 500).json({ error: e.status && (e.status < 500 || e.status === 502) ? e.message : 'Something went wrong' }); });   // eslint-disable-line no-unused-vars
remind.start();
app.listen(PORT, '127.0.0.1', () => console.log(`motherpuppers-timeclock on 127.0.0.1:${PORT}${PRIVATE ? ` (only logins ${ONLY})` : ''}`));
