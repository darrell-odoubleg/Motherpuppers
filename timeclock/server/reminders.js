// Shift reminders (2026-12-25, Darrell): an email and/or a text one hour before each shift on the work
// schedule. Off until an owner turns them on under Setup (settings.remind).
// Emails go to the address on the person's HR Staff page, as portal@. Texts go only to people who agreed
// to them (their number, when and who said so are kept here) and need TWILIO_* in .env; a plain Twilio
// number has to be registered with the phone companies first, or its texts are blocked.
const mail = require('../../hr/server/notify');
const LEAD = 60 * 60000, TRIES = 3;
const env = (k) => process.env[k] || '';
const textReady = () => !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_FROM'));

// "(406) 555-0123" -> "+14065550123"; null if it isn't a US number.
function phoneNumber(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null;
}
// Shifts that start within the hour. After an outage the reminder still goes out late, but never after the start.
const due = (shifts, now) => shifts.filter((s) => s.start - now <= LEAD && s.start - now >= 60000);

async function sendText(to, body) {
  const sid = env('TWILIO_ACCOUNT_SID'), from = env('TWILIO_FROM');   // a number, or a messaging service (MG…)
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${env('TWILIO_KEY_SID') || sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, Body: body, [/^MG/.test(from) ? 'MessagingServiceSid' : 'From']: from }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || `Twilio answered ${r.status}`), { code: j.code });
}
const hour = (ms, tz) => new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
function sendEmail(to, name, s, tz) {
  const e = mail.esc, span = `${hour(s.start, tz)} – ${hour(s.end, tz)}`, day = new Date(s.start).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
  return mail.sendStaff({ to, subject: `Shift reminder: you start at ${hour(s.start, tz)}`, html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">You work today, ${e(span)}</h2>
<p style="margin:0 0 12px">Hi ${e(name)}, this is a reminder of your Mother Puppers shift on ${e(day)}.</p>
<p>${mail.packBtn()}</p>
<p style="color:#777;font-size:13px">You can turn these off in the timeclock, under Shift reminders.</p></div>` });
}

module.exports = ({ db, hr, T, settings, everyone, person, scheduled, openShift, history }, send = { email: sendEmail, text: sendText }) => {
  db.exec(`
    -- No row = email on, no texts. text_ok_* = who said yes to texts, and when.
    CREATE TABLE IF NOT EXISTS remind_people (user_id INTEGER PRIMARY KEY, email_on INTEGER NOT NULL DEFAULT 1, phone TEXT,
      text_on INTEGER NOT NULL DEFAULT 0, text_ok_at INTEGER, text_ok_by INTEGER);
    -- One row per shift start and kind, written before sending, so a restart never sends one twice.
    CREATE TABLE IF NOT EXISTS reminders (user_id INTEGER NOT NULL, start_at INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
      tries INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL, error TEXT, PRIMARY KEY (user_id, start_at, kind));`);
  const prefs = (id) => {
    const p = db.prepare('SELECT * FROM remind_people WHERE user_id = ?').get(id) || {};
    return { email: String((hr.prepare('SELECT email FROM profiles WHERE user_id = ?').get(id) || {}).email || '').trim(), email_on: p.email_on == null ? true : !!p.email_on, phone: p.phone || '', text_on: !!p.text_on };
  };
  // b: { email_on, text_on, phone }. Turning texts on, or changing the number, records the yes.
  function save(id, b, by) {
    const was = prefs(id), bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
    const email_on = b.email_on === undefined ? was.email_on : !!b.email_on, text_on = b.text_on === undefined ? was.text_on : !!b.text_on;
    const phone = b.phone === undefined ? was.phone : String(b.phone).trim() ? phoneNumber(b.phone) || bad('Enter a 10-digit cell phone number') : '';
    if (text_on && !phone) bad('Enter a cell phone number for the texts');
    const yes = text_on && (!was.text_on || phone !== was.phone);
    if (yes && !b.agree) bad(by === id ? 'Tick the box to agree to get texts' : 'Ask them first, then tick the box to say they agreed');
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO remind_people (user_id) VALUES (?)').run(id);
      db.prepare('UPDATE remind_people SET email_on = ?, phone = ?, text_on = ? WHERE user_id = ?').run(email_on ? 1 : 0, phone || null, text_on ? 1 : 0, id);
      if (yes) db.prepare('UPDATE remind_people SET text_ok_at = ?, text_ok_by = ? WHERE user_id = ?').run(Date.now(), by, id);
      history(by, id, `Shift reminders: email ${email_on ? 'on' : 'off'}, texts ${text_on ? 'on' : 'off'}${yes ? ' (agreed to texts)' : ''}`);
    })();
  }

  let busy = false;
  async function tick(now = Date.now()) {
    if (busy || !settings().remind) return;
    busy = true;
    try {
      const today = T.parts(now).date;   // the schedule runs 6 AM to 10 PM, so an hour ahead is always the same day
      for (const [id, shifts] of scheduled(today)) {
        const p = person(id), open = openShift(id);
        if (!p || !p.active || (open && now - open.in_at < 16 * 3600000)) continue;   // already at work
        for (const s of due(shifts, now)) {
          const w = prefs(id);
          if (w.email_on && w.email) await one(id, s, 'email', () => send.email(w.email, p.name, s, T.TZ));
          if (w.text_on && w.phone && textReady()) await one(id, s, 'text', () => send.text(w.phone, `Mother Puppers: you work today, ${hour(s.start, T.TZ)} - ${hour(s.end, T.TZ)}. Reply STOP to end these reminders.`));
        }
      }
    } catch (e) { console.error('reminders:', e); } finally { busy = false; }
  }
  async function one(id, s, kind, go) {
    const old = db.prepare('SELECT * FROM reminders WHERE user_id = ? AND start_at = ? AND kind = ?').get(id, s.start, kind);
    if (old && (old.status !== 'failed' || old.tries >= TRIES)) return;
    db.prepare(`INSERT INTO reminders (user_id, start_at, kind, status, at) VALUES (?, ?, ?, 'sending', ?)
      ON CONFLICT DO UPDATE SET status = 'sending', tries = tries + 1, at = excluded.at`).run(id, s.start, kind, Date.now());
    const done = (status, error) => db.prepare('UPDATE reminders SET status = ?, error = ?, at = ? WHERE user_id = ? AND start_at = ? AND kind = ?').run(status, error, Date.now(), id, s.start, kind);
    try { await go(); done('sent', null); } catch (e) {
      console.error(`shift reminder (${kind}) failed for login ${id}:`, e.message);
      // A timeout may have gone through, so it isn't tried again.
      if (e.name === 'TimeoutError') return done('unsure', 'No answer, so it may not have arrived');
      done('failed', String(e.message).slice(0, 300));
      if (e.code === 21610) { db.prepare('UPDATE remind_people SET text_on = 0 WHERE user_id = ?').run(id); history(id, id, 'Shift reminders: texts off (they replied STOP)'); }
    }
  }
  const names = () => new Map(everyone().map((p) => [p.id, p.name]));
  return {
    save, tick, textReady,
    mine: (id) => (settings().remind ? { ...prefs(id), text_ready: textReady() } : null),
    setup: (linked) => ({ on: !!settings().remind, email_ready: mail.staffReady(), text_ready: textReady(),
      people: everyone().filter((p) => p.active && linked(p)).map((p) => ({ id: p.id, name: p.name, ...prefs(p.id) })),
      log: ((n) => db.prepare('SELECT * FROM reminders ORDER BY at DESC LIMIT 20').all().map((x) => ({ ...x, name: n.get(x.user_id) || '?' })))(names()) }),
    start: () => setInterval(tick, 60000).unref(),
  };
};
Object.assign(module.exports, { due, phoneNumber, sendText });
