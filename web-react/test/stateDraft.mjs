// Fix / Convert → "Activity → State (AI)": draft, review notes, Export to Lean →,
// local refusal of non-activity input, and a loud failure when the model's draft
// is not accepted.
//   Stubbed /api/convert by default (CI has no model):
//     SMOKE_URL=http://localhost:5180/ node test/stateDraft.mjs
//   Also against the real bridge + model (stack on :8088, matrix-safe running):
//     LEAN_LIVE=1 SMOKE_URL=http://localhost:8088/ node test/stateDraft.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const LIVE = process.env.LEAN_LIVE === '1';
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? console.log('✅ ' + m) : fail(m));

// The user's ESP32 flowchart, `:Loop {` braces and all (the bridge repairs them).
const FLOWCHART = `@startuml
start
:ESP32Cam powers on;
:Connect to 2.4GHz WiFi;
:Broadcasting starts;
:Loop {
:Check WiFi connection;
if (connection lost?) then (yes)
:Reconnect to WiFi;
endif
}
@enduml`;
const DRAFT = `@startuml
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Broadcasting --> Connecting : wifiLost
@enduml`;
const LEAN_STUB = 'namespace StateMachine\ntheorem recovers : True := trivial\nend StateMachine\n';

const pane = (page, head) => page.locator(`.convert-col:has(.convert-col-head:has-text("${head}"))`);
const status = async (page) => ({
  text: (await page.locator('.convert .statusbar').innerText()).trim(),
  kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
});

async function setSource(page, text) {
  await pane(page, 'Source').locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
  await page.waitForTimeout(150);
}

async function draftFrom(page, text) {
  await setSource(page, text);
  await page.selectOption('.convert-bar label:has-text("Mode") select', 'state');
  await page.click('.convert-bar button:has-text("Draft state diagram")');
  await page.waitForFunction(() => !/Drafting/.test(document.querySelector('.convert .statusbar')?.textContent || ''),
    null, { timeout: 300000 }).catch((err) => console.error('draft never finished:', err.message));
  await page.waitForTimeout(200);
}

async function scenarios(label, ctx, { stub }) {
  console.log(`\n--- ${label} ---`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  let calls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/convert')) calls += 1; });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.click('.seg button:has-text("Fix / Convert")');
  await page.waitForSelector('.convert-bar');

  await draftFrom(page, FLOWCHART);
  const out = await pane(page, 'Output').locator('.cm-content').innerText();
  const notes = await page.locator('.lean-results .agent-log-row').allInnerTexts();
  const s = await status(page);
  check(/\[\*\] -->/.test(out), 'output holds a state diagram');
  check(s.kind === 'warn' && /review it/.test(s.text), `status asks for review: ${s.text}`);
  check(notes.some((n) => /Made by the model/.test(n)), 'review notes say it is model-made');
  const head = await pane(page, 'Output').locator('.convert-col-head').innerText();
  check(head.includes('Export to Lean'), 'output offers Export to Lean →');

  await pane(page, 'Output').locator('button:has-text("Export to Lean")').click();
  await page.waitForFunction(() => /Output \(Lean 4\)/.test(document.querySelector('.convert-cols')?.textContent || ''),
    null, { timeout: 30000 }).catch((err) => console.error('Lean export never showed:', err.message));
  const src = await pane(page, 'Source').locator('.cm-content').innerText();
  const after = await status(page);
  check(src.includes(':ESP32Cam powers on;') && src.includes('[*] -->'), 'flowchart kept, state diagram added after it');
  check(/State diagram added/.test(after.text) && after.kind !== 'error', `exported to Lean: ${after.text}`);
  check(await page.locator('.convert-bar label:has-text("Mode") select').inputValue() === 'lean', 'mode switched to State → Lean 4');
  await page.click('.convert-bar button:has-text("Convert to Lean")');
  await page.waitForFunction(() => !document.querySelector('.convert-bar button[disabled]'), null, { timeout: 30000 })
    .catch((err) => console.error('re-export never finished:', err.message));
  const again = await status(page);
  check(/Converted to Lean 4/.test(again.text), `the new state diagram is the selected block: ${again.text}`);

  const before = calls;
  await setSource(page, '@startuml\nAlice -> Bob : hi\n@enduml');
  await page.selectOption('.convert-bar label:has-text("Mode") select', 'state');
  await page.click('.convert-bar button:has-text("Draft state diagram")');
  const seq = await status(page);
  check(seq.kind === 'warn' && /activity diagram/.test(seq.text) && calls === before, `sequence refused locally: ${seq.text}`);

  if (stub) {
    stub.reject = true;
    await draftFrom(page, FLOWCHART);
    const bad = await status(page);
    const badHead = await pane(page, 'Output').locator('.convert-col-head').innerText();
    check(bad.kind === 'error' && /not accepted/.test(bad.text), `rejected draft is a loud error: ${bad.text}`);
    check(!badHead.includes('Export to Lean'), 'no Export to Lean for a rejected draft');
    stub.reject = false;
  }
  await page.close();
}

{
  const ctx = await browser.newContext();
  const stub = { reject: false };
  await ctx.route('**/api/convert', async (route) => {
    const { text, target } = route.request().postDataJSON();
    if (target === 'lean4') {
      return route.fulfill({ json: { ok: true, diagram: LEAN_STUB, note: 'Converted to Lean 4: 1 theorem(s) to check.',
        error: null, attempts: [], warnings: [], fixes: [], target } });
    }
    if (target !== 'state' || !text.includes(':ESP32Cam powers on;')) {
      return route.fulfill({ status: 400, json: { error: `stub: unexpected ${target}` } });
    }
    if (stub.reject) {
      return route.fulfill({ json: { ok: false, diagram: '@startuml\nstate X {\n}\n@enduml', target, warnings: [], fixes: [],
        note: "The model's state diagram was still not accepted after 3 attempt(s); showing the closest one.",
        error: 'line 2: composite (nested) states aren\'t supported', attempts: [] } });
    }
    return route.fulfill({ json: { ok: true, diagram: DRAFT, target, error: null, attempts: [], fixes: [],
      note: 'Drafted a state diagram from the flowchart (1 model call(s)); review it.',
      warnings: ['Made by the model from your flowchart: check every state and arrow …'] } });
  });
  await scenarios('stubbed bridge', ctx, { stub });
  await ctx.close();
}

if (LIVE) {
  const ctx = await browser.newContext();
  await scenarios(`live bridge + model at ${URL}`, ctx, {});
  await ctx.close();
} else {
  console.log('\nNOTE: live part NOT run (set LEAN_LIVE=1 with the stack and matrix-safe up).');
}

await browser.close();
if (!process.exitCode) console.log('\n✅ Activity → State verified in the UI');
