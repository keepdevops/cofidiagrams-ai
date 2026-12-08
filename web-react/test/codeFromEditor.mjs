// The Code tab takes the Editor's diagram: checked code for state diagrams,
// skeletons for class diagrams, a marked draft for everything else.
// Run: node test/codeFromEditor.mjs   (app and bridge up; SMOKE_URL, SHOTS)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { codeSource } from '../src/lib/compute/codeSource.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message.split('\n')[0]}`); }
};

const STATE = '@startuml\ntitle Lamp\n[*] --> Off\nOff --> On : press\nOn --> Off : press\n@enduml';
const CLASS = '@startuml\ninterface Shape {\n  +area(): float\n}\nShape <|.. Circle\n@enduml';
const SEQ = '@startuml\nAlice -> Bob : ping\n@enduml';
const LEAN = `namespace Lamp
inductive State
  | off
  | on
def init : State := .off
inductive Event
  | press
def step : State → Event → Option State
  | .off, .press => some .on
  | .on, .press => some .off
end Lamp`;

await test('what each kind of text is', () => {
  const kind = (t) => codeSource(t).kind;
  assert.deepEqual([STATE, CLASS, SEQ, 'classDiagram\n A <|-- B', 'stateDiagram-v2\n [*] --> A', '  '].map(kind),
    ['state', 'class', 'other', 'class', 'state', 'none']);
  const lean = codeSource(LEAN);
  assert.equal(lean.kind, 'state');
  assert.match(lean.source, /off --> on : press/);
  assert.match(lean.note, /conditions, actions and nesting/);
  assert.match(lean.note, /not your Lean file/);
  assert.equal(codeSource('theorem two : 1 + 1 = 2 := rfl').kind, 'other');
});
await test('a transition that cannot be read stops the checked path', () => {
  const wild = codeSource(LEAN.replace('end Lamp', '  | s, .reset => some .off\n  | _, _ => none\nend Lamp'));
  assert.equal(wild.kind, 'other');
  assert.match(wild.note, /1 line of `step`/);
  assert.equal(codeSource(LEAN.replace('end Lamp', '  | _, _ => none\nend Lamp')).kind, 'state');
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
await page.goto(URL);
const button = (name) => page.getByRole('button', { name, exact: true });
const open = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload();
  await button('Code').click();
};
const view = page.locator('.from-diagram');
const output = view.locator('.code-output .cm-content');
const says = (text) => view.locator('.statusbar', { hasText: text }).waitFor({ timeout: 120000 });
const has = (re) => page.waitForFunction((src) => new RegExp(src).test(
  document.querySelector('.from-diagram .code-output .cm-content')?.textContent || ''), re.source, { timeout: 120000 });
const shape = () => view.locator('.statusbar').evaluate((el) => getComputedStyle(el, '::before').content);
const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

await test('a state diagram becomes checked code on opening Code', async () => {
  await open(STATE);
  await says('Checked:');
  assert.match(await shape(), /✓/);
  await has(/press/);
  await shot('code-state');
});
await test('changing the language writes it again', async () => {
  await view.getByLabel('Language').selectOption('go');
  await has(/package main/);
});
await test('a class diagram becomes a skeleton', async () => {
  await open(CLASS);
  await view.getByLabel('Language').selectOption('python');
  await has(/class Circle\(Shape\)/);
  await says('Skeleton');
  await shot('code-class');
});
await test('another diagram gets a draft, marked unchecked', async () => {
  await page.route('**/api/code/draft', (route) => route.fulfill({
    json: { code: 'def ping():\n    pass\n', filename: 'draft.py', language: 'python', checked: false, model: 'stub' },
  }));
  await open(SEQ);
  assert.equal(await output.textContent(), '');
  await button('Draft code ✦').click();
  await has(/def ping/);
  await says('Unchecked draft by stub');
  assert.equal(await view.locator('.statusbar').getAttribute('data-kind'), 'warn');
  assert.match(await shape(), /▲/);
  await shot('code-draft');
  await page.unroute('**/api/code/draft');
});
await test('a failed draft says why', async () => {
  await page.route('**/api/code/draft', (route) => route.fulfill({ status: 502, json: { error: 'no model server' } }));
  await open(SEQ);
  await button('Draft code ✦').click();
  await says('no model server');
  assert.equal(await view.locator('.statusbar').getAttribute('data-kind'), 'error');
  assert.match(await shape(), /✕/);
  await shot('code-draft-failed');
  await page.unroute('**/api/code/draft');
});
await test('Lean goes through, and says what was lost', async () => {
  await open(LEAN);
  await view.locator('.code-note', { hasText: 'Rebuilt from Lean' }).waitFor();
  await has(/press/);
  await shot('code-lean');
});
await test('Code → diagram keeps what you pasted', async () => {
  await button('Code → diagram').click();
  await button('Pasted code').click();
  const input = page.locator('.cm-content:visible').first();
  await input.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('class KeepMe: pass');
  await button('Diagram → code').click();
  await button('Editor').click();
  await button('Code').click();
  await button('Code → diagram').click();
  assert.match(await page.locator('.cm-content:visible').first().innerText(), /KeepMe/);
});

await browser.close();
process.exit(failed ? 1 : 0);
