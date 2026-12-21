// Page / script conversion for old iPads. Works from the live files in each site's public folder,
// so there is nothing to rebuild: edit the normal page and old iPads get the change too.
const babel = require('@babel/core');
const { convert: convertCss } = require('./css');

function js(code, name) {
  const out = babel.transformSync(code, {
    filename: name, babelrc: false, configFile: false, compact: true, comments: false, sourceType: 'script',
    presets: [[require.resolve('@babel/preset-env'), { targets: { ios: '9' }, forceAllTransforms: true, modules: false }]],
  }).code;
  // Inline styles written by scripts: "inset:0" is unknown to Safari 9.
  return out.replace(/\binset:\s*0\b/g, 'top:0;right:0;bottom:0;left:0');
}

function html(src, name) {
  let n = 0;
  const out = src
    .replace(/<style>([\s\S]*?)<\/style>/g, (_, c) => `<style>${convertCss(c)}</style>`)
    .replace(/<script>([\s\S]*?)<\/script>/g, (_, c) => `<script>${js(c, `${name}-inline${++n}.js`).replace(/<\/script/gi, '<\\/script')}</script>`);
  return out
    .replace('<html lang="en">', '<html lang="en" class="legacy">')
    .replace(/<head>/, '<head>\n<script src="/__legacy/polyfills.js"></script>\n<link rel="stylesheet" href="/__legacy/dialog.css">')
    .replace('</head>', '<link rel="stylesheet" href="/__legacy/legacy.css">\n</head>');
}

module.exports = { js, html, css: convertCss };
