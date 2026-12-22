// The phone app: only your own clock. Opened from the Home Screen (iPhone) or the Android app.
(function () {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), me = null, boot = '', ui = TC.ui(signIn), ua = navigator.userAgent;
  var inApp = /MPTimeclock\//.test(ua) || navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  var draw = TC.mine({ ui: ui, out: signIn, me: function () { return me; }, showing: function () { return !!me; } });
  function show(r) {
    if (boot && r.v !== boot) return location.reload();   // the app was updated
    boot = r.v; me = { on: r.on, admin: false };
    $('who').textContent = r.name;
    draw(r.mine);
    var p = document.createElement('p'); p.className = 'mid';
    p.innerHTML = '<button type="button" class="btn sm">Sign out</button>';
    p.firstChild.onclick = function () { if (confirm('Sign out of the timeclock on this phone? You’ll need your password to get back in.')) TC.call('POST', 'phone/logout', {}, signIn, function (m, c) { if (c === 401) signIn(); else ui.toast(m); }); };
    var old = $('leave'); if (old) old.parentNode.removeChild(old);
    p.id = 'leave'; view.parentNode.insertBefore(p, view.nextSibling);
  }
  function tip() {
    if (inApp) return '';
    if (/iPhone|iPad|iPod/.test(ua)) return '<div class="card tip"><h2>Put it on your iPhone</h2><ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (the square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>MP Timeclock</b> from your Home Screen and sign in there.</li></ol></div>';
    if (/Android/.test(ua)) return '<div class="card tip"><h2>Get the Android app</h2><p><a class="btn main" href="/timeclock/clock.apk">Download the app</a></p><p class="muted">Open the file when it finishes. If your phone asks, allow installing from your browser.</p></div>';
    return '';
  }
  function signIn() {
    me = null; $('who').textContent = '';
    TC.show($('shade'), false);
    var old = $('leave'); if (old) old.parentNode.removeChild(old);
    view.innerHTML = tip() + '<div class="card"><h2>Sign in</h2><p class="muted">Use the same username and password as The Pack. You only do this once on this phone.</p><form id="in"><label>Username <input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label><label>Password <input name="password" type="password" autocomplete="current-password" required></label><div class="err" id="inErr" role="alert"></div><button class="btn main">Sign in</button></form></div>';
    $('in').onsubmit = function (e) {
      e.preventDefault();
      var f = this.elements, b = this.querySelector('button');
      b.disabled = true; $('inErr').textContent = '';
      TC.call('POST', 'phone/login', { username: f.username.value, password: f.password.value }, show, function (m) { b.disabled = false; f.password.value = ''; $('inErr').textContent = m; });
    };
  }
  function busy() { return !$('shade').classList.contains('hidden') || ($('go') && $('go').disabled); }
  function load() {
    TC.call('GET', 'phone/me', null, function (r) { if (!busy()) show(r); }, function (m, c) {
      if (c === 401) return signIn();
      if (me) return ui.toast(m);
      view.innerHTML = '<div class="card mid"><p class="bad">' + esc(m) + '</p><button type="button" class="btn main" id="again">Try again</button></div>';
      $('again').onclick = load;
    });
  }
  // The app can stay open for days: get the latest each time it comes back on screen.
  document.addEventListener('visibilitychange', function () { if (!document.hidden && me && !busy()) load(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted && me && !busy()) load(); });
  load();
})();
