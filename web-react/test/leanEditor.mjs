// Editor → Lean: the Editor bar's "Lean ✦" button and File ▸ Save As ▸ Lean.
//   Stubbed /api/convert by default (run against the Vite dev server so React
//   StrictMode is on: the hand-over must still call the bridge only once):
//     SMOKE_URL=http://localhost:5180/ node test/leanEditor.mjs
//   Also against the real bridge + model + Lean (stack on :8088):
//     LEAN_LIVE=1 SMOKE_URL=http://localhost:8088/ node test/leanEditor.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const LIVE = process.env.LEAN_LIVE === '1';
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? console.log('✅ ' + m) : fail(m));

const STATE = `@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Broadcasting --> Connecting : wifiLost
@enduml`;
const FLOWCHART = `@startuml
start
:ESP32Cam powers on;
:Connect to 2.4GHz WiFi;
repeat
:Check WiFi connection;
if (connection lost?) then (yes)
:Reconnect to WiFi;
endif
repeat while (on?)
@enduml`;
const SEQUENCE = '@startuml\nAlice -> Bob : hi\n@enduml';
const DRAFT = "@startuml\n' lean-goal: Connecting\n[*] --> Off\nOff --> Connecting : powerOn\nConnecting --> Connecting : retry\n@enduml";
const leanStub = (title) => `/-!\n# ${title}\n-/\nnamespace Stub\ntheorem recovers : True := trivial\nend Stub\n`;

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

async function setEditor(page, text) {  // returns once the preview has settled
  await page.click('.seg button:has-text("Editor")');
  await page.locator('.editor-pane .cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
  await page.waitForTimeout(1500);
}

const convertStatus = async (page) => ({
  text: (await page.locator('.convert .statusbar').innerText()).trim(),
  kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
});

async function leanButton(page, text) {
  await setEditor(page, text);
  await page.click('.editor-bar button:has-text("Lean ✦")');
  await page.waitForSelector('.convert-bar');
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !/Drafting|Converting/.test(document.querySelector('.convert .statusbar')?.textContent || ''),
    null, { timeout: 300000 }).catch((err) => console.error('Lean never finished:', err.message));
  await page.waitForTimeout(300);
  return {
    status: await convertStatus(page),
    head: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .convert-col-head').innerText(),
    out: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content').innerText(),
    src: await page.locator('.convert-col:has(.convert-col-head:has-text("Source")) .cm-content').innerText(),
  };
}

async function saveAsLean(page, name) {
  await page.click('button:has-text("File ▾")');
  await page.fill('.menu-saveas-name', name);
  await page.selectOption('.menu-saveas select', 'lean');
  await page.click('.menu-saveas button:has-text("Save As")');
  await page.waitForFunction(() => /Lean|\.lean/.test(document.querySelector('.editor-status')?.textContent || ''), null, { timeout: 30000 })
    .catch((err) => console.error('save never reported:', err.message));
  await page.waitForTimeout(500);
  return {
    status: (await page.locator('.editor-status').innerText()).trim(),
    kind: await page.locator('.editor-status').getAttribute('data-kind'),
    saved: await page.evaluate(() => window.__saved),
    filename: (await page.locator('.filename').innerText()).trim(),
  };
}

async function scenarios(label, ctx, counts) {
  console.log(`\n--- ${label} ---`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });

  let before = { ...counts };
  const st = await leanButton(page, STATE);
  check(st.head.includes('Output (Lean 4)') && /namespace \w+/.test(st.out), 'state diagram → Lean code in Fix / Convert');
  check(st.src.includes('Off --> Connecting'), 'the diagram is in the Source pane');
  check(st.status.kind !== 'error' && /Lean 4/.test(st.status.text), `status: ${st.status.text}`);
  if (counts.lean4 !== undefined) check(counts.lean4 - before.lean4 === 1 && counts.state === before.state, 'one Lean call, no model call');

  before = { ...counts };
  const fc = await leanButton(page, FLOWCHART);
  check(fc.head.includes('Output (Lean 4)') && /namespace \w+/.test(fc.out), 'flowchart → drafted state diagram → Lean code');
  check(fc.src.includes(':Connect to 2.4GHz WiFi;') && fc.src.includes('[*] -->'), 'flowchart kept, draft added after it');
  check((await page.locator('.lean-results .agent-log-row').allInnerTexts()).some((n) => /Made by the model/.test(n)),
    'review notes shown');
  if (counts.state !== undefined) check(counts.state - before.state === 1, `exactly one model call (StrictMode-safe): ${counts.state - before.state}`);

  const seq = await leanButton(page, SEQUENCE);
  check(seq.status.kind === 'warn' && /sequence/.test(seq.status.text), `sequence diagram refused: ${seq.status.text}`);

  await setEditor(page, STATE);
  const nameBefore = (await page.locator('.filename').innerText()).trim();
  const saved = await saveAsLean(page, 'esp32');
  const file = saved.saved?.[saved.saved.length - 1];
  check(file?.name === 'esp32.lean' && /namespace \w+/.test(file.text), `Save As ▸ Lean wrote ${file?.name}`);
  check(/not saved; use Save/.test(saved.status) && saved.kind !== 'error', `status explains it is an export: ${saved.status}`);
  check(saved.filename === nameBefore, `document name unchanged (${saved.filename})`);
  await page.click('button:has-text("File ▾")');
  check(await page.locator('.menu-saveas select').inputValue() !== 'lean', 'Lean never becomes the ⌘S format');
  await page.keyboard.press('Escape');

  await setEditor(page, FLOWCHART);
  const refused = await saveAsLean(page, 'flow');
  check(refused.kind === 'error' && /Lean ✦/.test(refused.status), `flowchart Save As Lean gives directions: ${refused.status}`);
  // A Mermaid title block (front matter) is still a diagram.
  const titled = await leanButton(page, '---\ntitle: ESP32 camera\n---\nstateDiagram-v2\n  [*] --> Off\n  Off --> Up : powerOn\n  Up --> Off : crash');
  check(titled.head.includes('Output (Lean 4)') && /namespace \w+/.test(titled.out), `Mermaid with a title block → Lean: ${titled.status.text}`);

  // Fix / Convert keeps its work across a trip to another tab.
  const lean0 = titled.out;
  await page.click('.seg button:has-text("Editor")');
  await page.click('.seg button:has-text("Fix / Convert")');
  await page.waitForTimeout(300);
  const after = await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content').innerText();
  const head = await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .convert-col-head').innerText();
  check(after === lean0 && head.includes('Output (Lean 4)'), 'Lean output survives switching tabs');
  await page.close();
}

{
  const ctx = await browser.newContext();
  await ctx.addInitScript(initSave);
  const counts = { lean4: 0, state: 0 };
  await ctx.route('**/api/convert', async (route) => {
    const { text, target } = route.request().postDataJSON();
    counts[target] = (counts[target] || 0) + 1;
    if (target === 'state') {
      return route.fulfill({ json: { ok: true, diagram: DRAFT, target, error: null, attempts: [], fixes: [],
        note: 'Drafted a state diagram from the flowchart (1 model call(s)); review it.', warnings: ['Made by the model …'] } });
    }
    return route.fulfill({ json: { ok: true, diagram: leanStub(text.includes('ESP32') ? 'ESP32 camera' : 'Draft'),
      note: 'Converted to Lean 4: 1 theorem(s) to check.', error: null, attempts: [], warnings: [], fixes: [], target } });
  });
  await scenarios('stubbed bridge', ctx, counts);
  await ctx.close();
}

if (LIVE) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(initSave);
  await scenarios(`live bridge at ${URL}`, ctx, {});
  await ctx.close();
} else {
  console.log('\nNOTE: live part NOT run (set LEAN_LIVE=1 with the stack and matrix-safe up).');
}

await browser.close();
if (!process.exitCode) console.log('\n✅ Editor → Lean (button + Save As) verified in the UI');
