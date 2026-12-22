const test = require('node:test'), a = require('node:assert'), split = require('../public/tips.js');
test('the numbers in the spreadsheet', () => {
  const c = split(2000, 0, [1, 0, 11, 2, 3, 10, 13, 0]);   // Cash sheet: $20, 40 walks
  a.deepEqual(c.each, [50, 0, 550, 100, 150, 500, 650, 0]); a.equal(c.walks, 40); a.equal(c.house, 0);
  const d = split(880, 3, []); a.equal(d.fee, 27); a.equal(d.net, 853);   // Credit-Debit sheet, H1:H3
});
test('card charge rounds up, but an exact cent stays', () => { a.equal(split(10000, 4, [1]).fee, 400); a.equal(split(10001, 4, [1]).fee, 401); a.equal(split(2500, 2.9, [1]).fee, 73); });
test('nobody walked: nobody is paid', () => { const r = split(1000, 4, [0, 0]); a.deepEqual(r.each, [0, 0]); a.equal(r.house, 1000); });
test('always adds up, and matches the Excel formulas', () => {
  let n = 0; const rnd = (m) => { n = (n * 1103515245 + 12345) % 2147483648; return n % m; };
  for (let i = 0; i < 20000; i++) {
    const t = rnd(50000), w = Array.from({ length: 7 }, () => rnd(25)), r = split(t, 4, w), W = w.reduce((x, y) => x + y, 0);
    a.equal(r.paid + r.house, t);
    const B2 = Math.ceil(Number((t / 100 * 0.04 * 100).toPrecision(12))) / 100, B3 = t / 100 - B2;
    a.equal(r.fee, Math.round(B2 * 100));
    w.forEach((x, k) => a.equal(r.each[k], W ? Math.round(Number((B3 / W * x * 100).toPrecision(12))) : 0));
  }
});
