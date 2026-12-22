// The phone app's passkeys and face / fingerprint lock (server/passkeys.js).
// iPhone and browsers: a passkey does both jobs. Android app (1.1 and up): the app's own fingerprint or
// face check does the lock (window.MPApp.bio…), and passkeys work where the phone supports them in apps.
TC.keys = function (o) {
  'use strict';
  var $ = TC.$, esc = TC.esc, view = $('view'), ui = o.ui, app = window.MPApp && window.MPApp.bioStatus ? window.MPApp : null, oldApp = !!window.MPApp && !app;
  var web = !!(window.PublicKeyCredential && navigator.credentials && window.Uint8Array), waiting = null;
  function dec(s) { var b = atob(s.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }
  function enc(x) { var a = new Uint8Array(x), s = '', i; for (i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function ids(l) { return (l || []).map(function (c) { return { type: 'public-key', id: dec(c.id), transports: c.transports }; }); }
  function why(e) { return e && (e.name === 'NotAllowedError' || e.name === 'AbortError') ? 'That was cancelled or took too long. Try again.' : 'This phone couldn’t do that. Try again.'; }
  // These start straight from the tap: iPhones refuse if anything slow comes first, so the options are fetched ahead.
  function get(q, ok, bad) {
    var p = { challenge: dec(q.challenge), rpId: q.rpId, timeout: q.timeout, userVerification: q.userVerification };
    if (q.allowCredentials && q.allowCredentials.length) p.allowCredentials = ids(q.allowCredentials);
    navigator.credentials.get({ publicKey: p }).then(function (c) {
      var r = c.response;
      ok({ id: c.id, rawId: enc(c.rawId), type: c.type, clientExtensionResults: {}, response: { clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature), userHandle: r.userHandle ? enc(r.userHandle) : undefined } });
    }, function (e) { bad(why(e), e); });
  }
  function make(q, ok, bad) {
    navigator.credentials.create({ publicKey: { challenge: dec(q.challenge), rp: q.rp, user: { id: dec(q.user.id), name: q.user.name, displayName: q.user.displayName }, pubKeyCredParams: q.pubKeyCredParams, timeout: q.timeout,
      excludeCredentials: ids(q.excludeCredentials), authenticatorSelection: q.authenticatorSelection, attestation: q.attestation } }).then(function (c) {
      var r = c.response;
      ok({ id: c.id, rawId: enc(c.rawId), type: c.type, clientExtensionResults: {}, response: { clientDataJSON: enc(r.clientDataJSON), attestationObject: enc(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] } });
    }, function (e) { bad(why(e), e); });
  }
  // The Android app answers here: { ok, publicKey, signature, gone, msg }
  window.TCBio = function (r) { var w = waiting; waiting = null; if (w) w(r); };
  function bio() { try { return JSON.parse(app.bioStatus()); } catch (e) { return {}; } }
  function forget() { if (app) app.bioForget(); }

  // ---- sign-in page ----
  function signIn(b, box, ok) {
    var q = null;
    function ready() { TC.call('POST', 'phone/passkey/options', {}, function (r) { q = r; }, function () {}); }
    b.onclick = function () {
      box.textContent = '';
      if (!q) { ready(); box.textContent = 'Not ready yet. Try again in a moment.'; return; }
      var use = q; q = null; b.disabled = true;
      var bad = function (m) { b.disabled = false; box.textContent = m; ready(); };
      get(use, function (c) { TC.call('POST', 'phone/passkey/login', { cred: c }, ok, bad); }, bad);
    };
    ready();
  }

  // ---- lock screen ----
  function lock(ok, retry) {
    view.innerHTML = '<div class="card mid"><h2>Locked</h2><p id="lkWho" class="muted">Loading…</p><button type="button" class="btn main big2 hidden" id="lkGo">Unlock with face or fingerprint</button><div class="err" id="lkErr" role="alert"></div></div>'
      + '<div class="card"><h2>Or use your password</h2><form id="lkPw"><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button class="btn">Unlock</button></form></div>'
      + '<p class="mid"><button type="button" class="btn sm" id="lkOut">Sign out</button></p>';
    var q = null, say = function (m) { if ($('lkErr')) $('lkErr').textContent = m; };
    function fail(m, c) { if (c === 401) return o.out(); if ($('lkGo')) $('lkGo').disabled = false; say(m); }
    function send(body) { TC.call('POST', 'phone/unlock', body, ok, function (m, c) { fail(m, c); if (c !== 401) ready(false); }); }
    function go() {
      say('');
      if (!q) return ready(false);
      var use = q; q = null; $('lkGo').disabled = true;
      if (use.code && app && bio().enabled) {
        waiting = function (r) { if (r.ok) return send({ code: use.code, signature: r.signature }); if (r.gone) say(r.msg); else fail(r.msg || ''); ready(false); };
        app.bioSign(use.code);
      } else get(use.options, function (c) { send({ cred: c }); }, function (m) { fail(m); ready(false); });
    }
    function ready(first) {
      TC.call('POST', 'phone/unlock/options', {}, function (r) {
        if (!$('lkGo')) return;
        q = r; $('lkWho').textContent = 'Hi ' + r.name + '. Unlock the timeclock to go on.';
        var native = !!(r.code && app && bio().enabled);
        TC.show($('lkGo'), native || !!(r.options && web)); $('lkGo').disabled = false;
        if (first && native) go();   // the Android app can ask by itself; iPhones want a tap
      }, function (m, c) { if (c === 401) return o.out(); if ($('lkWho')) { $('lkWho').innerHTML = esc(m) + '<br><button type="button" class="btn" id="lkTry">Try again</button>'; $('lkTry').onclick = retry; } });
    }
    $('lkGo').onclick = go;
    $('lkPw').onsubmit = function (e) { e.preventDefault(); var f = this.elements.password, v = f.value; f.value = ''; say(''); send({ password: v }); };
    $('lkOut').onclick = function () { if (confirm('Sign out of the timeclock on this phone?')) TC.call('POST', 'phone/logout', {}, function () { forget(); o.out(); }, fail); };
    ready(true);
  }

  // ---- turning the lock on ----
  // q = answer from phone/passkey/new, fetched before the tap
  function turnOn(q, ok, bad) {
    var on = function (body) { body.on = true; TC.call('PUT', 'phone/lock', body, ok, function (m, c) { if (body.code) forget(); bad(m, c); }); };
    if (app && bio().available) {
      waiting = function (r) { if (r.ok) on({ code: q.code, publicKey: r.publicKey, signature: r.signature }); else bad(r.msg || 'Not turned on.'); };
      return app.bioMake(q.code);
    }
    make(q.options, function (c) { TC.call('POST', 'phone/passkey', { cred: c }, function () { on({}); }, bad); },
      function (m, e) { if (e && e.name === 'InvalidStateError') on({}); else bad(m); });   // this phone already has their passkey
  }
  function can(yes) {   // can this phone check a face or fingerprint?
    if (app) return yes(!!bio().available);
    if (oldApp || !web || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return yes(false);
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(yes, function () { yes(false); });
  }
  // Asked once per phone, after signing in with a password.
  function offer() {
    try { if (localStorage.getItem('tcOffer')) return; } catch (e) { return; }
    can(function (yes) {
      if (!yes) return;
      TC.call('POST', 'phone/passkey/new', {}, function (q) {
        if (!$('shade').classList.contains('hidden')) return;
        try { localStorage.setItem('tcOffer', '1'); } catch (e) {}
        ui.box('Use your face or fingerprint?', '<p>The timeclock will ask for it when you open the app, so nobody else can use your clock on this phone. You can change this any time.</p>', function (f, done, bad) {
          turnOn(q, function () { done('Turned on'); }, function (m, c) { bad(m, c); if (c !== 401) TC.call('POST', 'phone/passkey/new', {}, function (r) { q = r; }, function () {}); });
        }, { ok: 'Turn on' });
        $('boxForm').querySelector('[data-x]').textContent = 'Not now';
      }, function () {});
    });
  }

  // ---- settings page ----
  function draw(r) {
    can(function (yes) {
      if (!o.showing()) return;
      var no = app ? bio().reason || 'This phone has no fingerprint or face check the app can use.' : oldApp ? '' : 'This device has no face or fingerprint check the timeclock can use.', q = null;
      view.innerHTML = '<div class="card"><h2>Face or fingerprint</h2><p>' + (r.lock ? '<b class="good">On for this phone.</b> The timeclock asks when you open it, or after 5 minutes away. Your password always works too.' : 'Have the timeclock ask for your face or fingerprint when you open it on this phone.') + '</p>'
        + (r.lock ? '<button type="button" class="btn" id="kOff">Turn off</button>' : yes ? '<button type="button" class="btn main" id="kOn" disabled>Turn on</button>' : oldApp ? '<p>You need the newer app for this.</p><a class="btn main" href="/timeclock/clock.apk">Download the update</a>' : '<p class="muted">' + esc(no) + '</p>') + '<div class="err" id="kErr" role="alert"></div></div>'
        + '<div class="card"><h2>Passkeys</h2><p>A passkey signs you in with no username or password. It’s kept in your phone and opens with your face, fingerprint or phone passcode.</p>'
        + (r.passkeys.length ? '<table>' + r.passkeys.map(function (k) { return '<tr><td><b>' + esc(k.name) + '</b><div class="muted">Added ' + TC.when(k.created_at) + (k.last_used ? '<br>Last used ' + TC.when(k.last_used) : '') + '</div></td><td class="n"><button type="button" class="btn sm no" data-k="' + esc(k.id) + '">Remove</button></td></tr>'; }).join('') + '</table>' : '<p class="muted">You don’t have a passkey yet.</p>')
        + (web ? '<p><button type="button" class="btn" id="kAdd" disabled>Add a passkey</button></p>' : '<p class="muted">' + (oldApp ? 'Passkeys need the newer app.' : 'This phone doesn’t support passkeys here.') + '</p>') + '<div class="err" id="pErr" role="alert"></div><p class="muted">Changing your password removes your passkeys, and you can add them again.</p></div>';
      function set(on) { ['kOn', 'kAdd'].forEach(function (i) { if ($(i)) $(i).disabled = !on; }); }
      function ready() { TC.call('POST', 'phone/passkey/new', {}, function (x) { q = x; set(true); }, function (m, c) { if (c === 401) return o.out(); if ($('kErr')) $('kErr').textContent = m; }); }
      function again(x, msg) { ui.toast(msg); if (o.showing()) draw(x); }
      function wrong(id) { return function (m, c) { if (c === 401) return o.out(); if ($(id)) $(id).textContent = m; ready(); }; }
      if ($('kOn') || $('kAdd')) ready();
      if ($('kOn')) $('kOn').onclick = function () { $('kErr').textContent = ''; set(false); turnOn(q, function (x) { again(x, 'Turned on'); }, wrong('kErr')); };
      if ($('kOff')) $('kOff').onclick = function () { this.disabled = true; TC.call('PUT', 'phone/lock', { on: false }, function (x) { forget(); again(x, 'Turned off'); }, wrong('kErr')); };
      if ($('kAdd')) $('kAdd').onclick = function () {
        $('pErr').textContent = ''; set(false);
        make(q.options, function (c) { TC.call('POST', 'phone/passkey', { cred: c }, function (x) { again(x, 'Passkey added'); }, wrong('pErr')); }, function (m, e) { wrong('pErr')(e && e.name === 'InvalidStateError' ? 'This phone already has a passkey for you.' : m); });
      };
      ui.each(view, '[data-k]', function (b) { b.onclick = function () { if (!confirm('Remove this passkey?')) return; b.disabled = true; TC.call('DELETE', 'phone/passkey/' + b.getAttribute('data-k'), null, function (x) { again(x, 'Removed'); }, wrong('pErr')); }; });
    });
  }
  return { web: web, signIn: signIn, lock: lock, offer: offer, draw: draw, forget: forget };
};
