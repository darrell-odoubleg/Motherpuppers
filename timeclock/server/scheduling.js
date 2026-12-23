// Scheduling tab (2026-12-22): Schedule and who is a groomer, for owners. HR's own Schedule and Work
// schedule tabs are hidden for them (MOVED in hr/public/app.js). Time off is only in HR (Darrell).
// The records stay in the HR portal: this only passes the owners' requests on, as the same signed-in owner.
const http = require('http');
const HR = new URL(process.env.HR_URL || 'http://127.0.0.1:5300');
// Nothing else in HR can be reached from here.
const OK = [
  ['GET', 'schedule'], ['GET', 'admin/schedule'], ['POST', 'admin/schedule/refresh'], ['GET', 'admin/grooming'], ['PUT', 'admin/grooming'],
].map(([m, p]) => [m, new RegExp(`^/${p}$`)]);

function ask(req, path, method = 'GET') {
  const headers = { cookie: req.headers.cookie || '', 'x-forwarded-for': req.ip, 'x-forwarded-proto': req.protocol };
  const json = method !== 'GET' && req.is('application/json') ? Buffer.from(JSON.stringify(req.body || {})) : null;
  if (json) Object.assign(headers, { 'content-type': 'application/json', 'content-length': json.length });
  return new Promise((resolve, reject) => {
    const q = http.request({ hostname: HR.hostname, port: HR.port, path: `/api${path}`, method, headers, timeout: 90000 }, resolve);
    q.on('timeout', () => q.destroy(new Error('timed out'))); q.on('error', reject);
    q.end(json || undefined);
  });
}
const down = (res, e) => { console.error('scheduling:', e.message); if (!res.headersSent) res.status(502).json({ error: 'The HR portal isn’t answering. Try again in a minute.' }); else res.destroy(); };

module.exports = (r, admin) => {
  r.all(/^\/api\/sched(\/.*)$/, admin, async (req, res) => {
    const p = req.params[0];
    if (!OK.some(([m, re]) => m === req.method && re.test(p))) return res.status(404).json({ error: 'Not found' });
    try {
      const i = req.url.indexOf('?'), a = await ask(req, p + (i < 0 ? '' : req.url.slice(i)), req.method);
      res.status(a.statusCode);
      for (const k of ['content-type', 'content-length']) if (a.headers[k]) res.set(k, a.headers[k]);
      a.on('error', () => res.destroy()); a.pipe(res);
    } catch (e) { down(res, e); }
  });
};
