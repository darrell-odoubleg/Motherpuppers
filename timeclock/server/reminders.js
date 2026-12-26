// Shift reminders (2026-12-25, Darrell): an email and/or a text before each shift on the work schedule.
// Owners pick how many (1 to 3) and how long before under Setup (settings.remind_at, minutes; 2026-12-26). Off until an owner turns them on under Setup (settings.remind).
// Emails go to the address on the person's HR Staff page, as portal@. Texts go only to people who agreed
// to them (their number, when and who said so are kept here) and need TWILIO_* in .env; a plain Twilio
// number has to be registered with the phone companies first, or its texts are blocked.
const mail = require('../../hr/server/notify');
const CHOICES = [15, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440, 2880], MOST = 3, TRIES = 3;   // MOST is promised where people agree to texts (mine.js, text-signup.html)
const env = (k) => process.env[k] || '';
const textReady = () => !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_FROM'));

// "(406) 555-0123" -> "+14065550123"; null if it isn't a US number.
function phoneNumber(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null;
}
// The reminder a shift is up to now: the latest one whose time has come, so missed ones never pile up.
// After an outage it still goes out late, but never after the start.
const due = (s, now, leads) => (s.start - now < 60000 ? undefined : [...leads].sort((a, b) => a - b).find((m) => s.start - now <= m * 60000));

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
// "today", "tomorrow" or "Monday, Dec 28"
function dayWord(s, tz, now = Date.now()) {
  const d = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: tz }), days = Math.round((Date.parse(d(s.start)) - Date.parse(d(now))) / 86400000);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : new Date(s.start).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'short', day: 'numeric' });
}
function sendEmail(to, name, s, tz) {
  const e = mail.esc, span = `${hour(s.start, tz)} – ${hour(s.end, tz)}`, word = dayWord(s, tz), on = /^to/.test(word) ? word : `on ${word}`, day = new Date(s.start).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
  return mail.sendStaff({ to, subject: `Shift reminder: you start ${on} at ${hour(s.start, tz)}`, html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">You work ${e(on)}, ${e(span)}</h2>
<p style="margin:0 0 12px">Hi ${e(name)}, this is a reminder of your Mother Puppers shift on ${e(day)}.</p>
<p>${mail.packBtn()}</p>
<p style="color:#777;font-size:13px">You can turn these off in the timeclock, under Shift reminders.</p></div>` });
}

module.exports = ({ db, hr, T, settings, everyone, person, scheduled, openShift, history }, send = { email: sendEmail, text: sendText }) => {
  // Before 2026-12-26 there was one reminder per shift and no lead. Nothing had been sent yet, so an empty old table is just made again.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'reminders'").get() && !db.prepare("SELECT 1 FROM pragma_table_info('reminders') WHERE name = 'lead'").get()) {
    if (db.prepare('SELECT 1 FROM reminders LIMIT 1').get()) throw new Error('The old reminders table has rows; move them by hand');
    db.exec('DROP TABLE reminders');
  }
  db.exec(`
    -- No row = email on, no texts. text_ok_* = who said yes to texts, and when.
    CREATE TABLE IF NOT EXISTS remind_people (user_id INTEGER PRIMARY KEY, email_on INTEGER NOT NULL DEFAULT 1, phone TEXT,
      text_on INTEGER NOT NULL DEFAULT 0, text_ok_at INTEGER, text_ok_by INTEGER);
    -- One row per shift start, kind and lead (minutes before), written before sending, so a restart never sends one twice.
    CREATE TABLE IF NOT EXISTS reminders (user_id INTEGER NOT NULL, start_at INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
      lead INTEGER NOT NULL DEFAULT 60, tries INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL, error TEXT, PRIMARY KEY (user_id, start_at, kind, lead));`);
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

  // What an owner picked under Setup, checked. Longest first.
  function times(v) {
    const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
    const list = Array.isArray(v) ? v.map(Number) : [];
    if (!list.length || list.length > MOST) bad(`Pick from 1 to ${MOST} reminders`);
    if (list.some((m) => !CHOICES.includes(m))) bad('Pick when each reminder goes out');
    if (new Set(list).size !== list.length) bad('Pick a different time for each reminder');
    return list.sort((a, b) => b - a);
  }

  let busy = false;
  async function tick(now = Date.now()) {
    if (busy || !settings().remind) return;
    busy = true;
    try {
      const leads = settings().remind_at, today = T.parts(now).date, last = T.parts(now + Math.max(...leads) * 60000).date;
      for (let date = today; date <= last; date = T.addDays(date, 1)) for (const [id, shifts] of scheduled(date)) {
        const p = person(id), open = openShift(id);
        if (!p || !p.active || (date === today && open && now - open.in_at < 16 * 3600000)) continue;   // already at work today
        for (const s of shifts) {
          const lead = due(s, now, leads), w = prefs(id);
          if (!lead) continue;
          if (w.email_on && w.email) await one(id, s, lead, now, 'email', () => send.email(w.email, p.name, s, T.TZ));
          if (w.text_on && w.phone && textReady()) await one(id, s, lead, now, 'text', () => send.text(w.phone, `Mother Puppers: you work ${((d) => (/^to/.test(d) ? d : `on ${d}`))(dayWord(s, T.TZ, now))}, ${hour(s.start, T.TZ)} - ${hour(s.end, T.TZ)}. Reply STOP to end these reminders.`));
        }
      }
    } catch (e) { console.error('reminders:', e); } finally { busy = false; }
  }
  async function one(id, s, lead, now, kind, go) {
    const old = db.prepare('SELECT * FROM reminders WHERE user_id = ? AND start_at = ? AND kind = ? AND lead = ?').get(id, s.start, kind, lead);
    if (old && (old.status !== 'failed' || old.tries >= TRIES)) return;
    // The times were changed after one went out: don't send another for the same stretch.
    if (db.prepare("SELECT 1 FROM reminders WHERE user_id = ? AND start_at = ? AND kind = ? AND lead != ? AND status != 'failed' AND at >= ?").get(id, s.start, kind, lead, s.start - lead * 60000)) return;
    db.prepare(`INSERT INTO reminders (user_id, start_at, kind, lead, status, at) VALUES (?, ?, ?, ?, 'sending', ?)
      ON CONFLICT DO UPDATE SET status = 'sending', tries = tries + 1, at = excluded.at`).run(id, s.start, kind, lead, now);
    const done = (status, error) => db.prepare('UPDATE reminders SET status = ?, error = ?, at = ? WHERE user_id = ? AND start_at = ? AND kind = ? AND lead = ?').run(status, error, now, id, s.start, kind, lead);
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
    save, tick, times, textReady,
    mine: (id) => (settings().remind ? { ...prefs(id), at: settings().remind_at, text_ready: textReady() } : null),
    setup: (linked) => ({ on: !!settings().remind, at: settings().remind_at, choices: CHOICES, most: MOST, email_ready: mail.staffReady(), text_ready: textReady(),
      people: everyone().filter((p) => p.active && linked(p)).map((p) => ({ id: p.id, name: p.name, at: settings().remind_at, ...prefs(p.id) })),
      log: ((n) => db.prepare('SELECT * FROM reminders ORDER BY at DESC LIMIT 20').all().map((x) => ({ ...x, name: n.get(x.user_id) || '?' })))(names()) }),
    start: () => setInterval(tick, 60000).unref(),
  };
};
Object.assign(module.exports, { due, phoneNumber, sendText });
