// Plain older JavaScript on purpose: the shared iPad may be the first iPad mini (iOS 9), and these
// pages are not run through the old-iPad converter.
var TC = (function () {
  'use strict';
  var TZ = 'America/Denver', intl = !!(window.Intl && Intl.DateTimeFormat && Intl.DateTimeFormat.prototype.formatToParts);
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  // ms -> { date: '2026-12-22', time: '08:05' }, Mountain time (an old iPad uses its own clock setting)
  function parts(ms) {
    var d = new Date(ms), p = {};
    if (!intl) return { date: d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()), time: two(d.getHours()) + ':' + two(d.getMinutes()) };
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, time: two(Number(p.hour) % 24) + ':' + p.minute };
  }
  function t12(hm) { var h = Number(hm.slice(0, 2)); return (h % 12 || 12) + ':' + hm.slice(3, 5) + (h < 12 ? ' AM' : ' PM'); }
  function day(date) { var a = date.split('-'), d = new Date(Number(a[0]), Number(a[1]) - 1, Number(a[2])); return DAYS[d.getDay()] + ', ' + MON[d.getMonth()] + ' ' + d.getDate(); }
  function time(ms) { return t12(parts(ms).time); }
  function when(ms) { var p = parts(ms); return day(p.date) + ', ' + t12(p.time); }
  function hm(min) { return Math.floor(min / 60) + 'h ' + two(Math.round(min % 60)) + 'm'; }
  function dec(min) { return (Math.round(min / 60 * 100) / 100).toFixed(2); }
  function call(method, url, body, ok, bad) {
    var x = new XMLHttpRequest();
    x.open(method, '/timeclock/api/' + url);
    var file = !!window.FormData && body instanceof FormData;
    x.timeout = url.indexOf('sched/') === 0 ? 100000 : 20000;   // HR may be sending an email or taking a photo
    if (window.TC_PHONE) x.setRequestHeader('X-Clock', 'phone');   // use the phone's own sign-in
    if (body && !file) x.setRequestHeader('Content-Type', 'application/json');
    x.onload = function () {
      var r = null;
      try { r = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 423 && TC.onlock) return TC.onlock();   // the phone app is waiting for a face or fingerprint
      if (x.status >= 200 && x.status < 300 && r) ok(r); else bad((r && r.error) || 'Something went wrong. Try again.', x.status);
    };
    x.onerror = x.ontimeout = function () { bad('Can’t reach the timeclock. Check the internet and try again.', 0); };
    x.send(file ? body : body ? JSON.stringify(body) : null);
  }
  function $(id) { return document.getElementById(id); }
  function show(el, on) { if (on) el.classList.remove('hidden'); else el.classList.add('hidden'); }
  // The date + time boxes used by every "fix a shift" form.
  function timeBoxes(s, today, ahead) {   // ahead: later dates are fine (owners)
    var max = ahead ? '' : '" max="' + today, i = s && s['in'], o = s && s.out;
    return '<div class="pair"><label>Started <input type="date" name="in_date" value="' + ((i && i.date) || today) + max + '"></label><label>Time <input type="time" name="in_time" value="' + ((i && i.time) || '') + '"></label></div>'
      + '<div class="pair"><label>Ended' + (ahead ? ' (optional)' : '') + ' <input type="date" name="out_date" value="' + ((o && o.date) || (i && i.date) || today) + max + '"></label><label>Time <input type="time" name="out_time" value="' + ((o && o.time) || '') + '"></label></div>';
  }
  function readBoxes(f) {
    var g = function (n) { return f.elements[n].value; }, out = g('out_time').slice(0, 5);
    return { in_date: g('in_date'), in_time: g('in_time').slice(0, 5), out_date: out ? g('out_date') : '', out_time: out };
  }
  return { esc: esc, parts: parts, t12: t12, day: day, time: time, when: when, hm: hm, dec: dec, call: call, $: $, show: show, timeBoxes: timeBoxes, readBoxes: readBoxes };
})();
