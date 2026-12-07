// References inside an opened web page: which stay in its folder, which point
// outside, and how CSS url()/@import are rewritten. Pure, no browser.
// Run: node test/assetPaths.mjs
import assert from 'node:assert/strict';
import { classifyRef, resolveRef, rewriteCss } from '../src/lib/compute/assetPaths.js';

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};

await check('references are sorted into local, external, data and none', () => {
  assert.deepEqual(
    ['css/a.css', '/img/a.png', 'https://x.test/a.png', '//x.test/a.png', 'mailto:a@b.test', 'data:image/png;base64,AA', '#top', '  ', 'file:///etc/hosts'].map(classifyRef),
    ['local', 'local', 'external', 'external', 'external', 'data', 'none', 'none', 'external'],
  );
});

await check('a reference resolves against the file that names it', () => {
  assert.equal(resolveRef('../img/a%20b.png?v=2#x', 'css/site.css'), 'img/a b.png');
  assert.equal(resolveRef('./c.css', 'css/site.css'), 'css/c.css');
  assert.equal(resolveRef('/img/a.png', 'site/css/a.css', 'site'), 'site/img/a.png');
  assert.equal(resolveRef('../../secret', 'css/site.css'), null);
});

const files = {
  'css/base.css': '@import "more.css";\nbody { background: url(../img/bg.png) }',
  'css/more.css': '@import "base.css";\np { color: red }',
};
const used = () => {
  const seen = { external: [], missing: [] };
  return {
    seen,
    text: async (p) => files[p] ?? null,
    dataUrl: async (p) => (p === 'img/bg.png' ? 'data:image/png;base64,Qkc=' : null),
    note: (kind, ref) => seen[kind].push(ref),
  };
};

await check('@import is inlined relative to its own file, and a loop ends', async () => {
  const io = used();
  const out = await rewriteCss('@import url(css/base.css);', 'index.html', io);
  assert.match(out, /url\("data:image\/png;base64,Qkc="\)/);
  assert.match(out, /p \{ color: red \}/);
  assert.doesNotMatch(out, /@import/);
});

await check('outside and missing files are dropped and reported', async () => {
  const io = used();
  const out = await rewriteCss('@import "https://x.test/f.css";\na { b: url("https://x.test/i.png"); c: url(nope.png); d: url(#grad) }', 'index.html', io);
  assert.doesNotMatch(out, /x\.test|nope|@import/);
  assert.match(out, /url\(#grad\)/);
  assert.deepEqual(io.seen, { external: ['https://x.test/f.css', 'https://x.test/i.png'], missing: ['nope.png'] });
});

await check('comments and quoted text are left alone', async () => {
  const io = used();
  const css = '/* url(https://x.test/c.png) */ a::after { content: "url(nope.png)" }';
  assert.equal(await rewriteCss(css, 'index.html', io), css);
  assert.deepEqual(io.seen, { external: [], missing: [] });
});

await check('data: URLs in CSS are left exactly as written', async () => {
  const io = used();
  const css = `a { b: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"/>'); c: url(data:,x) }`;
  assert.equal(await rewriteCss(css, 'index.html', io), css);
  assert.deepEqual(io.seen, { external: [], missing: [] });
});

await check('a media condition on @import is kept', async () => {
  const out = await rewriteCss('@import "css/more.css" print;', 'index.html', used());
  assert.match(out, /^@media print \{/);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
