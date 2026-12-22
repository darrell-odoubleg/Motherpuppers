// The shared iPad: tap name, PIN, Clock in / Clock out. Goes back to the names by itself.
(function () {
  'use strict';
  var $ = TC.$, esc = TC.esc, PANES = ['names', 'pin', 'me', 'fix', 'done'];
  var who = null, pin = '', me = null, version = null, idle = null, busy = false, skew = 0;
  function pane(id, secs) {
    PANES.forEach(function (p) { TC.show($(p), p === id); });
    window.scrollTo(0, 0);
    clearTimeout(idle);
    if (secs) idle = setTimeout(home, secs * 1000);
  }
  function home() { who = null; pin = ''; me = null; $('fixForm').reset(); $('meName').textContent = $('meState').textContent = $('meWeek').textContent = ''; pane('names'); load(); }
  function down(msg) { $('offline').textContent = msg || ''; TC.show($('offline'), !!msg); }
  function load() {
    TC.call('GET', 'kiosk', null, function (r) {
      down('');
      skew = r.now - Date.now(); tick();
      if (version && version !== r.v && !who) { location.reload(); return; }   // the app was updated
      version = version || r.v;
      if (who) return;
      $('grid').innerHTML = r.people.map(function (p) { return '<button type="button" class="name' + (p['in'] ? ' on' : '') + '" data-id="' + p.id + '" style="border-bottom-color:' + esc(p.color) + '">' + esc(p.name) + '<small>' + (p['in'] ? '● Clocked in' : p.pin ? 'Not clocked in' : 'No PIN yet') + '</small></button>'; }).join('') || '<p>Nobody is set up on the timeclock yet.</p>';
      Array.prototype.forEach.call($('grid').querySelectorAll('button'), function (b) { b.onclick = function () { pick(Number(b.getAttribute('data-id')), b.firstChild.nodeValue); }; });
    }, function (msg, code) { down(code === 401 ? msg : 'The timeclock can’t be reached. Write your time down and tell an admin.'); if (code === 401) $('grid').innerHTML = ''; });
  }
  function pick(id, name) { who = id; pin = ''; $('pinName').textContent = name; $('pinErr').textContent = ''; dots(); pane('pin', 25); }
  function dots() { var h = '', i; for (i = 0; i < 4; i++) h += '<i class="' + (i < pin.length ? 'f' : '') + '"></i>'; $('dots').innerHTML = h; }
  $('pad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', '⌫'].map(function (k) { return '<button type="button" data-k="' + k + '"' + (k.length > 1 ? ' class="word"' : '') + '>' + k + '</button>'; }).join('');
  function key(k) {
    if (busy || !who) return;
    if (k === 'Clear') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 4) pin += k;
    if (pin) $('pinErr').textContent = '';
    dots(); pane('pin', 25);
    if (pin.length === 4) check();
  }
  Array.prototype.forEach.call($('pad').querySelectorAll('button'), function (b) { b.onclick = function () { key(b.getAttribute('data-k')); }; });
  document.addEventListener('keydown', function (e) { if ($('pin').classList.contains('hidden')) return; if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫'); });
  function check() {
    busy = true;
    TC.call('POST', 'kiosk/check', { user_id: who, pin: pin }, function (r) { busy = false; if (who) card(r); }, function (msg) { busy = false; pin = ''; dots(); $('pinErr').textContent = msg; });
  }
  function card(r) {
    me = r;
    var o = r.open;
    $('meName').textContent = 'Hi ' + r.name;
    $('meErr').textContent = '';
    $('go').disabled = false;
    $('go').textContent = o && o.open ? 'Clock out' : 'Clock in';
    $('go').className = 'big' + (o && o.open ? ' out' : '');
    $('meState').textContent = !o ? 'You’re not clocked in.' : o.open ? 'Clocked in since ' + (o['in'].date === r.today ? '' : TC.day(o['in'].date) + ', ') + TC.t12(o['in'].time)
      : 'You didn’t clock out after ' + TC.day(o['in'].date) + ', ' + TC.t12(o['in'].time) + '. Tap “Forgot to clock in or out?” below to send in when you left. You can still clock in now.';
    r.entered.forEach(function (s) { $('meState').textContent += ' An admin already entered ' + TC.t12(s['in'].time) + ' – ' + TC.t12(s.out.time) + ' for you today. You don’t need to clock in or out for it.'; });
    $('meWeek').textContent = 'This week so far: ' + TC.hm(r.week);
    pane('me', 30);
  }
  $('go').onclick = function () {
    var action = me.open && me.open.open ? 'out' : 'in';
    $('go').disabled = true;
    clearTimeout(idle);
    TC.call('POST', 'kiosk/punch', { user_id: who, pin: pin, action: action }, function (r) {
      done(action === 'in' ? 'Clocked in' : 'Clocked out', r.name + ', ' + TC.time(r.at) + (action === 'out' ? '. This week: ' + TC.hm(r.week) : ''));
    }, function (msg) { $('go').disabled = false; $('meErr').textContent = msg; pane('me', 30); });
  };
  function done(head, text) { $('doneHead').textContent = head; $('doneText').textContent = text; pane('done', 5); load(); }
  function pickShift() { var id = $('fixShift').value, s = me.shifts.filter(function (x) { return String(x.id) === id; })[0]; $('fixTimes').innerHTML = TC.timeBoxes(s, me.today); }
  $('fixShift').onchange = pickShift;
  $('fixBtn').onclick = function () {
    $('fixShift').innerHTML = me.shifts.slice(0, 20).map(function (s) { return '<option value="' + s.id + '">' + TC.day(s['in'].date) + ', ' + TC.t12(s['in'].time) + ' – ' + (s.out ? TC.t12(s.out.time) : s.open ? 'now' : 'no clock out') + '</option>'; }).join('') + '<option value="">A shift that isn’t here</option>';
    var f = me.shifts.filter(function (s) { return s.forgot; })[0];
    if (f) $('fixShift').value = String(f.id);
    pickShift(); $('fixErr').textContent = ''; pane('fix', 180);
  };
  $('fixForm').onsubmit = function (e) {
    e.preventDefault();
    var b = TC.readBoxes(this), btn = this.querySelector('.big');
    b.user_id = who; b.pin = pin; b.shift_id = this.elements.shift_id.value || null; b.reason = this.elements.reason.value;
    btn.disabled = true;
    TC.call('POST', 'kiosk/fix', b, function () { btn.disabled = false; done('Sent', 'An admin will look at it.'); }, function (msg) { btn.disabled = false; $('fixErr').textContent = msg; });
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-home]'), function (b) { b.onclick = home; });
  function tick() { var p = TC.parts(Date.now() + skew); $('clk').textContent = TC.t12(p.time); $('clkDay').textContent = TC.day(p.date); }
  setInterval(tick, 1000);
  setInterval(load, 30000);
  home();
})();
