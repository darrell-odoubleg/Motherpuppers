// Form I-9, Employment Eligibility Verification (USCIS), added 2026-12-09.
//
// Section 1: the employee fills it in and signs with their typed name (no later than their
// first day of work). Section 2: an owner looks at the original documents the employee
// chose to show, records them here and signs (within 3 business days of the first day).
// Nobody completes Section 2 of their own I-9.
//
// Like the MW-4, everything entered is stored only encrypted (AES-256-GCM, the same key,
// MW4_KEY in hr/.env); only the SSN's last 4 and the work-authorization end date (needed
// for the reverification reminder) are in the clear. The PDF is built on request from the
// official USCIS form (assets/i9-2025-01-20.pdf, edition 01/20/25, expires 05/31/2027):
// page 1 filled in, page 2 (Lists of Acceptable Documents) as is, plus a signature record
// page, and is never saved to disk. Supplements A (preparer/translator) and B
// (reverification/rehire) are not done here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument, PDFName, StandardFonts, rgb } = require('pdf-lib');

const FORM_FILE = path.join(__dirname, '..', 'assets', 'i9-2025-01-20.pdf');
const FORM_VERSION = 'Form I-9 Edition 01/20/25';
const STATUS = {
  1: 'A citizen of the United States',
  2: 'A noncitizen national of the United States',
  3: 'A lawful permanent resident',
  4: 'An alien authorized to work',
};
const S1_ATTEST = 'I am aware that federal law provides for imprisonment and/or fines for false statements, or the use of false documents, in connection with the completion of this form. I attest, under penalty of perjury, that this information, including my selection of the box attesting to my citizenship or immigration status, is true and correct.';
const S2_ATTEST = 'I attest, under penalty of perjury, that (1) I have examined the documentation presented by the above-named employee, (2) the above-listed documentation appears to be genuine and to relate to the employee named, and (3) to the best of my knowledge, the employee is authorized to work in the United States.';
const EMPLOYER_KEYS = ['name', 'address', 'city', 'state', 'zip'];

const httpErr = (status, message) => Object.assign(new Error(message), { status });

module.exports = function i9({ db, tz, getSetting, setSetting }) {
  const keyHex = process.env.MW4_KEY || '';
  const key = /^[0-9a-f]{64}$/i.test(keyHex) ? Buffer.from(keyHex, 'hex') : null;
  if (!key) console.error('MW4_KEY missing or not 64 hex characters: I-9 forms are turned off');

  db.exec(`CREATE TABLE IF NOT EXISTS i9 (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    form_version TEXT NOT NULL,
    s1 TEXT NOT NULL,              -- AES-256-GCM: iv.tag.ciphertext (base64), Section 1 as JSON
    ssn_last4 TEXT,
    status INTEGER NOT NULL,       -- 1-4, the citizenship/immigration box
    auth_exp TEXT,                 -- box 4 "authorized to work until" (YYYY-MM-DD), for reverification
    s1_typed TEXT NOT NULL,
    s1_at INTEGER NOT NULL,
    s1_ip TEXT,
    s2 TEXT,                       -- encrypted Section 2 (documents, first day, etc.)
    first_day TEXT,                -- YYYY-MM-DD
    s2_admin_id INTEGER,
    s2_name_title TEXT,
    s2_typed TEXT,
    s2_at INTEGER,
    s2_ip TEXT
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS i9_user ON i9 (user_id, s1_at)');

  const need = () => { if (!key) throw httpErr(503, 'I-9 forms are not set up yet (missing key)'); };
  const seal = (obj) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
  };
  const open = (s) => {
    const [iv, tag, enc] = s.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
  };

  // ---- reading posted fields ----
  const text = (v, max, label, required) => {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (s.length > max) throw httpErr(400, `${label}: too long (${max} characters at most)`);
    if (required && !s) throw httpErr(400, `Please fill in ${label}`);
    return s;
  };
  // <input type="date"> gives YYYY-MM-DD.
  const isoDate = (v, label, required, { past, future } = {}) => {
    const s = String(v == null ? '' : v).trim();
    if (!s) { if (required) throw httpErr(400, `Please fill in ${label}`); return ''; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`))) throw httpErr(400, `${label}: not a date`);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    if (past && s > today) throw httpErr(400, `${label}: can’t be in the future`);
    if (future && s < today) throw httpErr(400, `${label}: has already passed`);
    return s;
  };
  const mdy = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '');
  const anum = (v, label) => {
    const s = String(v || '').toUpperCase().replace(/[\s-]/g, '').replace(/^A/, '');
    if (!s) return '';
    if (!/^\d{7,9}$/.test(s)) throw httpErr(400, `${label}: 7 to 9 digits (an “A” in front is fine)`);
    return `A${s.padStart(9, '0')}`;
  };

  const employer = () => {
    let e = {};
    try { e = JSON.parse(getSetting('i9_employer') || 'null'); } catch {}
    if (!e) { // first time: start from the MW-4 employer details
      let m = {};
      try { m = JSON.parse(getSetting('mw4_employer') || '{}'); } catch {}
      e = Object.fromEntries(EMPLOYER_KEYS.map((k) => [k, m[k] || '']));
      e.everify = false;
    }
    return e;
  };
  function saveEmployer(b) {
    const e = {};
    for (const k of EMPLOYER_KEYS) e[k] = text(b[k], k === 'name' || k === 'address' ? 120 : 40, k, false);
    e.state = e.state.toUpperCase();
    e.everify = b.everify === true;
    setSetting('i9_employer', JSON.stringify(e));
    return e;
  }

  function readS1(b, previous) {
    const f = {
      last: text(b.last, 60, 'your last name', true),
      first: text(b.first, 60, 'your first name', true),
      mi: text(b.mi, 1, 'middle initial', false).toUpperCase(),
      other_last: text(b.other_last, 60, 'other last names used', false),
      address: text(b.address, 120, 'your street address', true),
      apt: text(b.apt, 12, 'apartment number', false),
      city: text(b.city, 60, 'your city or town', true),
      state: text(b.state, 2, 'your state', true).toUpperCase(),
      zip: text(b.zip, 10, 'your ZIP code', true),
      dob: isoDate(b.dob, 'your date of birth', true, { past: true }),
      email: text(b.email, 120, 'email', false),
      phone: text(b.phone, 30, 'telephone', false),
      status: Number(b.status),
    };
    if (!/^[A-Z]{2}$/.test(f.state)) throw httpErr(400, 'State: use the 2-letter abbreviation, like MT');
    if (!/^\d{5}$/.test(f.zip.replace(/-\d{4}$/, ''))) throw httpErr(400, 'ZIP code: 5 digits');
    f.zip = f.zip.slice(0, 5);
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) throw httpErr(400, 'Email: that doesn’t look like an email address');
    if (!STATUS[f.status]) throw httpErr(400, 'Choose one of the four boxes about your citizenship or immigration status');
    const ssn = String(b.ssn || '').replace(/\D/g, '');
    if (ssn) {
      if (ssn.length !== 9) throw httpErr(400, 'Social Security Number: 9 digits');
      f.ssn = ssn;
    } else if (b.ssn_keep && previous && previous.ssn) f.ssn = previous.ssn;
    else if (employer().everify) throw httpErr(400, 'Please fill in your Social Security Number (Mother Puppers uses E-Verify, so it’s required)');
    if (f.status === 3) {
      f.lpr_number = anum(b.lpr_number, 'USCIS or A-Number');
      if (!f.lpr_number) throw httpErr(400, 'Please enter your USCIS Number or A-Number (box 3)');
    }
    if (f.status === 4) {
      f.auth_exp = isoDate(b.auth_exp, 'the date your work authorization ends', false);
      f.a_number = anum(b.a_number, 'USCIS A-Number');
      f.i94 = String(b.i94 || '').toUpperCase().replace(/[\s-]/g, '');
      if (f.i94 && !/^[A-Z0-9]{11}$/.test(f.i94)) throw httpErr(400, 'Form I-94 Admission Number: 11 letters or digits');
      f.passport = text(b.passport, 60, 'foreign passport number and country', false);
      const n = [f.a_number, f.i94, f.passport].filter(Boolean).length;
      if (n !== 1) throw httpErr(400, n ? 'Box 4: enter only one of A-Number, I-94 number or foreign passport' : 'Box 4: enter your A-Number, your I-94 number, or your foreign passport number and country');
    }
    return f;
  }

  // One document: { title, authority, number, exp }.
  const readDoc = (d, label, required) => {
    d = d || {};
    const o = {
      title: text(d.title, 80, `${label} document title`, false),
      authority: text(d.authority, 60, `${label} issuing authority`, false),
      number: text(d.number, 40, `${label} document number`, false),
      exp: isoDate(d.exp, `${label} expiration date`, false, { future: true }),
    };
    const any = o.title || o.authority || o.number || o.exp;
    if ((required || any) && !o.title) throw httpErr(400, `Please enter the ${label} document title`);
    if ((required || any) && !o.authority) throw httpErr(400, `Please enter who issued the ${label} document`);
    return any ? o : null;
  };
  function readS2(b) {
    const f = { list: b.list === 'bc' ? 'bc' : 'a' };
    if (f.list === 'a') {
      f.a = [readDoc(b.a && b.a[0], 'List A', true), readDoc(b.a && b.a[1], 'List A document 2', false), readDoc(b.a && b.a[2], 'List A document 3', false)].filter(Boolean);
    } else {
      f.b = readDoc(b.b, 'List B', true);
      f.c = readDoc(b.c, 'List C', true);
    }
    f.additional = text(b.additional, 400, 'additional information', false);
    f.alt = b.alt === true;
    if (f.alt && !employer().everify) throw httpErr(400, 'The DHS alternative (remote) procedure is only for employers enrolled in E-Verify');
    f.first_day = isoDate(b.first_day, 'the first day of employment', true);
    f.title = text(b.title, 60, 'your title (for example Owner)', true);
    return f;
  }

  // ---- records ----
  const COLS = 'id, user_id, form_version, ssn_last4, status, auth_exp, s1_typed, s1_at, first_day, s2_admin_id, s2_name_title, s2_typed, s2_at';
  const rows = (uid) => db.prepare(`SELECT ${COLS} FROM i9 WHERE user_id = ? ORDER BY s1_at DESC`).all(uid);
  const latest = (uid) => db.prepare('SELECT * FROM i9 WHERE user_id = ? ORDER BY s1_at DESC LIMIT 1').get(uid) || null;
  const byId = (id) => db.prepare('SELECT * FROM i9 WHERE id = ?').get(id) || null;
  const summary = (r) => r && ({
    id: r.id, ssn_last4: r.ssn_last4, status: r.status, status_text: STATUS[r.status], auth_exp: r.auth_exp, s1_typed: r.s1_typed, s1_at: r.s1_at,
    first_day: r.first_day, s2_at: r.s2_at, s2_typed: r.s2_typed, s2_admin_id: r.s2_admin_id, form_version: r.form_version,
  });
  // Section 1 waiting for an owner.
  const pendingS2 = () => db.prepare(`SELECT ${COLS} FROM i9 i WHERE s2_at IS NULL AND s1_at = (SELECT MAX(s1_at) FROM i9 WHERE user_id = i.user_id) ORDER BY s1_at`).all();
  // Work authorization ending by a date (latest I-9 per person only).
  const authEnding = (by) => db.prepare(`SELECT ${COLS} FROM i9 i WHERE auth_exp IS NOT NULL AND auth_exp <= ? AND s1_at = (SELECT MAX(s1_at) FROM i9 WHERE user_id = i.user_id) ORDER BY auth_exp`).all(by);

  // Starting values for a new Section 1: the last one (SSN hidden), or name/address from fallback (the MW-4).
  function prefill(uid, fallback) {
    need();
    const r = latest(uid);
    if (!r) return fallback || null;
    const f = open(r.s1);
    delete f.ssn;
    return { ...f, ssn_last4: r.ssn_last4 };
  }

  function submitS1(uid, body, ip) {
    need();
    const prev = latest(uid);
    if (prev && prev.s2_at) throw httpErr(409, 'Your I-9 is complete. If something has changed (like your name), please tell Darrell or Tammie.');
    const f = readS1(body, prev ? open(prev.s1) : null);
    const typed = text(body.typed_name, 120, 'your full name as your signature', true);
    if (body.agree !== true) throw httpErr(400, 'Please tick the box to sign under penalty of perjury');
    const at = Date.now();
    // An unfinished one (no Section 2 yet) is replaced, not kept.
    const tx = db.transaction(() => {
      if (prev) db.prepare('DELETE FROM i9 WHERE id = ? AND s2_at IS NULL').run(prev.id);
      return db.prepare('INSERT INTO i9 (user_id, form_version, s1, ssn_last4, status, auth_exp, s1_typed, s1_at, s1_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uid, FORM_VERSION, seal(f), f.ssn ? f.ssn.slice(-4) : null, f.status, f.auth_exp || null, typed, at, ip || null).lastInsertRowid;
    });
    return { id: tx(), s1_at: at, replaced: !!prev };
  }

  // What an owner sees on the Section 2 page: Section 1 minus the SSN.
  function forReview(row) {
    need();
    const f = open(row.s1);
    delete f.ssn;
    return { ...summary(row), s1: f, s2: row.s2 ? open(row.s2) : null };
  }

  function submitS2(row, admin, body, ip) {
    need();
    if (row.user_id === admin.id) throw httpErr(403, 'You can’t complete Section 2 of your own I-9: the other owner has to.');
    if (row.s2_at) throw httpErr(409, 'Section 2 of this I-9 is already done');
    const cur = latest(row.user_id);
    if (!cur || cur.id !== row.id) throw httpErr(409, 'They have filled out a newer Section 1: open that one');
    const f = readS2(body);
    const typed = text(body.typed_name, 120, 'your full name as your signature', true);
    if (body.agree !== true) throw httpErr(400, 'Please tick the box to sign under penalty of perjury');
    const nameTitle = `${admin.name}, ${f.title}`;
    const at = Date.now();
    db.prepare('UPDATE i9 SET s2 = ?, first_day = ?, s2_admin_id = ?, s2_name_title = ?, s2_typed = ?, s2_at = ?, s2_ip = ? WHERE id = ? AND s2_at IS NULL')
      .run(seal(f), f.first_day, admin.id, nameTitle, typed, at, ip || null, row.id);
    return { s2_at: at };
  }

  // ---- the filled PDF ----
  const stamp = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const dayOf = (ms) => { const d = stamp(ms); return `${d.month}/${d.day}/${d.year}`; };
  const whenOf = (ms) => { const d = stamp(ms); return `${d.month}/${d.day}/${d.year} ${d.hour}:${d.minute}:${d.second} ${d.dayPeriod} ${d.timeZoneName}`; };
  const safe = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

  async function pdf(row, { employeeLogin, adminLogin } = {}) {
    need();
    const s1 = open(row.s1);
    const s2 = row.s2 ? open(row.s2) : null;
    const doc = await PDFDocument.load(fs.readFileSync(FORM_FILE));
    const form = doc.getForm();
    const set = (name, v) => { if (v) form.getTextField(name).setText(safe(v)); };

    // Section 1
    set('Last Name (Family Name)', s1.last);
    set('First Name Given Name', s1.first);
    set('Employee Middle Initial (if any)', s1.mi);
    set('Employee Other Last Names Used (if any)', s1.other_last || 'N/A');
    set('Address Street Number and Name', s1.address);
    set('Apt Number (if any)', s1.apt || 'N/A');
    set('City or Town', s1.city);
    try { form.getDropdown('State').select(s1.state); } catch { /* not one of the form's codes */ }
    set('ZIP Code', s1.zip);
    set('Date of Birth mmddyyyy', mdy(s1.dob));
    set('US Social Security Number', s1.ssn);
    set('Employees E-mail Address', s1.email);
    set('Telephone Number', s1.phone);
    form.getCheckBox(`CB_${s1.status}`).check();
    if (s1.status === 3) set('3 A lawful permanent resident Enter USCIS or ANumber', s1.lpr_number);
    if (s1.status === 4) {
      set('Exp Date mmddyyyy', s1.auth_exp ? mdy(s1.auth_exp) : 'N/A');
      set('USCIS ANumber', s1.a_number);
      set('Form I94 Admission Number', s1.i94);
      set('Foreign Passport Number and Country of IssuanceRow1', s1.passport);
    }
    set("Today's Date mmddyyy", dayOf(row.s1_at));

    // Section 2
    if (s2) {
      const put = (d, names) => { if (d) { set(names[0], d.title); set(names[1], d.authority); set(names[2], d.number || 'N/A'); set(names[3], d.exp ? mdy(d.exp) : 'N/A'); } };
      if (s2.list === 'a') {
        put(s2.a[0], ['Document Title 1', 'Issuing Authority 1', 'Document Number 0 (if any)', 'Expiration Date if any']);
        put(s2.a[1], ['Document Title 2 If any', 'Issuing Authority_2', 'Document Number If any_2', 'List A.  Document 2. Expiration Date (if any)']);
        // The form's field for document 3's expiration date is the one named "Document Number if any_3".
        put(s2.a[2], ['List A.   Document Title 3.  If any', 'List A. Document 3.  Enter Issuing Authority', 'List A.  Document 3 Number.  If any', 'Document Number if any_3']);
      } else {
        put(s2.b, ['List B Document 1 Title', 'List B Issuing Authority 1', 'List B Document Number 1', 'List B Expiration Date 1']);
        put(s2.c, ['List C Document Title 1', 'List C Issuing Authority 1', 'List C Document Number 1', 'List C Expiration Date 1']);
      }
      set('Additional Information', s2.additional);
      if (s2.alt) form.getCheckBox('CB_Alt').check();
      set('FirstDayEmployed mmddyyyy', mdy(s2.first_day));
      // "Last Name, First Name and Title": the owner's login name is their first name.
      set('Last Name First Name and Title of Employer or Authorized Representative', row.s2_name_title);
      set('S2 Todays Date mmddyyyy', dayOf(row.s2_at));
      const e = employer();
      set('Employers Business or Org Name', e.name);
      set('Employers Business or Org Address', [e.address, e.city, [e.state, e.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '));
    }

    // Flatten (see mw4.js for why these catalog entries go).
    for (const k of ['StructTreeRoot', 'MarkInfo', 'Names', 'OpenAction', 'AA']) doc.catalog.delete(PDFName.of(k));
    for (const p of doc.getPages()) { p.node.delete(PDFName.of('StructParents')); p.node.delete(PDFName.of('AA')); }
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const sigFont = await doc.embedFont(StandardFonts.TimesRomanItalic);
    form.updateFieldAppearances(helv);
    form.flatten();
    for (const p of doc.getPages()) {
      const annots = p.node.Annots();
      if (!annots) continue;
      const keep = annots.asArray().filter((r) => doc.context.lookup(r) && doc.context.lookup(r).get(PDFName.of('Subtype')) !== PDFName.of('Widget'));
      if (keep.length) p.node.set(PDFName.of('Annots'), doc.context.obj(keep)); else p.node.delete(PDFName.of('Annots'));
    }
    // Some of the form's appearance streams have no /Subtype; once flattening turns them
    // into page XObjects, PDF readers complain, so mark them as the Form XObjects they are.
    for (const p of doc.getPages()) {
      const res = p.node.Resources();
      const xo = res && res.lookup(PDFName.of('XObject'));
      if (!xo) continue;
      for (const ref of xo.values()) {
        const st = doc.context.lookup(ref);
        if (st && st.dict && !st.dict.get(PDFName.of('Subtype'))) { st.dict.set(PDFName.of('Type'), PDFName.of('XObject')); st.dict.set(PDFName.of('Subtype'), PDFName.of('Form')); }
      }
    }
    // Keep page 1 (the form) and page 2 (Lists of Acceptable Documents); drop the supplements.
    while (doc.getPageCount() > 2) doc.removePage(doc.getPageCount() - 1);

    // Typed signatures on the signature lines.
    const page = doc.getPage(0);
    const sign = (name, x, y, maxW) => {
      let size = 13;
      while (size > 7 && sigFont.widthOfTextAtSize(safe(name), size) > maxW) size--;
      page.drawText(safe(name), { x, y, size, font: sigFont, color: rgb(0.05, 0.1, 0.35) });
    };
    const ink = rgb(0.35, 0.35, 0.35);
    sign(row.s1_typed, 45, 424, 230);
    page.drawText('/s/ e-signed, see page 3', { x: 285, y: 424, size: 6, font: helv, color: ink });
    if (s2) {
      sign(row.s2_typed, 297, 88, 185);
      page.drawText('/s/ e-signed, see page 3', { x: 297, y: 81, size: 5.5, font: helv, color: ink });
    }

    // Page 3: the electronic signature record.
    const rec = doc.addPage([612, 792]);
    let y = 740;
    const line = (t, { font = helv, size = 10, gap = 4, color = rgb(0.1, 0.1, 0.1), indent = 0 } = {}) => {
      const words = safe(t).split(' ');
      let cur = '';
      const out = [];
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (font.widthOfTextAtSize(next, size) > 512 - indent && cur) { out.push(cur); cur = w; } else cur = next;
      }
      if (cur) out.push(cur);
      for (const l of out) { rec.drawText(l, { x: 50 + indent, y, size, font, color }); y -= size + 3; }
      y -= gap;
    };
    line('Form I-9 electronic signature record', { font: bold, size: 15, gap: 2 });
    line(`${s1.first} ${s1.last} · ${FORM_VERSION} · Mother Puppers HR portal (hr.motherpuppers.net)`, { size: 9, color: ink, gap: 14 });
    line('Section 1: Employee Information and Attestation', { font: bold, size: 11.5 });
    line(`Signed by: ${row.s1_typed} (typed name)`, { indent: 10, gap: 1 });
    line(`Portal login: ${employeeLogin || `user #${row.user_id}`}`, { indent: 10, gap: 1 });
    line(`Signed: ${whenOf(row.s1_at)}${row.s1_ip ? ` from IP address ${row.s1_ip}` : ''}`, { indent: 10, gap: 1 });
    line(`Box checked: ${row.status}. ${STATUS[row.status]}`, { indent: 10, gap: 6 });
    line(`Attestation agreed to: “${S1_ATTEST}”`, { indent: 10, size: 9, color: ink, gap: 1 });
    line('The employee signed after signing in with their own password-protected login, by typing their name and ticking “I agree that typing my name is my electronic signature on this Form I-9.”', { indent: 10, size: 9, color: ink, gap: 16 });
    line('Section 2: Employer Review and Verification', { font: bold, size: 11.5 });
    if (s2) {
      line(`Signed by: ${row.s2_typed} (typed name), ${row.s2_name_title}`, { indent: 10, gap: 1 });
      line(`Portal login: ${adminLogin || `user #${row.s2_admin_id}`}`, { indent: 10, gap: 1 });
      line(`Signed: ${whenOf(row.s2_at)}${row.s2_ip ? ` from IP address ${row.s2_ip}` : ''}`, { indent: 10, gap: 1 });
      line(`First day of employment: ${mdy(s2.first_day)}${s2.alt ? ' · DHS alternative procedure used' : ''}`, { indent: 10, gap: 6 });
      line(`Attestation agreed to: “${S2_ATTEST}”`, { indent: 10, size: 9, color: ink, gap: 16 });
    } else {
      line('Not completed yet.', { indent: 10, color: ink, gap: 16 });
    }
    line(`Copy made ${whenOf(Date.now())}. Pages 1 and 2 are the official USCIS form with the answers given in the portal filled in; Supplements A and B were not used. The record is stored encrypted and each view by staff is logged.`, { size: 8, color: ink });

    doc.setTitle(`Form I-9 ${s1.first} ${s1.last}`);
    doc.setAuthor('Mother Puppers HR portal');
    return Buffer.from(await doc.save({ useObjectStreams: false }));
  }

  return {
    FORM_VERSION, STATUS, S1_ATTEST, S2_ATTEST, enabled: () => !!key,
    rows, latest, byId, summary, pendingS2, authEnding, prefill, submitS1, forReview, submitS2, pdf, employer, saveEmployer,
  };
};
