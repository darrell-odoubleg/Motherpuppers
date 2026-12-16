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

  const get = (id) => db.prepare('SELECT * FROM timeoff WHERE id = ?').get(id);
  const named = (r) => r && ({ ...r, name: userName(r.user_id), decided_by_name: r.decided_by ? userName(r.decided_by) : null, cancelled_by_name: r.cancelled_by ? userName(r.cancelled_by) : null });

  const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
  // "Mon Dec 21, 2026 – Wed Dec 23, 2026" or "Mon Dec 21, 2026, 9 AM – 1 PM"
  const when = (r) => (r.start_date === r.end_date ? fmtDay(r.start_date) : `${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}`)
    + (r.start_time ? `, ${fmtTime(r.start_time)} – ${fmtTime(r.end_time)}` : '');
  const days = (r) => Math.round((Date.parse(`${r.end_date}T00:00:00Z`) - Date.parse(`${r.start_date}T00:00:00Z`)) / 864e5) + 1;

  function create(uid, b) {
    const start = optDate(b.start_date), end = optDate(b.end_date) || start;
    if (!start) throw httpErr(400, 'Pick the first day off');
    if (end < start) throw httpErr(400, 'The last day is before the first day');
    if (end > addDays(start, 60)) throw httpErr(400, 'That is more than 60 days. Please talk to Tammie.');
    if (start < addDays(today(), -30)) throw httpErr(400, 'That date is too far in the past');
    let st = null, et = null;
    if (b.part_day) {
      if (start !== end) throw httpErr(400, 'Part of a day only works for one day');
      st = str(b.start_time, 5); et = str(b.end_time, 5);
      if (!TIME_RE.test(st) || !TIME_RE.test(et)) throw httpErr(400, 'Pick the times you need off');
      if (et <= st) throw httpErr(400, 'The end time is before the start time');
    }
    const kind = KIND;
    const reason = str(b.reason, 1000) || null;
    const clash = db.prepare("SELECT id FROM timeoff WHERE user_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ?").get(uid, end, start);
    if (clash) throw httpErr(400, 'You already asked for time off on some of those days. Cancel that request first if you need to change it.');
    const id = db.prepare('INSERT INTO timeoff (user_id, start_date, end_date, start_time, end_time, kind, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uid, start, end, st, et, kind, reason, Date.now()).lastInsertRowid;
    const r = get(id);
    log(uid, 'timeoff', `Asked for time off: ${when(r)}`);
    tellAdmin(id, 'new');
    return r;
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
  const PORTAL = () => process.env.PUBLIC_URL || 'https://hr.motherpuppers.net';
  const box = (title, lines, button, link) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">${notify.esc(title)}</h2>
${lines.map((l) => `<p style="margin:0 0 8px">${l}</p>`).join('\n')}
<p><a href="${notify.esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${notify.esc(button)}</a></p>
</div>`;

  // To Tammie: a new request, or an approved one the employee cancelled. Never the reason.
  async function tellAdmin(id, what) {
    const r = named(get(id));
    if (!r) return;
    const link = `${PORTAL()}/#timeoff`;
    const e = notify.esc;
    const subject = what === 'new' ? `Time off request: ${r.name}` : `Time off cancelled: ${r.name}`;
    const head = what === 'new' ? `${r.name} asked for time off` : `${r.name} cancelled approved time off`;
    const lines = [`<b>${e(when(r))}</b>${r.start_time ? '' : ` (${days(r)} day${days(r) === 1 ? '' : 's'})`}`,
      what === 'new' ? 'Approve or deny it in the HR portal. They get an email with your answer.' : 'It has been taken off the work schedule.'];
    const text = [`${head}.`, '', when(r), '', lines[1], '', `HR portal: ${link}`].join('\n');
    try {
      await notify.sendAdmin({ subject, text, html: box(head, lines, 'Open time off', link) });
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
    const link = `${PORTAL()}/#timeoff`;
    const subject = `Time off ${ok ? 'approved' : 'not approved'}: ${when(r)}`;
    const lines = [`Your time off request for <b>${e(when(r))}</b> was <b>${ok ? 'approved' : 'not approved'}</b>${r.decided_by_name ? ` by ${e(r.decided_by_name)}` : ''}.`,
      ...(r.decision_note ? [`Note: ${e(r.decision_note)}`] : []),
      ok ? 'It’s on the work schedule now.' : 'Please talk to Tammie if you have questions.'];
    const text = [`Hi ${r.name},`, '', lines[0].replace(/<[^>]+>/g, ''), ...(r.decision_note ? [`Note: ${r.decision_note}`] : []), '', lines[lines.length - 1], '', `HR portal: ${link}`, '', 'Mother Puppers'].join('\n');
    try {
      await notify.sendStaff({ to, subject, text, html: box(`Hi ${r.name} 🐾`, lines, 'See my time off', link) });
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
    mine: (uid) => db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC, id DESC LIMIT 200').all(uid).map(named),
    forUser: (uid) => db.prepare('SELECT * FROM timeoff WHERE user_id = ? ORDER BY start_date DESC, id DESC LIMIT 50').all(uid).map(named),
    pending: () => db.prepare("SELECT * FROM timeoff WHERE status = 'pending' ORDER BY start_date, id").all().map(named),
    all: (from) => db.prepare("SELECT * FROM timeoff WHERE status <> 'pending' AND end_date >= ? ORDER BY start_date DESC, id DESC LIMIT 300").all(from).map(named),
    // Home: my upcoming (pending + approved), and decisions in the last 14 days.
    upcoming: (uid, t) => db.prepare("SELECT * FROM timeoff WHERE user_id = ? AND status IN ('pending','approved') AND end_date >= ? ORDER BY start_date").all(uid, t).map(named),
    recentDecisions: (uid, since) => db.prepare("SELECT * FROM timeoff WHERE user_id = ? AND status IN ('approved','denied') AND decided_at >= ? ORDER BY decided_at DESC").all(uid, since).map(named),
    offSoon: (t, to) => db.prepare("SELECT * FROM timeoff WHERE status = 'approved' AND end_date >= ? AND start_date <= ? ORDER BY start_date").all(t, to).map(named),
    create, cancel, decide, tellStaff,
  };
};
