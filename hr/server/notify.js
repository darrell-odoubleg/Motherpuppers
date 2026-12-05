// Emails new time-off requests to NOTIFY_TO (Tammie). Same delivery as the bio form:
// straight to motherpuppers.net's Microsoft 365 MX over IPv6, no mailbox login, so
// hr.motherpuppers.net needs an SPF TXT record listing this server's IPv6 address.
const nodemailer = require('nodemailer');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

async function notifyTimeOff(r) {
  const { NOTIFY_TO, NOTIFY_FROM, SMTP_HOST, SMTP_PORT, PUBLIC_URL } = process.env;
  if (!NOTIFY_TO || !SMTP_HOST) throw new Error('Email is not set up (NOTIFY_TO / SMTP_HOST)');
  const when = r.start_date === r.end_date ? fmt(r.start_date) + (r.hours ? ` (${r.hours} hours)` : '') : `${fmt(r.start_date)} – ${fmt(r.end_date)}`;
  const link = `${PUBLIC_URL || 'https://hr.motherpuppers.net'}/#timeoff-admin`;
  const text = [
    `${r.name} asked for time off.`, '',
    `Type: ${r.kind}`, `When: ${when}`, r.reason ? `Note: ${r.reason}` : null, '',
    `Approve or deny: ${link}`,
  ].filter((x) => x !== null).join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">Time-off request: ${esc(r.name)}</h2>
<p style="margin:0"><b>Type:</b> ${esc(r.kind)}<br><b>When:</b> ${esc(when)}</p>
${r.reason ? `<p style="white-space:pre-wrap"><b>Note:</b> ${esc(r.reason)}</p>` : ''}
<p><a href="${esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Approve or deny</a></p>
</div>`;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT) || 25, secure: false, name: 'hr.motherpuppers.net',
    connectionTimeout: 20000, disableFileAccess: true, disableUrlAccess: true,
  });
  await transport.sendMail({
    from: { name: 'Mother Puppers HR', address: NOTIFY_FROM },
    to: NOTIFY_TO,
    subject: `Time off: ${r.name}, ${when}`,
    text, html,
  });
}

module.exports = { notifyTimeOff };
