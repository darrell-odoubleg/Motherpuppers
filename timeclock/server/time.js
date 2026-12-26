// Dates, pay periods and hours. Times are stored as UTC milliseconds; days are Mountain days.
const TZ = process.env.TZ_NAME || 'America/Denver';
const F = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const MIN = 60000;
function parts(ms) {
  const p = {};
  for (const x of F.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
// Mountain date + time -> ms, right on both sides of a daylight-saving change.
function toMs(date, time) {
  const want = Date.parse(`${date}T${time}:00Z`);
  let ms = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(ms), diff = want - Date.parse(`${p.date}T${p.time}:00Z`);
    if (!diff) break;
    ms += diff;
  }
  return ms;
}
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dow = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();   // 0 = Sunday
const weekOf = (date, start) => addDays(date, -((dow(date) - start + 7) % 7));
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const floorMin = (ms) => Math.floor(ms / MIN) * MIN;

// The time a punch counts as for pay: seconds dropped, then to the nearest `step` minutes
// (15: 7 minutes past goes back, 8 minutes past goes forward). 0 = the exact minute.
const payTime = (ms, step) => (step ? Math.round(floorMin(ms) / (step * MIN)) * step * MIN : floorMin(ms));

function periodFor(date, s) {
  if (s.period_type === 'monthly' || s.period_type === 'semimonthly') {
    const ym = date.slice(0, 7), last = addDays(`${addDays(`${ym}-28`, 4).slice(0, 7)}-01`, -1);
    if (s.period_type === 'monthly') return { from: `${ym}-01`, to: last };
    return Number(date.slice(8)) <= 15 ? { from: `${ym}-01`, to: `${ym}-15` } : { from: `${ym}-16`, to: last };
  }
  const len = s.period_type === 'weekly' ? 7 : 14;
  const from = addDays(s.period_anchor, Math.floor(daysBetween(s.period_anchor, date) / len) * len);
  return { from, to: addDays(from, len - 1) };
}

// A shift's paid time, cut at midnight into days.
function segments(inAt, outAt, step) {
  const out = [], end = payTime(outAt, step);
  let a = payTime(inAt, step);
  while (a < end) {
    const date = parts(a).date, b = Math.min(end, toMs(addDays(date, 1), '00:00'));
    out.push({ date, min: Math.round((b - a) / MIN) });
    a = b;
  }
  return out;
}

// One person's finished shifts -> regular and overtime minutes inside from..to. Overtime is what
// goes over ot_hours in each work week, counted from the start of that week even when the week
// began before the pay period.
function tally(shifts, from, to, s) {
  const limit = s.ot_hours * 60, week = {}, rows = [];
  let reg = 0, ot = 0;
  for (const sh of [...shifts].sort((a, b) => a.in_at - b.in_at)) {
    const row = { id: sh.id, reg: 0, ot: 0 };
    for (const g of sh.out_at ? segments(sh.in_at, sh.out_at, s.round) : []) {
      const w = weekOf(g.date, s.week_start), before = week[w] || 0;
      const r = Math.max(0, Math.min(g.min, limit - before));
      week[w] = before + g.min;
      if (g.date >= from && g.date <= to) { row.reg += r; row.ot += g.min - r; }
    }
    reg += row.reg; ot += row.ot;
    rows.push(row);
  }
  return { reg, ot, rows };
}

// Which clocked time belongs to which scheduled block, for one person's day. A clock-in goes to the
// block it fits best, so the afternoon of a split day is not also taken for an early start to the
// evening. Someone who works straight through belongs to every block they were there for. Time that
// touches no block counts toward the next one if it ended less than 3 hours before it.
// blocks: [{ start, end }]; shifts: [{ in_at, end, open }] -> for each block, its shifts.
function match(blocks, shifts) {
  const out = blocks.map(() => []);
  for (const s of shifts) {
    const over = blocks.map((b) => Math.min(b.end, s.end) - Math.max(b.start, s.in_at)), best = Math.max(...over);
    if (best > 0) blocks.forEach((b, i) => { if (over[i] > 0 && (s.open || over[i] === best || over[i] >= (b.end - b.start) / 2)) out[i].push(s); });
    else { const i = blocks.findIndex((b) => b.start >= s.end && b.start - s.end < 3 * 3600000); if (i >= 0) out[i].push(s); }
  }
  return out;
}
function meters(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180, h = Math.sin((bLat - aLat) * r / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLng - aLng) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
module.exports = { TZ, MIN, parts, isDate, isTime, toMs, addDays, dow, weekOf, periodFor, segments, tally, floorMin, payTime, match, meters };
