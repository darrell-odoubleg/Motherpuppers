// motherpuppers.net: menu, carousels, picture viewer, staff bios, review "read more",
// cookie consent for the Facebook and Google Maps embeds, and the contact form.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ---- menu ----
  const header = $('.site-header');
  const toggle = $('.menu-toggle');
  toggle && toggle.addEventListener('click', () => {
    const open = header.classList.toggle('menu-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  $$('.sub-toggle').forEach((b) => b.addEventListener('click', () => {
    const li = b.closest('.has-sub');
    const open = li.classList.toggle('open');
    b.setAttribute('aria-expanded', String(open));
  }));
  $$('.sub2-toggle').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const li = b.closest('.has-sub2');
    const open = li.classList.toggle('open');
    b.setAttribute('aria-expanded', String(open));
  }));
  document.addEventListener('click', (e) => {
    $$('.has-sub.open').forEach((li) => { if (!li.contains(e.target) && !header.classList.contains('menu-open')) { li.classList.remove('open'); $('.sub-toggle', li).setAttribute('aria-expanded', 'false'); } });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    $$('.has-sub.open, .has-sub2.open').forEach((li) => li.classList.remove('open'));
    if (header.classList.contains('menu-open')) { header.classList.remove('menu-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
  });

  // ---- carousels: scroll a page at a time, dots, autoplay for galleries ----
  $$('[data-carousel]').forEach((car) => {
    const track = $('.car-track', car);
    const all = [...track.children];
    const shown = () => all.filter((el) => !el.hidden);
    const dotsBox = $('.car-dots', car);
    const perView = () => Math.max(1, Math.round(track.clientWidth / (shown()[0] ? shown()[0].getBoundingClientRect().width : track.clientWidth)));
    const pages = () => Math.max(1, Math.ceil(shown().length / perView()));
    const current = () => Math.round(track.scrollLeft / Math.max(1, track.scrollWidth - track.clientWidth) * (pages() - 1)) || 0;
    const go = (i) => {
      const n = pages();
      const target = ((i % n) + n) % n;
      const item = shown()[Math.min(shown().length - 1, target * perView())];
      track.scrollTo({ left: target === n - 1 ? track.scrollWidth : item.offsetLeft - track.offsetLeft - 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    const drawDots = () => {
      if (!dotsBox) return;
      const n = pages();
      if (dotsBox.children.length !== n) {
        dotsBox.innerHTML = '';
        for (let i = 0; i < n; i++) { const d = document.createElement('button'); d.type = 'button'; d.tabIndex = -1; d.addEventListener('click', () => go(i)); dotsBox.appendChild(d); }
      }
      const c = current();
      [...dotsBox.children].forEach((d, i) => (i === c ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
    };
    $('.car-prev', car).addEventListener('click', () => { stop(); go(current() - 1); });
    $('.car-next', car).addEventListener('click', () => { stop(); go(current() + 1); });
    track.addEventListener('scroll', () => requestAnimationFrame(drawDots), { passive: true });
    addEventListener('resize', drawDots);
    drawDots();
    let timer = null;
    const stop = () => { clearInterval(timer); timer = null; };
    if (car.closest('.gallery') && !matchMedia('(prefers-reduced-motion: reduce)').matches && shown().length > perView()) {
      timer = setInterval(() => { if (!document.hidden) go(current() + 1); }, 5000);
      ['pointerdown', 'focusin', 'wheel', 'touchstart'].forEach((ev) => car.addEventListener(ev, stop, { passive: true }));
    }
  });

  // ---- picture viewer ----
  const lb = $('.lightbox');
  let lbSet = [], lbAt = 0, lbFrom = null;
  const lbShow = (i) => {
    lbAt = (i + lbSet.length) % lbSet.length;
    const a = lbSet[lbAt];
    const im = $('img', lb);
    im.src = a.getAttribute('href');
    im.alt = ($('img', a) || {}).alt || '';
  };
  const lbClose = () => { lb.hidden = true; document.body.style.overflow = ''; lbFrom && lbFrom.focus(); };
  $$('[data-lightbox]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    lbFrom = a;
    lbSet = $$(`[data-lightbox="${a.dataset.lightbox}"]`);
    lbShow(lbSet.indexOf(a));
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    $('.lb-close', lb).focus();
  }));
  if (lb) {
    $('.lb-close', lb).addEventListener('click', lbClose);
    $('.lb-prev', lb).addEventListener('click', () => lbShow(lbAt - 1));
    $('.lb-next', lb).addEventListener('click', () => lbShow(lbAt + 1));
    lb.addEventListener('click', (e) => { if (e.target === lb) lbClose(); });
    document.addEventListener('keydown', (e) => {
      if (lb.hidden) return;
      if (e.key === 'Escape') lbClose();
      if (e.key === 'ArrowLeft') lbShow(lbAt - 1);
      if (e.key === 'ArrowRight') lbShow(lbAt + 1);
    });
  }

  // ---- staff bios ----
  $$('[data-open]').forEach((b) => b.addEventListener('click', () => {
    const d = document.getElementById(b.dataset.open);
    if (d && d.showModal) d.showModal(); else if (d) d.setAttribute('open', '');
  }));
  $$('dialog.bio').forEach((d) => {
    $('[data-close]', d).addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  });

  // ---- reviews: "Read more" only where the text is cut off ----
  const fitReviews = () => $$('.review').forEach((r) => {
    const t = $('.review-text', r);
    const btn = $('.read-more', r);
    if (r.classList.contains('open')) return;
    btn.hidden = t.scrollHeight <= t.clientHeight + 2;
  });
  $$('.review .read-more').forEach((b) => b.addEventListener('click', () => {
    const r = b.closest('.review');
    const open = r.classList.toggle('open');
    b.textContent = open ? 'Hide' : 'Read more';
  }));
  // All / Google / Facebook tabs over the reviews.
  $$('.rv-tabs [data-rv]').forEach((tab) => tab.addEventListener('click', () => {
    const box = tab.closest('.reviews-box');
    $$('.rv-tabs [data-rv]', box).forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    $$('.review', box).forEach((r) => { r.hidden = tab.dataset.rv !== 'all' && r.dataset.src !== tab.dataset.rv; });
    const track = $('.car-track', box);
    track.scrollLeft = 0;
    track.dispatchEvent(new Event('scroll'));
    fitReviews();
  }));
  addEventListener('load', fitReviews);
  addEventListener('resize', fitReviews);
  fitReviews();

  // ---- cookie consent: Facebook and Google Maps load only after "Allow" ----
  const KEY = 'mp_consent';
  const banner = $('.consent');
  const embeds = $$('[data-consent-embed]');
  const getConsent = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const setConsent = (v) => { try { localStorage.setItem(KEY, v); } catch {} };
  // Facebook's page box always shows the page's cover photo cropped (it ignores hide_cover),
  // which cuts the logo in half. So the box is drawn 500 px wide, its own header (cover, name,
  // Follow) is cut off the top, it is scaled to fit narrow screens, and our header goes above.
  const FB_W = 500, FB_H = 1100, FB_HEAD = 346, FB_SHOW = 640;
  const fitFb = (box) => {
    const clip = box.querySelector('.fb-clip');
    if (!clip) return;
    const scale = Math.min(1, box.clientWidth / FB_W);
    clip.style.height = `${Math.round(FB_SHOW * scale)}px`;
    clip.firstChild.style.transform = `scale(${scale}) translateY(-${FB_HEAD}px)`;
  };
  const loadEmbeds = () => embeds.forEach((box) => {
    if (box.classList.contains('loaded')) return;
    const f = document.createElement('iframe');
    f.src = box.dataset.consentEmbed;
    f.title = box.dataset.title || '';
    f.height = box.dataset.height || '450';
    f.loading = 'lazy';
    f.referrerPolicy = 'no-referrer-when-downgrade';
    f.setAttribute('allow', 'encrypted-media');
    box.innerHTML = '';
    if (box.classList.contains('fb-embed')) {
      const url = box.dataset.fbUrl;
      const head = document.createElement('div');
      head.className = 'fb-head';
      head.innerHTML = `<img src="/wp-content/uploads/2026/03/Mother-Puppers-M-192x192.png" alt="" width="48" height="48"><div><b></b><span>on Facebook</span></div><a class="fb-follow" target="_blank" rel="noopener">Follow</a>`;
      head.querySelector('b').textContent = box.dataset.fbName || 'Mother Puppers';
      head.querySelector('a').href = url;
      const clip = document.createElement('div');
      clip.className = 'fb-clip';
      const inner = document.createElement('div');
      inner.className = 'fb-inner';
      f.width = String(FB_W);
      f.height = String(FB_H);
      inner.appendChild(f);
      clip.appendChild(inner);
      const more = document.createElement('a');
      more.className = 'fb-more';
      more.href = url; more.target = '_blank'; more.rel = 'noopener';
      more.textContent = 'See more posts on Facebook';
      box.append(head, clip, more);
      box.classList.add('loaded');
      fitFb(box);
      addEventListener('resize', () => fitFb(box));
      return;
    }
    box.appendChild(f);
    box.classList.add('loaded');
  });
  const accept = () => { setConsent('yes'); banner.hidden = true; loadEmbeds(); };
  const reject = () => { setConsent('no'); banner.hidden = true; };
  $$('[data-consent-accept]').forEach((b) => b.addEventListener('click', accept));
  $$('[data-consent-reject]').forEach((b) => b.addEventListener('click', reject));
  $$('[data-consent-open]').forEach((b) => b.addEventListener('click', () => { banner.hidden = false; $('[data-consent-accept]', banner).focus(); }));
  const c = getConsent();
  if (c === 'yes') loadEmbeds();
  // The banner only appears on pages with something from Google or Facebook (the contact map).
  else if (!c && banner && embeds.length) banner.hidden = false;

  // ---- contact form ----
  const form = $('.contact-form');
  if (form) {
    form.id = 'contact';
    form.elements.t.value = String(Date.now());
    const status = $('.form-status', form);
    const q = new URLSearchParams(location.search);
    if (q.get('sent')) { status.textContent = "Thanks! Your message was sent. We'll get back to you soon."; status.className = 'form-status ok'; }
    if (q.get('error')) { status.textContent = 'Please fill in your first name, email address and message.'; status.className = 'form-status err'; }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const missing = ['first', 'email', 'message'].filter((k) => !String(data[k] || '').trim());
      if (missing.length) {
        status.textContent = 'Please fill in your first name, email address and message.';
        status.className = 'form-status err';
        form.elements[missing[0]].focus();
        return;
      }
      const btn = $('button[type=submit]', form);
      btn.disabled = true;
      btn.textContent = 'Sending…';
      status.textContent = '';
      try {
        const r = await fetch(form.action, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Something went wrong.');
        status.textContent = j.message;
        status.className = 'form-status ok';
        form.reset();
        form.elements.t.value = String(Date.now());
      } catch (err) {
        status.textContent = `${err.message} You can also call us at 406.401.PAWS (7297).`;
        status.className = 'form-status err';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Send Message';
      }
    });
  }

  // ---- Google map with the paw pin (Contact page) ----
  const mapBox = $('.map-frame[data-map-key]');
  if (mapBox) {
    const plain = () => {
      if (mapBox.dataset.done === 'embed') return;
      mapBox.dataset.done = 'embed';
      mapBox.innerHTML = '';
      const f = document.createElement('iframe');
      f.src = mapBox.dataset.mapEmbed; f.title = 'Map to Mother Puppers'; f.loading = 'lazy';
      f.referrerPolicy = 'no-referrer-when-downgrade';
      mapBox.append(f);
    };
    const key = mapBox.dataset.mapKey;
    if (!key) plain();
    else {
      window.gm_authFailure = plain; // Google calls this when it refuses the key
      window.mpInitMap = () => {
        const g = window.google.maps;
        const map = new g.Map(mapBox, { zoom: Number(mapBox.dataset.mapZoom) || 17, center: { lat: 47.4917, lng: -111.2350 }, streetViewControl: true, mapTypeControl: true, fullscreenControl: true });
        new g.Geocoder().geocode({ address: mapBox.dataset.mapAddress }, (res, status) => {
          if (status !== 'OK' || !res[0]) { plain(); return; }
          const pos = res[0].geometry.location;
          map.setCenter(pos);
          new g.Marker({ map, position: pos, title: mapBox.dataset.mapTitle, icon: { url: mapBox.dataset.mapIcon, scaledSize: new g.Size(50, 50) } });
        });
      };
      const load = () => {
        const sc = document.createElement('script');
        sc.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=mpInitMap&loading=async`;
        sc.async = true; sc.onerror = plain;
        document.head.append(sc);
      };
      // Load when the map is about to scroll into view.
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '400px' });
        io.observe(mapBox);
      } else load();
    }
  }
})();
