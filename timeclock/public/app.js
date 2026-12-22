// Timeclock pages. Owners: Today, Hours, Fix requests, Setup and My clock. Staff (later): My clock.
(function () {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), me = null, tab = '', timer = null, hoursDate = '', dayDate = '', seq = 0;
  var TABS = [['today', 'Today'], ['hours', 'Hours'], ['fixes', 'Fix requests'], ['tips', 'Tips'], ['schedule', 'Scheduling'], ['mine', 'My clock'], ['setup', 'Setup']];
  function each(root, sel, fn) { Array.prototype.forEach.call(root.querySelectorAll(sel), fn); }
  function toast(t) { $('toast').textContent = t; TC.show($('toast'), true); clearTimeout(timer); timer = setTimeout(function () { TC.show($('toast'), false); }, 3500); }
  function out() { location.href = '/'; }
  function fail(msg, code) { if (code === 401 || code === 404 && !me) out(); else toast(msg); }
  // Loads a tab's data; an answer that arrives after switching tabs is dropped.
  function get(url, fn) { var n = ++seq; TC.call('GET', url, null, function (r) { if (n === seq) fn(r); }, function (msg, code) { if (code === 401) return out(); if (n === seq) view.innerHTML = '<div class="card bad">' + esc(msg) + '</div>'; }); }
  function send(method, url, body, fn) { TC.call(method, url, body, fn, fail); }
  // Pop-up form: fields html, then save(form, done, error)
  function box(title, html, save, opts) {
    opts = opts || {};
    $('boxHead').textContent = title;
    var f = $('boxForm');
    f.innerHTML = html + '<div class="err" role="alert"></div><div class="acts">' + (opts.del ? '<button type="button" class="btn no left" data-del>' + opts.del + '</button>' : '') + '<button type="button" class="btn" data-x>Cancel</button><button class="btn main">' + (opts.ok || 'Save') + '</button></div>';
    var lock = function (on) { each(f, 'button', function (b) { b.disabled = on; }); };
    var bad = function (m, code) { if (code === 401) return out(); lock(false); f.querySelector('.err').textContent = m; };
    var done = function (msg) { TC.show($('shade'), false); f.innerHTML = ''; if (msg) toast(msg); };
    f.onsubmit = function (e) { e.preventDefault(); f.querySelector('.err').textContent = ''; lock(true); save(f, done, bad); };
    f.querySelector('[data-x]').onclick = function () { done(); };
    if (opts.del) f.querySelector('[data-del]').onclick = function () { lock(true); opts.onDel(f, done, bad); };
    TC.show($('shade'), true);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('shade').classList.contains('hidden')) $('boxForm').querySelector('[data-x]').click(); });
  function name(p) { return '<span class="dot" style="background:' + esc(p.color) + '"></span><b>' + esc(p.name) + '</b>'; }
  function span(s) { return TC.t12(s['in'].time) + ' – ' + (s.out ? (s.out.date !== s['in'].date ? TC.day(s.out.date) + ' ' : '') + TC.t12(s.out.time) : s.open ? '<span class="good">now</span>' : '<span class="bad">no clock out</span>'); }

  // Where a punch came from. Phone punches carry a location; the iPad stays at work.
  function feet(m) { return m > 1600 ? (m / 1609).toFixed(1) + ' mi' : Math.round(m * 3.281 / 10) * 10 + ' ft'; }
  function spot(how, g) { return !how ? '' : how === 'admin' ? 'Entered by an admin' : !g ? (how === 'phone' ? '<span class="bad">Phone, no location shared</span>' : esc(how)) : 'Phone, <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + Number(g.lat) + ',' + Number(g.lng) + '">' + feet(g.dist) + ' away</a> (± ' + feet(g.acc) + ')' + (g.away ? ' <span class="bad">Not at the building</span>' : ''); }
  function where(s) { return '<div class="muted noprint">In: ' + spot(s.in_how, s.in_spot) + (s.out ? ' · Out: ' + spot(s.out_how, s.out_spot) : '') + '</div>'; }
  // The rounded times, when they differ from the punches.
  function paid(s) { var p = s.pay; return p && (p['in'].time !== s['in'].time || p.out.time !== s.out.time) ? '<div class="muted">Counts as ' + TC.t12(p['in'].time) + ' – ' + TC.t12(p.out.time) + '</div>' : ''; }

  // ---- My clock ----
  function mine() { get('mine', drawMine); }
  function drawMine(r) {
    var o = r.open, on = o && o.open;
    view.innerHTML = '<div class="card mid">' + (me.on ? '<h2>' + (on ? 'You’re clocked in' : 'You’re not clocked in') + '</h2><div>' + (on ? 'Since ' + (o['in'].date === r.today ? '' : TC.day(o['in'].date) + ', ') + TC.t12(o['in'].time) : o ? '<span class="bad">You didn’t clock out after ' + TC.day(o['in'].date) + ', ' + TC.t12(o['in'].time) + '. Send in when you left, below.</span>' : '') + '</div><button type="button" class="punch' + (on ? ' out' : '') + '" id="go">' + (on ? 'Clock out' : 'Clock in') + '</button><div class="err" id="goErr" role="alert"></div><div class="muted">Your phone’s location is saved each time you tap this button, and at no other time.</div>'
      : '<h2>You’re not on the timeclock</h2><div>' + (me.admin ? 'Turn yourself on under Setup to try it.' : 'Ask an admin to set you up.') + '</div>') + '<p>This week so far: <b>' + TC.hm(r.week) + '</b></p></div>'
      + (r.fixes.length ? '<div class="card"><h2>My fix requests</h2><table>' + r.fixes.map(function (f) { return '<tr><td>' + TC.when(f.want_in) + ' – ' + (f.want_out ? TC.time(f.want_out) : 'still working') + '<div class="muted">' + esc(f.reason) + (f.note ? '<br>Admin: ' + esc(f.note) : '') + '</div></td><td class="n">' + ({ pending: 'Waiting', approved: '<span class="good">Approved</span>', denied: '<span class="bad">Not approved</span>' }[f.status]) + '</td></tr>'; }).join('') + '</table></div>' : '')
      + '<div class="card"><h2>My last 3 weeks</h2>' + (r.shifts.length ? '<table>' + r.shifts.map(function (s) { return '<tr><td>' + TC.day(s['in'].date) + '<div class="muted">' + span(s) + (s.edited ? ' · corrected' : '') + '</div>' + paid(s) + '</td><td class="n">' + (s.out ? TC.hm(s.min) : '') + '</td><td class="n"><button type="button" class="btn sm" data-fix="' + s.id + '">Fix</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">No shifts yet.</p>') + '<p><button type="button" class="btn" data-fix="">Add a shift I missed</button></p></div>';
    if ($('go')) $('go').onclick = function () { phonePunch(on ? 'out' : 'in'); };
    each(view, '[data-fix]', function (b) { b.onclick = function () {
      var s = r.shifts.filter(function (x) { return String(x.id) === b.getAttribute('data-fix'); })[0];
      box(s ? 'Fix this shift' : 'Add a shift', '<p class="muted">Enter the times you really worked. An admin has to approve it.</p>' + TC.timeBoxes(s, r.today) + '<label>What happened? <input name="reason" maxlength="500" placeholder="Forgot to clock out"></label>', function (f, done, bad) {
        var d = TC.readBoxes(f); d.reason = f.elements.reason.value; d.shift_id = s ? s.id : null;
        TC.call('POST', 'fix', d, function (x) { done('Sent to an admin'); drawMine(x); }, bad);
      }, { ok: 'Send' });
    }; });
  }
  function phonePunch(action) {
    var b = $('go'), label = b.textContent;
    var stop = function (m) { b.disabled = false; b.textContent = label; $('goErr').textContent = m; };
    $('goErr').textContent = ''; b.disabled = true; b.textContent = 'Checking where you are…';
    // Clocks in or out either way; without a location the admins just see that it wasn't shared.
    var go = function (p) {
      b.textContent = 'Saving…';
      TC.call('POST', 'punch', p ? { action: action, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } : { action: action }, function (r) { toast((action === 'in' ? 'Clocked in at ' : 'Clocked out at ') + TC.time(r.at) + (p ? '' : '. Your location wasn’t shared.')); if (tab === 'mine') drawMine(r.mine); }, function (m, code) { if (code === 401) return out(); stop(m); });
    };
    if (!navigator.geolocation) return go(null);
    var sent = false, once = function (p) { if (!sent) { sent = true; go(p); } };
    setTimeout(function () { once(null); }, 20000);   // some phones never answer
    navigator.geolocation.getCurrentPosition(once, function () { once(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }

  // ---- Today ----
  function today() {
    get('today' + (dayDate ? '?date=' + dayDate : ''), function (r) {
      view.innerHTML = '<div class="card"><h2>Clocked in now (' + r['in'].length + ')</h2>' + (r['in'].length ? '<table>' + r['in'].map(function (s) { return '<tr><td>' + name(s) + '</td><td>Since ' + (s['in'].date === r.today ? '' : TC.day(s['in'].date) + ', ') + TC.t12(s['in'].time) + (s.forgot ? ' <span class="bad">Forgot to clock out?</span>' : '') + '</td><td class="n muted">' + spot(s.in_how, s.in_spot) + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">Nobody is clocked in.</p>') + '</div>'
        + '<div class="card"><div class="bar"><button type="button" class="btn" data-go="-1" aria-label="Day before">←</button> <h2>' + TC.day(r.date) + '</h2><button type="button" class="btn" data-go="1" aria-label="Day after">→</button>' + (r.date !== r.today ? '<button type="button" class="btn" data-go="0">Today</button>' : '') + '</div>'
        + (r.rows.length ? '<div class="scroll"><table><tr><th>Who</th><th>Scheduled</th><th>Clocked</th><th></th></tr>' + r.rows.map(function (p) {
          return '<tr><td>' + name(p) + '</td><td>' + (p.plan.map(function (w) { return TC.time(w.start) + ' – ' + TC.time(w.end); }).join('<br>') || '<span class="muted">Not scheduled</span>') + '</td><td>' + (p.shifts.map(span).join('<br>') || '<span class="muted">–</span>') + '</td><td>' + (p.flags.map(function (f) { return '<div class="' + (f.bad ? 'bad' : 'muted') + '">' + esc(f.t) + '</div>'; }).join('') || '<span class="good">On time</span>') + '</td></tr>';
        }).join('') + '</table></div>' : '<p class="muted">Nobody was scheduled or clocked in.</p>') + '</div>';
      each(view, '[data-go]', function (b) { b.onclick = function () { var n = Number(b.getAttribute('data-go')); dayDate = n ? shiftDay(r.date, n) : ''; today(); }; });
    });
  }
  function shiftDay(d, n) { var a = d.split('-'), x = new Date(Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]) + n)); return x.toISOString().slice(0, 10); }

  // ---- Hours ----
  function editShift(staff, s, uid, done0) {
    var body = function (f) { var d = TC.readBoxes(f); d.reason = f.elements.reason.value; if (!s) d.user_id = f.elements.user_id.value; return d; };
    box(s ? 'Change this shift' : 'Add a shift', (s ? '' : '<label>Who <select name="user_id">' + staff.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>') + TC.timeBoxes(s, TC.parts(Date.now()).date) + '<label>Why <input name="reason" maxlength="500" placeholder="Kept with the record"></label>',
      function (f, done, bad) { TC.call(s ? 'PUT' : 'POST', 'shifts' + (s ? '/' + s.id : ''), body(f), function () { done('Saved'); done0(); }, bad); },
      s ? { del: 'Remove', onDel: function (f, done, bad) { if (!f.elements.reason.value) return bad('Say why first, so there’s a record'); if (!confirm('Remove this shift?')) return bad(''); TC.call('DELETE', 'shifts/' + s.id, { reason: f.elements.reason.value }, function () { done('Removed'); done0(); }, bad); } } : {});
  }
  function hours() {
    get('hours' + (hoursDate ? '?date=' + hoursDate : ''), function (r) {
      var reg = 0, ot = 0, open = 0, card = 0, cash = 0;
      r.people.forEach(function (p) { reg += p.reg; ot += p.ot; open += p.open; card += p.card; cash += p.cash; });
      var y = r.to.slice(0, 4);
      view.innerHTML = '<div class="bar"><button type="button" class="btn" data-d="' + r.prev + '" aria-label="Pay period before">←</button> <h2>' + TC.day(r.from) + ' – ' + TC.day(r.to) + ', ' + y + '</h2><button type="button" class="btn" data-d="' + r.next + '" aria-label="Pay period after">→</button><button type="button" class="btn" data-d="">This pay period</button></div>'
        + (r.period_set ? '' : '<div class="warn noprint">These dates are a guess at your pay period. Set the real one under Setup.</div>')
        + (open || r.pending ? '<div class="warn">Before payroll: ' + [open ? open + ' shift' + (open > 1 ? 's have' : ' has') + ' no end time and ' + (open > 1 ? 'aren’t' : 'isn’t') + ' counted' : '', r.pending ? r.pending + ' fix request' + (r.pending > 1 ? 's are' : ' is') + ' waiting' : ''].filter(Boolean).join('; ') + '.</div>' : '')
        + '<div class="bar noprint"><button type="button" class="btn main" id="add">+ Add a shift</button><button type="button" class="btn" id="print">Print</button><a class="btn" href="/timeclock/api/hours.xlsx?from=' + r.from + '&to=' + r.to + '">Spreadsheet</a></div>'
        + '<div class="card"><h2>Hours and tips</h2>' + (r.people.length ? '<div class="scroll"><table><tr><th>Employee</th><th class="n">Regular</th><th class="n">Overtime</th><th class="n">Total</th><th class="n">Card tips</th><th class="n">Cash tips</th><th class="n">Total tips</th></tr>' + r.people.map(function (p) { return '<tr><td>' + name(p) + (p.open ? ' <span class="bad">*</span>' : '') + '</td><td class="n">' + TC.dec(p.reg) + '</td><td class="n' + (p.ot ? ' bad' : '') + '">' + TC.dec(p.ot) + '</td><td class="n"><b>' + TC.dec(p.reg + p.ot) + '</b></td><td class="n">' + money(p.card) + '</td><td class="n">' + money(p.cash) + '</td><td class="n"><b>' + money(p.card + p.cash) + '</b></td></tr>'; }).join('') + '<tr><td><b>Everyone</b></td><td class="n"><b>' + TC.dec(reg) + '</b></td><td class="n"><b>' + TC.dec(ot) + '</b></td><td class="n"><b>' + TC.dec(reg + ot) + '</b></td><td class="n"><b>' + money(card) + '</b></td><td class="n"><b>' + money(cash) + '</b></td><td class="n"><b>' + money(card + cash) + '</b></td></tr></table></div>' : '<p class="muted">No hours or tips in this pay period.</p>') + '<p class="muted">Overtime is time over ' + r.ot_hours + ' hours in a work week.' + (r.round ? ' Each clock-in and clock-out is rounded to the nearest ' + r.round + ' minutes.' : '') + (open ? ' * has a shift with no end time.' : '') + ' Tips are the ones saved on the Tips tab for days in this pay period, after the card charge.' + '</p></div>'
        + r.people.map(function (p) { return '<div class="card"><h2>' + esc(p.name) + '</h2><div class="scroll"><table>' + p.shifts.map(function (s) { return '<tr><td>' + TC.day(s['in'].date) + '</td><td>' + span(s) + (s.edited ? ' <span class="muted">corrected</span>' : '') + paid(s) + where(s) + '</td><td class="n">' + (s.out ? TC.dec(s.reg + s.ot) + (s.ot ? '<div class="bad">' + TC.dec(s.ot) + ' overtime</div>' : '') : '') + '</td><td class="n noprint"><button type="button" class="btn sm" data-s="' + s.id + '">Change</button></td></tr>'; }).join('') + p.tips.map(function (t) { return '<tr><td>' + TC.day(t.date) + '</td><td>' + KINDS[t.kind] + ' tips' + (t.grooming ? ', grooming' : '') + '</td><td class="n">' + money(t.cents) + '</td><td class="noprint"></td></tr>'; }).join('') + '</table></div></div>'; }).join('')
        + (r.people.length ? '<div class="printonly">Printed ' + TC.when(Date.now()) + '</div>' : '');
      each(view, '[data-d]', function (b) { b.onclick = function () { hoursDate = b.getAttribute('data-d'); hours(); }; });
      each(view, '[data-s]', function (b) { b.onclick = function () { var s; r.people.forEach(function (p) { p.shifts.forEach(function (x) { if (String(x.id) === b.getAttribute('data-s')) s = x; }); }); editShift(r.staff, s, null, hours); }; });
      $('add').onclick = function () { editShift(r.staff, null, null, hours); };
      $('print').onclick = function () { window.print(); };
    });
  }

  // ---- Fix requests ----
  function badge() { if (me.admin) TC.call('GET', 'fixes', null, function (r) { var n = r.fixes.filter(function (f) { return f.status === 'pending'; }).length; $('fixN').textContent = n; TC.show($('fixN'), n > 0); }, function () {}); }
  function range(a, b) { return TC.when(a) + ' – ' + (b ? (TC.parts(a).date === TC.parts(b).date ? TC.time(b) : TC.when(b)) : 'no end'); }
  function fixes() {
    get('fixes', function (r) {
      var wait = r.fixes.filter(function (f) { return f.status === 'pending'; }), old = r.fixes.filter(function (f) { return f.status !== 'pending'; });
      view.innerHTML = '<div class="card"><h2>Waiting for you (' + wait.length + ')</h2>' + (wait.length ? '<table>' + wait.map(function (f) { return '<tr><td><b>' + esc(f.name) + '</b><div>' + (f.shift_id ? 'Clock says: ' + range(f.was_in, f.was_out) + '<br>' : '') + '<b>Wants: ' + range(f.want_in, f.want_out) + '</b></div><div class="muted">“' + esc(f.reason) + '” · sent ' + TC.when(f.created_at) + (f.email_error ? ' <span class="bad">The email about this didn’t go out</span>' : '') + '</div></td><td class="n"><button type="button" class="btn main sm" data-y="' + f.id + '">Approve</button> <button type="button" class="btn no sm" data-n="' + f.id + '">Say no</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">Nothing is waiting.</p>') + '</div>'
        + (old.length ? '<div class="card"><h2>Done</h2><table>' + old.map(function (f) { return '<tr><td><b>' + esc(f.name) + '</b> ' + range(f.want_in, f.want_out) + '<div class="muted">“' + esc(f.reason) + '”' + (f.note ? ' · “' + esc(f.note) + '”' : '') + '</div></td><td class="n">' + (f.status === 'approved' ? '<span class="good">Approved</span>' : '<span class="bad">Not approved</span>') + '<div class="muted">' + esc(f.by) + '</div></td></tr>'; }).join('') + '</table></div>' : '')
        + '<div class="card"><h2>Every change</h2>' + (r.history.length ? '<table>' + r.history.map(function (x) { return '<tr><td class="muted" style="white-space:nowrap">' + TC.when(x.at) + '</td><td>' + (x.name ? '<b>' + esc(x.name) + '</b>: ' : '') + esc(x.what) + '<div class="muted">by ' + esc(x.by) + '</div></td></tr>'; }).join('') + '</table>' : '<p class="muted">Nothing has been changed yet.</p>') + '</div>';
      each(view, '[data-y]', function (b) { b.onclick = function () { b.disabled = true; TC.call('POST', 'fixes/' + b.getAttribute('data-y'), { approve: true }, function () { toast('Approved'); fixes(); badge(); }, function (m, c) { b.disabled = false; fail(m, c); }); }; });
      each(view, '[data-n]', function (b) { b.onclick = function () { box('Say no', '<label>Note to the employee (optional) <input name="note" maxlength="500"></label>', function (f, done, bad) { TC.call('POST', 'fixes/' + b.getAttribute('data-n'), { approve: false, note: f.elements.note.value }, function () { done('Done'); fixes(); badge(); }, bad); }, { ok: 'Say no' }); }; });
    });
  }

  // ---- Tips: laid out like the "Tip Calculator" spreadsheet ----
  var tipKind = 'card', tipDraft = {}, KINDS = { card: 'Credit-Debit', cash: 'Cash' };
  function money(c) { return (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function light(hex) { var n = parseInt(String(hex).slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140; }
  function num(v) { v = String(v).replace(/[$,\s]/g, ''); return v === '' ? 0 : /^\d*\.?\d*$/.test(v) && v !== '.' ? Number(v) : NaN; }
  function tips(date) { get('tips' + (date ? '?date=' + date : ''), function (r) { drawTips(r); }); }
  function drawTips(r) {
    var k = tipKind, card = k === 'card', d = tipDraft[k] = tipDraft[k] || { id: null, total: '', pct: r.pct, g: {}, gPct: r.groom_pct, walks: {} };
    d.date = r.date;
    var rows = r.rows[k].slice(), crew = r.groomers.slice();
    var paint = function (p) { return p.color ? ' style="background:' + esc(p.color) + ';color:' + (light(p.color) ? '#000' : '#fff') + '"' : ''; };
    (d.oldG || []).forEach(function (p) { if (!crew.some(function (x) { return x.uid === p.uid; })) crew.push(p); });
    // Changing a saved one: keep whoever was paid on it, even if the schedule changed since.
    if (d.old && d.oldDate >= r.week.from && d.oldDate <= r.week.to) d.old.forEach(function (p) { if (p.walks && !rows.some(function (x) { return x.name === p.name; })) rows.push(p); });
    view.innerHTML = '<div class="bar noprint">' + ['card', 'cash'].map(function (x) { return '<button type="button" class="btn' + (x === k ? ' main' : '') + '" data-k="' + x + '">' + KINDS[x] + '</button>'; }).join('') + '</div>'
      + '<div class="card"><h2>' + KINDS[k] + ' tips</h2>' + (d.id ? '<div class="warn noprint">You’re changing tips you already saved.</div>' : '') + '<label class="set">Date <input type="date" id="tDate" value="' + esc(d.date) + '"></label><p class="muted">People on the schedule for ' + TC.day(r.week.from) + ' – ' + TC.day(r.week.to) + '</p>' + (r.rows.card.length ? '' : '<div class="warn">Nobody is on the schedule that week.</div>')
      + '<table class="sheet"><tr><th>Tip Total</th><td><input class="in" id="tTotal" inputmode="decimal" autocomplete="off" aria-label="Tip total" placeholder="$0.00" value="' + esc(d.total) + '"></td><td></td></tr>'
      + (card ? '<tr><th>CC Charge</th><td id="tFee"></td><td class="pct"><input id="tPct" inputmode="decimal" autocomplete="off" aria-label="Card charge percent" value="' + esc(d.pct) + '">%</td></tr>' : '')
      + '<tr><th>Total to Emp</th><td id="tNet"></td><td id="tPaid"></td></tr><tr class="hd"><th></th><td>Times Walked</td><td>Tip Total</td></tr>'
      + rows.map(function (p, i) { return '<tr><th' + paint(p) + '>' + esc(p.name) + (p.groomer ? ' (Grooming)' : '') + '</th><td><input class="in" data-w="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Times walked, ' + esc(p.name) + '" value="' + esc(d.walks[p.name] || '') + '"></td><td data-t="' + i + '"></td></tr>'; }).join('')
      + '<tr class="house"><th>Mother Puppers</th><td></td><td id="tHouse"></td></tr><tr><th>Total Times walked</th><td id="tWalks"></td><td></td></tr></table>'
      + (card ? '<h2 class="gh">Grooming</h2>' + (crew.length ? '<table class="sheet"><tr class="hd"><th></th><td>Tip Total</td><td>Total to Emp</td></tr>' + crew.map(function (p, i) { return '<tr><th' + paint(p) + '>' + esc(p.name) + '</th><td><input class="in" data-g="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Grooming tip total, ' + esc(p.name) + '" placeholder="$0.00" value="' + esc(d.g[p.uid] || '') + '"></td><td data-n="' + i + '"></td></tr>'; }).join('') + '<tr><th>CC Charge</th><td id="gFee"></td><td class="pct"><input id="gPct" inputmode="decimal" autocomplete="off" aria-label="Grooming card charge percent" value="' + esc(d.gPct) + '">%</td></tr></table>' : '<p class="muted">Nobody is marked as a groomer in HR.</p>') : '')
      + '<div class="err" id="tErr" role="alert"></div><div class="noprint"><button type="button" class="btn main" id="tSave">' + (d.id ? 'Save changes' : 'Save') + '</button> <button type="button" class="btn" id="tPrint">Print</button> <button type="button" class="btn" id="tClear">' + (d.id ? 'Start a new one' : 'Clear') + '</button></div></div>'
      + '<div class="card noprint"><h2>Saved tips</h2>' + (r.saved.length ? '<table>' + r.saved.map(function (t) { return '<tr><td><b>' + TC.day(t.date) + ', ' + t.date.slice(0, 4) + '</b><div class="muted">' + KINDS[t.kind] + ' · ' + t.rows.filter(function (p) { return p.tip; }).map(function (p) { return esc(p.name) + ' ' + money(p.tip); }).concat((t.groomers || []).map(function (p) { return esc(p.name) + ' ' + money(p.net) + ' grooming'; })).join(', ') + '</div></td><td class="n"><b>' + money(t.total + (t.groom_total || 0)) + '</b></td><td class="n"><button type="button" class="btn sm" data-open="' + t.id + '">Open</button> <button type="button" class="btn no sm" data-del="' + t.id + '">Remove</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">Nothing saved yet.</p>') + '</div>';
    function read() {
      d.total = $('tTotal').value; if (card) { d.pct = $('tPct').value; if ($('gPct')) d.gPct = $('gPct').value; each(view, '[data-g]', function (x) { d.g[crew[Number(x.getAttribute('data-g'))].uid] = x.value; }); }
      each(view, '[data-w]', function (x) { d.walks[rows[Number(x.getAttribute('data-w'))].name] = x.value; });
      return { kind: k, date: d.date, total: Math.round(num(d.total) * 100), pct: card ? num(d.pct) : 0, groomers: card ? crew.map(function (p) { return { uid: p.uid, total: Math.round(num(d.g[p.uid] || '') * 100) }; }) : [], groom_pct: card ? num(d.gPct) : 0, walks: rows.map(function (p) { return { name: p.name, walks: num(d.walks[p.name] || '') }; }) };
    }
    function calc() {
      var v = read(), w = v.walks.map(function (x) { return x.walks; }), gt = v.groomers.map(function (x) { return x.total; }), bad = [v.total, v.pct, v.groom_pct].concat(w, gt).some(isNaN), s = bad ? null : TCsplit(v.total, v.pct, w), g = bad ? null : gt.map(function (c) { return TCsplit(c, v.groom_pct, []); }), put = function (id, t) { if ($(id)) $(id).textContent = t; };
      $('tErr').textContent = bad ? 'Use numbers only' : v.total && !s.walks ? 'Enter the times walked to split the tips.' : '';
      put('tFee', s ? money(s.fee) : ''); put('tNet', s ? money(s.net) : ''); put('gFee', g ? money(g.reduce(function (a, x) { return a + x.fee; }, 0)) : ''); put('tPaid', s ? money(s.paid) : ''); put('tHouse', s ? money(s.house) : ''); put('tWalks', s ? Math.round(s.walks * 100) / 100 : '');
      each(view, '[data-t]', function (x) { x.textContent = s ? (s.each[Number(x.getAttribute('data-t'))] / 100).toFixed(2) : ''; });
      each(view, '[data-n]', function (x) { x.textContent = g ? (g[Number(x.getAttribute('data-n'))].net / 100).toFixed(2) : ''; });
      return bad ? null : v;
    }
    each(view, '.sheet input', function (x) { x.oninput = calc; });
    $('tDate').onchange = function () { read(); if (this.value) tips(this.value); };   // that week's people
    calc();
    each(view, '[data-k]', function (b) { b.onclick = function () { read(); tipKind = b.getAttribute('data-k'); tips(tipDraft[tipKind] ? tipDraft[tipKind].date : d.date); }; });
    $('tPrint').onclick = function () { window.print(); };
    $('tClear').onclick = function () { tipDraft[k] = null; drawTips(r); };
    $('tSave').onclick = function () {
      var b = this, v = calc();
      if (!v) return;
      b.disabled = true;
      TC.call(d.id ? 'PUT' : 'POST', 'tips' + (d.id ? '/' + d.id : ''), v, function (x) { tipDraft[k] = null; toast('Tips saved'); if (tab === 'tips') drawTips(x); }, function (m, code) { if (code === 401) return out(); b.disabled = false; $('tErr').textContent = m; });
    };
    each(view, '[data-open]', function (b) { b.onclick = function () { var t = r.saved.filter(function (x) { return String(x.id) === b.getAttribute('data-open'); })[0]; tipKind = t.kind; tipDraft[t.kind] = { id: t.id, date: t.date, total: (t.total / 100).toFixed(2), pct: t.pct, g: {}, oldG: t.groomers || [], gPct: t.kind === 'card' ? t.groom_pct : r.groom_pct, old: t.rows, oldDate: t.date, walks: {} }; t.rows.forEach(function (p) { tipDraft[t.kind].walks[p.name] = p.walks || ''; }); (t.groomers || []).forEach(function (p) { tipDraft[t.kind].g[p.uid] = (p.total / 100).toFixed(2); }); tips(t.date); window.scrollTo(0, 0); }; });
    each(view, '[data-del]', function (b) { b.onclick = function () { if (!confirm('Remove these saved tips?')) return; send('DELETE', 'tips/' + b.getAttribute('data-del') + '?date=' + d.date, null, function (x) { ['card', 'cash'].forEach(function (q) { if (tipDraft[q] && String(tipDraft[q].id) === b.getAttribute('data-del')) tipDraft[q] = null; }); toast('Removed'); if (tab === 'tips') drawTips(x); }); }; });
  }

  // ---- Setup ----
  function setup() {
    get('setup', function (r) {
      var s = r.settings, WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var opt = function (v, t, cur) { return '<option value="' + v + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(t) + '</option>'; };
      view.innerHTML = '<div class="card"><h2>Employees</h2><p class="muted">PINs are for the shared iPad. A PIN can’t be looked up later, only replaced.</p><div class="scroll"><table><tr><th>On the clock</th><th>PIN</th><th>Name on the work schedule</th></tr>' + r.people.map(function (p) {
        var auto = r.sched.filter(function (x) { return x.user_id === p.id; })[0];
        return '<tr><td><label class="tick"><input type="checkbox" data-on="' + p.id + '"' + (p.on ? ' checked' : '') + '>' + esc(p.name) + '</label></td><td>' + (p.on ? '<button type="button" class="btn sm" data-pin="' + p.id + '">' + (p.pin ? 'Change PIN' : 'Set PIN') + '</button>' : '') + '</td><td>' + (!p.on ? '' : '<select data-sp="' + p.id + '">' + opt('', auto ? auto.name + ' (linked)' : 'Not on it', p.sched_person || '') + r.sched.filter(function (x) { return !auto || x.id !== auto.id; }).map(function (x) { return opt(x.id, x.name, p.sched_person); }).join('') + '</select>') + '</td></tr>'; }).join('') + '</table></div></div>'
        + '<div class="card"><h2>Shared iPads</h2>' + (r.devices.length ? '<table>' + r.devices.map(function (d) { return '<tr><td><b>' + esc(d.name) + '</b><div class="muted">Last used ' + (d.last_seen ? TC.when(d.last_seen) : 'never') + '</div></td><td class="n"><button type="button" class="btn no sm" data-dev="' + d.id + '">Turn off</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">No iPad is set up yet.</p>') + '<p>Open this page on the iPad you want to use, then tap:</p><button type="button" class="btn main" id="dev">Make this device a clock</button>' + (r.here ? ' <a class="btn" href="/timeclock/kiosk">Open the clock here</a>' : '') + '</div>'
        + '<div class="card"><h2>Pay period and overtime</h2><form class="set" id="fPay"><label>Pay period <select name="period_type">' + [['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['semimonthly', '1st–15th and 16th–end of month'], ['monthly', 'Once a month']].map(function (x) { return opt(x[0], x[1], s.period_type); }).join('') + '</select></label><label id="anc">First day of any pay period <input type="date" name="period_anchor" value="' + esc(s.period_anchor) + '"></label><label>Work week starts on <select name="week_start">' + WD.map(function (d, i) { return opt(i, d, s.week_start); }).join('') + '</select></label><label>Rounding <select name="round">' + opt(15, 'Nearest 15 minutes', s.round) + opt(0, 'None, exact minutes', s.round) + '</select></label><label>Overtime after this many hours a week <input type="number" name="ot_hours" value="' + s.ot_hours + '" step="0.5"></label><label>Count as late after this many minutes <input type="number" name="grace" value="' + s.grace + '"></label><button class="btn main">Save</button></form></div>'
        + '<div class="card"><h2>Clocking in by phone</h2>' + (s.place_set ? '' : '<div class="warn">The location is set from the street address, so it may be a little off. Next time you’re at the building, tap “I’m at the building now”.</div>') + '<form class="set" id="fPh"><label class="tick"><input type="checkbox" name="phones"' + (s.phones ? ' checked' : '') + '>Let people clock in on their phone</label><label>Flag clock-ins farther away than this, in feet <input type="number" name="feet" value="' + Math.round(s.radius * 3.281 / 10) * 10 + '"></label><button class="btn main">Save</button> <button type="button" class="btn" id="here">I’m at the building now</button> <a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + s.lat + ',' + s.lng + '">See it on a map</a></form></div>';
      var anc = function () { TC.show($('anc'), /weekly/.test($('fPay').elements.period_type.value)); };
      anc(); $('fPay').elements.period_type.onchange = anc;
      each(view, '[data-on]', function (c) { c.onchange = function () { TC.call('PUT', 'people/' + c.getAttribute('data-on'), { on: c.checked }, function () { if (Number(c.getAttribute('data-on')) === me.id) me.on = c.checked; setup(); }, function (m, code) { c.checked = !c.checked; fail(m, code); }); }; });
      each(view, '[data-sp]', function (c) { c.onchange = function () { send('PUT', 'people/' + c.getAttribute('data-sp'), { sched_person: c.value }, function () { toast('Saved'); }); }; });
      each(view, '[data-pin]', function (b) { b.onclick = function () { var p = r.people.filter(function (x) { return String(x.id) === b.getAttribute('data-pin'); })[0]; box('PIN for ' + p.name, '<label>4 numbers <input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label>', function (f, done, bad) { TC.call('PUT', 'people/' + p.id, { pin: f.elements.pin.value }, function () { done('PIN saved'); setup(); }, bad); }); $('boxForm').elements.pin.focus(); }; });
      each(view, '[data-dev]', function (b) { b.onclick = function () { if (confirm('Turn off this clock? Nobody can clock in on it until it’s set up again.')) send('DELETE', 'devices/' + b.getAttribute('data-dev'), null, setup); }; });
      $('dev').onclick = function () { box('Make this device a clock', '<p>This device will show everyone’s names for clocking in, and you’ll be signed out on it.</p><label>Name for it <input name="name" maxlength="60" value="Front iPad"></label>', function (f, done, bad) { TC.call('POST', 'devices', { name: f.elements.name.value }, function () { location.href = '/timeclock/kiosk'; }, bad); }, { ok: 'Make it a clock' }); };
      $('fPay').onsubmit = function (e) { e.preventDefault(); var x = this.elements; send('PUT', 'settings', { period_type: x.period_type.value, period_anchor: x.period_anchor.value, week_start: x.week_start.value, ot_hours: x.ot_hours.value, round: x.round.value, grace: x.grace.value }, function () { toast('Saved'); }); };
      $('fPh').onsubmit = function (e) { e.preventDefault(); send('PUT', 'settings', { phones: this.elements.phones.checked, radius: Math.round(this.elements.feet.value / 3.281) }, function () { toast('Saved'); }); };
      $('here').onclick = function () {
        if (!navigator.geolocation) return toast('This device can’t share its location');
        toast('Finding you…');
        navigator.geolocation.getCurrentPosition(function (p) {
          if (p.coords.accuracy > 60) return toast('Not exact enough (within ' + Math.round(p.coords.accuracy * 3.281) + ' feet). Try on a phone, near a window or outside.');
          if (confirm('Set this spot as Mother Puppers?')) send('PUT', 'settings', { lat: p.coords.latitude, lng: p.coords.longitude }, function () { toast('Location saved'); setup(); });
        }, function () { toast('Couldn’t get your location. Check that it’s allowed for this site.'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      };
    });
  }

  // scheduling (trial): three pages under one tab
  var sched = TC.scheduling({ get: get, box: box, toast: toast, fail: fail, each: each, at: function (t) { return tab === t; } }), UNDER = { timeoff: 'schedule', work: 'schedule' };
  var VIEWS = { schedule: sched.schedule, timeoff: sched.timeoff, work: sched.work, today: today, hours: hours, fixes: fixes, tips: function () { tips(tipDraft[tipKind] && tipDraft[tipKind].date); }, mine: mine, setup: setup };
  function route() {
    var t = location.hash.slice(1);
    tab = VIEWS[t] && (me.admin || t === 'mine') ? t : me.admin ? 'today' : 'mine';
    each($('tabs'), 'a', function (a) { a.className = a.getAttribute('href') === '#' + (UNDER[tab] || tab) ? 'on' : ''; });
    view.innerHTML = '<p class="muted">Loading…</p>';
    view.className = tab === 'work' ? 'wide' : '';
    VIEWS[tab]();
  }
  TC.call('GET', 'me', null, function (r) {
    me = r;
    $('who').textContent = r.name;
    TC.show($('testing'), r['private']);
    $('tabs').innerHTML = TABS.filter(function (t) { return r.admin || t[0] === 'mine'; }).map(function (t) { return '<a href="#' + t[0] + '">' + t[1] + (t[0] === 'fixes' ? ' <span class="badge hidden" id="fixN"></span>' : t[0] === 'schedule' ? ' <span class="badge hidden" data-wait></span>' : '') + '</a>'; }).join('');
    window.addEventListener('hashchange', route);
    route(); badge(); if (r.admin) sched.count();
    setInterval(function () { if (!document.hidden && tab === 'today' && !dayDate) today(); }, 60000);
    if (window.fetch && window.mpIdle) window.mpIdle({ ping: '/timeclock/api/ping', onSignedOut: out });
  }, out);
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
})();
