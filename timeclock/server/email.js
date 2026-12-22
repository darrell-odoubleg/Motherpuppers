// Fix request emails (2026-12-22, Darrell: to Tammie). Sent through Mother Puppers' Microsoft 365 as
// portal@, with the HR portal's sender, to NOTIFY_FIXES.
const hr = require('../../hr/server/notify');
const to = () => process.env.NOTIFY_FIXES || '';
const ready = () => !!to() && hr.staffReady();
async function fixAsked({ name, says, wants, reason }) {
  const e = hr.esc, where = 'Sign in at The Pack, tap Timeclock, then Fix requests to approve it or say no.';
  await hr.sendStaff({ to: to(), subject: `Timeclock fix request: ${name}`, html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">Timeclock fix request: ${e(name)}</h2>
<p style="margin:0 0 6px">${says ? `The clock says: ${e(says)}` : 'This shift isn’t on the clock.'}</p>
<p style="margin:0 0 6px"><b>${e(name)} asked for: ${e(wants)}</b></p>
<p style="margin:0 0 12px">Reason: “${e(reason)}”</p>
<p style="margin:0">${e(where)}</p>
<p>${hr.packBtn()}</p></div>` });
}
module.exports = { ready, fixAsked };
