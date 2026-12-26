const test = require('node:test'), a = require('node:assert'), Database = require('better-sqlite3'), T = require('./time');
const make = require('./reminders');
const at = (t) => T.toMs('2026-12-28', t);
function setup(send, over = {}) {
  const db = new Database(':memory:'), hr = new Database(':memory:');
  hr.exec("CREATE TABLE profiles (user_id INTEGER, email TEXT); INSERT INTO profiles VALUES (1, 'a@example.com'), (2, 'b@example.com'), (3, '')");
  const people = [1, 2, 3].map((id) => ({ id, name: `P${id}`, active: true })), shift = { start: at('06:00'), end: at('10:00') }, st = { remind: 1 };
  const o = { st, open: {}, plan: new Map([[1, [shift, { start: at('19:00'), end: at('21:00') }]], [2, [shift]], [3, [shift]]]) };
  const r = make({ db, hr, T, settings: () => st, everyone: () => people, person: (i) => people.find((p) => p.id === i), scheduled: (d) => (d === '2026-12-28' ? o.plan : new Map()), openShift: (i) => o.open[i], history: () => {} }, send);
  return Object.assign(o, { r, db, ...over });
}
test('one email an hour before, once, only when switched on', async () => {
  const got = [], s = setup({ email: async (to, n, x) => got.push([to, x.start]) });
  s.st.remind = 0; await s.r.tick(at('05:30')); a.equal(got.length, 0);
  s.st.remind = 1; await s.r.tick(at('04:59')); a.equal(got.length, 0);
  await s.r.tick(at('05:00')); await s.r.tick(at('05:01'));
  a.deepEqual(got, [['a@example.com', at('06:00')], ['b@example.com', at('06:00')]]);
  await s.r.tick(at('18:00')); a.equal(got.length, 3);
});
test('not after the start, not when clocked in, not when turned off', async () => {
  const got = [], s = setup({ email: async (to) => got.push(to) });
  await s.r.tick(at('06:00')); a.equal(got.length, 0);
  s.open[1] = { in_at: at('04:50') }; s.r.save(2, { email_on: false }, 2);
  await s.r.tick(at('05:10')); a.equal(got.length, 0);
});
test('a failure is tried three times; a timeout is not tried again', async () => {
  let n = 0; const s = setup({ email: async (to) => { n++; throw Object.assign(new Error('no'), { name: to[0] === 'a' ? 'Error' : 'TimeoutError' }); } });
  for (let i = 0; i < 6; i++) await s.r.tick(at(`05:0${i}`));
  a.equal(n, 4);
});
test('texts need a number, a yes and Twilio; STOP turns them off', async () => {
  const got = [], s = setup({ email: async () => {}, text: async (to, b) => { got.push([to, b]); throw Object.assign(new Error('stopped'), { code: 21610 }); } });
  a.throws(() => s.r.save(1, { text_on: true, agree: true }, 1), /cell phone/);
  a.throws(() => s.r.save(1, { text_on: true, phone: '406 555 0123' }, 1), /agree/);
  a.throws(() => s.r.save(1, { text_on: true, phone: '12345', agree: true }, 1), /10-digit/);
  s.r.save(1, { text_on: true, phone: '1 (406) 555-0123', agree: true }, 1);
  a.throws(() => s.r.save(1, { phone: '406 555 0199' }, 1), /agree/);
  await s.r.tick(at('05:00')); a.equal(got.length, 0);
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'AC0', TWILIO_AUTH_TOKEN: 'x', TWILIO_FROM: '+18005550100' });
  await s.r.tick(at('05:02')); await s.r.tick(at('05:03'));
  a.equal(got.length, 1); a.equal(got[0][0], '+14065550123'); a.match(got[0][1], /6:00 AM - 10:00 AM/); a.ok(got[0][1].length <= 160 && /^[\x20-\x7e]+$/.test(got[0][1]));
  a.equal(s.r.mine(1).text_on, false);
});
