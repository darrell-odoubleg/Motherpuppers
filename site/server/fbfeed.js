// "Pup-dates from the Pack": the Facebook page's latest posts as cards in a carousel,
// like the Trustindex feed on the WordPress site. Every 3 hours the server reads the page's
// public embed (plugins/page.php, the same data Facebook's own page box shows), keeps the
// newest posts and saves their photos under media/fb (Facebook's photo links expire).
// Visitors' browsers never contact Facebook, so no cookie consent is needed for the feed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const EVERY_MS = 3 * 3600 * 1000;
const KEEP = 12;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// The JSON array that follows "timelinePosts": in the embed page.
function sliceArray(html, key) {
  const at = html.indexOf(`"${key}":[`);
  if (at < 0) return null;
  let i = html.indexOf('[', at), depth = 0, inStr = false;
  for (let j = i; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return JSON.parse(html.slice(i, j + 1)); }
  }
  return null;
}
const field = (html, key) => { const m = html.match(new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`)); return m ? JSON.parse(`"${m[1]}"`) : null; };

async function savePhoto(dir, url, size) {
  const name = `${crypto.createHash('sha1').update(url.split('?')[0]).digest('hex').slice(0, 16)}.jpg`;
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`photo ${r.status}`);
    const buf = await sharp(Buffer.from(await r.arrayBuffer())).rotate().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    fs.writeFileSync(file, buf);
  }
  return `/media/fb/${name}`;
}

async function refresh({ db, mediaDir, pageUrl }) {
  const dir = path.join(mediaDir, 'fb');
  fs.mkdirSync(dir, { recursive: true });
  const src = `https://www.facebook.com/plugins/page.php?href=${encodeURIComponent(pageUrl)}&tabs=timeline&width=500&height=1500&locale=en_US`;
  const r = await fetch(src, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Facebook answered ${r.status}`);
  const html = await r.text();
  const raw = sliceArray(html, 'timelinePosts');
  if (!raw || !raw.length) throw new Error('no posts found in Facebook’s page box');
  const posts = [];
  for (const p of raw.slice(0, KEEP)) {
    let photo = null;
    const url = p.photoURL || (p.albumPhotoURLs && p.albumPhotoURLs[0]);
    if (url) { try { photo = await savePhoto(dir, url, 800); } catch (e) { console.error('fb photo', e.message); } }
    posts.push({
      message: String(p.message || '').slice(0, 2000),
      created: (Number(p.createdTime) || 0) * 1000,
      photo,
      video: p.attachmentType === 'video' || !!p.videoDurationMs,
      reactions: Number(p.reactionCount) || 0,
      comments: Number(p.commentCount) || 0,
      shares: Number(p.shareCount) || 0,
    });
  }
  let avatar = null;
  const pic = field(html, 'profilePicURL');
  if (pic) { try { avatar = await savePhoto(dir, pic, 120); } catch {} }
  const feed = { at: Date.now(), page_name: field(html, 'pageName') || 'Mother Puppers', avatar, posts };
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('fb_feed', JSON.stringify(feed));
  // Photos no longer in the feed are removed.
  const keep = new Set([avatar, ...posts.map((p) => p.photo)].filter(Boolean).map((p) => path.basename(p)));
  for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.unlinkSync(path.join(dir, f));
  return feed;
}

function start(opts) {
  const run = () => refresh(opts()).then((f) => console.log(`facebook feed: ${f.posts.length} posts`)).catch((e) => console.error('facebook feed:', e.message));
  setTimeout(run, 5000);
  setInterval(run, EVERY_MS).unref();
}

module.exports = { refresh, start };
