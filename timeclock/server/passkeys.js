// The phone app's passkeys and face / fingerprint lock (2026-12-22).
//  - A passkey signs a person in with no username or password. It is tied to thepack.motherpuppers.net.
//  - "Lock": this phone's sign-in only works after a face or fingerprint check (a passkey, or the Android
//    app's own key), asked for when the app opens and after LOCK_MS away. The password always works too.
//  - Changing a password ends that person's passkeys, like it signs out their phones (pass = its fingerprint).
// Only good for the person's own clock, like the rest of the phone app.
const crypto = require('crypto');
const wa = require('@simplewebauthn/server');
const mpauth = require('../../shared/mpauth');
const RP = process.env.RP_ID || 'thepack.motherpuppers.net';
// The site, and the Android app (the fingerprint of its signing key; same key as public/.well-known/assetlinks.json in the Pack).
const ORIGINS = (process.env.RP_ORIGINS || `https://${RP},android:apk-key-hash:AU_BLNo5zxsUBmIeQ2QxqVqWhU-mbii-kvnMT4kIESs`).split(',');
const LOCK_MS = 5 * 60000, OPEN_MS = 60000, CODE_MS = 10 * 60000;
const err = (status, message) => Object.assign(new Error(message), { status });
const NO = 'That didn’t work. Try again, or use your password.';

module.exports = ({ db, r, h, phone, phoneRaw, admin, byId, allowed, hash, history, phoneKind, newPhone, phoneMe, limits }) => {
  // One-time codes: what each was made for keeps, say, an unlock from being used to add a key.
  const codes = new Map();
  const keep = (code, what) => { const now = Date.now(); for (const [c, v] of codes) if (v.until < now || codes.size > 5000) codes.delete(c); codes.set(code, { what, until: now + CODE_MS }); return code; };
  const take = (code, what) => { const v = codes.get(code); codes.delete(code); return !!v && v.what === what && v.until > Date.now(); };
  const code = (what) => keep(crypto.randomBytes(32).toString('base64url'), what);
  const mineOf = (u) => db.prepare('SELECT * FROM passkeys WHERE user_id = ? AND pass = ? ORDER BY created_at').all(u.id, hash(u.pass_hash));
  const row = (id) => db.prepare('SELECT * FROM phones WHERE id = ?').get(id);
  const view = (u) => { const p = row(u.phone); return { lock: !!p.lock, bio: !!p.bio_key, passkeys: mineOf(byId.get(u.id)).map(({ id, name, created_at, last_used }) => ({ id, name, created_at, last_used })) }; };
  const needPhone = (req) => { if (req.get('x-clock') !== 'phone') throw err(400, 'Please use the timeclock app'); };

  // Checks a passkey answer; gives back the person, or throws.
  async function checkKey(cred, what) {
    const k = cred && typeof cred.id === 'string' && db.prepare('SELECT * FROM passkeys WHERE id = ?').get(cred.id), u = k && byId.get(k.user_id);
    if (!u || k.pass !== hash(u.pass_hash)) throw err(403, 'That passkey doesn’t work here any more. Sign in with your password.');
    let v;
    try {
      v = await wa.verifyAuthenticationResponse({ response: cred, expectedChallenge: (c) => take(c, what), expectedOrigin: ORIGINS, expectedRPID: RP, requireUserVerification: true,
        credential: { id: k.id, publicKey: new Uint8Array(k.public_key), counter: k.counter, transports: JSON.parse(k.transports || '[]') } });
    } catch (e) { console.error('passkey:', e.message); }
    if (!v || !v.verified) throw err(403, NO);
    return { u, used: (phoneId) => db.prepare('UPDATE passkeys SET counter = ?, last_used = ?, phone_id = ? WHERE id = ?').run(v.authenticationInfo.newCounter, Date.now(), phoneId, k.id) };
  }
  // The Android app's key: signs "clock-<purpose>:<code>" after a fingerprint or face check.
  function checkBio(purpose, b, spki, what) {
    if (!take(String(b.code || ''), what)) return false;
    try {
      const key = crypto.createPublicKey({ key: Buffer.from(String(spki), 'base64'), format: 'der', type: 'spki' });
      return key.asymmetricKeyType === 'ec' && crypto.verify('sha256', Buffer.from(`clock-${purpose}:${b.code}`), key, Buffer.from(String(b.signature || ''), 'base64'));
    } catch { return false; }
  }
  const askFor = async (what, list) => {
    const o = await wa.generateAuthenticationOptions({ rpID: RP, userVerification: 'required', timeout: 120000, ...(list ? { allowCredentials: list.map((k) => ({ id: k.id, transports: JSON.parse(k.transports || '[]') })) } : {}) });
    keep(o.challenge, what); return o;
  };

  // ---- signing in with a passkey ----
  r.post('/api/phone/passkey/options', h(async (req, res) => { needPhone(req); res.json(await askFor('login')); }));
  r.post('/api/phone/passkey/login', h(async (req, res) => {
    needPhone(req);
    const keys = [`ip ${req.ip}`]; limits.check(keys);
    let k; try { k = await checkKey((req.body || {}).cred, 'login'); } catch (e) { limits.miss(keys); throw e; }
    limits.clear(keys);
    if (!allowed(k.u)) throw err(403, 'The timeclock isn’t open yet.');
    k.used(newPhone(req, res, k.u, 'with a passkey'));
    res.json(phoneMe(k.u));
  }));

  // ---- managing them (signed in and unlocked) ----
  r.get('/api/phone/keys', phone, h((req, res) => res.json(view(req.user))));
  r.post('/api/phone/passkey/new', phone, h(async (req, res) => {
    const u = byId.get(req.user.id), have = mineOf(u);
    if (have.length >= 10) throw err(400, 'You have 10 passkeys already. Remove one first.');
    const o = await wa.generateRegistrationOptions({ rpID: RP, rpName: 'Mother Puppers Timeclock', userName: u.username, userDisplayName: u.name, userID: new Uint8Array(crypto.createHash('sha256').update(`mp-clock-user-${u.id}`).digest()),
      attestationType: 'none', timeout: 120000, authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, excludeCredentials: have.map((k) => ({ id: k.id, transports: JSON.parse(k.transports || '[]') })) });
    keep(o.challenge, `add ${req.user.phone}`);
    res.json({ options: o, code: code(`bio ${req.user.phone}`) });
  }));
  r.post('/api/phone/passkey', phone, h(async (req, res) => {
    let v;
    try { v = await wa.verifyRegistrationResponse({ response: (req.body || {}).cred, expectedChallenge: (c) => take(c, `add ${req.user.phone}`), expectedOrigin: ORIGINS, expectedRPID: RP, requireUserVerification: true }); } catch (e) { console.error('passkey:', e.message); }
    if (!v || !v.verified) throw err(400, 'The passkey couldn’t be saved. Try again.');
    const u = byId.get(req.user.id), c = v.registrationInfo.credential, name = phoneKind(String(req.get('user-agent') || ''));
    if (db.prepare('SELECT 1 FROM passkeys WHERE id = ?').get(c.id)) throw err(400, 'That passkey is already saved');
    db.prepare('INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, pass, phone_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(c.id, u.id, Buffer.from(c.publicKey), c.counter, JSON.stringify(c.transports || []), name, hash(u.pass_hash), req.user.phone, Date.now());
    history(u.id, u.id, `Added a passkey: ${name}`);
    res.json(view(req.user));
  }));
  r.delete('/api/phone/passkey/:id', phone, h((req, res) => {
    if (!db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id).changes) throw err(404, 'Not found');
    history(req.user.id, req.user.id, 'Removed a passkey');
    // Nothing left to unlock this phone with. (Their other phones stay locked: the password opens those.)
    if (!row(req.user.phone).bio_key && !mineOf(byId.get(req.user.id)).length) db.prepare('UPDATE phones SET lock = 0 WHERE id = ?').run(req.user.phone);
    res.json(view(req.user));
  }));
  r.put('/api/phone/lock', phone, h((req, res) => {
    const b = req.body || {}, id = req.user.phone, now = Date.now();
    if (!b.on) db.prepare('UPDATE phones SET lock = 0, bio_key = NULL WHERE id = ?').run(id);
    else {
      const spki = b.publicKey ? String(b.publicKey).slice(0, 1000) : null;
      if (spki && !checkBio('register', b, spki, `bio ${id}`)) throw err(400, 'This phone couldn’t be confirmed. Try again.');
      if (!spki && !mineOf(byId.get(req.user.id)).length) throw err(400, 'Add a passkey first');
      db.prepare('UPDATE phones SET lock = 1, bio_key = ?, active_at = ?, unlocked_at = ? WHERE id = ?').run(spki, now, now, id);
    }
    history(req.user.id, req.user.id, `Turned ${b.on ? 'on' : 'off'} face or fingerprint for their phone`);
    res.json(view(req.user));
  }));

  // ---- unlocking ----
  r.post('/api/phone/unlock/options', phoneRaw, h(async (req, res) => {
    const list = mineOf(byId.get(req.user.id)), p = row(req.user.phone), what = `unlock ${p.id}`;
    res.json({ name: req.user.name, options: list.length ? await askFor(what, list) : null, code: p.bio_key ? code(what) : null });
  }));
  r.post('/api/phone/unlock', phoneRaw, h(async (req, res) => {
    const b = req.body || {}, u = byId.get(req.user.id), p = row(req.user.phone), what = `unlock ${p.id}`, keys = [`ip ${req.ip}`, `unlock ${p.id}`];
    limits.check(keys);
    try {
      if (b.cred) { const k = await checkKey(b.cred, what); if (k.u.id !== u.id) throw err(403, 'That passkey belongs to someone else'); k.used(p.id); }
      else if (b.signature) { if (!p.bio_key || !checkBio('unlock', b, p.bio_key, what)) throw err(403, NO); }
      else if (!mpauth.checkPassword(String(b.password || ''), u.pass_hash)) throw err(403, 'Wrong password');
    } catch (e) { limits.miss(keys); throw e; }
    limits.clear(keys);
    db.prepare('UPDATE phones SET active_at = ?, unlocked_at = ?, last_seen = ? WHERE id = ?').run(Date.now(), Date.now(), Date.now(), p.id);
    res.json(phoneMe(u));
  }));

  // ---- owners ----
  r.delete('/api/passkeys/:id', admin, h((req, res) => {
    const k = db.prepare('SELECT * FROM passkeys WHERE id = ?').get(req.params.id); if (!k) throw err(404, 'Not found');
    db.prepare('DELETE FROM passkeys WHERE id = ?').run(k.id); history(req.user.id, k.user_id, `Removed their passkey: ${k.name}`); res.json({ ok: true });
  }));
  return {
    // Is this phone waiting for a face, fingerprint or password? opening = the app was just opened.
    locked(p, opening) {
      if (!p.lock) return false;
      const now = Date.now(), yes = now - p.active_at > LOCK_MS || (opening && now - p.unlocked_at > OPEN_MS);
      db.prepare('UPDATE phones SET active_at = ? WHERE id = ?').run(yes ? 0 : now, p.id);
      return yes;
    },
    all: () => db.prepare('SELECT * FROM passkeys ORDER BY user_id, created_at').all().filter((k) => { const u = byId.get(k.user_id); return u && hash(u.pass_hash) === k.pass; }),
    gone: (phoneId) => db.prepare('DELETE FROM passkeys WHERE phone_id = ?').run(phoneId).changes,
  };
};
