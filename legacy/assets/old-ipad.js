// What Safari 9 lacks that the staff pages use, beyond core-js / fetch / <dialog>. Plain ES5.
(function () {
  'use strict';
  var EP = Element.prototype, doc = document;

  // ---- DOM helpers ----
  function nodeOf(x) { return x instanceof Node ? x : doc.createTextNode(String(x)); }
  function frag(args) { var f = doc.createDocumentFragment(); for (var i = 0; i < args.length; i++) f.appendChild(nodeOf(args[i])); return f; }
  function add(proto, name, fn) { if (!proto[name]) Object.defineProperty(proto, name, { configurable: true, writable: true, value: fn }); }
  [EP, DocumentFragment.prototype, Document.prototype].forEach(function (P) {
    add(P, 'append', function () { this.appendChild(frag(arguments)); });
    add(P, 'prepend', function () { this.insertBefore(frag(arguments), this.firstChild); });
    add(P, 'replaceChildren', function () { while (this.firstChild) this.removeChild(this.firstChild); this.appendChild(frag(arguments)); });
  });
  [EP, CharacterData.prototype].forEach(function (P) {
    add(P, 'before', function () { if (this.parentNode) this.parentNode.insertBefore(frag(arguments), this); });
    add(P, 'after', function () { if (this.parentNode) this.parentNode.insertBefore(frag(arguments), this.nextSibling); });
    add(P, 'replaceWith', function () {
      var p = this.parentNode, next = this.nextSibling, f = frag(arguments);
      if (!p) return;
      if (this.parentNode === p) p.removeChild(this);
      p.insertBefore(f, next && next.parentNode === p ? next : null);
    });
  });

  if (!('isConnected' in Node.prototype)) Object.defineProperty(Node.prototype, 'isConnected', { configurable: true, get: function () { return doc.contains(this); } });
  if (!('key' in KeyboardEvent.prototype)) {
    var KEYS = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: ' ', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 46: 'Delete' };
    Object.defineProperty(KeyboardEvent.prototype, 'key', { configurable: true, get: function () { return KEYS[this.keyCode] || (this.type === 'keypress' ? String.fromCharCode(this.charCode) : 'Unidentified'); } });
  }

  // Enough of CSS.escape for the ids and dates used in the pages' selectors.
  if (!window.CSS) window.CSS = {};
  if (!window.CSS.escape) window.CSS.escape = function (v) {
    return String(v).replace(/^(-?)(\d)/, function (_, dash, n) { return dash + '\\3' + n + ' '; }).replace(/[^\w\-\u0080-\uffff\\ ]/g, '\\$&');
  };

  // scrollIntoView / scrollTo / scrollBy with an options object
  if (!('scrollBehavior' in doc.documentElement.style)) {
    var siv = EP.scrollIntoView;
    EP.scrollIntoView = function (o) {
      if (!o || typeof o !== 'object') return siv.call(this, o === undefined ? true : o);
      var r = this.getBoundingClientRect(), H = window.innerHeight;
      if (o.block === 'nearest' && r.top >= 0 && r.bottom <= H) return;
      siv.call(this, o.block !== 'end' && !(o.block === 'nearest' && r.bottom > H && r.height < H));
      if (o.block === 'center') window.scrollBy(0, -Math.max(0, (H - r.height) / 2));
    };
    ['scrollTo', 'scrollBy'].forEach(function (k) {
      var old = window[k];
      window[k] = function (a, b) {
        if (a && typeof a === 'object') return old.call(window, a.left || 0, a.top || 0);
        return old.call(window, a, b);
      };
    });
  }

  // ---- forms: which button was pressed, required fields, requestSubmit ----
  var pressed = null;
  window.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('button, input[type=submit]');
    if (b && b.form && b.type === 'submit') { pressed = b; setTimeout(function () { if (pressed === b) pressed = null; }, 0); }
  }, true);
  if (!('submitter' in Event.prototype)) {
    Object.defineProperty(Event.prototype, 'submitter', { configurable: true, get: function () {
      if (this.type !== 'submit') return undefined;
      return this.__submitter === undefined ? null : this.__submitter;
    } });
  }
  function labelOf(el) {
    var l = el.id && doc.querySelector('label[for="' + el.id + '"]');
    if (!l) l = el.closest('label');
    if (!l) { var p = el.previousElementSibling; while (p && p.tagName !== 'LABEL') p = p.previousElementSibling; l = p; }
    return ((l && l.textContent) || el.getAttribute('aria-label') || el.placeholder || '').replace(/\s+/g, ' ').trim();
  }
  // Safari 9 sends a form even when a required box is empty.
  window.addEventListener('submit', function (e) {
    var f = e.target;
    if (pressed && pressed.form === f) e.__submitter = pressed;
    if (f.noValidate || (e.__submitter && e.__submitter.formNoValidate)) return;
    for (var i = 0; i < f.elements.length; i++) {
      var el = f.elements[i];
      if (!el.willValidate || !el.validity || el.validity.valid) continue;
      e.preventDefault(); e.stopImmediatePropagation();
      var name = labelOf(el), v = el.validity;
      var why = v.valueMissing ? (el.type === 'checkbox' ? 'Please tick: ' : 'Please fill in: ') : 'Please check: ';
      alert(why + (name.length > 90 ? name.slice(0, 90) + '…' : name || 'the marked field'));
      el.focus();
      return;
    }
  }, true);
  add(HTMLFormElement.prototype, 'requestSubmit', function () {
    var b = doc.createElement('button');
    b.type = 'submit'; b.style.display = 'none';
    this.appendChild(b); b.click(); this.removeChild(b);
  });

  // ---- pointer events from touches (drag a task, paint the schedule, idle timer) ----
  if (!window.PointerEvent) {
    var cur = null;
    var fire = function (type, t) {
      var ev = doc.createEvent('Event');
      ev.initEvent(type, true, true);
      ev.clientX = t.clientX; ev.clientY = t.clientY; ev.pageX = t.pageX; ev.pageY = t.pageY;
      ev.pointerId = 2; ev.pointerType = 'touch'; ev.isPrimary = true; ev.button = type === 'pointermove' ? -1 : 0; ev.buttons = type === 'pointerup' ? 0 : 1;
      var on = doc.documentElement.contains(cur.target) ? cur.target : doc.body;
      on.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    var mine = function (e) { for (var i = 0; cur && i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === cur.id) return e.changedTouches[i]; return null; };
    var move = function (e) { var t = mine(e); if (!t) return; if (cur.held) e.preventDefault(); fire('pointermove', t); };
    var finish = function (type) { return function (e) {
      var t = mine(e); if (!t) return;
      var el = cur.target;
      fire(type, t); cur = null;
      el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', cancel);
    }; };
    var up = finish('pointerup'), cancel = finish('pointercancel');
    doc.addEventListener('touchstart', function (e) {
      if (cur && e.touches.length > 1) return;
      if (cur) { cur.target.removeEventListener('touchmove', move); cur.target.removeEventListener('touchend', up); cur.target.removeEventListener('touchcancel', cancel); }
      var t = e.changedTouches[0], el = e.target;
      cur = { id: t.identifier, target: el, held: false };
      // On the element itself: if the page redraws it mid-drag (the schedule grid does), its touches no longer reach the document.
      el.addEventListener('touchmove', move); el.addEventListener('touchend', up); el.addEventListener('touchcancel', cancel);
      if (fire('pointerdown', t)) { cur.held = true; e.preventDefault(); }   // the page took it: no scrolling
    });
  }

  // ---- dates in words: Safari 9 has no Intl, so toLocaleString ignores its options ----
  if (!window.Intl || !window.Intl.DateTimeFormat) {
    var MON = 'January February March April May June July August September October November December'.split(' ');
    var DAY = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
    var STD = { 'America/New_York': -5, 'America/Chicago': -6, 'America/Denver': -7, 'America/Los_Angeles': -8, 'America/Anchorage': -9 };
    var FIXED = { UTC: 0, 'America/Phoenix': -7, 'Pacific/Honolulu': -10 };
    var sunday = function (y, m, nth) { var d = new Date(Date.UTC(y, m, 1)); return 1 + (7 - d.getUTCDay()) % 7 + (nth - 1) * 7; };
    // A Date whose UTC fields read as the wall clock in that zone.
    var wall = function (d, tz) {
      var t = d.getTime(), off;
      if (tz in FIXED) off = FIXED[tz];
      else if (tz in STD) {
        off = STD[tz];
        var y = new Date(t + off * 3600000).getUTCFullYear();
        if (t >= Date.UTC(y, 2, sunday(y, 2, 2), 2 - off) && t < Date.UTC(y, 10, sunday(y, 10, 1), 1 - off)) off += 1;
      } else return new Date(t - d.getTimezoneOffset() * 60000);
      return new Date(t + off * 3600000);
    };
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    var format = function (d, o, kind) {
      if (isNaN(d.getTime())) return 'Invalid Date';
      o = o || {};
      var any = o.weekday || o.year || o.month || o.day || o.hour || o.minute || o.second;
      var w = wall(d, o.timeZone), numeric = !any;
      var datePart = '', timePart = '';
      if (numeric) {
        if (kind !== 'time') datePart = (w.getUTCMonth() + 1) + '/' + w.getUTCDate() + '/' + w.getUTCFullYear();
      } else {
        var md = [];
        if (o.month) md.push(o.month === 'long' ? MON[w.getUTCMonth()] : o.month === 'short' ? MON[w.getUTCMonth()].slice(0, 3) : o.month === '2-digit' ? two(w.getUTCMonth() + 1) : String(w.getUTCMonth() + 1));
        if (o.day) md.push(o.day === '2-digit' ? two(w.getUTCDate()) : String(w.getUTCDate()));
        var words = o.month === 'long' || o.month === 'short';
        datePart = md.join(words ? ' ' : '/');
        if (o.year) datePart += (datePart ? (words ? (o.day ? ', ' : ' ') : '/') : '') + (o.year === '2-digit' ? two(w.getUTCFullYear() % 100) : w.getUTCFullYear());
        if (o.weekday) { var wd = DAY[w.getUTCDay()]; if (o.weekday !== 'long') wd = wd.slice(0, 3); datePart = wd + (datePart ? ', ' + datePart : ''); }
      }
      if (o.hour || (numeric && kind !== 'date')) {
        var h = w.getUTCHours(), h12 = o.hour12 !== false;
        timePart = (h12 ? (h % 12 || 12) : two(h)) + (o.minute || numeric ? ':' + two(w.getUTCMinutes()) : '') + (o.second || numeric ? ':' + two(w.getUTCSeconds()) : '') + (h12 ? (h < 12 ? ' AM' : ' PM') : '');
      }
      if (!datePart || !timePart) return datePart || timePart;
      return datePart + (o.weekday && !o.month && !o.day ? ' ' : o.month === 'long' ? ' at ' : ', ') + timePart;
    };
    Date.prototype.toLocaleString = function (l, o) { return format(this, o, 'both'); };
    Date.prototype.toLocaleDateString = function (l, o) { return format(this, o, 'date'); };
    Date.prototype.toLocaleTimeString = function (l, o) { return format(this, o && (o.hour || o.minute) ? o : { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: o && o.timeZone }, 'time'); };
  }

  // ---- page fix-ups ----
  function sweep() {
    var i, list = doc.querySelectorAll('dialog');
    for (i = 0; i < list.length; i++) if (!list[i].showModal && window.dialogPolyfill) window.dialogPolyfill.registerDialog(list[i]);
    var app = doc.getElementById('app');
    if (app && doc.body) doc.body.classList.toggle('app-hidden', app.classList.contains('hidden'));
    list = doc.querySelectorAll('label.opt');
    for (i = 0; i < list.length; i++) {
      var on = !!list[i].querySelector('input:checked');
      if (on !== list[i].classList.contains('has-checked')) list[i].classList.toggle('has-checked', on);
    }
    // An old iPad shows only the first page of a PDF inside a page, so offer the whole document.
    list = doc.querySelectorAll('iframe.frame');
    for (i = 0; i < list.length; i++) {
      if (list[i].__link) continue;
      list[i].__link = true;
      var p = doc.createElement('p');
      p.innerHTML = '<a class="btn" target="_blank" rel="noopener">Open the whole document</a> <span class="meta">This iPad only shows the first page below.</span>';
      p.firstChild.href = list[i].src;
      list[i].parentNode.insertBefore(p, list[i]);
    }
  }
  doc.addEventListener('change', sweep, true);
  doc.addEventListener('DOMContentLoaded', function () {
    sweep();
    new MutationObserver(sweep).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });
}());
