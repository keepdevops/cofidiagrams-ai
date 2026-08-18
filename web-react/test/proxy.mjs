// Vite must proxy same-origin /plantuml or the preview <img> loads index.html
// and console-errors `preview image failed: /plantuml/svg/…`.
import assert from 'node:assert/strict';
import { plantumlProxy } from '../vite.proxy.js';

const pub = plantumlProxy({});
assert.equal(pub.target, 'https://www.plantuml.com');
assert.equal(pub.changeOrigin, true);
assert.equal(pub.rewrite, undefined, 'plantuml.com keeps the /plantuml prefix');

const local = plantumlProxy({ PLANTUML_PROXY: 'http://127.0.0.1:8079' });
assert.equal(local.target, 'http://127.0.0.1:8079');
assert.equal(local.changeOrigin, true);
assert.equal(typeof local.rewrite, 'function');
assert.equal(local.rewrite('/plantuml/svg/abc'), '/svg/abc');
assert.equal(local.rewrite('/plantuml/png/abc'), '/png/abc');

console.log('✅ plantuml proxy: public plantuml.com by default, strip prefix for local renderer');
