const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 2500);
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) { location.href = '/'; throw new Error('no access'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
const send = (method, path, body) => api(path, { method, body: JSON.stringify(body) });

// ---------- tabs ----------
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (!b) return;
  document.querySelectorAll('#tabs .tab').forEach((x) => x.classList.toggle('on', x === b));
  for (const p of ['staff', 'tasks', 'settings']) $('pane-' + p).classList.toggle('hidden', p !== b.dataset.pane);
});

// ---------- staff: managed on the HR portal (hr.motherpuppers.net/#staff) since 2026-12-06 ----------

// ---------- tasks ----------
let areas = [];
let areaId = null;

async function loadTasks() {
  areas = await api('/api/admin/tasks');
  if (!areas.some((a) => a.id === areaId)) areaId = areas[0] && areas[0].id;
  $('areaPick').innerHTML = areas.map((a) => `<option value="${a.id}" ${a.id === areaId ? 'selected' : ''}>${esc(a.name)}${a.groomers_only ? ' (groomers only)' : ''}</option>`).join('');
  renderEditor();
}

$('areaPick').addEventListener('change', () => { areaId = Number($('areaPick').value); renderEditor(); });

const periodOpts = (cur) => ['daily', 'weekly', 'monthly', 'info'].map((p) => `<option ${p === cur ? 'selected' : ''}>${p}</option>`).join('');
const seasonOpts = (cur) => [['', 'all year'], ['summer', 'summer'], ['winter', 'winter']].map(([v, l]) => `<option value="${v}" ${v === (cur || '') ? 'selected' : ''}>${l}</option>`).join('');

// The staff page groups sections by period (daily, weekly, monthly, then info), so the
// editor does too, and ↑/↓ moves a section within its group.
const PERIOD_ORDER = ['daily', 'weekly', 'monthly', 'info'];
const PERIOD_NAMES = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', info: 'Info (bottom of the page)' };
function orderedSections(area) {
  return PERIOD_ORDER.flatMap((p) => area.sections.filter((s) => s.period === p));
}

async function moveSection(id, dir) {
  const area = areas.find((a) => a.id === areaId);
  const list = orderedSections(area);
  const i = list.findIndex((s) => s.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length || list[j].period !== list[i].period) return;
  [list[i], list[j]] = [list[j], list[i]];
  area.sections = list;
  renderEditor();
  const card = document.querySelector(`[data-sec="${id}"]`);
  if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  await send('PUT', '/api/admin/sections-order', { ids: list.map((s) => s.id) });
  toast('Order saved');
}

// A section break: a heading and notes between the jobs, with nothing to check off.
const breakRow = (t) => `
          <div class="ed-task ed-break" data-task="${t.id}">
            <span class="ed-handle" title="Drag to move" aria-label="Drag to move">⠿</span>
            <div class="ed-break-text">
              <span class="ed-break-tag">Section break</span>
              <input type="text" data-tf="label" value="${esc(t.label)}" placeholder="Heading" aria-label="Break heading">
              <textarea data-tf="note" rows="${Math.min(8, Math.max(2, t.note.split('\n').length))}" placeholder="Notes" aria-label="Break notes">${esc(t.note)}</textarea>
            </div>
            <input type="text" data-tf="months" value="${t.months ? t.months.join(', ') : ''}" placeholder="every month" aria-label="Months">
            <button class="btn danger" data-deltask title="Delete break">✕</button>
          </div>`;
const rowName = (t) => t.label || t.note.split('\n')[0].slice(0, 60);

// The form under a section for adding a break.
function breakForm(s) {
  return `<div class="ed-newbreak">
    <label>Heading</label><input type="text" data-nb="label" maxlength="200" placeholder="e.g. Before you start">
    <label>Notes (- bullet, 1. step)</label><textarea data-nb="note" rows="4"></textarea>
    <label>Where it goes</label><select data-nb="after"><option value="0">At the top of the section</option>${s.tasks.map((t, i) => `<option value="${t.id}" ${i === s.tasks.length - 1 ? 'selected' : ''}>${i === s.tasks.length - 1 ? 'At the bottom, below' : 'Below'} ${esc(rowName(t))}</option>`).join('')}</select>
    <div style="margin-top:10px"><button class="btn primary" data-savebreak>Add section break</button> <button class="btn" data-cancelbreak>Cancel</button></div>
  </div>`;
}

function renderEditor() {
  const area = areas.find((a) => a.id === areaId);
  if (!area) { $('editor').innerHTML = ''; return; }
  const list = orderedSections(area);
  $('editor').innerHTML = list.map((s, i) => `
    ${i === 0 || list[i - 1].period !== s.period ? `<h3 class="ed-group">${PERIOD_NAMES[s.period]}</h3>` : ''}
    <div class="card" data-sec="${s.id}">
      <div class="ed-sec-head">
        <span class="ed-move">
          <button class="btn" data-move="-1" title="Move up" ${i === 0 || list[i - 1].period !== s.period ? 'disabled' : ''}>↑</button>
          <button class="btn" data-move="1" title="Move down" ${i === list.length - 1 || list[i + 1].period !== s.period ? 'disabled' : ''}>↓</button>
        </span>
        <input type="text" data-sf="title" value="${esc(s.title)}">
        <select data-sf="period">${periodOpts(s.period)}</select>
        <select data-sf="season">${seasonOpts(s.season)}</select>
        <button class="btn danger" data-delsec>Delete section</button>
      </div>
      <label>${s.period === 'info' ? 'Text (## heading, - bullet, 1. step)' : 'Section note'}</label>
      ${s.period === 'info'
        ? `<textarea data-sf="note" rows="8">${esc(s.note)}</textarea>`
        : `<input type="text" data-sf="note" value="${esc(s.note)}">`}
      ${s.period === 'info' ? '' : `
        <div class="ed-task muted" style="border-top:0"><span></span><span>Task</span><span>Note</span><span>Boxes</span><span>Months</span><span></span></div>
        <div class="ed-tasks" data-sec-tasks="${s.id}">${s.tasks.map((t) => (!t.boxes.length ? breakRow(t) : `
          <div class="ed-task" data-task="${t.id}">
            <span class="ed-handle" title="Drag to move" aria-label="Drag to move">⠿</span>
            <input type="text" data-tf="label" value="${esc(t.label)}">
            <input type="text" data-tf="note" value="${esc(t.note)}" placeholder="note">
            <input type="text" data-tf="boxes" value="${esc(t.boxes.join(', '))}">
            <input type="text" data-tf="months" value="${t.months ? t.months.join(', ') : ''}" placeholder="every month">
            <button class="btn danger" data-deltask title="Delete task">✕</button>
          </div>`)).join('')}</div>
        <div class="ed-add"><button class="btn" data-addtask>+ Add task</button> <button class="btn" data-addbreak>+ Add section break</button></div>`}
    </div>`).join('') + `
    <div class="card">
      <div class="ed-sec-head">
        <input type="text" id="newSecTitle" placeholder="New section title (e.g. Clean, Sunday)">
        <select id="newSecPeriod">${periodOpts('weekly')}</select>
        <select id="newSecSeason">${seasonOpts('')}</select>
        <button class="btn primary" id="addSec">+ Add section</button>
      </div>
    </div>`;
}

$('editor').addEventListener('change', async (e) => {
  const el = e.target;
  try {
    if (el.dataset.tf) {
      const id = el.closest('[data-task]').dataset.task;
      let val = el.value;
      if (el.dataset.tf === 'boxes') val = val.split(',');
      if (el.dataset.tf === 'months') val = val.trim() ? val.split(',') : null;
      await send('PUT', `/api/admin/tasks/${id}`, { [el.dataset.tf]: val });
      toast('Saved');
    } else if (el.dataset.sf) {
      const id = el.closest('[data-sec]').dataset.sec;
      await send('PUT', `/api/admin/sections/${id}`, { [el.dataset.sf]: el.value });
      toast('Saved');
      if (el.dataset.sf === 'period') loadTasks();
    }
  } catch (err) { toast(err.message); }
});

$('editor').addEventListener('click', async (e) => {
  const el = e.target;
  try {
    if (el.matches('[data-move]')) {
      await moveSection(Number(el.closest('[data-sec]').dataset.sec), Number(el.dataset.move));
    } else if (el.matches('[data-deltask]')) {
      const row = el.closest('[data-task]');
      if (!confirm(row.matches('.ed-break') ? 'Delete this section break and its notes?' : `Delete "${row.querySelector('[data-tf=label]').value}"?`)) return;
      await api(`/api/admin/tasks/${row.dataset.task}`, { method: 'DELETE' });
      loadTasks();
    } else if (el.matches('[data-addtask]')) {
      const label = prompt('Task name');
      if (!label) return;
      await send('POST', '/api/admin/tasks', { section_id: Number(el.closest('[data-sec]').dataset.sec), label, boxes: ['Done'] });
      loadTasks();
    } else if (el.matches('[data-addbreak]')) {
      const card = el.closest('[data-sec]'), open = card.querySelector('.ed-newbreak');
      if (!open) {
        const s = areas.find((a) => a.id === areaId).sections.find((x) => x.id === Number(card.dataset.sec));
        el.parentElement.insertAdjacentHTML('afterend', breakForm(s));
      }
      card.querySelector('[data-nb=label]').focus();
    } else if (el.matches('[data-cancelbreak]')) {
      el.closest('.ed-newbreak').remove();
    } else if (el.matches('[data-savebreak]')) {
      const f = el.closest('.ed-newbreak'), v = (k) => f.querySelector(`[data-nb=${k}]`).value;
      el.disabled = true;
      try {
        await send('POST', '/api/admin/breaks', { section_id: Number(el.closest('[data-sec]').dataset.sec), label: v('label'), note: v('note'), after: Number(v('after')) });
      } catch (err) { el.disabled = false; throw err; }
      toast('Section break added');
      loadTasks();
    } else if (el.matches('[data-delsec]')) {
      const card = el.closest('[data-sec]');
      if (!confirm(`Delete section "${card.querySelector('[data-sf=title]').value}" and all its tasks?`)) return;
      await api(`/api/admin/sections/${card.dataset.sec}`, { method: 'DELETE' });
      loadTasks();
    } else if (el.id === 'addSec') {
      const title = $('newSecTitle').value.trim();
      if (!title) return toast('Give the section a title');
      await send('POST', '/api/admin/sections', { area_id: areaId, title, period: $('newSecPeriod').value, season: $('newSecSeason').value });
      loadTasks();
    }
  } catch (err) { toast(err.message); }
});

// ---------- drag and drop tasks ----------
// Grab a task by its ⠿ handle and drop it anywhere in the list, including into another
// section of the same area. Pointer events, so it works with a finger as well as a mouse.
let drag = null;

function dragScroll() {
  if (!drag) return;
  const edge = 70, y = drag.y;
  if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 5));
  else if (y > innerHeight - edge) window.scrollBy(0, Math.ceil((y - (innerHeight - edge)) / 5));
  placeDrop();
  drag.raf = requestAnimationFrame(dragScroll);
}

function placeDrop() {
  const el = document.elementFromPoint(drag.x, drag.y);
  const list = el && el.closest('[data-sec-tasks]');
  if (!list) return;
  const rows = [...list.querySelectorAll('.ed-task:not(.dragging)')];
  const before = rows.find((r) => { const b = r.getBoundingClientRect(); return drag.y < b.top + b.height / 2; });
  if (before) { if (before.previousElementSibling !== drag.ph) list.insertBefore(drag.ph, before); }
  else if (list.lastElementChild !== drag.ph) list.appendChild(drag.ph);
}

$('editor').addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.ed-handle');
  if (!h || drag || e.button > 0) return;
  e.preventDefault();
  if (document.activeElement) document.activeElement.blur(); // saves a field being edited first
  const row = h.closest('.ed-task');
  const r = row.getBoundingClientRect();
  const ph = document.createElement('div');
  ph.className = 'ed-ph';
  ph.style.height = r.height + 'px';
  row.before(ph);
  Object.assign(row.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
  row.classList.add('dragging');
  drag = { row, ph, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, from: Number(row.parentElement.dataset.secTasks), id: e.pointerId };
  drag.raf = requestAnimationFrame(dragScroll);
});

window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  e.preventDefault();
  drag.x = e.clientX; drag.y = e.clientY;
  drag.row.style.top = (e.clientY - drag.dy) + 'px';
}, { passive: false });

async function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const { row, ph, from } = drag;
  cancelAnimationFrame(drag.raf);
  drag = null;
  ph.replaceWith(row);
  row.classList.remove('dragging');
  row.removeAttribute('style');
  if (e.type === 'pointercancel') return loadTasks();
  const to = Number(row.parentElement.dataset.secTasks);
  const ids = (sec) => [...document.querySelectorAll(`[data-sec-tasks="${sec}"] > .ed-task`)].map((x) => Number(x.dataset.task));
  const sections = [...new Set([from, to])].map((id) => ({ id, tasks: ids(id) }));
  // Nothing moved: leave it.
  const area = areas.find((a) => a.id === areaId);
  const before = (id) => area.sections.find((s) => s.id === id).tasks.map((t) => t.id).join();
  if (sections.every((s) => s.tasks.join() === before(s.id))) return;
  try {
    await send('PUT', '/api/admin/tasks-order', { sections });
    toast(from === to ? 'Order saved' : 'Moved');
  } catch (err) { toast(err.message); }
  loadTasks();
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

// ---------- settings ----------
function monthChecks(el, picked) {
  el.innerHTML = MONTHS.map((m, i) => `<label style="flex:0 0 auto;margin:0"><input type="checkbox" value="${i + 1}" ${picked.includes(i + 1) ? 'checked' : ''}> ${m}</label>`).join('');
}
const picked = (el) => [...el.querySelectorAll('input:checked')].map((x) => Number(x.value));

async function loadSettings() {
  const s = await api('/api/admin/settings');
  mpNotes.on('');   // only owners get this far; their notes (shared/notes.js)
  if (![...$('tz').options].some((o) => o.value === s.timezone)) $('tz').add(new Option(s.timezone, s.timezone));
  $('tz').value = s.timezone;
  monthChecks($('summer'), s.summer_months);
  monthChecks($('winter'), s.winter_months);
}

$('saveSettings').addEventListener('click', async () => {
  try {
    await send('PUT', '/api/admin/settings', { timezone: $('tz').value, summer_months: picked($('summer')), winter_months: picked($('winter')) });
    toast('Settings saved');
  } catch (err) { toast(err.message); }
});

loadTasks();
loadSettings();

// A page brought back from the browser's memory may be from before a sign-out: load it fresh.
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// Signed out after 15 minutes with no taps or typing, with a warning a minute before (mp-idle.js).
mpIdle({ ping: '/api/auth/ping', onSignedOut() { mpNotes.off(); location.href = '/'; } });
