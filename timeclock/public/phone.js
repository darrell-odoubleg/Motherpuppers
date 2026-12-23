// The phone app: your own clock, schedule and time corrections. Opened from the Home Screen (iPhone) or the Android app.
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
    if (!inApp) {
      var g = document.createElement('button'); g.type = 'button'; g.className = 'btn sm'; g.innerHTML = 'Get the app';
      p.insertBefore(g, p.lastChild); p.insertBefore(document.createTextNode(' '), p.lastChild);
      g.onclick = function () { var d = document.createElement('div'); d.innerHTML = tip(); p.appendChild(d); g.parentNode.removeChild(g); tipLink(); d.scrollIntoView(); };
    }
    p.lastChild.onclick = function () { if (confirm('Sign out of the timeclock on this phone? You’ll need your password or a passkey to get back in.')) TC.call('POST', 'phone/logout', {}, function () { keys.forget(); signIn(); }, function (m, c) { if (c === 401) signIn(); else ui.toast(m); }); };
    var old = $('leave'); if (old) old.parentNode.removeChild(old);
    p.id = 'leave'; view.parentNode.insertBefore(p, view.nextSibling);
  }
  // How to get the app: this phone's part first, the other behind a link; computers see both (like The Pack's /phone page).
  function tip() {
    if (inApp) return '';
    // Newer iPads say they are Macs, but Macs have no touch screen.
    var apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), droid = /Android/.test(ua);
    var a = '<div class="card tip' + (apple ? ' hidden' : '') + '"><h2>Android</h2><p><a class="btn main" href="/timeclock/clock.apk">Download the app</a></p><ol><li>Open the file when it finishes downloading. If you see more than one, pick the newest.</li><li>If your phone asks, allow installing from your browser.</li><li>Tap <b>Install</b>, or <b>Update</b> if you already have it.</li></ol></div>';
    var i = '<div class="card tip' + (droid ? ' hidden' : '') + '"><h2>iPhone or iPad</h2><ol><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b> (the square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>MP Timeclock</b> from your Home Screen and sign in there.</li></ol></div>';
    return '<div id="get"><div class="mid appic"><img src="/timeclock/clock-180.png?v=2" alt="" width="112" height="112"><p><b>MP Timeclock</b></p></div>' + a + i + (apple || droid ? '<p class="mid"><button type="button" class="btn sm" id="other">I have a different kind of phone</button></p>' : '') + '</div>';
  }
  function tipLink() {
    if ($('other')) $('other').onclick = function () { ui.each($('get'), '.tip', function (c) { TC.show(c, true); }); TC.show($('other'), false); };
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
    tipLink();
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
  function drawSchedule(r) {
    var html = '', w, i, d, rows, min, any = false;
    for (w = 0; w < r.days.length; w += 7) {
      rows = ''; min = 0;
      for (i = w; i < w + 7; i++) {
        d = r.days[i];
        d.shifts.forEach(function (s) { min += (s.end - s.start) / 60000; });
        if (!d.shifts.length && d.date !== r.today) continue;
        rows += '<tr class="' + (d.date < r.today ? 'past' : d.date === r.today ? 'today' : '') + '"><td><b>' + TC.day(d.date) + '</b>' + (d.date === r.today ? '<div class="muted">Today</div>' : '') + '</td><td>'
          + (d.shifts.map(function (s) { return '<div>' + TC.time(s.start) + ' – ' + TC.time(s.end) + '</div>'; }).join('') || '<span class="muted">Not scheduled</span>') + '</td></tr>';
      }
      if (min) any = true;
      html += '<div class="card sch"><h2>' + (w === 0 ? 'This week' : w === 7 ? 'Next week' : TC.day(r.days[w].date) + ' – ' + TC.day(r.days[w + 6].date)) + '</h2>' + (rows ? '<table>' + rows + '</table>' : '<p class="muted">Nothing scheduled.</p>') + (min ? '<p class="muted">' + TC.hm(min) + ' scheduled</p>' : '') + '</div>';
    }
    view.innerHTML = (any ? '' : '<div class="card"><p>You’re not on the work schedule for the next ' + r.days.length / 7 + ' weeks. If that’s not right, ask an admin.</p></div>') + html + '<p class="muted">The schedule can change. Check it again before you come in.</p>';
  }
  function load() {
    var n = ++seq, url = { schedule: 'phone/schedule', keys: 'phone/keys' }[tab] || 'phone/me' + (cold ? '?open=1' : ''), first = !me;
    TC.call('GET', url, null, function (r) {
      if (n !== seq || busy()) return;   // they've moved on
      if (tab === 'schedule') drawSchedule(r); else if (tab === 'keys') keys.draw(r); else show(r);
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
