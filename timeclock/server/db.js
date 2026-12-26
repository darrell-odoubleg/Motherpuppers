const fs = require('fs'), path = require('path');
const Database = require('better-sqlite3');
const DIR = process.env.DB_DIR || path.join(__dirname, '..', 'db');
fs.mkdirSync(DIR, { recursive: true });
const db = new Database(path.join(DIR, 'timeclock.db'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  -- Who uses the clock. No row = the default (everyone except owners and groomers).
  CREATE TABLE IF NOT EXISTS people (user_id INTEGER PRIMARY KEY, on_clock INTEGER, pin TEXT, pin_at INTEGER, sched_person INTEGER);
  CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER, revoked_at INTEGER);
  -- Phone app sign-ins (2026-12-22): good for the person's own clock only, never the admin pages.
  -- pass = fingerprint of their password when they signed in; a new password signs the phone out.
  CREATE TABLE IF NOT EXISTS phones (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
    pass TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, revoked_at INTEGER);
  -- Passkeys for the phone app (server/passkeys.js). phone_id = the phone it was last used on.
  CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, public_key BLOB NOT NULL, counter INTEGER NOT NULL DEFAULT 0, transports TEXT, name TEXT NOT NULL,
    pass TEXT NOT NULL, phone_id INTEGER, created_at INTEGER NOT NULL, last_used INTEGER);
  -- stuck = forgot to clock out: no longer "clocked in", but has no end until an admin fixes it.
  -- Shifts are never really deleted (deleted_at), so there is always a record.
  CREATE TABLE IF NOT EXISTS shifts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    in_at INTEGER NOT NULL, out_at INTEGER, in_how TEXT NOT NULL, out_how TEXT,
    stuck INTEGER NOT NULL DEFAULT 0, edited INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER);
  CREATE UNIQUE INDEX IF NOT EXISTS one_open ON shifts (user_id) WHERE out_at IS NULL AND stuck = 0 AND deleted_at IS NULL;
  CREATE INDEX IF NOT EXISTS shifts_in ON shifts (in_at);
  CREATE TABLE IF NOT EXISTS fixes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, shift_id INTEGER,
    want_in INTEGER NOT NULL, want_out INTEGER, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, note TEXT);
  -- Saved tip splits. data = the names, times walked and tips as they were when saved.
  CREATE TABLE IF NOT EXISTS tips (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, date TEXT NOT NULL, total INTEGER NOT NULL,
    pct REAL NOT NULL, data TEXT NOT NULL, saved_by INTEGER NOT NULL, saved_at INTEGER NOT NULL, deleted_at INTEGER);
  -- Owners' notes on a person's day (2026-12-26), for no-shows: there is no punch to put the note on. Never shown to staff.
  CREATE TABLE IF NOT EXISTS day_notes (user_id INTEGER NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL, by_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, date));
  CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by_id INTEGER NOT NULL,
    user_id INTEGER, what TEXT NOT NULL);
`);
// Added 2026-12-22: where the phone was at each clock-in/out (iPad punches have none), and fix emails.
const addCol = (t, c, type) => { if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = ?`).get(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); };
for (const [c, t] of [['lock', 'INTEGER NOT NULL DEFAULT 0'], ['bio_key', 'TEXT'], ['active_at', 'INTEGER NOT NULL DEFAULT 0'], ['unlocked_at', 'INTEGER NOT NULL DEFAULT 0']]) addCol('phones', c, t);   // face / fingerprint lock
addCol('passkeys', 'pack', 'INTEGER NOT NULL DEFAULT 0');   // 1 = also signs in to The Pack (their password was typed for it)
for (const w of ['in', 'out']) for (const c of ['lat', 'lng', 'acc', 'dist']) addCol('shifts', `${w}_${c}`, 'REAL');
for (const w of ['in', 'out']) addCol('shifts', `${w}_note`, 'TEXT');   // owners' notes on a punch (2026-12-26), never shown to staff
addCol('fixes', 'emailed_at', 'INTEGER'); addCol('fixes', 'email_error', 'TEXT');
const users = new Database(process.env.CLEANING_DB || path.join(__dirname, '..', '..', 'db', 'cleaning.db'), { readonly: true, fileMustExist: true, timeout: 5000 });
const sched = new Database(process.env.SCHEDULES_DB || path.join(__dirname, '..', '..', 'schedules', 'db', 'schedules.db'), { readonly: true, fileMustExist: true, timeout: 5000 });
const hr = new Database(process.env.HR_DB || path.join(__dirname, '..', '..', 'hr', 'db', 'hr.db'), { readonly: true, fileMustExist: true, timeout: 5000 });   // staff email addresses, for shift reminders
const DEFAULTS = { remind: 0, remind_at: [60], week_start: 1, ot_hours: 40, period_type: 'biweekly', period_anchor: '2026-12-21', period_set: 0, grace: 7, round: 15, tip_pct: 4, groom_pct: 3, phones: 1, lat: 47.493758, lng: -111.224899, radius: 150, place_set: 0 };
function settings() {
  const s = { ...DEFAULTS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) s[r.key] = JSON.parse(r.value);
  return s;
}
const set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
module.exports = { db, users, sched, hr, settings, set };
