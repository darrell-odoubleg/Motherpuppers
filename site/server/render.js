// Draws the public pages: the shared layout (top bar, header, wave, footer, cookie banner)
// and one function per block type. Content comes from the database (see index.js).
const { sanitize, inline, esc } = require('./sanitize');
const { icon, serviceIcon, featureIcon, bulletIcon, circleIcon } = require('./icons');

const SITE = 'https://motherpuppers.net';
const ASSET_V = String(Date.now()).slice(-6); // cache-buster for css/js, new on every restart

// Navigation: the same menu as the WordPress site. Labels follow each page's name.
const NAV = [
  { slug: '' }, { slug: 'hours' },
  // Retail opens its own menu of the brand pages.
  { label: 'Services', children: ['boarding', 'daycare', 'grooming', { slug: 'retail', children: ['bubble', 'etta', 'hills', 'petlink'] }] },
  { slug: 'contacts' }, { slug: 'about' }, { slug: 'faq' }, { slug: 'pup-perks' },
];
const url = (slug) => (slug ? `/${slug}/` : '/');
const telHref = (s) => `tel:${String(s.phone_tel || '').replace(/[^\d+]/g, '')}`;
const stars = (n = 5) => `<span class="stars" aria-label="${n} out of 5 stars">${'★'.repeat(Math.round(n))}</span>`;
const lines = (t) => esc(t).split(/\n/).join('<br>');
const img = (src, alt, extra = '') => (src ? `<img src="${esc(src)}" alt="${esc(alt || '')}" loading="lazy" decoding="async"${extra}>` : '');

function buttons(s, b = {}) {
  return `<div class="btn-row">
    <a class="btn btn-big" href="${esc(s.booking_url)}" target="_blank" rel="noopener">${esc(b.join_label || 'Join the Pack')}</a>
    <a class="btn btn-big" href="${telHref(s)}">Call ${esc(s.phone_short)}</a>
  </div>`;
}

const fbEmbed = (b, s) => `<section class="block facebook">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="embed fb-embed" data-consent-embed="https://www.facebook.com/plugins/page.php?href=${encodeURIComponent(s.facebook_url)}&tabs=timeline&width=500&height=1100&small_header=false&adapt_container_width=false&hide_cover=true&show_facepile=false" data-title="Mother Puppers on Facebook" data-height="1100" data-fb-url="${esc(s.facebook_url)}" data-fb-name="${esc(s.business_name)}">
      <p>Our latest Facebook posts show here once you allow Facebook content.</p>
      <button class="btn" type="button" data-consent-accept>Show Facebook posts</button>
      <p class="small"><a href="${esc(s.facebook_url)}" target="_blank" rel="noopener">Or open our Facebook page</a></p>
    </div>
  </section>`;

const SHAPE = 'M3.85747 122.642C-10.6791 56.2814 31.4447 -7.84076 83.5423 1.34287L141.444 11.5497C147.873 12.683 154.389 12.683 160.818 11.5497L221.988 0.766826C277.534 1.34278 302.203 50.4246 302.203 119.514L292.324 169.8C289.656 183.385 289.294 197.575 291.264 211.365L298.723 263.557C308.036 328.73 265.288 386.288 215.463 375.662L156.077 362.997C147.167 361.097 138.066 361.389 129.237 363.858L88.0938 375.366C33.5856 390.611 -13.2316 323.07 3.41183 253.2L12.0101 217.104C16.2711 199.216 16.4391 180.078 12.4935 162.065L3.85747 122.642Z';
const BLOB = 'M3.29569 44.5736C-3.85603 39.0269 2.77645 26.8998 15.8422 21.6331L30.3637 15.7795C31.9761 15.1296 33.5471 14.3446 35.0349 13.4453L49.1908 4.88969C61.0489 -2.27718 74.5577 -0.504032 75.057 8.28485L75.4387 15.0054C75.5419 16.821 76.2344 18.4252 77.4673 19.7043L82.1338 24.5457C87.9609 30.5911 80.8172 42.0715 68.2201 46.9058L53.2056 52.6679C50.953 53.5324 48.7747 54.661 46.7818 55.9962L37.4942 62.2187C25.1897 70.4625 10.19 68.6752 10.3631 58.9858L10.4525 53.9801C10.4969 51.4995 9.48564 49.3745 7.54443 47.8689L3.29569 44.5736Z';

let galleryCount = 0;
const BLOCKS = {
  // style 'side': title, framed photo and italic subtitle side by side (the Daycare page top).
  intro: (b) => (b.style === 'side' ? `<section class="block intro-side">
    <h1>${esc(b.heading)}</h1>
    ${b.image ? `<div class="side-frame">${img(b.image, b.image_alt, ' fetchpriority="high" loading="eager"').replace(' loading="lazy"', '')}</div>` : ''}
    ${b.subheading ? `<p class="side-sub">${esc(b.subheading)}</p>` : ''}
  </section>` : `<section class="block intro${b.small ? ' intro-small' : ''}">
    <h1>${esc(b.heading)}</h1>
    ${b.image ? `<div class="intro-img">${img(b.image, b.image_alt, ' fetchpriority="high" loading="eager"').replace(' loading="lazy"', '')}</div>` : ''}
    ${b.subheading ? `<h2>${esc(b.subheading)}</h2>` : ''}
    <div class="rich">${sanitize(b.text)}</div>
  </section>`),

  heading: (b) => { const l = Math.min(Math.max(Number(b.level) || 2, 1), 4); return b.text ? `<h${l} class="block heading heading-${l}${b.style === 'sub' ? ' heading-sub' : ''}${b.align === 'left' ? ' left' : ''}">${esc(b.text)}</h${l}>` : ''; },

  text: (b) => `<div class="block rich text${b.align === 'center' ? ' center' : ''}">${sanitize(b.html)}</div>`,

  image: (b) => (b.src ? `<figure class="block image image-${esc(b.size || 'medium')}">${img(b.src, b.alt)}</figure>` : ''),

  // Cards with the old theme's wavy outline: a near-white shape with a dashed line inside it.
  services: (b) => `<section class="block services band-light">
    <img class="svc-deco svc-deco-1" src="/wp-content/uploads/2025/03/services_shape01.png" alt="" width="77" height="72" loading="lazy">
    <img class="svc-deco svc-deco-2" src="/wp-content/uploads/2025/03/choose_shape01.png" alt="" width="107" height="95" loading="lazy">
    <img class="svc-deco svc-deco-3" src="/wp-content/uploads/2025/03/services_shape03.png" alt="" loading="lazy">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="service-grid">${(b.items || []).map((it) => `<div class="service-card">
      <svg class="svc-shape" viewBox="0 0 303 378" preserveAspectRatio="none" aria-hidden="true"><path d="${SHAPE}"/></svg>
      <svg class="svc-dash" viewBox="0 0 303 378" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="${SHAPE}"/></svg>
      <div class="service-icon">${serviceIcon(it.icon)}<svg class="svc-blob" viewBox="0 0 85 68" aria-hidden="true"><path d="${BLOB}"/></svg></div>
      <h3>${it.link ? `<a href="${esc(it.link)}">${esc(it.title)}</a>` : esc(it.title)}</h3>
      <p>${esc(it.text)}</p>
      ${it.link ? `<a class="pill" href="${esc(it.link)}">${esc(it.link_label || 'See Details')} <svg width="17" height="10" viewBox="0 0 17 10" fill="none" aria-hidden="true"><path d="M10.8 9.5c0-.5.5-1.2 1-1.8.6-.8 1.4-1.4 2.3-2 .7-.4 1.5-.7 2.1-.7m0 0c-.6 0-1.4-.4-2.1-.8-.9-.5-1.7-1.2-2.3-2-.5-.6-1-1.3-1-1.8m5.4 4.6H0" stroke="currentColor" stroke-width="1.8"/></svg></a>` : ''}
    </div>`).join('')}</div>
  </section>`,

  features: (b) => `<section class="block features features-${['circle', 'stacked'].includes(b.style) ? b.style : 'plain'}">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="feature-grid count-${(b.items || []).length}">${(b.items || []).map((it) => `<div class="feature">
      ${b.style === 'stacked' ? '' : `<div class="feature-icon">${b.style === 'circle' ? circleIcon(it.icon) : featureIcon(it.icon)}</div>`}
      <h3>${esc(it.title)}</h3>
      <p>${b.style === 'stacked' ? inline(it.text) : lines(it.text)}</p>
    </div>`).join('')}</div>
  </section>`,

  // Bullets as on the WordPress pages: outline paws, bones, dogs, green check boxes, plain dots
  // or numbers. An item may start with [clock], [calendar], [bone], [dog] or [paw] for its own icon.
  list: (b) => {
    const kind = !b.icon || b.icon === 'paw' ? 'pawline' : b.icon === 'check' ? 'checkbox' : b.icon;
    const plain = kind === 'bullet' || kind === 'number';
    const tag = kind === 'number' ? 'ol' : 'ul';
    const OWN = { clock: 'clocksolid', calendar: 'calendaralt', dog: 'dogsolid', paw: 'pawline', bone: 'bone' };
    const item = (t) => {
      const m = /^\[(clock|calendar|bone|dog|paw)\]\s*/.exec(t);
      const ic = m ? OWN[m[1]] : (kind === 'dog' ? 'dogsolid' : kind);
      const body = m ? t.slice(m[0].length) : t;
      return plain ? `<li>${inline(body)}</li>` : `<li><span class="li-icon">${bulletIcon(ic)}</span><span>${inline(body)}</span></li>`;
    };
    return `<section class="block list${b.heading ? '' : ' list-noh'}">
    ${b.heading ? `<h2 class="list-heading">${esc(b.heading)}</h2>` : ''}
    <${tag} class="icon-list list-${esc(kind)}">${(b.items || []).map(item).join('')}</${tag}>
  </section>`;
  },

  prices: (b) => `<section class="block prices">
    ${(b.items || []).map((p) => `<div class="price-row"><span class="price-name">${esc(p.name)}</span><span class="price-dots"></span><span class="price-value">${esc(p.price)}</span></div>`).join('')}
    ${b.note ? `<p class="price-note">${esc(b.note)}</p>` : ''}
  </section>`,

  cta: (b, s) => `<section class="block cta">${b.heading ? `<h3>${esc(b.heading)}</h3>` : ''}${buttons(s, b)}</section>`,

  gallery: (b) => {
    const id = `g${++galleryCount}`;
    const imgs = (b.images || []).filter((i) => i && i.src);
    if (!imgs.length) return '';
    return `<section class="block gallery${b.tall ? ' gallery-tall' : ''}${imgs.length <= 3 ? ' gallery-few' : ''}">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="carousel" data-carousel id="${id}">
      <button class="car-btn car-prev" type="button" aria-label="Previous picture">${icon('left')}</button>
      <div class="car-track" tabindex="0" aria-label="${esc(b.heading || 'Pictures')}">${imgs.map((i) => `<a class="car-item" href="${esc(i.src)}" data-lightbox="${id}">${img(i.src, i.alt)}</a>`).join('')}</div>
      <button class="car-btn car-next" type="button" aria-label="Next picture">${icon('right')}</button>
      <div class="car-dots" aria-hidden="true"></div>
    </div>
  </section>`;
  },

  team: (b) => `<section class="block team">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="team-grid">${(b.people || []).map((p, i) => {
      const id = `bio-${esc(String(p.name || i).toLowerCase().replace(/[^a-z0-9]+/g, '-'))}`;
      return `<div class="person">
        <div class="person-photo">${img(p.photo, `${p.name}, ${p.role}`)}</div>
        <h3>${esc(p.name)}</h3>
        <p class="role">${esc(p.role)}</p>
        ${p.bio ? `<button class="btn btn-small" type="button" data-open="${id}">Bio</button>
        <dialog class="bio" id="${id}" aria-label="${esc(p.name)}">
          <button class="bio-close" type="button" data-close aria-label="Close">${icon('close')}</button>
          <div class="bio-head">${img(p.bio_photo || p.photo, p.name)}<div><h3>${esc(p.name)}</h3><p class="role">${esc(p.role)}</p></div></div>
          <div class="rich">${sanitize(p.bio)}</div>
        </dialog>` : ''}
      </div>`;
    }).join('')}</div>
  </section>`,

  accordion: (b) => `<section class="block accordion">${(b.items || []).map((it) => `<details class="acc">
    <summary><span>${esc(it.title)}</span><span class="acc-icon">${icon('plus')}</span></summary>
    <div class="acc-body rich">${sanitize(it.body)}</div>
  </details>`).join('')}</section>`,

  // Laid out like the WordPress Hours page: two columns of hours with clock icons, then the
  // holidays in a centered row with paw prints. Lines starting with * are notes.
  hours: (b, s) => {
    const clockO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 6.5V12l3.5 2.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    const clockS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M12 6.5V12l3.5 2.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
    const list = (lines, ic) => `<ul class="hours-list">${(lines || []).map((h) => (/^\*/.test(h) ? `<li class="hours-note">${esc(h)}</li>` : `<li><span class="hours-ic">${ic}</span>${esc(h)}</li>`)).join('')}</ul>`;
    return `<section class="block hours">
    <div class="hours-cols">
      <div class="hours-col"><h2>Business Hours</h2>${list(s.hours_business, clockO)}</div>
      <div class="hours-col"><h2>Drop-Off &amp; Pick-Up Hours</h2>${list(s.hours_dropoff, clockS)}</div>
    </div>
    <div class="holidays"><h2>Holiday Closures</h2><p>${esc(s.holidays_note)}</p>
      <ul>${(s.holidays || []).map((h) => `<li><span class="hours-ic">${icon('paw')}</span>${esc(h)}</li>`).join('')}</ul></div>
  </section>`;
  },

  // Brands one under another, as on the WordPress Retail page: logo, title, text and a link.
  brands: (b) => `<section class="block brands">${(b.items || []).map((it) => `<div class="brand-row">
    <a class="brand-logo" href="${esc(it.link || '#')}">${img(it.image, it.alt)}</a>
    <h2>${esc(it.title)}</h2>
    <p>${esc(it.text)} ${it.link ? `<a class="more" href="${esc(it.link)}">Click for more info.</a>` : ''}</p>
  </div>`).join('')}</section>`,

  brand: (b) => `<section class="block brand">
    <div class="brand-logo">${b.link ? `<a href="${esc(b.link)}" target="_blank" rel="noopener">` : ''}${img(b.image, b.alt, ' loading="eager"').replace(' loading="lazy"', '')}${b.link ? '</a>' : ''}</div>
    <h1>${esc(b.heading)}</h1>
    <div class="rich">${sanitize(b.text)}</div>
  </section>`,

  reviews: (b, s, ctx) => {
    const list = ctx.reviews || [];
    const COLORS = ['#689f38', '#5c6bc0', '#ef6c00', '#00897b', '#8e24aa', '#c2185b', '#3949ab', '#6d4c41'];
    const color = (n) => COLORS[[...String(n)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
    const verified = '<svg class="rv-verified" viewBox="0 0 16 16" aria-label="Verified"><circle cx="8" cy="8" r="8" fill="#4285f4"/><path d="m4.6 8.3 2.2 2.2 4.6-4.8" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const count = (src) => list.filter((r) => r.source === src).length;
    return `<section class="block reviews">
    ${b.image ? `<div class="reviews-banner">${img(b.image, b.image_alt)}</div>` : ''}
    <div class="reviews-box">
      <div class="reviews-head">
        <div class="rv-tabs" role="tablist" aria-label="Show reviews from">
          <button type="button" role="tab" aria-selected="true" data-rv="all">All<span class="rv-long"> reviews</span> <b>${esc(s.google_rating)}</b></button>
          ${count('Google') ? `<button type="button" role="tab" aria-selected="false" data-rv="Google">${icon('google')} Google <b>${esc(s.google_rating)}</b></button>` : ''}
          ${count('Facebook') ? `<button type="button" role="tab" aria-selected="false" data-rv="Facebook"><span class="rv-fb">${icon('facebook')}</span> Facebook <b>${esc(s.facebook_rating)}</b></button>` : ''}
        </div>
        <div class="rv-sum"><b>${esc(s.google_rating)}</b> ${stars(5)} <span>Top Rated Service</span><a class="rv-count" href="${esc(s.google_reviews_url)}" target="_blank" rel="noopener">${esc(s.google_review_count)} Google reviews</a></div>
      </div>
      <div class="carousel reviews-carousel" data-carousel>
        <button class="car-btn car-prev" type="button" aria-label="Previous review">${icon('left')}</button>
        <div class="car-track" tabindex="0" aria-label="Customer reviews">${list.map((r) => `<article class="review" data-src="${esc(r.source)}">
          <header><span class="avatar" aria-hidden="true" style="background:${color(r.name)}">${esc((r.name || '?').trim()[0].toUpperCase())}</span><span class="review-name">${esc(r.name)}</span><span class="review-src" title="${esc(r.source)}">${r.source === 'Facebook' ? `<span class="rv-fb">${icon('facebook')}</span>` : icon('google')}</span></header>
          <div class="rv-stars">${r.source === 'Facebook' ? '<span class="recommends">Recommends Mother Puppers</span>' : stars(r.stars || 5)}${verified}</div>
          <p class="review-text">${esc(r.text)}</p>
          <button class="read-more" type="button">Read more</button>
          <span class="rv-quote" aria-hidden="true">“</span>
        </article>`).join('')}</div>
        <button class="car-btn car-next" type="button" aria-label="Next review">${icon('right')}</button>
      </div>
      <p class="reviews-links"><a href="${esc(s.google_reviews_url)}" target="_blank" rel="noopener">See all reviews on Google</a> · <a href="${esc(s.facebook_url)}reviews" target="_blank" rel="noopener">Facebook</a></p>
    </div>
  </section>`;
  },

  facebook: (b, s) => {
    const feed = s.fb_feed;
    if (!feed || !feed.posts || !feed.posts.length) return fbEmbed(b, s);
    const date = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/Denver', month: 'long', day: 'numeric', year: 'numeric' });
    const avatar = feed.avatar || '/wp-content/uploads/2026/03/Mother-Puppers-M-192x192.png';
    return `<section class="block facebook">
    ${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}
    <div class="fb-page-row"><img src="${esc(avatar)}" alt="" width="40" height="40"><b>${esc(feed.page_name)}</b><a class="fb-follow-btn" href="${esc(s.facebook_url)}" target="_blank" rel="noopener">${icon('facebook')} Follow</a></div>
    <div class="carousel fb-carousel" data-carousel>
      <button class="car-btn car-prev" type="button" aria-label="Previous post">${icon('left')}</button>
      <div class="car-track" tabindex="0" aria-label="Latest Facebook posts">${feed.posts.map((p) => `<article class="fb-post">
        <a class="fb-photo" href="${esc(s.facebook_url)}" target="_blank" rel="noopener" tabindex="-1">${p.photo ? img(p.photo, p.message ? p.message.split('\n')[0].slice(0, 120) : 'Facebook post photo') : `<span class="fb-nophoto">${icon('paw')}</span>`}${p.video ? `<span class="fb-play" aria-hidden="true">▶</span>` : ''}</a>
        <div class="fb-body">
          <header><img src="${esc(avatar)}" alt="" width="30" height="30" loading="lazy"><span><b>${esc(feed.page_name)}</b><small>${esc(date(p.created))}</small></span><span class="fb-mark">${icon('facebook')}</span></header>
          <p class="fb-counts"><span>♡ ${p.reactions}</span><span>💬 ${p.comments}</span></p>
          <p class="fb-text">${lines(p.message)}</p>
          <a class="fb-read" href="${esc(s.facebook_url)}" target="_blank" rel="noopener">Read more</a>
        </div>
      </article>`).join('')}</div>
      <button class="car-btn car-next" type="button" aria-label="Next post">${icon('right')}</button>
      <div class="car-dots" aria-hidden="true"></div>
    </div>
  </section>`;
  },

  // As on the WordPress Contact page: a Google Maps JavaScript API map with the Mother Puppers
  // paw logo as the pin, shown straight away. Without a key (or if Google refuses it), the plain
  // Google map embed is used instead.
  map: (b, s) => {
    const addr = `${s.street}, ${s.city}, ${s.state} ${s.zip}`;
    const embed = `https://maps.google.com/maps?q=${encodeURIComponent(`Mother Puppers, ${addr}`)}&z=16&output=embed`;
    const key = process.env.GOOGLE_MAPS_KEY || '';
    return `<section class="block map">
    <div class="map-frame" data-map-key="${esc(key)}" data-map-address="${esc(addr)}" data-map-title="${esc(s.business_name || 'Mother Puppers')}" data-map-icon="/wp-content/uploads/2026/03/Mother-Puppers-M.png" data-map-zoom="17" data-map-embed="${esc(embed)}" role="region" aria-label="Map to Mother Puppers"></div>
  </section>`;
  },

  contact: (b, s) => `<section class="block contact">
    <div class="contact-info">
      <h1>${esc(b.heading)}</h1>
      ${b.subheading ? `<p class="lead"><em>${esc(b.subheading)}</em></p>` : ''}
      <div class="rich">${sanitize(b.text)}</div>
      <ul class="contact-list">
        <li><span>${icon('phone')}</span><a href="${telHref(s)}">${esc(s.phone_display)}</a></li>
        <li><span>${icon('pin')}</span><a href="${esc(s.maps_url)}" target="_blank" rel="noopener">${esc(s.street)},<br>${esc(s.city)}, ${esc(s.state)} ${esc(s.zip)}</a></li>
        <li><span>${icon('mail')}</span><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li>
      </ul>
    </div>
    <form class="contact-form" method="post" action="/contact/send" novalidate>
      <div class="row2"><label><span class="sr">First Name</span><input name="first" placeholder="First Name" autocomplete="given-name" required maxlength="80"></label>
      <label><span class="sr">Last Name</span><input name="last" placeholder="Last Name" autocomplete="family-name" maxlength="80"></label></div>
      <label><span class="sr">Email Address</span><input name="email" type="email" placeholder="Email Address" autocomplete="email" required maxlength="160"></label>
      <label><span class="sr">Phone (optional)</span><input name="phone" type="tel" placeholder="Phone (optional)" autocomplete="tel" maxlength="40"></label>
      <label><span class="sr">Subject</span><input name="subject" placeholder="Subject" maxlength="150"></label>
      <label><span class="sr">Your Message</span><textarea name="message" placeholder="Your Message" rows="5" required maxlength="5000"></textarea></label>
      <label class="hp" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label>
      <input type="hidden" name="t" value="">
      <p class="form-status" role="status" aria-live="polite"></p>
      <button class="btn" type="submit">Send Message</button>
    </form>
  </section>`,
};

// Sections of the home page sit on alternating backgrounds, as on the WordPress site.
function renderBlocks(page, s, ctx) {
  galleryCount = 0;
  return (page.blocks || []).map((b) => {
    const f = BLOCKS[b.type];
    if (!f) return '';
    try { return f(b, s, ctx); } catch (e) { console.error('block', b.type, e); return ''; }
  }).join('\n');
}

function structuredData(s, page) {
  const data = {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', 'PetStore'],
    '@id': `${SITE}/#business`,
    name: s.business_name,
    legalName: s.legal_name,
    url: `${SITE}/`,
    logo: `${SITE}${s.logo}`,
    image: `${SITE}${s.logo}`,
    telephone: `+1-${String(s.phone_tel).replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}`,
    email: s.email,
    address: { '@type': 'PostalAddress', streetAddress: s.street, addressLocality: s.city, addressRegion: s.state, postalCode: s.zip, addressCountry: 'US' },
    openingHoursSpecification: (s.opening_hours || []).map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: expandDays(h.days), opens: h.opens, closes: h.closes })),
    sameAs: [s.facebook_url, s.instagram_url].filter(Boolean),
    aggregateRating: s.google_rating ? { '@type': 'AggregateRating', ratingValue: s.google_rating, reviewCount: s.google_review_count } : undefined,
  };
  const out = [data];
  if (page.slug) out.push({ '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, url: `${SITE}${url(page.slug)}`, isPartOf: { '@id': `${SITE}/#business` } });
  return out.map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`).join('');
}
function expandDays(spec) {
  const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const ab = { Mo: 0, Tu: 1, We: 2, Th: 3, Fr: 4, Sa: 5, Su: 6 };
  const [a, z] = String(spec).split('-');
  if (!z) return [all[ab[a]]].filter(Boolean);
  return all.slice(ab[a], ab[z] + 1);
}

function nav(pages, current) {
  const name = (slug) => (pages.find((p) => p.slug === slug) || {}).name || slug;
  const parentOf = (pages.find((p) => p.slug === current) || {}).parent;
  return NAV.map((n) => {
    if (n.children) {
      const flat = n.children.flatMap((c) => (typeof c === 'string' ? [c] : [c.slug, ...c.children]));
      const active = flat.includes(current) || flat.includes(parentOf);
      const link = (c) => `<a href="${url(c)}"${c === current ? ' aria-current="page"' : ''}>${esc(name(c))}</a>`;
      const item = (c) => (typeof c === 'string' ? `<li>${link(c)}</li>`
        : `<li class="has-sub2"><span class="sub2-row">${link(c.slug)}<button type="button" class="sub2-toggle" aria-expanded="false" aria-label="${esc(name(c.slug))} menu">${icon('right')}</button></span>
          <ul class="sub2">${c.children.map((k) => `<li>${link(k)}</li>`).join('')}</ul></li>`);
      return `<li class="has-sub${active ? ' active' : ''}"><button type="button" class="sub-toggle" aria-expanded="false">${esc(n.label)} ${icon('chevron')}</button>
        <ul class="sub">${n.children.map(item).join('')}</ul></li>`;
    }
    return `<li${n.slug === current ? ' class="active"' : ''}><a href="${url(n.slug)}"${n.slug === current ? ' aria-current="page"' : ''}>${esc(name(n.slug))}</a></li>`;
  }).join('');
}

function layout({ page, pages, s, body, noindex, base }) {
  const canonical = `${SITE}${url(page.slug)}`;
  const title = page.title || `${page.name} | ${s.business_name}`;
  const ogImage = page.og_image || s.logo;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.description || '')}">
${noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_US">
<meta property="og:site_name" content="${esc(s.business_name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(page.description || '')}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(/^https?:/.test(ogImage) ? ogImage : SITE + ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/wp-content/uploads/2026/03/Mother-Puppers-M-32x32.png" sizes="32x32">
<link rel="icon" href="/wp-content/uploads/2026/03/Mother-Puppers-M-192x192.png" sizes="192x192">
<link rel="apple-touch-icon" href="/wp-content/uploads/2026/03/Mother-Puppers-Logo-2026-180x180.png">
<link rel="preload" href="/assets/fonts/BalooBhaina2.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/RobotoSlab.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css?v=${ASSET_V}">
${structuredData(s, page)}
</head>
<body class="page-${esc(page.slug || 'home')} ${page.slug ? 'inner' : 'home'}">
<a class="skip" href="#main">Skip to content</a>
<div class="topbar"><div class="wrap">
  <a href="${esc(s.maps_url)}" target="_blank" rel="noopener">${esc(s.street)}, ${esc(s.city)}, ${esc(s.state)} ${esc(s.zip)}</a>
  <a href="mailto:${esc(s.email)}">${esc(s.email)}</a>
  <a href="${telHref(s)}">${icon('phone')} ${esc(s.phone_display)}</a>
  <a class="topbar-rating" href="${esc(s.google_reviews_url)}" target="_blank" rel="noopener">${icon('google')} ${esc(s.google_rating)} ${stars(5)} ${esc(s.google_review_count)} reviews</a>
</div></div>
<header class="site-header"><div class="wrap">
  <a class="logo" href="/"><img src="${esc(s.logo)}" alt="${esc(s.business_name)}: ${esc(s.tagline)}" width="250" height="130"></a>
  <a class="btn join" href="${esc(s.booking_url)}" target="_blank" rel="noopener">Join the Pack</a>
  <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="menu">${icon('menu')}<span class="sr">Menu</span></button>
  <nav aria-label="Main"><ul id="menu" class="menu">${nav(pages, page.slug)}</ul></nav>
</div></header>
<div class="wave" aria-hidden="true"><svg viewBox="0 0 1440 90" preserveAspectRatio="none"><path fill="#aea5be" d="M0 30c180 55 360 60 540 30s360-55 540-20 270 50 360 25V0H0z"/><path fill="#8571ab" d="M0 18c200 40 380 40 560 12s340-40 520-10 280 35 360 18V0H0z"/><path fill="#7157a2" d="M0 0h1440v8c-120 22-260 22-420 4S700-6 520 14 160 30 0 10z"/></svg></div>
<main id="main" class="wrap-main">
${body}
</main>
<footer class="site-footer"><div class="wrap">
  <div class="foot-brand">
    <img src="${esc(s.logo)}" alt="${esc(s.business_name)}" loading="lazy" width="300" height="156">
    <p class="follow">Follow Us On: <a href="${esc(s.facebook_url)}" target="_blank" rel="noopener" aria-label="Facebook">${icon('facebook')}</a> <a href="${esc(s.instagram_url)}" target="_blank" rel="noopener" aria-label="Instagram">${icon('instagram')}</a></p>
  </div>
  <div class="foot-col"><h2>P.A.W.S</h2><ul>${(s.paws || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
  <div class="foot-col"><h2>Quick Links</h2><ul><li><a href="/boarding/">Boarding</a></li><li><a href="/daycare/">Daycare</a></li><li><a href="/grooming/">Grooming</a></li><li><a href="/retail/">Retail</a></li></ul></div>
  <div class="foot-col"><h2>Support</h2><ul><li><a href="/about/">About us</a></li><li><a href="${esc(s.booking_url)}" target="_blank" rel="noopener">Book Reservation</a></li><li><a href="/contacts/">Contact Us</a></li><li><a href="/faq/">FAQs</a></li><li><a href="/privacy-policy/">Privacy Policy</a></li><li><a href="/terms-and-conditions/">Terms &amp; Conditions</a></li></ul></div>
  <div class="foot-col"><h2>Get In Touch</h2><ul><li>${esc(s.street)}</li><li>${esc(s.city)}, ${esc(s.state)} ${esc(s.zip)}</li><li><a href="${telHref(s)}">${esc(s.phone_display)}</a></li><li><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li></ul></div>
</div>
<p class="copyright">© ${Math.max(Number(s.copyright_year) || 0, new Date().getFullYear())} ${esc(s.legal_name)}, All Rights Reserved · <button type="button" class="linklike" data-consent-open>Cookie settings</button></p>
</footer>
<div class="consent" hidden role="dialog" aria-labelledby="consent-title">
  <h2 id="consent-title">Your Privacy Matters</h2>
  <p>This site uses no tracking cookies. Facebook posts on this page come from Facebook, which may set its own cookies. Show them?</p>
  <div class="consent-btns"><button type="button" class="btn btn-light" data-consent-reject>No thanks</button><button type="button" class="btn" data-consent-accept>Allow</button></div>
</div>
<div class="lightbox" hidden><button type="button" class="lb-close" aria-label="Close">${icon('close')}</button><button type="button" class="lb-prev" aria-label="Previous">${icon('left')}</button><img alt=""><button type="button" class="lb-next" aria-label="Next">${icon('right')}</button></div>
<script src="/assets/site.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

function renderPage(page, pages, s, ctx) {
  return layout({ page, pages, s, body: renderBlocks(page, s, ctx), noindex: ctx.noindex });
}

function render404(pages, s, ctx) {
  const page = { slug: '__404', name: 'Page not found', title: `Page not found | ${s.business_name}`, description: '' };
  const body = `<section class="block notfound"><h1>Ruff! We can't find that page.</h1><p>It may have moved when we rebuilt our website.</p><p><a class="btn" href="/">Go to the home page</a></p></section>`;
  return layout({ page, pages, s, body, noindex: true });
}

module.exports = { renderPage, render404, NAV, url, SITE };
