// Notices (2026-12-15, Darrell): owners write them on the HR portal's Notices tab; staff read
// them on The Pack (thepack.motherpuppers.net, which nginx sends /api/notices/* to this app),
// open one and click Acknowledge. Each acknowledgment emails NOTIFY_TO (Tammie) and shows on
// the Notices tab (who has and hasn't acknowledged).
//  - For "everyone" = every active login that isn't an owner (owners write them), whatever
//    sites they can use; or picked people.
//  - Changing a notice's title or text makes a new version: everyone must acknowledge again.
//  - Notices never go away on The Pack (Darrell 2026-12-15): no "take down", every one is always
//    listed. Delete is only for one posted by mistake. (archived stays in the table, unused.)
module.exports = function notices({ db, users, userName, notify, log, str, httpErr }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL, body TEXT NOT NULL,
      assign_all INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      archived INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      updated_by INTEGER, updated_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS notice_people (notice_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (notice_id, user_id));
    -- One row per person per version: first opened, then acknowledged.
    CREATE TABLE IF NOT EXISTS notice_reads (
      notice_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version INTEGER NOT NULL,
      opened_at INTEGER, ack_at INTEGER, ack_ip TEXT,
      emailed_at INTEGER, email_error TEXT,
      PRIMARY KEY (notice_id, user_id, version)
    );
  `);

  // Who a notice can go to: active logins that aren't owners.
  const staff = () => users.prepare('SELECT id, name, color FROM users WHERE active = 1 AND is_admin = 0 ORDER BY name COLLATE NOCASE').all();
  const picked = (id) => new Set(db.prepare('SELECT user_id FROM notice_people WHERE notice_id = ?').all(id).map((r) => r.user_id));
  const audience = (n) => { const p = n.assign_all ? null : picked(n.id); return staff().filter((s) => !p || p.has(s.id)); };
  const isFor = (n, uid) => (n.assign_all ? !!users.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1 AND is_admin = 0').get(uid)
    : !!db.prepare('SELECT 1 FROM notice_people WHERE notice_id = ? AND user_id = ?').get(n.id, uid));
  const readOf = (n, uid) => db.prepare('SELECT opened_at, ack_at FROM notice_reads WHERE notice_id = ? AND user_id = ? AND version = ?').get(n.id, uid, n.version) || {};
  const live = () => db.prepare('SELECT * FROM notices WHERE archived = 0 ORDER BY created_at DESC').all();
  const get = (id) => db.prepare('SELECT * FROM notices WHERE id = ?').get(id);

  // ---- staff (The Pack) ----
  function mine(uid) {
    const list = live().filter((n) => isFor(n, uid)).map((n) => {
      const r = readOf(n, uid);
      return { id: n.id, title: n.title, body: n.body, version: n.version, posted_at: n.created_at, updated_at: n.version > 1 ? n.updated_at : null,
        from: userName(n.created_by), opened_at: r.opened_at || null, ack_at: r.ack_at || null };
    });
    // Not acknowledged first, then newest.
    list.sort((a, b) => (!!a.ack_at - !!b.ack_at) || (b.posted_at - a.posted_at));
    return { unread: list.filter((n) => !n.ack_at).length, notices: list };
  }
  function forMe(id, uid) {
    const n = get(id);
    if (!n || n.archived || !isFor(n, uid)) throw httpErr(404, 'That notice isn’t there any more');
    return n;
  }
  function open(id, uid) {
    const n = forMe(id, uid);
    db.prepare(`INSERT INTO notice_reads (notice_id, user_id, version, opened_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(notice_id, user_id, version) DO UPDATE SET opened_at = COALESCE(opened_at, excluded.opened_at)`).run(n.id, uid, n.version, Date.now());
  }
  function ack(id, user, ip) {
    const n = forMe(id, user.id);
    if (readOf(n, user.id).ack_at) return;   // already acknowledged: nothing to do
    const now = Date.now();
    db.prepare(`INSERT INTO notice_reads (notice_id, user_id, version, opened_at, ack_at, ack_ip) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(notice_id, user_id, version) DO UPDATE SET ack_at = excluded.ack_at, ack_ip = excluded.ack_ip, opened_at = COALESCE(opened_at, excluded.opened_at)`)
      .run(n.id, user.id, n.version, now, now, ip || null);
    log(user.id, 'notice', `Acknowledged notice “${n.title}”${n.version > 1 ? ` (version ${n.version})` : ''}`);
    tellOwners(n, user, now);
  }

  // Email Tammie: who acknowledged which notice, and how many are still to go.
  async function tellOwners(n, user, at) {
    const all = audience(n);
    const done = new Set(db.prepare('SELECT user_id FROM notice_reads WHERE notice_id = ? AND version = ? AND ack_at IS NOT NULL').all(n.id, n.version).map((r) => r.user_id));
    const left = all.filter((s) => !done.has(s.id)).map((s) => s.name);
    const when = new Date(at).toLocaleString('en-US', { timeZone: 'America/Denver', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const link = `${process.env.PUBLIC_URL || 'https://hr.motherpuppers.net'}/#notices/${n.id}`;
    const e = notify.esc;
    const status = left.length ? `Still to acknowledge (${left.length}): ${left.join(', ')}` : 'Everyone has acknowledged it now. 🎉';
    const subject = `Notice acknowledged: ${user.name} – ${n.title}`;
    const text = [`${user.name} acknowledged the notice “${n.title}” on ${when}.`, '', status, '', `See who has acknowledged: ${link}`].join('\n');
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2a2a2a;max-width:560px">
<h2 style="color:#7357a4;margin:0 0 10px">Notice acknowledged</h2>
<p style="margin:0 0 8px"><b>${e(user.name)}</b> acknowledged <b>“${e(n.title)}”</b> on ${e(when)}.</p>
<p style="margin:0 0 8px">${e(status)}</p>
<p><a href="${e(link)}" style="display:inline-block;background:#7357a4;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">See who has acknowledged</a></p>
</div>`;
    try {
      await notify.sendAdmin({ subject, text, html });
      db.prepare('UPDATE notice_reads SET emailed_at = ?, email_error = NULL WHERE notice_id = ? AND user_id = ? AND version = ?').run(Date.now(), n.id, user.id, n.version);
    } catch (err) {
      console.error(`notice ${n.id} ack email failed:`, err.message);
      db.prepare('UPDATE notice_reads SET email_error = ? WHERE notice_id = ? AND user_id = ? AND version = ?').run(String(err.message).slice(0, 300), n.id, user.id, n.version);
      log(user.id, 'email', `Notice acknowledgment email failed: ${err.message}`.slice(0, 300));
    }
  }

  // ---- owners (HR portal Notices tab) ----
  function people(n) {
    const reads = new Map(db.prepare('SELECT user_id, opened_at, ack_at FROM notice_reads WHERE notice_id = ? AND version = ?').all(n.id, n.version).map((r) => [r.user_id, r]));
    return audience(n).map((s) => ({ id: s.id, name: s.name, color: s.color, opened_at: (reads.get(s.id) || {}).opened_at || null, ack_at: (reads.get(s.id) || {}).ack_at || null }));
  }
  function adminList() {
    return db.prepare('SELECT * FROM notices ORDER BY archived, created_at DESC').all().map((n) => {
      const p = people(n);
      return { ...n, by: userName(n.created_by), updated_by_name: n.updated_by ? userName(n.updated_by) : null,
        picked: n.assign_all ? [] : [...picked(n.id)], people: p, acked: p.filter((x) => x.ack_at).length, total: p.length };
    });
  }
  function readBody(b) {
    const title = str(b.title, 150), body = str(b.body, 5000);
    if (!title) throw httpErr(400, 'Give the notice a title');
    if (!body) throw httpErr(400, 'Write the notice');
    const all = b.assign_all !== false;
    const ids = all ? [] : [...new Set((Array.isArray(b.user_ids) ? b.user_ids : []).map(Number))].filter((id) => staff().some((s) => s.id === id));
    if (!all && !ids.length) throw httpErr(400, 'Pick at least one person, or choose Everyone');
    return { title, body, all, ids };
  }
  const setPeople = (id, a) => { db.prepare('DELETE FROM notice_people WHERE notice_id = ?').run(id); for (const u of a.ids) db.prepare('INSERT INTO notice_people (notice_id, user_id) VALUES (?, ?)').run(id, u); };
  function create(b, admin) {
    const a = readBody(b);
    const id = db.transaction(() => {
      const nid = db.prepare('INSERT INTO notices (title, body, assign_all, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(a.title, a.body, a.all ? 1 : 0, admin.id, Date.now()).lastInsertRowid;
      setPeople(nid, a);
      return nid;
    })();
    log(admin.id, 'notice', `Posted notice “${a.title}” for ${a.all ? 'everyone' : a.ids.map(userName).join(', ')}`);
    return id;
  }
  function update(id, b, admin) {
    const n = get(id);
    if (!n) throw httpErr(404, 'Not found');
    const a = readBody(b);
    const changed = a.title !== n.title || a.body !== n.body;
    db.transaction(() => {
      db.prepare('UPDATE notices SET title = ?, body = ?, assign_all = ?, version = version + ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .run(a.title, a.body, a.all ? 1 : 0, changed ? 1 : 0, admin.id, Date.now(), id);
      setPeople(id, a);
    })();
    log(admin.id, 'notice', `Edited notice “${a.title}”${changed ? ' (new wording: everyone acknowledges again)' : ''}`);
  }
  function archive(id, on, admin) {
    const n = get(id);
    if (!n) throw httpErr(404, 'Not found');
    db.prepare('UPDATE notices SET archived = ? WHERE id = ?').run(on ? 1 : 0, id);
    log(admin.id, 'notice', `${on ? 'Took down' : 'Put back'} notice “${n.title}”`);
  }
  function remove(id, admin) {
    const n = get(id);
    if (!n) throw httpErr(404, 'Not found');
    db.transaction(() => { for (const t of ['notice_people', 'notice_reads']) db.prepare(`DELETE FROM ${t} WHERE notice_id = ?`).run(id); db.prepare('DELETE FROM notices WHERE id = ?').run(id); })();
    log(admin.id, 'notice', `Deleted notice “${n.title}”`);
  }

  // Owners on The Pack (2026-12-15): they don't get notices themselves, so they see every notice
  // with its progress; the corner count is notices not everyone has acknowledged yet.
  function ownerView() {
    const list = live().map((n) => {
      const p = people(n);
      return { id: n.id, title: n.title, posted_at: n.created_at, updated_at: n.version > 1 ? n.updated_at : null, from: userName(n.created_by),
        acked: p.filter((x) => x.ack_at).length, total: p.length };
    });
    return { owner: true, unread: list.filter((n) => n.acked < n.total).length, notices: list };
  }

  return { staff, mine, ownerView, open, ack, adminList, create, update, archive, remove };
};
