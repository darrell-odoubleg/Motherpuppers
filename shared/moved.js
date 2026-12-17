// "This site has moved into The Pack" notice (2026-12-17, Darrell): staff no longer sign in on
// cleaning / schedules / HR; they sign in at thepack.motherpuppers.net. Served as /mp-moved.js
// (symlink) on each site. mpMoved(box, { site, tile, msg }) fills box with the notice and, unless
// framed or showing a message (e.g. no access), counts down and goes to The Pack with ?next= this
// page, so after signing in they come straight back here (deep links from emails keep working).
(function () {
  const PACK = 'https://thepack.motherpuppers.net/';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let timer = null;
  window.mpMoved = function (box, { site, tile, msg } = {}) {
    clearTimeout(timer);
    const url = `${PACK}?next=${encodeURIComponent(location.href)}`;
    box.innerHTML = `<div class="login" style="text-align:left">
      <h1><picture><source srcset="/logo-dark.png" media="(prefers-color-scheme: dark)"><img class="login-logo" src="/logo.png" alt="Mother Puppers" width="640" height="334"></picture></h1>
      <h2 style="margin:0 0 8px;font-size:20px;color:#7357a4">The ${esc(site)} has moved</h2>
      <p>Please sign in at <b>The Pack</b> from now on, then tap <b>${esc(tile)}</b>:</p>
      <p style="font-size:18px;text-align:center;margin:0 0 12px"><a href="${PACK}" style="color:#7357a4;font-weight:bold">thepack.motherpuppers.net</a></p>
      <p style="margin:0">Update your bookmark or home-screen icon to that address.</p>
      ${msg ? `<div class="err" style="margin-top:12px">${esc(msg)}</div>` : ''}
      <a class="btn primary" href="${esc(url)}" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;margin-top:16px">Go to The Pack</a>
      <p style="margin:10px 0 0;text-align:center;font-size:14px" class="mp-moved-count"></p></div>`;
    if (window.top !== window || msg) return;
    const out = box.querySelector('.mp-moved-count');
    let n = 10;
    const tick = () => {
      if (n <= 0) { location.replace(url); return; }
      out.textContent = `Taking you there in ${n} second${n === 1 ? '' : 's'}…`;
      n -= 1; timer = setTimeout(tick, 1000);
    };
    tick();
  };
})();
