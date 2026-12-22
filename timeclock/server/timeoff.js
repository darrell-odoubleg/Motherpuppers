// The phone app's time off (2026-12-22). Requests live in the HR portal, which keeps the rules, emails
// Tammie and emails the answer. This asks HR as the person signed in on the phone, with a sign-in made
// here for that one call (never sent to the phone), and only for their own time off.
const http = require('http');
const mpauth = require('../../shared/mpauth');
const HR = new URL(process.env.HR_URL || 'http://127.0.0.1:5300');
const err = (status, message) => Object.assign(new Error(message), { status });
const KEEP = ['id', 'start_date', 'end_date', 'start_time', 'end_time', 'reason', 'status', 'decision_note', 'decided_by_name'];

function hr(user, ip, method, path, body) {   // user needs id + pass_hash
  let cookie; mpauth.issue({ cookie: (n, v) => { cookie = `${n}=${v}`; } }, user);
  const json = body ? Buffer.from(JSON.stringify(body)) : null;
  return new Promise((resolve, reject) => {
    const lost = (e) => { console.error('time off:', e.message); reject(err(502, 'Time off isn’t answering right now. Try again in a minute.')); };
    const q = http.request({ hostname: HR.hostname, port: HR.port, path: `/api/timeoff${path}`, method, timeout: 15000,
      headers: { cookie, 'x-forwarded-for': ip, ...(json ? { 'content-type': 'application/json', 'content-length': json.length } : {}) } }, (a) => {
      let s = ''; a.setEncoding('utf8'); a.on('data', (c) => { s += c; }); a.on('error', lost);
      a.on('end', () => {
        let r = null; try { r = JSON.parse(s); } catch {}
        if (a.statusCode === 200 && r) return resolve(r);
        // Not 401: that would sign the phone out.
        if (a.statusCode === 401) return reject(err(403, 'Your login isn’t set up for time-off requests. Ask an admin.'));
        if (a.statusCode >= 400 && a.statusCode < 500 && r && r.error) return reject(err(a.statusCode, r.error));
        lost(new Error(`HR answered ${a.statusCode}`));
      });
    });
    q.on('timeout', () => q.destroy(new Error('timed out'))); q.on('error', lost); q.end(json || undefined);
  });
}
const list = async (user, ip) => (await hr(user, ip, 'GET', '')).mine.map((r) => Object.fromEntries(KEEP.map((k) => [k, r[k]])));
module.exports = {
  list,
  ask: (user, ip, b) => hr(user, ip, 'POST', '', { start_date: b.start_date, end_date: b.end_date, part_day: b.part_day === true, start_time: b.start_time, end_time: b.end_time, reason: b.reason }),
  // HR lets an owner cancel anyone's; from the phone it's only ever your own.
  async cancel(user, ip, id) {
    if (!(await list(user, ip)).some((r) => r.id === id)) throw err(404, 'Not found');
    return hr(user, ip, 'POST', `/${id}/cancel`, {});
  },
};
