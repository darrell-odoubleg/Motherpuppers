// The phone app: your own clock, schedule, time off and time corrections. Opened from the Home Screen (iPhone) or the Android app.
(function () {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), me = null, boot = '', tab = 'clock', seq = 0, cold = true, ui = TC.ui(signIn), ua = navigator.userAgent;
  var inApp = /MPTimeclock\//.test(ua) || navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  var draw = TC.mine({ ui: ui, out: signIn, me: function () { return me; }, showing: function () { return !!me && (tab === 'clock' || tab === 'hours'); }, part: function () { return tab; } });
  function show(r) {
    if (boot && r.v !== boot) return location.reload();   // the app was updated
    boot = r.v; cold = false; me = { on: r.on, admin: false };
    $('who').textContent = r.name;
    bar(); draw(r.mine); leave();
  }
  function bar() { TC.show($('tabs'), true); ui.each($('tabs'), 'button', function (b) { b.className = b.getAttribute('data-t') === tab ? 'on' : ''; }); }
  function leave() {
    var p = document.createElement('p'); p.className = 'mid';
    p.innerHTML = '<button type="button" class="btn sm">Face, fingerprint &amp; passkeys</button> <button type="button" class="btn sm">Sign out</button>';
    p.firstChild.onclick = function () { go('keys'); };
    p.lastChild.onclick = function () { if (confirm('Sign out of the timeclock on this phone? You’ll need your password or a passkey to get back in.')) TC.call('POST', 'phone/logout', {}, function () { keys.forget(); signIn(); }, function (m, c) { if (c === 401) signIn(); else ui.toast(m); }); };
    var old = $('leave'); if (old) old.parentNode.removeChild(old);
    p.id = 'leave'; view.parentNode.insertBefore(p, view.nextSibling);
  }
  function tip() {
    if (inApp) return '';
    if (/iPhone|iPad|iPod/.test(ua)) return '<div class="card tip"><h2>Put it on your iPhone</h2><ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (the square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>MP Timeclock</b> from your Home Screen and sign in there.</li></ol></div>';
    if (/Android/.test(ua)) return '<div class="card tip"><h2>Get the Android app</h2><p><a class="btn main" href="/timeclock/clock.apk">Download the app</a></p><p class="muted">Open the file when it finishes. If your phone asks, allow installing from your browser.</p></div>';
    return '';
  }
  // Nothing of theirs stays on the screen, signed out or locked.
  function clear() {
    me = null; tab = 'clock'; seq++; $('who').textContent = ''; TC.show($('tabs'), false);
    TC.show($('shade'), false);
    var old = $('leave'); if (old) old.parentNode.removeChild(old);
  }
  function signIn() {
    clear();
    view.innerHTML = tip() + '<div class="card"><h2>Sign in</h2><p class="muted">Use the same username and password as The Pack. You only do this once on this phone.</p><form id="in"><label>Username <input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><div class="err" id="inErr" role="alert"></div><button class="btn main">Sign in</button></form>' + (keys.web ? '<p class="muted">or</p><button type="button" class="btn" id="pk">Sign in with a passkey</button><div class="err" id="pkErr" role="alert"></div>' : '') + '</div>';
    if (keys.web) keys.signIn($('pk'), $('pkErr'), show);
    $('in').onsubmit = function (e) {
      e.preventDefault();
      var f = this.elements, b = this.querySelector('button');
      b.disabled = true; $('inErr').textContent = '';
      TC.call('POST', 'phone/login', { username: f.username.value, password: f.password.value }, function (r) { show(r); keys.offer(); }, function (m) { b.disabled = false; f.password.value = ''; $('inErr').textContent = m; });
    };
  }
  var keys = TC.keys({ ui: ui, out: signIn, showing: function () { return !!me && tab === 'keys'; } });
  // Waiting for a face, fingerprint or password.
  TC.onlock = function () { clear(); keys.lock(show, load); };
  function busy() { return !$('shade').classList.contains('hidden') || ($('go') && $('go').disabled); }
  // ---- schedule ----
  function plus(d, n) { var a = d.split('-'); return new Date(Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]) + n)).toISOString().slice(0, 10); }
  function offWhen(x) { return TC.day(x.start_date) + (x.end_date !== x.start_date ? ' – ' + TC.day(x.end_date) : '') + (x.start_time ? ', ' + TC.t12(x.start_time) + ' – ' + TC.t12(x.end_time) : ''); }
  function drawSchedule(r) {
    var html = r.off_error ? '<div class="warn">Your time off can’t be shown right now. ' + esc(r.off_error) + '</div>' : '', w, i, d, off, rows, min, any = false;
    for (w = 0; w < r.days.length; w += 7) {
      rows = ''; min = 0;
      for (i = w; i < w + 7; i++) {
        d = r.days[i];
        off = r.off.filter(function (x) { return x.start_date <= d.date && x.end_date >= d.date; });
        d.shifts.forEach(function (s) { min += (s.end - s.start) / 60000; });
        if (!d.shifts.length && !off.length && d.date !== r.today) continue;
        rows += '<tr class="' + (d.date < r.today ? 'past' : d.date === r.today ? 'today' : '') + '"><td><b>' + TC.day(d.date) + '</b>' + (d.date === r.today ? '<div class="muted">Today</div>' : '') + '</td><td>'
          + (d.shifts.map(function (s) { return '<div>' + TC.time(s.start) + ' – ' + TC.time(s.end) + '</div>'; }).join('') || (off.length ? '' : '<span class="muted">Not scheduled</span>'))
          + off.map(function (x) { return '<div class="' + (x.status === 'approved' ? 'good' : 'muted') + '">' + (x.status === 'approved' ? 'Time off' : 'Time off asked for') + (x.start_time ? ', ' + TC.t12(x.start_time) + ' – ' + TC.t12(x.end_time) : '') + '</div>'; }).join('') + '</td></tr>';
      }
      if (min) any = true;
      html += '<div class="card sch"><h2>' + (w === 0 ? 'This week' : w === 7 ? 'Next week' : TC.day(r.days[w].date) + ' – ' + TC.day(r.days[w + 6].date)) + '</h2>' + (rows ? '<table>' + rows + '</table>' : '<p class="muted">Nothing scheduled.</p>') + (min ? '<p class="muted">' + TC.hm(min) + ' scheduled</p>' : '') + '</div>';
    }
    view.innerHTML = (any ? '' : '<div class="card"><p>You’re not on the work schedule for the next ' + r.days.length / 7 + ' weeks. If that’s not right, ask an admin.</p></div>') + html + '<p class="muted">The schedule can change. Check it again before you come in.</p>';
  }
  // ---- time off ----
  function drawOff(r) {
    var open = r.off.filter(function (x) { return x.end_date >= r.today && (x.status === 'pending' || x.status === 'approved'); }).reverse(), rest = r.off.filter(function (x) { return open.indexOf(x) < 0; });
    var row = function (x, can) {
      return '<tr><td><b>' + offWhen(x) + '</b><div>' + ({ pending: 'Waiting for an answer', approved: '<span class="good">Approved</span>', denied: '<span class="bad">Not approved</span>', cancelled: '<span class="muted">Cancelled</span>' }[x.status] || '') + '</div>' + (x.reason ? '<div class="muted">' + esc(x.reason) + '</div>' : '') + (x.decision_note ? '<div>' + esc(x.decided_by_name || 'Admin') + ': ' + esc(x.decision_note) + '</div>' : '') + '</td><td class="n">' + (can ? '<button type="button" class="btn sm" data-c="' + x.id + '">Cancel</button>' : '') + '</td></tr>';
    };
    view.innerHTML = '<div class="card"><h2>Time off</h2><p>Your request goes to Tammie. You’ll see the answer here.</p><button type="button" class="btn main" id="ask">Ask for time off</button></div>'
      + '<div class="card"><h2>Coming up</h2>' + (open.length ? '<table>' + open.map(function (x) { return row(x, true); }).join('') + '</table>' : '<p class="muted">No time off coming up.</p>') + '</div>'
      + (rest.length ? '<div class="card"><h2>Earlier requests</h2><table>' + rest.slice(0, 20).map(function (x) { return row(x, false); }).join('') + '</table></div>' : '');
    $('ask').onclick = function () { ask(r.today); };
    ui.each(view, '[data-c]', function (b) { b.onclick = function () {
      if (!confirm('Cancel this time off?')) return;
      b.disabled = true;
      TC.call('POST', 'phone/timeoff/' + b.getAttribute('data-c') + '/cancel', {}, function (x) { ui.toast('Cancelled'); if (me && tab === 'timeoff') drawOff(x); }, function (m, c) { if (c === 401) return signIn(); b.disabled = false; ui.toast(m); });
    }; });
  }
  function ask(today) {
    ui.box('Ask for time off', '<div class="pair"><label>First day off <input type="date" name="start_date" min="' + plus(today, -30) + '" required></label><label>Last day off <input type="date" name="end_date" min="' + plus(today, -30) + '" required></label></div>'
      + '<label class="check" id="partRow"><input type="checkbox" name="part_day"> Only part of the day</label><div class="pair hidden" id="partTimes"><label>From <input type="time" name="start_time"></label><label>Until <input type="time" name="end_time"></label></div>'
      + '<label>Note for Tammie (optional) <textarea name="reason" rows="3" maxlength="1000"></textarea></label>', function (f, done, bad) {
      var e = f.elements;
      TC.call('POST', 'phone/timeoff', { start_date: e.start_date.value, end_date: e.end_date.value, part_day: e.part_day.checked, start_time: e.start_time.value.slice(0, 5), end_time: e.end_time.value.slice(0, 5), reason: e.reason.value }, function (x) { done('Request sent to Tammie'); if (tab === 'timeoff') drawOff(x); }, bad);
    }, { ok: 'Send request' });
    var e = $('boxForm').elements;
    function sync() {
      if (e.start_date.value && (!e.end_date.value || e.end_date.value < e.start_date.value)) e.end_date.value = e.start_date.value;
      var one = e.start_date.value === e.end_date.value;
      if (!one) e.part_day.checked = false;
      TC.show($('partRow'), one); TC.show($('partTimes'), e.part_day.checked);
      e.start_time.required = e.end_time.required = e.part_day.checked;
    }
    e.start_date.onchange = e.end_date.onchange = e.part_day.onchange = sync; sync();
  }

  function load() {
    var n = ++seq, url = { schedule: 'phone/schedule', timeoff: 'phone/timeoff', keys: 'phone/keys' }[tab] || 'phone/me' + (cold ? '?open=1' : ''), first = !me;
    TC.call('GET', url, null, function (r) {
      if (n !== seq || busy()) return;   // they've moved on
      if (tab === 'schedule') drawSchedule(r); else if (tab === 'timeoff') drawOff(r); else if (tab === 'keys') keys.draw(r); else show(r);
    }, function (m, c) {
      if (n !== seq) return;
      if (c === 401) return signIn();
      if (!first && !$('wait')) return ui.toast(m);
      view.innerHTML = '<div class="card mid"><p class="bad">' + esc(m) + '</p><button type="button" class="btn main" id="again">Try again</button></div>';
      $('again').onclick = load;
    });
  }
  ui.each($('tabs'), 'button', function (b) { b.onclick = function () { go(b.getAttribute('data-t')); }; });
  function go(t) {
    if ($('go') && $('go').disabled) return;   // still saving a clock in or out
    tab = t; bar(); view.innerHTML = '<p class="muted" id="wait">Loading…</p>'; window.scrollTo(0, 0); load();
  }
  // The app can stay open for days: get the latest each time it comes back on screen.
  document.addEventListener('visibilitychange', function () { if (!document.hidden && me && !busy()) load(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted && me && !busy()) load(); });
  load();
})();
