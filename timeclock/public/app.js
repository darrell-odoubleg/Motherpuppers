// Timeclock pages. Owners: Today, Hours, Fix requests, Setup and My clock. Staff (later): My clock.
(function () {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), me = null, tab = '', hoursDate = '', dayDate = '', seq = 0;
  var TABS = [['today', 'Today'], ['hours', 'Hours'], ['fixes', 'Fix requests'], ['tips', 'Tips'], ['schedule', 'Scheduling'], ['mine', 'My clock'], ['setup', 'Setup']];
  function out() { location.href = '/'; }
  function fail(msg, code) { if (code === 401 || code === 404 && !me) out(); else toast(msg); }
  var ui = TC.ui(out), each = ui.each, toast = ui.toast, box = ui.box, span = ui.span, paid = ui.paid;
  // My clock is shared with the phone app (mine.js)
  var drawMine = TC.mine({ ui: ui, out: out, me: function () { return me; }, showing: function () { return tab === 'mine'; } });
  function mine() { get('mine', drawMine); }
  // Loads a tab's data; an answer that arrives after switching tabs is dropped.
  function get(url, fn) { var n = ++seq; TC.call('GET', url, null, function (r) { if (n === seq) fn(r); }, function (msg, code) { if (code === 401) return out(); if (n === seq) view.innerHTML = '<div class="card bad">' + esc(msg) + '</div>'; }); }
  function send(method, url, body, fn) { TC.call(method, url, body, fn, fail); }
  function name(p) { return '<span class="dot" style="background:' + esc(p.color) + '"></span><b>' + esc(p.name) + '</b>'; }


  // Where a punch came from. Phone punches carry a location; the iPad stays at work.
  function feet(m) { return m > 1600 ? (m / 1609).toFixed(1) + ' mi' : Math.round(m * 3.281 / 10) * 10 + ' ft'; }
  function spot(how, g) { return !how ? '' : how === 'admin' ? 'Entered by an admin' : !g ? (how === 'phone' ? '<span class="bad">Phone, no location shared</span>' : esc(how)) : 'Phone, <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + Number(g.lat) + ',' + Number(g.lng) + '">' + feet(g.dist) + ' away</a> (± ' + feet(g.acc) + ')' + (g.away ? ' <span class="bad">Not at the building</span>' : ''); }
  function where(s) { return '<div class="muted noprint">In: ' + spot(s.in_how, s.in_spot) + (s.out ? ' · Out: ' + spot(s.out_how, s.out_spot) : '') + '</div>'; }
  // Owners' notes on a clock-in or clock-out; staff never see them.
  function notes(s) { return (s.in_note ? '<div class="note"><b>Clock-in note:</b> ' + esc(s.in_note) + '</div>' : '') + (s.out_note ? '<div class="note"><b>Clock-out note:</b> ' + esc(s.out_note) + '</div>' : ''); }
  function noteBtn(s) { return '<button type="button" class="btn sm noprint" data-note="' + s.id + '">' + (s.in_note || s.out_note ? 'Edit note' : 'Add note') + '</button>'; }
  function noteBtns(people, again) {
    each(view, '[data-note]', function (b) { b.onclick = function () {
      people.forEach(function (p) { p.shifts.forEach(function (s) { if (String(s.id) === b.getAttribute('data-note')) editNote(p, s, again); }); });
    }; });
  }
  // A note on the person's day, for when there is no clock-in to put it on (a no-show, called in sick).
  function dayNote(n) { return n ? '<div class="note"><b>Note for the day:</b> ' + esc(n) + '</div>' : ''; }
  function dayBtn(id, date, n) { return '<button type="button" class="btn sm noprint" data-day="' + id + '|' + date + '">' + (n ? 'Edit day note' : 'Add day note') + '</button>'; }
  function dayBtns(find, again) {
    each(view, '[data-day]', function (b) { b.onclick = function () {
      var k = b.getAttribute('data-day').split('|'), x = find(k[0], k[1]);
      box('Note for ' + x.name + ', ' + TC.day(k[1]), '<label>What happened? <textarea name="note" rows="3" maxlength="500" placeholder="For example: no call, no show">' + esc(x.note) + '</textarea></label><p class="muted">Only owners see this. It also shows on the printed hours and the spreadsheet. Empty the box to remove it.</p>',
        function (f, done, bad) { TC.call('PUT', 'day-notes', { user_id: Number(k[0]), date: k[1], note: f.elements.note.value }, function () { done('Saved'); again(); }, bad); });
    }; });
  }
  function editNote(p, s, again) {
    var area = function (n, label, v) { return '<label>' + label + ' <textarea name="' + n + '" rows="3" maxlength="500">' + esc(v) + '</textarea></label>'; };
    box('Notes for ' + p.name + ', ' + TC.day(s['in'].date), area('in', 'Clock-in note (' + TC.t12(s['in'].time) + ')', s.in_note)
      + (s.out || s.out_note ? area('out', 'Clock-out note' + (s.out ? ' (' + TC.t12(s.out.time) + ')' : ''), s.out_note) : '<p class="muted">You can add a clock-out note once they clock out.</p>')
      + '<p class="muted">Only owners see these. They also show on the printed hours and the spreadsheet. Empty the box to remove a note.</p>',
      function (f, done, bad) { var d = { 'in': f.elements['in'].value }; if (f.elements.out) d.out = f.elements.out.value; TC.call('PUT', 'shifts/' + s.id + '/notes', d, function () { done('Saved'); again(); }, bad); });
  }
  // ---- Today ----
  function today() {
    get('today' + (dayDate ? '?date=' + dayDate : ''), function (r) {
      view.innerHTML = '<div class="card"><h2>Clocked in now (' + r['in'].length + ')</h2>' + (r['in'].length ? '<table>' + r['in'].map(function (s) { return '<tr><td>' + name(s) + '</td><td>Since ' + (s['in'].date === r.today ? '' : TC.day(s['in'].date) + ', ') + TC.t12(s['in'].time) + (s.out ? ' until ' + TC.t12(s.out.time) : '') + (s.forgot ? ' <span class="bad">Forgot to clock out?</span>' : '') + '</td><td class="n muted">' + spot(s.in_how, s.in_spot) + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">Nobody is clocked in.</p>') + '</div>'
        + '<div class="card"><div class="bar"><button type="button" class="btn" data-go="-1" aria-label="Day before">←</button> <h2>' + TC.day(r.date) + '</h2><button type="button" class="btn" data-go="1" aria-label="Day after">→</button>' + (r.date !== r.today ? '<button type="button" class="btn" data-go="0">Today</button>' : '') + '</div>'
        + (r.rows.length ? '<div class="scroll"><table><tr><th>Who</th><th>Scheduled</th><th>Clocked</th><th></th></tr>' + r.rows.map(function (p) {
          return '<tr><td>' + name(p) + '</td><td>' + (p.plan.map(function (w) { return TC.time(w.start) + ' – ' + TC.time(w.end); }).join('<br>') || '<span class="muted">Not scheduled</span>') + '</td><td>' + (p.shifts.map(function (s) { return '<div class="punched">' + span(s) + ' ' + noteBtn(s) + notes(s) + '</div>'; }).join('') || (p.missing || p.note ? '' : '<span class="muted">–</span>')) + (p.missing || p.note ? '<div class="punched">' + dayBtn(p.id, r.date, p.note) + dayNote(p.note) + '</div>' : '') + '</td><td>' + (p.flags.map(function (f) { return '<div class="' + (f.bad ? 'bad' : 'muted') + '">' + esc(f.t) + '</div>'; }).join('') || '<span class="good">On time</span>') + '</td></tr>';
        }).join('') + '</table></div>' : '<p class="muted">Nobody was scheduled or clocked in.</p>') + '</div>';
      each(view, '[data-go]', function (b) { b.onclick = function () { var n = Number(b.getAttribute('data-go')); dayDate = n ? shiftDay(r.date, n) : ''; today(); }; });
      noteBtns(r.rows, today);
      dayBtns(function (id) { return r.rows.filter(function (p) { return String(p.id) === id; })[0]; }, today);
    });
  }
  function shiftDay(d, n) { var a = d.split('-'), x = new Date(Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]) + n)); return x.toISOString().slice(0, 10); }

  // ---- Hours ----
  function editShift(staff, s, uid, done0) {
    var body = function (f) { var d = TC.readBoxes(f); d.reason = f.elements.reason.value; if (!s) d.user_id = f.elements.user_id.value; return d; };
    box(s ? 'Change this shift' : 'Add a shift', (s ? '' : '<label>Who <select name="user_id">' + staff.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>') + TC.timeBoxes(s, TC.parts(Date.now()).date, true) + '<p class="muted">Leave the end time empty if they’re still working: they’ll be clocked in and can clock out as usual. A shift that hasn’t started yet needs an end time.</p><label>Why <input name="reason" maxlength="500" placeholder="Kept with the record"></label>',
      function (f, done, bad) { TC.call(s ? 'PUT' : 'POST', 'shifts' + (s ? '/' + s.id : ''), body(f), function () { done('Saved'); done0(); }, bad); },
      s ? { del: 'Remove', onDel: function (f, done, bad) { if (!f.elements.reason.value) return bad('Say why first, so there’s a record'); if (!confirm('Remove this shift?')) return bad(''); TC.call('DELETE', 'shifts/' + s.id, { reason: f.elements.reason.value }, function () { done('Removed'); done0(); }, bad); } } : {});
  }
  function hours() {
    get('hours' + (hoursDate ? '?date=' + hoursDate : ''), function (r) {
      var reg = 0, ot = 0, open = 0, card = 0, cash = 0;
      r.people.forEach(function (p) { reg += p.reg; ot += p.ot; open += p.open; card += p.card; cash += p.cash; });
      var y = r.to.slice(0, 4), all = [], ahead, clash;
      r.people.forEach(function (p) { all = all.concat(p.shifts); });
      ahead = all.filter(function (s) { return s.ahead; }).length; clash = all.filter(function (s) { return s.clash; }).length;
      view.innerHTML = '<div class="bar"><button type="button" class="btn" data-d="' + r.prev + '" aria-label="Pay period before">←</button> <h2>' + TC.day(r.from) + ' – ' + TC.day(r.to) + ', ' + y + '</h2><button type="button" class="btn" data-d="' + r.next + '" aria-label="Pay period after">→</button><button type="button" class="btn" data-d="">This pay period</button></div>'
        + (r.period_set ? '' : '<div class="warn noprint">These dates are a guess at your pay period. Set the real one under Setup.</div>')
        + (open || r.pending || ahead || clash ? '<div class="warn">Before payroll: ' + [open ? open + ' shift' + (open > 1 ? 's have' : ' has') + ' no end time and ' + (open > 1 ? 'aren’t' : 'isn’t') + ' counted' : '', r.pending ? r.pending + ' fix request' + (r.pending > 1 ? 's are' : ' is') + ' waiting' : '', clash ? 'some shifts overlap, so that time is counted twice' : '', ahead ? 'the totals include ' + ahead + ' shift' + (ahead > 1 ? 's' : '') + ' entered ahead that ' + (ahead > 1 ? 'aren’t' : 'isn’t') + ' over yet' : ''].filter(Boolean).join('; ') + '.</div>' : '')
        + '<div class="bar noprint"><button type="button" class="btn main" id="add">+ Add a shift</button><button type="button" class="btn" id="print">Print</button><a class="btn" href="/timeclock/api/hours.xlsx?from=' + r.from + '&to=' + r.to + '">Spreadsheet</a></div>'
        + '<div class="card"><h2>Hours and tips</h2>' + (r.people.length ? '<div class="scroll"><table><tr><th>Employee</th><th class="n">Regular</th><th class="n">Overtime</th><th class="n">Total</th><th class="n">Card tips</th><th class="n">Cash tips</th><th class="n">Total tips</th></tr>' + r.people.map(function (p) { return '<tr><td>' + name(p) + (p.open ? ' <span class="bad">*</span>' : '') + '</td><td class="n">' + TC.dec(p.reg) + '</td><td class="n' + (p.ot ? ' bad' : '') + '">' + TC.dec(p.ot) + '</td><td class="n"><b>' + TC.dec(p.reg + p.ot) + '</b></td><td class="n">' + money(p.card) + '</td><td class="n">' + money(p.cash) + '</td><td class="n"><b>' + money(p.card + p.cash) + '</b></td></tr>'; }).join('') + '<tr><td><b>Everyone</b></td><td class="n"><b>' + TC.dec(reg) + '</b></td><td class="n"><b>' + TC.dec(ot) + '</b></td><td class="n"><b>' + TC.dec(reg + ot) + '</b></td><td class="n"><b>' + money(card) + '</b></td><td class="n"><b>' + money(cash) + '</b></td><td class="n"><b>' + money(card + cash) + '</b></td></tr></table></div>' : '<p class="muted">No hours or tips in this pay period.</p>') + '<p class="muted">Overtime is time over ' + r.ot_hours + ' hours in a work week.' + (r.round ? ' Each clock-in and clock-out is rounded to the nearest ' + r.round + ' minutes.' : '') + (open ? ' * has a shift with no end time.' : '') + ' Tips are the ones saved on the Tips tab for days in this pay period, after the card charge.' + '</p></div>'
        + r.people.map(function (p) { return '<div class="card"><h2>' + esc(p.name) + '</h2><div class="scroll"><table>' + p.shifts.map(function (s) { return '<tr><td>' + TC.day(s['in'].date) + '</td><td>' + span(s) + (s.ahead ? ' <span class="muted">entered ahead</span>' : s.edited ? ' <span class="muted">' + (s.in_how === 'admin' ? 'entered by an admin' : 'corrected') + '</span>' : '') + (s.clash ? ' <span class="bad">Overlaps another shift</span>' : '') + paid(s) + where(s) + notes(s) + '</td><td class="n">' + (s.out ? TC.dec(s.reg + s.ot) + (s.ot ? '<div class="bad">' + TC.dec(s.ot) + ' overtime</div>' : '') : '') + '</td><td class="n noprint">' + noteBtn(s) + ' <button type="button" class="btn sm" data-s="' + s.id + '">Change</button></td></tr>'; }).join('') + p.notes.map(function (n) { return '<tr><td>' + TC.day(n.date) + '</td><td>' + dayNote(n.note) + '</td><td></td><td class="n noprint">' + dayBtn(p.id, n.date, n.note) + '</td></tr>'; }).join('') + p.tips.map(function (t) { return '<tr><td>' + TC.day(t.date) + '</td><td>' + KINDS[t.kind] + ' tips' + (t.grooming ? ', grooming' : '') + '</td><td class="n">' + money(t.cents) + '</td><td class="noprint"></td></tr>'; }).join('') + '</table></div></div>'; }).join('')
        + (r.people.length ? '<div class="printonly">Printed ' + TC.when(Date.now()) + '</div>' : '');
      each(view, '[data-d]', function (b) { b.onclick = function () { hoursDate = b.getAttribute('data-d'); hours(); }; });
      each(view, '[data-s]', function (b) { b.onclick = function () { var s; r.people.forEach(function (p) { p.shifts.forEach(function (x) { if (String(x.id) === b.getAttribute('data-s')) s = x; }); }); editShift(r.staff, s, null, hours); }; });
      noteBtns(r.people, hours);
      dayBtns(function (id, date) { var p = r.people.filter(function (x) { return String(x.id) === id; })[0]; return { name: p.name, note: p.notes.filter(function (n) { return n.date === date; })[0].note }; }, hours);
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
  function pick(list, cur, name) { return list.map(function (v) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + esc(name(v)) + '</option>'; }).join(''); }
  // The times picked on the form, and what they mean for a 6 AM shift.
  function remTimes() { var x = $('fRem').elements, a = []; for (var i = 1; i <= Number(x.n.value); i++) a.push(Number(x['w' + i].value)); return a; }
  function remShow() {
    var a = remTimes();
    each($('fRem'), '[data-when]', function (l) { TC.show(l, Number(l.getAttribute('data-when')) <= a.length); });
    $('remEx').textContent = 'For a shift at 6:00 AM: ' + a.slice().sort(function (p, q) { return q - p; }).map(function (m) { var t = 360 - m, d = 0; while (t < 0) { t += 1440; d++; } return TC.t12((t < 600 ? '0' : '') + Math.floor(t / 60) + ':' + (t % 60 < 10 ? '0' : '') + t % 60) + (d === 1 ? ' the day before' : d ? ' ' + d + ' days before' : ''); }).join(', then ') + '.';
  }
  function remindCard(m) {
    var spare = [720, 120, 30, 60].filter(function (c) { return m.at.indexOf(c) < 0; });
    var st = { sent: '<span class="good">Sent</span>', failed: '<span class="bad">Failed</span>', sending: 'Not finished', unsure: 'Not sure' };
    return '<div class="card"><h2>Shift reminders</h2><p class="muted">Sent before each shift on the work schedule, unless the person is already clocked in that day. Email addresses come from HR, on each person’s Staff page.</p>'
      + (m.email_ready ? '' : '<div class="warn">Email isn’t set up on the server, so no emails will go out.</div>') + (m.text_ready ? '' : '<div class="warn">Texts aren’t set up yet, so only emails go out. You can already add cell numbers.</div>')
      + '<label class="tick"><input type="checkbox" id="remOn"' + (m.on ? ' checked' : '') + '>Send shift reminders</label>'
      + '<form class="set" id="fRem"><label>Reminders for each shift <select name="n">' + pick(TC.nums(m.most), m.at.length, String) + '</select></label>' + TC.nums(m.most).map(function (n) { return '<label data-when="' + n + '">' + (['First', 'Second', 'Third'][n - 1] || 'Next') + ' reminder <select name="w' + n + '">' + pick(m.choices, m.at[n - 1] || spare[n - m.at.length - 1], function (c) { return TC.lead(c) + ' before'; }) + '</select></label>'; }).join('') + '<p class="muted" id="remEx"></p><button class="btn main">Save</button></form><div class="scroll" style="margin-top:16px"><table><tr><th>Employee</th><th>Email</th><th>Text</th><th></th></tr>'
      + m.people.map(function (p) { return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + (!p.email ? '<span class="bad">No address</span>' : p.email_on ? esc(p.email) : 'Off') + '</td><td>' + (p.text_on ? esc(TC.phoneNo(p.phone)) : 'Off') + '</td><td class="n"><button type="button" class="btn sm" data-rem="' + p.id + '">Change</button></td></tr>'; }).join('') + '</table></div>'
      + (m.log.length ? '<h2>Last reminders</h2><table>' + m.log.map(function (x) { return '<tr><td><b>' + esc(x.name) + '</b> ' + (x.kind === 'text' ? 'text' : 'email') + '<div class="muted">' + TC.lead(x.lead) + ' before the shift on ' + TC.when(x.start_at) + '</div></td><td class="n">' + st[x.status] + (x.status === 'sent' ? ' ' + TC.time(x.at) : '') + '</td></tr>' + (x.error ? '<tr><td colspan="2" class="muted">' + esc(x.error) + '</td></tr>' : ''); }).join('') + '</table>' : '') + '</div>';
  }
  function setup() {
    get('setup', function (r) {
      var s = r.settings, WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var opt = function (v, t, cur) { return '<option value="' + v + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(t) + '</option>'; };
      view.innerHTML = '<div class="card"><h2>Employees</h2><p class="muted">PINs are for the shared iPad. A PIN can’t be looked up later, only replaced.</p><div class="scroll"><table><tr><th>On the clock</th><th>PIN</th><th>Name on the work schedule</th></tr>' + r.people.map(function (p) {
        var auto = r.sched.filter(function (x) { return x.user_id === p.id; })[0];
        return '<tr><td><label class="tick"><input type="checkbox" data-on="' + p.id + '"' + (p.on ? ' checked' : '') + '>' + esc(p.name) + '</label></td><td>' + (p.on ? '<button type="button" class="btn sm" data-pin="' + p.id + '">' + (p.pin ? 'Change PIN' : 'Set PIN') + '</button>' : '') + '</td><td>' + (!p.on ? '' : '<select data-sp="' + p.id + '">' + opt('', auto ? auto.name + ' (linked)' : 'Not on it', p.sched_person || '') + r.sched.filter(function (x) { return !auto || x.id !== auto.id; }).map(function (x) { return opt(x.id, x.name, p.sched_person); }).join('') + '</select>') + '</td></tr>'; }).join('') + '</table></div></div>'
        + remindCard(r.remind)
        + '<div class="card"><h2>Shared iPads</h2>' + (r.devices.length ? '<table>' + r.devices.map(function (d) { return '<tr><td><b>' + esc(d.name) + '</b><div class="muted">Last used ' + (d.last_seen ? TC.when(d.last_seen) : 'never') + '</div></td><td class="n"><button type="button" class="btn no sm" data-dev="' + d.id + '">Turn off</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">No iPad is set up yet.</p>') + '<p>Open this page on the iPad you want to use, then tap:</p><button type="button" class="btn main" id="dev">Make this device a clock</button>' + (r.here ? ' <a class="btn" href="/timeclock/kiosk">Open the clock here</a>' : '') + '</div>'
        + '<div class="card"><h2>Phones signed in</h2><p class="muted">The phone app: <a href="/timeclock/phone" target="_blank" rel="noopener">thepack.motherpuppers.net/timeclock/phone</a>. Each person signs in once and stays signed in.</p>' + (r.phones.length ? '<table>' + r.phones.map(function (d) { return '<tr><td><b>' + esc(d.who) + '</b> ' + esc(d.name) + '<div class="muted">Last used ' + TC.when(d.last_seen) + (d.lock ? ' · asks for face or fingerprint' : '') + '</div></td><td class="n"><button type="button" class="btn no sm" data-ph="' + d.id + '">Sign out</button></td></tr>'; }).join('') + '</table>' : '<p>No phone is signed in yet.</p>')
        + (r.passkeys.length ? '<h2>Passkeys</h2><p class="muted">These sign a person in without a password. Signing out a phone also removes the passkey last used on it.</p><table>' + r.passkeys.map(function (k) { return '<tr><td><b>' + esc(k.who) + '</b> ' + esc(k.name) + '<div class="muted">Added ' + TC.when(k.created_at) + (k.last_used ? ' · last used ' + TC.when(k.last_used) : '') + (k.pack ? ' · opens The Pack too' : ' · timeclock app only') + '</div></td><td class="n"><button type="button" class="btn no sm" data-pk="' + esc(k.id) + '">Remove</button></td></tr>'; }).join('') + '</table>' : '') + '</div>'
        + '<div class="card"><h2>Pay period and overtime</h2><form class="set" id="fPay"><label>Pay period <select name="period_type">' + [['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['semimonthly', '1st–15th and 16th–end of month'], ['monthly', 'Once a month']].map(function (x) { return opt(x[0], x[1], s.period_type); }).join('') + '</select></label><label id="anc">First day of any pay period <input type="date" name="period_anchor" value="' + esc(s.period_anchor) + '"></label><label>Work week starts on <select name="week_start">' + WD.map(function (d, i) { return opt(i, d, s.week_start); }).join('') + '</select></label><label>Rounding <select name="round">' + opt(15, 'Nearest 15 minutes', s.round) + opt(0, 'None, exact minutes', s.round) + '</select></label><label>Overtime after this many hours a week <input type="number" name="ot_hours" value="' + s.ot_hours + '" step="0.5"></label><label>Count as late after this many minutes <input type="number" name="grace" value="' + s.grace + '"></label><button class="btn main">Save</button></form></div>'
        + '<div class="card"><h2>Clocking in by phone</h2>' + (s.place_set ? '' : '<div class="warn">The location is set from the street address, so it may be a little off. Next time you’re at the building, tap “I’m at the building now”.</div>') + '<form class="set" id="fPh"><label class="tick"><input type="checkbox" name="phones"' + (s.phones ? ' checked' : '') + '>Let people clock in on their phone</label><label>Flag clock-ins farther away than this, in feet <input type="number" name="feet" value="' + Math.round(s.radius * 3.281 / 5) * 5 + '"></label><button class="btn main">Save</button> <button type="button" class="btn" id="here">I’m at the building now</button> <a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + s.lat + ',' + s.lng + '">See it on a map</a></form></div>';
      var anc = function () { TC.show($('anc'), /weekly/.test($('fPay').elements.period_type.value)); };
      $('remOn').onchange = function () { var c = this; TC.call('PUT', 'settings', { remind: c.checked }, function () { toast(c.checked ? 'Shift reminders are on' : 'Shift reminders are off'); }, function (m, code) { c.checked = !c.checked; fail(m, code); }); };
      remShow(); $('fRem').onchange = remShow;
      $('fRem').onsubmit = function (e) { e.preventDefault(); send('PUT', 'settings', { remind_at: remTimes() }, function () { toast('Reminder times saved'); setup(); }); };
      each(view, '[data-rem]', function (b) { b.onclick = function () { var p = r.remind.people.filter(function (x) { return String(x.id) === b.getAttribute('data-rem'); })[0]; TC.remindBox({ box: box }, p, p.name, 'remind/' + p.id, setup); }; });
      anc(); $('fPay').elements.period_type.onchange = anc;
      each(view, '[data-on]', function (c) { c.onchange = function () { TC.call('PUT', 'people/' + c.getAttribute('data-on'), { on: c.checked }, function () { if (Number(c.getAttribute('data-on')) === me.id) me.on = c.checked; setup(); }, function (m, code) { c.checked = !c.checked; fail(m, code); }); }; });
      each(view, '[data-sp]', function (c) { c.onchange = function () { send('PUT', 'people/' + c.getAttribute('data-sp'), { sched_person: c.value }, function () { toast('Saved'); }); }; });
      each(view, '[data-pin]', function (b) { b.onclick = function () { var p = r.people.filter(function (x) { return String(x.id) === b.getAttribute('data-pin'); })[0]; box('PIN for ' + p.name, '<label>4 numbers <input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label>', function (f, done, bad) { TC.call('PUT', 'people/' + p.id, { pin: f.elements.pin.value }, function () { done('PIN saved'); setup(); }, bad); }); $('boxForm').elements.pin.focus(); }; });
      each(view, '[data-pk]', function (b) { b.onclick = function () { if (confirm('Remove this passkey? They can still sign in with their password.')) send('DELETE', 'passkeys/' + b.getAttribute('data-pk'), null, setup); }; });
      each(view, '[data-ph]', function (b) { b.onclick = function () { if (confirm('Sign this phone out of the timeclock?')) send('DELETE', 'phones/' + b.getAttribute('data-ph'), null, setup); }; });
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

  // scheduling: two pages under one tab
  var sched = TC.scheduling({ get: get, box: box, toast: toast, fail: fail, each: each, at: function (t) { return tab === t; } }), UNDER = { work: 'schedule' };
  var VIEWS = { schedule: sched.schedule, work: sched.work, today: today, hours: hours, fixes: fixes, tips: function () { tips(tipDraft[tipKind] && tipDraft[tipKind].date); }, mine: mine, setup: setup };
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
    $('tabs').innerHTML = TABS.filter(function (t) { return r.admin || t[0] === 'mine'; }).map(function (t) { return '<a href="#' + t[0] + '">' + t[1] + (t[0] === 'fixes' ? ' <span class="badge hidden" id="fixN"></span>' : '') + '</a>'; }).join('');
    window.addEventListener('hashchange', route);
    route(); badge();
    setInterval(function () { if (!document.hidden && tab === 'today' && !dayDate) today(); }, 60000);
    if (window.fetch && window.mpIdle) window.mpIdle({ ping: '/timeclock/api/ping', onSignedOut: out });
  }, out);
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
})();
