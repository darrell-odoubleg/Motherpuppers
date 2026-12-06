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

  // doc: { title, category }, ver: { version, file, orig_name, sha256 }, ack: { typed_name, at, ip }, signer: login name
  async function build({ doc, ver, ack, signer }) {
    const original = fs.readFileSync(path.join(fileDir, ver.file));
    const sha = ver.sha256 || crypto.createHash('sha256').update(original).digest('hex');
    const out = await PDFDocument.create();
    out.setTitle(safe(`${doc.title} (signed by ${signer})`));
    out.setAuthor('Mother Puppers HR portal');
    out.setCreator('hr.motherpuppers.net');
    const font = await out.embedFont(StandardFonts.Helvetica);
    const bold = await out.embedFont(StandardFonts.HelveticaBold);
    const script = await out.embedFont(StandardFonts.TimesRomanItalic);
    const grey = rgb(0.38, 0.36, 0.42), purple = rgb(0.45, 0.34, 0.64);
    const stampText = safe(`Signed by ${ack.typed_name} on ${when(ack.at)} - ${doc.title}, version ${ver.version}`);

    // 1. The document itself, stamped on every page.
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
        });
        included = pages.length > 0;
      }
    } catch { included = false; }

    // 2. Signature record page.
    const page = out.addPage(LETTER);
    const L = 64, W = LETTER[0] - L * 2;
    let y = LETTER[1] - 60;
    try {
      const logo = await out.embedPng(fs.readFileSync(logoPath));
      const lw = 150, lh = (logo.height / logo.width) * lw;
      page.drawImage(logo, { x: L, y: y - lh, width: lw, height: lh });
      y -= lh + 24;
    } catch { /* no logo, carry on */ }
    page.drawText('Signature record', { x: L, y, size: 22, font: bold, color: purple });
    y -= 12;
    page.drawLine({ start: { x: L, y }, end: { x: L + W, y }, thickness: 1, color: rgb(0.85, 0.82, 0.9) });
    y -= 26;

    for (const ln of wrap(`By typing their name below, ${signer} confirmed that they have read "${doc.title}", understand it, and agree to follow it.`, font, 12, W)) {
      page.drawText(ln, { x: L, y, size: 12, font }); y -= 17;
    }
    y -= 18;
    page.drawText(safe(ack.typed_name), { x: L + 6, y, size: 26, font: script });
    y -= 10;
    page.drawLine({ start: { x: L, y }, end: { x: L + 300, y }, thickness: 0.8, color: grey });
    y -= 13;
    page.drawText('Typed signature', { x: L, y, size: 9, font, color: grey });
    y -= 34;

    const rows = [
      ['Employee', signer],
      ['Signed', when(ack.at)],
      ['Document', doc.title],
      ['Section', doc.category || 'General'],
      ['Version', String(ver.version)],
      ['File', ver.orig_name],
      ['File fingerprint (SHA-256)', sha],
      ['Signed from (IP address)', ack.ip || 'not recorded'],
    ];
    for (const [k, v] of rows) {
      const lines = wrap(v, font, 11, W - 170);
      page.drawText(safe(k), { x: L, y, size: 10, font: bold, color: grey });
      lines.forEach((ln, i) => page.drawText(ln, { x: L + 170, y: y - i * 14, size: 11, font }));
      y -= Math.max(1, lines.length) * 14 + 10;
    }
    y -= 8;
    const note = included
      ? 'The pages before this one are the document as it was when it was signed. Every page carries a "Signed by" line.'
      : 'The signed file could not be shown as pages here; it is attached inside this PDF (open the attachments panel in your PDF reader).';
    for (const ln of wrap(`${note} The original file is also attached inside this PDF, and its fingerprint above matches the file that was signed.`, font, 9.5, W)) {
      page.drawText(ln, { x: L, y, size: 9.5, font, color: grey }); y -= 13;
    }
    page.drawText(safe(`Mother Puppers HR portal - hr.motherpuppers.net - copy made ${when(Date.now())}`), { x: L, y: 40, size: 8, font, color: grey });

    await out.attach(original, safe(ver.orig_name), { description: safe(`${doc.title}, version ${ver.version} (the file that was signed)`), creationDate: new Date(ack.at) });
    return Buffer.from(await out.save());
  }

  return { build };
};
