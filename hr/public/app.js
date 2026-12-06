// Mother Puppers HR portal (single page, tabs by #hash).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null;

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { showLogin(data.no_access ? data.error : ''); throw new Error('Not signed in'); }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
const send = (method, path, body) => api(path, body instanceof FormData
  ? { method, body }
  : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), 2800);
}
const fail = (err) => { if (err.message !== 'Not signed in') toast(err.message); };

// ---- dates ----
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const d8 = (s) => new Date(`${s}T12:00:00Z`);
const fmtD = (s, year = true) => { if (!s) return ''; const d = d8(s); return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}${year ? ', ' + d.getUTCFullYear() : ''}`; };
// "06:00" → "6 AM", "19:30" → "7:30 PM"
const fmtT = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const shiftHours = (e) => (e.kind === 'shift' && e.start_time && e.end_time && e.start_date === e.end_date ? Math.max(0, mins(e.end_time) - mins(e.start_time)) / 60 : 0);
const hrs = (n) => `${Math.round(n * 100) / 100} hr${n === 1 ? '' : 's'}`;
const mondayOf = (d) => addDays(d, -((d8(d).getUTCDay() + 6) % 7));
const fmtTs = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const addDays = (s, n) => new Date(d8(s).getTime() + n * 86400000).toISOString().slice(0, 10);
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---- dialog helper: dialog({ title, html, ok, onOk(form) }) ----
function dialog({ title, html, ok = 'Save', okClass = 'primary', onOk, cancel = 'Cancel' }) {
  const d = $('dlg'), f = $('dlgForm');
  if (d.open) d.close();   // one dialog opening another (e.g. Who signed → Sign)
  f.innerHTML = `<h2>${esc(title)}</h2>${html}<div class="err" id="dlgErr"></div>
    <div class="row end">${cancel ? `<button class="btn" value="cancel" formnovalidate>${esc(cancel)}</button>` : ''}${ok ? `<button class="btn ${okClass}" value="ok" id="dlgOk">${esc(ok)}</button>` : ''}</div>`;
  f.onsubmit = async (e) => {
    if (e.submitter && e.submitter.value === 'cancel') return;
    e.preventDefault();
    if (!onOk) return d.close();
    $('dlgErr').textContent = '';
    const b = $('dlgOk'); b.disabled = true;
    try { if ((await onOk(f)) !== false) d.close(); } catch (err) { if (err.message !== 'Not signed in') $('dlgErr').textContent = err.message; else d.close(); } finally { b.disabled = false; }
  };
  d.showModal();
  return f;
}
const val = (f, name) => (f.elements[name] ? f.elements[name].value : '');

// ---- sign-in ----
function showLogin(msg) {
  me = null;
  // Inside the staff app: back to its one sign-in screen.
  if (window.top !== window) window.parent.postMessage('mp-signed-out', 'https://app.motherpuppers.net');
  if ($('dlg').open) $('dlg').close();
  if (msg) $('loginErr').textContent = msg;
  if (!$('login').classList.contains('hidden')) return;
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
  $('loginErr').textContent = msg || '';
  $('loginForm').reset();
  $('view').innerHTML = '';
}

async function start() {
  try { me = await api('/api/me'); } catch { return; }
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('meName').textContent = me.name;
  document.body.classList.toggle('admin', me.is_admin);
  route();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    await send('POST', '/api/login', { username: $('u').value, password: $('p').value });
    $('loginForm').reset();
    await start();
  } catch (err) {
    $('loginErr').textContent = err.message === 'Not signed in' ? 'Wrong username or password' : err.message;
  }
});
$('logout').addEventListener('click', async () => {
  try { await send('POST', '/api/logout'); } catch {}
  showLogin('');
});

// ---- routing ----
const VIEWS = {};
async function route() {
  if (!me) return;
  let [tab, arg] = (location.hash.slice(1) || 'home').split('/');
  if (!VIEWS[tab] || (VIEWS[tab].admin && !me.is_admin)) tab = 'home';
  for (const a of document.querySelectorAll('#tabs a')) a.classList.toggle('on', a.dataset.tab === tab);
  const v = $('view');
  try {
    await VIEWS[tab].render(v, arg);
  } catch (err) { if (err.message !== 'Not signed in') v.innerHTML = `<div class="card"><p class="err">${esc(err.message)}</p></div>`; }
  updateBadges();
}
window.addEventListener('hashchange', route);
const reload = () => route();

async function updateBadges() {
  try {
    const docs = await api('/api/documents');
    const n = docs.filter((d) => d.requires_ack && !(d.my_ack && d.my_ack.current)).length;
    $('signBadge').textContent = n; $('signBadge').classList.toggle('hidden', !n);
  } catch {}
}

// ================= Home =================
VIEWS.home = { async render(v) {
  const h = await api('/api/home');
  const alerts = [];
  if (h.profile_missing) alerts.push(`<div class="alert">Please add your phone number and an emergency contact on <a href="#myinfo">My info</a>.</div>`);
  for (const d of h.to_sign) alerts.push(`<div class="alert warn">Please read and sign <a href="#policies">${esc(d.title)}</a>.</div>`);
  for (const f of h.my_expiring) alerts.push(`<div class="alert warn">Your <b>${esc(f.title)}</b> ${f.expires < me.today ? 'expired' : 'expires'} ${fmtD(f.expires)}. Upload the new one on <a href="#myinfo">My info</a>.</div>`);
  if (h.admin) {
    for (const a of h.admin.countersign) alerts.push(`<div class="alert warn">${a.mine ? `Your <b>${esc(a.title)}</b> is waiting for the other owner to sign for Mother Puppers.`
      : `<b>${esc(a.name)}</b> signed <b>${esc(a.title)}</b> — it needs a Mother Puppers signature. <button class="btn sm primary" data-csign="${a.doc_id}:${a.user_id}">Sign</button>`}</div>`);
    for (const d of h.admin.unsigned) alerts.push(`<div class="alert">Not signed yet: <a href="#policies">${esc(d.title)}</a> — ${esc(d.missing.join(', '))}</div>`);
    for (const f of h.admin.expiring) alerts.push(`<div class="alert warn"><a href="#staff/${f.user_id}">${esc(f.name)}</a>: ${esc(f.title)} ${f.expires < me.today ? 'expired' : 'expires'} ${fmtD(f.expires)}</div>`);
  }
  v.innerHTML = `
    <h2>Hi ${esc(me.name)} 🐾</h2>
    ${alerts.join('') || ''}
    <div class="grid">
      <div class="card">
        <div class="row"><h2>Announcements</h2><span class="spacer"></span>${me.is_admin ? '<button class="btn small" id="newAnn">+ New</button>' : ''}</div>
        ${h.announcements.length ? `<ul class="list">${h.announcements.map((a) => `
          <li class="ann"><h3>${a.pinned ? '<span class="pin" title="Pinned">📌</span> ' : ''}${esc(a.title)}</h3>
            <div class="meta">${esc(a.author)} · ${fmtTs(a.created_at)}${a.updated_at ? ' (edited)' : ''}
            ${me.is_admin ? ` · <a href="#" data-edit="${a.id}">Edit</a>` : ''}</div>
            <div class="body">${esc(a.body)}</div></li>`).join('')}</ul>` : '<p class="empty">Nothing posted yet.</p>'}
      </div>
      <div class="card">
        <div class="row"><h2>My shifts</h2><span class="spacer"></span><a class="btn small" href="#schedule">Full schedule</a></div>
        <p class="help" style="margin-top:-6px">Next 2 weeks, from PawPartner</p>
        ${scheduleList(h.my_shifts, { empty: 'No shifts in PawPartner for the next 2 weeks.', weeks: false })}
      </div>
    </div>`;
  if (me.is_admin) {
    $('newAnn').onclick = () => editAnnouncement(null);
    wireCountersign(v, (b) => { const a = h.admin.countersign.find((x) => `${x.doc_id}:${x.user_id}` === b.dataset.csign); return { docId: a.doc_id, userId: a.user_id, title: a.title, name: a.name }; });
    for (const a of v.querySelectorAll('[data-edit]')) a.onclick = (e) => { e.preventDefault(); editAnnouncement(h.announcements.find((x) => x.id === Number(a.dataset.edit))); };
  }
} };

function editAnnouncement(a) {
  const f = dialog({
    title: a ? 'Edit announcement' : 'New announcement',
    html: `<div class="f"><label>Title</label><input type="text" name="title" maxlength="150" required value="${esc(a ? a.title : '')}">
      <label>Message</label><textarea name="body" maxlength="5000" required>${esc(a ? a.body : '')}</textarea>
      <label class="check"><input type="checkbox" name="pinned" ${a && a.pinned ? 'checked' : ''}> Pin to the top</label>
      ${a ? '<p><button type="button" class="btn small danger" id="annDel">Delete this announcement</button></p>' : ''}</div>`,
    ok: a ? 'Save' : 'Post',
    async onOk(form) {
      const body = { title: val(form, 'title'), body: val(form, 'body'), pinned: form.elements.pinned.checked };
      await send(a ? 'PUT' : 'POST', a ? `/api/admin/announcements/${a.id}` : '/api/admin/announcements', body);
      toast(a ? 'Saved' : 'Posted'); reload();
    },
  });
  f.classList.add('f');
  if (a) $('annDel').onclick = async () => {
    if (!confirm('Delete this announcement?')) return;
    try { await send('DELETE', `/api/admin/announcements/${a.id}`); $('dlg').close(); toast('Deleted'); reload(); } catch (err) { fail(err); }
  };
}

// ================= Schedule (from PawPartner) =================
// A list of shifts and unavailable times, grouped by week with each week's hours.
function scheduleList(events, { empty = 'Nothing scheduled.', weeks = true, notes = true } = {}) {
  if (!events.length) return `<p class="empty">${esc(empty)}</p>`;
  const groups = new Map();
  for (const e of events) { const k = weeks ? mondayOf(e.start_date) : 'all'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  return [...groups].map(([wk, list]) => {
    const total = list.reduce((n, e) => n + shiftHours(e), 0);
    return `${weeks ? `<h3 class="wk">Week of ${fmtD(wk, false)}${total ? ` <span class="meta">· ${hrs(total)}</span>` : ''}</h3>` : ''}
    <ul class="list sched">${list.map((e) => `<li class="${e.kind}${e.end_date < me.today ? ' past' : ''}${e.start_date <= me.today && e.end_date >= me.today ? ' now' : ''}">
      <span class="sd">${fmtD(e.start_date, false)}${e.end_date !== e.start_date ? ` – ${fmtD(e.end_date, false)}` : ''}</span>
      <span class="st">${e.start_time ? `${fmtT(e.start_time)} – ${fmtT(e.end_time)}` : 'All day'}</span>
      <span class="sj">${e.kind === 'shift' ? `${esc(e.job || 'Shift')}${shiftHours(e) ? ` <span class="meta">(${hrs(shiftHours(e))})</span>` : ''}` : '<b>Unavailable</b>'}${notes && e.note ? `<div class="meta">${esc(e.note)}</div>` : ''}</span>
    </li>`).join('')}</ul>`;
  }).join('');
}
const syncLine = (s) => `<span class="meta">${s.synced_at ? `From PawPartner · updated ${fmtTs(s.synced_at)}` : 'Not loaded from PawPartner yet'}${s.error ? ` · <span class="unsigned">last try failed: ${esc(s.error)}</span>` : ''}</span>`;

let schedWeek = null, schedMode = null;
VIEWS.schedule = { async render(v) {
  if (!schedMode) schedMode = me.is_admin ? 'everyone' : 'mine';
  const toggle = me.is_admin ? `<select id="schedMode" style="width:auto"><option value="everyone" ${schedMode === 'everyone' ? 'selected' : ''}>Everyone (week)</option><option value="mine" ${schedMode === 'mine' ? 'selected' : ''}>My schedule</option></select>
    <button class="btn small" id="schedRefresh">Refresh from PawPartner</button>` : '';
  if (schedMode === 'mine') {
    const r = await api(`/api/schedule?from=${addDays(me.today, -7)}&to=${addDays(me.today, 84)}`);
    v.innerHTML = `<div class="card"><div class="row"><h2>My schedule</h2><span class="spacer"></span>${toggle}</div>
      ${syncLine(r.sync)}
      ${r.person ? scheduleList(r.events, { empty: 'Nothing in PawPartner for you from last week through the next 12 weeks.' })
        : '<p class="empty">Your login isn’t matched to anyone in PawPartner yet. Let Tammie know.</p>'}
      <p class="help">Shifts are set in PawPartner. Ask Tammie about changes.</p></div>`;
  } else {
    if (!schedWeek) schedWeek = mondayOf(me.today);
    const r = await api(`/api/admin/schedule?from=${schedWeek}&to=${addDays(schedWeek, 6)}`);
    const dayList = [...Array(7)].map((_, i) => addDays(schedWeek, i));
    v.innerHTML = `<div class="card"><div class="row"><button class="btn sm" id="wkPrev">‹</button><h2 style="margin:0">Week of ${fmtD(schedWeek)}</h2><button class="btn sm" id="wkNext">›</button>
      ${schedWeek !== mondayOf(me.today) ? '<button class="btn sm" id="wkToday">This week</button>' : ''}<span class="spacer"></span>${toggle}</div>
      ${syncLine(r.sync)}
      <div class="scroll" style="margin-top:10px"><table class="t week"><tr><th>Staff</th>${dayList.map((d) => `<th class="${d === me.today ? 'today' : ''}">${fmtD(d, false).replace(' ', '<br>')}</th>`).join('')}<th>Hours</th></tr>
      ${r.rows.map((p) => {
        const total = p.events.filter((e) => e.start_date >= schedWeek && e.start_date <= dayList[6]).reduce((n, e) => n + shiftHours(e), 0);
        return `<tr><td>${p.id ? `<a href="#staff/${p.id}"><span class="dot" style="background:${esc(p.color)}"></span>${esc(p.name)}</a>` : `<span class="dot" style="background:${esc(p.color)}"></span>${esc(p.name)} <span class="meta">(no login)</span>`}
          ${p.id && !p.person ? '<div class="meta">not in PawPartner</div>' : ''}</td>
          ${dayList.map((d) => `<td class="${d === me.today ? 'today' : ''}">${p.events.filter((e) => e.start_date <= d && e.end_date >= d).map((e) => e.kind === 'shift'
            ? `<div class="chip" style="border-color:${esc(p.color)}" title="${esc(e.job || '')}">${fmtT(e.start_time)}–${fmtT(e.end_time)}</div>`
            : `<div class="chip off" title="${esc(e.note || '')}">Unavail.${e.start_time && !(e.start_time <= '06:00' && e.end_time >= '21:00') ? `<br>${fmtT(e.start_time)}–${fmtT(e.end_time)}` : ''}</div>`).join('')}</td>`).join('')}
          <td><b>${total ? hrs(total) : ''}</b></td></tr>`;
      }).join('')}</table></div>
      <p class="help">Hover “Unavail.” for the note. Notes are only shown to admins and to that person.</p></div>`;
    $('wkPrev').onclick = () => { schedWeek = addDays(schedWeek, -7); reload(); };
    $('wkNext').onclick = () => { schedWeek = addDays(schedWeek, 7); reload(); };
    if ($('wkToday')) $('wkToday').onclick = () => { schedWeek = mondayOf(me.today); reload(); };
  }
  if (me.is_admin) {
    $('schedMode').onchange = () => { schedMode = $('schedMode').value; reload(); };
    $('schedRefresh').onclick = async () => {
      $('schedRefresh').disabled = true;
      try { const r = await send('POST', '/api/admin/schedule/refresh'); toast(`Updated — ${r.count} entries`); reload(); } catch (err) { fail(err); $('schedRefresh').disabled = false; }
    };
  }
} };

// ================= Policies =================
VIEWS.policies = { async render(v) {
  const docs = await api(`/api/documents${me.is_admin ? '?all=1' : ''}`);
  const groups = {};
  for (const d of docs) (groups[d.category || 'General'] ||= []).push(d);
  v.innerHTML = `
    <div class="row"><h2>Handbook &amp; policies</h2><span class="spacer"></span>${me.is_admin ? '<button class="btn small primary" id="addDoc">+ Add document</button>' : ''}</div>
    ${docs.length ? Object.entries(groups).map(([g, list]) => `<div class="card"><h3 style="margin-top:0">${esc(g)}</h3><ul class="list">${list.map((d) => `
      <li class="doc"><span class="ic">${d.orig_name.toLowerCase().endsWith('.pdf') ? '📄' : '📎'}</span>
        <div class="grow">
          <div><b>${esc(d.title)}</b>${d.archived ? ' <span class="pill">Archived</span>' : ''}</div>
          ${d.description ? `<div class="meta">${esc(d.description)}</div>` : ''}
          <div class="meta">${esc(d.orig_name)} · ${kb(d.size)}${d.version > 1 ? ` · version ${d.version}` : ''}</div>
          ${d.initial_pages || d.admin_sign ? `<div class="tags">${d.initial_pages ? '<span class="pill">Initial every page</span>' : ''}${d.admin_sign ? '<span class="pill">Mother Puppers signs too</span>' : ''}</div>` : ''}
          ${me.is_admin ? `<div class="meta for">For: ${d.assignees ? esc(d.assignees.map((a) => a.name).join(', ')) : 'everyone'}</div>`
            : d.assign_all ? '' : '<div class="meta for">Just for you</div>'}
          ${d.requires_ack && d.for_me ? (d.my_ack && d.my_ack.current
            ? `<div class="signed">✓ You signed this ${fmtTs(d.my_ack.at)}</div>${d.admin_sign ? (d.my_ack.admin_at
              ? `<div class="signed">✓ Signed by Mother Puppers ${fmtTs(d.my_ack.admin_at)}</div>` : '<div class="meta">Waiting for Mother Puppers to sign</div>') : ''}`
            : `<div class="unsigned">${d.my_ack ? 'Updated since you signed — please read and sign again' : 'Please read and sign'}</div>`) : ''}
        </div>
        <div class="row">
          <a class="btn sm" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">Open</a>
          ${d.my_ack ? `<a class="btn sm" href="${signedUrl(d.id, null, d.my_ack.version)}" title="Download your signed copy (PDF)">⬇ My signed copy${d.my_ack.current ? '' : ` (v${d.my_ack.version})`}</a>` : ''}
          ${d.requires_ack && d.for_me && !(d.my_ack && d.my_ack.current) && !d.archived ? `<button class="btn sm primary" data-sign="${d.id}">Sign</button>` : ''}
          ${me.is_admin ? `${d.requires_ack ? `<button class="btn sm" data-who="${d.id}">Who signed</button>` : ''}<button class="btn sm" data-editdoc="${d.id}">Edit</button>` : ''}
        </div></li>`).join('')}</ul></div>`).join('') : `<div class="card"><p class="empty">No documents yet.${me.is_admin ? ' Add the employee handbook and any policies staff should read.' : ''}</p></div>`}`;

  for (const b of v.querySelectorAll('[data-sign]')) b.onclick = () => signDoc(docs.find((d) => d.id === Number(b.dataset.sign)));
  if (me.is_admin) {
    $('addDoc').onclick = () => editDoc(null);
    for (const b of v.querySelectorAll('[data-editdoc]')) b.onclick = () => editDoc(docs.find((d) => d.id === Number(b.dataset.editdoc)));
    for (const b of v.querySelectorAll('[data-who]')) b.onclick = () => whoSigned(Number(b.dataset.who));
  }
} };

// Signed copy PDF: own (user = null) or, for admins, anyone's.
const signedUrl = (docId, userId, version) => `/api/documents/${docId}/signed?dl=1${userId ? `&user=${userId}` : ''}${version ? `&v=${version}` : ''}`;

function signDoc(d) {
  if (d.initial_pages) return initialAndSign(d);
  const isPdf = d.orig_name.toLowerCase().endsWith('.pdf');
  dialog({
    title: `Sign: ${d.title}`,
    html: `${isPdf ? `<iframe class="frame" src="/api/documents/${d.id}/file"></iframe>` : `<p><a class="btn" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">Open the document</a></p>`}
      <p>By typing my name below I confirm that I have read <b>${esc(d.title)}</b>, understand it, and agree to follow it.</p>
      <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" required autocomplete="off"></div>`,
    ok: 'I have read this — sign',
    async onOk(form) {
      await send('POST', `/api/documents/${d.id}/ack`, { typed_name: val(form, 'typed') });
      toast('Signed — thank you. Use “My signed copy” to download it.'); reload();
    },
  });
}

// Initial every page: one page at a time, initials on each, then the full-name signature.
async function initialAndSign(d) {
  let info;
  try { info = await api(`/api/documents/${d.id}/pages`); } catch (err) { return fail(err); }
  const N = info.pages;
  let done = new Map(info.initialed.map((r) => [r.page, r]));
  let n = Math.min(N, [...Array(N).keys()].map((i) => i + 1).find((i) => !done.has(i)) || 1);
  const f = dialog({
    title: `Sign: ${d.title}`,
    html: `<p class="help">Read each page and initial it. When every page is initialed, sign at the bottom.</p>
      <div class="f inl"><label>Your initials</label><input type="text" name="initials" maxlength="6" autocomplete="off" style="width:110px" value="${esc(info.initialed[0] ? info.initialed[0].initials : '')}"></div>
      <div class="pager"><button type="button" class="btn sm" id="pgPrev">‹ Prev</button><b id="pgLabel"></b><button type="button" class="btn sm" id="pgNext">Next ›</button></div>
      <div class="pageview"><img id="pgImg" alt="Page"></div>
      <div class="row pgact"><span id="pgState" class="meta"></span><span class="spacer"></span><button type="button" class="btn primary" id="pgInit">Initial this page</button></div>
      <div class="chips" id="pgChips"></div>
      <div id="pgSign" class="hidden">
        <p>By typing my name below I confirm that I have read <b>${esc(d.title)}</b>, understand it, and agree to it.</p>
        <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" autocomplete="off"></div>
      </div>`,
    ok: 'Sign',
    async onOk(form) {
      if (done.size < N) throw new Error(`Please initial every page first (${done.size} of ${N} done).`);
      if (val(form, 'typed').trim().length < 2) throw new Error('Type your full name to sign');
      await send('POST', `/api/documents/${d.id}/ack`, { typed_name: val(form, 'typed'), initials: val(form, 'initials') });
      toast('Signed — thank you. Use “My signed copy” to download it.'); reload();
    },
  });
  wide(true);
  const show = () => {
    $('pgImg').src = `/api/documents/${d.id}/pages/${n}?v=${info.version}`;
    $('pgLabel').textContent = `Page ${n} of ${N}`;
    $('pgPrev').disabled = n <= 1; $('pgNext').disabled = n >= N;
    const r = done.get(n);
    $('pgState').innerHTML = r ? `<span class="signed">✓ Initialed “${esc(r.initials)}”</span>` : 'Not initialed yet';
    $('pgInit').textContent = r ? 'Initial again' : 'Initial this page';
    $('pgChips').innerHTML = [...Array(N).keys()].map((i) => `<button type="button" class="chipbtn ${done.has(i + 1) ? 'ok' : ''} ${i + 1 === n ? 'on' : ''}" data-pg="${i + 1}">${done.has(i + 1) ? '✓ ' : ''}${i + 1}</button>`).join('');
    for (const b of $('pgChips').querySelectorAll('[data-pg]')) b.onclick = () => { n = Number(b.dataset.pg); show(); };
    $('pgSign').classList.toggle('hidden', done.size < N);
    $('dlgOk').disabled = done.size < N;
  };
  $('pgPrev').onclick = () => { n--; show(); };
  $('pgNext').onclick = () => { n++; show(); };
  $('pgInit').onclick = async () => {
    $('dlgErr').textContent = '';
    const ini = val(f, 'initials').trim();
    if (!ini) { $('dlgErr').textContent = 'Type your initials first'; f.elements.initials.focus(); return; }
    try {
      const r = await send('POST', `/api/documents/${d.id}/initial`, { page: n, initials: ini });
      done = new Map(r.initialed.map((x) => [x.page, x]));
      if ([...done.values()].some((x) => x.initials !== ini.replace(/\s+/g, ''))) $('dlgErr').textContent = 'Some pages have different initials — initial them again so they all match.';
      const next = [...Array(N).keys()].map((i) => i + 1).find((i) => !done.has(i));
      if (next) n = next;
      show();
    } catch (err) { $('dlgErr').textContent = err.message; }
  };
  show();
}
const wide = (on) => $('dlg').classList.toggle('wide', on);
$('dlg').addEventListener('close', () => wide(false));

// The Mother Puppers signature on an employee's signed document.
function countersign({ docId, userId, title, name }) {
  dialog({
    title: `Sign for Mother Puppers`,
    html: `<p><b>${esc(name)}</b> has signed <b>${esc(title)}</b>.</p>
      <p><a class="btn sm" href="/api/documents/${docId}/signed?user=${userId}" target="_blank" rel="noopener">View their signed copy</a></p>
      <p>By typing my name below I sign this document on behalf of Mother Puppers.</p>
      <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" required autocomplete="off"></div>`,
    ok: 'Sign for Mother Puppers',
    async onOk(form) {
      await send('POST', `/api/admin/documents/${docId}/countersign`, { user_id: userId, typed_name: val(form, 'typed') });
      toast('Signed for Mother Puppers'); reload();
    },
  });
}
const wireCountersign = (root, info) => { for (const b of root.querySelectorAll('[data-csign]')) b.onclick = () => countersign(info(b)); };

async function editDoc(d) {
  let people;
  try { people = await api('/api/directory'); } catch (err) { return fail(err); }
  const chosen = new Set(d && d.assignees ? d.assignees.map((a) => a.id) : []);
  const some = !!(d && d.assignees);
  const f = dialog({
    title: d ? 'Edit document' : 'Add document',
    html: `<div class="f">
      <label>Title</label><input type="text" name="title" maxlength="150" required value="${esc(d ? d.title : '')}" placeholder="Employee Handbook">
      <label>Section</label><input type="text" name="category" maxlength="60" value="${esc(d ? d.category || '' : '')}" placeholder="Handbook, Contracts, Policies…" list="cats">
      <datalist id="cats"><option>Handbook</option><option>Policies</option><option>Contracts</option><option>Safety</option><option>Forms</option><option>Training</option></datalist>
      <label>Short description (optional)</label><input type="text" name="description" maxlength="1000" value="${esc(d ? d.description || '' : '')}">
      <label>${d ? 'Replace file (optional — staff will need to sign again)' : 'File'}</label><input type="file" name="file" ${d ? '' : 'required'} accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.jpg,.jpeg,.png">
      <label>Who is this for?</label>
      <div class="row assign">
        <label class="check"><input type="radio" name="assign" value="all" ${some ? '' : 'checked'}> Everyone</label>
        <label class="check"><input type="radio" name="assign" value="some" ${some ? 'checked' : ''}> Only certain employees</label>
      </div>
      <div class="picklist ${some ? '' : 'hidden'}" id="pickList">${people.map((p) => `<label class="check"><input type="checkbox" name="who" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}><span class="dot" style="background:${esc(p.color)}"></span>${esc(p.name)}</label>`).join('')}</div>
      <label class="check"><input type="checkbox" name="requires_ack" ${d && d.requires_ack ? 'checked' : ''}> They must read and sign this</label>
      <label class="check"><input type="checkbox" name="initial_pages" ${d && d.initial_pages ? 'checked' : ''}> They must initial every page</label>
      <label class="check"><input type="checkbox" name="admin_sign" ${d && d.admin_sign ? 'checked' : ''}> Mother Puppers signs too (an admin signs after the employee)</label>
      ${d ? `<label class="check"><input type="checkbox" name="archived" ${d.archived ? 'checked' : ''}> Archived (hidden from staff)</label>` : ''}
      </div>`,
    ok: d ? 'Save' : 'Add',
    async onOk(form) {
      const fd = new FormData();
      for (const k of ['title', 'category', 'description']) fd.append(k, val(form, k));
      fd.append('requires_ack', form.elements.requires_ack.checked ? '1' : '0');
      fd.append('initial_pages', form.elements.initial_pages.checked ? '1' : '0');
      fd.append('admin_sign', form.elements.admin_sign.checked ? '1' : '0');
      const assign = form.querySelector('input[name="assign"]:checked').value;
      fd.append('assign', assign);
      fd.append('assignees', JSON.stringify([...form.querySelectorAll('input[name="who"]:checked')].map((c) => Number(c.value))));
      if (d) fd.append('archived', form.elements.archived.checked ? '1' : '0');
      if (form.elements.file.files[0]) fd.append('file', form.elements.file.files[0]);
      await send(d ? 'PUT' : 'POST', d ? `/api/admin/documents/${d.id}` : '/api/admin/documents', fd);
      toast('Saved'); reload();
    },
  });
  // Initials or an admin signature mean the employee signs too.
  for (const k of ['initial_pages', 'admin_sign']) f.elements[k].addEventListener('change', () => { if (f.elements[k].checked) f.elements.requires_ack.checked = true; });
  f.elements.requires_ack.addEventListener('change', () => { if (!f.elements.requires_ack.checked) { f.elements.initial_pages.checked = false; f.elements.admin_sign.checked = false; } });
  for (const r of f.querySelectorAll('input[name="assign"]')) r.onchange = () => $('pickList').classList.toggle('hidden', r.value === 'all' && r.checked);
}

async function whoSigned(id) {
  try {
    const r = await api(`/api/admin/documents/${id}/acks`);
    dialog({
      title: `${r.title} (v${r.version})`,
      html: `<p class="help">${r.assign_all ? 'For everyone.' : 'For certain employees only.'}${r.initial_pages ? ' Every page initialed.' : ''}</p>
        <div class="scroll"><table class="t"><tr><th>Staff</th><th>Signed</th>${r.admin_sign ? '<th>Mother Puppers</th>' : ''}<th></th></tr>${r.staff.map((s) => {
          const a = s.signed || s.earlier;
          return `<tr><td>${esc(s.name)}${s.assigned ? '' : ' <span class="pill">No longer assigned</span>'}</td><td>${s.signed
          ? `<span class="signed">✓ ${fmtTs(s.signed.at)}</span><div class="meta">as “${esc(s.signed.typed_name)}”${s.signed.initials ? ` · initials “${esc(s.signed.initials)}”` : ''}</div>`
          : `<span class="unsigned">Not yet</span>${s.earlier ? `<div class="meta">signed v${s.earlier.version} ${fmtTs(s.earlier.at)}</div>` : ''}`}</td>
          ${r.admin_sign ? `<td>${!a ? '' : a.admin_at ? `<span class="signed">✓ ${esc(a.admin_name)}</span><div class="meta">${fmtTs(a.admin_at)}</div>`
            : s.id === me.id ? '<span class="meta">The other owner signs yours</span>' : `<button class="btn sm primary" data-csign="${s.id}">Sign</button>`}</td>` : ''}
          <td>${a ? `<a class="btn sm" href="${signedUrl(r.id, s.id, a.version)}">⬇ Signed copy</a>` : ''}</td></tr>`;
        }).join('')}</table></div>`,
      ok: null, cancel: 'Close',
    });
    wide(!!r.admin_sign);
    wireCountersign($('dlgForm'), (b) => ({ docId: r.id, userId: Number(b.dataset.csign), title: r.title, name: r.staff.find((x) => x.id === Number(b.dataset.csign)).name }));
  } catch (err) { fail(err); }
}

// ================= My info =================
const PROFILE_FORM = (p) => `
  <div class="two">
    <div><label>Legal name</label><input type="text" name="legal_name" maxlength="120" value="${esc(p.legal_name)}"></div>
    <div><label>Birthday</label><input type="date" name="birthday" value="${esc(p.birthday)}"></div>
    <div><label>Phone</label><input type="tel" name="phone" maxlength="40" value="${esc(p.phone)}"></div>
    <div><label>Email</label><input type="email" name="email" maxlength="160" value="${esc(p.email)}"></div>
  </div>
  <label>Mailing address</label><textarea name="address" class="short" maxlength="400">${esc(p.address)}</textarea>
  <h3>Emergency contact</h3>
  <div class="two">
    <div><label>Name</label><input type="text" name="emergency_name" maxlength="120" value="${esc(p.emergency_name)}"></div>
    <div><label>Relationship</label><input type="text" name="emergency_relation" maxlength="60" value="${esc(p.emergency_relation)}"></div>
    <div><label>Phone</label><input type="tel" name="emergency_phone" maxlength="40" value="${esc(p.emergency_phone)}"></div>
    <div><label>Shirt size</label><select name="shirt_size">${['', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'].map((s) => `<option ${p.shirt_size === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
  </div>
  <label class="check"><input type="checkbox" name="share_contact" ${p.share_contact !== 0 ? 'checked' : ''}> Show my phone and email in the staff directory</label>`;
const profileBody = (f) => {
  const o = {};
  for (const k of ['legal_name', 'birthday', 'phone', 'email', 'address', 'emergency_name', 'emergency_relation', 'emergency_phone', 'shirt_size']) o[k] = val(f, k);
  o.share_contact = f.elements.share_contact.checked;
  return o;
};
const fileList = (files, { admin = false, canDelete } = {}) => files.length ? `<ul class="list">${files.map((f) => `<li class="doc">
    <span class="ic">📎</span><div class="grow"><b>${esc(f.title)}</b>${admin && !f.staff_visible ? ' <span class="pill">Admin only</span>' : ''}
    <div class="meta">${esc(f.orig_name)} · ${kb(f.size)} · added ${fmtTs(f.created_at)} by ${esc(f.uploaded_by_name)}</div>
    ${f.expires ? `<div class="${f.expires < me.today ? 'unsigned' : f.expires <= addDays(me.today, 30) ? 'unsigned' : 'meta'}">${f.expires < me.today ? 'Expired' : 'Expires'} ${fmtD(f.expires)}</div>` : ''}</div>
    <div class="row"><a class="btn sm" href="/api/files/${f.id}" target="_blank" rel="noopener">Open</a>
    ${canDelete(f) ? `<button class="btn sm danger" data-delfile="${f.id}">Delete</button>` : ''}</div></li>`).join('')}</ul>` : '<p class="empty">No files yet.</p>';
function wireDeletes(v) {
  for (const b of v.querySelectorAll('[data-delfile]')) b.onclick = async () => {
    if (!confirm('Delete this file?')) return;
    try { await send('DELETE', `/api/files/${b.dataset.delfile}`); toast('Deleted'); reload(); } catch (err) { fail(err); }
  };
}
function uploadDialog(url, { admin = false } = {}) {
  dialog({
    title: 'Upload a file',
    html: `<div class="f"><label>What is it?</label><input type="text" name="title" maxlength="150" required placeholder="Pet CPR certificate">
      <label>File</label><input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.heic,.webp,.doc,.docx,.xls,.xlsx,.txt">
      <label>Expires (optional)</label><input type="date" name="expires">
      ${admin ? '<label class="check"><input type="checkbox" name="staff_visible" checked> Staff member can see this file</label>' : ''}</div>`,
    ok: 'Upload',
    async onOk(form) {
      const fd = new FormData();
      fd.append('title', val(form, 'title')); fd.append('expires', val(form, 'expires'));
      if (admin) fd.append('staff_visible', form.elements.staff_visible.checked ? '1' : '0');
      fd.append('file', form.elements.file.files[0]);
      await send('POST', url, fd);
      toast('Uploaded'); reload();
    },
  });
}

VIEWS.myinfo = { async render(v) {
  const [{ profile: p, employment: e }, files] = await Promise.all([api('/api/profile'), api('/api/files')]);
  v.innerHTML = `
    <div class="grid">
      <form class="card f" id="profForm"><h2>My info</h2>${PROFILE_FORM(p)}
        <div class="err" id="profErr"></div><button class="btn primary big" type="submit">Save</button>
        <p class="privacy">Only you and the owners can see your address, birthday year and emergency contact. Please don't put Social Security, bank or tax details here — those go through payroll.</p>
      </form>
      <div>
        <div class="card"><h2>My job</h2>
          <table class="t"><tr><td class="meta">Position</td><td>${esc(e.position || '—')}</td></tr>
          <tr><td class="meta">Start date</td><td>${e.hire_date ? fmtD(e.hire_date) : '—'}</td></tr>
          <tr><td class="meta">Type</td><td>${esc(e.emp_type || '—')}</td></tr></table>
          <p class="help">Something wrong here? Let Tammie know.</p></div>
        <div class="card"><div class="row"><h2>My certificates &amp; files</h2><span class="spacer"></span><button class="btn small" id="upFile">+ Upload</button></div>
          ${fileList(files, { canDelete: (f) => f.mine })}</div>
      </div>
    </div>`;
  $('profForm').onsubmit = async (ev) => {
    ev.preventDefault(); $('profErr').textContent = '';
    try { await send('PUT', '/api/profile', profileBody($('profForm'))); toast('Saved'); } catch (err) { if (err.message !== 'Not signed in') $('profErr').textContent = err.message; }
  };
  $('upFile').onclick = () => uploadDialog('/api/files');
  wireDeletes(v);
} };

// ================= Directory =================
VIEWS.directory = { async render(v) {
  const list = await api('/api/directory');
  v.innerHTML = `<div class="card"><h2>Staff directory</h2><div class="scroll"><table class="t">
    <tr><th>Name</th><th>Position</th><th>Phone</th><th>Email</th><th>Birthday</th></tr>
    ${list.map((s) => `<tr><td><span class="dot" style="background:${esc(s.color)}"></span><b>${esc(s.name)}</b></td><td>${esc(s.position || '')}</td>
      <td>${s.phone ? `<a href="tel:${esc(s.phone.replace(/[^\d+]/g, ''))}">${esc(s.phone)}</a>` : ''}</td>
      <td>${s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : ''}</td>
      <td>${s.birthday ? `${MON[Number(s.birthday.slice(0, 2)) - 1]} ${Number(s.birthday.slice(3))}` : ''}</td></tr>`).join('')}
    </table></div></div>`;
} };

// ================= Admin: staff =================
VIEWS.staff = { admin: true, async render(v, arg) {
  if (arg) return staffDetail(v, Number(arg));
  const list = await api('/api/admin/staff');
  const on = list.filter((s) => s.active), off = list.filter((s) => !s.active);
  const row = (s) => {
    const needs = s.hr ? [!s.has_emergency && 'emergency contact', s.unsigned && `${s.unsigned} to sign`, s.expiring && `${s.expiring} expiring`].filter(Boolean) : [];
    return `<tr class="click" data-id="${s.id}"><td><span class="dot" style="background:${esc(s.color)}"></span><b>${esc(s.name)}</b>${s.is_admin ? ' <span class="pill">Admin</span>' : ''}</td>
      <td>${accessChips(s)}</td>
      <td>${esc(s.position || '')}</td><td>${s.hire_date ? fmtD(s.hire_date) : ''}</td>
      <td>${s.next_shift ? `${fmtD(s.next_shift.start_date, false)} ${fmtT(s.next_shift.start_time)}–${fmtT(s.next_shift.end_time)}` : s.pawpartner ? '<span class="meta">none scheduled</span>' : '<span class="meta">not in PawPartner</span>'}</td>
      <td class="${needs.length ? 'unsigned' : 'signed'}">${!s.active ? '' : needs.length ? esc(needs.join(', ')) : s.hr ? '✓' : ''}</td></tr>`;
  };
  const table = (rows) => `<div class="scroll"><table class="t"><tr><th>Name</th><th>Can use</th><th>Position</th><th>Started</th><th>Next shift</th><th>Needs</th></tr>${rows.map(row).join('')}</table></div>`;
  v.innerHTML = `<div class="card"><div class="row"><h2>Staff</h2><span class="spacer"></span><button class="btn small primary" id="addLogin">+ Add staff</button></div>
    <p class="help" style="margin-top:-6px">Everyone with a Mother Puppers login. Click a name to change their login, password, what they can use, and their HR record.</p>
    ${table(on)}</div>
    ${off.length ? `<details class="card"><summary><b>Turned off (${off.length})</b> <span class="meta">— former staff; they can't sign in</span></summary>${table(off)}</details>` : ''}`;
  for (const tr of v.querySelectorAll('tr[data-id]')) tr.onclick = () => { location.hash = `staff/${tr.dataset.id}`; };
  $('addLogin').onclick = () => loginDialog(null);
} };

// ---- logins + what they can use ----
const SITES = [['cleaning', 'Cleaning lists'], ['schedule', 'Schedule'], ['hr', 'HR portal']];
const SITE_NAMES = Object.fromEntries(SITES);
const accessChips = (s) => (s.is_admin ? '<span class="pill">Everything</span>' : s.apps.map((a) => `<span class="pill">${esc(SITE_NAMES[a] || a)}</span>`).join(' ') || '<span class="meta">nothing</span>');
const COLORS = ['#3b82f6', '#ef4444', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
const loginFields = (u) => `
  <div class="two">
    <div><label>Name</label><input type="text" name="name" maxlength="60" required value="${esc(u ? u.name : '')}" placeholder="First name"></div>
    <div><label>Username</label><input type="text" name="username" maxlength="40" required autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(u ? u.username : '')}"></div>
    <div><label>${u ? 'New password <span class="meta">(leave blank to keep)</span>' : 'Password'}</label><input type="text" name="password" maxlength="100" autocomplete="off" ${u ? '' : 'required'} placeholder="${u ? '' : 'At least 6 characters'}"></div>
    <div><label>Color <span class="meta">(their check marks)</span></label><input type="color" name="color" value="${esc(u ? u.color : COLORS[Math.floor(Math.random() * COLORS.length)])}"></div>
  </div>
  <label>Can use</label>
  <div class="row access">${SITES.map(([k, l]) => `<label class="check"><input type="checkbox" name="app" value="${k}" ${!u || u.apps.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
  <label class="check"><input type="checkbox" name="is_admin" ${u && u.is_admin ? 'checked' : ''}> Admin — can use everything and manage staff, documents and the cleaning lists</label>
  ${u ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active — untick when someone leaves (they can't sign in; their history stays)</label>` : ''}`;
const loginBody = (f, u) => ({
  name: val(f, 'name'), username: val(f, 'username'), password: val(f, 'password'), color: val(f, 'color'),
  apps: [...f.querySelectorAll('input[name="app"]:checked')].map((c) => c.value),
  is_admin: f.elements.is_admin.checked, ...(u ? { active: f.elements.active.checked } : {}),
});
const wireAdminBox = (f) => {
  const sync = () => { for (const c of f.querySelectorAll('input[name="app"]')) { c.disabled = f.elements.is_admin.checked; if (c.disabled) c.checked = true; } };
  f.elements.is_admin.addEventListener('change', sync); sync();
};
function loginDialog(u) {
  const f = dialog({
    title: u ? `Login: ${u.name}` : 'Add staff',
    html: `<div class="f">${loginFields(u)}</div>${u ? '' : '<p class="help">Groomers who only need HR: tick just <b>HR portal</b>. They sign in at hr.motherpuppers.net or in the Mother Puppers app.</p>'}`,
    ok: u ? 'Save' : 'Add',
    async onOk(form) {
      const r = await send(u ? 'PUT' : 'POST', u ? `/api/admin/logins/${u.id}` : '/api/admin/logins', loginBody(form, u));
      toast(u ? 'Saved' : 'Added');
      if (!u && r.id) location.hash = `staff/${r.id}`; else reload();
    },
  });
  wireAdminBox(f);
}

const EMP_TYPES = ['', 'Full-time', 'Part-time', 'Seasonal', 'Contractor'];
const EMP_STATUS = ['Active', 'On leave', 'Former'];
const NOTE_KINDS = ['Note', 'Praise', 'Review', 'Coaching', 'Write-up'];

async function staffDetail(v, id) {
  const r = await api(`/api/admin/staff/${id}`);
  const e = r.employment, p = r.profile;
  v.innerHTML = `<a class="back" href="#staff">‹ All staff</a>
    <h2><span class="dot" style="background:${esc(r.user.color)}"></span>${esc(r.user.name)} <span class="meta">(${esc(r.user.username)})</span>${r.user.active ? '' : ' <span class="pill">Turned off</span>'}</h2>
    <div class="card loginsum"><div class="row"><div><b>Login &amp; access</b><div class="meta">Username <b>${esc(r.user.username)}</b> · can use ${accessChips(r.user)}</div></div>
      <span class="spacer"></span><button class="btn small" id="editLogin">Change login / access</button></div>
      ${r.user.apps.includes('hr') || r.user.is_admin ? '' : '<p class="help" style="margin:6px 0 0">No HR portal access: they won’t see documents or their schedule here.</p>'}</div>
    ${r.unsigned.length ? `<div class="alert warn">Not signed: ${r.unsigned.map((d) => esc(d.title)).join(', ')}</div>` : ''}
    <div class="grid">
      <form class="card f" id="empForm"><h2>Employment <span class="meta">(admins only)</span></h2>
        <div class="two">
          <div><label>Position</label><input type="text" name="position" maxlength="80" value="${esc(e.position)}" placeholder="Kennel tech, Groomer…"></div>
          <div><label>Type</label><select name="emp_type">${EMP_TYPES.map((t) => `<option ${e.emp_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div><label>Start date</label><input type="date" name="hire_date" value="${esc(e.hire_date)}"></div>
          <div><label>Status</label><select name="status">${EMP_STATUS.map((t) => `<option ${(e.status || 'Active') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div><label>Pay rate ($)</label><input type="text" inputmode="decimal" name="pay_rate" value="${e.pay_rate_cents != null ? (e.pay_rate_cents / 100).toFixed(2) : ''}"></div>
          <div><label>Per</label><select name="pay_unit">${['hour', 'week', 'year'].map((t) => `<option ${(e.pay_unit || 'hour') === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div><label>End date</label><input type="date" name="end_date" value="${esc(e.end_date)}"></div>
          <div><label>PawPartner name</label><select name="pawpartner_name"><option value="">${e.pawpartner_name ? 'Match by first name' : r.pawpartner ? `Auto: ${esc(r.pawpartner)}` : 'Auto: no match'}</option>
            ${r.pawpartner_names.map((n) => `<option ${e.pawpartner_name === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
        </div>
        <button class="btn primary big" type="submit">Save employment</button>
        <p class="help">Staff see their position, start date and type on My info — not pay or notes.</p>
      </form>
      <form class="card f" id="aprofForm"><h2>Contact info</h2>${PROFILE_FORM(p)}<button class="btn primary big" type="submit">Save contact info</button></form>
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card"><h2>Notes <span class="meta">(admins only)</span></h2>
        <form class="f" id="noteForm"><div class="row"><select name="kind" style="width:auto">${NOTE_KINDS.map((k) => `<option>${k}</option>`).join('')}</select></div>
          <textarea name="body" class="short" maxlength="5000" placeholder="What happened, what was agreed…" required></textarea>
          <button class="btn small primary" type="submit" style="margin-top:6px">Add note</button></form>
        ${r.notes.length ? `<ul class="list" style="margin-top:10px">${r.notes.map((n) => `<li><div class="row"><span class="note-kind ${esc(n.kind)}">${esc(n.kind)}</span><span class="meta">${fmtTs(n.created_at)} · ${esc(n.by)}</span><span class="spacer"></span><button class="btn sm danger" data-delnote="${n.id}">Delete</button></div>
          <div style="white-space:pre-wrap">${esc(n.body)}</div></li>`).join('')}</ul>` : '<p class="empty">No notes.</p>'}
      </div>
      <div>
        <div class="card"><div class="row"><h2>Files</h2><span class="spacer"></span><button class="btn small" id="aUp">+ Upload</button></div>
          ${fileList(r.files, { admin: true, canDelete: () => true })}</div>
      </div>
    </div>
    <div class="card"><h2>Signed documents</h2>
      ${r.signed.length ? `<ul class="list">${r.signed.map((a) => `<li class="doc"><span class="ic">✍️</span><div class="grow"><b>${esc(a.title)}</b>${a.archived ? ' <span class="pill">Archived</span>' : ''}
        <div class="meta">Version ${a.version}${a.version !== a.current_version ? ` (now version ${a.current_version})` : ''} · signed ${fmtTs(a.at)} as “${esc(a.typed_name)}”${a.initials ? ` · every page initialed “${esc(a.initials)}”` : ''}</div>
        ${a.admin_sign ? (a.admin_at ? `<div class="signed">✓ Signed for Mother Puppers ${fmtTs(a.admin_at)}</div>` : '<div class="unsigned">Waiting for a Mother Puppers signature</div>') : ''}</div>
        <div class="row">${a.admin_sign && !a.admin_at && id !== me.id ? `<button class="btn sm primary" data-csign="${a.doc_id}">Sign</button>` : ''}<a class="btn sm" href="${signedUrl(a.doc_id, id, a.version)}">⬇ Signed copy</a></div></li>`).join('')}</ul>` : '<p class="empty">Nothing signed yet.</p>'}</div>
    <div class="card"><h2>Schedule <span class="meta">(PawPartner${r.pawpartner ? ': ' + esc(r.pawpartner) : ''})</span></h2>
      ${r.pawpartner ? scheduleList(r.schedule, { empty: 'Nothing in PawPartner from 2 weeks ago to 10 weeks ahead.', notes: true }) : '<p class="empty">No PawPartner name matches this login. Pick one under Employment → PawPartner name.</p>'}</div>`;
  $('empForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = $('empForm'), o = {};
    for (const k of ['position', 'emp_type', 'hire_date', 'status', 'pay_rate', 'pay_unit', 'end_date', 'pawpartner_name']) o[k] = val(f, k);
    try { await send('PUT', `/api/admin/staff/${id}/employment`, o); toast('Saved'); } catch (err) { fail(err); }
  };
  $('aprofForm').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await send('PUT', `/api/admin/staff/${id}/profile`, profileBody($('aprofForm'))); toast('Saved'); } catch (err) { fail(err); }
  };
  $('noteForm').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await send('POST', `/api/admin/staff/${id}/notes`, { kind: val($('noteForm'), 'kind'), body: val($('noteForm'), 'body') }); toast('Note added'); reload(); } catch (err) { fail(err); }
  };
  for (const b of v.querySelectorAll('[data-delnote]')) b.onclick = async () => {
    if (!confirm('Delete this note? This can’t be undone.')) return;
    try { await send('DELETE', `/api/admin/notes/${b.dataset.delnote}`); toast('Deleted'); reload(); } catch (err) { fail(err); }
  };
  $('editLogin').onclick = () => loginDialog(r.user);
  $('aUp').onclick = () => uploadDialog(`/api/admin/staff/${id}/files`, { admin: true });
  wireCountersign(v, (b) => ({ docId: Number(b.dataset.csign), userId: id, title: r.signed.find((a) => a.doc_id === Number(b.dataset.csign)).title, name: r.user.name }));
  wireDeletes(v);
}

// ================= Admin: activity =================
VIEWS.activity = { admin: true, async render(v) {
  const rows = await api('/api/admin/activity');
  v.innerHTML = `<div class="card"><h2>Activity</h2>${rows.length ? `<div class="scroll"><table class="t"><tr><th>When</th><th>Who</th><th>What</th></tr>
    ${rows.map((a) => `<tr><td class="meta" style="white-space:nowrap">${fmtTs(a.at)}</td><td>${esc(a.name)}</td><td>${esc(a.detail || a.action)}</td></tr>`).join('')}</table></div>` : '<p class="empty">Nothing yet.</p>'}</div>`;
} };

window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
mpIdle({ ping: '/api/auth/ping', onSignedOut: () => showLogin('') });
start();
