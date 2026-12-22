// Owners' scheduling pages (trial, 2026-12-22): Schedule (PawPartner), Time off and Work schedule.
// Same records as the HR portal, through server/scheduling.js.
TC.scheduling = function (ui) {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), each = ui.each, WORK = 'https://schedules.motherpuppers.net/';
  var DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var STATUS = { pending: 'Waiting', approved: 'Approved', denied: 'Not approved', cancelled: 'Cancelled' };
  var week = '', who = '', month = '', layout = 'list', waiting = 0;
  function today() { return TC.parts(Date.now()).date; }
  function utc(d) { return new Date(d + 'T12:00:00Z'); }
  function add(d, n) { return new Date(utc(d).getTime() + n * 86400000).toISOString().slice(0, 10); }
  function monday(d) { return add(d, -((utc(d).getUTCDay() + 6) % 7)); }
  function long(d) { return TC.day(d) + ', ' + d.slice(0, 4); }
  function t(x) { return TC.t12(x).replace(':00', ''); }
  function mins(x) { return Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)); }
  function hours(e) { return e.kind === 'shift' && e.start_time && e.end_time && e.start_date === e.end_date ? Math.max(0, mins(e.end_time) - mins(e.start_time)) / 60 : 0; }
  function total(list) { return list.reduce(function (n, e) { return n + hours(e); }, 0); }
  function hrs(n) { return Math.round(n * 100) / 100 + (n === 1 ? ' hr' : ' hrs'); }
  function on(list, d) { return list.filter(function (e) { return e.start_date <= d && e.end_date >= d; }); }
  function days(from, n) { var a = []; for (var i = 0; i < n; i++) a.push(add(from, i)); return a; }
  function setBadge(n) { waiting = n; each(document, '[data-wait]', function (b) { b.textContent = n; TC.show(b, n > 0); }); }
  function head(tab) {
    return '<div class="bar noprint">' + [['schedule', 'Schedule'], ['timeoff', 'Time off'], ['work', 'Work schedule']].map(function (x) {
      return '<a class="btn' + (x[0] === tab ? ' main' : '') + '" href="#' + x[0] + '">' + x[1] + (x[0] === 'timeoff' ? ' <span class="badge' + (waiting ? '' : ' hidden') + '" data-wait>' + waiting + '</span>' : '') + '</a>'; }).join('') + '</div>';
  }

  // ---- Schedule, from PawPartner ----
  function off(e) { return 'Unavailable' + (e.start_time && !(e.start_time <= '06:00' && e.end_time >= '21:00') ? ' ' + t(e.start_time) + '–' + t(e.end_time) : ''); }
  function chip(e, color) { return e.kind === 'shift' ? '<div class="chip" style="border-color:' + esc(color || '#7357a4') + '" title="' + esc(e.job || 'Shift') + '">' + (e.start_time ? t(e.start_time) + '–' + t(e.end_time) : 'All day') + '</div>' : '<div class="chip off">' + off(e) + (e.note ? '<div>' + esc(e.note) + '</div>' : '') + '</div>'; }
  function listOf(events) {
    var out = '', wk = '';
    events.forEach(function (e) {
      var m = monday(e.start_date);
      if (m !== wk) { wk = m; var h = total(events.filter(function (x) { return monday(x.start_date) === m; })); out += '<tr><th colspan="3">Week of ' + TC.day(m) + (h ? ' · ' + hrs(h) : '') + '</th></tr>'; }
      out += '<tr' + (e.end_date < today() ? ' class="past"' : '') + '><td>' + TC.day(e.start_date) + (e.end_date !== e.start_date ? ' – ' + TC.day(e.end_date) : '') + '</td><td>' + (e.start_time ? t(e.start_time) + ' – ' + t(e.end_time) : 'All day') + '</td><td>' + (e.kind === 'shift' ? esc(e.job || 'Shift') + (hours(e) ? ' <span class="muted">(' + hrs(hours(e)) + ')</span>' : '') : '<b>Unavailable</b>') + (e.note ? '<div class="muted">' + esc(e.note) + '</div>' : '') + '</td></tr>';
    });
    return out ? '<div class="scroll"><table>' + out + '</table></div>' : '<p class="muted">Nothing in PawPartner for these dates.</p>';
  }
  function calendar(events, from, to) {
    var rows = '';
    for (var w = from; w <= to; w = add(w, 7)) rows += '<tr>' + days(w, 7).map(function (d) { return '<td class="' + (d.slice(0, 7) !== month ? 'past ' : '') + (d === today() ? 'now' : '') + '"><b>' + Number(d.slice(8)) + '</b>' + on(events, d).map(function (e) { return chip(e); }).join('') + '</td>'; }).join('') + '</tr>';
    return '<div class="scroll"><table class="grid cal"><tr>' + DOW.map(function (d) { return '<th>' + d + '</th>'; }).join('') + '</tr>' + rows + '</table></div>';
  }
  function moveMonth(n) { var k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + n, m = k % 12 + 1; month = Math.floor(k / 12) + '-' + (m < 10 ? '0' : '') + m; }
  function sync(s) { return '<p class="muted">' + (s.synced_at ? 'From PawPartner, updated ' + TC.when(s.synced_at) : 'Not loaded from PawPartner yet') + (s.error ? ' <span class="bad">The last try failed: ' + esc(s.error) + '</span>' : '') + '. Shifts here are set in PawPartner.</p>'; }
  function schedule() {
    week = week || monday(today()); month = month || today().slice(0, 7);
    ui.get('sched/admin/schedule?from=' + week + '&to=' + add(week, 6), function (w) {
      var key = function (p) { return p.id ? 'user=' + p.id : 'pp=' + encodeURIComponent(p.name); };
      if (who && !w.rows.some(function (p) { return key(p) === who; })) who = '';
      var pick = '<select id="sWho" aria-label="Whose schedule">' + '<option value="">Everyone (week)</option>' + w.rows.map(function (p) { return '<option value="' + esc(key(p)) + '"' + (key(p) === who ? ' selected' : '') + '>' + esc(p.name) + (p.id ? '' : ' (no login)') + '</option>'; }).join('') + '</select>';
      var tools = '<div class="bar noprint schedbar">' + pick + ' <button type="button" class="btn" id="sRef">Refresh from PawPartner</button></div>';
      var wire = function () {
        $('sWho').onchange = function () { who = this.value; schedule(); };
        $('sRef').onclick = function () { var b = this; b.disabled = true; TC.call('POST', 'sched/admin/schedule/refresh', {}, function (r) { ui.toast('Updated: ' + r.count + ' entries'); if (ui.at('schedule')) schedule(); }, function (m, c) { b.disabled = false; ui.fail(m, c); }); };
        each(view, '[data-go]', function (b) { b.onclick = function () { var v = b.getAttribute('data-go'); if (who) { if (v) moveMonth(Number(v)); else month = today().slice(0, 7); } else week = v ? add(week, Number(v) * 7) : monday(today()); schedule(); }; });
        each(view, '[data-lay]', function (b) { b.onclick = function () { layout = b.getAttribute('data-lay'); schedule(); }; });
      };
      var nav = function (title, unit, here) { return '<div class="bar"><button type="button" class="btn noprint" data-go="-1" aria-label="' + unit + ' before">←</button> <h2>' + title + '</h2><button type="button" class="btn noprint" data-go="1" aria-label="' + unit + ' after">→</button>' + (here ? '' : '<button type="button" class="btn noprint" data-go="">This ' + unit.toLowerCase() + '</button>') + '</div>'; };
      if (!who) {
        var ds = days(week, 7);
        view.innerHTML = head('schedule') + '<div class="card">' + tools + nav('Week of ' + long(week), 'Week', week === monday(today())) + sync(w.sync)
          + '<div class="scroll"><table class="grid"><tr><th>Staff</th>' + ds.map(function (d) { return '<th>' + TC.day(d) + '</th>'; }).join('') + '<th>Hours</th></tr>'
          + w.rows.map(function (p) { var h = total(p.events.filter(function (e) { return e.start_date >= week; })); return '<tr><td><span class="dot" style="background:' + esc(p.color) + '"></span><b>' + esc(p.name) + '</b>' + (!p.id ? '<div class="muted">no login</div>' : p.person ? '' : '<div class="muted">not in PawPartner</div>') + '</td>' + ds.map(function (d) { return '<td' + (d === today() ? ' class="now"' : '') + '>' + on(p.events, d).map(function (e) { return chip(e, p.color); }).join('') + '</td>'; }).join('') + '<td class="n"><b>' + (h ? hrs(h) : '') + '</b></td></tr>'; }).join('')
          + '</table></div></div><div class="card noprint" id="sGroom"></div>';
        wire(); groomers();
        return;
      }
      var cal = layout === 'cal', first = month + '-01', next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12)).toISOString().slice(0, 10);
      var from = cal ? monday(first) : add(today(), -7), to = cal ? add(monday(next), 6) : add(today(), 84);
      ui.get('sched/schedule?from=' + from + '&to=' + to + '&' + who, function (r) {
        view.innerHTML = head('schedule') + '<div class="card">' + tools + '<h2>' + esc(r.name) + '’s schedule</h2><div class="bar noprint"><button type="button" class="btn sm' + (cal ? '' : ' main') + '" data-lay="list">List</button><button type="button" class="btn sm' + (cal ? ' main' : '') + '" data-lay="cal">Calendar</button></div>' + sync(r.sync)
          + (r.source === 'none' ? '<p>' + esc(r.name) + ' is a groomer, so they don’t have a schedule here.</p>' : !r.person ? '<p>This login isn’t matched to anyone in PawPartner. Pick their PawPartner name on their Staff page in HR.</p>'
            : cal ? nav(MON[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4), 'Month', month === today().slice(0, 7)) + calendar(r.events, from, to) : listOf(r.events)) + '</div>';
        wire();
      });
    });
  }
  function groomers() {
    var box = $('sGroom');
    TC.call('GET', 'sched/admin/grooming', null, function (list) {
      box.innerHTML = '<h2>Groomers</h2><p class="muted">Groomers are left off the staff schedule above, and are the ones who get grooming tips on the Tips tab.</p>' + list.map(function (u) { return '<label class="tick"><input type="checkbox" value="' + u.id + '"' + (u.grooming ? ' checked' : '') + '><span class="dot" style="background:' + esc(u.color) + '"></span>' + esc(u.name) + '</label>'; }).join('');
      each(box, 'input', function (c) { c.onchange = function () {
        var ids = []; each(box, 'input', function (x) { if (x.checked) ids.push(Number(x.value)); x.disabled = true; });
        TC.call('PUT', 'sched/admin/grooming', { ids: ids }, function () { ui.toast('Groomers updated'); if (ui.at('schedule')) schedule(); }, function (m, code) { each(box, 'input', function (x) { x.disabled = false; }); c.checked = !c.checked; ui.fail(m, code); });
      }; });
    }, function (m) { box.innerHTML = '<p class="bad">' + esc(m) + '</p>'; });
  }

  // ---- Time off ----
  function span(r) { return (r.start_date === r.end_date ? long(r.start_date) : TC.day(r.start_date) + ' – ' + long(r.end_date)) + (r.start_time ? ', ' + t(r.start_time) + ' – ' + t(r.end_time) : ''); }
  function size(r) { var n = Math.round((utc(r.end_date) - utc(r.start_date)) / 86400000) + 1; return r.start_time ? 'part of the day' : n + (n === 1 ? ' day' : ' days'); }
  function item(r) {
    var b = function (act, label, cls) { return '<button type="button" class="btn sm ' + (cls || '') + '" data-act="' + act + '" data-id="' + r.id + '">' + label + '</button> '; }, s = r.status, done = s === 'approved' || s === 'denied';
    return '<tr' + (r.end_date < today() ? ' class="past"' : '') + '><td><b>' + esc(r.name) + '</b> · <b>' + esc(span(r)) + '</b> <span class="muted">(' + size(r) + ')</span>'
      + '<div class="muted"><b class="' + (s === 'approved' ? 'good' : s === 'denied' ? 'bad' : '') + '">' + STATUS[s] + '</b> · ' + (r.entered_by ? 'from paper, entered by ' + esc(r.entered_by_name || '') : 'asked') + ' ' + TC.when(r.created_at) + (r.decided_at && done ? ' · answered by ' + esc(r.decided_by_name || '') + ' ' + TC.when(r.decided_at) : '') + (s === 'cancelled' && r.cancelled_by_name ? ' · cancelled by ' + esc(r.cancelled_by_name) : '') + '</div>'
      + (r.reason ? '<div>“' + esc(r.reason) + '”</div>' : '') + (r.decision_note ? '<div><b>' + esc(r.decided_by_name || 'Answer') + ':</b> ' + esc(r.decision_note) + '</div>' : '')
      + (r.paper_file ? '<div><a target="_blank" rel="noopener" href="/timeclock/api/sched/admin/timeoff/' + r.id + '/paper">Copy of the paper</a></div>' : '') + (r.staff_email_error && done ? '<div class="bad">The email to them failed: ' + esc(r.staff_email_error) + '</div>' : '')
      + '<div class="noprint acts2">' + (s === 'pending' || s === 'denied' ? b('approved', 'Approve', 'main') : '') + (s === 'pending' ? b('denied', 'Deny', 'no') : '') + (r.staff_email_error && done ? b('email', 'Send the email again') : '') + b('paper', r.paper_file ? 'Replace paper copy' : 'Add paper copy') + (r.paper_file ? b('unpaper', 'Remove paper copy', 'no') : '') + (s === 'pending' || s === 'approved' ? b('cancel', 'Cancel time off', 'no') : '') + '</div></td></tr>';
  }
  function told(r, name) { return r.emailed ? ', and emailed ' + name : r.no_email ? '. ' + name + ' has no email on file' : r.error ? '. The email failed: ' + r.error : ''; }
  function again() { if (ui.at('timeoff')) timeoff(); else count(); }
  function timeoff() {
    ui.get('sched/admin/timeoff', function (r) {
      setBadge(r.pending.length);
      var all = r.pending.concat(r.decided), list = function (x, none) { return x.length ? '<table>' + x.map(item).join('') + '</table>' : '<p class="muted">' + none + '</p>'; };
      view.innerHTML = head('timeoff') + '<div class="card"><h2>Waiting for an answer</h2>' + list(r.pending, 'No requests are waiting.') + '<p class="noprint"><button type="button" class="btn main" id="oNew">+ Enter a paper request</button></p>' + (r.email_ready ? '' : '<p class="bad">Staff email isn’t set up, so people won’t get an email with your answer.</p>') + '</div>'
        + '<div class="card"><h2>Answered</h2><p class="muted">Still to come, and the last 60 days.</p>' + list(r.decided, 'Nothing yet.') + '</div>';
      $('oNew').onclick = paper;
      each(view, '[data-act]', function (b) { b.onclick = function () { act(b.getAttribute('data-act'), all.filter(function (x) { return String(x.id) === b.getAttribute('data-id'); })[0]); }; });
    });
  }
  function act(what, r) {
    var url = 'sched/admin/timeoff/' + r.id + '/', run = function (method, u, body, msg) { TC.call(method, u, body, function (x) { ui.toast(typeof msg === 'function' ? msg(x) : msg); again(); }, ui.fail); };
    if (what === 'approved' || what === 'denied') {
      var yes = what === 'approved';
      return ui.box(yes ? 'Approve time off' : 'Deny time off', '<p><b>' + esc(r.name) + '</b>: ' + esc(span(r)) + ' (' + size(r) + ')</p>' + (r.reason ? '<p>“' + esc(r.reason) + '”</p>' : '') + '<label>Note to ' + esc(r.name) + ' (optional) <textarea name="note" maxlength="1000"></textarea></label><p class="muted">' + (r.email === false ? esc(r.name) + ' has no email on file. They’ll see your answer in HR.' : esc(r.name) + ' gets an email with your answer and this note.') + (yes ? ' It goes on the work schedule right away.' : '') + '</p>',
        function (f, done, bad) { TC.call('POST', url + 'decide', { status: what, note: f.elements.note.value }, function (x) { done((yes ? 'Approved' : 'Denied') + told(x, r.name)); again(); }, bad); }, { ok: yes ? 'Approve' : 'Deny' });
    }
    if (what === 'cancel') { if (confirm('Cancel ' + r.name + '’s time off for ' + span(r) + '?' + (r.status === 'approved' ? ' It comes off the work schedule.' : ''))) run('POST', 'sched/timeoff/' + r.id + '/cancel', {}, 'Cancelled'); return; }
    if (what === 'unpaper') { if (confirm('Remove the copy of the paper? The time off itself stays.')) run('DELETE', url + 'paper', null, 'Copy removed'); return; }
    if (what === 'email') return run('POST', url + 'email', {}, function (x) { return x.emailed ? 'Emailed ' + r.name : 'Not sent' + told(x, r.name); });
    ui.box('Copy of the paper', '<label>A scan or photo <input type="file" name="file" required accept=".pdf,.doc,.docx,image/*"></label>', function (f, done, bad) { TC.call('POST', url + 'paper', new FormData(f), function () { done('Copy saved'); again(); }, bad); });
  }
  function paper() {
    TC.call('GET', 'sched/people', null, function (staff) {
      var min = add(today(), -366);
      ui.box('Enter a paper time-off request', '<label>Employee <select name="user_id" required><option value="">Pick…</option>' + staff.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>'
        + '<div class="pair"><label>First day off <input type="date" name="start_date" required min="' + min + '"></label><label>Last day off <input type="date" name="end_date" required min="' + min + '"></label></div>'
        + '<label class="tick" id="oPart"><input type="checkbox" name="part_day" value="1">Only part of the day</label><div class="pair hidden" id="oTimes"><label>From <input type="time" name="start_time"></label><label>Until <input type="time" name="end_time"></label></div>'
        + '<label>Their note, as written (optional) <textarea name="reason" maxlength="1000"></textarea></label><label>Answer <select name="status"><option value="approved">Approved</option><option value="pending">Not answered yet</option><option value="denied">Not approved</option></select></label>'
        + '<div id="oAns"><label>Note to them (optional) <textarea name="note" maxlength="1000"></textarea></label><label class="tick"><input type="checkbox" name="email" value="1">Email them the answer <span class="muted" id="oNo"></span></label></div><label>Copy of the paper (optional) <input type="file" name="file" accept=".pdf,.doc,.docx,image/*"></label><p class="muted">Approved time off goes on the work schedule right away.</p>',
        function (f, done, bad) {
          var d = new FormData(), e = f.elements;
          ['user_id', 'start_date', 'end_date', 'reason', 'status', 'note'].forEach(function (k) { d.append(k, e[k].value); });
          ['start_time', 'end_time'].forEach(function (k) { d.append(k, e.part_day.checked ? e[k].value.slice(0, 5) : ''); });
          d.append('part_day', e.part_day.checked ? '1' : '0'); d.append('email', e.email.checked && e.status.value !== 'pending' ? '1' : '0');
          if (e.file.files[0]) d.append('file', e.file.files[0]);
          TC.call('POST', 'sched/admin/timeoff', d, function (x) { done('Saved' + told(x, x.request.name)); again(); }, bad);
        });
      var e = $('boxForm').elements, fix = function () {
        if (e.start_date.value && (!e.end_date.value || e.end_date.value < e.start_date.value)) e.end_date.value = e.start_date.value;
        var one = !!e.start_date.value && e.start_date.value === e.end_date.value, p = staff.filter(function (x) { return String(x.id) === e.user_id.value; })[0], none = !!p && !p.email;
        if (!one) e.part_day.checked = false;
        TC.show($('oPart'), one); TC.show($('oTimes'), e.part_day.checked); TC.show($('oAns'), e.status.value !== 'pending');
        e.start_time.required = e.end_time.required = e.part_day.checked;
        e.email.disabled = none; if (none) e.email.checked = false; $('oNo').textContent = none ? '(' + p.name + ' has no email on file)' : '';
      };
      ['user_id', 'start_date', 'end_date', 'part_day', 'status'].forEach(function (k) { e[k].onchange = fix; }); fix();
    }, ui.fail);
  }

  // ---- Work schedule: the schedules site itself, in a frame ----
  function work() {
    view.innerHTML = head('work') + '<p class="noprint"><a href="' + WORK + '" target="_blank" rel="noopener">Open it in a new window</a></p><iframe class="workframe" src="' + WORK + '" title="Work schedule"></iframe>';
    var f = view.querySelector('iframe'), fit = function () { if (document.body.contains(f)) f.style.height = Math.max(440, window.innerHeight - f.getBoundingClientRect().top - 12) + 'px'; else window.removeEventListener('resize', fit); };
    fit(); window.addEventListener('resize', fit);
  }
  function count() { TC.call('GET', 'sched/admin/timeoff', null, function (r) { setBadge(r.pending.length); }, function () {}); }
  return { schedule: schedule, timeoff: timeoff, work: work, count: count };
};
