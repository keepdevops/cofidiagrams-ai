// Graph and Designer follow the Editor's diagram. Pure rules, then the real app.
// Run: node test/followEditor.mjs   (app up; SMOKE_URL, default :5180)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { followPlan, signature } from '../src/lib/compute/follow.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message}`); }
};

const drawing = { type: 'component', nodes: [{ id: 'a', label: 'A', x: 0, y: 0 }], edges: [] };
const meta = { source: 'old', sig: signature(drawing) };

await test('same Editor text restores the arrangement', () => {
  assert.deepEqual(followPlan(drawing, meta, 'old'), { action: 'restore', keep: false });
});
await test('new Editor text is imported; moving boxes is not an edit', () => {
  const moved = { ...drawing, nodes: [{ ...drawing.nodes[0], x: 90 }] };
  assert.deepEqual(followPlan(moved, meta, 'new'), { action: 'import', keep: false });
});
await test('an edited drawing, or one of unknown origin, is kept aside', () => {
  const renamed = { ...drawing, nodes: [{ ...drawing.nodes[0], label: 'Z' }] };
  assert.deepEqual(followPlan(renamed, meta, 'new'), { action: 'import', keep: true });
  assert.deepEqual(followPlan(drawing, null, 'new'), { action: 'import', keep: true });
});
await test('nothing saved imports; an empty Editor keeps the drawing', () => {
  assert.deepEqual(followPlan(null, null, 'new'), { action: 'import', keep: false });
  assert.deepEqual(followPlan(drawing, meta, '  '), { action: 'restore', keep: false });
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
await page.goto(URL);
const tab = (name) => page.getByRole('button', { name, exact: true }).click();
const seed = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload();
};
const shows = (label) => page.locator('.react-flow__node', { hasText: label }).first().waitFor({ timeout: 8000 });

for (const view of ['Graph', 'Designer']) {
  await page.evaluate(() => localStorage.clear());
  await test(`${view} shows the Editor diagram, then the next one`, async () => {
    await seed('@startuml\n[Alpha] --> [Beta]\n@enduml');
    await tab(view);
    await shows('Alpha');
    await seed('@startuml\nstart\n:Gamma step;\nstop\n@enduml');
    await tab(view);
    await shows('Gamma step');
    assert.equal(await page.locator('.react-flow__node', { hasText: 'Alpha' }).count(), 0);
  });
  await test(`${view} keeps an edited drawing and can bring it back`, async () => {
    await tab(view);
    await page.evaluate((key) => {
      const m = JSON.parse(localStorage.getItem(key));
      m.nodes.find((n) => n.label === 'Gamma step').label = 'My own box';
      localStorage.setItem(key, JSON.stringify(m));
    }, `plantuml-editor.${view.toLowerCase()}`);
    await seed('@startuml\n[Delta] --> [Epsilon]\n@enduml');
    await tab(view);
    await shows('Delta');
    await tab('Bring back my drawing');
    await shows('My own box');
    await tab('Editor');
    await tab(view);
    await shows('My own box');
  });
  await test(`${view} asks before Apply rewrites a diagram as plain boxes`, async () => {
    const json = '@startjson\n{"a": 1}\n@endjson';
    await seed(json);
    await tab(view);
    await shows('a: 1');
    await page.locator('.view-note', { hasText: 'plain boxes' }).waitFor({ timeout: 5000 });
    const stored = () => page.evaluate(() => localStorage.getItem('plantuml-editor.text'));
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await tab('Apply to editor →');
    assert.match(asked, /plain boxes/);
    assert.equal(await stored(), json, 'saying no must leave the Editor alone');
    page.once('dialog', (d) => d.accept());
    await tab('Apply to editor →');
    await page.waitForFunction(() => /rectangle/.test(localStorage.getItem('plantuml-editor.text')));
  });
  await test(`${view} says why it can't draw a Gantt chart`, async () => {
    await seed('@startgantt\n[Design] lasts 5 days\n@endgantt');
    await tab(view);
    await page.locator('.view-note', { hasText: 'Gantt' }).waitFor({ timeout: 8000 });
  });
}

await browser.close();
process.exit(failed ? 1 : 0);
