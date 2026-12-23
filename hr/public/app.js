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

function toast(msg, ms = 2800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}
// What a save or reminder did about emails: { sent, no_email, failed, ready } from the server.
function emailedText(e) {
  if (!e) return '';
  const parts = [];
  if (e.sent.length) parts.push(`Emailed ${e.sent.join(', ')}`);
  if (e.no_email.length) parts.push(`no email on file for ${e.no_email.join(', ')}`);
  if (e.failed.length) parts.push(e.ready ? `email failed for ${e.failed.join(', ')} (see Activity)` : 'staff email isn’t set up yet');
  return parts.join(' · ');
}
const toastEmailed = (prefix, e) => { const t = emailedText(e); toast(t ? `${prefix}${prefix ? ' · ' : ''}${t}` : prefix || 'Nobody needed an email', t ? 7000 : 2800); };
async function sendReminder(body) {
  try { toastEmailed('', await send('POST', '/api/admin/remind', body)); return true; } catch (err) { fail(err); return false; }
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
// Staff sign in only at The Pack (2026-12-17, Darrell): shared/moved.js shows the "moved" notice
// and sends them there, back here (same link) after signing in.
function showLogin(msg) {
  me = null;
  if (window.hrAssistant) window.hrAssistant.stop();
  mpNotes.off();
  // Inside the staff app: back to its one sign-in screen.
  if (window.top !== window) window.parent.postMessage('mp-signed-out', 'https://app.motherpuppers.net');
  if ($('dlg').open) $('dlg').close();
  const showing = !$('login').classList.contains('hidden');
  if (showing && !msg) return;
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
  $('view').innerHTML = '';
  mpMoved($('movedBox'), { site: 'HR portal', tile: 'HR', msg });
}

const WEBSITE_EDITOR = 'https://new.motherpuppers.net/admin/';

async function start() {
  try { me = await api('/api/me'); } catch { return; }
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('meName').textContent = me.name;
  $('exitTab').classList.toggle('hidden', !me.exit);
  document.body.classList.toggle('admin', me.is_admin);
  if (window.hrAssistant) window.hrAssistant.start(me);   // owners' Claude chat
  if (me.is_admin) groupTabs();
  if (me.is_admin) mpNotes.on(me.name);   // owners' notes (shared/notes.js)
  // The website editor sends people here to sign in (?next=website); admins go back to it.
  if (new URLSearchParams(location.search).get('next') === 'website') {
    history.replaceState(null, '', location.pathname + location.hash);
    if (me.is_admin) { location.href = WEBSITE_EDITOR; return; }
  }
  route();
}

$('logout').addEventListener('click', async () => {
  try { await send('POST', '/api/logout'); } catch {}
  showLogin('');
});

// ---- drop-down tabs (owners only, 2026-12-22) ----
// The tabs' own links move into a menu under one button. Staff keep their plain tabs.
const TAB_GROUPS = [['MW-4 & I-9', ['mw4', 'i9']]];
// Owners use the timeclock for Schedule and Work schedule (2026-12-22, Darrell): those HR tabs are gone for
// them, and old links go there. Time off is in both places (put back here the same day). Staff keep
// Schedule and Time off here. To undo: empty MOVED.
const CLOCK = 'https://thepack.motherpuppers.net/timeclock/';
const MOVED = { schedule: 'schedule', workschedule: 'work' };
const hrefOf = (tab) => (me.is_admin && MOVED[tab] ? `${CLOCK}#${MOVED[tab]}` : `#${tab}`);
const tabGroups = [];
function groupTabs() {
  if (tabGroups.length) return;
  for (const t of Object.keys(MOVED)) document.querySelector(`#tabs a[data-tab="${t}"]`).remove();
  for (const [label, tabs] of TAB_GROUPS) {
    const links = tabs.map((t) => document.querySelector(`#tabs a[data-tab="${t}"]`));
    const btn = document.createElement('button'), menu = document.createElement('div');
    btn.type = 'button'; btn.className = 'tabgroup';
    btn.innerHTML = `${esc(label)} <span class="badge hidden"></span> <span class="caret" aria-hidden="true">▾</span>`;
    btn.setAttribute('aria-expanded', 'false');
    menu.className = 'tabmenu hidden'; menu.id = `menu-${tabs[0]}`;
    btn.setAttribute('aria-controls', menu.id);
    links[0].parentNode.insertBefore(btn, links[0]);
    for (const a of links) menu.appendChild(a);
    // Outside the tab row, which scrolls sideways on phones and would cut the menu off.
    $('tabs').parentNode.appendChild(menu);
    const g = { btn, menu, tabs, badge: btn.querySelector('.badge'),
      close() { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); },
      open() {
        for (const x of tabGroups) x.close();
        menu.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true');
        const r = btn.getBoundingClientRect();
        menu.style.top = `${r.bottom}px`;
        menu.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - menu.offsetWidth - 8))}px`;
      } };
    btn.addEventListener('click', () => { if (menu.classList.contains('hidden')) g.open(); else g.close(); });
    // Keyboard: down arrow goes into the menu, Tab past its last link closes it.
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); g.open(); links[0].focus(); } });
    menu.addEventListener('keydown', (e) => {
      const i = links.indexOf(document.activeElement), to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : null;
      if (to !== null) { e.preventDefault(); (links[to] || btn).focus(); }
      if (e.key === 'Tab') { btn.focus(); g.close(); }
    });
    menu.addEventListener('click', () => g.close());   // also when it's the page you're already on
    tabGroups.push(g);
  }
  const closeAll = () => { for (const g of tabGroups) g.close(); };
  document.addEventListener('click', (e) => { for (const g of tabGroups) if (!g.btn.contains(e.target) && !g.menu.contains(e.target)) g.close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') for (const g of tabGroups) if (!g.menu.classList.contains('hidden')) { g.close(); g.btn.focus(); } });
  window.addEventListener('resize', closeAll);
  window.addEventListener('scroll', closeAll);
  window.addEventListener('blur', closeAll);   // tapping into the framed work schedule
  $('tabs').addEventListener('scroll', closeAll);
}

// ---- routing ----
const VIEWS = {};
async function route() {
  if (!me) return;
  let [tab, arg] = (location.hash.slice(1) || 'home').split('/');
  if (me.is_admin && MOVED[tab]) return location.replace(hrefOf(tab));
  if (!VIEWS[tab] || (VIEWS[tab].admin && !me.is_admin)) tab = 'home';
  for (const a of document.querySelectorAll('#tabs a, .tabmenu a')) a.classList.toggle('on', a.dataset.tab === tab);
  for (const g of tabGroups) { g.close(); g.btn.classList.toggle('on', g.tabs.includes(tab)); }
  document.body.classList.toggle('wide', tab === 'workschedule');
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
  if (me.is_admin) try {
    const n = (await api('/api/admin/timeoff')).pending.length;
    $('toBadge').textContent = n; $('toBadge').classList.toggle('hidden', !n);
  } catch {}
}

// ================= Home =================
VIEWS.home = { async render(v) {
  const h = await api('/api/home');
  const alerts = [];
  for (const d of h.to_sign) alerts.push(`<div class="alert warn">Please read and sign <a href="#policies">${esc(d.title)}</a>.</div>`);
  for (const f of h.my_expiring) alerts.push(`<div class="alert warn">Your <b>${esc(f.title)}</b> ${f.expires < me.today ? 'expired' : 'expires'} ${fmtD(f.expires)}. Upload the new one on <a href="#myinfo">My info</a>.</div>`);
  if (!me.email) alerts.push('<div class="alert">Add your email on <a href="#myinfo">My files</a> so we can let you know when there’s something to sign.</div>');
  for (const r of h.timeoff_decided) alerts.push(`<div class="alert${r.status === 'denied' ? ' warn' : ''}">Your time off for <b>${esc(toWhen(r))}</b> was <b>${r.status === 'approved' ? 'approved' : 'not approved'}</b>${r.decided_by_name ? ` by ${esc(r.decided_by_name)}` : ''}.${r.decision_note ? ` “${esc(r.decision_note)}”` : ''} <a href="#timeoff">My time off</a></div>`);
  if (h.exit_open) alerts.push('<div class="alert warn">Please fill out the <a href="#exit">Exit Feedback Form</a>. Thank you for your honest feedback!</div>');
  if (h.mw4_missing) alerts.push('<div class="alert warn">Please fill out and sign your <a href="#mw4">Montana MW-4</a> (state tax withholding form).</div>');
  if (h.i9_docs) alerts.push('<div class="alert warn">For your <a href="#i9">Form I-9</a>: please get a <b>copy of your documents to Tammie</b>, and bring the originals for Tammie to see, within 3 business days of your first day.</div>');
  if (h.i9_missing) alerts.push('<div class="alert warn">Please fill out and sign <a href="#i9">Section 1 of your Form I-9</a> (employment eligibility) by your first day of work.</div>');
  if (h.admin) {
    if (h.admin.timeoff_pending) alerts.push(`<div class="alert warn"><b>${h.admin.timeoff_pending}</b> time-off request${h.admin.timeoff_pending === 1 ? ' is' : 's are'} waiting for an answer. <a class="btn sm primary" href="#timeoff">Answer</a></div>`);
    for (const a of h.admin.countersign) alerts.push(`<div class="alert warn">${a.mine ? `Your <b>${esc(a.title)}</b> is waiting for the other owner to sign for Mother Puppers.`
      : `<b>${esc(a.name)}</b> signed <b>${esc(a.title)}</b> — it needs a Mother Puppers signature. <button class="btn sm primary" data-csign="${a.doc_id}:${a.user_id}">Sign</button>`}</div>`);
    for (const r of h.admin.i9_section2) alerts.push(r.mine ? '<div class="alert">Your I-9 Section 1 is signed: the other owner needs to do Section 2.</div>'
      : `<div class="alert warn"><b>${esc(r.name)}</b> signed Section 1 of their I-9 — Section 2 is due within 3 business days of their first day. <a class="btn sm primary" href="#i9/review-${r.id}">Do Section 2</a></div>`);
    for (const r of h.admin.i9_auth_ending) alerts.push(`<div class="alert warn"><a href="#staff/${r.user_id}">${esc(r.name)}</a>: work authorization on their I-9 ${r.auth_exp < me.today ? 'ended' : 'ends'} ${fmtD(r.auth_exp)} — reverify before then. <a class="btn sm" href="#i9/review-${r.id}">Supplement B</a></div>`);
    for (const r of h.admin.exit_done) alerts.push(`<div class="alert"><b>${esc(r.name)}</b> filled out their exit feedback form ${fmtTs(r.submitted_at)}. <a class="btn sm" href="#staff/${r.user_id}">Read it</a></div>`);
    for (const r of h.admin.exit_open) alerts.push(`<div class="alert">Exit feedback form not filled out yet: <a href="#staff/${r.user_id}">${esc(r.name)}</a> (given ${fmtTs(r.assigned_at)})</div>`);
    for (const d of h.admin.unsigned) alerts.push(`<div class="alert">Not signed yet: <a href="#policies">${esc(d.title)}</a> — ${esc(d.missing.join(', '))}</div>`);
    for (const f of h.admin.expiring) alerts.push(`<div class="alert warn"><a href="#staff/${f.user_id}">${esc(f.name)}</a>: ${esc(f.title)} ${f.expires < me.today ? 'expired' : 'expires'} ${fmtD(f.expires)}</div>`);
  }
  const toCards = (h.my_timeoff.length ? `<div class="card"><div class="row"><h2>My time off</h2><span class="spacer"></span><a class="btn small" href="#timeoff">Ask for time off</a></div>
      <ul class="list">${h.my_timeoff.map((r) => `<li><b>${esc(toWhen(r))}</b> <span class="pill ${r.status}">${TO_STATUS[r.status]}</span></li>`).join('')}</ul></div>` : '')
    + (h.admin && h.admin.off_soon.length ? `<div class="card"><div class="row"><h2>Off in the next 2 weeks</h2><span class="spacer"></span><a class="btn small" href="#timeoff">Time off</a></div>
      <ul class="list">${h.admin.off_soon.map((r) => `<li><a href="#staff/${r.user_id}"><b>${esc(r.name)}</b></a> · ${esc(toWhen(r))}</li>`).join('')}</ul></div>` : '');
  v.innerHTML = `
    <h2>Hi ${esc(me.name)} 🐾</h2>
    ${alerts.join('') || ''}
    ${toCards ? `<div class="grid" style="margin-bottom:16px">${toCards}</div>` : ''}
    ${h.my_source === 'none' ? '' : `<div class="grid"><div class="card">
        <div class="row"><h2>My shifts</h2><span class="spacer"></span><a class="btn small" href="${hrefOf('schedule')}">Full schedule</a></div>
        <p class="help" style="margin-top:-6px">Next 2 weeks, from PawPartner</p>
        ${scheduleList(h.my_shifts, { empty: 'No shifts in PawPartner for the next 2 weeks.', weeks: false })}
      </div></div>`}`;
  if (me.is_admin) {
    wireCountersign(v, (b) => { const a = h.admin.countersign.find((x) => `${x.doc_id}:${x.user_id}` === b.dataset.csign); return { docId: a.doc_id, userId: a.user_id, title: a.title, name: a.name, initialPages: a.initial_pages, statement: a.sign_statement }; });
  }
} };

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

let schedWeek = null, schedMode = null, calMonth = null;
// My schedule as a list or a month calendar; each person's choice is remembered on that device.
const schedLayout = () => { try { return localStorage.getItem('hr_sched_layout') === 'calendar' ? 'calendar' : 'list'; } catch { return 'list'; } };
const nextMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthCalendar(events, from, to) {
  const [y, m] = calMonth.split('-').map(Number);
  const head = `<div class="row cal-nav"><button class="btn sm" id="calPrev" aria-label="Previous month">‹</button><h3 class="wk" style="margin:0">${MONTH_NAMES[m - 1]} ${y}</h3><button class="btn sm" id="calNext" aria-label="Next month">›</button>
    ${calMonth !== me.today.slice(0, 7) ? '<button class="btn sm" id="calToday">This month</button>' : ''}</div>`;
  const t = (x) => fmtT(x).replace(' AM', 'a').replace(' PM', 'p');
  const chip = (e) => e.kind === 'shift' ? `<div class="chip" title="${esc(e.job || 'Shift')}">${t(e.start_time)}–${t(e.end_time)}</div>`
    : '<div class="chip off">Unavail.</div>';
  let rows = '';
  for (let wk = from; wk <= to; wk = addDays(wk, 7)) {
    rows += '<tr>' + [...Array(7)].map((_, i) => {
      const d = addDays(wk, i), list = events.filter((e) => e.start_date <= d && e.end_date >= d);
      const cls = [d.slice(0, 7) !== calMonth ? 'other' : '', d === me.today ? 'today' : '', list.length ? 'has' : ''].join(' ');
      return `<td class="${cls}" data-day="${d}"><div class="dn">${Number(d.slice(8))}</div><div class="full">${list.slice(0, 4).map(chip).join('')}${list.length > 4 ? `<div class="more">+${list.length - 4} more</div>` : ''}</div>
        <div class="compact">${list.map(chip).join('')}</div></td>`;
    }).join('') + '</tr>';
  }
  const total = events.filter((e) => e.start_date.slice(0, 7) === calMonth).reduce((n, e) => n + shiftHours(e), 0);
  return `${head}<div class="scroll"><table class="mcal"><tr>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => `<th>${n}</th>`).join('')}</tr>${rows}</table></div>
    <p class="meta">${total ? `${hrs(total)} this month` : 'Nothing scheduled this month'}. Tap a day for details.</p>`;
}
VIEWS.schedule = { async render(v) {
  if (!schedMode) schedMode = me.is_admin ? 'everyone' : 'mine';
  // Admins: Everyone (week), My schedule, or any one person's schedule (list or calendar).
  let people = [];
  if (me.is_admin) {
    try { people = (await api(`/api/admin/schedule?from=${me.today}&to=${me.today}`)).rows; } catch (err) { if (err.message === 'Not signed in') return; }
  }
  // Someone picked earlier who is no longer listed: back to the week.
  if (me.is_admin && /^(user|pp):/.test(schedMode) && !people.some((p) => (p.id ? `user:${p.id}` : `pp:${p.name}`) === schedMode) && schedMode !== `user:${me.id}`) schedMode = 'everyone';
  const opt = (value, label) => `<option value="${esc(value)}" ${schedMode === value ? 'selected' : ''}>${esc(label)}</option>`;
  const others = people.filter((p) => p.id !== me.id).map((p) => opt(p.id ? `user:${p.id}` : `pp:${p.name}`, p.id ? p.name : `${p.name} (no login)`));
  const toggle = me.is_admin ? `<select id="schedMode" style="width:auto">${opt('everyone', 'Everyone (week)')}${opt('mine', 'My schedule')}
      ${others.length ? `<optgroup label="One person">${others.join('')}</optgroup>` : ''}</select>
    <button class="btn small" id="schedRefresh">Refresh from PawPartner</button>` : '';
  if (schedMode !== 'everyone') {
    const who = schedMode.startsWith('user:') ? `&user=${encodeURIComponent(schedMode.slice(5))}` : schedMode.startsWith('pp:') ? `&pp=${encodeURIComponent(schedMode.slice(3))}` : '';
    const mine = !who;
    const cal = schedLayout() === 'calendar';
    if (!calMonth) calMonth = me.today.slice(0, 7);
    const first = `${calMonth}-01`, gridFrom = mondayOf(first);
    const lastDay = addDays(`${nextMonth(calMonth, 1)}-01`, -1), gridTo = addDays(mondayOf(lastDay), 6);
    const r = await api((cal ? `/api/schedule?from=${gridFrom}&to=${gridTo}` : `/api/schedule?from=${addDays(me.today, -7)}&to=${addDays(me.today, 84)}`) + who);
    const layoutSeg = `<span class="seg"><button class="btn small ${cal ? '' : 'on'}" data-layout="list">List</button><button class="btn small ${cal ? 'on' : ''}" data-layout="calendar">Calendar</button></span>`;
    if (r.source === 'none') {
      v.innerHTML = `<div class="card"><div class="row"><h2>${mine ? 'My schedule' : `${esc(r.name)}’s schedule`}</h2><span class="spacer"></span>${toggle}</div>
        <p class="empty">${mine ? 'Groomers don’t have a schedule in the HR portal.' : `${esc(r.name)} is a groomer, so they don’t have a schedule here.`}</p></div>`;
    } else {
    v.innerHTML = `<div class="card"><div class="row"><h2>${mine ? 'My schedule' : `${esc(r.name)}’s schedule`}</h2><span class="spacer"></span>${layoutSeg}${toggle}</div>
      ${syncLine(r.sync)}
      ${!r.person ? `<p class="empty">${mine ? 'Your login isn’t matched to anyone in PawPartner yet. Let Tammie know.' : `${esc(r.name)}’s login isn’t matched to anyone in PawPartner. Pick their PawPartner name on <a href="#staff/${esc(schedMode.slice(5))}">their staff page</a>.`}</p>`
        : cal ? monthCalendar(r.events, gridFrom, gridTo)
        : scheduleList(r.events, { empty: `Nothing in PawPartner for ${mine ? 'you' : esc(r.name)} from last week through the next 12 weeks.` })}
      <p class="help">Shifts are set in PawPartner.${mine ? ' Ask Tammie about changes.' : ''}</p></div>`;
    for (const b of v.querySelectorAll('[data-layout]')) b.onclick = () => { try { localStorage.setItem('hr_sched_layout', b.dataset.layout); } catch {} reload(); };
    if (cal && $('calPrev')) wireMonth(v, r.events, reload);
    }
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
      <p class="help">Hover “Unavail.” for the note. Notes are only shown to admins and to that person. Groomers aren’t on this schedule.</p></div>
      <div class="card" id="groomCard"></div>`;
    groomingCard();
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

// Staff page Schedule card: the PawPartner name dropdown (names in the feed) and the shifts.
// Groomers have no schedule here.
function ppScheduleCard(r) {
  if (r.source === 'none') return `<div class="card"><h2>Schedule</h2><p class="empty">Groomer: no schedule in the HR portal.</p></div>`;
  const feed = r.pawpartner_names;
  const opt = (n) => `<option ${r.pawpartner_name === n ? 'selected' : ''}>${esc(n)}</option>`;
  const cal = schedLayout() === 'calendar' && r.pawpartner;
  return `<div class="card"><div class="row"><h2>Schedule <span class="meta">(PawPartner${r.pawpartner ? ': ' + esc(r.pawpartner) : ''})</span></h2><span class="spacer"></span>
      ${r.pawpartner ? `<span class="seg"><button class="btn small ${cal ? '' : 'on'}" data-layout="list">List</button><button class="btn small ${cal ? 'on' : ''}" data-layout="calendar">Calendar</button></span>` : ''}</div>
    <div class="row pp"><label class="meta" for="ppName">PawPartner name</label><select id="ppName"><option value="">${r.pawpartner_name ? 'Match by first name' : r.pawpartner ? `Automatic: ${esc(r.pawpartner)}` : 'Automatic: no match'}</option>
      ${feed.length ? `<optgroup label="In the PawPartner schedule">${feed.map(opt).join('')}</optgroup>` : ''}
      ${r.pawpartner_name && !feed.includes(r.pawpartner_name) ? `<optgroup label="Set by hand">${opt(r.pawpartner_name)}</optgroup>` : ''}
      <option value="__other">Other name…</option></select></div>
    <div id="ppSched" ${cal ? 'data-cal="1"' : ''}>${cal ? '<p class="meta">Loading…</p>'
      : r.pawpartner ? scheduleList(r.schedule, { empty: 'Nothing in PawPartner from 2 weeks ago to 10 weeks ahead.', notes: true }) : '<p class="empty">No PawPartner name matches this login. Pick one above.</p>'}</div></div>`;
}

// Staff page: the person's month calendar inside the Schedule card (#ppSched); the
// month arrows redraw just the calendar.
async function staffCalendar(userId) {
  const box = $('ppSched');
  if (!box || !box.dataset.cal) return;   // no PawPartner name or a groomer: nothing to show
  if (!calMonth) calMonth = me.today.slice(0, 7);
  const lastDay = addDays(`${nextMonth(calMonth, 1)}-01`, -1);
  const from = mondayOf(`${calMonth}-01`), to = addDays(mondayOf(lastDay), 6);
  let r;
  try { r = await api(`/api/schedule?user=${userId}&from=${from}&to=${to}`); } catch (err) { return fail(err); }
  if (!document.body.contains(box)) return;   // moved on to another page meanwhile
  box.innerHTML = monthCalendar(r.events, from, to);
  wireMonth(box, r.events, () => staffCalendar(userId));
}
// Month arrows + tap a day, for a box holding monthCalendar().
function wireMonth(box, events, redraw) {
  box.querySelector('#calPrev').onclick = () => { calMonth = nextMonth(calMonth, -1); redraw(); };
  box.querySelector('#calNext').onclick = () => { calMonth = nextMonth(calMonth, 1); redraw(); };
  const t = box.querySelector('#calToday');
  if (t) t.onclick = () => { calMonth = me.today.slice(0, 7); redraw(); };
  for (const td of box.querySelectorAll('td[data-day]')) td.onclick = () => {
    const day = td.dataset.day, list = events.filter((e) => e.start_date <= day && e.end_date >= day);
    if (list.length) dialog({ title: fmtD(day), html: scheduleList(list, { weeks: false }), ok: 'Close', cancel: null });
  };
}

// Admin: who is a groomer (left off the staff schedule; no schedule in the HR portal).
async function groomingCard() {
  const box = $('groomCard');
  let list;
  try { list = await api('/api/admin/grooming'); } catch (err) { box.remove(); return fail(err); }
  box.innerHTML = `<div class="row"><h2>Groomers</h2></div>
    <p class="help" style="margin-top:-6px">Tick the groomers. They’re left off the staff schedule above and have no schedule in the HR portal.</p>
    <div class="picklist groom">${list.map((u) => `<label class="check"><input type="checkbox" value="${u.id}" ${u.grooming ? 'checked' : ''}><span class="dot" style="background:${esc(u.color)}"></span>${esc(u.name)}</label>`).join('')}</div>`;
  for (const c of box.querySelectorAll('input[type=checkbox]')) c.onchange = async () => {
    try {
      await send('PUT', '/api/admin/grooming', { ids: [...box.querySelectorAll('input:checked')].map((x) => Number(x.value)) });
      toast('Groomers updated');
    } catch (err) { fail(err); c.checked = !c.checked; }
  };
}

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
          ${d.my_ack && (!d.admin_sign || d.my_ack.admin_at) ? `<a class="btn sm" href="${signedUrl(d.id, null, d.my_ack.version)}" title="Download your signed copy (PDF)">⬇ Download signed copy${d.my_ack.current ? '' : ` (v${d.my_ack.version})`}</a>` : ''}
          ${d.requires_ack && d.for_me && !(d.my_ack && d.my_ack.current) && !d.archived ? `<button class="btn sm primary" data-sign="${d.id}">Sign</button>` : ''}
          ${me.is_admin ? `${adminDocButton(d)}<button class="btn sm" data-editdoc="${d.id}">Edit</button>` : ''}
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

// Admin button on a document: Who signed; for documents Mother Puppers signs too, Admin signature,
// which becomes Download signed copy once both sides have signed (one-person documents).
function adminDocButton(d) {
  if (!d.requires_ack) return '';
  if (!d.admin_sign) return `<button class="btn sm" data-who="${d.id}">Who signed</button>`;
  const st = d.sign_status || {};
  if (st.done_user) return `<a class="btn sm primary" href="${signedUrl(d.id, st.done_user, d.version)}">⬇ Download signed copy</a><button class="btn sm" data-who="${d.id}">Signatures</button>`;
  return `<button class="btn sm ${st.waiting ? 'primary' : ''}" data-who="${d.id}">Admin signature${st.waiting ? ` (${st.waiting})` : ''}</button>`;
}
// Signature-page wording: one paragraph shows bold; with several, an ALL-CAPS line is a heading.
const statementHtml = (text) => {
  const paras = String(text || '').replace(/\r/g, '').split(/\n+/).map((t) => t.trim()).filter(Boolean);
  if (!paras.length) return '';
  if (paras.length === 1) return `<p class="statement">${esc(paras[0])}</p>`;
  return `<div class="statement multi">${paras.map((t) => (/[A-Z]/.test(t) && !/[a-z]/.test(t) ? `<h4>${esc(t)}</h4>` : `<p>${esc(t)}</p>`)).join('')}</div>`;
};

function signDoc(d) {
  if (d.initial_pages) return initialAndSign(d);
  const isPdf = d.orig_name.toLowerCase().endsWith('.pdf');
  dialog({
    title: `Sign: ${d.title}`,
    html: `${isPdf ? `<iframe class="frame" src="/api/documents/${d.id}/file"></iframe>` : `<p><a class="btn" href="/api/documents/${d.id}/file" target="_blank" rel="noopener">Open the document</a></p>`}
      ${statementHtml(d.sign_statement)}
      <p>By typing my name below I confirm that I have read <b>${esc(d.title)}</b>, understand it, and agree to follow it.</p>
      <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" required autocomplete="off"></div>`,
    ok: 'I have read this — sign',
    async onOk(form) {
      await send('POST', `/api/documents/${d.id}/ack`, { typed_name: val(form, 'typed') });
      toast('Signed — thank you.'); reload();
    },
  });
}

// Initial every page: one page at a time, initials on each, then the full-name signature.
// Used by the employee (signing) and by an admin (signing for Mother Puppers on an employee's copy).
async function pageFlow({ title, info, img, initial, sign, intro, statement }) {
  const N = info.pages;
  let done = new Map(info.initialed.map((r) => [r.page, r]));
  let n = Math.min(N, [...Array(N).keys()].map((i) => i + 1).find((i) => !done.has(i)) || 1);
  const f = dialog({
    title,
    html: `${intro || ''}<p class="help">Read each page and initial it. When every page is initialed, sign at the bottom.</p>
      <div class="f inl"><label>Your initials</label><input type="text" name="initials" maxlength="6" autocomplete="off" style="width:110px" value="${esc(info.initialed[0] ? info.initialed[0].initials : '')}"></div>
      <div class="pager"><button type="button" class="btn sm" id="pgPrev">‹ Prev</button><b id="pgLabel"></b><button type="button" class="btn sm" id="pgNext">Next ›</button></div>
      <div class="pageview"><img id="pgImg" alt="Page"></div>
      <div class="row pgact"><span id="pgState" class="meta"></span><span class="spacer"></span><button type="button" class="btn primary" id="pgInit">Initial this page</button></div>
      <div class="chips" id="pgChips"></div>
      <div id="pgSign" class="hidden">
        ${statementHtml(statement.text)}
        <p>${statement.line}</p>
        <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" autocomplete="off"></div>
      </div>`,
    ok: 'Sign',
    async onOk(form) {
      if (done.size < N) throw new Error(`Please initial every page first (${done.size} of ${N} done).`);
      if (val(form, 'typed').trim().length < 2) throw new Error('Type your full name to sign');
      await sign(val(form, 'typed'), val(form, 'initials'));
    },
  });
  wide(true);
  const show = () => {
    $('pgImg').src = img(n);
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
      const r = await initial(n, ini);
      done = new Map(r.initialed.map((x) => [x.page, x]));
      if ([...done.values()].some((x) => x.initials !== ini.replace(/\s+/g, ''))) $('dlgErr').textContent = 'Some pages have different initials — initial them again so they all match.';
      const next = [...Array(N).keys()].map((i) => i + 1).find((i) => !done.has(i));
      if (next) n = next;
      show();
    } catch (err) { $('dlgErr').textContent = err.message; }
  };
  show();
}

async function initialAndSign(d) {
  let info;
  try { info = await api(`/api/documents/${d.id}/pages`); } catch (err) { return fail(err); }
  pageFlow({
    title: `Sign: ${d.title}`, info,
    img: (n) => `/api/documents/${d.id}/pages/${n}?v=${info.version}`,
    initial: (page, initials) => send('POST', `/api/documents/${d.id}/initial`, { page, initials }),
    statement: { text: d.sign_statement, line: `By typing my name below I confirm that I have read <b>${esc(d.title)}</b>, understand it, and agree to it.` },
    async sign(typed, initials) {
      await send('POST', `/api/documents/${d.id}/ack`, { typed_name: typed, initials });
      toast('Signed — thank you.'); reload();
    },
  });
}
const wide = (on) => $('dlg').classList.toggle('wide', on);
$('dlg').addEventListener('close', () => wide(false));

// The Mother Puppers signature on an employee's signed document (initialing every page first when asked).
async function countersign({ docId, userId, title, name, initialPages, statement }) {
  const intro = `<p><b>${esc(name)}</b> has signed <b>${esc(title)}</b>. <a href="/api/documents/${docId}/signed?user=${userId}" target="_blank" rel="noopener">View their signed copy</a></p>`;
  const line = 'By typing my name below I sign this document on behalf of Mother Puppers.';
  const done = async (typed, initials) => {
    await send('POST', `/api/admin/documents/${docId}/countersign`, { user_id: userId, typed_name: typed, initials });
    toast('Signed for Mother Puppers'); reload();
  };
  if (initialPages) {
    let info;
    try { info = await api(`/api/admin/documents/${docId}/sign-pages?user=${userId}`); } catch (err) { return fail(err); }
    return pageFlow({
      title: `Sign for Mother Puppers: ${title}`, info, intro, statement: { text: statement, line },
      img: (n) => `/api/admin/documents/${docId}/sign-pages/${n}?user=${userId}&v=${info.version}`,
      initial: (page, initials) => send('POST', `/api/admin/documents/${docId}/admin-initial`, { user_id: userId, page, initials }),
      sign: done,
    });
  }
  dialog({
    title: 'Sign for Mother Puppers',
    html: `${intro}${statementHtml(statement)}<p>${line}</p>
      <div class="f"><label>Type your full name</label><input type="text" name="typed" maxlength="120" required autocomplete="off"></div>`,
    ok: 'Sign for Mother Puppers',
    onOk: (form) => done(val(form, 'typed')),
  });
}
const wireCountersign = (root, info) => { for (const b of root.querySelectorAll('[data-csign]')) b.onclick = () => countersign(info(b)); };

const HANDBOOK_STATEMENT = `EMPLOYEE ACKNOWLEDGMENT AND RECEIPT

I have received and read a copy of Mother Puppers, LLC's Employee Handbook, including the Non-Harassment Policy (Section 1.5). I understand that the policies, rules, and benefits described in it may be changed at any time at the sole discretion of the Company.

I understand that during the probationary period my employment is at will and may be ended by me or the Company at any time, with or without cause or notice, subject to the Montana Wrongful Discharge from Employment Act, and that only the Owner may change this, in a signed writing.

My signature below confirms that I have read and understand these statements.`;
const CONTRACT_STATEMENT = 'By signing below, both parties acknowledge that they have read, understood, and agree to all terms of this complete Grooming Services Contract, including Sections 1 through 10. Each party confirms they are signing the complete, unaltered Contract as presented and have initialed each page.';

async function editDoc(d) {
  let people;
  try { people = await api('/api/admin/people'); } catch (err) { return fail(err); }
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
      <label>Signature page wording <span class="meta">(printed at the top of the signature page and shown when signing; Contracts and Handbook get their standard wording if left blank)</span></label>
      <textarea name="sign_statement" class="short" maxlength="3000">${esc(d ? d.sign_statement || '' : '')}</textarea>
      ${d ? `<label class="check"><input type="checkbox" name="archived" ${d.archived ? 'checked' : ''}> Archived (hidden from staff)</label>
        <p class="help" style="margin-top:12px"><button type="button" class="btn sm danger" id="delDoc">Delete this document</button> — also deletes every signature on it. Archive instead to keep the records.</p>` : ''}
      </div>`,
    ok: d ? 'Save' : 'Add',
    async onOk(form) {
      const fd = new FormData();
      for (const k of ['title', 'category', 'description', 'sign_statement']) fd.append(k, val(form, k));
      fd.append('requires_ack', form.elements.requires_ack.checked ? '1' : '0');
      fd.append('initial_pages', form.elements.initial_pages.checked ? '1' : '0');
      fd.append('admin_sign', form.elements.admin_sign.checked ? '1' : '0');
      const assign = form.querySelector('input[name="assign"]:checked').value;
      fd.append('assign', assign);
      fd.append('assignees', JSON.stringify([...form.querySelectorAll('input[name="who"]:checked')].map((c) => Number(c.value))));
      if (d) fd.append('archived', form.elements.archived.checked ? '1' : '0');
      if (form.elements.file.files[0]) fd.append('file', form.elements.file.files[0]);
      const r = await send(d ? 'PUT' : 'POST', d ? `/api/admin/documents/${d.id}` : '/api/admin/documents', fd);
      toastEmailed('Saved', r.emailed); reload();
    },
  });
  // Contracts and Handbooks start with their standard wording (editable). Switching section swaps
  // one standard wording for the other, but never replaces wording someone typed.
  const fillStatement = () => {
    const c = val(f, 'category').trim(), box = f.elements.sign_statement, cur = box.value.trim();
    const want = /^contracts?$/i.test(c) ? CONTRACT_STATEMENT : /^handbooks?$/i.test(c) ? HANDBOOK_STATEMENT : '';
    if (!cur || ((cur === CONTRACT_STATEMENT || cur === HANDBOOK_STATEMENT) && want)) box.value = want;
  };
  f.elements.category.addEventListener('change', fillStatement);
  f.elements.category.addEventListener('input', fillStatement);
  fillStatement();
  if ($('delDoc')) $('delDoc').onclick = async () => {
    if (!confirm(`Delete “${d.title}” and every signature on it? This can’t be undone.`)) return;
    try { await send('DELETE', `/api/admin/documents/${d.id}`); $('dlg').close(); toast('Deleted'); reload(); } catch (err) { $('dlgErr').textContent = err.message; }
  };
  // Initials or an admin signature mean the employee signs too.
  for (const k of ['initial_pages', 'admin_sign']) f.elements[k].addEventListener('change', () => { if (f.elements[k].checked) f.elements.requires_ack.checked = true; });
  f.elements.requires_ack.addEventListener('change', () => { if (!f.elements.requires_ack.checked) { f.elements.initial_pages.checked = false; f.elements.admin_sign.checked = false; } });
  for (const r of f.querySelectorAll('input[name="assign"]')) r.onchange = () => $('pickList').classList.toggle('hidden', r.value === 'all' && r.checked);
}

async function whoSigned(id) {
  try {
    const r = await api(`/api/admin/documents/${id}/acks`);
    dialog({
      title: `${r.admin_sign ? 'Admin signature: ' : ''}${r.title} (v${r.version})`,
      html: `<p class="help">${r.assign_all ? 'For everyone.' : 'For certain employees only.'}${r.initial_pages ? ' Every page initialed.' : ''} “Opened” counts from Dec 15, 2026; earlier opens weren’t recorded.</p>
        <div class="scroll"><table class="t"><tr><th>Staff</th><th>Opened</th><th>Signed</th>${r.admin_sign ? '<th>Mother Puppers</th>' : ''}<th></th></tr>${r.staff.map((s) => {
          const a = s.signed || s.earlier;
          const o = s.opened;
          return `<tr><td>${esc(s.name)}${s.assigned ? '' : ' <span class="pill">No longer assigned</span>'}</td>
          <td>${o ? `<span class="signed">✓ ${fmtTs(o.first_at)}</span>${o.count > 1 ? `<div class="meta">${o.count} times · last ${fmtTs(o.last_at)}</div>` : ''}`
            : `<span class="${s.signed ? 'meta' : 'unsigned'}">Not opened</span>${s.opened_earlier ? `<div class="meta">opened v${s.opened_earlier.version} ${fmtTs(s.opened_earlier.first_at)}</div>` : ''}`}</td><td>${s.signed
          ? `<span class="signed">✓ ${fmtTs(s.signed.at)}</span><div class="meta">as “${esc(s.signed.typed_name)}”${s.signed.initials ? ` · initials “${esc(s.signed.initials)}”` : ''}</div>`
          : `<span class="unsigned">Not yet</span>${s.earlier ? `<div class="meta">signed v${s.earlier.version} ${fmtTs(s.earlier.at)}</div>` : ''}`}</td>
          ${r.admin_sign ? `<td>${!a ? '' : a.admin_at ? `<span class="signed">✓ ${esc(a.admin_name)}</span><div class="meta">${fmtTs(a.admin_at)}</div>`
            : s.id === me.id ? '<span class="meta">The other owner signs yours</span>' : `<button class="btn sm primary" data-csign="${s.id}">Sign</button>`}</td>` : ''}
          <td>${a ? `<a class="btn sm" href="${signedUrl(r.id, s.id, a.version)}">⬇ Signed copy</a>` : ''}</td></tr>`;
        }).join('')}</table></div>
        ${(() => { const left = r.staff.filter((x) => x.assigned && !x.signed); if (!left.length) return '';
          const noMail = left.filter((x) => !x.has_email).map((x) => x.name);
          return `<div class="row" style="margin-top:10px">${r.email_ready ? `<button class="btn sm" type="button" id="remindDoc">✉ Email a reminder to the ${left.length === 1 ? 'one person' : `${left.length} people`} who haven’t signed</button>` : '<span class="meta">Staff email isn’t set up yet.</span>'}
            ${noMail.length ? `<span class="meta">No email on file: ${esc(noMail.join(', '))}</span>` : ''}</div>`; })()}`,
      ok: null, cancel: 'Close',
    });
    if ($('remindDoc')) $('remindDoc').onclick = async () => { $('remindDoc').disabled = true; if (await sendReminder({ doc_id: r.id })) $('dlg').close(); else $('remindDoc').disabled = false; };
    wide(!!r.admin_sign);
    wireCountersign($('dlgForm'), (b) => ({ docId: r.id, userId: Number(b.dataset.csign), title: r.title, name: r.staff.find((x) => x.id === Number(b.dataset.csign)).name, initialPages: r.initial_pages, statement: r.sign_statement }));
  } catch (err) { fail(err); }
}

// ================= My files =================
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
  const files = await api('/api/files');
  v.innerHTML = `<div class="card"><h2>My email</h2>
    <p class="help" style="margin-top:-6px">We’ll email you here when you have documents to sign.</p>
    <form class="f inl" id="myEmail"><input type="email" name="email" maxlength="200" autocapitalize="none" spellcheck="false" value="${esc(me.email || '')}" placeholder="name@example.com"><button class="btn small primary" type="submit">Save</button></form></div>
    <div class="card"><div class="row"><h2>My certificates &amp; files</h2><span class="spacer"></span><button class="btn small" id="upFile">+ Upload</button></div>
    <p class="help" style="margin-top:-6px">Pet CPR, grooming certificates and the like. Contact and pay details are kept in payroll, not here.</p>
    ${fileList(files, { canDelete: (f) => f.mine })}</div>`;
  $('upFile').onclick = () => uploadDialog('/api/files');
  $('myEmail').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await send('PUT', '/api/me/email', { email: val($('myEmail'), 'email') }); me.email = r.email; toast(r.email ? 'Saved' : 'Email removed'); } catch (err) { fail(err); }
  };
  wireDeletes(v);
} };

// ================= Admin: staff =================
VIEWS.staff = { admin: true, async render(v, arg) {
  if (arg) return staffDetail(v, Number(arg));
  const list = await api('/api/admin/staff');
  const on = list.filter((s) => s.active), off = list.filter((s) => !s.active);
  const row = (s) => {
    const needs = s.hr ? [s.unsigned && `${s.unsigned} to sign`, s.mw4_missing && 'MW-4', s.i9_missing && 'I-9', s.i9_section2 && 'I-9 Section 2', s.exit_open && 'Exit form', s.expiring && `${s.expiring} expiring`].filter(Boolean) : [];
    return `<tr class="click" data-id="${s.id}"><td><span class="dot" style="background:${esc(s.color)}"></span><b>${esc(s.name)}</b>${s.is_admin ? ' <span class="pill">Admin</span>' : ''}${s.active && s.hr && !s.email ? ' <span class="pill pending" title="No email: they won’t get “documents to sign” emails">no email</span>' : ''}</td>
      <td>${accessChips(s)}</td>
      <td>${s.next_shift ? `${fmtD(s.next_shift.start_date, false)} ${fmtT(s.next_shift.start_time)}–${fmtT(s.next_shift.end_time)}` : s.grooming ? '<span class="meta">groomer</span>' : s.pawpartner ? '<span class="meta">none scheduled</span>' : '<span class="meta">not in PawPartner</span>'}</td>
      <td class="${needs.length ? 'unsigned' : 'signed'}">${!s.active ? '' : needs.length ? esc(needs.join(', ')) : s.hr ? '✓' : ''}</td></tr>`;
  };
  const table = (rows) => `<div class="scroll"><table class="t"><tr><th>Name</th><th>Can use</th><th>Next shift</th><th>Needs</th></tr>${rows.map(row).join('')}</table></div>`;
  v.innerHTML = `<div class="card"><div class="row"><h2>Staff</h2><span class="spacer"></span><button class="btn small primary" id="addLogin">+ Add staff</button></div>
    <p class="help" style="margin-top:-6px">Everyone with a Mother Puppers login. Click a name to change their login, password and what they can use, or to see their documents, notes and schedule.</p>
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
  <label>Email <span class="meta">(for “you have documents to sign” emails)</span></label>
  <input type="email" name="email" maxlength="200" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(u ? u.email || '' : '')}" placeholder="name@example.com">
  <label>Can use</label>
  <div class="row access">${SITES.map(([k, l]) => `<label class="check"><input type="checkbox" name="app" value="${k}" ${!u || u.apps.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
  <label class="check"><input type="checkbox" name="is_admin" ${u && u.is_admin ? 'checked' : ''}> Admin — can use everything and manage staff, documents and the cleaning lists</label>
  ${u ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active — untick when someone leaves (they can't sign in; their history stays)</label>` : ''}`;
const loginBody = (f, u) => ({
  name: val(f, 'name'), username: val(f, 'username'), password: val(f, 'password'), color: val(f, 'color'), email: val(f, 'email'),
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

const NOTE_KINDS = ['Note', 'Praise', 'Review', 'Coaching', 'Write-up'];

async function staffDetail(v, id) {
  const r = await api(`/api/admin/staff/${id}`);
  v.innerHTML = `<a class="back" href="#staff">‹ All staff</a>
    <h2><span class="dot" style="background:${esc(r.user.color)}"></span>${esc(r.user.name)} <span class="meta">(${esc(r.user.username)})</span>${r.user.active ? '' : ' <span class="pill">Turned off</span>'}</h2>
    <div class="card loginsum"><div class="row"><div><b>Login &amp; access</b><div class="meta">Username <b>${esc(r.user.username)}</b> · can use ${accessChips(r.user)}</div>
      <div class="meta">Email ${r.user.email ? `<b>${esc(r.user.email)}</b>` : '<span class="unsigned">none — add one so they get “documents to sign” emails</span>'}</div></div>
      <span class="spacer"></span><button class="btn small" id="editLogin">Change login / access</button></div>
      ${r.user.apps.includes('hr') || r.user.is_admin ? '' : '<p class="help" style="margin:6px 0 0">No HR portal access: they won’t see documents or their schedule here.</p>'}</div>
    ${r.to_sign.length ? `<div class="alert warn">Still to sign: ${r.to_sign.map(esc).join(', ')}${r.user.email && r.email_ready ? ` <button class="btn sm" id="remindOne">✉ Email ${esc(r.user.name)} a reminder</button>` : ''}</div>` : ''}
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
    <div class="card"><div class="row"><h2>Time off</h2><span class="spacer"></span><button class="btn small" id="toPaperOne">+ Enter a paper request</button></div>${toList(r.timeoff.map((x) => ({ ...x, email: !!r.user.email })), { admin: true }, 'No time-off requests.')}</div>
    ${exitCard(r, id)}
    <div class="card"><h2>Signed documents</h2>
      ${r.signed.length ? `<ul class="list">${r.signed.map((a) => `<li class="doc"><span class="ic">✍️</span><div class="grow"><b>${esc(a.title)}</b>${a.archived ? ' <span class="pill">Archived</span>' : ''}
        <div class="meta">Version ${a.version}${a.version !== a.current_version ? ` (now version ${a.current_version})` : ''} · signed ${fmtTs(a.at)} as “${esc(a.typed_name)}”${a.initials ? ` · every page initialed “${esc(a.initials)}”` : ''}</div>
        ${a.admin_sign ? (a.admin_at ? `<div class="signed">✓ Signed for Mother Puppers ${fmtTs(a.admin_at)}</div>` : '<div class="unsigned">Waiting for a Mother Puppers signature</div>') : ''}</div>
        <div class="row">${a.admin_sign && !a.admin_at && id !== me.id ? `<button class="btn sm primary" data-csign="${a.doc_id}">Sign</button>` : ''}<a class="btn sm" href="${signedUrl(a.doc_id, id, a.version)}">⬇ ${a.admin_sign && !a.admin_at ? 'Employee-signed copy' : 'Download signed copy'}</a></div></li>`).join('')}</ul>` : '<p class="empty">Nothing signed yet.</p>'}</div>
    <div class="card"><div class="row"><h2>Montana MW-4</h2><span class="spacer"></span>
      <label class="check"><input type="checkbox" id="mw4Needed" ${r.mw4_not_needed ? '' : 'checked'}> Needs one</label></div>
      ${mw4List(r.mw4, { empty: r.mw4_not_needed ? 'Not needed (e.g. a contractor).' : 'No MW-4 on file yet.' })}</div>
    <div class="card"><div class="row"><h2>Form I-9</h2><span class="spacer"></span>
      <label class="check"><input type="checkbox" id="i9Needed" ${r.i9_not_needed ? '' : 'checked'}> Needs one here</label></div>
      ${i9List(r.i9, { admin: true, own: id === me.id, empty: r.i9_not_needed ? 'Not needed here (a contractor, or a paper I-9 is on file).' : 'No I-9 yet.' })}</div>
    ${ppScheduleCard(r)}`;
  $('i9Needed').onchange = async () => {
    try { await send('PUT', `/api/admin/i9/needed/${id}`, { needed: $('i9Needed').checked }); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
  $('mw4Needed').onchange = async () => {
    try { await send('PUT', `/api/admin/mw4/needed/${id}`, { needed: $('mw4Needed').checked }); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
  for (const b of v.querySelectorAll('[data-layout]')) b.onclick = () => { try { localStorage.setItem('hr_sched_layout', b.dataset.layout); } catch {} reload(); };
  if (schedLayout() === 'calendar') staffCalendar(id);
  if ($('ppName')) $('ppName').onchange = async () => {
    let name = $('ppName').value;
    if (name === '__other') {
      name = prompt('Their name exactly as it shows in PawPartner:', r.pawpartner_name || r.name || '');
      if (name === null || !name.trim()) { $('ppName').value = r.pawpartner_name || ''; return; }
    }
    try { await send('PUT', `/api/admin/staff/${id}/pawpartner`, { pawpartner_name: name.trim() }); toast('Saved'); reload(); } catch (err) { fail(err); }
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
  if ($('remindOne')) $('remindOne').onclick = () => sendReminder({ user_ids: [id] });
  $('aUp').onclick = () => uploadDialog(`/api/admin/staff/${id}/files`, { admin: true });
  wireExitCard(v, r, id);
  $('toPaperOne').onclick = () => paperDialog(id).catch(fail);
  wireTimeoff(v, r.timeoff.map((x) => ({ ...x, email: !!r.user.email })));
  wireCountersign(v, (b) => { const a = r.signed.find((x) => x.doc_id === Number(b.dataset.csign)); return { docId: a.doc_id, userId: id, title: a.title, name: r.user.name, initialPages: a.initial_pages, statement: a.sign_statement }; });
  wireDeletes(v);
}

// ================= Time off (2026-12-15) =================
// Everyone asks here; owners approve or deny (the employee gets an email). Approved time off
// shows on the work schedule (schedules.motherpuppers.net reads it from the HR database).
const toWhen = (r) => (r.start_date === r.end_date ? fmtD(r.start_date) : `${fmtD(r.start_date, d8(r.start_date).getUTCFullYear() !== d8(r.end_date).getUTCFullYear())} – ${fmtD(r.end_date)}`)
  + (r.start_time ? `, ${fmtT(r.start_time)} – ${fmtT(r.end_time)}` : '');
const toDays = (r) => { if (r.start_time) return 'part of the day'; const n = Math.round((d8(r.end_date) - d8(r.start_date)) / 864e5) + 1; return `${n} day${n === 1 ? '' : 's'}`; };
const TO_STATUS = { pending: 'Waiting', approved: 'Approved', denied: 'Not approved', cancelled: 'Cancelled' };
function toItem(r, { admin = false, who = false } = {}) {
  const past = r.end_date < me.today;
  const canCancel = ['pending', 'approved'].includes(r.status) && (admin || (r.user_id === me.id && !past));
  return `<li class="doc${past ? ' past' : ''}"><span class="ic">🌴</span><div class="grow">
    <div>${who ? `<a href="#staff/${r.user_id}"><b>${esc(r.name)}</b></a> · ` : ''}<b>${esc(toWhen(r))}</b> <span class="meta">(${toDays(r)})</span></div>
    <div class="meta"><span class="pill ${r.status}">${TO_STATUS[r.status]}</span> ${r.entered_by ? 'entered' : 'asked'} ${fmtTs(r.created_at)}${r.decided_at && r.status !== 'pending' ? ` · ${r.status === 'denied' ? 'answered' : 'approved'} by ${esc(r.decided_by_name || '')} ${fmtTs(r.decided_at)}` : ''}${r.status === 'cancelled' && r.cancelled_by_name ? ` · cancelled by ${esc(r.cancelled_by_name)}` : ''}</div>
    ${r.entered_by ? `<div class="meta">📝 From a paper request, entered by ${esc(r.entered_by_name || '')}</div>` : ''}
    ${admin && r.paper_file ? `<div class="meta"><a href="/api/admin/timeoff/${r.id}/paper" target="_blank" rel="noopener">📎 Copy of the paper</a> <span class="meta">(${esc(r.paper_name || '')}${r.paper_size ? `, ${kb(r.paper_size)}` : ''})</span></div>` : ''}
    ${r.reason ? `<div class="to-note">“${esc(r.reason)}”</div>` : ''}
    ${r.decision_note ? `<div class="to-note"><b>${esc(r.decided_by_name || 'Mother Puppers')}:</b> ${esc(r.decision_note)}</div>` : ''}
    ${admin && r.staff_email_error && ['approved', 'denied'].includes(r.status) ? `<div class="unsigned">Email to them failed: ${esc(r.staff_email_error)}</div>` : ''}
    </div><div class="row">
    ${admin && r.status !== 'approved' && r.status !== 'cancelled' ? `<button class="btn sm ok" data-todecide="${r.id}:approved">Approve</button>` : ''}
    ${admin && r.status === 'pending' ? `<button class="btn sm danger" data-todecide="${r.id}:denied">Deny</button>` : ''}
    ${admin && ['approved', 'denied'].includes(r.status) && r.staff_email_error ? `<button class="btn sm" data-toemail="${r.id}">✉ Resend</button>` : ''}
    ${admin ? (r.paper_file ? `<button class="btn sm" data-topaper="${r.id}" title="Replace the copy of the paper">📎 Replace</button><button class="btn sm danger" data-topaperdel="${r.id}" title="Remove the copy of the paper">Remove copy</button>` : `<button class="btn sm" data-topaper="${r.id}" title="Upload a scan or photo of the paper request">📎 Add copy</button>`) : ''}
    ${canCancel ? `<button class="btn sm" data-tocancel="${r.id}">Cancel</button>` : ''}</div></li>`;
}
function wireTimeoff(root, rows) {
  const find = (id) => rows.find((x) => x.id === Number(id));
  for (const b of root.querySelectorAll('[data-todecide]')) b.onclick = () => {
    const [id, status] = b.dataset.todecide.split(':');
    const r = find(id);
    const ok = status === 'approved';
    const mail = r.email === false ? `<p class="help">${esc(r.name)} has no email on file: they’ll see it on their Home page in the HR portal.</p>` : `<p class="help">${esc(r.name)} gets an email with your answer and this note.</p>`;
    dialog({
      title: `${ok ? 'Approve' : 'Deny'} time off`,
      html: `<p><b>${esc(r.name)}</b>: ${esc(toWhen(r))} (${toDays(r)})</p>${r.reason ? `<p class="to-note">“${esc(r.reason)}”</p>` : ''}
        <div class="f"><label>Note to ${esc(r.name)} <span class="meta">(optional)</span></label><textarea name="note" class="short" maxlength="1000" placeholder="${ok ? 'Enjoy!' : 'We’re short that weekend…'}"></textarea></div>
        ${mail}${ok ? '<p class="help">It goes on the work schedule as soon as you approve it.</p>' : ''}`,
      ok: ok ? 'Approve' : 'Deny', okClass: ok ? 'ok' : 'primary',
      async onOk(f) {
        const res = await send('POST', `/api/admin/timeoff/${r.id}/decide`, { status, note: val(f, 'note') });
        toast(`${ok ? 'Approved' : 'Denied'}${res.emailed ? ` · emailed ${r.name}` : res.no_email ? ` · ${r.name} has no email` : res.error ? ` · email failed: ${res.error}` : ''}`, res.emailed ? 2800 : 7000);
        reload();
      },
    });
  };
  for (const b of root.querySelectorAll('[data-tocancel]')) b.onclick = async () => {
    const r = find(b.dataset.tocancel);
    if (!confirm(`Cancel ${r.user_id === me.id ? 'your' : `${r.name}’s`} time off for ${toWhen(r)}?${r.status === 'approved' ? ' It comes off the work schedule.' : ''}`)) return;
    try { await send('POST', `/api/timeoff/${r.id}/cancel`); toast('Cancelled'); reload(); } catch (err) { fail(err); }
  };
  for (const b of root.querySelectorAll('[data-topaper]')) b.onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = PAPER_ACCEPT;
    inp.onchange = async () => {
      if (!inp.files[0]) return;
      const fd = new FormData(); fd.append('file', inp.files[0]);
      try { await send('POST', `/api/admin/timeoff/${b.dataset.topaper}/paper`, fd); toast('Copy saved'); reload(); } catch (err) { fail(err); }
    };
    inp.click();
  };
  for (const b of root.querySelectorAll('[data-topaperdel]')) b.onclick = async () => {
    if (!confirm('Remove the copy of the paper request? The time off itself stays.')) return;
    try { await send('DELETE', `/api/admin/timeoff/${b.dataset.topaperdel}/paper`); toast('Copy removed'); reload(); } catch (err) { fail(err); }
  };
  for (const b of root.querySelectorAll('[data-toemail]')) b.onclick = async () => {
    try { const res = await send('POST', `/api/admin/timeoff/${b.dataset.toemail}/email`); toast(res.emailed ? 'Emailed' : res.no_email ? 'They have no email on file' : `Email failed: ${res.error}`); reload(); } catch (err) { fail(err); }
  };
}
// Paper requests (2026-12-17): an owner types in a request handed in on paper, for any active
// login, decided on the spot (or left waiting), with an optional scan/photo of the paper.
const PAPER_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.gif,.doc,.docx,image/*';
async function paperDialog(presetId) {
  const staff = (await api('/api/admin/staff')).filter((s) => s.active);
  const t = me.today;
  const f = dialog({
    title: 'Enter a paper time-off request',
    html: `<div class="f">
      <label for="ppWho">Employee</label>
      <select name="user_id" id="ppWho" required><option value="">Pick…</option>${staff.map((s) => `<option value="${s.id}" ${s.id === presetId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <div class="two">
        <div><label for="ppStart">First day off</label><input type="date" id="ppStart" name="start_date" required min="${addDays(t, -366)}"></div>
        <div><label for="ppEnd">Last day off</label><input type="date" id="ppEnd" name="end_date" required min="${addDays(t, -366)}"></div>
      </div>
      <label class="check" id="ppPartRow"><input type="checkbox" name="part_day"> Only part of the day</label>
      <div class="two hidden" id="ppTimes">
        <div><label for="ppFrom">From</label><input type="time" id="ppFrom" name="start_time" step="1800"></div>
        <div><label for="ppTo">Until</label><input type="time" id="ppTo" name="end_time" step="1800"></div>
      </div>
      <label for="ppReason">Their note <span class="meta">(optional, as written on the paper)</span></label>
      <textarea id="ppReason" name="reason" class="short" maxlength="1000"></textarea>
      <label for="ppStatus">Answer</label>
      <select name="status" id="ppStatus"><option value="approved">Approved</option><option value="pending">Not answered yet (waiting)</option><option value="denied">Not approved</option></select>
      <div id="ppDecided">
        <label for="ppNote">Note to them <span class="meta">(optional)</span></label>
        <textarea id="ppNote" name="note" class="short" maxlength="1000"></textarea>
        <label class="check"><input type="checkbox" name="email"> Email them the answer <span class="meta" id="ppNoMail"></span></label>
      </div>
      <label for="ppFile">Copy of the paper <span class="meta">(optional: a scan or phone photo)</span></label>
      <input type="file" id="ppFile" name="file" accept="${PAPER_ACCEPT}">
      <p class="help">Approved time off goes on the work schedule right away. Tammie isn’t emailed about requests entered here.</p>
      </div>`,
    ok: 'Save',
    async onOk(form) {
      const fd = new FormData();
      for (const k of ['user_id', 'start_date', 'end_date', 'start_time', 'end_time', 'reason', 'status', 'note']) fd.append(k, val(form, k));
      fd.append('part_day', form.elements.part_day.checked ? '1' : '0');
      fd.append('email', form.elements.email.checked && val(form, 'status') !== 'pending' ? '1' : '0');
      if (form.elements.file.files[0]) fd.append('file', form.elements.file.files[0]);
      const res = await send('POST', '/api/admin/timeoff', fd);
      const nm = res.request.name;
      toast(`Saved ${nm}’s time off${res.emailed ? ` · emailed ${nm}` : res.no_email ? ` · ${nm} has no email` : res.error ? ` · email failed: ${res.error}` : ''}`, res.error || res.no_email ? 7000 : 2800);
      reload();
    },
  });
  const el = f.elements;
  const sync = () => {
    const one = el.start_date.value && (!el.end_date.value || el.end_date.value === el.start_date.value);
    $('ppPartRow').classList.toggle('hidden', !one);
    if (!one) el.part_day.checked = false;
    $('ppTimes').classList.toggle('hidden', !el.part_day.checked);
    el.start_time.required = el.end_time.required = el.part_day.checked;
    $('ppDecided').classList.toggle('hidden', el.status.value === 'pending');
    const s = staff.find((x) => x.id === Number(el.user_id.value));
    const noMail = s && !s.email;
    el.email.disabled = !!noMail;
    if (noMail) el.email.checked = false;
    $('ppNoMail').textContent = noMail ? `(${s.name} has no email on file)` : '';
  };
  el.start_date.onchange = () => {
    const s = el.start_date.value;
    if (s && (!el.end_date.value || el.end_date.value < s)) el.end_date.value = s;
    el.end_date.min = s || addDays(t, -366);
    sync();
  };
  el.end_date.onchange = sync; el.part_day.onchange = sync; el.status.onchange = sync; el.user_id.onchange = sync; sync();
}
const toList = (rows, opts, empty) => (rows.length ? `<ul class="list">${rows.map((r) => toItem(r, opts)).join('')}</ul>` : `<p class="empty">${empty}</p>`);

VIEWS.timeoff = { async render(v) {
  const r = await api('/api/timeoff');
  const a = me.is_admin ? await api('/api/admin/timeoff') : null;
  const t = me.today;
  v.innerHTML = `
    ${a ? `<div class="card"><div class="row"><h2>Waiting for an answer</h2><span class="spacer"></span><button class="btn small" id="toPaper">+ Enter a paper request</button></div>
      ${toList(a.pending, { admin: true, who: true }, 'No requests waiting.')}
      ${a.email_ready ? '' : '<p class="help">Staff email isn’t set up, so people won’t get an email with your answer.</p>'}</div>` : ''}
    <div class="grid" style="margin-top:16px">
      <div class="card"><h2>Ask for time off</h2>
        <form class="f" id="toForm" autocomplete="off">
          <div class="two">
            <div><label for="toStart">First day off</label><input type="date" id="toStart" name="start_date" required min="${addDays(t, -30)}"></div>
            <div><label for="toEnd">Last day off</label><input type="date" id="toEnd" name="end_date" required min="${addDays(t, -30)}"></div>
          </div>
          <label class="check" id="toPartRow"><input type="checkbox" name="part_day" id="toPart"> Only part of the day</label>
          <div class="two hidden" id="toTimes">
            <div><label for="toFrom">From</label><input type="time" id="toFrom" name="start_time" step="1800"></div>
            <div><label for="toTo">Until</label><input type="time" id="toTo" name="end_time" step="1800"></div>
          </div>
          <label for="toReason">Note for Tammie <span class="meta">(optional)</span></label>
          <textarea id="toReason" name="reason" class="short" maxlength="1000"></textarea>
          <div class="err" id="toErr"></div>
          <button class="btn primary" type="submit" style="margin-top:8px">Send request</button>
        </form></div>
      <div class="card"><h2>My time off</h2>${toList(r.mine, {}, 'You haven’t asked for any time off yet.')}</div>
    </div>
    ${a ? `<div class="card"><h2>Answered <span class="meta">(still to come, and the last 60 days)</span></h2>${toList(a.decided, { admin: true, who: true }, 'Nothing yet.')}</div>` : ''}`;
  const f = $('toForm');
  const sync = () => {
    const one = f.elements.start_date.value && (!f.elements.end_date.value || f.elements.end_date.value === f.elements.start_date.value);
    $('toPartRow').classList.toggle('hidden', !one);
    if (!one) f.elements.part_day.checked = false;
    $('toTimes').classList.toggle('hidden', !f.elements.part_day.checked);
    f.elements.start_time.required = f.elements.end_time.required = f.elements.part_day.checked;
  };
  f.elements.start_date.onchange = () => {
    const s = f.elements.start_date.value;
    if (s && (!f.elements.end_date.value || f.elements.end_date.value < s)) f.elements.end_date.value = s;
    f.elements.end_date.min = s || addDays(t, -30);
    sync();
  };
  f.elements.end_date.onchange = sync; f.elements.part_day.onchange = sync; sync();
  f.onsubmit = async (e) => {
    e.preventDefault();
    $('toErr').textContent = '';
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await send('POST', '/api/timeoff', { start_date: val(f, 'start_date'), end_date: val(f, 'end_date'), part_day: f.elements.part_day.checked,
        start_time: val(f, 'start_time'), end_time: val(f, 'end_time'), reason: val(f, 'reason') });
      toast('Request sent to Tammie');
      reload();
    } catch (err) { if (err.message !== 'Not signed in') $('toErr').textContent = err.message; } finally { btn.disabled = false; }
  };
  if ($('toPaper')) $('toPaper').onclick = () => paperDialog().catch(fail);
  wireTimeoff(v, [...r.mine, ...(a ? [...a.pending, ...a.decided] : [])]);
} };

// ================= Notices (2026-12-15) =================
// Owners write notices here; staff read and acknowledge them on The Pack
// (thepack.motherpuppers.net). Every acknowledgment emails Tammie.
const PACK_URL = 'https://thepack.motherpuppers.net/';
function noticeDialog(n, staff) {
  const some = !!(n && !n.assign_all);
  const chosen = new Set(n ? n.picked : []);
  const f = dialog({
    title: n ? 'Edit notice' : 'New notice',
    html: `<div class="f">
      <label for="ntTitle">Title</label><input type="text" id="ntTitle" name="title" maxlength="150" required value="${esc(n ? n.title : '')}" placeholder="Holiday hours">
      <label for="ntBody">Notice</label><textarea id="ntBody" name="body" maxlength="5000" required rows="8">${esc(n ? n.body : '')}</textarea>
      <label>For</label>
      <div class="row assign">
        <label class="check"><input type="radio" name="assign" value="all" ${some ? '' : 'checked'}> Everyone</label>
        <label class="check"><input type="radio" name="assign" value="some" ${some ? 'checked' : ''}> Only certain people</label>
      </div>
      <div class="picklist ${some ? '' : 'hidden'}" id="ntPick">${staff.map((p) => `<label class="check"><input type="checkbox" name="who" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}><span class="dot" style="background:${esc(p.color)}"></span>${esc(p.name)}</label>`).join('')}</div>
      <p class="help">It shows on The Pack for every active login${some ? '' : ''} except the owners. They open it and click <b>Acknowledge</b>; Tammie gets an email each time.${n ? ' <b>Changing the title or wording asks everyone to acknowledge again.</b>' : ''}</p>
    </div>`,
    ok: n ? 'Save' : 'Post notice',
    async onOk(form) {
      const all = form.querySelector('input[name="assign"]:checked').value === 'all';
      const body = { title: val(form, 'title'), body: val(form, 'body'), assign_all: all, user_ids: [...form.querySelectorAll('input[name="who"]:checked')].map((c) => Number(c.value)) };
      await send(n ? 'PUT' : 'POST', n ? `/api/admin/notices/${n.id}` : '/api/admin/notices', body);
      toast(n ? 'Saved' : 'Posted on The Pack');
      reload();
    },
  });
  for (const r of f.querySelectorAll('input[name="assign"]')) r.onchange = () => $('ntPick').classList.toggle('hidden', f.querySelector('input[name="assign"]:checked').value === 'all');
}
function noticeCard(n, focus) {
  const pct = n.total ? Math.round((n.acked / n.total) * 100) : 0;
  const waiting = n.people.filter((p) => !p.ack_at);
  return `<div class="card notice${n.archived ? ' archived' : ''}${focus ? ' focus' : ''}" id="notice-${n.id}">
    <div class="row"><h2>${esc(n.title)}</h2>${n.archived ? '<span class="pill">Taken down</span>' : ''}<span class="spacer"></span>
      <button class="btn sm" data-ntedit="${n.id}">Edit</button>
      ${n.archived ? `<button class="btn sm" data-ntarch="${n.id}">Put back</button>` : ''}
      <button class="btn sm danger" data-ntdel="${n.id}">Delete</button></div>
    <div class="meta">Posted by ${esc(n.by)} ${fmtTs(n.created_at)}${n.version > 1 ? ` · wording changed ${fmtTs(n.updated_at)} by ${esc(n.updated_by_name || '')} (version ${n.version})` : ''} · for ${n.assign_all ? 'everyone' : esc(n.people.map((p) => p.name).join(', '))}</div>
    <div class="notice-body">${esc(n.body)}</div>
    <div class="ackbar" title="${n.acked} of ${n.total} acknowledged"><span style="width:${pct}%"></span></div>
    <div class="row"><b>${n.acked} of ${n.total} acknowledged</b>${!n.archived && !waiting.length && n.total ? ' <span class="signed">✓ everyone</span>' : ''}</div>
    <ul class="ack-people">${n.people.map((p) => `<li class="${p.ack_at ? 'yes' : p.opened_at ? 'opened' : 'no'}"><span class="dot" style="background:${esc(p.color)}"></span><b>${esc(p.name)}</b>
      <span class="meta">${p.ack_at ? `✓ acknowledged ${fmtTs(p.ack_at)}` : p.opened_at ? `opened ${fmtTs(p.opened_at)}, not acknowledged` : 'not opened yet'}</span></li>`).join('')}</ul>
  </div>`;
}
VIEWS.notices = { admin: true, async render(v, arg) {
  const r = await api('/api/admin/notices');
  const live = r.notices.filter((n) => !n.archived), down = r.notices.filter((n) => n.archived);
  v.innerHTML = `<div class="row" style="margin-bottom:12px"><h2 style="margin:0">Notices</h2><span class="spacer"></span><a class="btn small" href="${PACK_URL}" target="_blank" rel="noopener">Open The Pack</a><button class="btn primary" id="ntNew">+ New notice</button></div>
    <p class="help" style="margin:-4px 0 14px">Notices show on The Pack with a count of unread ones in the corner, and stay there for good, read or not. Staff open one and click Acknowledge; Tammie gets an email each time.${r.email_ready ? '' : ' <span class="unsigned">Email isn’t set up on the server, so no emails will go out.</span>'}</p>
    ${live.map((n) => noticeCard(n, arg === String(n.id))).join('') || '<div class="card"><p class="empty">No notices yet. Click “+ New notice” to post one.</p></div>'}
    ${down.length ? `<h2 style="margin-top:24px">Taken down</h2>${down.map((n) => noticeCard(n, arg === String(n.id))).join('')}` : ''}`;
  $('ntNew').onclick = () => noticeDialog(null, r.staff);
  const find = (id) => r.notices.find((n) => n.id === Number(id));
  for (const b of v.querySelectorAll('[data-ntedit]')) b.onclick = () => noticeDialog(find(b.dataset.ntedit), r.staff);
  for (const b of v.querySelectorAll('[data-ntarch]')) b.onclick = async () => {
    const n = find(b.dataset.ntarch);
    try { await send('PUT', `/api/admin/notices/${n.id}/archive`, { archived: !n.archived }); toast(n.archived ? 'Back on The Pack' : 'Taken down from The Pack'); reload(); } catch (err) { fail(err); }
  };
  for (const b of v.querySelectorAll('[data-ntdel]')) b.onclick = async () => {
    const n = find(b.dataset.ntdel);
    if (!confirm(`Delete “${n.title}”?\n\nIt disappears from The Pack for everyone, and its acknowledgments are deleted for good. Only do this for a notice posted by mistake.`)) return;
    try { await send('DELETE', `/api/admin/notices/${n.id}`); toast('Deleted'); reload(); } catch (err) { fail(err); }
  };
  if (arg && $(`notice-${arg}`)) $(`notice-${arg}`).scrollIntoView({ block: 'start' });
} };

// ================= Exit Feedback Form (2026-12-15) =================
// Owners give it to someone from their staff page; that person fills it in on the Exit form tab.
const exitPdf = (id, dl) => `/api/exit/${id}/pdf${dl ? '?dl=1' : ''}`;
function exitCard(r, id) {
  const rows = r.exit || [];
  const open = rows.find((x) => !x.submitted_at);
  const noAccess = !(r.user.is_admin || (r.user.apps || []).includes('hr')) || !r.user.active;
  return `<div class="card"><div class="row"><h2>Exit feedback form</h2><span class="spacer"></span>${open ? '' : '<button class="btn small" id="exitGive">Give exit form</button>'}</div>
    ${noAccess && !rows.length ? '<p class="help">They need an active login with HR portal access to fill it out.</p>' : ''}
    ${rows.length ? `<ul class="list">${rows.map((x) => `<li class="doc"><span class="ic">📝</span><div class="grow">
      ${x.submitted_at ? `<b>Filled out ${fmtTs(x.submitted_at)}</b><div class="meta">Name given: “${esc(x.name)}” · given ${fmtTs(x.assigned_at)} by ${esc(x.assigned_by_name)}</div>`
        : `<b class="unsigned">Not filled out yet</b><div class="meta">Given ${fmtTs(x.assigned_at)} by ${esc(x.assigned_by_name)}</div>`}
      ${x.note ? `<div class="meta">Note: ${esc(x.note)}</div>` : ''}</div>
      <div class="row">${x.submitted_at ? `<button class="btn sm primary" data-exitview="${x.id}">Read answers</button><a class="btn sm" href="${exitPdf(x.id)}" target="_blank" rel="noopener">PDF</a><a class="btn sm" href="${exitPdf(x.id, 1)}">⬇</a>`
        : `${r.email_ready && r.user.email ? '<button class="btn sm" data-exitremind>Email a reminder</button>' : ''}<button class="btn sm danger" data-exittake="${x.id}">Take back</button>`}</div></li>`).join('')}</ul>`
      : '<p class="empty">Not given. Give it to someone who is leaving; they fill it out on an Exit form tab in the HR portal.</p>'}</div>`;
}
function wireExitCard(v, r, id) {
  if ($('exitGive')) $('exitGive').onclick = () => dialog({
    title: `Give ${r.user.name} the exit feedback form`,
    html: `<p>${esc(r.user.name)} gets an <b>Exit form</b> tab and a reminder on their Home page. You and Tammie can read the answers here once they send it.</p>
      <div class="f"><label>Note for owners (optional, e.g. last day)</label><input type="text" name="note" maxlength="300"></div>
      ${r.user.email && r.email_ready ? `<label class="check"><input type="checkbox" name="email" checked> Email ${esc(r.user.name)} that it’s waiting</label>` : `<p class="help">${r.user.email ? 'Staff email isn’t set up, so' : 'They have no email on file, so'} no email will be sent: let them know in person.</p>`}`,
    ok: 'Give exit form',
    async onOk(f) {
      const out = await send('POST', `/api/admin/staff/${id}/exit`, { note: val(f, 'note'), email: !!(f.elements.email && f.elements.email.checked) });
      toast(out.no_access ? 'Given, but they can’t sign in to the HR portal yet' : out.emailed && out.emailed.sent.length ? 'Given and emailed' : 'Given');
      reload();
    },
  });
  for (const b of v.querySelectorAll('[data-exittake]')) b.onclick = async () => {
    if (!confirm(`Take the exit form back from ${r.user.name}? Their tab and reminder go away.`)) return;
    try { await send('DELETE', `/api/admin/exit/${b.dataset.exittake}`); toast('Taken back'); reload(); } catch (err) { fail(err); }
  };
  for (const b of v.querySelectorAll('[data-exitremind]')) b.onclick = () => sendReminder({ user_ids: [id] });
  for (const b of v.querySelectorAll('[data-exitview]')) b.onclick = async () => {
    try {
      const x = r.exit.find((e) => e.id === Number(b.dataset.exitview));
      const { form } = await api('/api/exit');
      dialog({ title: `Exit feedback: ${r.user.name}`, html: `<p class="meta">Filled out ${fmtTs(x.submitted_at)} · Name: “${esc(x.name)}”</p>${exitAnswersHtml(form, x.answers)}
        <div class="row"><a class="btn sm" href="${exitPdf(x.id)}" target="_blank" rel="noopener">Open as PDF</a></div>`, ok: null, cancel: 'Close' });
      wide(true);
    } catch (err) { fail(err); }
  };
}
// Read-only answers, in the paper form's order.
function exitAnswersHtml(form, a) {
  a = a || {};
  const blank = '<span class="meta">(no answer)</span>';
  const textA = (t) => (t ? `<div class="exit-a">${esc(t)}</div>` : `<div class="exit-a">${blank}</div>`);
  return form.sections.map((s) => `<h3 class="exit-sec">${esc(s.title)}</h3>${s.items.map((it) => {
    const q = `<div class="exit-q">${it.n}. ${esc(it.q)}${it.hint ? ` <span class="meta">${esc(it.hint)}</span>` : ''}</div>`;
    if (it.type === 'text') return q + textA(a[it.key]);
    if (it.type === 'reasons') {
      const picked = [...(a.reasons || []), ...(a.other ? [`Other: ${a.other}`] : [])];
      return q + (picked.length ? `<ul class="exit-picked">${picked.map((t) => `<li>☑ ${esc(t)}</li>`).join('')}</ul>` : `<div class="exit-a">${blank}</div>`);
    }
    if (it.type === 'ratings') return q + `<div class="scroll"><table class="t exit-rate"><tr><th></th>${[1, 2, 3, 4, 5].map((n) => `<th>${n}</th>`).join('')}</tr>
      ${form.ratings.map(([k, label]) => `<tr><td>${esc(label)}</td>${[1, 2, 3, 4, 5].map((n) => `<td>${(a.ratings || {})[k] === n ? '●' : '<span class="meta">○</span>'}</td>`).join('')}</tr>`).join('')}</table></div>`;
    if (it.type === 'yesno') return q + `<div class="exit-a">${a.recommend ? (a.recommend === 'yes' ? 'Yes' : 'No') : blank}</div>`;
    return '';
  }).join('')}`).join('');
}

VIEWS.exit = { async render(v) {
  const r = await api('/api/exit');
  const F = r.form;
  if (!r.open) {
    v.innerHTML = `<div class="card"><h2>${esc(F.title)}</h2>${r.mine.length
      ? `<p>Thank you — your feedback was sent${r.mine.length === 1 ? ` on ${fmtTs(r.mine[0].submitted_at)}` : ''}. ${esc(F.closing)}</p>
        <ul class="list">${r.mine.map((x) => `<li class="doc"><span class="ic">📝</span><div class="grow"><b>Sent ${fmtTs(x.submitted_at)}</b></div><a class="btn sm" href="${exitPdf(x.id)}" target="_blank" rel="noopener">My copy (PDF)</a></li>`).join('')}</ul>`
      : '<p class="empty">There’s no exit form for you to fill out.</p>'}</div>`;
    return;
  }
  const KEY = `hr_exit_draft_${me.id}_${r.open.id}`;
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  const d = (k, dflt = '') => (draft[k] != null ? draft[k] : dflt);
  const ta = (k) => `<textarea name="${k}" class="short" maxlength="4000">${esc(d(k))}</textarea>`;
  const item = (it) => {
    const q = `<label class="exit-q" ${it.type === 'text' ? `for="ex_${it.key}"` : ''}>${it.n}. ${esc(it.q)}${it.hint ? ` <span class="meta">${esc(it.hint)}</span>` : ''}</label>`;
    if (it.type === 'text') return q + ta(it.key).replace('<textarea ', `<textarea id="ex_${it.key}" `);
    if (it.type === 'reasons') return `<fieldset class="exit-fs"><legend class="exit-q">${it.n}. ${esc(it.q)} <span class="meta">${esc(it.hint)}</span></legend>
      ${F.reasons.map((t) => `<label class="check"><input type="checkbox" name="reasons" value="${esc(t)}" ${(d('reasons', []) || []).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
      <label class="check exit-other"><span>Other:</span><input type="text" name="other" maxlength="300" value="${esc(d('other'))}"></label></fieldset>`;
    if (it.type === 'ratings') return `<fieldset class="exit-fs"><legend class="exit-q">${it.n}. ${esc(it.q)} <span class="meta">${esc(it.hint)}</span></legend>
      <div class="scroll"><table class="t exit-rate"><tr><th></th>${[1, 2, 3, 4, 5].map((n) => `<th>${n}</th>`).join('')}</tr>
      ${F.ratings.map(([k, label]) => `<tr><td>${esc(label)}</td>${[1, 2, 3, 4, 5].map((n) => `<td><input type="radio" name="rate_${k}" value="${n}" aria-label="${esc(label)}: ${n}" ${Number((d('ratings', {}) || {})[k]) === n ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
      </table></div></fieldset>`;
    if (it.type === 'yesno') return `<fieldset class="exit-fs"><legend class="exit-q">${it.n}. ${esc(it.q)}</legend>
      <div class="row">${[['yes', 'Yes'], ['no', 'No']].map(([val, label]) => `<label class="check"><input type="radio" name="recommend" value="${val}" ${d('recommend') === val ? 'checked' : ''}> ${label}</label>`).join('')}</div></fieldset>`;
    return '';
  };
  v.innerHTML = `<div class="card exit-form"><h2>${esc(F.title)}</h2><p>${esc(F.intro)}</p>
    <form class="f" id="exitForm" autocomplete="off">
      <label for="ex_name">Name</label><input type="text" id="ex_name" name="name" maxlength="120" required value="${esc(d('name', r.prefill_name))}">
      ${F.sections.map((s) => `<h3 class="exit-sec">${esc(s.title)}</h3>${s.items.map(item).join('')}`).join('')}
      <p class="exit-closing">${esc(F.closing)}</p>
      <p class="help">Every question is optional. Only Mother Puppers’ owners will see your answers. Your answers are kept on this device until you send them, in case you need to come back.</p>
      <div class="err" id="exitErr"></div>
      <button class="btn primary" type="submit" id="exitSend">Send my feedback</button>
    </form></div>`;
  const f = $('exitForm');
  const collect = () => ({
    name: f.elements.name.value,
    reasons: [...f.querySelectorAll('input[name="reasons"]:checked')].map((c) => c.value),
    other: f.elements.other.value,
    ratings: Object.fromEntries(F.ratings.map(([k]) => [k, Number((f.querySelector(`input[name="rate_${k}"]:checked`) || {}).value) || null]).filter(([, n]) => n)),
    recommend: (f.querySelector('input[name="recommend"]:checked') || {}).value || '',
    ...Object.fromEntries(F.sections.flatMap((s) => s.items).filter((it) => it.type === 'text').map((it) => [it.key, f.elements[it.key].value])),
  });
  f.addEventListener('input', () => { try { localStorage.setItem(KEY, JSON.stringify(collect())); } catch {} });
  f.addEventListener('change', () => { try { localStorage.setItem(KEY, JSON.stringify(collect())); } catch {} });
  f.onsubmit = async (e) => {
    e.preventDefault();
    $('exitErr').textContent = '';
    if (!confirm('Send your feedback? You can’t change it after it’s sent.')) return;
    $('exitSend').disabled = true;
    try {
      await send('POST', '/api/exit', collect());
      try { localStorage.removeItem(KEY); } catch {}
      toast('Thank you!');
      me.exit = 'done';
      reload();
    } catch (err) { if (err.message !== 'Not signed in') $('exitErr').textContent = err.message; $('exitSend').disabled = false; }
  };
} };

// ================= Montana MW-4 (state withholding), added 2026-12-08 =================
const MW4_INFO = 'https://revenue.mt.gov/publications/montana-employees-withholding-allowance-and-exemption-certificate-form-mw-4';
const mw4Url = (id, dl) => `/api/mw4/${id}/pdf${dl ? '?dl=1' : ''}`;
const mw4List = (rows, { empty = 'Nothing yet.' } = {}) => rows.length ? `<ul class="list">${rows.map((r, i) => `<li class="doc"><span class="ic">🧾</span>
    <div class="grow"><b>MW-4 signed ${fmtTs(r.signed_at)}</b>${i === 0 ? ' <span class="pill approved">Current</span>' : ' <span class="pill">Replaced</span>'}
    <div class="meta">Signed as “${esc(r.typed_name)}” · SSN ending ${esc(r.ssn_last4)} · ${esc(r.form_version)}</div></div>
    <div class="row"><a class="btn sm" href="${mw4Url(r.id)}" target="_blank" rel="noopener">Open</a><a class="btn sm" href="${mw4Url(r.id, true)}">⬇ Download</a></div></li>`).join('')}</ul>`
  : `<p class="empty">${esc(empty)}</p>`;

const radio = (name, value, cur, label, help) => `<label class="opt"><input type="radio" name="${name}" value="${value}" ${cur === value ? 'checked' : ''}>
  <span>${label}${help ? `<span class="help">${help}</span>` : ''}</span></label>`;

function mw4Form(p) {
  const v = (k) => esc(p && p[k] != null ? p[k] : '');
  const ws = (p && p.ws) || {};
  return `<form class="f mw4" id="mw4Form" autocomplete="off">
    <h3>Your information</h3>
    <div class="two">
      <div><label>First name and middle initial</label><input type="text" name="first" maxlength="60" required value="${v('first')}"></div>
      <div><label>Last name</label><input type="text" name="last" maxlength="60" required value="${v('last')}"></div>
    </div>
    <label>Social Security Number</label>
    <input type="text" name="ssn" inputmode="numeric" maxlength="11" autocomplete="off" ${p && p.ssn_last4 ? `placeholder="On file: •••-••-${esc(p.ssn_last4)} (leave blank to keep)"` : 'required placeholder="123-45-6789"'}>
    <label>Physical address</label><input type="text" name="address" maxlength="120" required value="${v('address')}">
    <div class="three">
      <div><label>City</label><input type="text" name="city" maxlength="60" required value="${v('city')}"></div>
      <div><label>State</label><input type="text" name="state" maxlength="2" required value="${v('state') || 'MT'}"></div>
      <div><label>ZIP code</label><input type="text" name="zip" inputmode="numeric" maxlength="10" required value="${v('zip')}"></div>
    </div>

    <h3>1–2. Filing status</h3>
    <p class="help">Pick the federal filing status you will use when you file your tax return.</p>
    <div class="opts">
      ${radio('status', '1a', p ? p.status : '1a', '1a. Single or married filing separately', 'If you have more than one job, also fill in the Multiple Jobs Worksheet below.')}
      ${radio('status', '1b', p && p.status, '1b. Married filing jointly or qualifying surviving spouse', 'If you and your spouse have more than one job between you, see line 2.')}
      ${radio('status', '1c', p && p.status, '1c. Head of household')}
      ${radio('status', '2', p && p.status, '2. Married filing jointly with both spouses working', 'Only if you and your spouse both work and earn similar amounts. If one earns a lot more, or either of you has several jobs, pick 1b and use the worksheet instead.')}
      ${radio('status', '', p ? p.status : '1a', 'Leave lines 1 and 2 blank', 'Only if you fill in line 4, or claim exemption c or d.')}
    </div>

    <details class="sub" ${ws.l1 || ws.l2a || ws.l2b ? 'open' : ''}><summary><b>Multiple Jobs Worksheet</b> <span class="meta">— if you have more than one job, or 1b with both spouses working</span></summary>
      <p class="help">Fill this in on the MW-4 for your highest-paying job. The amounts in lines 1, 2a and 2b come from the tables on pages 5–6 of the <a href="${MW4_INFO}" target="_blank" rel="noopener">state's MW-4 instructions</a>.</p>
      <label>1. Two jobs: amount from the table</label><input type="text" name="ws_l1" inputmode="decimal" value="${esc(ws.l1 || '')}" placeholder="$">
      <div class="two">
        <div><label>2a. Three jobs: two highest-paying</label><input type="text" name="ws_l2a" inputmode="decimal" value="${esc(ws.l2a || '')}" placeholder="$"></div>
        <div><label>2b. Three jobs: with the third</label><input type="text" name="ws_l2b" inputmode="decimal" value="${esc(ws.l2b || '')}" placeholder="$"></div>
      </div>
      <label>3. Pay periods a year for the highest-paying job <span class="meta">(weekly 52, every other week 26, monthly 12)</span></label>
      <input type="text" name="ws_l3" inputmode="numeric" value="${esc(ws.l3 || '')}">
      <p class="help" id="wsOut"></p>
    </details>

    <h3>3. Extra withholding</h3>
    <label>Any extra amount you want withheld each pay period <span class="meta">(optional)</span></label>
    <input type="text" name="extra" inputmode="decimal" value="${v('extra')}" placeholder="$">

    <details class="sub" ${p && p.specified ? 'open' : ''}><summary><b>4. Specified withholding</b> <span class="meta">— most employees leave this blank</span></summary>
      <p class="help">Withhold only this amount each pay period instead of the standard calculation. <b>If you fill this in, leave lines 1, 2 and 3 blank.</b> It could mean too little tax is withheld and you owe when you file.</p>
      <input type="text" name="specified" inputmode="decimal" value="${v('specified')}" placeholder="$">
    </details>

    <details class="sub" ${p && p.exempt ? 'open' : ''}><summary><b>5. Exemption from Montana withholding</b> <span class="meta">— most people leave this blank</span></summary>
      <div class="opts">
        ${radio('exempt', '', p ? p.exempt || '' : '', 'Not exempt')}
        ${radio('exempt', 'a', p && p.exempt, 'a. I am an enrolled member of a registered tribe, I live on the reservation of that tribe, and I earn wages from work performed on that reservation.', 'You must also complete line 1 or 2.')}
        ${radio('exempt', 'b', p && p.exempt, 'b. I am a member of the Reserve or National Guard and my pay is earned under U.S.C. Title 10.', 'You must also complete line 1 or 2.')}
        ${radio('exempt', 'c', p && p.exempt, 'c. I am a North Dakota resident.')}
        ${radio('exempt', 'd', p && p.exempt, 'd. I am a resident of another state living in Montana solely to be with my spouse, who is a resident of the same state and a member of the U.S. armed forces assigned to a military location in Montana.')}
      </div>
    </details>

    <h3>Sign</h3>
    <p class="statement">Under penalty of false swearing, I declare that I have examined this certificate and, to the best of my knowledge and belief, it is true, correct, and complete.</p>
    <label>Type your full name as your signature</label>
    <input type="text" name="typed_name" maxlength="120" required autocomplete="off">
    <label class="check"><input type="checkbox" name="agree" required> I agree that typing my name is my signature on this Form MW-4.</label>
    <div class="err" id="mw4Err"></div>
    <div class="row end"><button class="btn" type="button" id="mw4Cancel">Cancel</button><button class="btn primary" type="submit">Sign and send to Mother Puppers</button></div>
  </form>`;
}

function wireMw4Form(v, { onDone, onCancel }) {
  const f = $('mw4Form');
  const n = (x) => Number(String(x || '').replace(/[$,\s]/g, '')) || 0;
  const wsCalc = () => {
    const l2c = n(f.elements.ws_l2a.value) + n(f.elements.ws_l2b.value);
    const annual = l2c || n(f.elements.ws_l1.value);
    const per = n(f.elements.ws_l3.value);
    $('wsOut').innerHTML = annual && per
      ? `${l2c ? `2c. $${l2c.toFixed(2)} · ` : ''}4. <b>$${(annual / per).toFixed(2)}</b> a pay period. <button class="btn sm" type="button" id="wsUse">Put it on line 3</button>`
      : annual ? 'Enter line 3 to work out line 4.' : '';
    if ($('wsUse')) $('wsUse').onclick = () => { f.elements.extra.value = (annual / per).toFixed(2); toast('Line 3 updated: add any other extra amount yourself'); };
  };
  for (const k of ['ws_l1', 'ws_l2a', 'ws_l2b', 'ws_l3']) f.elements[k].addEventListener('input', wsCalc);
  wsCalc();
  $('mw4Cancel').onclick = onCancel;
  f.onsubmit = async (e) => {
    e.preventDefault();
    $('mw4Err').textContent = '';
    const body = Object.fromEntries(['first', 'last', 'ssn', 'address', 'city', 'state', 'zip', 'extra', 'specified', 'ws_l1', 'ws_l2a', 'ws_l2b', 'ws_l3', 'typed_name'].map((k) => [k, f.elements[k].value]));
    body.status = (f.querySelector('input[name="status"]:checked') || {}).value || '';
    body.exempt = (f.querySelector('input[name="exempt"]:checked') || {}).value || '';
    body.agree = f.elements.agree.checked;
    const b = f.querySelector('button[type="submit"]'); b.disabled = true;
    try { await send('POST', '/api/mw4', body); toast('Signed — thank you!'); onDone(); }
    catch (err) { if (err.message !== 'Not signed in') { $('mw4Err').textContent = err.message; $('mw4Err').scrollIntoView({ block: 'center' }); } }
    finally { b.disabled = false; }
  };
}

VIEWS.mw4 = { async render(v, arg) {
  const r = await api('/api/mw4');
  const filling = arg === 'new' || (!me.is_admin && !r.mine.length && !r.not_needed);
  let html = '';
  if (!r.enabled) html = '<div class="card"><p class="err">MW-4 forms aren’t set up yet. Please tell Tammie.</p></div>';
  else if (filling) {
    html = `<div class="card"><h2>Montana MW-4 <span class="meta">— Employee’s Withholding and Exemption Certificate</span></h2>
      <p class="help">This tells Mother Puppers how much Montana income tax to take out of your pay. It fills in the state’s official ${esc(r.form_version)} form, which you can download once you sign. Questions? See the <a href="${MW4_INFO}" target="_blank" rel="noopener">Department of Revenue’s instructions</a>. Your Social Security Number is stored encrypted and only owners can open your form.</p>
      ${mw4Form(r.prefill)}</div>`;
  } else {
    html = `<div class="card"><div class="row"><h2>My Montana MW-4</h2><span class="spacer"></span><a class="btn small primary" href="#mw4/new">${r.mine.length ? 'Fill out a new one' : 'Fill one out'}</a></div>
      <p class="help" style="margin-top:-6px">Fill out a new one if your filing status, jobs or extra withholding change. The state suggests a new one every year.</p>
      ${mw4List(r.mine, { empty: r.not_needed ? 'Mother Puppers doesn’t need an MW-4 from you.' : 'Not filled out yet.' })}</div>`;
  }
  if (me.is_admin && !filling) html += await mw4Admin();
  v.innerHTML = html;
  if (filling && r.enabled) wireMw4Form(v, { onDone: () => { location.hash = 'mw4'; reload(); }, onCancel: () => { if (location.hash === '#mw4/new') history.back(); else location.hash = 'home'; } });
  if (me.is_admin && !filling) wireMw4Admin(v);
} };

let mw4AdminData = null;
async function mw4Admin() {
  const a = mw4AdminData = await api('/api/admin/mw4');
  const e = a.employer || {};
  const ef = (k, label, extra = '') => `<div><label>${label}</label><input type="text" name="${k}" value="${esc(e[k] || '')}" ${extra}></div>`;
  const rows = a.staff.map((s) => `<tr><td><span class="dot" style="background:${esc(s.color)}"></span><a href="#staff/${s.id}">${esc(s.name)}</a></td>
    <td>${s.latest ? `<span class="signed">✓ ${fmtTs(s.latest.signed_at)}</span>` : s.not_needed ? '<span class="meta">not needed</span>' : `<span class="unsigned">not yet</span>${s.email ? '' : ' <span class="pill pending">no email</span>'}`}</td>
    <td>${s.latest ? `<a class="btn sm" href="${mw4Url(s.latest.id)}" target="_blank" rel="noopener">Open</a> <a class="btn sm" href="${mw4Url(s.latest.id, true)}">⬇</a>` : ''}</td>
    <td><label class="check"><input type="checkbox" data-needed="${s.id}" ${s.not_needed ? '' : 'checked'}> Needs one</label></td></tr>`).join('');
  return `<div class="card"><h2>Everyone’s MW-4 <span class="meta">(admins only)</span></h2>
      <p class="help" style="margin-top:-6px">Untick “Needs one” for anyone who doesn’t get a paycheck from Mother Puppers (contractors); they won’t be asked. Older forms are on each person’s staff page.</p>
      ${a.email_ready && a.staff.some((s) => !s.latest && !s.not_needed) ? '<button class="btn sm" type="button" id="remindMw4">✉ Email a reminder to everyone who still needs one</button>' : ''}
      <div class="scroll"><table class="t"><tr><th>Name</th><th>Current MW-4</th><th></th><th></th></tr>${rows}</table></div></div>
    <details class="card" ${e.name ? '' : 'open'}><summary><b>Employer details printed on every MW-4</b>${e.name ? ` <span class="meta">— ${esc(e.name)}</span>` : ' <span class="unsigned">— not filled in yet</span>'}</summary>
      <form class="f" id="mw4Employer">
        <div class="two">${ef('name', 'Name')}${ef('fein', 'Federal Employer ID Number (FEIN)', 'placeholder="12-3456789"')}${ef('address', 'Mailing address')}${ef('wt_account', 'MT Withholding Account ID', 'placeholder="123456789-WTH-001"')}</div>
        <div class="three">${ef('city', 'City')}${ef('state', 'State', 'maxlength="2"')}${ef('zip', 'ZIP code')}</div>
        <button class="btn small primary" type="submit" style="margin-top:10px">Save employer details</button>
        <p class="help">Changes show on every MW-4 the next time it’s opened.</p>
      </form></details>`;
}
function wireMw4Admin(v) {
  if ($('remindMw4')) $('remindMw4').onclick = () => sendReminder({ mw4: true });
  $('mw4Employer').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(['name', 'fein', 'address', 'city', 'state', 'zip', 'wt_account'].map((k) => [k, val($('mw4Employer'), k)]));
    try { await send('PUT', '/api/admin/mw4/employer', body); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
  for (const c of v.querySelectorAll('[data-needed]')) c.onchange = async () => {
    try { await send('PUT', `/api/admin/mw4/needed/${c.dataset.needed}`, { needed: c.checked }); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
}

// ================= Form I-9 (employment eligibility), added 2026-12-09 =================
const I9_INFO = 'https://www.uscis.gov/i-9';
const I9_STATUS = { 1: 'A citizen of the United States', 2: 'A noncitizen national of the United States', 3: 'A lawful permanent resident', 4: 'An alien authorized to work' };
const i9Url = (id, dl) => `/api/i9/${id}/pdf${dl ? '?dl=1' : ''}`;
const i9State = (r) => (r.s2_at ? `<span class="signed">✓ Complete — Section 2 ${fmtTs(r.s2_at)}</span>` : '<span class="unsigned">Waiting for Section 2 (Mother Puppers)</span>');
function i9List(rows, { empty = 'Nothing yet.', admin = false, own = false } = {}) {
  if (!rows.length) return `<p class="empty">${esc(empty)}</p>`;
  return `<ul class="list">${rows.map((r) => `<li class="doc"><span class="ic">🛂</span>
    <div class="grow"><b>Form I-9</b> · Section 1 signed ${fmtTs(r.s1_at)} as “${esc(r.s1_typed)}”
    <div class="meta">${esc(r.status_text)}${r.auth_exp ? ` until ${fmtD(r.auth_exp)}` : ''}${r.ssn_last4 ? ` · SSN ending ${esc(r.ssn_last4)}` : ''}${r.first_day ? ` · first day ${fmtD(r.first_day)}` : ''}</div>
    <div>${i9State(r)}</div></div>
    <div class="row">${admin ? (!r.s2_at && !own ? `<a class="btn sm primary" href="#i9/review-${r.id}">Do Section 2</a>` : `<a class="btn sm" href="#i9/review-${r.id}">Details</a>`) : ''}<a class="btn sm" href="${i9Url(r.id)}" target="_blank" rel="noopener">Open</a><a class="btn sm" href="${i9Url(r.id, true)}">⬇ Download</a></div></li>`).join('')}</ul>`;
}
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AS GU MP PR VI'.split(' ');

function i9Form(p, r) {
  const v = (k) => esc(p && p[k] != null ? p[k] : '');
  const st = p && p.status ? String(p.status) : '';
  const stateOpts = STATES.map((x) => `<option ${(p && p.state ? p.state : 'MT') === x ? 'selected' : ''}>${x}</option>`).join('');
  return `<form class="f mw4" id="i9Form" autocomplete="off">
    <h3>Your information</h3>
    <div class="two">
      <div><label>Last name (family name)</label><input type="text" name="last" maxlength="60" required value="${v('last')}"></div>
      <div><label>First name (given name)</label><input type="text" name="first" maxlength="60" required value="${v('first')}"></div>
      <div><label>Middle initial <span class="meta">(if any)</span></label><input type="text" name="mi" maxlength="1" value="${v('mi')}"></div>
      <div><label>Other last names used <span class="meta">(if any, e.g. maiden name)</span></label><input type="text" name="other_last" maxlength="60" value="${v('other_last')}"></div>
    </div>
    <div class="two">
      <div><label>Street address</label><input type="text" name="address" maxlength="120" required value="${v('address')}"></div>
      <div><label>Apt. number <span class="meta">(if any)</span></label><input type="text" name="apt" maxlength="12" value="${v('apt')}"></div>
    </div>
    <div class="three">
      <div><label>City or town</label><input type="text" name="city" maxlength="60" required value="${v('city')}"></div>
      <div><label>State</label><select name="state">${stateOpts}</select></div>
      <div><label>ZIP code</label><input type="text" name="zip" inputmode="numeric" maxlength="10" required value="${v('zip')}"></div>
    </div>
    <div class="two">
      <div><label>Date of birth</label><input type="date" name="dob" required value="${v('dob')}"></div>
      <div><label>U.S. Social Security Number ${r.everify ? '' : '<span class="meta">(optional)</span>'}</label>
        <input type="text" name="ssn" inputmode="numeric" maxlength="11" autocomplete="off" ${p && p.ssn_last4 ? `placeholder="On file: •••-••-${esc(p.ssn_last4)} (leave blank to keep)"` : `${r.everify ? 'required ' : ''}placeholder="123-45-6789"`}>
        <input type="hidden" name="ssn_keep" value="${p && p.ssn_last4 ? '1' : ''}"></div>
      <div><label>Email <span class="meta">(optional)</span></label><input type="email" name="email" maxlength="120" autocapitalize="none" spellcheck="false" value="${p ? v('email') : esc(r.email || '')}"></div>
      <div><label>Telephone <span class="meta">(optional)</span></label><input type="tel" name="phone" maxlength="30" value="${v('phone')}"></div>
    </div>

    <h3>Citizenship or immigration status</h3>
    <p class="help">Check one.</p>
    <div class="opts">
      ${radio('status', '1', st, '1. A citizen of the United States')}
      ${radio('status', '2', st, '2. A noncitizen national of the United States', 'People born in American Samoa, certain former citizens of the Trust Territory of the Pacific Islands, and certain children of noncitizen nationals.')}
      ${radio('status', '3', st, '3. A lawful permanent resident')}
      ${radio('status', '4', st, '4. A noncitizen (other than 2 and 3 above) authorized to work')}
    </div>
    <div id="i9s3" class="sub-fields">
      <label>USCIS Number or A-Number</label><input type="text" name="lpr_number" maxlength="12" value="${v('lpr_number')}" placeholder="A123456789">
    </div>
    <div id="i9s4" class="sub-fields">
      <label>Authorized to work until <span class="meta">(leave blank if your authorization doesn’t expire, e.g. refugees)</span></label><input type="date" name="auth_exp" value="${v('auth_exp')}">
      <p class="help">Enter <b>one</b> of these:</p>
      <div class="three i9ids">
        <div><label>USCIS A-Number</label><input type="text" name="a_number" maxlength="12" value="${v('a_number')}"></div>
        <div><label>Form I-94 Admission Number</label><input type="text" name="i94" maxlength="11" value="${v('i94')}"></div>
        <div><label>Foreign passport number and country</label><input type="text" name="passport" maxlength="60" value="${v('passport')}"></div>
      </div>
    </div>

    <h3>Sign</h3>
    <p class="statement">${esc(r.attest)}</p>
    <label>Type your full name as your signature</label>
    <input type="text" name="typed_name" maxlength="120" required autocomplete="off">
    <label class="check"><input type="checkbox" name="agree" required> I agree that typing my name is my electronic signature on this Form I-9.</label>
    <p class="help">After you sign, <b>get a copy of your document(s) to Tammie</b>, and bring the originals for Tammie to see, within 3 business days of your first day.</p>
    <p class="help">If someone helped you fill this in or translated it for you, tell Tammie: that person has to sign a preparer/translator page too.</p>
    <div class="err" id="i9Err"></div>
    <div class="row end"><button class="btn" type="button" id="i9Cancel">Cancel</button><button class="btn primary" type="submit">Sign and send to Mother Puppers</button></div>
  </form>`;
}

function wireI9Form({ onDone, onCancel }) {
  const f = $('i9Form');
  const sync = () => {
    const st = (f.querySelector('input[name="status"]:checked') || {}).value;
    $('i9s3').classList.toggle('hidden', st !== '3');
    $('i9s4').classList.toggle('hidden', st !== '4');
  };
  for (const r of f.querySelectorAll('input[name="status"]')) r.addEventListener('change', sync);
  sync();
  $('i9Cancel').onclick = onCancel;
  f.onsubmit = async (e) => {
    e.preventDefault();
    $('i9Err').textContent = '';
    const body = Object.fromEntries(['last', 'first', 'mi', 'other_last', 'address', 'apt', 'city', 'state', 'zip', 'dob', 'ssn', 'ssn_keep', 'email', 'phone',
      'lpr_number', 'auth_exp', 'a_number', 'i94', 'passport', 'typed_name'].map((k) => [k, f.elements[k].value]));
    body.status = (f.querySelector('input[name="status"]:checked') || {}).value || '';
    body.agree = f.elements.agree.checked;
    const b = f.querySelector('button[type="submit"]'); b.disabled = true;
    try { await send('POST', '/api/i9', body); toast('Signed — thank you! Next: get a copy of your documents to Tammie.', 6000); onDone(); }
    catch (err) { if (err.message !== 'Not signed in') { $('i9Err').textContent = err.message; $('i9Err').scrollIntoView({ block: 'center' }); } }
    finally { b.disabled = false; }
  };
}

VIEWS.i9 = { async render(v, arg) {
  if (arg && arg.startsWith('review-') && me.is_admin) return i9Review(v, Number(arg.slice(7)));
  const r = await api('/api/i9');
  const latest = r.mine[0];
  const canFill = !latest || !latest.s2_at || r.new_requested;
  const filling = canFill && (arg === 'new' || (!me.is_admin && (!latest || r.new_requested) && !r.not_needed));
  let html = '';
  if (!r.enabled) html = '<div class="card"><p class="err">I-9 forms aren’t set up yet. Please tell Tammie.</p></div>';
  else if (filling) {
    html = `<div class="card"><h2>Form I-9 <span class="meta">— Employment Eligibility Verification, Section 1</span></h2>
      <p class="help">Every new employee fills this in to show they can work in the U.S. Fill in Section 1 by your first day of work. Then, within 3 business days of starting, bring Tammie the <b>original</b> document(s) you choose from the <a href="${I9_INFO}" target="_blank" rel="noopener">lists of acceptable documents</a>: one from List A (like a U.S. passport), <b>or</b> one from List B (like a driver’s license) plus one from List C (like a Social Security card). It fills in the official ${esc(r.form_version)}. What you enter is stored encrypted and only the owners can open it.</p>
      <div class="alert warn"><b>Please also get a copy of your document(s) to Tammie.</b></div>
      ${i9Form(r.prefill, r)}</div>`;
  } else {
    html = `<div class="card"><div class="row"><h2>My Form I-9</h2><span class="spacer"></span>${canFill ? `<a class="btn small primary" href="#i9/new">${latest && !latest.s2_at ? 'Fix my Section 1' : 'Fill out Section 1'}</a>` : ''}</div>
      ${latest && !latest.s2_at ? '<div class="alert warn"><b>Next: get a copy of your document(s) to Tammie</b>, and bring the originals for Tammie to see, within 3 business days of your first day.</div>' : ''}
      ${i9List(r.mine, { empty: r.not_needed ? 'Mother Puppers doesn’t need an I-9 from you here.' : 'Not filled out yet.' })}</div>`;
  }
  if (me.is_admin && !filling) html += await i9Admin();
  v.innerHTML = html;
  if (filling && r.enabled) wireI9Form({ onDone: () => { location.hash = 'i9'; reload(); }, onCancel: () => { if (location.hash === '#i9/new') history.back(); else location.hash = 'home'; } });
  if (me.is_admin && !filling) wireI9Admin(v);
} };

async function i9Admin() {
  const a = await api('/api/admin/i9');
  const e = a.employer || {};
  const ef = (k, label, extra = '') => `<div><label>${label}</label><input type="text" name="${k}" value="${esc(e[k] || '')}" ${extra}></div>`;
  const rows = a.staff.map((s) => {
    const l = s.latest;
    const state = l ? (l.s2_at ? `<span class="signed">✓ Complete</span>${l.auth_exp ? ` <span class="meta">reverify by ${fmtD(l.auth_exp)}</span>` : ''}`
      : s.id === me.id ? '<span class="unsigned">Section 2: other owner</span>' : `<a class="btn sm primary" href="#i9/review-${l.id}">Do Section 2</a>`)
      : s.not_needed ? '<span class="meta">not needed here</span>' : `<span class="unsigned">Section 1 not yet</span>${s.email ? '' : ' <span class="pill pending">no email</span>'}`;
    return `<tr><td><span class="dot" style="background:${esc(s.color)}"></span><a href="#staff/${s.id}">${esc(s.name)}</a></td><td>${state}</td>
      <td>${l ? `<a class="btn sm" href="#i9/review-${l.id}">Details</a> <a class="btn sm" href="${i9Url(l.id)}" target="_blank" rel="noopener">Open</a> <a class="btn sm" href="${i9Url(l.id, true)}">⬇</a>` : ''}</td>
      <td><label class="check"><input type="checkbox" data-i9needed="${s.id}" ${s.not_needed ? '' : 'checked'}> Needs one here</label></td></tr>`;
  }).join('');
  const wait = a.staff.filter((s) => s.latest && !s.latest.s2_at);
  const s2 = `<div class="card"><h2>Section 2 <span class="meta">— for the owners to fill out</span></h2>
      <p class="help" style="margin-top:-6px">Once an employee signs Section 1, either owner opens it here, records the original documents they saw, and signs. Due within 3 business days of their first day. You can’t do your own; the other owner does it.</p>
      ${wait.length ? `<ul class="list">${wait.map((s) => `<li class="doc"><span class="ic">📝</span><div class="grow"><b>${esc(s.name)}</b><div class="meta">Section 1 signed ${fmtTs(s.latest.s1_at)}</div></div>
        <div class="row">${s.id === me.id ? '<span class="meta">Yours: the other owner signs in and fills this out</span>' : `<a class="btn sm primary" href="#i9/review-${s.latest.id}">Fill out Section 2</a>`}</div></li>`).join('')}</ul>` : '<p class="empty">Nobody is waiting. Employees show up here after they sign Section 1.</p>'}</div>`;
  return `${s2}<div class="card"><h2>Everyone’s I-9 <span class="meta">(admins only)</span></h2>
      <p class="help" style="margin-top:-6px">Untick “Needs one here” for contractors, and for anyone whose paper I-9 is already on file (you can upload a scan to their staff page). Keep each I-9 for 3 years after the hire date or 1 year after they leave, whichever is later.</p>
      ${a.email_ready && a.staff.some((s) => !s.latest && !s.not_needed) ? '<button class="btn sm" type="button" id="remindI9">✉ Email a reminder to everyone who still needs one</button>' : ''}
      <div class="scroll"><table class="t"><tr><th>Name</th><th>I-9</th><th></th><th></th></tr>${rows}</table></div></div>
    <details class="card" ${e.name ? '' : 'open'}><summary><b>Employer details printed on every I-9</b>${e.name ? ` <span class="meta">— ${esc(e.name)}</span>` : ' <span class="unsigned">— not filled in yet</span>'}</summary>
      <form class="f" id="i9Employer">
        <div class="two">${ef('name', 'Business name')}${ef('address', 'Street address')}</div>
        <div class="three">${ef('city', 'City')}${ef('state', 'State', 'maxlength="2"')}${ef('zip', 'ZIP code')}</div>
        <label class="check"><input type="checkbox" name="everify" ${e.everify ? 'checked' : ''}> Mother Puppers uses E-Verify <span class="meta">(makes the SSN required and allows the DHS remote-inspection procedure)</span></label>
        <button class="btn small primary" type="submit" style="margin-top:10px">Save employer details</button>
      </form></details>`;
}
function wireI9Admin(v) {
  if ($('remindI9')) $('remindI9').onclick = () => sendReminder({ i9: true });
  $('i9Employer').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = $('i9Employer');
    const body = Object.fromEntries(['name', 'address', 'city', 'state', 'zip'].map((k) => [k, val(f, k)]));
    body.everify = f.elements.everify.checked;
    try { await send('PUT', '/api/admin/i9/employer', body); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
  for (const c of v.querySelectorAll('[data-i9needed]')) c.onchange = async () => {
    try { await send('PUT', `/api/admin/i9/needed/${c.dataset.i9needed}`, { needed: c.checked }); toast('Saved'); reload(); } catch (err) { fail(err); }
  };
}

// Section 2: an owner records the documents and signs.
const I9_DOCS = {
  a: ['U.S. Passport', 'U.S. Passport Card', 'Perm. Resident Card (Form I-551)', 'Foreign Passport with temporary I-551 stamp', 'Employment Auth. Document (Form I-766)', 'Foreign Passport', 'Form I-94', 'FSM Passport with Form I-94', 'RMI Passport with Form I-94'],
  b: ['Driver’s License', 'ID Card (state-issued)', 'School ID Card with photo', 'Voter Registration Card', 'U.S. Military Card', 'Military Dependent’s ID Card', 'U.S. Coast Guard Merchant Mariner Card', 'Native American Tribal Document', 'Canadian Driver’s License', 'School Record or Report Card (under 18)', 'Clinic, Doctor or Hospital Record (under 18)', 'Day-care or Nursery School Record (under 18)'],
  c: ['Social Security Card (unrestricted)', 'Certification of Report of Birth (DS-1350, FS-545, FS-240)', 'Birth Certificate (original or certified copy)', 'Native American Tribal Document', 'U.S. Citizen ID Card (Form I-197)', 'ID Card for Use of Resident Citizen (Form I-179)', 'Employment Auth. Document (DHS)'],
  auth: ['U.S. Department of State', 'USCIS', 'DHS', 'CBP', 'Montana MVD', 'Social Security Administration'],
};
const docFields = (key, label, d, required) => `<fieldset class="i9doc"><legend>${label}</legend>
  <div class="two">
    <div><label>Document title</label><input type="text" name="${key}_title" list="i9list_${key[0]}" maxlength="80" ${required ? 'required' : ''} value="${esc(d && d.title || '')}"></div>
    <div><label>Issuing authority</label><input type="text" name="${key}_authority" list="i9list_auth" maxlength="60" ${required ? 'required' : ''} value="${esc(d && d.authority || '')}"></div>
    <div><label>Document number <span class="meta">(if any)</span></label><input type="text" name="${key}_number" maxlength="40" value="${esc(d && d.number || '')}"></div>
    <div><label>Expiration date <span class="meta">(if any)</span></label><input type="date" name="${key}_exp" value="${esc(d && d.exp || '')}"></div>
  </div></fieldset>`;

async function i9Review(v, id) {
  const r = await api(`/api/admin/i9/${id}`);
  const s1 = r.s1;
  const facts = [
    ['Name', `${s1.last}, ${s1.first}${s1.mi ? ` ${s1.mi}.` : ''}${s1.other_last ? ` (other last names: ${s1.other_last})` : ''}`],
    ['Date of birth', fmtD(s1.dob)],
    ['Address', [s1.address, s1.apt && `Apt ${s1.apt}`, s1.city, `${s1.state} ${s1.zip}`].filter(Boolean).join(', ')],
    ['Status', `${s1.status}. ${I9_STATUS[s1.status]}${s1.status === 3 ? ` — ${s1.lpr_number}` : ''}${s1.status === 4 ? ` until ${s1.auth_exp ? fmtD(s1.auth_exp) : 'N/A'} — ${s1.a_number || s1.i94 || s1.passport}` : ''}`],
    ['Section 1 signed', `${fmtTs(r.s1_at)} as “${r.s1_typed}”`],
  ];
  const head = `<a class="back" href="#i9">‹ I-9</a><h2>Form I-9: ${esc(r.name)}</h2>
    <div class="card"><h2>Section 1 <span class="meta">(from the employee)</span></h2>
      <table class="t kv">${facts.map(([k, x]) => `<tr><th>${k}</th><td>${esc(x)}</td></tr>`).join('')}</table>
      <div class="row" style="margin-top:8px"><a class="btn sm" href="${i9Url(r.id)}" target="_blank" rel="noopener">Open the form</a>${r.files.length ? `<a class="btn sm" href="/api/i9/${r.id}/pdf?copies=1" target="_blank" rel="noopener">Open with document copies</a>` : ''}</div></div>`;
  if (r.s2_at || r.mine || !r.current) {
    const note = r.s2_at ? '' : `<div class="card"><p>${r.mine ? 'This is your own I-9: the other owner has to do Section 2.' : 'They have filled out a newer Section 1 since this one.'}</p></div>`;
    v.innerHTML = `${head}${note}${r.s2 ? i9S2Summary(r) : ''}${i9CopiesCard(r)}${r.s2_at && r.current ? i9SuppCard(r) : ''}`;
    wireI9Extras(v, r);
    return;
  }
  v.innerHTML = `${head}
    <div class="card"><h2>Section 2 <span class="meta">— Employer Review and Verification</span></h2>
    <div class="alert"><b>The employee chooses</b> which documents to show you from the <a href="${I9_INFO}" target="_blank" rel="noopener">lists</a> — you can’t ask for specific ones. Look at the <b>originals</b> in person (no photocopies), make sure they look genuine, belong to this person and aren’t expired. Do this within 3 business days of their first day.</div>
    <form class="f mw4" id="i9S2" autocomplete="off">
      <datalist id="i9list_a">${I9_DOCS.a.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="i9list_b">${I9_DOCS.b.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="i9list_c">${I9_DOCS.c.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="i9list_auth">${I9_DOCS.auth.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <h3>Documents shown</h3>
      <div class="opts">
        ${radio('list', 'a', 'a', 'One document from List A', 'Shows both identity and permission to work, e.g. a U.S. passport or a green card.')}
        ${radio('list', 'bc', 'a', 'One from List B and one from List C', 'e.g. a driver’s license plus a Social Security card or birth certificate.')}
      </div>
      <div id="i9A">${docFields('a0', 'List A', null, true)}
        <details class="sub"><summary>A second or third List A document <span class="meta">(only for certain combinations, e.g. foreign passport + Form I-94)</span></summary>
          ${docFields('a1', 'List A document 2', null, false)}${docFields('a2', 'List A document 3', null, false)}</details></div>
      <div id="i9BC" class="hidden">${docFields('b', 'List B (identity)', null, false)}${docFields('c', 'List C (permission to work)', null, false)}</div>
      <label>Additional information <span class="meta">(optional, e.g. receipt details or extension notes)</span></label>
      <textarea name="additional" class="short" maxlength="400"></textarea>
      ${r.everify ? '<label class="check"><input type="checkbox" name="alt"> I used the DHS alternative procedure (remote video inspection, E-Verify employers only)</label>' : ''}
      <div class="two">
        <div><label>Employee’s first day of employment</label><input type="date" name="first_day" required></div>
        <div><label>Your last name, first name</label><input type="text" name="signer" maxlength="80" required placeholder="Last, First"></div>
        <div><label>Your title</label><input type="text" name="title" maxlength="60" required value="Owner"></div>
      </div>
      <p class="help">Your name and title are printed on the form for ${esc((r.employer && r.employer.name) || 'the business')}${r.employer && r.employer.name ? '' : ' — fill in the employer details on the I-9 tab first'}.</p>
      <h3>Sign</h3>
      <p class="statement">${esc(r.attest)}</p>
      <label>Type your full name as your signature</label>
      <input type="text" name="typed_name" maxlength="120" required autocomplete="off">
      <label class="check"><input type="checkbox" name="agree" required> I agree that typing my name is my electronic signature on this Form I-9.</label>
      <div class="err" id="i9S2Err"></div>
      <div class="row end"><a class="btn" href="#i9">Cancel</a><button class="btn primary" type="submit">Sign Section 2</button></div>
    </form></div>
    ${i9CopiesCard(r)}`;
  wireI9Extras(v, r);
  const f = $('i9S2');
  const sync = () => {
    const bc = f.querySelector('input[name="list"]:checked').value === 'bc';
    $('i9A').classList.toggle('hidden', bc); $('i9BC').classList.toggle('hidden', !bc);
    for (const k of ['a0_title', 'a0_authority']) f.elements[k].required = !bc;
    for (const k of ['b_title', 'b_authority', 'c_title', 'c_authority']) f.elements[k].required = bc;
  };
  for (const x of f.querySelectorAll('input[name="list"]')) x.addEventListener('change', sync);
  sync();
  const doc = (k) => ({ title: f.elements[`${k}_title`].value, authority: f.elements[`${k}_authority`].value, number: f.elements[`${k}_number`].value, exp: f.elements[`${k}_exp`].value });
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    $('i9S2Err').textContent = '';
    const list = f.querySelector('input[name="list"]:checked').value;
    const body = {
      list, additional: f.elements.additional.value, alt: !!(f.elements.alt && f.elements.alt.checked),
      first_day: f.elements.first_day.value, signer: f.elements.signer.value, title: f.elements.title.value, typed_name: f.elements.typed_name.value, agree: f.elements.agree.checked,
      ...(list === 'a' ? { a: ['a0', 'a1', 'a2'].map(doc) } : { b: doc('b'), c: doc('c') }),
    };
    const b = f.querySelector('button[type="submit"]'); b.disabled = true;
    try { await send('POST', `/api/admin/i9/${id}/section2`, body); toast('Section 2 signed — the I-9 is complete'); location.hash = 'i9'; }
    catch (err) { if (err.message !== 'Not signed in') { $('i9S2Err').textContent = err.message; $('i9S2Err').scrollIntoView({ block: 'center' }); } }
    finally { b.disabled = false; }
  };
}

// ---- I-9 owner page: Section 2 summary, document copies, Supplement B (2026-12-09) ----
const i9DocText = (d) => d ? `${d.title}${d.authority ? ` · ${d.authority}` : ''}${d.number ? ` · #${d.number}` : ''}${d.exp ? ` · expires ${fmtD(d.exp)}` : ''}` : '';
function i9S2Summary(r) {
  const s2 = r.s2;
  const docs = s2.list === 'a' ? s2.a.map((d, i) => [`List A${s2.a.length > 1 ? ` ${i + 1}` : ''}`, i9DocText(d)]) : [['List B', i9DocText(s2.b)], ['List C', i9DocText(s2.c)]];
  const rows = [...docs, ['First day', fmtD(s2.first_day)], ...(s2.additional ? [['Additional info', s2.additional]] : []), ['Signed', `${fmtTs(r.s2_at)} by ${r.s2_by} as “${r.s2_typed}”${s2.alt ? ' · DHS alternative procedure' : ''}`]];
  return `<div class="card"><h2>Section 2 <span class="meta">— done</span></h2>
    <table class="t kv">${rows.map(([k, x]) => `<tr><th>${k}</th><td>${esc(x)}</td></tr>`).join('')}</table></div>`;
}

function i9CopiesCard(r) {
  return `<div class="card"><div class="row"><h2>Document copies <span class="meta">(owners only)</span></h2><span class="spacer"></span><button class="btn small" type="button" id="i9Up">+ Add a copy</button></div>
    <p class="help" style="margin-top:-6px">Optional: photos or scans of the documents they showed you. You still have to see the originals. <b>If Mother Puppers keeps copies, keep them for every employee</b>, not just some. They’re stored encrypted, every view is logged, and they’re added to the end of the I-9 when you click “Open with document copies”.</p>
    ${r.files.length ? `<ul class="list">${r.files.map((f) => `<li class="doc"><span class="ic">${f.mime === 'application/pdf' ? '📄' : '🖼️'}</span>
      <div class="grow"><b>${esc(f.label)}</b>${f.supp_id ? ' <span class="pill">Supplement B</span>' : ''}<div class="meta">Added ${fmtTs(f.at)} by ${esc(f.by)} · ${kb(f.size)}</div></div>
      <div class="row"><a class="btn sm" href="/api/admin/i9/files/${f.id}" target="_blank" rel="noopener">Open</a><button class="btn sm danger" type="button" data-i9del="${f.id}">Delete</button></div></li>`).join('')}</ul>` : '<p class="empty">No copies.</p>'}</div>`;
}

function i9SuppCard(r) {
  const e = r.supps;
  return `<div class="card"><div class="row"><h2>Supplement B <span class="meta">— reverification, rehire and name changes</span></h2><span class="spacer"></span>
      ${r.mine ? '' : '<button class="btn small primary" type="button" id="i9SuppAdd">+ Add</button>'}</div>
    <p class="help" style="margin-top:-6px">Use this when their work permission runs out${r.auth_exp_now ? ` (on file: <b>${fmtD(r.auth_exp_now)}</b>)` : ''}, when you rehire them within 3 years of this I-9, or when they change their legal name. U.S. citizens, noncitizen nationals and green-card holders never need reverifying.${r.mine ? ' This is your own I-9: the other owner signs these.' : ''}</p>
    ${e.length ? `<ul class="list">${e.map((x) => `<li class="doc"><span class="ic">🔁</span><div class="grow"><b>${esc([x.rehire_date && `Rehired ${fmtD(x.rehire_date)}`, x.new_last && `New name: ${x.new_first} ${x.new_mi ? `${x.new_mi}. ` : ''}${x.new_last}`, x.doc && `Reverified: ${i9DocText(x.doc)}`].filter(Boolean).join(' · '))}</b>
      <div class="meta">Signed ${fmtTs(x.at)} by ${esc(x.admin_name)} as “${esc(x.typed)}”${x.alt ? ' · DHS alternative procedure' : ''}${x.additional ? ` · ${esc(x.additional)}` : ''}</div></div>
      <div class="row"><button class="btn sm" type="button" data-i9upsupp="${x.id}">+ Copy</button></div></li>`).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}
    <div class="row" style="margin-top:10px"><span class="meta">Rehired more than 3 years after this I-9, or want a fresh form?</span>
      ${r.new_requested ? '<span class="pill pending">New I-9 requested</span> <button class="btn sm" type="button" id="i9NewOff">Cancel request</button>' : '<button class="btn sm" type="button" id="i9NewOn">Ask for a new I-9</button>'}</div></div>`;
}

function i9CopyDialog(r, suppId) {
  dialog({
    title: 'Add a document copy',
    html: `<div class="f"><label>What is it?</label><input type="text" name="label" maxlength="120" required placeholder="Driver’s license (front)">
      <label>Photo or scan</label><input type="file" name="file" required accept="image/*,.pdf">
      <p class="help">A picture from your phone is fine. Pictures are turned upright and saved as JPEG without location data.</p></div>`,
    ok: 'Upload',
    async onOk(form) {
      const fd = new FormData();
      fd.append('label', val(form, 'label'));
      if (suppId) fd.append('supp_id', suppId);
      fd.append('file', form.elements.file.files[0]);
      await send('POST', `/api/admin/i9/${r.id}/files`, fd);
      toast('Copy added'); reload();
    },
  });
}

function i9SuppDialog(r) {
  const f = dialog({
    title: 'Supplement B',
    html: `<div class="f mw4">
      <datalist id="i9list_ac">${[...I9_DOCS.a, ...I9_DOCS.c].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <p class="help">Fill in only what applies.</p>
      <label>Date of rehire <span class="meta">(if rehired within 3 years of this I-9)</span></label><input type="date" name="rehire_date">
      <label>New legal name <span class="meta">(if it changed)</span></label>
      <div class="three"><div><input type="text" name="new_last" maxlength="60" placeholder="Last name"></div><div><input type="text" name="new_mi" maxlength="1" placeholder="MI"></div><div><input type="text" name="new_first" maxlength="60" placeholder="First name"></div></div>
      <label>Reverification document <span class="meta">(they choose any List A or List C document)</span></label>
      <input type="text" name="doc_title" list="i9list_ac" maxlength="80" placeholder="Document title">
      <div class="two"><div><input type="text" name="doc_number" maxlength="40" placeholder="Document number (if any)"></div><div><input type="date" name="doc_exp" title="Expiration date (if any)"></div></div>
      <p class="help">The expiration date becomes the new “reverify by” date.</p>
      <label>Additional information <span class="meta">(optional)</span></label><input type="text" name="additional" maxlength="300">
      ${r.everify ? '<label class="check"><input type="checkbox" name="alt"> I used the DHS alternative procedure (E-Verify employers only)</label>' : ''}
      <p class="statement">${esc(r.sb_attest)}</p>
      <label>Type your full name as your signature</label><input type="text" name="typed_name" maxlength="120" required autocomplete="off">
      <label class="check"><input type="checkbox" name="agree" required> I agree that typing my name is my electronic signature on this Form I-9.</label></div>`,
    ok: 'Sign Supplement B',
    async onOk(form) {
      const g = (k) => (form.elements[k] ? form.elements[k].value : '');
      await send('POST', `/api/admin/i9/${r.id}/supplement`, {
        rehire_date: g('rehire_date'), new_last: g('new_last'), new_first: g('new_first'), new_mi: g('new_mi'),
        doc: { title: g('doc_title'), number: g('doc_number'), exp: g('doc_exp') },
        additional: g('additional'), alt: !!(form.elements.alt && form.elements.alt.checked), typed_name: g('typed_name'), agree: form.elements.agree.checked,
      });
      toast('Supplement B signed'); reload();
    },
  });
  return f;
}

function wireI9Extras(v, r) {
  if ($('i9Up')) $('i9Up').onclick = () => i9CopyDialog(r, null);
  for (const b of v.querySelectorAll('[data-i9upsupp]')) b.onclick = () => i9CopyDialog(r, b.dataset.i9upsupp);
  for (const b of v.querySelectorAll('[data-i9del]')) b.onclick = async () => {
    if (!confirm('Delete this copy? If Mother Puppers keeps copies, they should stay with the I-9 — only delete one added by mistake.')) return;
    try { await send('DELETE', `/api/admin/i9/files/${b.dataset.i9del}`); toast('Deleted'); reload(); } catch (err) { fail(err); }
  };
  if ($('i9SuppAdd')) $('i9SuppAdd').onclick = () => i9SuppDialog(r);
  const ask = async (on) => {
    if (on && !confirm(`Ask ${r.name} to fill out a brand-new I-9? This one stays on file. They’ll see a reminder until they fill in Section 1, then you do Section 2 again.`)) return;
    try { await send('PUT', `/api/admin/i9/new/${r.user_id}`, { on }); toast(on ? 'Requested' : 'Request cancelled'); reload(); } catch (err) { fail(err); }
  };
  if ($('i9NewOn')) $('i9NewOn').onclick = () => ask(true);
  if ($('i9NewOff')) $('i9NewOff').onclick = () => ask(false);
}

// ================= Admin: activity =================
// schedules.motherpuppers.net (the half-hour work schedule), framed for owners only.
// It signs in with the same shared mp_auth cookie, so no second sign-in.
const SCHEDULES_URL = 'https://schedules.motherpuppers.net/';
VIEWS.workschedule = { admin: true, async render(v) {
  v.innerHTML = `<div class="row" style="margin-bottom:8px"><h2 style="margin:0">Work schedule</h2><span class="spacer"></span>
    <a class="btn sm" href="${SCHEDULES_URL}" target="_blank" rel="noopener" style="text-decoration:none">Open in a new window ↗</a></div>
    <iframe id="schedFrame" class="schedframe" src="${SCHEDULES_URL}" title="Work schedule"></iframe>`;
  const f = $('schedFrame');
  const fit = () => { if (f.isConnected) f.style.height = `${Math.max(420, innerHeight - f.getBoundingClientRect().top - 12)}px`; else removeEventListener('resize', fit); };
  fit(); addEventListener('resize', fit);
} };

VIEWS.activity = { admin: true, async render(v) {
  const rows = await api('/api/admin/activity');
  v.innerHTML = `<div class="card"><h2>Activity</h2>${rows.length ? `<div class="scroll"><table class="t"><tr><th>When</th><th>Who</th><th>What</th></tr>
    ${rows.map((a) => `<tr><td class="meta" style="white-space:nowrap">${fmtTs(a.at)}</td><td>${esc(a.name)}</td><td>${esc(a.detail || a.action)}</td></tr>`).join('')}</table></div>` : '<p class="empty">Nothing yet.</p>'}</div>`;
} };

window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
mpIdle({ ping: '/api/auth/ping', onSignedOut: () => showLogin('') });
start();
