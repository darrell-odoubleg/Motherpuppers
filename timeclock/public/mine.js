// Shared by the timeclock page (app.js) and the phone app (phone.js): pop-ups, My clock and shift reminders.
// "+14065550123" -> "(406) 555-0123"
TC.phoneNo = function (n) { return n ? '(' + n.slice(2, 5) + ') ' + n.slice(5, 8) + '-' + n.slice(8) : ''; };
// 90 -> "1½ hours"; [720, 60] -> "12 hours and 1 hour before each shift"
TC.lead = function (m) { return m < 60 ? m + ' minutes' : m === 60 ? '1 hour' : m === 90 ? '1½ hours' : m / 60 + ' hours'; };
TC.leads = function (list) { var t = list.map(TC.lead), last = t.pop(); return (t.length ? t.join(', ') + ' and ' : '') + last + ' before each shift'; };
TC.nums = function (n) { var a = []; for (var i = 1; i <= n; i++) a.push(i); return a; };
// The reminder choices. w = theirs now, who = '' for yourself, or the person an owner is setting up.
TC.remindBox = function (ui, w, who, url, ok) {
  var esc = TC.esc, texts = who || w.text_ready;
  ui.box(who ? 'Reminders for ' + who : 'Shift reminders', '<p class="muted">Sent ' + TC.leads(w.at) + ' on the work schedule.</p>'
    + '<label class="tick"><input type="checkbox" name="email_on"' + (w.email_on ? ' checked' : '') + '>Email' + (w.email ? ' to ' + esc(w.email) : '') + '</label>' + (w.email ? '' : '<p class="bad">No email address yet. ' + (who ? 'Add it in HR, on their Staff page.' : 'Ask an admin to add yours.') + '</p>')
    + (texts ? '<label class="tick"><input type="checkbox" name="text_on"' + (w.text_on ? ' checked' : '') + '>Text message</label><label>Cell phone <input name="phone" type="tel" autocomplete="' + (who ? 'off' : 'tel') + '" maxlength="20" value="' + esc(TC.phoneNo(w.phone)) + '"></label>'
      + '<label class="tick"><input type="checkbox" name="agree"' + (w.text_on ? ' checked' : '') + '>' + (who ? esc(who) + ' agreed to get shift reminder texts from Mother Puppers at this number.' : 'I agree to get shift reminder texts from Mother Puppers at this number.') + '</label><p class="muted">Up to 3 texts for each shift. Message and data rates may apply. Reply STOP to end them or HELP for help. Texts are optional and not a condition of the job. <a href="https://motherpuppers.net/privacy-policy/" target="_blank" rel="noopener">Privacy Policy</a> and <a href="https://motherpuppers.net/terms-and-conditions/" target="_blank" rel="noopener">Terms</a>.</p>' : ''),
    function (f, done, bad) {
      var x = f.elements, d = { email_on: x.email_on.checked };
      if (texts) { d.text_on = x.text_on.checked; d.phone = x.phone.value; d.agree = x.agree.checked; }
      TC.call('PUT', url, d, function (r) { done('Saved'); ok(r); }, bad);
    });
};
TC.ui = function (out) {
  'use strict';
  var $ = TC.$, timer = null;
  function each(root, sel, fn) { Array.prototype.forEach.call(root.querySelectorAll(sel), fn); }
  function toast(t) { $('toast').textContent = t; TC.show($('toast'), true); clearTimeout(timer); timer = setTimeout(function () { TC.show($('toast'), false); }, 3500); }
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
  function span(s) { return TC.t12(s['in'].time) + ' – ' + (s.out ? (s.out.date !== s['in'].date ? TC.day(s.out.date) + ' ' : '') + TC.t12(s.out.time) : s.open ? '<span class="good">now</span>' : '<span class="bad">no clock out</span>'); }
  // The rounded times, when they differ from the punches.
  function paid(s) { var p = s.pay; return p && (p['in'].time !== s['in'].time || p.out.time !== s.out.time) ? '<div class="muted">Counts as ' + TC.t12(p['in'].time) + ' – ' + TC.t12(p.out.time) + '</div>' : ''; }
  return { each: each, toast: toast, box: box, span: span, paid: paid };
};

// o: { ui, out: signed out, me: who's signed in, showing: is My clock still on the screen,
//   part: the phone app splits it over two tabs: 'clock' (the button) and 'hours' (shifts and corrections) }
TC.mine = function (o) {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), each = o.ui.each, toast = o.ui.toast, box = o.ui.box, span = o.ui.span, paid = o.ui.paid, out = o.out;
  function remindCard(w) {
    if (!w) return '';
    var on = [];
    if (w.email_on && w.email) on.push('email');
    if (w.text_on && w.text_ready) on.push('text');
    return '<div class="card mid"><h2>Shift reminders</h2><p>' + (on.length ? 'You get ' + (on[0] === 'email' ? 'an ' : 'a ') + on.join(' and a ') + ' ' + TC.leads(w.at) + '.' : 'You don’t get reminders before your shifts.') + '</p><button type="button" class="btn sm" id="rem">Change</button></div>';
  }
  function drawMine(r) {
    var op = r.open, on = op && op.open;
    var part = o.part ? o.part() : '', clock = '<div class="card mid">' + (o.me().on ? '<h2>' + (on ? 'You’re clocked in' : 'You’re not clocked in') + '</h2><div>' + (on ? 'Since ' + (op['in'].date === r.today ? '' : TC.day(op['in'].date) + ', ') + TC.t12(op['in'].time) : op ? '<span class="bad">You didn’t clock out after ' + TC.day(op['in'].date) + ', ' + TC.t12(op['in'].time) + '. Send in when you left' + (part ? ', under My hours' : ', below') + '.</span>' : '') + '</div>' + r.entered.map(function (s) { return '<p class="good">An admin already entered ' + TC.t12(s['in'].time) + ' – ' + TC.t12(s.out.time) + ' for you today. You don’t need to clock in or out for it.</p>'; }).join('') + '<button type="button" class="punch' + (on ? ' out' : '') + '" id="go">' + (on ? 'Clock out' : 'Clock in') + '</button><div class="err" id="goErr" role="alert"></div><div class="muted">Your phone’s location is saved each time you tap this button, and at no other time.</div>'
      : '<h2>You’re not on the timeclock</h2><div>' + (o.me().admin ? 'Turn yourself on under Setup to try it.' : 'Ask an admin to set you up.') + '</div>') + '<p>This week so far: <b>' + TC.hm(r.week) + '</b></p></div>' + remindCard(r.remind),
      hours = (r.fixes.length ? '<div class="card"><h2>' + (part ? 'My time corrections' : 'My fix requests') + '</h2><table>' + r.fixes.map(function (f) { return '<tr><td>' + TC.when(f.want_in) + ' – ' + (f.want_out ? TC.time(f.want_out) : 'still working') + '<div class="muted">' + esc(f.reason) + (f.note ? '<br>Admin: ' + esc(f.note) : '') + '</div></td><td class="n">' + ({ pending: 'Waiting', approved: '<span class="good">Approved</span>', denied: '<span class="bad">Not approved</span>' }[f.status]) + '</td></tr>'; }).join('') + '</table></div>' : '')
      + '<div class="card"><h2>My last 3 weeks</h2>' + (r.shifts.length ? '<table>' + r.shifts.map(function (s) { return '<tr><td>' + TC.day(s['in'].date) + '<div class="muted">' + span(s) + (s.edited ? ' · corrected' : '') + '</div>' + paid(s) + '</td><td class="n">' + (s.out ? TC.hm(s.min) : '') + '</td><td class="n"><button type="button" class="btn sm" data-fix="' + s.id + '">Fix</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">No shifts yet.</p>') + '<p><button type="button" class="btn" data-fix="">Add a shift I missed</button></p></div>';
    view.innerHTML = part === 'clock' ? clock : part === 'hours' ? '<div class="card"><h2>Request a time correction</h2><p>Wrong time on a shift? Tap <b>Fix</b> next to it. Forgot a whole shift? Tap <b>Add a shift I missed</b>. An admin has to approve it.</p></div>' + hours : clock + hours;
    if ($('go')) $('go').onclick = function () { phonePunch(on ? 'out' : 'in'); };
    if ($('rem')) $('rem').onclick = function () { TC.remindBox(o.ui, r.remind, '', 'remind', drawMine); };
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
    var stop = function (m) { if (!$('goErr')) return toast(m); b.disabled = false; b.textContent = label; $('goErr').textContent = m; };
    $('goErr').textContent = ''; b.disabled = true; b.textContent = 'Checking where you are…';
    // Clocks in or out either way; without a location the admins just see that it wasn't shared.
    var go = function (p) {
      b.textContent = 'Saving…';
      TC.call('POST', 'punch', p ? { action: action, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } : { action: action }, function (r) { toast((action === 'in' ? 'Clocked in at ' : 'Clocked out at ') + TC.time(r.at) + (p ? '' : '. Your location wasn’t shared.')); if (o.showing()) drawMine(r.mine); }, function (m, code) { if (code === 401) return out(); stop(m); });
    };
    if (!navigator.geolocation) return go(null);
    var sent = false, once = function (p) { if (!sent) { sent = true; go(p); } };
    setTimeout(function () { once(null); }, 30000);   // some phones never answer
    navigator.geolocation.getCurrentPosition(once, function () { once(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  return drawMine;
};
