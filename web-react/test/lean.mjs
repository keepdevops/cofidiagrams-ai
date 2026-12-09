// Fix / Convert → "State → Lean 4": UI wiring, warnings, errors, Save .lean,
// Check with Lean (✅/❌ per theorem, stale-result notice, checker-down error),
// suggested fixes (bad event name refused, fix applied to the source, re-checked).
//   Stubbed /api/convert + /api/lean/check by default (CI has no bridge):
//     SMOKE_URL=http://localhost:5180/ node test/lean.mjs
//   Also against the real bridge + Lean checker (stack on :8088 with --profile lean):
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
  const show = page.locator('.convert-warnings button:has-text("Show")');
  if (await show.count()) await show.click(); // the warning list opens on request
  return {
    status: (await page.locator('.convert .statusbar').innerText()).trim(),
    kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
    out: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content').innerText(),
    head: await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .convert-col-head').innerText(),
    warnings: await page.locator('.lean-results .agent-log-row').allInnerTexts(),
  };
}

const BROKEN = '\ntheorem broken : 1 + 1 = 3 := by decide\n';
const leanRows = (page) => page.locator('.lean-results .agent-log-row').allInnerTexts();

async function runCheck(page) {
  await page.click('.convert-col-head button:has-text("Check with Lean")');
  await page.waitForFunction(() => !/Checking with Lean/.test(document.querySelector('.convert .statusbar')?.textContent || ''),
    null, { timeout: 120000 }).catch((err) => console.error('check never finished:', err.message));
  await page.waitForTimeout(150);
  return {
    status: (await page.locator('.convert .statusbar').innerText()).trim(),
    kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
    rows: await leanRows(page),
  };
}

async function checkScenarios(page, setCheckerDown) {
  const good = await runCheck(page);
  check(good.kind === 'ok' && /proved all/.test(good.status), `check status: ${good.status}`);
  check(good.rows.length > 0 && good.rows.every((r) => r.startsWith('✓')), `every theorem ✅: ${good.rows.join(' | ')}`);

  await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(BROKEN);
  await page.waitForTimeout(150);
  const stale = await leanRows(page);
  check(stale.some((r) => /edited since the last check/.test(r)) && !stale.some((r) => r.startsWith('✓')),
    'editing the output marks the last check stale');

  const bad = await runCheck(page);
  const brokenRow = bad.rows.find((r) => r.includes('broken'));
  check(bad.kind === 'error' && /failed/.test(bad.status), `failing check status: ${bad.status}`);
  check(/^✕ broken \(line \d+\)/.test(brokenRow || ''), `broken theorem ❌ with its line: ${brokenRow}`);

  if (setCheckerDown) {
    setCheckerDown(true);
    const down = await runCheck(page);
    check(down.kind === 'error' && /Lean check failed/.test(down.status) && /profile lean/.test(down.status),
      `checker down is a loud error: ${down.status}`);
    setCheckerDown(false);
  }
}

const sourceText = (page) => page.locator('.convert-col:has(.convert-col-head:has-text("Source")) .cm-content').innerText();
const statusOf = async (page) => ({
  text: (await page.locator('.convert .statusbar').innerText()).trim(),
  kind: await page.locator('.convert .statusbar').getAttribute('data-kind'),
});

async function fixScenario(page) {
  const fix = page.locator('.lean-fix:has-text("Let B stop")');
  check(await fix.count() === 1, 'dead end offers a "Let B stop" fix');
  const before = await sourceText(page);
  await fix.locator('input').fill('bad name');
  await fix.locator('button:has-text("Apply")').click();
  const refused = await statusOf(page);
  check(refused.kind === 'warn' && /won't work/.test(refused.text) && (await sourceText(page)) === before,
    `bad event name refused, source untouched: ${refused.text}`);

  await fix.locator('input').fill('halt');
  await fix.locator('button:has-text("Apply")').click();
  await page.waitForFunction(() => /^Applied:/.test(document.querySelector('.convert .statusbar')?.textContent || ''),
    null, { timeout: 15000 }).catch((err) => console.error('fix never applied:', err.message));
  await page.waitForTimeout(200);
  const after = await statusOf(page);
  check((await sourceText(page)).includes('B --> [*] : halt'), 'fix written into the Source pane');
  check(after.kind === 'ok' && /Re-checked/.test(after.text), `re-exported after the fix: ${after.text}`);
  check((await leanRows(page)).length === 0, 'warning gone after the fix');
}

async function scenarios(label, ctx, setCheckerDown) {
  console.log(`\n--- ${label} ---`);
  const page = await openPanel(ctx);
  let calls = 0;
  page.on('request', (r) => { if (r.url().includes('/api/convert')) calls += 1; });

  const ok = await convert(page, ESP32);
  // The pane renders only visible lines; the whole file is checked via Save .lean below.
  check(ok.out.includes('namespace ESP32Camera'), 'Lean source in the output pane');
  check(ok.kind === 'ok' && /Lean 4/.test(ok.status), `status: ${ok.status}`);
  check(ok.head.includes('Output (Lean 4)') && !ok.head.includes('Open in editor'),
    'Lean output offers no Open in editor');
  check(ok.warnings.length === 0, 'no warnings for the ESP32 machine');
  check(ok.head.includes('Check with Lean'), 'output header offers Check with Lean');

  await page.click('.convert-foot button:has-text("Export")');
  await page.click('.convert-export button:has-text("Save .lean")');
  await page.waitForFunction(() => (window.__saved || []).length > 0, null, { timeout: 5000 })
    .catch((err) => console.error('save never happened:', err.message));
  const saved = await page.evaluate(() => window.__saved);
  check(saved?.[0]?.name === 'esp32-camera.lean', `saved as ${saved?.[0]?.name}`);
  check(saved?.[0]?.text?.includes('namespace ESP32Camera') && saved[0].text.includes('theorem recovers'),
    'saved file holds the whole Lean source');

  await checkScenarios(page, setCheckerDown);

  const dead = await convert(page, DEAD_END);
  check(dead.kind === 'warn' && dead.warnings.some((w) => w.includes('no_dead_ends')), `dead end warned: ${dead.warnings.join(' | ')}`);
  await fixScenario(page);

  const nested = await convert(page, NESTED);
  check(nested.kind === 'error' && /line 3/.test(nested.status) && /composite/.test(nested.status), `nested state rejected: ${nested.status}`);
  check(!nested.head.includes('Check with Lean'), 'no Check with Lean after a failed export');
  check((await leanRows(page)).length === 0, 'old check results cleared after a failed export');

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
    const dead = text.includes('A --> B : go') && !text.includes('B --> [*]');
    const warning = 'no_dead_ends: no way out of: B';
    const fixes = dead ? [{ warning, title: 'Let B stop: B --> [*] : ⟨event⟩', needs_event: true,
      default_event: 'stop', diagram: text.replace('@enduml', 'B --> [*] : ⟨event⟩\n@enduml') }] : [];
    return route.fulfill({ json: {
      ok: true, diagram: LEAN_STUB, note: 'Converted to Lean 4: 3 theorem(s) to check.', error: null, attempts: [],
      warnings: dead ? [warning] : [], fixes, target } });
  });
  let checkerDown = false;
  await ctx.route('**/api/lean/check', async (route) => {
    if (checkerDown) {
      return route.fulfill({ status: 502, json: { error: 'Lean checker unreachable at http://lean:8780. Start it with `docker compose --profile lean up -d`' } });
    }
    const { source } = route.request().postDataJSON();
    const lines = source.split('\n');
    const theorems = lines.flatMap((l, i) => {
      const m = /^theorem (\S+)/.exec(l);
      if (!m) return [];
      const ok = m[1] !== 'broken';
      return [{ name: m[1], line: i + 1, ok, message: ok ? null : 'Tactic `decide` proved that the proposition\n  1 + 1 = 3\nis false' }];
    });
    const ok = theorems.every((t) => t.ok);
    const messages = theorems.filter((t) => !t.ok).map((t) => ({ line: t.line, col: 30, severity: 'error', message: t.message }));
    return route.fulfill({ json: { ok, theorems, messages, seconds: 0.1, timed_out: false } });
  });
  await scenarios('stubbed bridge', ctx, (v) => { checkerDown = v; });
  await ctx.close();
}

// --- Real bridge --------------------------------------------------------------
if (LIVE) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(initSave);
  await scenarios(`live bridge at ${URL}`, ctx);

  console.log('\n--- your properties (live) ---');
  const page = await openPanel(ctx);
  const mine = await convert(page, ESP32.replace('@enduml',
    "' property: from Broadcasting never Off\n' property: never Restarting\n@enduml"));
  check(/2 of your properties/.test(mine.status), `status counts your properties: ${mine.status}`);
  check(mine.warnings.some((w) => /never Restarting/.test(w) && /powerOn, wifiUp, streamInterrupted/.test(w)),
    `failing property warned with its counterexample: ${mine.warnings.join(' | ')}`);
  const res = await runCheck(page);
  check(res.kind === 'ok', `check status: ${res.status}`);
  check(res.rows.some((r) => r.startsWith('✓ from_broadcasting_never_off')), 'your never-property proved ✅');
  check(res.rows.some((r) => /supporting lemma/.test(r)) && !res.rows.some((r) => /^✓ (stays|avoids|mem_all)/.test(r)),
    `helper lemmas folded into one row: ${res.rows.join(' | ')}`);
  await page.close();
  await ctx.close();
} else {
  console.log('\nNOTE: live-bridge part NOT run (set LEAN_LIVE=1 with the Docker stack up to run it).');
}

await browser.close();
if (!process.exitCode) console.log('\n✅ State → Lean 4 export verified in the UI');
