// Website editor for motherpuppers.net (admins only). Pages are lists of blocks; each block
// type has the fields below (the server keeps the same list and drops anything else).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  async function api(method, url, body) {
    const opt = { method, headers: {} };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(url, opt);
    if (r.status === 401 || (r.status === 403 && url.startsWith('/api/admin'))) {
      const j = await r.json().catch(() => ({}));
      showLogin(j.no_access ? j.error : '');
      throw new Error(j.error || 'Not signed in');
    }
    const ct = r.headers.get('content-type') || '';
    const j = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error((j && j.error) || `Error ${r.status}`);
    return j;
  }
  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = `toast${bad ? ' bad' : ''}`; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), bad ? 7000 : 3000);
  }
  const when = (t) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

  // ---------- block types ----------
  const T = (label, extra) => ({ k: 'str', label, ...extra });
  const A = (label, extra) => ({ k: 'area', label, ...extra });
  const R = (label) => ({ k: 'rich', label });
  const I = (label) => ({ k: 'img', label });
  const S = (label, options) => ({ k: 'select', label, options });
  const B = (label) => ({ k: 'bool', label });
  const L = (label, fields, one, title) => ({ k: 'list', label, fields, one, title });
  const ICON = () => ({ k: 'icon', label: 'Icon' });
  const TYPES = {
    intro: { name: 'Welcome section (title, photo, text)', fields: { heading: T('Title'), image: I('Photo'), image_alt: T('Photo description (for screen readers and Google)'), subheading: T('Subtitle'), text: R('Text'), small: B('Smaller, square-cornered photo'), style: S('Layout', [['', 'Stacked (title, photo, text)'], ['side', 'Side by side: title, framed photo, subtitle']]) } },
    heading: { name: 'Heading', fields: { text: T('Heading text'), level: S('Size', [[1, 'Page title (biggest)'], [2, 'Section heading'], [3, 'Small heading']]), style: S('Look', [['', 'Bold heading'], ['sub', 'Italic subtitle']]), align: S('Alignment', [['', 'Centered'], ['left', 'Left']]) } },
    text: { name: 'Text', fields: { html: R('Text'), align: S('Alignment', [['center', 'Centered'], ['left', 'Left']]) } },
    image: { name: 'Photo', fields: { src: I('Photo'), alt: T('Photo description'), size: S('Size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Full width']]) } },
    services: { name: 'Service cards', fields: { heading: T('Heading'), items: L('Cards', { icon: ICON(), title: T('Title'), text: A('Text'), link: T('Link (e.g. /boarding/)') }, 'card', 'title') } },
    features: { name: 'Feature boxes with icons', fields: { heading: T('Heading'), style: S('Icon style', [['plain', 'Plain icons'], ['circle', 'Icons in purple circles'], ['stacked', 'No icons, one under another (purple titles)']]), items: L('Boxes', { icon: ICON(), title: T('Title'), text: A('Text (new lines are kept)') }, 'box', 'title') } },
    list: { name: 'List with bullets', note: 'Start a line with [clock] or [calendar] to give just that line a clock or calendar icon.', fields: { heading: T('Heading'), icon: S('Bullets', [['paw', 'Paw prints'], ['check', 'Green check boxes'], ['bone', 'Bones'], ['dog', 'Dogs'], ['bullet', 'Plain dots'], ['number', 'Numbers 1, 2, 3']]), items: { k: 'lines', label: 'Items (one per line)' } } },
    prices: { name: 'Price list', fields: { items: L('Prices', { name: T('Service'), price: T('Price') }, 'price', 'name'), note: T('Note under the prices (optional)') } },
    cta: { name: 'Buttons: Join the Pack + Call', fields: { heading: T('Heading above the buttons (optional)'), join_label: T('First button text') } },
    gallery: { name: 'Photo carousel', fields: { heading: T('Heading (optional)'), tall: B('Show whole photos (before/after pictures)'), images: L('Photos', { src: I('Photo'), alt: T('Photo description') }, 'photo', 'alt') } },
    team: { name: 'Staff with bios', fields: { heading: T('Heading'), people: L('People', { name: T('Name'), role: T('Title'), photo: I('Photo'), bio_photo: I('Photo in the bio pop-up (optional)'), bio: R('Bio') }, 'person', 'name') } },
    accordion: { name: 'Questions / fold-out sections', fields: { items: L('Sections', { title: T('Title'), body: R('Text') }, 'section', 'title') } },
    hours: { name: 'Hours (from Business info)', note: 'The hours come from the Business info & hours tab.', fields: {} },
    brands: { name: 'Brand cards', fields: { items: L('Brands', { image: I('Logo'), alt: T('Logo description'), title: T('Title'), text: A('Text'), link: T('Link') }, 'brand', 'title') } },
    brand: { name: 'Brand page top (logo, title, text)', fields: { image: I('Logo'), alt: T('Logo description'), link: T('Logo link (the brand\'s website, opens in a new tab)'), heading: T('Title'), text: R('Text') } },
    reviews: { name: 'Reviews', note: 'Reviews are edited on the Reviews tab.', fields: { image: I('Banner picture'), image_alt: T('Banner description') } },
    facebook: { name: 'Facebook posts', note: 'Shows the latest posts from the Facebook page (its address is on the Business info tab) as sliding cards. They update by themselves every 3 hours.', action: ['Update Facebook posts now', '/api/admin/facebook/refresh'], fields: { heading: T('Heading') } },
    map: { name: 'Google map', note: 'A Google map of the address in Business info.', fields: {} },
    contact: { name: 'Contact details + form', note: 'Messages are emailed to Tammie and kept on the Messages tab.', fields: { heading: T('Title'), subheading: T('Subtitle'), text: R('Text') } },
  };
  const EMPTY = { list: [], lines: [], bool: false, select: null };

  let state = null;
  let current = null; // { slug, page, dirty }

  // ---------- sign-in ----------
  function showLogin(msg) {
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#login-err').textContent = msg || '';
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    $('#login-err').textContent = '';
    try {
      await api('POST', '/api/login', { username: f.username.value, password: f.password.value });
      f.password.value = '';
      boot();
    } catch (err) { $('#login-err').textContent = err.message; }
  });
  $('#logout').addEventListener('click', async () => {
    if (current && current.dirty && !confirm('You have unsaved changes. Sign out anyway?')) return;
    await fetch('/api/logout', { method: 'POST' });
    current = null;
    showLogin('');
  });
  let idleStarted = false;

  async function boot() {
    try { state = await api('GET', '/api/admin/state'); } catch { return; }
    $('#login').hidden = true;
    $('#app').hidden = false;
    $('#who').textContent = state.me.name;
    if (!idleStarted) { idleStarted = true; window.mpIdle({ ping: '/api/auth/ping', onSignedOut: () => showLogin('You were signed out after 30 minutes without activity.') }); }
    show(location.hash.slice(1) || 'pages');
  }

  // ---------- tabs ----------
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => {
    if (current && current.dirty && b.dataset.tab !== 'pages' && !confirm('You have unsaved changes on this page. Leave without saving?')) return;
    if (b.dataset.tab !== 'pages') current = null;
    if (location.hash === `#${b.dataset.tab}`) show(b.dataset.tab); else location.hash = b.dataset.tab;
  }));
  addEventListener('beforeunload', (e) => { if (current && current.dirty) { e.preventDefault(); e.returnValue = ''; } });
  function show(tab) {
    const [name, arg] = tab.split('/');
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    const v = $('#view');
    v.innerHTML = '';
    if (name !== 'pages' || !arg) scrollTo(0, 0);
    ({ pages: pagesTab, business: businessTab, reviews: reviewsTab, photos: photosTab, messages: messagesTab, activity: activityTab }[name] || pagesTab)(v, arg);
  }

  // ---------- Pages ----------
  const ORDER = ['', 'hours', 'boarding', 'daycare', 'grooming', 'retail', 'bubble', 'etta', 'hills', 'petlink', 'contacts', 'about', 'faq', 'pup-perks', 'privacy-policy'];
  function pagesTab(v, arg) {
    const pages = [...state.pages].sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
    const slug = arg === undefined ? (current ? current.slug : '') : arg === 'home' ? '' : arg;
    const list = h('div', { class: 'page-list' }, pages.map((p) => h('button', {
      class: `${p.parent ? 'sub ' : ''}${p.slug === slug ? 'on' : ''}`, text: p.name,
      onclick: () => {
        if (current && current.dirty && current.slug !== p.slug && !confirm('You have unsaved changes on this page. Leave without saving?')) return;
        current = null;
        location.hash = `pages/${p.slug || 'home'}`;
      },
    })));
    const ed = h('div', { class: 'editor-wrap' }, h('p', { class: 'muted', text: 'Loading…' }));
    v.append(h('div', { class: 'pages-layout' }, list, ed));
    openPage(slug, ed);
  }
  addEventListener('hashchange', () => { if (!$('#app').hidden) show(location.hash.slice(1) || 'pages'); });

  async function openPage(slug, ed) {
    if (!current || current.slug !== slug) {
      const page = await api('GET', `/api/admin/pages/${slug || 'home'}`);
      current = { slug, page, dirty: false, base: page.updated_at };
    }
    drawEditor(ed);
  }

  let previewTimer = null;
  function drawEditor(ed) {
    const { page } = current;
    ed.innerHTML = '';
    const form = h('div', { class: 'editor' });
    const stateLabel = h('span', { class: 'state' });
    const setState = () => {
      stateLabel.textContent = current.dirty ? 'Unsaved changes' : `Saved ${when(page.updated_at)}${page.updated_by ? ` by ${page.updated_by}` : ''}`;
      stateLabel.classList.toggle('dirty', current.dirty);
      saveBtn.disabled = !current.dirty;
    };
    const dirty = () => { current.dirty = true; setState(); schedulePreview(); };
    const saveBtn = h('button', { class: 'btn', text: 'Save & publish', onclick: save });
    const versions = h('select', { style: 'width:auto', title: 'Earlier versions', onchange: async (e) => {
      const id = e.target.value; e.target.value = '';
      if (!id) return;
      if (current.dirty && !confirm('Replace your unsaved changes with this earlier version?')) return;
      const ver = await api('GET', `/api/admin/pages/${current.slug || 'home'}/versions/${id}`);
      Object.assign(page, { name: ver.name || page.name, title: ver.title, description: ver.description, blocks: ver.blocks });
      current.dirty = true;
      drawEditor(ed);
      toast(`Loaded the version from ${when(ver.saved_at)}. Press Save & publish to put it back.`);
    } }, h('option', { value: '', text: page.versions && page.versions.length ? `Earlier versions (${page.versions.length})…` : 'No earlier versions' }),
    (page.versions || []).map((x) => h('option', { value: x.id, text: `${when(x.saved_at)}${x.saved_by ? ` · ${x.saved_by}` : ''}` })));
    const previewOn = localStorage.getItem('mp_preview') !== 'off';
    const pvBtn = h('button', { class: 'btn btn-light', text: previewOn ? 'Hide preview' : 'Show preview', onclick: () => { localStorage.setItem('mp_preview', previewOn ? 'off' : 'on'); drawEditor(ed); } });
    const view = h('a', { class: 'btn btn-light', href: `/${current.slug ? current.slug + '/' : ''}`, target: '_blank', rel: 'noopener', text: 'Open page' });

    form.append(h('div', { class: 'savebar' }, stateLabel, versions, pvBtn, view, saveBtn));

    // page details
    const det = h('div', { class: 'box' },
      h('h2', { text: page.name }),
      h('div', { class: 'row' },
        h('label', {}, 'Name in the menu', h('input', { value: page.name, maxLength: 60, oninput: (e) => { page.name = e.target.value; dirty(); } })),
        h('label', {}, 'Google title (shown in search results and the browser tab)', h('input', { value: page.title || '', maxLength: 120, oninput: (e) => { page.title = e.target.value; dirty(); } }))),
      h('label', {}, 'Google description (about 150 characters)', h('textarea', { value: page.description || '', maxLength: 320, rows: 2, oninput: (e) => { page.description = e.target.value; dirty(); } })));
    form.append(det);

    page.blocks.forEach((b, i) => form.append(blockEditor(b, i, dirty, () => drawEditor(ed))));
    const addSel = h('select', {}, h('option', { value: '', text: 'Add a section…' }), Object.entries(TYPES).map(([k, t]) => h('option', { value: k, text: t.name })));
    form.append(h('div', { class: 'box add-block' }, addSel, h('button', { class: 'btn', text: 'Add at the bottom', onclick: () => {
      const type = addSel.value;
      if (!type) return toast('Pick a kind of section first', true);
      const nb = { type };
      for (const [k, f] of Object.entries(TYPES[type].fields)) nb[k] = f.k === 'list' || f.k === 'lines' ? [] : f.k === 'bool' ? false : f.k === 'select' ? f.options[0][0] : '';
      page.blocks.push(nb);
      current.dirty = true;
      drawEditor(ed);
      ed.querySelector('.block:last-of-type') && ed.querySelectorAll('.block')[page.blocks.length - 1].scrollIntoView({ behavior: 'smooth' });
    } })));

    ed.append(form);
    ed.classList.toggle('no-preview', !previewOn);
    let frame = null;
    if (previewOn) {
      frame = h('iframe', { title: 'Preview' });
      ed.append(h('div', { class: 'preview' }, h('div', { class: 'preview-bar' }, 'Preview (not saved until you press Save & publish)'), frame));
    }
    function schedulePreview() {
      if (!frame) return;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(async () => {
        try {
          const html = await api('POST', `/api/admin/preview/${current.slug || 'home'}`, page);
          const y = frame.contentWindow ? frame.contentWindow.scrollY : 0;
          frame.srcdoc = html.replace('<head>', '<head><base target="_blank">');
          frame.onload = () => { try { frame.contentWindow.scrollTo(0, y); frame.contentDocument.querySelector('.consent')?.remove(); } catch {} };
        } catch (e) { /* the preview is best-effort */ }
      }, 600);
    }
    setState();
    schedulePreview();

    async function save() {
      saveBtn.disabled = true;
      try {
        const r = await api('PUT', `/api/admin/pages/${current.slug || 'home'}`, { ...page, base: current.base });
        current = null;
        state = await api('GET', '/api/admin/state');
        await openPage(page.slug, ed);
        toast(`Saved. The ${page.name} page is live.`);
        return r;
      } catch (e) { toast(e.message, true); saveBtn.disabled = false; }
    }
  }

  function blockEditor(b, i, dirty, redraw) {
    const t = TYPES[b.type] || { name: b.type, fields: {} };
    const blocks = current.page.blocks;
    const summary = b.heading || b.text && typeof b.text === 'string' && !b.text.includes('<') && b.text || '';
    const box = h('section', { class: 'box block collapsed' });
    const move = (d) => { const j = i + d; if (j < 0 || j >= blocks.length) return; [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; current.dirty = true; redraw(); };
    box.append(h('div', { class: 'block-head' },
      h('span', { class: 'kind' }, t.name, summary ? h('small', { text: ` · ${String(summary).slice(0, 60)}` }) : null),
      h('button', { class: 'btn btn-light btn-small', text: 'Edit', onclick: (e) => { box.classList.toggle('collapsed'); e.target.textContent = box.classList.contains('collapsed') ? 'Edit' : 'Close'; } }),
      h('button', { class: 'btn btn-light btn-small', text: '↑', title: 'Move up', onclick: () => move(-1) }),
      h('button', { class: 'btn btn-light btn-small', text: '↓', title: 'Move down', onclick: () => move(1) }),
      h('button', { class: 'btn btn-danger btn-small', text: 'Remove', onclick: () => { if (!confirm(`Remove this ${t.name.toLowerCase()} section?`)) return; blocks.splice(i, 1); current.dirty = true; redraw(); } })));
    const body = h('div', { class: 'block-body' });
    if (t.note) body.append(h('p', { class: 'note', text: t.note }));
    if (t.action) body.append(h('p', {}, h('button', { class: 'btn btn-light btn-small', type: 'button', text: t.action[0], onclick: async (e) => {
      e.target.disabled = true;
      try { const r = await api('POST', t.action[1]); toast(`Updated: ${r.posts} posts`); } catch (err) { toast(err.message, true); }
      e.target.disabled = false;
    } })));
    for (const [k, f] of Object.entries(t.fields)) body.append(field(b, k, f, dirty));
    box.append(body);
    return box;
  }

  function field(obj, key, f, dirty) {
    const set = (v) => { obj[key] = v; dirty(); };
    if (f.k === 'str') return h('label', {}, f.label, h('input', { value: obj[key] ?? '', oninput: (e) => set(e.target.value) }));
    if (f.k === 'area') return h('label', {}, f.label, h('textarea', { value: obj[key] ?? '', rows: 3, oninput: (e) => set(e.target.value) }));
    if (f.k === 'bool') return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => set(e.target.checked) }), f.label);
    if (f.k === 'select') {
      const sel = h('select', { onchange: (e) => set(typeof f.options[0][0] === 'number' ? Number(e.target.value) : e.target.value) }, f.options.map(([v, l]) => h('option', { value: v, text: l })));
      sel.value = obj[key] ?? f.options[0][0];
      return h('label', {}, f.label, sel);
    }
    if (f.k === 'icon') {
      const sel = h('select', { onchange: (e) => set(e.target.value) }, state.icons.map((n) => h('option', { value: n, text: n })));
      sel.value = obj[key] || 'paw';
      return h('label', {}, f.label, sel);
    }
    if (f.k === 'lines') {
      return h('label', {}, f.label, h('textarea', { value: (obj[key] || []).join('\n'), rows: Math.max(3, (obj[key] || []).length + 1), oninput: (e) => set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }));
    }
    if (f.k === 'rich') return h('label', {}, f.label, rte(obj[key] || '', set));
    if (f.k === 'img') return imgField(f.label, obj[key], set);
    if (f.k === 'list') {
      const arr = obj[key] || (obj[key] = []);
      const wrap = h('div');
      const draw = () => {
        wrap.innerHTML = '';
        const items = h('div', { class: 'items' });
        arr.forEach((it, j) => {
          const mv = (d) => { const k2 = j + d; if (k2 < 0 || k2 >= arr.length) return; [arr[j], arr[k2]] = [arr[k2], arr[j]]; dirty(); draw(); };
          items.append(h('div', { class: 'item' },
            h('div', { class: 'item-head' }, h('b', { text: `${j + 1}. ${String(it[f.title] || '').replace(/<[^>]+>/g, '').slice(0, 50)}` }),
              h('button', { class: 'btn btn-light btn-small', text: '↑', onclick: () => mv(-1) }),
              h('button', { class: 'btn btn-light btn-small', text: '↓', onclick: () => mv(1) }),
              h('button', { class: 'btn btn-danger btn-small', text: 'Remove', onclick: () => { if (confirm(`Remove this ${f.one}?`)) { arr.splice(j, 1); dirty(); draw(); } } })),
            Object.entries(f.fields).map(([k, ff]) => field(it, k, ff, dirty))));
        });
        wrap.append(h('div', { style: 'font-weight:600;font-size:13px;color:#555' }, f.label), items,
          h('button', { class: 'btn btn-light btn-small', text: `+ Add a ${f.one}`, onclick: () => { const n = {}; for (const [k, ff] of Object.entries(f.fields)) n[k] = ff.k === 'icon' ? 'paw' : ''; arr.push(n); dirty(); draw(); } }));
      };
      draw();
      return wrap;
    }
    return h('span');
  }

  function imgField(label, value, set) {
    const img = h('img', { src: value || '', alt: '' });
    const p = h('span', { class: 'path', text: value || 'No photo' });
    return h('div', {}, h('div', { style: 'font-weight:600;font-size:13px;color:#555' }, label),
      h('div', { class: 'img-field' }, img, p,
        h('button', { class: 'btn btn-light btn-small', type: 'button', text: 'Choose…', onclick: () => pick((path) => { img.src = path; p.textContent = path; set(path); }) }),
        h('button', { class: 'btn btn-light btn-small', type: 'button', text: 'Clear', onclick: () => { img.removeAttribute('src'); p.textContent = 'No photo'; set(''); } })));
  }

  // A small rich-text box: bold, italic, link, bullets, headings. The server cleans it again.
  function rte(html, set) {
    const area = h('div', { class: 'rte-area', contentEditable: 'true', html });
    const cmd = (c, v) => { area.focus(); document.execCommand(c, false, v); set(area.innerHTML); };
    const bar = h('div', { class: 'rte-bar' },
      h('button', { type: 'button', html: '<b>B</b>', title: 'Bold', onclick: () => cmd('bold') }),
      h('button', { type: 'button', html: '<i>I</i>', title: 'Italic', onclick: () => cmd('italic') }),
      h('button', { type: 'button', text: 'Link', onclick: () => { const u = prompt('Link to (e.g. /boarding/, https://…, tel:4064017297, mailto:…)'); if (u) cmd('createLink', u); } }),
      h('button', { type: 'button', text: 'Unlink', onclick: () => cmd('unlink') }),
      h('button', { type: 'button', text: '• List', onclick: () => cmd('insertUnorderedList') }),
      h('button', { type: 'button', text: 'Paragraph', onclick: () => cmd('formatBlock', 'p') }),
      h('button', { type: 'button', text: 'Heading', onclick: () => cmd('formatBlock', 'h2') }),
      h('button', { type: 'button', text: 'Clear formatting', onclick: () => cmd('removeFormat') }));
    area.addEventListener('input', () => set(area.innerHTML));
    // Paste as plain text so Word/web formatting doesn't come along.
    area.addEventListener('paste', (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
    return h('div', { class: 'rte' }, bar, area);
  }

  // ---------- photo picker ----------
  let media = null;
  let onPick = null;
  async function loadMedia() { media = (await api('GET', '/api/admin/media')).media; }
  async function pick(cb) {
    onPick = cb;
    await loadMedia();
    $('#picker-search').value = '';
    drawPicker();
    $('#picker').showModal();
  }
  function drawPicker() {
    const q = $('#picker-search').value.toLowerCase();
    const g = $('#picker-grid');
    g.innerHTML = '';
    media.filter((m) => !q || m.path.toLowerCase().includes(q)).slice(0, 400).forEach((m) => g.append(h('div', { class: 'tile', onclick: () => { $('#picker').close(); onPick && onPick(m.path); } },
      h('img', { src: m.path, alt: '', loading: 'lazy' }), h('div', { class: 'meta', text: `${m.from}: ${m.path.split('/').pop()}` }))));
  }
  $('#picker-search').addEventListener('input', drawPicker);
  $('#picker-close').addEventListener('click', () => $('#picker').close());
  $('#picker-upload').addEventListener('change', async (e) => {
    const files = await uploadFiles(e.target.files);
    e.target.value = '';
    await loadMedia();
    drawPicker();
    if (files.length === 1) { $('#picker').close(); onPick && onPick(files[0]); }
  });
  async function uploadFiles(fileList) {
    if (!fileList || !fileList.length) return [];
    const fd = new FormData();
    [...fileList].forEach((f) => fd.append('files', f));
    toast('Uploading…');
    try {
      const r = await api('POST', '/api/admin/media', fd);
      const bad = r.files.filter((f) => f.error);
      if (bad.length) toast(bad.map((b) => b.error).join(' '), true); else toast(`Uploaded ${r.files.length} photo${r.files.length === 1 ? '' : 's'}`);
      return r.files.filter((f) => f.path).map((f) => f.path);
    } catch (err) { toast(err.message, true); return []; }
  }

  // ---------- Business info ----------
  function businessTab(v) {
    const s = { ...state.settings };
    const F = (key, label, opts = {}) => {
      const isList = Array.isArray(s[key]);
      const input = isList || opts.area
        ? h('textarea', { value: isList ? s[key].join('\n') : s[key] || '', rows: isList ? Math.max(3, s[key].length + 1) : 2, oninput: (e) => { s[key] = isList ? e.target.value.split('\n') : e.target.value; } })
        : h('input', { value: s[key] || '', oninput: (e) => { s[key] = e.target.value; } });
      return h('label', {}, label, opts.hint ? h('span', { class: 'muted', style: 'font-weight:400', text: ` ${opts.hint}` }) : null, input);
    };
    const save = async () => {
      try {
        const r = await api('PUT', '/api/admin/settings', s);
        state = await api('GET', '/api/admin/state');
        toast(r.changed.length ? 'Saved. The website shows the new details now.' : 'Nothing changed');
      } catch (e) { toast(e.message, true); }
    };
    v.append(
      h('div', { class: 'savebar' }, h('span', { class: 'state', text: 'These show in the top bar, footer, Hours page, contact page and Google’s business details.' }), h('button', { class: 'btn', text: 'Save', onclick: save })),
      h('div', { class: 'box' }, h('h2', { text: 'Hours' }),
        h('div', { class: 'row' }, F('hours_business', 'Business hours', { hint: '(one per line, like “Saturday: 11:00 AM - 4:00 PM”)' }), F('hours_dropoff', 'Drop-off & pick-up hours', { hint: '(one per line)' })),
        F('holidays_note', 'Holiday closures note'), F('holidays', 'Holidays closed', { hint: '(one per line)' })),
      h('div', { class: 'box' }, h('h2', { text: 'Contact' }),
        h('div', { class: 'row' }, F('phone_display', 'Phone as shown'), F('phone_short', 'Phone on the Call button')),
        h('div', { class: 'row' }, F('phone_tel', 'Phone digits (for tap-to-call)'), F('email', 'Email address')),
        h('div', { class: 'row' }, F('street', 'Street'), F('city', 'City')),
        h('div', { class: 'row' }, F('state', 'State'), F('zip', 'ZIP')),
        F('maps_url', 'Google Maps directions link')),
      h('div', { class: 'box' }, h('h2', { text: 'Links & ratings' }),
        F('booking_url', 'Join the Pack / reservation link (PawPartner)'),
        h('div', { class: 'row' }, F('facebook_url', 'Facebook page'), F('instagram_url', 'Instagram')),
        F('google_reviews_url', 'Google reviews link'),
        h('div', { class: 'row' }, F('google_rating', 'Google rating (e.g. 4.8)'), F('google_review_count', 'Number of Google reviews')),
        F('facebook_rating', 'Facebook rating')),
      h('div', { class: 'box' }, h('h2', { text: 'Name & logo' }),
        h('div', { class: 'row' }, F('business_name', 'Business name'), F('legal_name', 'Legal name (footer ©)')),
        F('tagline', 'Tagline'), F('copyright_year', 'Footer © year', { hint: '(the current year is used once it is later than this)' }), F('paws', 'P.A.W.S list in the footer', { hint: '(one per line)' }),
        imgField('Logo', s.logo, (p) => { s.logo = p; })));
  }

  // ---------- Reviews ----------
  function reviewsTab(v) {
    const list = state.reviews.map((r) => ({ ...r, hidden: !!r.hidden }));
    const wrap = h('div');
    const draw = () => {
      wrap.innerHTML = '';
      list.forEach((r, j) => {
        const mv = (d) => { const k = j + d; if (k < 0 || k >= list.length) return; [list[j], list[k]] = [list[k], list[j]]; draw(); };
        const src = h('select', { onchange: (e) => { r.source = e.target.value; } }, h('option', { text: 'Google' }), h('option', { text: 'Facebook' }));
        src.value = r.source;
        const stars = h('select', { onchange: (e) => { r.stars = Number(e.target.value); } }, [5, 4, 3, 2, 1].map((n) => h('option', { value: n, text: '★'.repeat(n) })));
        stars.value = r.stars || 5;
        wrap.append(h('div', { class: 'box' },
          h('div', { class: 'item-head' }, h('b', { text: `${j + 1}. ${r.name || 'New review'}` }),
            h('label', { class: 'check', style: 'margin:0 10px 0 0' }, h('input', { type: 'checkbox', checked: r.hidden, onchange: (e) => { r.hidden = e.target.checked; } }), 'Hide'),
            h('button', { class: 'btn btn-light btn-small', text: '↑', onclick: () => mv(-1) }),
            h('button', { class: 'btn btn-light btn-small', text: '↓', onclick: () => mv(1) }),
            h('button', { class: 'btn btn-danger btn-small', text: 'Delete', onclick: () => { if (confirm('Delete this review?')) { list.splice(j, 1); draw(); } } })),
          h('div', { class: 'row' }, h('label', {}, 'Name', h('input', { value: r.name, oninput: (e) => { r.name = e.target.value; } })),
            h('div', { class: 'row' }, h('label', {}, 'From', src), h('label', {}, 'Stars', stars))),
          h('label', {}, 'Review', h('textarea', { value: r.text, rows: 3, oninput: (e) => { r.text = e.target.value; } }))));
      });
    };
    draw();
    v.append(h('div', { class: 'savebar' },
      h('span', { class: 'state', text: 'A saved copy of reviews from Google and Facebook, shown on the home page in this order. Copy new ones in from Google when you like.' }),
      h('button', { class: 'btn btn-light', text: '+ Add a review', onclick: () => { list.unshift({ source: 'Google', name: '', stars: 5, text: '', hidden: false }); draw(); } }),
      h('button', { class: 'btn', text: 'Save', onclick: async () => {
        try { await api('PUT', '/api/admin/reviews', { reviews: list }); state = await api('GET', '/api/admin/state'); toast('Reviews saved'); } catch (e) { toast(e.message, true); }
      } })), wrap);
  }

  // ---------- Photos ----------
  async function photosTab(v) {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async (e) => { await uploadFiles(e.target.files); photosTab(clear(v)); } });
    v.append(h('div', { class: 'savebar' }, h('span', { class: 'state', text: 'Upload photos here, then pick them in a page’s photo fields. Big photos are made smaller automatically.' }),
      h('label', { class: 'btn', style: 'margin:0;color:#fff' }, 'Upload photos…', input)));
    await loadMedia();
    const g = h('div', { class: 'grid' });
    media.forEach((m) => g.append(h('div', { class: 'tile' }, h('a', { href: m.path, target: '_blank', rel: 'noopener' }, h('img', { src: m.path, alt: '', loading: 'lazy' })),
      h('div', { class: 'meta' }, `${m.from}: ${m.path.split('/').pop()}`, m.from === 'Uploaded' ? h('div', {}, h('button', { class: 'btn btn-danger btn-small', style: 'margin-top:4px', text: 'Delete', onclick: async () => {
        if (!confirm('Delete this photo?')) return;
        try { await api('DELETE', `/api/admin/media?path=${encodeURIComponent(m.path)}`); toast('Deleted'); photosTab(clear(v)); } catch (e) { toast(e.message, true); }
      } })) : null))));
    v.append(g);
  }
  const clear = (v) => { v.innerHTML = ''; return v; };

  // ---------- Messages ----------
  async function messagesTab(v) {
    const { messages } = await api('GET', '/api/admin/messages');
    v.append(h('div', { class: 'savebar' }, h('span', { class: 'state', text: state.mail_ready ? 'Contact form messages. Each one is also emailed to Tammie; reply from that email.' : 'Contact form messages. Email is NOT set up, so check here.' })));
    if (!messages.length) return v.append(h('p', { class: 'muted', text: 'No messages yet.' }));
    v.append(h('table', {}, h('thead', {}, h('tr', {}, ['When', 'From', 'Message', 'Emailed', ''].map((t) => h('th', { text: t })))),
      h('tbody', {}, messages.map((m) => h('tr', {},
        h('td', { text: when(m.at) }),
        h('td', {}, h('b', { text: m.name }), h('br'), h('a', { href: `mailto:${m.email}`, text: m.email }), m.phone ? [h('br'), h('a', { href: `tel:${m.phone}`, text: m.phone })] : null),
        h('td', {}, m.subject ? h('b', { text: m.subject }) : null, h('div', { class: 'msg-body', text: m.message })),
        h('td', {}, m.emailed ? h('span', { class: 'tag ok', text: 'Sent' }) : h('span', { class: 'tag bad', text: 'Not sent', title: m.error || '' })),
        h('td', {}, h('button', { class: 'btn btn-danger btn-small', text: 'Delete', onclick: async () => { if (confirm('Delete this message?')) { await api('DELETE', `/api/admin/messages/${m.id}`); messagesTab(clear(v)); } } })))))));
  }

  // ---------- Activity ----------
  async function activityTab(v) {
    const { activity } = await api('GET', '/api/admin/activity');
    v.append(h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'What'].map((t) => h('th', { text: t })))),
      h('tbody', {}, activity.map((a) => h('tr', {}, h('td', { text: when(a.at) }), h('td', { text: a.who || '' }), h('td', { text: a.what }))))));
  }

  boot();
})();
