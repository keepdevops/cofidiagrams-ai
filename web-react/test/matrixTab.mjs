// Matrix tab: matrix-safe's own UI framed in cofidiagrams. Needs the editor
// (SMOKE_URL, default :5180) and matrix-safe's UI (MATRIX_UI, default :5173).
// Run: node test/matrixTab.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const UI = (process.env.MATRIX_UI || 'http://localhost:5173').replace(/\/+$/, '');
let failed = 0;
const pass = (m) => console.log('✅ ' + m);
const fail = (m) => { failed++; console.log('❌ ' + m); };

const channel = process.env.PW_CHANNEL ?? 'chrome'; // empty in CI → bundled chromium
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
await page.goto(URL);
await page.evaluate(() => localStorage.removeItem('plantuml-editor.matrixUi'));
await page.reload();

await page.getByRole('button', { name: 'Matrix', exact: true }).click();
const frame = page.locator('iframe.matrix-frame');
try {
  await frame.waitFor({ timeout: 10000 });
  const src = await frame.getAttribute('src');
  if (!src?.startsWith(UI)) fail(`A: frame src ${src}, want ${UI}`);
  else pass('A: Matrix tab frames matrix-safe at ' + UI);
} catch { fail('A: no matrix-safe frame'); }

try {
  const inner = page.frameLocator('iframe.matrix-frame');
  await inner.getByRole('button', { name: /Run all/ }).waitFor({ timeout: 15000 });
  pass('B: the multi-prompt window loads inside the tab');
} catch { fail('B: matrix-safe UI did not load inside the frame'); }

// Survives a trip to another tab (a running queue must not be killed).
await page.evaluate(() => { document.querySelector('iframe.matrix-frame').dataset.mark = 'same'; });
await page.getByRole('button', { name: 'Editor', exact: true }).click();
const hidden = await frame.isHidden();
await page.getByRole('button', { name: 'Matrix', exact: true }).click();
const mark = await frame.getAttribute('data-mark');
if (!hidden) fail('C: frame still visible on the Editor tab');
else if (mark !== 'same') fail('C: frame was reloaded after a tab trip');
else pass('C: the frame stays alive across tab switches');

// A malformed address (no http://) is a typo, not an outage: say so by the
// field and keep the working frame — a running prompt queue must survive it.
{
  const field = page.getByLabel('matrix-safe UI address');
  await page.evaluate(() => { document.querySelector('iframe.matrix-frame').dataset.mark = 'kept'; });
  await field.fill('localhost:5173');
  await field.press('Enter');
  await page.waitForTimeout(500);
  const hint = await page.locator('.matrix-addr-error').innerText().catch(() => '');
  const kept = await page.locator('iframe.matrix-frame').getAttribute('data-mark').catch(() => null);
  if (kept !== 'kept') fail('F: a typo in the address removed the running matrix-safe frame');
  else if (!/http:\/\//.test(hint)) fail(`F: no format hint by the address field (got "${hint}")`);
  else if (await page.locator('.matrix-error').count()) fail('F: a typo was reported as matrix-safe being unreachable');
  else if (await page.evaluate(() => localStorage.getItem('plantuml-editor.matrixUi')) === 'localhost:5173') fail('F: the bad address was saved');
  else pass('F: a malformed address is flagged by the field; the frame keeps running');
  await field.fill(UI);
  await field.press('Enter');
  await page.waitForTimeout(300);
  if (await page.locator('.matrix-addr-error').count()) fail('F: the hint stayed after the address was fixed');
  if (await page.locator('iframe.matrix-frame').getAttribute('data-mark').catch(() => null) !== 'kept') {
    fail('F: correcting the typo back to the same address reloaded the frame');
  }
}

// Unreachable address: loud message with the start command, no blank frame.
const field = page.getByLabel('matrix-safe UI address');
await field.fill('http://localhost:59999');
await field.press('Enter');
try {
  await page.locator('.matrix-error').waitFor({ timeout: 10000 });
  const msg = await page.locator('.matrix-error').innerText();
  if (!/59999/.test(msg) || !/matrix-2-launch/.test(msg)) fail(`D: message lacks address or start command: ${msg}`);
  else if (await frame.count()) fail('D: blank frame still shown');
  else pass('D: unreachable matrix-safe gives the address and the start command');
} catch { fail('D: no error shown for an unreachable address'); }

await field.fill(UI);
await field.press('Enter');
await frame.waitFor({ timeout: 10000 }).then(() => pass('E: fixing the address brings the frame back'), () => fail('E: frame did not come back'));
if (await page.evaluate(() => localStorage.getItem('plantuml-editor.matrixUi')) !== UI) fail('E: address not saved');

await browser.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
