// Montana Form MW-4 (Employee's Withholding and Exemption Certificate), added 2026-12-08.
//
// Staff fill in the form on the MW-4 tab and sign it with their typed name. What they
// enter (SSN and address included) is kept only encrypted (AES-256-GCM, key MW4_KEY in
// hr/.env); only the last 4 of the SSN are stored in the clear, to show which form is
// which. The filled PDF is built on request from the official Department of Revenue
// form (assets/mw4-2027.pdf, the state's fillable PDF with its copy protection taken
// off so its fields can be filled) and is never saved to disk.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument, PDFName, StandardFonts, rgb } = require('pdf-lib');

const FORM_FILE = path.join(__dirname, '..', 'assets', 'mw4-2027.pdf');
const FORM_VERSION = '2027 MW-4 (V1 11/2026)';
const FILING = { '1a': 'Single or married filing separately', '1b': 'Married filing jointly or qualifying surviving spouse', '1c': 'Head of household', 2: 'Married filing jointly, both spouses working' };
// The filing-status checkbox is one field with three boxes; these are their "on" names.
const FILING_ON = { '1a': 'Single or married filing separately', '1b': 'Married filing jointly or qualifying widower', '1c': 'Head of household' };
const EXEMPT = ['a', 'b', 'c', 'd'];
const EMPLOYER_KEYS = ['name', 'fein', 'address', 'city', 'state', 'zip', 'wt_account'];

const httpErr = (status, message) => Object.assign(new Error(message), { status });

module.exports = function mw4({ db, tz, getSetting, setSetting }) {
  const keyHex = process.env.MW4_KEY || '';
  const key = /^[0-9a-f]{64}$/i.test(keyHex) ? Buffer.from(keyHex, 'hex') : null;
  if (!key) console.error('MW4_KEY missing or not 64 hex characters: MW-4 forms are turned off');

  db.exec(`CREATE TABLE IF NOT EXISTS mw4 (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    data TEXT NOT NULL,            -- AES-256-GCM: iv.tag.ciphertext (base64), the form as JSON
    ssn_last4 TEXT,
    typed_name TEXT NOT NULL,
    form_version TEXT NOT NULL,
    signed_at INTEGER NOT NULL,
    ip TEXT
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS mw4_user ON mw4 (user_id, signed_at)');

  const need = () => { if (!key) throw httpErr(503, 'MW-4 forms are not set up yet (missing key)'); };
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

  // ---- reading the posted form ----
  const text = (v, max, label, required) => {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (s.length > max) throw httpErr(400, `${label}: too long`);
    if (required && !s) throw httpErr(400, `Please fill in ${label}`);
    return s;
  };
  const money = (v, label) => {
    const s = String(v == null ? '' : v).replace(/[$,\s]/g, '');
    if (!s) return '';
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) throw httpErr(400, `${label}: enter a dollar amount like 25 or 25.50`);
    return Number(s).toFixed(2);
  };
  const whole = (v, label) => {
    const s = String(v == null ? '' : v).replace(/[,\s]/g, '');
    if (!s) return '';
    if (!/^\d{1,3}$/.test(s) || Number(s) < 1) throw httpErr(400, `${label}: enter a whole number like 26`);
    return String(Number(s));
  };

  function readForm(b, previous) {
    const f = {
      first: text(b.first, 60, 'your first name and middle initial', true),
      last: text(b.last, 60, 'your last name', true),
      address: text(b.address, 120, 'your physical address', true),
      city: text(b.city, 60, 'your city', true),
      state: text(b.state, 2, 'your state', true).toUpperCase(),
      zip: text(b.zip, 10, 'your ZIP code', true),
      status: ['1a', '1b', '1c', '2'].includes(b.status) ? b.status : '',
      extra: money(b.extra, 'Line 3 extra withholding'),
      specified: money(b.specified, 'Line 4 specified withholding'),
      exempt: EXEMPT.includes(b.exempt) ? b.exempt : '',
      ws: {
        l1: money(b.ws_l1, 'Worksheet line 1'), l2a: money(b.ws_l2a, 'Worksheet line 2a'), l2b: money(b.ws_l2b, 'Worksheet line 2b'),
        l3: whole(b.ws_l3, 'Worksheet line 3'),
      },
    };
    if (!/^[A-Z]{2}$/.test(f.state)) throw httpErr(400, 'State: use the 2-letter abbreviation, like MT');
    if (!/^\d{5}(-?\d{4})?$/.test(f.zip)) throw httpErr(400, 'ZIP code: 5 digits (or ZIP+4)');
    const ssn = String(b.ssn || '').replace(/\D/g, '');
    if (ssn) {
      if (ssn.length !== 9) throw httpErr(400, 'Social Security Number: 9 digits');
      f.ssn = ssn;
    } else if (previous && previous.ssn) f.ssn = previous.ssn;
    else throw httpErr(400, 'Please fill in your Social Security Number');
    // The form's own rules.
    if (f.specified) {
      if (f.status || f.extra) throw httpErr(400, 'If you enter an amount on line 4, leave lines 1, 2 and 3 blank');
    } else if (!f.status && !['c', 'd'].includes(f.exempt)) {
      throw httpErr(400, f.exempt ? 'With exemption a or b you must also choose line 1 or line 2' : 'Choose your filing status (line 1), or line 2');
    }
    // Multiple Jobs Worksheet: 2c = 2a + 2b; 4 = (1 or 2c) ÷ 3.
    const n = (s) => (s ? Number(s) : 0);
    const ws = f.ws;
    ws.l2c = ws.l2a || ws.l2b ? (n(ws.l2a) + n(ws.l2b)).toFixed(2) : '';
    const annual = ws.l2c ? n(ws.l2c) : n(ws.l1);
    ws.l4 = annual && ws.l3 ? (annual / n(ws.l3)).toFixed(2) : '';
    if ((ws.l1 || ws.l2c) && !ws.l3) throw httpErr(400, 'Worksheet line 3: enter how many times a year the highest-paying job pays you');
    return f;
  }

  const dateParts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));

  const employer = () => { try { return JSON.parse(getSetting('mw4_employer') || '{}'); } catch { return {}; } };
  function saveEmployer(b) {
    const e = {};
    for (const k of EMPLOYER_KEYS) e[k] = text(b[k], k === 'name' || k === 'address' ? 120 : 40, k, false);
    e.state = e.state.toUpperCase();
    setSetting('mw4_employer', JSON.stringify(e));
    return e;
  }

  // ---- records ----
  const rows = (uid) => db.prepare('SELECT id, user_id, ssn_last4, typed_name, form_version, signed_at FROM mw4 WHERE user_id = ? ORDER BY signed_at DESC').all(uid);
  const latest = (uid) => db.prepare('SELECT * FROM mw4 WHERE user_id = ? ORDER BY signed_at DESC LIMIT 1').get(uid) || null;
  const byId = (id) => db.prepare('SELECT * FROM mw4 WHERE id = ?').get(id) || null;
  const summary = (r) => r && ({ id: r.id, ssn_last4: r.ssn_last4, typed_name: r.typed_name, form_version: r.form_version, signed_at: r.signed_at });

  // What the employee sees when filling in a new one: their last answers, SSN hidden.
  function prefill(uid) {
    need();
    const r = latest(uid);
    if (!r) return null;
    const f = open(r.data);
    delete f.ssn;
    return { ...f, ssn_last4: r.ssn_last4 };
  }

  function submit(uid, body, ip) {
    need();
    const prev = latest(uid);
    const f = readForm(body, prev ? open(prev.data) : null);
    const typed = text(body.typed_name, 120, 'your full name as your signature', true);
    if (body.agree !== true) throw httpErr(400, 'Please tick the box to sign under penalty of false swearing');
    const at = Date.now();
    const info = db.prepare('INSERT INTO mw4 (user_id, data, ssn_last4, typed_name, form_version, signed_at, ip) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uid, seal(f), f.ssn.slice(-4), typed, FORM_VERSION, at, ip || null);
    return { id: info.lastInsertRowid, signed_at: at };
  }

  // ---- the filled PDF ----
  async function pdf(row) {
    need();
    const f = open(row.data);
    const doc = await PDFDocument.load(fs.readFileSync(FORM_FILE));
    const form = doc.getForm();
    const set = (name, v) => { if (v) form.getTextField(name).setText(String(v)); };
    // Boxed (one character a box) fields: digits only, as many as there are boxes.
    const boxed = (name, v, keep = /\D/g) => {
      const t = form.getTextField(name);
      const s = String(v || '').replace(/WTH$/i, '').replace(keep, '');
      if (s) t.setText(s.slice(0, t.getMaxLength() || s.length));
    };
    set("Employee's First name", f.first);
    set('Last Name', f.last);
    boxed('Social Security Number', f.ssn);
    set('Mailing Address', f.address);
    set('City', f.city);
    set('State', f.state);
    set('ZIP Code', f.zip);
    if (FILING_ON[f.status]) {
      const box = form.getCheckBox('Federal Filing Status');
      const on = PDFName.of(FILING_ON[f.status]);
      box.acroField.dict.set(PDFName.of('V'), on);
      for (const w of box.acroField.getWidgets()) w.setAppearanceState(w.getOnValue() === on ? on : PDFName.of('Off'));
    }
    if (f.status === '2') form.getCheckBox('Married Filing Joint with Both Spouses Working').check();
    set('Extra withholding', f.extra);
    set('Reduced withholding', f.specified);
    if (f.exempt) form.getCheckBox(`Exemption ${f.exempt}`).check();
    const d = dateParts(row.signed_at);
    set('Date', `${d.month}/${d.day}/${d.year}`);
    const e = employer();
    set('Employer Name', e.name);
    boxed('Federal Employer Identification Number', e.fein);
    set('Employer Mailing Address', e.address);
    boxed('MT Withholding Account ID', e.wt_account);
    set('Employer Mailing Address City', e.city);
    set('Employer Mailing Address State', e.state);
    set('Employer Mailing Address ZIP Code', e.zip);
    const ws = f.ws || {};
    set('Multiple Jobs Worksheet Line 1', ws.l1);
    set('Multiple Jobs Worksheet Line 2a', ws.l2a);
    set('Multiple Jobs Worksheet Line 2b', ws.l2b);
    set('Multiple Jobs Worksheet Line 2c', ws.l2c);
    set('Multiple Jobs Worksheet Line 3', ws.l3);
    set('Multiple Jobs Worksheet Line 4', ws.l4);
    try { form.removeField(form.getButton('Clear Form')); } catch {}
    // Flattening removes the fields, which the state's accessibility tags and form
    // scripts point at: drop those so the saved file has no broken references.
    for (const k of ['StructTreeRoot', 'MarkInfo', 'Names', 'OpenAction', 'AA']) doc.catalog.delete(PDFName.of(k));
    for (const p of doc.getPages()) { p.node.delete(PDFName.of('StructParents')); p.node.delete(PDFName.of('AA')); }
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    form.updateFieldAppearances(helv);
    form.flatten();
    // pdf-lib leaves the filing-status boxes (one field, three boxes) in the page's
    // annotation list after deleting them: keep only annotations that still exist.
    for (const p of doc.getPages()) {
      const annots = p.node.Annots();
      if (!annots) continue;
      const keep = annots.asArray().filter((r) => doc.context.lookup(r) && doc.context.lookup(r).get(PDFName.of('Subtype')) !== PDFName.of('Widget'));
      if (keep.length) p.node.set(PDFName.of('Annots'), doc.context.obj(keep)); else p.node.delete(PDFName.of('Annots'));
    }
    // The signature: the typed name on the signature line, with how and when it was signed.
    const page = doc.getPage(0);
    const sig = await doc.embedFont(StandardFonts.TimesRomanItalic);
    const safe = (s) => String(s).replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
    let size = 15;
    while (size > 9 && sig.widthOfTextAtSize(safe(row.typed_name), size) > 190) size--;
    page.drawText(safe(row.typed_name), { x: 40, y: 166, size, font: sig, color: rgb(0.05, 0.1, 0.35) });
    page.drawText(safe(`/s/ Signed electronically ${d.month}/${d.day}/${d.year} ${d.hour}:${d.minute} ${d.dayPeriod} ${d.timeZoneName}${row.ip ? ` from ${row.ip}` : ''}`),
      { x: 238, y: 167, size: 6.5, font: helv, color: rgb(0.3, 0.3, 0.3) });
    // Keep page 1 (the form) and page 2 (the Multiple Jobs Worksheet); the instructions
    // and tables are the state's, unchanged, and anyone can get them from the state.
    while (doc.getPageCount() > 2) doc.removePage(doc.getPageCount() - 1);
    doc.setTitle(`MW-4 ${f.first} ${f.last}`);
    doc.setAuthor('Mother Puppers HR portal');
    return Buffer.from(await doc.save({ useObjectStreams: false }));
  }

  return { FORM_VERSION, FILING, EMPLOYER_KEYS, enabled: () => !!key, rows, latest, byId, summary, prefill, submit, pdf, employer, saveEmployer };
};
