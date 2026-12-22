// Admin notes on every page (2026-12-22, Darrell: "if I click on another page I also want to be
// able to quickly access the notes"). Served as /mp-notes.js + /mp-notes.css (symlinks) on The
// Pack, Cleaning, HR and Schedule; nginx sends /api/admin-notes on each site to the HR app, which
// refuses everyone but the owners (hr/server/adminnotes.js).
//   mpNotes.on(name)  an owner is signed in: adds a "📝 Notes" button to the top bar, or on The
//                     Pack fills its Admin notes section (mpNotes.section = that element)
//   mpNotes.off()     signed out: takes every note off the page
// Not shown inside a frame (HR's Work schedule tab): the page around it has the button.
(function () {
  const AUTOSAVE_MS = 10 * 60000;   // unsaved and untouched this long: save before the 15-minute sign-out
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  let dlg = null, btn = null, active = false, name = '', notes = [], open = null, start = '', memory = null, timer = null, busy = false;
  // Unsaved wording at sign-out waits in this browser tab only (gone when the tab closes), and comes
  // back when the same person signs in again.
  const KEY = 'mp_note_draft';
  const keep = (d) => { memory = d; try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch {} };
  function takeDraft() {
    let d = memory;
    memory = null;
    try { d = JSON.parse(sessionStorage.getItem(KEY)) || d; sessionStorage.removeItem(KEY); } catch {}
    return d;
  }
  const q = (s) => dlg.querySelector(s);
  const now = () => JSON.stringify([q('#mpnTitle').value, q('#mpnBody').value]);
  const editing = () => !!dlg && dlg.open && !q('.mpn-edit').classList.contains('mpn-off');
  const dirty = () => editing() && now() !== start;
  const okToLeave = () => !dirty() || confirm('Close without saving your changes?');

  function build() {
    dlg = document.createElement('dialog');
    dlg.id = 'mpNotes';
    dlg.setAttribute('aria-label', 'Admin notes');
    dlg.innerHTML = `<div class="mpn-in mpn-all"><h3>🔒 Admin notes</h3><p class="mpn-sub">Only Mother Puppers admins can see these.</p>
        <div class="mpn-list"></div><div class="mpn-err" role="alert"></div>
        <div class="mpn-acts"><button type="button" data-do="close">Close</button><button type="button" class="mpn-main" data-do="new">+ New note</button></div></div>
      <div class="mpn-in mpn-edit mpn-off"><h3 class="mpn-head"></h3><p class="mpn-sub mpn-meta"></p>
        <label for="mpnTitle">Title</label><input type="text" id="mpnTitle" maxlength="150" autocomplete="off">
        <label for="mpnBody">Note</label><textarea id="mpnBody" maxlength="20000"></textarea>
        <div class="mpn-err" role="alert"></div>
        <div class="mpn-acts"><button type="button" class="mpn-del" data-do="delete">Delete</button><button type="button" data-do="back"></button><button type="button" class="mpn-main" data-do="save">Save</button></div></div>`;
    document.body.appendChild(dlg);
    if (!dlg.showModal && window.dialogPolyfill) window.dialogPolyfill.registerDialog(dlg);   // old iPads
    const act = {
      close: () => dlg.close(),
      new: () => edit(null),
      back: () => { if (okToLeave()) leave(); },
      save: () => send(open ? 'PUT' : 'POST'),
      delete: () => { if (confirm('Delete this note for all admins? This can’t be undone.')) send('DELETE'); },
    };
    dlg.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) act[b.getAttribute('data-do')](); });
    dlg.addEventListener('cancel', (e) => {   // Esc
      if (!okToLeave()) { e.preventDefault(); return; }
      if (editing() && !api.section) { e.preventDefault(); leave(); }
    });
    dlg.addEventListener('close', () => clearTimeout(timer));
    dlg.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { if (dirty()) send(open ? 'PUT' : 'POST'); }, AUTOSAVE_MS); });
    addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && active && (api.section || dlg.open)) load(); });
  }
  const error = (msg) => { for (const el of dlg.querySelectorAll('.mpn-err')) el.textContent = msg || ''; };
  const showModal = () => { if (!dlg.open) dlg.showModal(); };
  function pane(edit) {
    q('.mpn-edit').classList.toggle('mpn-off', !edit);
    q('.mpn-all').classList.toggle('mpn-off', edit);
    error('');
  }
  // From the note back to the list; on The Pack the list is on the page itself.
  function leave() { clearTimeout(timer); if (api.section) dlg.close(); else pane(false); }

  function render(r) {
    notes = r.notes;
    const box = api.section ? api.section.querySelector('.mpn-list') : q('.mpn-list');
    box.innerHTML = `<ul>${notes.length ? notes.map((n) => `<li><button type="button" data-note="${n.id}"><b>${esc(n.title)}</b><small>${esc(n.by)} · ${fmt(n.at)}</small></button></li>`).join('') : '<li><p>No notes yet.</p></li>'}</ul>`;
    for (const b of box.querySelectorAll('[data-note]')) b.onclick = () => edit(notes.find((n) => n.id === Number(b.getAttribute('data-note'))));
  }
  async function load() {
    const res = await fetch('/api/admin-notes', { cache: 'no-store' }).catch(() => null);
    if (!active) return;
    const r = res && res.ok ? await res.json().catch(() => null) : null;
    if (!active) return;
    if (r) { render(r); return; }
    const msg = res && res.status === 401 ? 'You’ve been signed out. Sign in at The Pack again.' : 'Couldn’t load the notes. Try again in a moment.';
    if (dlg.open) { if (!editing()) error(msg); }
    else if (api.section) api.section.querySelector('.mpn-list').innerHTML = `<p>${msg}</p>`;
  }
  function edit(n) {
    open = n || null;
    pane(true);
    q('.mpn-head').textContent = n ? 'Admin note' : 'New admin note';
    q('.mpn-meta').textContent = n ? `Last saved by ${n.by} · ${fmt(n.at)}` : 'Only admins can see this.';
    q('[data-do=back]').textContent = api.section ? 'Close' : 'Back';
    q('.mpn-del').classList.toggle('mpn-off', !n);
    q('#mpnTitle').value = n ? n.title : '';
    q('#mpnBody').value = n ? n.body : '';
    start = now();
    showModal();
    if (!n) q('#mpnTitle').focus();
  }
  async function send(method) {
    if (busy) return;
    busy = true;
    error('');
    const buttons = [...dlg.querySelectorAll('.mpn-edit button')];
    for (const b of buttons) b.disabled = true;
    const body = method === 'DELETE' ? undefined : JSON.stringify({ title: q('#mpnTitle').value, body: q('#mpnBody').value, version: open && open.version });
    const res = await fetch(`/api/admin-notes${open ? `/${open.id}` : ''}`, { method, headers: { 'Content-Type': 'application/json' }, body }).catch(() => null);
    const r = res ? await res.json().catch(() => null) : null;
    busy = false;
    for (const b of buttons) b.disabled = false;
    if (!active) return;
    if (!res || !res.ok || !r) {
      error(res && res.status === 401 ? 'You’ve been signed out, so this isn’t saved yet. Sign in again in this same tab and your wording will come back.'
        : (r && r.error) || 'Couldn’t save. Check your connection and try again.');
      if (res && res.status === 409) load();   // so opening it again shows the newer one
      return;
    }
    leave();
    render(r);
  }

  const api = window.mpNotes = {
    section: null,
    on(who) {
      if (window.top !== window || active) return;
      active = true;
      if (!dlg) build();
      if (api.section) {
        api.section.classList.remove('hidden');
        api.section.querySelector('[data-new]').onclick = () => edit(null);
        load();
      } else {
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn mpn-btn';
          btn.textContent = '📝 Notes';
          btn.onclick = () => { q('.mpn-list').innerHTML = '<p>Loading…</p>'; pane(false); showModal(); load(); };
          const row = document.querySelector('.top-row'), pack = document.getElementById('packLink');
          row.insertBefore(btn, pack ? pack.nextSibling : row.querySelector('.me'));
        }
        btn.classList.remove('mpn-off');
      }
      const d = takeDraft();
      if (d && d.who === who) {
        edit(d.note);
        q('#mpnTitle').value = d.title; q('#mpnBody').value = d.body;
        error('You were signed out before this was saved. Tap Save to keep it.');
      }
      name = who;
    },
    off() {
      if (!active) return;
      if (dirty()) keep({ who: name, note: open, title: q('#mpnTitle').value, body: q('#mpnBody').value });
      active = false; notes = []; open = null;
      if (dlg.open) dlg.close();
      clearTimeout(timer);
      q('#mpnTitle').value = q('#mpnBody').value = q('.mpn-meta').textContent = q('.mpn-list').innerHTML = '';
      if (btn) btn.classList.add('mpn-off');
      if (api.section) { api.section.querySelector('.mpn-list').innerHTML = ''; api.section.classList.add('hidden'); }
    },
  };
})();
