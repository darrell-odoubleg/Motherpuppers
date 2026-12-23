// Time-off requests (2026-12-15, Darrell; replaces the version removed 2026-12-05).
// Any HR login asks for time off; an owner (is_admin) approves or denies it.
//  - A new request (and a cancelled approved one) emails NOTIFY_TO (Tammie): name, dates, type,
//    never the reason (it can be medical).
//  - The decision is emailed to the employee (Microsoft 365, like the "to sign" emails) and shown
//    on their Home page.
//  - Approved time off shows on the work schedule (schedules.motherpuppers.net): that site reads
//    this table straight from hr.db, read-only, so a cancellation disappears there too.
// No types (2026-12-15, Darrell): Mother Puppers doesn't pay time off, so there is no
// vacation/sick/etc. The kind column stays and is always 'Time off'.
const KIND = 'Time off';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

module.exports = function timeoff({ db, tz, userName, emailOf, notify, log, str, httpErr, optDate, today, addDays }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS timeoff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      start_time TEXT, end_time TEXT,                 -- part of one day only; NULL = all day
      kind TEXT NOT NULL, reason TEXT,              -- kind: always 'Time off'
      status TEXT NOT NULL DEFAULT 'pending',         -- pending / approved / denied / cancelled
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      cancelled_by INTEGER, cancelled_at INTEGER,
      created_at INTEGER NOT NULL,
      admin_emailed_at INTEGER, admin_email_error TEXT,
      staff_emailed_at INTEGER, staff_email_error TEXT
    );
    CREATE INDEX IF NOT EXISTS timeoff_dates ON timeoff (status, start_date, end_date);
  `);
  // Paper requests (2026-12-17, Darrell): an owner types in a request an employee handed in on
  // paper (entered_by), and can keep a scan/photo of the paper (paper_*; owners only).
  const cols = new Set(db.prepare("SELECT name FROM pragma_table_info('timeoff')").all().map((c) => c.name));
  for (const [c, t] of [['entered_by', 'INTEGER'], ['paper_file', 'TEXT'], ['paper_name', 'TEXT'], ['paper_size', 'INTEGER'],
    ['paper_sha', 'TEXT'], ['paper_by', 'INTEGER'], ['paper_at', 'INTEGER']]) {
    if (!cols.has(c)) db.exec(`ALTER TABLE timeoff ADD COLUMN ${c} ${t}`);
  }

  const get = (id) => db.prepare('SELECT * FROM timeoff WHERE id = ?').get(id);
  const named = (r) => r && ({ ...r, name: userName(r.user_id), decided_by_name: r.decided_by ? userName(r.decided_by) : null, cancelled_by_name: r.cancelled_by ? userName(r.cancelled_by) : null,
    entered_by_name: r.entered_by ? userName(r.entered_by) : null });
  // What staff get back: whether a paper copy exists, never the stored file name.
  const forStaff = (r) => { const { paper_file, paper_name, paper_size, paper_sha, paper_by, paper_at, ...rest } = r; return { ...rest, paper: !!paper_file }; };

  const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
  // "Mon Dec 21, 2026 – Wed Dec 23, 2026" or "Mon Dec 21, 2026, 9 AM – 1 PM"
  const when = (r) => (r.start_date === r.end_date ? fmtDay(r.start_date) : `${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}`)
    + (r.start_time ? `, ${fmtTime(r.start_time)} – ${fmtTime(r.end_time)}` : '');
  const days = (r) => Math.round((Date.parse(`${r.end_date}T00:00:00Z`) - Date.parse(`${r.start_date}T00:00:00Z`)) / 864e5) + 1;

  // Checks the dates/times of a request. Owners entering a paper request may go further back.
  function parse(uid, b, { admin = false } = {}) {
    const start = optDate(b.start_date), end = optDate(b.end_date) || start;
    if (!start) throw httpErr(400, 'Pick the first day off');
    if (end < start) throw httpErr(400, 'The last day is before the first day');
    if (end > addDays(start, admin ? 366 : 60)) throw httpErr(400, admin ? 'That is more than a year.' : 'That is more than 60 days. Please talk to Tammie.');
    if (start < addDays(today(), admin ? -366 : -30)) throw httpErr(400, 'That date is too far in the past');
    let st = null, et = null;
    const part = b.part_day === true || b.part_day === '1' || b.part_day === 'true';
    if (part) {
      if (start !== end) throw httpErr(400, 'Part of a day only works for one day');
      st = str(b.start_time, 5); et = str(b.end_time, 5);
      if (!TIME_RE.test(st) || !TIME_RE.test(et)) throw httpErr(400, 'Pick the times needed off');
      if (et <= st) throw httpErr(400, 'The end time is before the start time');
    }
    const clash = db.prepare("SELECT id FROM timeoff WHERE user_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ?").get(uid, end, start);
    if (clash) throw httpErr(400, admin
      ? `${userName(uid)} already has time off asked for or approved on some of those days. Cancel that one first if this replaces it.`
      : 'You already asked for time off on some of those days. Cancel that request first if you need to change it.');
    return { start, end, st, et, reason: str(b.reason, 1000) || null };
  }

  function create(uid, b) {
    const { start, end, st, et, reason } = parse(uid, b);
    const id = db.prepare('INSERT INTO timeoff (user_id, start_date, end_date, start_time, end_time, kind, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uid, start, end, st, et, KIND, reason, Date.now()).lastInsertRowid;
    const r = get(id);
    log(uid, 'timeoff', `Asked for time off: ${when(r)}`);
    tellAdmin(id, 'new');
    return r;
  }

  // An owner types in a request handed in on paper. b.status: approved (default) / pending / denied.
  // paper = saved upload { file, orig_name, size, sha256 } or null. No email to the owners (one of
  // them is entering it); the employee gets the decision email only when b.email is on.
  async function createPaper(admin, uid, b, paper) {
    const status = ['approved', 'pending', 'denied'].includes(b.status) ? b.status : 'approved';
    const { start, end, st, et, reason } = parse(uid, b, { admin: true });
    const now = Date.now();
    const note = status === 'pending' ? null : str(b.note, 1000) || null;
    const id = db.prepare(`INSERT INTO timeoff (user_id, start_date, end_date, start_time, end_time, kind, reason, status, decided_by, decided_at, decision_note,
        created_at, entered_by, paper_file, paper_name, paper_size, paper_sha, paper_by, paper_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(uid, start, end, st, et, KIND, reason, status, status === 'pending' ? null : admin.id, status === 'pending' ? null : now, note,
        now, admin.id, paper ? paper.file : null, paper ? paper.orig_name : null, paper ? paper.size : null, paper ? paper.sha256 : null,
        paper ? admin.id : null, paper ? now : null).lastInsertRowid;
    const r = get(id);
    log(admin.id, 'timeoff', `Entered a paper time-off request for ${userName(uid)}: ${when(r)} (${status === 'pending' ? 'waiting' : status})${paper ? ', with a copy of the paper' : ''}`);
    const mail = status !== 'pending' && (b.email === true || b.email === '1' || b.email === 'true');
    return { request: named(r), ...(mail ? await tellStaff(id, admin.id) : {}) };
  }

  // Add/replace or remove the copy of the paper. Returns the old stored file name (to delete).
  function setPaper(id, admin, paper) {
    const r = get(id);
    if (!r) throw httpErr(404, 'Not found');
    db.prepare('UPDATE timeoff SET paper_file = ?, paper_name = ?, paper_size = ?, paper_sha = ?, paper_by = ?, paper_at = ? WHERE id = ?')
      .run(paper ? paper.file : null, paper ? paper.orig_name : null, paper ? paper.size : null, paper ? paper.sha256 : null,
        paper ? admin.id : null, paper ? Date.now() : null, id);
    log(admin.id, 'timeoff', `${paper ? (r.paper_file ? 'Replaced' : 'Added') : 'Removed'} the paper copy of ${userName(r.user_id)}’s time off: ${when(r)}`);
    return r.paper_file;
  }

  function cancel(id, user) {
    const r = get(id);
    if (!r || (r.user_id !== user.id && !user.is_admin)) throw httpErr(404, 'Not found');
    if (!['pending', 'approved'].includes(r.status)) throw httpErr(400, 'That request is already closed');
    if (r.end_date < today() && !user.is_admin) throw httpErr(400, 'That time off is already past');
    db.prepare("UPDATE timeoff SET status = 'cancelled', cancelled_by = ?, cancelled_at = ? WHERE id = ?").run(user.id, Date.now(), r.id);
    log(user.id, 'timeoff', `Cancelled ${r.status} time off: ${userName(r.user_id)}, ${when(r)}`);
    // An owner only needs to hear about it if it was already on the schedule.
    if (r.status === 'approved' && r.user_id === user.id) tellAdmin(r.id, 'cancelled');
  }

  async function decide(id, admin, status, note) {
    const r = get(id);
    if (!r) throw httpErr(404, 'Not found');
    if (!['approved', 'denied'].includes(status)) throw httpErr(400, 'Approve or deny');
    if (r.status === 'cancelled') throw httpErr(400, 'That request was cancelled');
    if (r.status === status) throw httpErr(400, `That request is already ${status}`);
    const n = str(note, 1000) || null;
    db.prepare('UPDATE timeoff SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, staff_emailed_at = NULL, staff_email_error = NULL WHERE id = ?')
      .run(status, admin.id, Date.now(), n, r.id);
    log(admin.id, 'timeoff', `${status === 'approved' ? 'Approved' : 'Denied'} time off: ${userName(r.user_id)}, ${when(r)}`);
    return tellStaff(r.id, admin.id);
  }

  // ---- email -----------------------------------------------------------------------
  // Links go to The Pack (2026-12-17): sign in there, tap HR, then Time off.
  const WHERE = 'Sign in at The Pack, tap HR, then Time off.';
  const OWNERS = 'Sign in at The Pack, tap Timeclock, then Scheduling → Time off.';   // owners answer there (2026-12-22)
  const box = (title, lines, button, link) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">${notify.esc(title)}</h2>
${lines.map((l) => `<p style="margin:0 0 8px">${l}</p>`).join('\n')}
<p><a href="${notify.esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${notify.esc(button)}</a></p>
</div>`;

  // To Tammie: a new request, or an approved one the employee cancelled. Never the reason.
  async function tellAdmin(id, what) {
    const r = named(get(id));
    if (!r) return;
    const link = notify.PACK;
    const e = notify.esc;
    const subject = what === 'new' ? `Time off request: ${r.name}` : `Time off cancelled: ${r.name}`;
    const head = what === 'new' ? `${r.name} asked for time off` : `${r.name} cancelled approved time off`;
    const lines = [`<b>${e(when(r))}</b>${r.start_time ? '' : ` (${days(r)} day${days(r) === 1 ? '' : 's'})`}`,
      what === 'new' ? 'Approve or deny it in the timeclock. They get an email with your answer.' : 'It has been taken off the work schedule.', OWNERS];
    const text = [`${head}.`, '', when(r), '', lines[1], '', OWNERS, link].join('\n');
    try {
      await notify.sendAdmin({ subject, text, html: box(head, lines, 'Open The Pack', link) });
      db.prepare('UPDATE timeoff SET admin_emailed_at = ?, admin_email_error = NULL WHERE id = ?').run(Date.now(), id);
    } catch (err) {
      console.error(`timeoff ${id} admin email failed:`, err.message);
      db.prepare('UPDATE timeoff SET admin_email_error = ? WHERE id = ?').run(String(err.message).slice(0, 300), id);
      log(r.user_id, 'email', `Time off email to the owners failed: ${err.message}`.slice(0, 300));
    }
  }

  // To the employee: the decision. Returns { emailed, no_email, error } for the owner's toast.
  async function tellStaff(id, byUid) {
    const r = named(get(id));
    const to = emailOf(r.user_id);
    if (!to) return { emailed: false, no_email: true };
    const ok = r.status === 'approved';
    const e = notify.esc;
    const link = notify.PACK;
    const subject = `Time off ${ok ? 'approved' : 'not approved'}: ${when(r)}`;
    const lines = [`Your time off request for <b>${e(when(r))}</b> was <b>${ok ? 'approved' : 'not approved'}</b>${r.decided_by_name ? ` by ${e(r.decided_by_name)}` : ''}.`,
      ...(r.decision_note ? [`Note: ${e(r.decision_note)}`] : []),
      ok ? 'It’s on the work schedule now.' : 'Please talk to Tammie if you have questions.', WHERE];
    const text = [`Hi ${r.name},`, '', lines[0].replace(/<[^>]+>/g, ''), ...(r.decision_note ? [`Note: ${r.decision_note}`] : []), '', lines[lines.length - 2], '', WHERE, link, '', 'Mother Puppers'].join('\n');
    try {
      await notify.sendStaff({ to, subject, text, html: box(`Hi ${r.name} 🐾`, lines, 'Open The Pack', link) });
      db.prepare('UPDATE timeoff SET staff_emailed_at = ?, staff_email_error = NULL WHERE id = ?').run(Date.now(), id);
      log(byUid, 'email', `Emailed ${r.name}: time off ${r.status}`);
      return { emailed: true };
    } catch (err) {
      console.error(`timeoff ${id} staff email failed:`, err.message);
      db.prepare('UPDATE timeoff SET staff_email_error = ? WHERE id = ?').run(String(err.message).slice(0, 300), id);
      log(byUid, 'email', `Time off email to ${r.name} failed: ${err.message}`.slice(0, 300));
      return { emailed: false, error: err.message };
    }
  }

  return {
    when,
    get: (id) => named(get(id)),
    raw: get,
    mine: (uid) => db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC, id DESC LIMIT 200').all(uid).map(named).map(forStaff),
    forUser: (uid) => db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC, id DESC LIMIT 50').all(uid).map(named),
    pending: () => db.prepare("SELECT * FROM timeoff WHERE status = 'pending' ORDER BY start_date, id").all().map(named),
    all: (from) => db.prepare("SELECT * FROM timeoff WHERE status <> 'pending' AND end_date >= ? ORDER BY start_date DESC, id DESC LIMIT 300").all(from).map(named),
    // Home: my upcoming (pending + approved), and decisions in the last 14 days.
    upcoming: (uid, t) => db.prepare("SELECT * FROM timeoff WHERE user_id = ? AND status IN ('pending','approved') AND end_date >= ? ORDER BY start_date").all(uid, t).map(named).map(forStaff),
    recentDecisions: (uid, since) => db.prepare("SELECT * FROM timeoff WHERE user_id = ? AND status IN ('approved','denied') AND decided_at >= ? ORDER BY decided_at DESC").all(uid, since).map(named).map(forStaff),
    offSoon: (t, to) => db.prepare("SELECT * FROM timeoff WHERE status = 'approved' AND end_date >= ? AND start_date <= ? ORDER BY start_date").all(t, to).map(named),
    create, createPaper, setPaper, cancel, decide, tellStaff,
  };
};
