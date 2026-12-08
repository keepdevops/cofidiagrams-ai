// Lean editing in Fix / Convert: Open .lean, Lean highlighting, hand edits checked
// by Lean, Fix with AI ✦ (success, give-up with "Use closest draft", cancel), and
// Mermaid input (stateDiagram-v2 → Lean; a Mermaid flowchart drafted in Mermaid).
//   Stubbed:  SMOKE_URL=http://localhost:5180/ node test/leanEdit.mjs
//   Live too: LEAN_LIVE=1 SMOKE_URL=http://localhost:8088/ node test/leanEdit.mjs
//             (real model + Lean: fixes a broken proof in the ESP32 export)
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const LIVE = process.env.LEAN_LIVE === '1';
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? console.log('✅ ' + m) : fail(m));

// Starts with a nested doc comment, like every exported file (the highlighter must cope).
const GOOD = '/-!\n# Demo /- nested -/\n-/\nnamespace M\n\ntheorem two : 1 + 1 = 2 := by decide\n\nend M\n';
const BROKEN = GOOD.replace('by decide', 'by simpp');
const MERMAID = 'stateDiagram-v2\n  %% lean-goal: Up\n  [*] --> Off\n  Off --> Up : powerOn\n  Up --> Off : crash';
const FLOW = 'flowchart TD\n  A([Power on]) --> B[Connect to WiFi]\n  B --> C[Broadcast]\n  C --> B';
const MERMAID_DRAFT = 'stateDiagram-v2\n  %% lean-goal: Broadcasting\n  [*] --> Connecting\n  Connecting --> Broadcasting : wifiUp\n  Broadcasting --> Connecting : wifiLost\n';
const ESP32 = "@startuml\ntitle ESP32\n' lean-goal: Up\n[*] --> Off\nOff --> Up : powerOn\nUp --> Off : crash\n@enduml";

const pane = (page, name) => page.locator(`.convert-col:has(.convert-col-head:has-text("${name}"))`);
const statusOf = async (page) => ({
  text: (await page.locator('.convert .statusbar').innerText()).trim(),
  kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
});
// Visible lines only (CodeMirror virtualises): the files here are short, and the
// live ESP32 check looks for its edited line near the top.
const outText = (page) => pane(page, 'Output').locator('.cm-content').innerText();
const settle = (page, ms = 15000) => page.waitForFunction(
  () => !/Fixing|Checking|Converting|Drafting/.test(document.querySelector('.convert .statusbar')?.textContent || ''),
  null, { timeout: ms }).catch((err) => console.error('never settled:', err.message));

async function openPanel(ctx) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.click('.seg button:has-text("Fix / Convert")');
  await page.waitForSelector('.convert-bar');
  return page;
}

async function openLean(page, name, text) {
  await pane(page, 'Output').locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  await page.waitForTimeout(300);
}

async function setSource(page, text) {
  await pane(page, 'Source').locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
  await page.waitForTimeout(150);
}

async function editingScenarios(page, live) {
  await openLean(page, 'broken.lean', BROKEN);
  const head = await pane(page, 'Output').locator('.convert-col-head').innerText();
  check(head.includes('Output (Lean 4)') && head.includes('Fix with AI'), 'Open .lean → Lean output with Check / Fix / Save');
  check((await outText(page)).includes('by simpp'), 'the opened file is in the editor');
  check(await pane(page, 'Output').locator('.cm-content span').count() > 3, 'Lean syntax highlighted');

  await page.click('.convert-col-head button:has-text("Check with Lean")');
  await settle(page);
  check((await statusOf(page)).kind === 'error', `hand-broken file fails the check: ${(await statusOf(page)).text}`);

  await page.click('.convert-col-head button:has-text("Fix with AI")');
  await settle(page, live ? 600000 : 15000);
  const st = await statusOf(page);
  const out = await outText(page);
  check(st.kind !== 'error' && /Fixed|already/.test(st.text), `Fix with AI: ${st.text}`);
  check(!out.includes('simpp') && !/\bsorry\b/.test(out) && out.includes('theorem'), 'fixed file replaced the output, no sorry');
  check(/Lean (proved|already)|Fixed/.test(st.text), 'and it was re-checked by Lean');
}

async function stubOnly(page, stub) {
  // Give-up path: output untouched, closest draft offered.
  stub.fix = 'giveup';
  await openLean(page, 'broken.lean', BROKEN);
  await page.click('.convert-col-head button:has-text("Fix with AI")');
  await settle(page);
  check((await statusOf(page)).kind === 'error' && (await outText(page)).includes('by simpp'), 'failed fix leaves the file unchanged');
  const rows = await page.locator('.lean-results .agent-log-row').allInnerTexts();
  check(rows.some((r) => /rejected: uses `sorry`/.test(r)), 'guard rejections are shown');
  await page.click('.convert-col-head button:has-text("Use closest draft")');
  check((await outText(page)).includes('by rfl'), 'Use closest draft loads it');

  // Cancel while running.
  stub.fix = 'slow';
  await page.click('.convert-col-head button:has-text("Fix with AI")');
  await page.click('.convert-col-head button:has-text("Cancel fix")');
  await settle(page);
  check(/cancelled/.test((await statusOf(page)).text) && (await outText(page)).includes('by rfl'), 'Cancel fix keeps the file');
}

async function mermaidScenarios(page, stub) {
  await page.selectOption('.convert-bar label:has-text("Mode") select', 'lean');
  await setSource(page, MERMAID);
  await page.click('.convert-bar button:has-text("Convert to Lean")');
  await settle(page);
  check(/inductive State/.test(await outText(page)), `Mermaid stateDiagram → Lean: ${(await statusOf(page)).text}`);
  if (stub) check(stub.lastLean?.startsWith('stateDiagram-v2'), 'the Mermaid text went to the bridge as-is');
  await page.click('.convert-col-head button:has-text("Check with Lean")');
  await settle(page);
  check((await statusOf(page)).kind === 'ok', `Mermaid export checks: ${(await statusOf(page)).text}`);

  await page.selectOption('.convert-bar label:has-text("Mode") select', 'state');
  await setSource(page, FLOW);
  await page.click('.convert-bar button:has-text("Draft state + Lean")');
  await settle(page, 300000);
  const src = await pane(page, 'Source').locator('.cm-content').innerText();
  check((src.match(/```mermaid/g) || []).length === 2 && src.includes('stateDiagram-v2'), 'Mermaid flowchart: both diagrams fenced, draft in Mermaid');
  check(/inductive State/.test(await outText(page)), `…and converted to Lean: ${(await statusOf(page)).text}`);
}

{
  const ctx = await browser.newContext();
  const stub = { fix: 'ok', lastLean: null };
  await ctx.route('**/api/lean/fix', async (route) => {
    const { source } = route.request().postDataJSON();
    if (stub.fix === 'slow') { await new Promise((r) => setTimeout(r, 3000)); return route.abort().catch(() => {}); }
    if (stub.fix === 'giveup') {
      return route.fulfill({ json: { ok: false, source, candidate: source.replace('by simpp', 'by rfl'), warnings: [],
        note: 'Lean fix: not fixed after 2 attempt(s); your file is unchanged.',
        attempts: [{ iteration: 1, ok: false, rejected: true, errors: ['uses `sorry`, which proves nothing'] },
          { iteration: 2, ok: false, rejected: false, errors: ['line 3: type mismatch'] }] } });
    }
    return route.fulfill({ json: { ok: true, source: GOOD, candidate: null, warnings: [],
      attempts: [{ iteration: 1, ok: true, rejected: false, errors: [] }], note: 'Fixed after 1 model call(s): Lean accepts the file.' } });
  });
  await ctx.route('**/api/lean/check', (route) => {
    const { source } = route.request().postDataJSON();
    const ok = !source.includes('simpp');
    return route.fulfill({ json: { ok, seconds: 0.1, timed_out: false, theorems: [{ name: 'two', line: 3, ok, message: ok ? '' : 'unknown tactic' }],
      messages: ok ? [] : [{ line: 3, col: 0, severity: 'error', message: 'unknown tactic' }] } });
  });
  await ctx.route('**/api/convert', (route) => {
    const { text, target } = route.request().postDataJSON();
    if (target === 'state') return route.fulfill({ json: { ok: true, diagram: MERMAID_DRAFT, target, attempts: [], fixes: [], warnings: ['Made by the model …'], note: 'Drafted a state diagram from the flowchart (1 model call(s)); review it.' } });
    stub.lastLean = text;
    return route.fulfill({ json: { ok: true, diagram: 'namespace M\ninductive State where\n  | off\nend M\n', target, attempts: [], fixes: [], warnings: [], note: 'Converted to Lean 4: 4 theorem(s) to check.' } });
  });
  console.log('\n--- stubbed bridge ---');
  const page = await openPanel(ctx);
  await editingScenarios(page, false);
  await stubOnly(page, stub);
  await mermaidScenarios(page, stub);
  await ctx.close();
}

if (LIVE) {
  console.log(`\n--- live bridge + model + Lean at ${URL} ---`);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    window.__saved = [];
    window.showSaveFilePicker = async (o) => ({ name: o.suggestedName, createWritable: async () => ({
      write: async (blob) => window.__saved.push(await blob.text()), close: async () => {} }) });
  });
  const page = await openPanel(ctx);
  // A real export with one proof broken by hand.
  const r = await page.evaluate(async (text) => (await fetch('/api/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, target: 'lean4' }) })).json(), ESP32);
  const idx = r.diagram.indexOf('by decide +kernel');
  check(idx > 0, 'live export to break');
  const broken = r.diagram.slice(0, idx) + 'by simpp' + r.diagram.slice(idx + 'by decide +kernel'.length);
  await openLean(page, 'esp32.lean', broken);
  await page.click('.convert-col-head button:has-text("Fix with AI")');
  await settle(page, 600000);
  const st = await statusOf(page);
  check(/Fixed after/.test(st.text), `real model + Lean fixed it: ${st.text}`);
  await page.click('.convert-foot button:has-text("Export")');
  await page.click('.convert-export button:has-text("Save .lean")');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 5000 })
    .catch((err) => console.error('save never happened:', err.message));
  const whole = (await page.evaluate(() => window.__saved))[0] || '';
  check(whole.includes('theorem recovers') && !whole.includes('simpp') && !/\bsorry\b/.test(whole),
    'whole fixed file (saved): broken proof gone, theorems kept, no sorry');
  await mermaidScenarios(page, null);
  await ctx.close();
} else {
  console.log('\nNOTE: live part NOT run (set LEAN_LIVE=1 with the stack, lean and matrix-safe up).');
}

await browser.close();
if (!process.exitCode) console.log('\n✅ Lean editing, AI fix and Mermaid input verified in the UI');
