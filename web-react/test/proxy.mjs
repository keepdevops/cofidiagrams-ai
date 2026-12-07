// Vite must proxy same-origin /plantuml or the preview <img> loads index.html
// and console-errors `preview image failed: /plantuml/svg/…`. The default must
// be local: preview URLs carry the whole diagram.
import assert from 'node:assert/strict';
import { plantumlProxy } from '../vite.proxy.js';

const def = plantumlProxy({});
assert.equal(def.target, 'http://127.0.0.1:8079', 'default renderer is loopback, never public');
assert.equal(def.changeOrigin, true);
assert.equal(def.rewrite('/plantuml/svg/abc'), '/svg/abc');
assert.equal(def.rewrite('/plantuml/png/abc'), '/png/abc');

const custom = plantumlProxy({ PLANTUML_PROXY: 'http://127.0.0.1:8078' });
assert.equal(custom.target, 'http://127.0.0.1:8078');

console.log('✅ plantuml proxy: local renderer by default, prefix stripped');
