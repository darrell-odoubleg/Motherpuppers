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

// Someone filled out the exit feedback form (2026-12-15): tell Tammie, no answers in the email.
async function notifyExit({ name, userId, at, tz }) {
  if (!ready()) throw new Error('Email is not set up (NOTIFY_TO / NOTIFY_FROM / SMTP_HOST)');
  const when = new Date(at).toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const link = `${process.env.PUBLIC_URL || 'https://hr.motherpuppers.net'}/#staff/${userId}`;
  const text = [`${name} filled out their exit feedback form on ${when}.`, '', `Read it in the HR portal: ${link}`].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">Exit feedback: ${esc(name)}</h2>
<p style="margin:0">${esc(name)} filled out their exit feedback form on ${esc(when)}.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Read it in the HR portal</a></p>
</div>`;
  await transport().sendMail({ from: { name: 'Mother Puppers HR', address: process.env.NOTIFY_FROM }, to: process.env.NOTIFY_TO, subject: `Exit feedback: ${name}`, text, html });
}

// Same email when someone signs Section 1 of their I-9 (2026-12-09): an owner has to do Section 2.
async function notifyI9({ name, userId, signedAt, tz, replaced }) {
  if (!ready()) throw new Error('Email is not set up (NOTIFY_TO / NOTIFY_FROM / SMTP_HOST)');
  const when = new Date(signedAt).toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const link = `${process.env.PUBLIC_URL || 'https://hr.motherpuppers.net'}/#i9`;
  const what = replaced ? 'signed a corrected Section 1 of their Form I-9' : 'signed Section 1 of their Form I-9';
  const todo = 'Section 2 is next: look at the original documents they choose to show you, in person, and fill in Section 2 in the HR portal within 3 business days of their first day of work.';
  const text = [`${name} ${what} on ${when}.`, '', todo, '', `Open the I-9 tab: ${link}`, '', 'For privacy the form itself is not attached.'].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">I-9 Section 1 signed: ${esc(name)}</h2>
<p style="margin:0 0 8px">${esc(name)} ${esc(what)} on ${esc(when)}.</p>
<p style="margin:0">${esc(todo)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open the I-9 tab</a></p>
<p style="color:#777;font-size:13px">For privacy the form itself is not attached.</p>
</div>`;
  await transport().sendMail({
    from: { name: 'Mother Puppers HR', address: process.env.NOTIFY_FROM },
    to: process.env.NOTIFY_TO,
    subject: `I-9 Section 2 needed: ${name}`,
    text, html,
  });
}

// ---- emails to staff (2026-12-08): "you have documents to sign" ----
// Staff addresses are mostly Gmail/Yahoo, which the direct-to-MX route above can't reach,
// so these go out through Mother Puppers' Microsoft 365 with Microsoft Graph: an app
// registration in the motherpuppers.net tenant with the Mail.Send application permission
// (MP_GRAPH_TENANT_ID, MP_GRAPH_CLIENT_ID, MP_GRAPH_CLIENT_SECRET) sending as MP_MAIL_FROM.
const staffReady = () => !!(process.env.MP_GRAPH_TENANT_ID && process.env.MP_GRAPH_CLIENT_ID && process.env.MP_GRAPH_CLIENT_SECRET && process.env.MP_MAIL_FROM);
let token = null;
async function graphToken() {
  if (token && token.exp > Date.now() + 60000) return token.value;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MP_GRAPH_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.MP_GRAPH_CLIENT_ID, client_secret: process.env.MP_GRAPH_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Microsoft sign-in failed: ${j.error_description ? j.error_description.split('\n')[0] : r.status}`);
  token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return token.value;
}
async function sendStaff({ to, subject, text, html }) {
  if (!staffReady()) throw new Error('Staff email is not set up yet');
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(process.env.MP_MAIL_FROM)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await graphToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { subject, body: { contentType: 'HTML', content: html }, toRecipients: [{ emailAddress: { address: to } }] }, saveToSentItems: true }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`Microsoft 365 refused the email: ${(j.error && j.error.message) || r.status}`); }
  return text;
}

// "Hi Jane, you have 2 things to sign…" with a button to the portal.
async function remindToSign({ to, name, items }) {
  const n = items.length;
  const link = `${process.env.PUBLIC_URL || 'https://hr.motherpuppers.net'}/#${items.every((t) => /to fill out\)$/.test(t)) ? 'exit' : 'policies'}`;
  const subject = n === 1 ? (/to fill out\)$/.test(items[0]) ? `Please fill out: ${items[0].replace(/ \(to fill out\)$/, '')}` : `Please sign: ${items[0]}`) : `You have ${n} documents to sign`;
  const what = items.every((t) => /to fill out\)$/.test(t)) ? 'to fill out' : 'to read and sign';
  const text = [`Hi ${name},`, '', `You have ${n === 1 ? 'a document' : `${n} documents`} ${what} in the Mother Puppers HR portal:`, ...items.map((t) => `  • ${t}`), '',
    `Sign in here: ${link}`, '(Use your usual Mother Puppers login, or the HR tab in the Mother Puppers app.)', '', 'Thank you!', 'Mother Puppers'].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">Hi ${esc(name)} 🐾</h2>
<p style="margin:0 0 6px">You have ${n === 1 ? 'a document' : `${n} documents`} ${what} in the Mother Puppers HR portal:</p>
<ul style="margin:0 0 14px;padding-left:22px">${items.map((t) => `<li><b>${esc(t)}</b></li>`).join('')}</ul>
<p><a href="${esc(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Open the HR portal</a></p>
<p style="color:#777;font-size:13px">Sign in with your usual Mother Puppers login, or use the HR tab in the Mother Puppers app.</p>
</div>`;
  await sendStaff({ to, subject, text, html });
}

// Time off (2026-12-15): a plain email to the owners (NOTIFY_TO) by the direct-MX route above.
async function sendAdmin({ subject, text, html }) {
  if (!ready()) throw new Error('Email is not set up (NOTIFY_TO / NOTIFY_FROM / SMTP_HOST)');
  await transport().sendMail({ from: { name: 'Mother Puppers HR', address: process.env.NOTIFY_FROM }, to: process.env.NOTIFY_TO, subject, text, html });
}

module.exports = { notifyMw4, notifyI9, notifyExit, ready, transport, staffReady, remindToSign, sendStaff, sendAdmin, esc };
