// Rewrites a stylesheet so Safari 9 understands it: no custom properties, grid, flex gap, min(),
// inset, env(), :has() ... Everything it can't convert is dropped or handled in assets/legacy.css.
const postcss = require('postcss');

const splitTop = (s, sep) => {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (depth === 0 && (sep === ' ' ? /\s/.test(ch) : ch === sep)) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
const isDark = (n) => n.type === 'atrule' && /prefers-color-scheme:\s*dark/.test(n.params);

function varsOf(root) {
  const vars = {};
  root.walkDecls(/^--/, (d) => {
    for (let p = d.parent; p; p = p.parent) if (isDark(p)) return;
    if (/^:root$/.test(d.parent.selector || '')) vars[d.prop] = d.value.trim();
  });
  return vars;
}
function subst(v, vars) {
  for (let i = 0; i < 8 && v.includes('var('); i++) {
    v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m, n, fb) => (n in vars ? vars[n] : (fb || 'inherit').trim()));
  }
  return v;
}

// "minmax(0, 1fr) auto" -> [{fr:1},{auto}] ; "repeat(auto-fit, minmax(280px, 1fr))" -> {fit:280}
function tracks(v) {
  let m = v.match(/^repeat\(auto-fi[tl]l?,\s*minmax\((?:min\(100%,\s*)?(\d+)px\)?,\s*1fr\)\)$/);
  if (m) return { fit: Number(m[1]) };
  v = v.replace(/repeat\((\d+),\s*([^()]+|minmax\([^()]*\))\)/g, (_, n, t) => Array(Number(n)).fill(t).join(' '));
  const list = splitTop(v, ' ').map((t) => {
    let k;
    if ((k = t.match(/^minmax\([^,]+,\s*([\d.]+)fr\)$/)) || (k = t.match(/^([\d.]+)fr$/))) return { fr: Number(k[1]) };
    if ((k = t.match(/^([\d.]+)px$/))) return { px: Number(k[1]) };
    if (t === 'auto') return { auto: true };
    throw new Error(`legacy css: unknown grid track "${t}"`);
  });
  return { list };
}

function convert(css) {
  const root = postcss.parse(css);
  const vars = varsOf(root);
  root.walkAtRules((a) => { if (isDark(a)) a.remove(); });
  root.walkDecls(/^--/, (d) => { d.remove(); });

  root.walkRules((r) => {
    if (r.parent.type === 'atrule' && /keyframes/.test(r.parent.name)) return;
    const sels = r.selectors.map((s) => s
      .replace(/body:has\(#app\.hidden\)/g, 'body.app-hidden')
      .replace(/:has\(input:checked\)/g, '.has-checked'))
      .filter((s) => !/:has\(|:is\(|:where\(|:focus-visible|::backdrop|:not\([^)]*,/.test(s));
    if (!sels.length) r.remove(); else r.selectors = sels;
  });

  const gaps = [];                       // spacing rules, put first so a page's own margins win
  const spacing = (rule, selectors, decls) => {
    const n = postcss.rule({ selectors });
    for (const [prop, value] of Object.entries(decls)) n.append({ prop, value });
    let node = n;
    for (let p = rule.parent; p && p.type === 'atrule'; p = p.parent) { const w = postcss.atRule({ name: p.name, params: p.params }); w.append(node); node = w; }
    gaps.push(node);
  };
  const gridGap = {};                    // selector -> [row, col], for media rules that only change columns
  const flexDir = {};

  root.walkRules((r) => {
    const get = (p) => { let v = null; r.each((d) => { if (d.type === 'decl' && d.prop === p) v = d.value; }); return v; };
    const drop = (...ps) => r.each((d) => { if (d.type === 'decl' && ps.includes(d.prop)) d.remove(); });
    r.walkDecls((d) => {
      d.value = subst(d.value, vars)
        .replace(/env\([^()]*\)/g, '0px')
        .replace(/(\d)[dsl]v([hw])\b/g, '$1v$2')
        .replace(/calc\(([\d.]+px) \+ 0px\)/g, '$1');
      const mn = d.value.match(/^min\(\s*([\d.]+px)\s*,\s*(.+)\)$/);
      if (mn && (d.prop === 'width' || d.prop === 'height')) { d.cloneBefore({ prop: `max-${d.prop}`, value: mn[1] }); d.value = mn[2]; }
      if (d.prop === 'inset') { for (const p of ['top', 'right', 'bottom', 'left']) d.cloneBefore({ prop: p, value: d.value }); d.remove(); return; }
      if (d.prop === 'overflow-wrap' && d.value === 'anywhere') { d.prop = 'word-wrap'; d.value = 'break-word'; }
      if (d.prop === 'position' && d.value === 'sticky') d.cloneBefore({ value: '-webkit-sticky' });
      if (d.prop === 'user-select') d.cloneBefore({ prop: '-webkit-user-select' });
      // "transparent 0 5px" (two stops in one) -> "transparent 0, transparent 5px"
      if (/gradient\(/.test(d.value)) d.value = d.value.replace(/(transparent|rgba\([^)]*\)|#\w+)\s+([\d.]+(?:px)?)\s+([\d.]+px)/g, '$1 $2, $1 $3');
      if (/color-mix\(/.test(d.value)) d.remove();
    });

    const kids = (suffix) => r.selectors.map((s) => `${s} > ${suffix}`);
    const cols = get('grid-template-columns');
    const isGrid = get('display') === 'grid' || cols;
    const gapV = get('gap');
    let row = null, col = null;
    if (gapV) { const g = splitTop(gapV, ' '); row = g[0]; col = g[1] || g[0]; }

    if (isGrid) {
      const key = r.selector;
      if (gapV) gridGap[key] = [row, col];
      const [gr, gc] = gridGap[key] || ['0px', '0px'];
      const hadPlace = get('place-items') === 'center';
      drop('display', 'gap', 'grid-template-columns', 'place-items');
      r.prepend({ prop: 'display', value: '-webkit-flex' }, { prop: 'display', value: 'flex' });
      if (hadPlace) { r.append({ prop: 'align-items', value: 'center' }, { prop: 'justify-content', value: 'center' }); return; }
      if (!cols) return;
      const t = tracks(cols);
      const put = (suffix, decls) => { const n = postcss.rule({ selectors: kids(suffix) }); for (const [p, v] of Object.entries(decls)) n.append({ prop: p, value: v }); last.after(n); last = n; };
      let last = r;
      if (t.fit) {
        r.append({ prop: 'flex-wrap', value: 'wrap' });
        // Negative side margins so the outer edges still line up.
        r.append({ prop: 'margin-left', value: `calc(${gc} / -2)` }, { prop: 'margin-right', value: `calc(${gc} / -2)` });
        put('*', { flex: `1 1 ${t.fit}px`, 'margin-left': `calc(${gc} / 2)`, 'margin-right': `calc(${gc} / 2)`, 'margin-bottom': gr, 'min-width': '0' });
      } else if (t.list.every((x) => x.fr)) {
        r.append({ prop: 'flex-wrap', value: 'wrap' });
        const k = t.list.length, sum = t.list.reduce((a, x) => a + x.fr, 0), G = parseFloat(gc) * (k - 1);
        t.list.forEach((x, i) => put(k === 1 ? '*' : `*:nth-child(${k}n+${i + 1})`, {
          flex: 'none', 'min-width': '0',
          width: k === 1 ? '100%' : `calc((100% - ${G + 0.5}px) * ${(x.fr / sum).toFixed(5)})`,   // half a pixel spare: rounding must not wrap the row
          'margin-right': i < k - 1 ? gc : '0', 'margin-bottom': gr === '0' ? '0' : gr,
        }));
      } else {
        r.append({ prop: 'flex-wrap', value: 'nowrap' });
        t.list.forEach((x, i) => put(`*:nth-child(${i + 1})`, {
          flex: x.fr ? `${x.fr} 1 0%` : x.px ? `0 0 ${x.px}px` : 'none', 'min-width': '0', 'margin-right': i < t.list.length - 1 ? gc : '0',
        }));
      }
      return;
    }

    if (/^(inline-)?flex$/.test(get('display') || '')) {
      const v = get('display');
      flexDir[r.selector] = { column: /column/.test(get('flex-direction') || get('flex-flow') || ''), wrap: /^wrap/.test(get('flex-wrap') || '') };
      r.walkDecls('display', (d) => { d.cloneBefore({ value: `-webkit-${v}` }); });
    }
    if (gapV) {
      const f = flexDir[r.selector] || { wrap: /wrap/.test(get('flex-wrap') || '') || !get('display') };
      drop('gap');
      const half = (x) => (parseFloat(x) ? `calc(${x} / 2)` : '0');
      if (f.column) spacing(r, kids('* + *'), { 'margin-top': row });
      else if (f.wrap) spacing(r, kids('*'), { 'margin-right': col, 'margin-top': half(row), 'margin-bottom': half(row) });
      else spacing(r, kids('* + *'), { 'margin-left': col });
    }
  });
  root.walkDecls(/^grid-(row|column)$/, (d) => {
    if (d.prop === 'grid-column' && /1\s*\/\s*-1/.test(d.value)) { d.cloneBefore({ prop: 'width', value: '100%', important: true }); }
    d.remove();
  });
  root.prepend(gaps);
  return root.toString();
}
module.exports = { convert };
