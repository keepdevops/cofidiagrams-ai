// Code → diagram from the Editor's diagram: control flow and module structure
// straight from a state diagram, every other view an agent draft marked ▲.
// Run: node test/codeViews.mjs   (app up; SMOKE_URL, SHOTS)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { stateView } from '../src/lib/compute/stateViews.js';
import { CODE_DIAGRAMS, buildViewPrompt } from '../src/lib/compute/codePrompt.js';
import { detectPlantumlType } from '../src/lib/compute/convert.js';
import { parseGraph } from '../src/lib/compute/graphParse.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message.split('\n')[0]}`); }
};

const BOOT = `@startuml
title Box
[*] --> Running
state "Normal run" as Running {
  [*] --> Net
  state "Network up" as Net
  state "App busy" as App
  Net --> App : streams
  App --> App : crash
}
Running --> Off : power cut
state "Powered off" as Off
state Boot {
  [*] --> Bios
  Bios --> Kernel : g3
}
Off --> Boot : power back
Boot --> Running : ready
Running --> [*] : retired
@enduml`;

await test('the list offers every view', () => {
  assert.deepEqual(CODE_DIAGRAMS.map((d) => d.label), ['Class / struct', 'Call graph', 'Control flow',
    'Module structure', 'State', 'Sequence', 'Component', 'ER', 'Use case', 'Mind map']);
  assert.match(buildViewPrompt(BOOT, 'callgraph'), /call graph[\s\S]*Net --> App : streams/);
});

await test('control flow keeps every state and arrow', () => {
  const out = stateView(BOOT, 'controlflow', 'plantuml');
  for (const want of ['rectangle "Normal run" as Running {', 'rectangle "Network up" as Net',
    'Net --> App : streams', 'App --> App : crash', 'Running --> Off : power cut', 'Boot --> Running : ready']) {
    assert.ok(out.includes(want), `missing ${want}\n${out}`);
  }
  assert.equal(out.match(/-->/g).length, 10);
  assert.match(out, /circle "start"/);
  assert.match(out, /circle "end"/);
});

await test('module structure is the outer blocks and the arrows between them', () => {
  const out = stateView(BOOT, 'modules', 'plantuml');
  assert.deepEqual(out.split('\n').filter((l) => l.includes('-->')),
    ['Running --> Off : power cut', 'Off --> Boot : power back', 'Boot --> Running : ready']);
  assert.doesNotMatch(out, /Network up|circle/);
});

await test('inner start markers draw no arrow in module structure, and have plain names', () => {
  const nested = '@startuml\n[*] --> Up\nstate Up {\n  [*] --> Svc\n  state Svc {\n    [*] --> A\n  }\n}\n@enduml';
  assert.doesNotMatch(stateView(nested, 'modules', 'plantuml'), /-->/);
  assert.match(stateView(nested, 'controlflow', 'plantuml'), /circle "start" as start_1\b[\s\S]*start_3 --> A/);
});

await test('a label that says "State" does not make a box diagram a state diagram', () => {
  const boxes = '@startuml\nrectangle "Power (G3 State) up" as P\nrectangle Q\nP --> Q : State After G3\n@enduml';
  assert.notEqual(detectPlantumlType(boxes), 'state');
  assert.equal(detectPlantumlType('@startuml\nstate "Off" as O\n@enduml'), 'state');
});

await test('Graph reads the markers by name, and Mermaid gets real line breaks', () => {
  const src = '@startuml\n[*] --> A\nA --> B : go\\nnow\nB --> [*]\n@enduml';
  assert.deepEqual(parseGraph(stateView(src, 'controlflow', 'plantuml')).nodes.map((n) => n.label).sort(),
    ['A', 'B', 'end', 'start']);
  assert.match(stateView(src, 'controlflow', 'mermaid'), /\|"go<br\/>now"\|/);
});

await test('Mermaid output, and no direct drawing for other views', () => {
  const out = stateView(BOOT, 'controlflow', 'mermaid');
  assert.match(out, /^flowchart TD/);
  assert.match(out, /subgraph Running\["Normal run"\]/);
  assert.match(out, /Net -->\|"streams"\| App/);
  for (const key of ['class', 'er', 'usecase']) assert.equal(stateView(BOOT, key, 'plantuml'), null);
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
await page.goto(URL);
const button = (name) => page.getByRole('button', { name, exact: true });
const view = page.locator('.to-diagram');
const status = view.locator('.statusbar');
const output = () => view.locator('.view-output .cm-content').innerText();
const stored = () => page.evaluate(() => localStorage.getItem('plantuml-editor.text'));
const open = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload();
  await button('Code').click();
  await button('Code → diagram').click();
};
const pick = (label) => view.getByLabel('Diagram').selectOption({ label });
const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

await test('the Editor diagram flows in, drawn with no model', async () => {
  let asked = 0;
  await page.route('**/api/generate', (route) => { asked++; return route.abort(); });
  await open(BOOT);
  await pick('Control flow');
  await status.filter({ hasText: 'straight from your state diagram' }).waitFor();
  assert.match(await output(), /Net --> App : streams/);
  await pick('Module structure');
  await page.waitForFunction(() => !document.querySelector('.view-output .cm-content').textContent.includes('Network up'));
  assert.equal(asked, 0);
  await shot('view-modules');
  await page.unroute('**/api/generate');
});

await test('what is drawn renders, and replacing the Editor asks first', async () => {
  await pick('Control flow');
  page.once('dialog', (d) => d.dismiss());
  await button('Open in editor →').click();
  assert.equal(await stored(), BOOT);
  page.once('dialog', (d) => d.accept());
  await button('Open in editor →').click();
  await page.locator('.editor-status', { hasText: 'Rendered' }).or(page.locator('.editor-status', { hasText: 'Loaded' })).waitFor();
  await page.locator('.preview-pane svg', { hasText: 'Network up' }).first().waitFor({ timeout: 15000 });
  assert.doesNotMatch(await page.locator('.preview-pane svg').first().textContent(), /Syntax Error/i);
  await shot('view-rendered');
});

await test('another view is an agent draft, marked unchecked', async () => {
  let sent = null;
  await page.route('**/api/generate', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true, diagram: '@startuml\nclass Guess\n@enduml', note: 'Generated successfully.' } });
  });
  await open(BOOT);
  await pick('Class / struct');
  assert.equal((await output()).trim(), '');
  await button('Generate ✦').click();
  await status.filter({ hasText: 'Unchecked draft' }).waitFor();
  assert.equal(await status.getAttribute('data-kind'), 'warn');
  assert.match(await status.evaluate((el) => getComputedStyle(el, '::before').content), /▲/);
  assert.match(sent.description, /"Network up" leads to .* when: streams/);
  assert.equal(sent.type, 'class');
  await pick('ER'); // a different view must not show the old answer
  assert.equal((await output()).trim(), '');
  await shot('view-draft');
  await page.unroute('**/api/generate');
});

await test('a drawn view can be edited by hand', async () => {
  await pick('Control flow');
  await view.locator('.view-output .cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('@startuml\n[Mine] --> [Yours]\n@enduml');
  await status.filter({ hasText: 'Edited by you' }).waitFor();
  assert.match(await output(), /Mine/);
});

await test('pasted code is still there, and has the same list', async () => {
  await button('Pasted code').click();
  await pick('Mind map');
  assert.match(await view.locator('.cm-content:visible').first().innerText(), /class Animal/);
});

await browser.close();
process.exit(failed ? 1 : 0);
