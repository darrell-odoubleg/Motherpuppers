// "This site has moved into The Pack" notice (2026-12-17, Darrell): staff no longer sign in on
// cleaning / schedules / HR; they sign in at thepack.motherpuppers.net. Served as /mp-moved.js
// (symlink) on each site. mpMoved(box, { site, tile, msg }) fills box with the notice and, unless
// framed or showing a message (e.g. no access), counts down and goes to The Pack's home page.
// Never back to the page they came from (Darrell 2026-12-17): they must tap a tile on The Pack,
// so they always see the notices there.
// From Thu Dec 24, 2026 12:00 AM Mountain (Darrell 2026-12-17: "in one week take off the redirect
// and just tell them page not found") signed-out visitors only get "Page not found": no notice,
// no link, no redirect.
(function () {
  const NOT_FOUND_FROM = Date.parse('2026-12-24T00:00:00-07:00');
  const PACK = 'https://thepack.motherpuppers.net/';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let timer = null;
  window.mpMoved = function (box, { site, tile, msg } = {}) {
    clearTimeout(timer);
    if (Date.now() >= NOT_FOUND_FROM && !msg) {
      document.title = 'Page not found';
      box.innerHTML = '<div class="login" style="text-align:center"><h2 style="margin:0 0 6px;font-size:22px">Page not found</h2><p style="margin:0">404</p></div>';
      return;
    }
    const url = PACK;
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
