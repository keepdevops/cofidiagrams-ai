// src/lib is split by what the code does:
//   compute/ — pure transformations (convert, parse, layout, Lean, language detection)
//   data/    — talks to the outside world (bridge, files, storage, printer) or is fixed content
//   ui/      — editor-facing pieces (CodeMirror language modes and highlighting)
// Compute must never import data or ui, so it stays testable without a browser or server.
// Run: node test/libLayers.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const LIB = new URL('../src/lib/', import.meta.url).pathname;
let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const jsIn = (dir) => fs.readdirSync(path.join(LIB, dir)).filter((f) => f.endsWith('.js'));

await check('lib holds only the compute/, data/ and ui/ folders', () => {
  assert.deepEqual(fs.readdirSync(LIB).sort(), ['compute', 'data', 'ui']);
});

await check('every compute module is free of data and ui imports', () => {
  const bad = [];
  for (const f of jsIn('compute')) {
    const src = fs.readFileSync(path.join(LIB, 'compute', f), 'utf8');
    for (const m of src.matchAll(/(?:from\s+|import\()\s*['"]([^'"]+)['"]/g)) {
      if (/(^|\/)(data|ui)\//.test(m[1]) || /\b(codeLang|leanLang|plantumlLang)\.js$/.test(m[1])) bad.push(`${f} → ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

await check('compute modules load in plain Node (no browser needed)', async () => {
  for (const f of jsIn('compute')) await import(path.join(LIB, 'compute', f));
});

await check('the CodeMirror modes live in ui/', () => {
  assert.deepEqual(jsIn('ui').sort(), ['codeLang.js', 'leanLang.js', 'plantumlLang.js']);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
