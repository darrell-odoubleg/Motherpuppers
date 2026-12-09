// Emails Tammie (NOTIFY_TO) when someone signs an MW-4 (2026-12-08). Same delivery as the
// bio form: straight to motherpuppers.net's Microsoft 365 MX, no mailbox login; the SPF TXT
// on hr.motherpuppers.net lists this server's IPv6 address. The email has no form details:
// only who signed and a link; the MW-4 itself (with the SSN) stays in the HR portal.
const nodemailer = require('nodemailer');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const transport = () => {
  const { SMTP_HOST, SMTP_PORT } = process.env;
  return nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT) || 25, secure: false, name: 'hr.motherpuppers.net',
    connectionTimeout: 20000, disableFileAccess: true, disableUrlAccess: true,
  });
};
const ready = () => !!(process.env.NOTIFY_TO && process.env.NOTIFY_FROM && process.env.SMTP_HOST);

async function notifyMw4({ name, userId, signedAt, tz, replaced }) {
  if (!ready()) throw new Error('Email is not set up (NOTIFY_TO / NOTIFY_FROM / SMTP_HOST)');
  const when = new Date(signedAt).toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const link = `${process.env.PUBLIC_URL || 'https://hr.motherpuppers.net'}/#staff/${userId}`;
  const what = replaced ? 'signed a new Montana MW-4 (it replaces their last one)' : 'signed their Montana MW-4';
  const text = [`${name} ${what} on ${when}.`, '', `Open it in the HR portal: ${link}`, '', 'For privacy the form itself is not attached.'].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">MW-4 signed: ${esc(name)}</h2>
<p style="margin:0">${esc(name)} ${esc(what)} on ${esc(when)}.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open in the HR portal</a></p>
<p style="color:#777;font-size:13px">For privacy the form itself is not attached.</p>
</div>`;
  await transport().sendMail({
    from: { name: 'Mother Puppers HR', address: process.env.NOTIFY_FROM },
    to: process.env.NOTIFY_TO,
    subject: `MW-4 signed: ${name}`,
    text, html,
  });
}

module.exports = { notifyMw4, ready, transport };
