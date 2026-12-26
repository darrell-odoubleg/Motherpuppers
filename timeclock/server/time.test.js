const test = require('node:test'), a = require('node:assert'), t = require('./time');
const S = { week_start: 1, ot_hours: 40, period_type: 'biweekly', period_anchor: '2026-12-21' };
const sh = (id, d, i, o, d2) => ({ id, in_at: t.toMs(d, i), out_at: t.toMs(d2 || d, o) });
test('mountain time, both sides of daylight saving', () => {
  a.equal(new Date(t.toMs('2026-12-22', '08:00')).toISOString(), '2026-12-22T15:00:00.000Z');
  a.equal(new Date(t.toMs('2026-07-01', '08:00')).toISOString(), '2026-07-01T14:00:00.000Z');
  for (const d of ['2026-03-08', '2026-11-01']) for (const h of ['00:00', '03:00', '12:00', '23:59']) a.deepEqual(t.parts(t.toMs(d, h)), { date: d, time: h });
});
test('overnight shifts over a clock change count real hours', () => {
  a.deepEqual(t.segments(t.toMs('2026-03-07', '22:00'), t.toMs('2026-03-08', '06:00')), [{ date: '2026-03-07', min: 120 }, { date: '2026-03-08', min: 300 }]);
  a.deepEqual(t.segments(t.toMs('2026-10-31', '22:00'), t.toMs('2026-11-01', '06:00')), [{ date: '2026-10-31', min: 120 }, { date: '2026-11-01', min: 420 }]);
});
test('seconds never change the hours', () => a.deepEqual(t.segments(t.toMs('2026-12-22', '08:00') + 59000, t.toMs('2026-12-22', '09:00') + 1000), [{ date: '2026-12-22', min: 60 }]));
test('rounding to the nearest 15 minutes', () => {
  const r = (h) => t.parts(t.payTime(t.toMs('2026-12-22', h) + 59000, 15)).time;
  for (const [a1, b] of [['07:52', '07:45'], ['07:53', '08:00'], ['08:00', '08:00'], ['08:07', '08:00'], ['08:08', '08:15'], ['23:55', '00:00']]) a.equal(r(a1), b, a1);
  const day = [sh(1, '2026-12-22', '07:58', '16:36')];
  a.equal(t.tally(day, '2026-12-21', '2027-01-03', { ...S, round: 15 }).reg, 510); a.equal(t.tally(day, '2026-12-21', '2027-01-03', S).reg, 518);
  a.equal(t.tally([sh(1, '2026-12-22', '08:01', '08:05')], '2026-12-21', '2027-01-03', { ...S, round: 15 }).reg, 0);
});
test('pay periods', () => {
  a.deepEqual(t.periodFor('2027-01-03', S), { from: '2026-12-21', to: '2027-01-03' });
  a.deepEqual(t.periodFor('2026-12-20', S), { from: '2026-12-07', to: '2026-12-20' });
  a.deepEqual(t.periodFor('2026-12-31', { period_type: 'semimonthly' }), { from: '2026-12-16', to: '2026-12-31' });
  a.deepEqual(t.periodFor('2028-02-03', { period_type: 'monthly' }), { from: '2028-02-01', to: '2028-02-29' });
  a.deepEqual(t.periodFor('2026-12-30', { ...S, period_type: 'weekly' }), { from: '2026-12-28', to: '2027-01-03' });
});
test('overtime over 40 in the week', () => {
  const w = ['21', '22', '23', '24', '25'].map((d, i) => sh(i, `2026-12-${d}`, '08:00', '17:00'));
  const r = t.tally(w, '2026-12-21', '2027-01-03', S);
  a.equal(r.reg, 2400); a.equal(r.ot, 300); a.equal(r.rows[4].reg, 240); a.equal(r.rows[4].ot, 300);
});
test('40 + 40 across two weeks is no overtime', () => {
  const w = ['21', '22', '23', '24', '28', '29', '30', '31'].map((d, i) => sh(i, `2026-12-${d}`, '08:00', '18:00'));
  a.equal(t.tally(w, '2026-12-21', '2027-01-03', S).ot, 0);
});
test('a week that began before the pay period still counts toward 40', () => {
  const w = ['28', '29', '30', '31'].map((d, i) => sh(i, `2026-12-${d}`, '08:00', '18:00')).concat(sh(9, '2027-01-01', '08:00', '13:00'));
  const r = t.tally(w, '2027-01-01', '2027-01-15', S);
  a.equal(r.reg, 0); a.equal(r.ot, 300);
});
test('distance', () => a.ok(Math.abs(t.meters(47.49, -111.23, 47.50, -111.23) - 1112) < 3));

test('split days: each clock-in goes to the block it fits', () => {
  const D = '2026-12-25', b = (i, o) => ({ start: t.toMs(D, i), end: t.toMs(D, o) }), s = (id, i, o, open) => ({ id, in_at: t.toMs(D, i), end: t.toMs(D, o), open });
  const ids = (blocks, shifts) => t.match(blocks, shifts).map((l) => l.map((x) => x.id)), split = [b('13:00', '17:00'), b('19:00', '21:00')];
  a.deepEqual(ids(split, [s(1, '12:54', '16:57'), s(2, '18:54', '20:59')]), [[1], [2]]);   // was "366 min early"
  a.deepEqual(ids(split, [s(1, '12:54', '16:57')]), [[1], []]);   // evening missed
  a.deepEqual(ids(split, [s(2, '18:54', '20:59')]), [[], [2]]);   // afternoon missed
  a.deepEqual(ids(split, [s(1, '12:54', '20:59')]), [[1], [1]]);   // worked straight through
  a.deepEqual(ids(split, [s(1, '12:54', '19:20'), s(2, '19:30', '21:00')]), [[1], [2]]);   // stayed late, came back
  a.deepEqual(ids(split, [s(1, '12:54', '19:05', true)]), [[1], [1]]);   // still here from the afternoon
  a.deepEqual(ids(split, [s(1, '12:40', '12:41', true)]), [[1], []]);   // just clocked in early
  a.deepEqual(ids([b('13:00', '17:00')], [s(1, '09:00', '09:30'), s(2, '17:30', '18:00')]), [[]]);   // neither is this shift
  a.deepEqual(t.match([], [s(1, '09:00', '10:00')]), []);
});
