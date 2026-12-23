// Scheduling tabs (2026-12-22). The owners' only place for Schedule and Work schedule: HR's own tabs are
// hidden for them (MOVED in hr/public/app.js); Time off is in both. The records stay in the HR portal: this only passes the owners' requests on to HR, as the same signed-in owner, so both
// places show one set of records and HR sends the same emails. To remove: delete this file and
// public/scheduling.js, and the lines marked "scheduling" in index.js, index.html, app.js and app.css.
const http = require('http');
const HR = new URL(process.env.HR_URL || 'http://127.0.0.1:5300');
const ID = '\\d{1,9}';
// Nothing else in HR can be reached from here.
const OK = [
  ['GET', 'schedule'], ['GET', 'admin/schedule'], ['POST', 'admin/schedule/refresh'], ['GET', 'admin/grooming'], ['PUT', 'admin/grooming'],
  ['GET', 'admin/timeoff'], ['POST', 'admin/timeoff'], ['POST', `admin/timeoff/${ID}/(?:decide|paper|email)`], ['GET', `admin/timeoff/${ID}/paper`], ['DELETE', `admin/timeoff/${ID}/paper`],
  ['POST', `timeoff/${ID}/cancel`],
].map(([m, p]) => [m, new RegExp(`^/${p}$`)]);

function ask(req, path, method = 'GET') {
  const headers = { cookie: req.headers.cookie || '', 'x-forwarded-for': req.ip, 'x-forwarded-proto': req.protocol };
  // JSON was already read by express; a file upload hasn't been, and is streamed straight through.
  const json = method !== 'GET' && req.is('application/json') ? Buffer.from(JSON.stringify(req.body || {})) : null;
  const stream = method !== 'GET' && !json && req.is('multipart/form-data');
  if (json) Object.assign(headers, { 'content-type': 'application/json', 'content-length': json.length });
  if (stream) for (const k of ['content-type', 'content-length', 'transfer-encoding']) if (req.headers[k]) headers[k] = req.headers[k];
  return new Promise((resolve, reject) => {
    const q = http.request({ hostname: HR.hostname, port: HR.port, path: `/api${path}`, method, headers, timeout: 90000 }, resolve);
    q.on('timeout', () => q.destroy(new Error('timed out'))); q.on('error', reject);
    if (stream) { req.pipe(q); req.on('aborted', () => q.destroy()); } else q.end(json || undefined);
  });
}
const down = (res, e) => { console.error('scheduling:', e.message); if (!res.headersSent) res.status(502).json({ error: 'The HR portal isn’t answering. Try again in a minute.' }); else res.destroy(); };

module.exports = (r, admin) => {
  // Names for the paper-request form: only who they are and whether they have an email.
  r.get('/api/sched/people', admin, async (req, res) => {
    try {
      const a = await ask(req, '/admin/staff'); let s = ''; a.setEncoding('utf8'); for await (const c of a) s += c;
      if (a.statusCode !== 200) return res.status(a.statusCode).json({ error: 'HR didn’t send the staff list' });
      res.json(JSON.parse(s).filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, email: !!p.email })));
    } catch (e) { down(res, e); }
  });
  r.all(/^\/api\/sched(\/.*)$/, admin, async (req, res) => {
    const p = req.params[0];
    if (!OK.some(([m, re]) => m === req.method && re.test(p))) return res.status(404).json({ error: 'Not found' });
    try {
      const i = req.url.indexOf('?'), a = await ask(req, p + (i < 0 ? '' : req.url.slice(i)), req.method);
      res.status(a.statusCode);
      for (const k of ['content-type', 'content-length', 'content-disposition', 'content-security-policy']) if (a.headers[k]) res.set(k, a.headers[k]);
      a.on('error', () => res.destroy()); a.pipe(res);
    } catch (e) { down(res, e); }
  });
};
