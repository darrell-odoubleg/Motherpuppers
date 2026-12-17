// Signed copies: the document a staff member signed, as one PDF with a "signed by"
// line on every page and a signature record page at the end.
//
// PDFs are used as they are; pictures are put on pages; Word/Excel/text files are
// turned into PDF with LibreOffice (cached in db/files/pdf). The original file is
// also attached inside the PDF, and its SHA-256 is printed, so the copy shows
// exactly which file was signed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const sharp = require('sharp');

const OFFICE = new Set(['.doc', '.docx', '.xls', '.xlsx', '.txt']);
const IMAGES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic']);
const LETTER = [612, 792];

// The built-in PDF fonts only cover Western European letters: swap anything else.
const WIN_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const safe = (s) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => (WIN_EXTRA.includes(c) ? c : '?'));

function wrap(text, font, size, width) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of safe(para).split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else { out.push(line); line = word; }
      // A single word wider than the line (e.g. a long hash): cut it.
      while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
        out.push(line.slice(0, cut)); line = line.slice(cut);
      }
    }
    out.push(line);
  }
  return out;
}

// Signature-page wording as paragraphs; a line in capitals with no lower case is a heading.
function statementParas(text) {
  return String(text).replace(/\r/g, '').split(/\n+/).map((t) => t.trim()).filter(Boolean)
    .map((t) => ({ text: t, heading: /[A-Z]/.test(t) && !/[a-z]/.test(t) }));
}

module.exports = function signedCopies({ fileDir, logoPath, tz }) {
  const cacheDir = path.join(fileDir, 'pdf');
  fs.mkdirSync(cacheDir, { recursive: true });

  // One LibreOffice conversion at a time.
  let queue = Promise.resolve();
  const convert = (src) => {
    const run = queue.then(() => new Promise((resolve) => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-pdf-'));
      execFile('soffice', [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--norestore',
        '--convert-to', 'pdf', '--outdir', tmp, src], { timeout: 90000 }, () => {
        const out = path.join(tmp, `${path.basename(src, path.extname(src))}.pdf`);
        const buf = fs.existsSync(out) ? fs.readFileSync(out) : null;
        fs.rmSync(tmp, { recursive: true, force: true });
        resolve(buf);
      });
    }));
    queue = run.catch(() => {});
    return run;
  };

  // The signed file as PDF bytes, or null when it can't be shown as pages.
  async function asPdf(file) {
    const ext = path.extname(file).toLowerCase();
    const full = path.join(fileDir, file);
    if (ext === '.pdf') return fs.readFileSync(full);
    const cached = path.join(cacheDir, `${file}.pdf`);
    if (fs.existsSync(cached)) return fs.readFileSync(cached);
    let buf = null;
    if (OFFICE.has(ext)) buf = await convert(full);
    else if (IMAGES.has(ext)) {
      try {
        const png = await sharp(full).rotate().resize({ width: 2000, height: 2600, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        const doc = await PDFDocument.create();
        const img = await doc.embedPng(png);
        const page = doc.addPage(LETTER);
        const s = Math.min((LETTER[0] - 72) / img.width, (LETTER[1] - 90) / img.height, 1);
        page.drawImage(img, { x: (LETTER[0] - img.width * s) / 2, y: LETTER[1] - 36 - img.height * s, width: img.width * s, height: img.height * s });
        buf = Buffer.from(await doc.save());
      } catch { buf = null; }
    }
    if (buf) fs.writeFileSync(cached, buf);
    return buf;
  }

  const when = (ms) => new Date(ms).toLocaleString('en-US', {
    timeZone: tz, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });

  // Page pictures for initialing page by page (pdftoppm), cached next to the PDF.
  async function pdfFile(file) {
    if (path.extname(file).toLowerCase() === '.pdf') return path.join(fileDir, file);
    return (await asPdf(file)) ? path.join(cacheDir, `${file}.pdf`) : null;
  }
  async function pageCount(file) {
    const src = await asPdf(file);
    if (!src) return 0;
    try { return (await PDFDocument.load(src, { ignoreEncryption: true })).getPageCount(); } catch { return 0; }
  }
  async function pageImage(file, n) {
    const out = path.join(cacheDir, `${file}.p${n}.png`);
    if (fs.existsSync(out)) return out;
    const pdf = await pdfFile(file);
    if (!pdf) return null;
    const base = path.join(cacheDir, `${file}.tmp${process.pid}${n}`);
    await new Promise((resolve) => execFile('pdftoppm', ['-png', '-r', '110', '-f', String(n), '-l', String(n), '-singlefile', pdf, base], { timeout: 60000 }, () => resolve()));
    if (!fs.existsSync(`${base}.png`)) return null;
    fs.renameSync(`${base}.png`, out);
    return out;
  }

  // doc: { title, category }, ver: { version, file, orig_name, sha256 },
  // ack: { typed_name, at, ip, initials, admin_typed, admin_at, admin_ip }, signer / admin: display names,
  // initialed: [{ page, at }] when the document asked for every page to be initialed.
  async function build({ doc, ver, ack, signer, admin, initialed = [], adminInitialed = [] }) {
    const original = fs.readFileSync(path.join(fileDir, ver.file));
    const sha = ver.sha256 || crypto.createHash('sha256').update(original).digest('hex');
    const out = await PDFDocument.create();
    out.setTitle(safe(`${doc.title} (signed by ${signer})`));
    out.setAuthor('Mother Puppers HR portal');
    out.setCreator('hr.motherpuppers.net');
    const font = await out.embedFont(StandardFonts.Helvetica);
    const bold = await out.embedFont(StandardFonts.HelveticaBold);
    const script = await out.embedFont(StandardFonts.TimesRomanItalic);
    const grey = rgb(0.38, 0.36, 0.42), purple = rgb(0.45, 0.34, 0.64), ink = rgb(0.1, 0.1, 0.35);
    const countersigned = !!(doc.admin_sign && ack.admin_at);
    const stampText = safe(`Signed by ${ack.typed_name} on ${when(ack.at)}${countersigned ? ` and by ${ack.admin_typed} for Mother Puppers` : ''} - ${doc.title}, version ${ver.version}`);
    const initialAt = new Map(initialed.map((r) => [r.page, r.at]));
    const adminAt = new Map(adminInitialed.map((r) => [r.page, r.at]));
    const short = (ms) => new Date(ms).toLocaleDateString('en-US', { timeZone: tz, month: 'numeric', day: 'numeric', year: '2-digit' });

    // 1. The document itself, stamped on every page (and initialed, if asked).
    let included = false;
    try {
      const src = await asPdf(ver.file);
      if (src) {
        const pdf = await PDFDocument.load(src, { ignoreEncryption: true });
        const pages = await out.copyPages(pdf, pdf.getPageIndices());
        pages.forEach((p, i) => {
          out.addPage(p);
          const { width } = p.getSize();
          const line = `${stampText} - page ${i + 1} of ${pages.length}`;
          let size = 7;
          while (size > 4 && font.widthOfTextAtSize(line, size) > width - 24) size -= 0.5;
          const w = font.widthOfTextAtSize(line, size);
          p.drawRectangle({ x: (width - w) / 2 - 4, y: 6, width: w + 8, height: size + 5, color: rgb(1, 1, 1), opacity: 0.85 });
          p.drawText(line, { x: (width - w) / 2, y: 9, size, font, color: grey });
          // Initials boxes, bottom right: the employee's, and Mother Puppers' to its left.
          const box = (bx, label, initials, at) => {
            const bw = 78, bh = 30, by = 22;
            p.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: rgb(1, 1, 1), opacity: 0.92, borderColor: purple, borderWidth: 0.8 });
            p.drawText(label, { x: bx + 4, y: by + bh - 8, size: 5.5, font, color: grey });
            p.drawText(safe(initials), { x: bx + 8, y: by + 9, size: 15, font: script, color: ink });
            const d = short(at);
            p.drawText(d, { x: bx + bw - 4 - font.widthOfTextAtSize(d, 5.5), y: by + 3, size: 5.5, font, color: grey });
          };
          const at = initialAt.get(i + 1);
          if (ack.initials && at) box(width - 96, 'Employee initials', ack.initials, at);
          const aat = adminAt.get(i + 1);
          if (countersigned && ack.admin_initials && aat) box(width - 180, 'Mother Puppers initials', ack.admin_initials, aat);
        });
        included = pages.length > 0;
      }
    } catch { included = false; }

    // 2. Signature record page.
    const page = out.addPage(LETTER);
    const L = 64, W = LETTER[0] - L * 2;
    let y = LETTER[1] - 54;
    try {
      const logo = await out.embedPng(fs.readFileSync(logoPath));
      const lw = 120, lh = (logo.height / logo.width) * lw;
      page.drawImage(logo, { x: L, y: y - lh, width: lw, height: lh });
      y -= lh + 20;
    } catch { /* no logo, carry on */ }
    page.drawText('Signature record', { x: L, y, size: 20, font: bold, color: purple });
    y -= 10;
    page.drawLine({ start: { x: L, y }, end: { x: L + W, y }, thickness: 1, color: rgb(0.85, 0.82, 0.9) });
    y -= 22;

    // The document's own wording for its signature page, on top.
    // One paragraph (e.g. the contract wording) is bold. With several, an ALL-CAPS line is a bold,
    // centred heading and the rest are normal paragraphs with space between them.
    if (doc.sign_statement) {
      const paras = statementParas(doc.sign_statement);
      for (const p of paras) {
        const f = paras.length === 1 || p.heading ? bold : font;
        for (const ln of wrap(p.text, f, 11.5, W)) {
          const x = p.heading ? L + Math.max(0, (W - f.widthOfTextAtSize(ln, 11.5)) / 2) : L;
          page.drawText(ln, { x, y, size: 11.5, font: f }); y -= 16;
        }
        y -= 8;
      }
      y -= 4;
    }

    const statement = `By typing their name below, ${signer} confirmed that they have read "${doc.title}", understand it, and agree to it.`
      + (ack.initials && initialed.length ? ` They initialed each of its ${initialed.length} page${initialed.length === 1 ? '' : 's'}.` : '');
    for (const ln of wrap(statement, font, 11.5, W)) { page.drawText(ln, { x: L, y, size: 11.5, font }); y -= 16; }
    y -= 14;

    const sigBlock = (x, name, caption, blank) => {
      if (!blank) page.drawText(safe(name), { x: x + 6, y, size: 24, font: script, color: ink });
      page.drawLine({ start: { x, y: y - 9 }, end: { x: x + 220, y: y - 9 }, thickness: 0.8, color: grey });
      wrap(caption, font, 8.5, 220).forEach((ln, i) => page.drawText(ln, { x, y: y - 21 - i * 11, size: 8.5, font, color: grey }));
    };
    sigBlock(L, ack.typed_name, `Employee: ${signer} - ${when(ack.at)}`);
    if (doc.admin_sign) {
      sigBlock(L + 252, ack.admin_typed || '', countersigned ? `For Mother Puppers: ${admin} - ${when(ack.admin_at)}` : 'For Mother Puppers: not signed yet', !countersigned);
    }
    y -= 58;

    const rows = [
      ['Document', doc.title],
      ['Section', doc.category || 'General'],
      ['Version', String(ver.version)],
      ['File', ver.orig_name],
      ['File fingerprint (SHA-256)', sha],
      ['Employee signed', `${when(ack.at)} from IP ${ack.ip || 'not recorded'}`],
    ];
    if (ack.initials && initialed.length) {
      const times = initialed.map((r) => r.at);
      rows.push(['Pages initialed', `${initialed.length} of ${initialed.length} as "${ack.initials}", ${when(Math.min(...times))} to ${when(Math.max(...times))}`]);
    }
    if (countersigned && ack.admin_initials && adminInitialed.length) {
      const times = adminInitialed.map((r) => r.at);
      rows.push(['Mother Puppers initialed', `${adminInitialed.length} of ${adminInitialed.length} as "${ack.admin_initials}", ${when(Math.min(...times))} to ${when(Math.max(...times))}`]);
    }
    if (doc.admin_sign) {
      rows.push(['Mother Puppers signed', countersigned ? `${ack.admin_typed} (${admin}), ${when(ack.admin_at)} from IP ${ack.admin_ip || 'not recorded'}` : 'Not yet - this copy is waiting for a Mother Puppers signature']);
    }
    for (const [k, v] of rows) {
      const lines = wrap(v, font, 10.5, W - 160);
      page.drawText(safe(k), { x: L, y, size: 9.5, font: bold, color: grey });
      lines.forEach((ln, i) => page.drawText(ln, { x: L + 160, y: y - i * 13, size: 10.5, font }));
      y -= Math.max(1, lines.length) * 13 + 8;
    }
    y -= 6;
    const note = included
      ? `The pages before this one are the document as it was when it was signed. Every page carries a "Signed by" line${ack.initials && initialed.length ? (countersigned && ack.admin_initials ? ' and both parties\' initials' : ' and the employee\'s initials') : ''}.`
      : 'The signed file could not be shown as pages here; it is attached inside this PDF (open the attachments panel in your PDF reader).';
    for (const ln of wrap(`${note} The original file is also attached inside this PDF, and its fingerprint above matches the file that was signed.`, font, 9, W)) {
      page.drawText(ln, { x: L, y, size: 9, font, color: grey }); y -= 12;
    }
    page.drawText(safe(`Mother Puppers HR portal - hr.motherpuppers.net - copy made ${when(Date.now())}`), { x: L, y: 36, size: 8, font, color: grey });

    await out.attach(original, safe(ver.orig_name), { description: safe(`${doc.title}, version ${ver.version} (the file that was signed)`), creationDate: new Date(ack.at) });
    return Buffer.from(await out.save());
  }

  return { build, pageCount, pageImage, asPdf };
};
