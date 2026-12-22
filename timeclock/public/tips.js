// Tip calculator maths, from Tammie and Darrell's "Tip Calculator.xlsx" (2026-12-22). Used by the page
// and by the server. Whole cents throughout.
//   card charge    = tip total x charge %, rounded UP to the cent (ROUNDUP)
//   each person    = (tip total - charge) / all times walked x their times walked, rounded to the cent
//   Mother Puppers = tip total - everyone's tips (the charge, give or take rounding pennies)
(function (root) {
  'use strict';
  function split(cents, pct, walks) {
    var fee = Math.ceil(Math.round(cents * pct * 1000) / 100000), net = cents - fee, all = 0, paid = 0;
    walks.forEach(function (w) { all += w; });
    var each = walks.map(function (w) { var c = all ? Math.floor(net * w / all + 0.5 + 1e-9) : 0; paid += c; return c; });
    return { fee: fee, net: net, walks: all, each: each, paid: paid, house: cents - paid };
  }
  if (typeof module === 'object' && module.exports) module.exports = split; else root.TCsplit = split;
})(this);
