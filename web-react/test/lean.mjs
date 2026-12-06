// Fix / Convert → "State → Lean 4": UI wiring, warnings, errors, Save .lean.
//   Stubbed /api/convert by default (CI has no bridge):
//     SMOKE_URL=http://localhost:5180/ node test/lean.mjs
//   Also against the real bridge (Docker stack on :8088):
//     LEAN_LIVE=1 SMOKE_URL=http://localhost:8088/ node test/lean.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const LIVE = process.env.LEAN_LIVE === '1';
const channel = process.env.PW_CHANNEL ?? 'chrome'; // empty in CI → bundled chromium
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? console.log('✅ ' + m) : fail(m));

const ESP32 = `@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Broadcasting --> Connecting : wifiLost
Broadcasting --> Restarting : streamInterrupted
Restarting --> Broadcasting : streamRestarted
@enduml`;
const DEAD_END = '@startuml\n[*] --> A\nA --> B : go\n@enduml';
const NESTED = '@startuml\n[*] --> A\nstate A {\n[*] --> B\n}\n@enduml';
const SEQUENCE = '@startuml\nAlice -> Bob : hi\n@enduml';

const LEAN_STUB = '/-!\n# ESP32 camera\n-/\nnamespace ESP32Camera\ntheorem recovers : True := trivial\nend ESP32Camera\n';

async function openPanel(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.click('.seg button:has-text("Fix / Convert")');
  await page.waitForSelector('.convert-bar');
  await page.selectOption('.convert-bar label:has-text("Mode") select', 'lean');
  return page;
}

async function setSource(page, text) {
  await page.locator('.convert-col:has(.convert-col-head:has-text("Source")) .cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
  await page.waitForTimeout(150);
}

async function convert(page, text) {
  await setSource(page, text);
  await page.click('.convert-bar button:has-text("Convert to Lean")');
  await page.waitForFunction(() => !document.querySelector('.convert-bar button[disabled]'), null, { timeout: 15000 })
    .catch((err) => console.error('convert never finished:', err.message));
  await page.waitForTimeout(200);
  return {
    status: (await page.locator('.convert .statusbar').innerText()).trim(),
    kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
    out: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content').innerText(),
    head: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .convert-col-head').innerText(),
    warnings: await page.locator('.lean-warnings .agent-log-row').allInnerTexts(),
  };
}

async function scenarios(label, ctx) {
  console.log(`\n--- ${label} ---`);
  const page = await openPanel(ctx);
  let calls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/convert')) calls += 1; });

  const ok = await convert(page, ESP32);
  check(ok.out.includes('namespace ESP32Camera') && ok.out.includes('theorem recovers'), 'Lean source in the output pane');
  check(ok.kind === 'ok' && /Lean 4/.test(ok.status), `status: ${ok.status}`);
  check(ok.head.includes('Output (Lean 4)') && ok.head.includes('Save .lean') && !ok.head.includes('Open in editor'),
    'output header offers Save .lean instead of Open in editor');
  check(ok.warnings.length === 0, 'no warnings for the ESP32 machine');

  await page.click('.convert-col-head button:has-text("Save .lean")');
  await page.waitForFunction(() => (window.__saved || []).length > 0, null, { timeout: 5000 })
    .catch((err) => console.error('save never happened:', err.message));
  const saved = await page.evaluate(() => window.__saved);
  check(saved?.[0]?.name === 'esp32-camera.lean', `saved as ${saved?.[0]?.name}`);
  check(saved?.[0]?.text?.includes('namespace ESP32Camera'), 'saved file holds the Lean source');

  const dead = await convert(page, DEAD_END);
  check(dead.kind === 'warn' && dead.warnings.some((w) => w.includes('no_dead_ends')), `dead end warned: ${dead.warnings.join(' | ')}`);

  const nested = await convert(page, NESTED);
  check(nested.kind === 'error' && /line 3/.test(nested.status) && /composite/.test(nested.status), `nested state rejected: ${nested.status}`);
  check(!nested.head.includes('Save .lean'), 'no Save .lean after a failed export');

  const before = calls;
  const seq = await convert(page, SEQUENCE);
  check(seq.kind === 'warn' && /state diagram/.test(seq.status) && calls === before, `non-state diagram refused locally: ${seq.status}`);
  await page.close();
}

const initSave = () => {
  window.__saved = [];
  window.showSaveFilePicker = async (opts) => ({
    name: opts.suggestedName,
    createWritable: async () => ({
      write: async (blob) => window.__saved.push({ name: opts.suggestedName, text: await blob.text() }),
      close: async () => {},
    }),
  });
};

// --- Stubbed bridge ---------------------------------------------------------
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(initSave);
  await ctx.route('**/api/convert', async (route) => {
    const { text, target } = route.request().postDataJSON();
    if (target !== 'lean4') return route.fulfill({ status: 400, json: { error: 'stub: expected lean4' } });
    if (text.includes('state A {')) {
      return route.fulfill({ json: { ok: false, diagram: '', note: "Can't export to Lean: line 3: composite (nested) states aren't supported",
        error: "line 3: composite (nested) states aren't supported in the Lean export", attempts: [], warnings: [], target } });
    }
    const dead = text.includes('A --> B : go');
    return route.fulfill({ json: {
      ok: true, diagram: LEAN_STUB, note: 'Converted to Lean 4: 3 theorem(s) to check.', error: null, attempts: [],
      warnings: dead ? ['no_dead_ends: no way out of: B'] : [], target } });
  });
  await scenarios('stubbed bridge', ctx);
  await ctx.close();
}

// --- Real bridge --------------------------------------------------------------
if (LIVE) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(initSave);
  await scenarios(`live bridge at ${URL}`, ctx);
  await ctx.close();
} else {
  console.log('\nNOTE: live-bridge part NOT run (set LEAN_LIVE=1 with the Docker stack up to run it).');
}

await browser.close();
if (!process.exitCode) console.log('\n✅ State → Lean 4 export verified in the UI');
