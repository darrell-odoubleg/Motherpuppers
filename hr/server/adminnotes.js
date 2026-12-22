// Admin notes (2026-12-22, Darrell): a place on The Pack where the owners keep notes only they
// can see. Shared between the owners (is_admin); every route is behind requireOwner, and the
// activity log only says that a note changed, never what is in it.
const TITLE_MAX = 150, BODY_MAX = 20000;
module.exports = function adminNotes({ db, userName, log, httpErr }) {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, body TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
    updated_by INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`);
  const get = (id) => {
    const n = db.prepare('SELECT * FROM admin_notes WHERE id = ?').get(id);
    if (!n) throw httpErr(404, 'That note isn’t there any more. It may have been deleted.');
    return n;
  };
  const list = () => ({ notes: db.prepare('SELECT * FROM admin_notes ORDER BY updated_at DESC, id DESC').all()
    .map((n) => ({ id: n.id, title: n.title, body: n.body, version: n.version, by: userName(n.updated_by), at: n.updated_at })) });
  function read(b) {
    const clean = (v) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
    const body = clean(b.body);
    let title = clean(b.title);
    if (!title && !body) throw httpErr(400, 'Write something first');
    // Too long is refused, not cut off, so nothing is lost without anyone noticing.
    if (title.length > TITLE_MAX) throw httpErr(400, `The title is too long (${TITLE_MAX} letters at most)`);
    if (body.length > BODY_MAX) throw httpErr(400, `The note is too long (${BODY_MAX} letters at most). Split it into two notes.`);
    if (!title) title = body.split('\n')[0].slice(0, 80);
    return { title, body };
  }
  function create(b, user) {
    const a = read(b), now = Date.now();
    db.prepare('INSERT INTO admin_notes (title, body, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(a.title, a.body, user.id, now, user.id, now);
    log(user.id, 'admin note', 'Added an admin note');
  }
  function update(id, b, user) {
    const n = get(id), a = read(b);
    // Someone else saved it since this page loaded it: don't write over their change.
    if (Number(b.version) !== n.version) throw httpErr(409, `${userName(n.updated_by)} changed this note while you had it open. Copy your wording, close this, and open the note again.`);
    if (a.title === n.title && a.body === n.body) return;
    db.prepare('UPDATE admin_notes SET title = ?, body = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?').run(a.title, a.body, user.id, Date.now(), id);
    log(user.id, 'admin note', 'Changed an admin note');
  }
  function remove(id, user) {
    get(id);
    db.prepare('DELETE FROM admin_notes WHERE id = ?').run(id);
    log(user.id, 'admin note', 'Deleted an admin note');
  }
  return { list, create, update, remove };
};
