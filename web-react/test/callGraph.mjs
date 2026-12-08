// A component diagram with state syntax mixed in (as reported), and the call
// graph view. Run: node test/callGraph.mjs   (app up; SMOKE_URL, SHOTS)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { stateView } from '../src/lib/compute/stateViews.js';
import { codeSource } from '../src/lib/compute/codeSource.js';
import { isEcho } from '../src/lib/compute/codePrompt.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message.slice(0, 300)}`); }
};

const MIXED = `@startuml
rectangle "Hardware & OS Boot" as Boot {
  component "BIOS Auto Power-On" as BIOS
  component "Ubuntu Headless Boot" as Kernel
  BIOS --> Kernel : S0 State
}
rectangle "Network" as Net {
  component "Hotspot Up" as Hot
  Hot : priority 10
  Hot --> [*] : online
}
[*] --> Boot
Boot --> Net : systemd starts
@enduml`;

await test('call graph is the arrows between the boxes, flat', () => {
  const out = stateView(MIXED, 'callgraph', 'plantuml');
  assert.deepEqual(out.split('\n').filter((l) => l.includes('-->')), ['BIOS --> Kernel : S0 State', 'Boot --> Net : systemd starts']);
  assert.match(out, /component "BIOS Auto Power-On" as BIOS/);
  assert.doesNotMatch(out, /\{|circle|Hotspot/);
});

await test('the reported diagram: all 12 arrows and all 17 boxes they touch', () => {
  const out = stateView(readFileSync(new globalThis.URL('./fixtures/mixed-recovery.puml', import.meta.url), 'utf8'), 'callgraph', 'plantuml');
  assert.equal(out.match(/-->/g).length, 12);
  assert.equal(out.match(/^component /gm).length, 17);
});

await test('the mix is named, not sent down the checked-code path', () => {
  const got = codeSource(MIXED);
  assert.equal(got.kind, 'other');
  assert.match(got.note, /Fix ✦/);
});

await test('a copy of the input is recognised, with or without new keywords', () => {
  assert.equal(isEcho(MIXED, MIXED), true);
  assert.equal(isEcho(MIXED.replace(/rectangle|component/g, 'state'), MIXED), true);
  assert.equal(isEcho(MIXED, '@startuml\nclass Boot\nclass Net\nBoot --> Net\n@enduml'), false);
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(URL);
const button = (name) => page.getByRole('button', { name, exact: true });
const view = page.locator('.to-diagram');
const status = view.locator('.statusbar');
const output = () => view.locator('.view-output .cm-content').innerText();
const open = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload();
};
const draw = async (label) => {
  await button('Code').click();
  await button('Code → diagram').click();
  await view.getByLabel('Diagram').selectOption({ label });
};

await test('Call graph needs no model and renders', async () => {
  let asked = 0;
  await page.route('**/api/generate', (route) => { asked++; return route.abort(); });
  await open(MIXED);
  await draw('Call graph');
  await status.filter({ hasText: 'no model' }).waitFor({ timeout: 10000 });
  page.once('dialog', (d) => d.accept());
  await button('Open in editor →').click();
  await page.locator('.editor-status', { hasText: 'Rendered' }).waitFor({ timeout: 15000 });
  assert.equal(asked, 0);
  await page.unroute('**/api/generate');
});

await test('a model that copies the diagram is asked again from plain facts, then reported', async () => {
  const asked = [];
  await page.route('**/api/generate', (route) => {
    asked.push(route.request().postDataJSON().description);
    return route.fulfill({ json: { ok: false, diagram: MIXED, note: 'Still invalid' } });
  });
  await open(MIXED);
  await draw('Sequence');
  await button('Generate ✦').click();
  await status.filter({ hasText: 'copied your diagram' }).waitFor({ timeout: 10000 });
  assert.equal(await status.getAttribute('data-kind'), 'error');
  assert.equal((await output()).trim(), '');
  assert.equal(asked.length, 2);
  assert.match(asked[1], /"BIOS Auto Power-On" leads to "Ubuntu Headless Boot"/);
  assert.doesNotMatch(asked[1], /@startuml/);
  await page.unroute('**/api/generate');
});

await test('asking for the type the diagram already is shows it, with no model', async () => {
  let asked = 0;
  await page.route('**/api/generate', (route) => { asked++; return route.abort(); });
  const cases = [
    ['@startuml\n[*] --> Off\nOff --> On : press\n@enduml', 'State', /Off --> On : press/],
    ['@startuml\n[Web] --> [Db]\n@enduml', 'Component', /\[Web\] --> \[Db\]/],
    [MIXED, 'State', /state "BIOS Auto Power-On" as BIOS/],
    [MIXED, 'Component', /component "BIOS Auto Power-On" as BIOS/],
  ];
  for (const [source, label, want] of cases) {
    await open(source);
    await draw(label);
    await status.filter({ hasText: 'no model' }).waitFor({ timeout: 5000 });
    assert.match(await output(), want, label);
    if (source === MIXED && label === 'Component') assert.doesNotMatch(await output(), /\[\*\]|Hot : /);
  }
  assert.equal(asked, 0);
  await page.unroute('**/api/generate');
});

await test('the call graph says what it leaves out, and claims no tick', async () => {
  await open(MIXED);
  await draw('Call graph');
  await status.filter({ hasText: 'descriptions' }).waitFor({ timeout: 5000 });
  assert.notEqual(await status.getAttribute('data-kind'), 'ok');
});

await test('Fix ✦ makes the reported diagram render, with no model', async () => {
  await open(MIXED);
  await button('Fix ✦').click();
  await page.locator('.editor-status', { hasText: 'Rendered' }).waitFor({ timeout: 30000 });
  assert.match(await page.evaluate(() => localStorage.getItem('plantuml-editor.text')), /state "BIOS Auto Power-On" as BIOS/);
});

await browser.close();
process.exit(failed ? 1 : 0);
