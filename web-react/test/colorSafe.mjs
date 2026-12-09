// Red-green color blindness: the ok / warn / error colors must stay apart when
// simulated (Machado 2009, full severity), stay readable on their panel, and not
// be a green or a red. Run: node test/colorSafe.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const block = (selector) => css.slice(css.indexOf(`${selector} {`), css.indexOf('\n}', css.indexOf(`${selector} {`)));
const tokens = (selector) => Object.fromEntries([...block(selector).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (hex) => rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const SIMULATE = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const lab = ([r, g, b]) => {
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const seen = (hex, kind) => lab(SIMULATE[kind].map((row) => Math.min(1, Math.max(0, row.reduce((s, k, i) => s + k * linear(hex)[i], 0)))));
const distance = (a, b, kind) => Math.hypot(...seen(a, kind).map((v, i) => v - seen(b, kind)[i]));
const luminance = (hex) => linear(hex).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const hue = (hex) => {
  const [r, g, b] = rgb(hex);
  const d = Math.max(r, g, b) - Math.min(r, g, b);
  const max = Math.max(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

for (const selector of [':root', ':root.theme-light']) {
  const t = tokens(selector);
  const status = ['--color-ok', '--color-warn', '--color-error'];
  for (const name of status) {
    const h = hue(t[name]);
    assert.ok(!(h > 70 && h < 170), `${selector} ${name} ${t[name]} is a green`);
    assert.ok(!(h > 330 || h < 12), `${selector} ${name} ${t[name]} is a red`);
    assert.ok(contrast(t[name], t['--color-panel']) >= 4.5, `${selector} ${name} contrast ${contrast(t[name], t['--color-panel']).toFixed(1)}`);
  }
  for (const kind of Object.keys(SIMULATE)) {
    const d = distance(t['--color-ok'], t['--color-error'], kind);
    assert.ok(d >= 40, `${selector} ok vs error too close under ${kind}: ${d.toFixed(0)}`);
  }
  for (const name of ['--cm-string', '--cm-macro']) {
    const h = hue(t[name]);
    assert.ok(!(h > 70 && h < 170) && !(h > 330 || h < 12), `${selector} ${name} ${t[name]} is a green or red`);
  }
}
{
  const t = tokens(':root');
  for (const name of ['--color-card-source', '--color-card-error']) {
    assert.ok(contrast(t[name], '#000000') >= 4.5, `${name} is unreadable on the black error box`);
  }
  for (const kind of Object.keys(SIMULATE)) {
    assert.ok(distance(t['--color-card-source'], t['--color-card-error'], kind) >= 40, `error box colors too close under ${kind}`);
  }
}
// Emoji marks carry their own green and red and ignore the theme: the app writes
// the plain ✓ ✕ ▲ characters, which take the safe colors above.
const src = new URL('../src/', import.meta.url);
const painted = readdirSync(src, { recursive: true })
  .filter((f) => /\.(js|jsx|css)$/.test(f))
  .flatMap((f) => readFileSync(new URL(f, src), 'utf8').split('\n')
    .map((line, i) => (/[\u2705\u274c\u2714\u2716\u{1f7e2}\u{1f534}]/u.test(line) ? `${f}:${i + 1}` : null))
    .filter(Boolean));
assert.deepEqual(painted, [], 'red / green emoji in the app');
console.log('✅ status colors are safe for red-green color blindness');
