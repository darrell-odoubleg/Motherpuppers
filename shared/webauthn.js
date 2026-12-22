// The browser's half of passkeys, for The Pack and the timeclock's phone app. Plain older JavaScript;
// mpWebAuthn.ok is false where passkeys aren't supported (old iPads), and nothing about them is shown.
var mpWebAuthn = (function () {
  'use strict';
  function dec(s) { var b = atob(s.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }
  function enc(x) { var a = new Uint8Array(x), s = '', i; for (i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function ids(l) { return (l || []).map(function (c) { return { type: 'public-key', id: dec(c.id), transports: c.transports }; }); }
  function why(e) { return e && (e.name === 'NotAllowedError' || e.name === 'AbortError') ? 'That was cancelled or took too long. Try again.' : 'This device couldn’t do that. Try again.'; }
  // Call these straight from a tap: iPhones refuse if anything slow comes first, so fetch the options ahead.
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
  // Options fetched ahead, for a sign-in page that may sit open for hours (the server keeps each 10 minutes).
  // load(done) fetches them; shown() says whether the page still needs them.
  function ahead(load, shown) {
    var q = null, at = 0;
    function ready() { q = null; load(function (r) { q = r; at = Date.now(); }); }
    function stale() { return Date.now() - at > 8 * 60000; }
    function check() { if (!document.hidden && shown() && stale()) ready(); }
    document.addEventListener('visibilitychange', check);
    setInterval(check, 60000);
    return { ready: ready, take: function () { var x = stale() ? null : q; q = null; return x; } };
  }
  return { ok: !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.get && window.Uint8Array), get: get, make: make, ahead: ahead };
})();
