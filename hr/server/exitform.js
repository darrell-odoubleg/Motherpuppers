// Exit Feedback Form (2026-12-15). Owners assign it to someone who is leaving; that
// person fills it in on the Exit form tab; owners read the answers or download a PDF
// laid out like the paper form (/root/tmp/motherpuppers/Exit Feedback Form.pdf).
// One row per assignment: answers are kept as JSON once submitted (feedback, not ID or
// tax data, so not encrypted). Only owners and the person themselves can see a form.
const path = require('path');
const fs = require('fs');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const TITLE = 'Exit Feedback Form';
const INTRO = 'Thank you for being such a valuable part of our team. Before you go, we’d really appreciate your honest feedback. Your answers help us make this a better place to work for everyone. Please be as open as you’d like; there are no wrong answers.';
// The questions, in the paper form's order. The web form and the PDF are both built from this.
const REASONS = ['New job or career opportunity', 'Pay or benefits', 'Schedule or hours', 'Workload', 'Management or communication',
  'Relationships with coworkers', 'School, family or personal reasons'];
const RATINGS = [['satisfaction', 'Overall job satisfaction'], ['training', 'Training when you started'], ['scheduling', 'Scheduling and flexibility'],
  ['communication', 'Communication from management'], ['appreciated', 'Feeling appreciated for your work'], ['teamwork', 'Teamwork with coworkers'],
  ['tools', 'Tools and supplies to do the job well']];
const SECTIONS = [
  { title: 'Section 1 - About Your Decision', items: [
    { n: 1, key: 'reasons', type: 'reasons', q: 'What is the main reason you decided to leave?', hint: '(Check all that apply)' },
    { n: 2, key: 'specific', type: 'text', q: 'Was there something specific that happened that led to your decision?' },
    { n: 3, key: 'stay', type: 'text', q: 'Is there anything we could have done that would have made you want to stay?' },
  ] },
  { title: 'Section 2 - Your Experience', items: [
    { n: 4, key: 'ratings', type: 'ratings', q: 'Please rate the following', hint: '(1 = poor, 5 = excellent)' },
    { n: 5, key: 'enjoy_most', type: 'text', q: 'What did you enjoy most about working here?' },
    { n: 6, key: 'enjoy_least', type: 'text', q: 'What did you enjoy least?' },
    { n: 7, key: 'dogs', type: 'text', q: 'How did you feel about the way the dogs were cared for, and is there anything you’d change?' },
  ] },
  { title: 'Section 3 - Looking Ahead', items: [
    { n: 8, key: 'better', type: 'text', q: 'What is one thing we could do better as a business or as a team?' },
    { n: 9, key: 'recommend', type: 'yesno', q: 'Would you recommend working here to others?' },
    { n: 10, key: 'anything_else', type: 'text', q: 'Anything else you’d like to share?' },
  ] },
];
const CLOSING = 'Thank you for all your hard work. We wish you the very best!';
const FORM = { title: TITLE, intro: INTRO, reasons: REASONS, ratings: RATINGS, sections: SECTIONS, closing: CLOSING };

const httpErr = (status, message) => Object.assign(new Error(message), { status });
const TEXT_MAX = 4000;

module.exports = function exitForms({ db, tz }) {
  db.exec(`CREATE TABLE IF NOT EXISTS exit_forms (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    assigned_by INTEGER NOT NULL,
    assigned_at INTEGER NOT NULL,
    note TEXT,                      -- optional, for owners only (e.g. last day)
    name TEXT,                      -- the Name line, as they filled it in
    answers TEXT,                   -- JSON, set when submitted
    submitted_at INTEGER,
    ip TEXT
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS exit_forms_user ON exit_forms (user_id, assigned_at)');

  const row = (r) => (r ? { ...r, answers: r.answers ? JSON.parse(r.answers) : null } : null);
  const byId = (id) => row(db.prepare('SELECT * FROM exit_forms WHERE id = ?').get(id));
  const rows = (uid) => db.prepare('SELECT * FROM exit_forms WHERE user_id = ? ORDER BY assigned_at DESC').all(uid).map(row);
  const open = (uid) => row(db.prepare('SELECT * FROM exit_forms WHERE user_id = ? AND submitted_at IS NULL ORDER BY assigned_at DESC LIMIT 1').get(uid));
  const allOpen = () => db.prepare('SELECT * FROM exit_forms WHERE submitted_at IS NULL ORDER BY assigned_at').all().map(row);
  const recent = (since) => db.prepare('SELECT * FROM exit_forms WHERE submitted_at >= ? ORDER BY submitted_at DESC').all(since).map(row);

  function assign(uid, byUid, note) {
    if (open(uid)) throw httpErr(409, 'They already have an exit form to fill out.');
    const id = db.prepare('INSERT INTO exit_forms (user_id, assigned_by, assigned_at, note) VALUES (?, ?, ?, ?)')
      .run(uid, byUid, Date.now(), String(note || '').trim().slice(0, 300) || null).lastInsertRowid;
    return byId(id);
  }
  function unassign(id) {
    const r = byId(id);
    if (!r) throw httpErr(404, 'Not found');
    if (r.submitted_at) throw httpErr(409, 'This one has already been filled out, so it can’t be taken back.');
    db.prepare('DELETE FROM exit_forms WHERE id = ?').run(id);
    return r;
  }

  // ---- reading the posted form: every answer is optional ("there are no wrong answers") ----
  const txt = (v) => String(v == null ? '' : v).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim().slice(0, TEXT_MAX);
  function clean(b) {
    const a = {};
    const picked = Array.isArray(b.reasons) ? b.reasons.map(String) : [];
    a.reasons = REASONS.filter((r) => picked.includes(r));
    a.other = txt(b.other).replace(/\s+/g, ' ').slice(0, 300);
    a.ratings = {};
    for (const [k] of RATINGS) {
      const n = Number((b.ratings || {})[k]);
      if (Number.isInteger(n) && n >= 1 && n <= 5) a.ratings[k] = n;
    }
    a.recommend = b.recommend === 'yes' || b.recommend === 'no' ? b.recommend : '';
    for (const s of SECTIONS) for (const it of s.items) if (it.type === 'text') a[it.key] = txt(b[it.key]);
    return a;
  }
  function submit(uid, body, ip) {
    const r = open(uid);
    if (!r) throw httpErr(409, 'There’s no exit form waiting for you.');
    const name = String((body && body.name) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) throw httpErr(400, 'Please fill in your name.');
    const answers = clean(body || {});
    db.prepare('UPDATE exit_forms SET name = ?, answers = ?, submitted_at = ?, ip = ? WHERE id = ?').run(name, JSON.stringify(answers), Date.now(), ip || null, r.id);
    return byId(r.id);
  }

  // ---- PDF, laid out like the paper form ----
  const WIN_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
  // Emoji are dropped (the PDF font has none); other letters it can't show become '?'.
  const safe = (s) => String(s == null ? '' : s).replace(/\t/g, ' ').replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, '').replace(/ +$/gm, '')
    .replace(/[^\n\x20-\x7e\xa0-\xff]/gu, (c) => (WIN_EXTRA.includes(c) ? c : '?'));
  const fmt = (ms) => new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  async function pdf(r) {
    const doc = await PDFDocument.create();
    doc.setTitle(`${TITLE} - ${r.name || ''}`);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    let logo = null;
    try { logo = await doc.embedPng(fs.readFileSync(path.join(__dirname, '..', 'public', 'logo.png'))); } catch {}
    const W = 612, H = 792, M = 54, CW = W - 2 * M;
    const ink = rgb(0.16, 0.16, 0.16), grey = rgb(0.45, 0.45, 0.45), purple = rgb(0x73 / 255, 0x57 / 255, 0xa4 / 255), band = rgb(0.71, 0.65, 0.82);
    let page, y;
    const pages = [];
    const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; };
    const need = (h) => { if (y - h < M + 20) newPage(); };
    const wrap = (text, f, size, width) => {
      const out = [];
      for (const para of safe(text).split('\n')) {
        let line = '';
        for (const word of para.split(' ')) {
          const next = line ? `${line} ${word}` : word;
          if (f.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
          if (line) out.push(line);
          line = word;
          while (f.widthOfTextAtSize(line, size) > width) {   // one very long word
            let k = line.length - 1;
            while (k > 1 && f.widthOfTextAtSize(line.slice(0, k), size) > width) k--;
            out.push(line.slice(0, k)); line = line.slice(k);
          }
        }
        out.push(line);
      }
      return out;
    };
    const para = (text, { f = font, size = 10.5, color = ink, x = M, width = CW, gap = 4 } = {}) => {
      for (const l of wrap(text, f, size, width)) { need(size + gap); page.drawText(l, { x, y: y - size, size, font: f, color }); y -= size + gap; }
    };
    const box = (x, yTop, checked) => {
      page.drawRectangle({ x, y: yTop - 10, width: 10, height: 10, borderColor: ink, borderWidth: 0.8 });
      if (checked) {
        page.drawLine({ start: { x: x + 2, y: yTop - 8 }, end: { x: x + 8, y: yTop - 2 }, thickness: 1.4, color: purple });
        page.drawLine({ start: { x: x + 2, y: yTop - 2 }, end: { x: x + 8, y: yTop - 8 }, thickness: 1.4, color: purple });
      }
    };
    const answer = (text) => {
      if (!text) { para('(no answer)', { color: grey, size: 10, x: M + 12, width: CW - 12 }); y -= 6; return; }
      para(text, { x: M + 12, width: CW - 12 });
      y -= 6;
    };
    const question = (it) => {
      y -= 6;
      need(30);
      const lead = `${it.n}. ${it.q}`;
      const lines = wrap(lead, bold, 11, CW);
      for (const [i, l] of lines.entries()) {
        need(15);
        page.drawText(l, { x: M, y: y - 11, size: 11, font: bold, color: ink });
        if (i === lines.length - 1 && it.hint) page.drawText(` ${it.hint}`, { x: M + bold.widthOfTextAtSize(l, 11), y: y - 11, size: 11, font, color: ink });
        y -= 15;
      }
      y -= 2;
    };

    newPage();
    if (logo) {
      const w = 150, h = (logo.height / logo.width) * w;
      page.drawImage(logo, { x: (W - w) / 2, y: y - h, width: w, height: h });
      y -= h + 18;
    }
    const tw = bold.widthOfTextAtSize(TITLE, 22);
    page.drawText(TITLE, { x: (W - tw) / 2, y: y - 22, size: 22, font: bold, color: ink });
    y -= 36;
    para(INTRO);
    y -= 8;
    need(16);
    page.drawText('Name:', { x: M, y: y - 11, size: 11, font: bold, color: ink });
    page.drawText(safe(r.name || ''), { x: M + 40, y: y - 11, size: 11, font, color: ink });
    y -= 22;

    const a = r.answers || {};
    for (const s of SECTIONS) {
      y -= 6;
      need(50);
      page.drawRectangle({ x: M, y: y - 20, width: CW, height: 20, color: band });
      page.drawText(s.title, { x: M + 8, y: y - 14, size: 10.5, font: bold, color: rgb(1, 1, 1) });
      y -= 30;
      for (const it of s.items) {
        question(it);
        if (it.type === 'text') answer(a[it.key]);
        else if (it.type === 'reasons') {
          const list = [...REASONS.map((t) => [t, (a.reasons || []).includes(t)]), [`Other: ${a.other || ''}`, !!a.other]];
          for (const [t, on] of list) {
            need(17);
            box(M + 4, y - 1, on);
            for (const [i, l] of wrap(t, font, 10.5, CW - 24).entries()) { if (i) need(14); page.drawText(l, { x: M + 22, y: y - 10, size: 10.5, font, color: ink }); y -= 14; }
            y -= 3;
          }
        } else if (it.type === 'ratings') {
          const col = (n) => M + 260 + (n - 1) * 44;
          need(18);
          for (let n = 1; n <= 5; n++) page.drawText(String(n), { x: col(n) + 2, y: y - 10, size: 10, font: bold, color: ink });
          y -= 18;
          for (const [k, label] of RATINGS) {
            need(18);
            page.drawText(label, { x: M, y: y - 10, size: 10.5, font, color: ink });
            for (let n = 1; n <= 5; n++) box(col(n), y - 1, (a.ratings || {})[k] === n);
            y -= 18;
          }
          y -= 4;
        } else if (it.type === 'yesno') {
          y += 17;   // on the question's own line, like the paper form
          const lastLine = wrap(`${it.n}. ${it.q}`, bold, 11, CW).pop();
          let x = M + bold.widthOfTextAtSize(lastLine, 11) + 14;
          for (const [v, label] of [['yes', 'Yes'], ['no', 'No']]) {
            box(x, y - 1, a.recommend === v);
            page.drawText(label, { x: x + 14, y: y - 10, size: 10.5, font, color: ink });
            x += 50;
          }
          y -= 17;
          if (!a.recommend) para('(no answer)', { color: grey, size: 10, x: M + 12, width: CW - 12 });
          y -= 6;
        }
      }
    }
    y -= 14;
    need(20);
    const cw = bold.widthOfTextAtSize(CLOSING, 11);
    page.drawText(CLOSING, { x: (W - cw) / 2, y: y - 11, size: 11, font: bold, color: purple });
    y -= 20;

    const stamp = `Filled out online in the Mother Puppers HR portal${r.submitted_at ? ` on ${fmt(r.submitted_at)}` : ''}.`;
    pages.forEach((p, i) => {
      p.drawText(safe(stamp), { x: M, y: 28, size: 8, font, color: grey });
      const pn = `${i + 1} / ${pages.length}`;
      p.drawText(pn, { x: W - M - font.widthOfTextAtSize(pn, 8), y: 28, size: 8, font, color: grey });
    });
    return Buffer.from(await doc.save());
  }

  return { FORM, byId, rows, open, allOpen, recent, assign, unassign, submit, pdf };
};
