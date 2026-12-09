// Views of a state or component diagram are computed; what the model drafts is
// checked by name and arrow against the diagram. Run: node test/viewChecks.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { stateView } from '../src/lib/compute/stateViews.js';
import { checkDraft, describeCheck } from '../src/lib/compute/draftCheck.js';
import { parseGraph } from '../src/lib/compute/graphParse.js';
import { isEcho } from '../src/lib/compute/codePrompt.js';
import { detectPlantumlType } from '../src/lib/compute/convert.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message.slice(0, 300)}`); }
};
const fixture = (f) => readFileSync(new globalThis.URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const SOURCE = fixture('mixed-recovery.puml');
const DRAFT = fixture('draft-component.puml');
const arrows = (s) => s.split('\n').filter((l) => /-{1,2}>>?/.test(l));

await test('sequence: one message per arrow, in the order written', () => {
  const out = stateView(SOURCE, 'sequence', 'plantuml');
  assert.equal(arrows(out).length, 12);
  assert.match(out, /participant "Ethernet & Wi-Fi Hotspot Up" as NetActive/);
  assert.match(arrows(out)[0], /^NetActive -> AppRunning : Streams Active$/);
  assert.match(stateView(SOURCE, 'sequence', 'mermaid'), /^sequenceDiagram[\s\S]*NetActive->>AppRunning: Streams Active/);
});

await test('component and state keep the nesting and every arrow', () => {
  for (const [view, word] of [['component', 'component'], ['state', 'state']]) {
    const out = stateView(SOURCE.replace(/\n {2}HotspotUp --> \[\*\].*/, '').replace(/^\[\*\].*\n/m, ''), view, 'plantuml');
    assert.equal(arrows(out).length, 12, view);
    assert.match(out, new RegExp(`${word} "vid_compute.service" as VidService \\{`), view);
  }
});

await test('Mermaid ids never collide with its own words', () => {
  const src = '@startuml\n[*] --> Off\nOff --> end : go\n@enduml';
  assert.match(stateView(src, 'sequence', 'mermaid'), /n_Off->>n_end: go/);
  assert.match(stateView(src, 'controlflow', 'mermaid'), /n_Off -->\|"go"\| n_end/);
});

await test('a component diagram with a database is not read as a sequence', () => {
  assert.equal(detectPlantumlType('@startuml\ncomponent "A" as a\ndatabase "D" as d\na --> d : reads\n@enduml'), 'component');
  assert.equal(detectPlantumlType('@startuml\nactor U\ndatabase D\nU -> D : q\n@enduml'), 'sequence');
});

await test('mind map: the boxes, nested as they are', () => {
  const out = stateView(SOURCE, 'mindmap', 'plantuml');
  assert.match(out, /^@startmindmap\n\* Your diagram\n\*\* Normal Operation\n\*\*\* Ethernet & Wi-Fi Hotspot Up/);
  assert.match(out, /^\*\*\*\* Pre-Start Delay$/m);
});

await test('class, ER and use case are not invented from arrows', () => {
  for (const view of ['class', 'er', 'usecase']) assert.equal(stateView(SOURCE, view, 'plantuml'), null);
});

await test('the invented box and the misdirected arrow are named', () => {
  const got = checkDraft(SOURCE, DRAFT, 'component');
  assert.deepEqual(got.invented, ['send_email']);
  assert.deepEqual(got.wrong, [['Ethernet Autoconnect', 'Ethernet & Wi-Fi Hotspot Up'], ['Pre-Start Delay', 'Application & Alert Recovery']]);
  assert.deepEqual([got.kept, got.total], [1, 12]);
  const said = describeCheck(got);
  assert.equal(said.clean, false);
  assert.match(said.text, /send_email[\s\S]*Pre-Start Delay → Application[\s\S]*1 of 12/);
});

await test('a faithful draft passes, by alias or by label', () => {
  const got = checkDraft(SOURCE, stateView(SOURCE, 'callgraph', 'plantuml'), 'component');
  assert.deepEqual([got.invented, got.wrong, got.kept, got.total, got.unread], [[], [], 12, 12, 0]);
  assert.deepEqual(checkDraft(SOURCE, '@startuml\nBIOS --> Kernel\n@enduml', 'component').invented, []);
});

await test('arrows to [*] are held to the diagram too', () => {
  const got = checkDraft(SOURCE, '@startuml\n[*] --> EthUp\nHotspotUp --> [*]\n[*] --> Operational\n@enduml', 'component');
  assert.deepEqual(got.wrong, [['[*]', 'Ethernet Autoconnect']]);
});

await test('use case actors and the system box are named as added, not as mistakes', () => {
  const got = checkDraft(SOURCE, '@startuml\nactor "Admin" as a\nrectangle "System" {\n usecase "BIOS Auto Power-On" as u\n}\na --> u\n@enduml', 'usecase');
  assert.deepEqual([got.invented, got.added], [[], ['Admin']]);
  assert.match(describeCheck(got).text, /actors the model added: Admin/);
});

await test('a copy with the keywords swapped is still a copy', () => {
  assert.equal(isEcho(SOURCE, SOURCE.replace(/\b(component|rectangle) "/g, 'usecase "')), true);
});

await test('lines the checker cannot read are counted, never passed over', () => {
  const got = checkDraft(SOURCE, '@startuml\n"BIOS Auto Power-On" ->o] : x\n"Nothing" -> "Else Here" : y\n@enduml', 'sequence');
  assert.ok(got.unread > 0 || got.invented.length > 0);
  assert.equal(describeCheck(got).clean, false);
});

await test('pasted code: a box named after nothing in the code is reported', () => {
  const got = checkDraft('def load():\n    parse()\n', '@startuml\n[load] --> [parse]\n[load] --> [upload]\n@enduml', 'callgraph', { code: true });
  assert.deepEqual(got.invented, ['upload']);
});

await test('a React Flow group still takes arrows', () => {
  assert.equal(parseGraph(SOURCE).edges.length, 14);
  assert.match(readFileSync(new globalThis.URL('../src/components/GroupNode.jsx', import.meta.url), 'utf8'), /<Handle/);
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
await page.goto(URL);
const button = (name) => page.getByRole('button', { name, exact: true });
const view = page.locator('.to-diagram');
const status = view.locator('.statusbar');
const open = async (text) => {
  await page.evaluate((t) => { localStorage.clear(); localStorage.setItem('plantuml-editor.text', t); }, text);
  await page.reload();
};

await test('the computed views render, with no model', async () => {
  let asked = 0;
  await page.route('**/api/generate', (route) => { asked++; return route.abort(); });
  for (const label of ['Sequence', 'Mind map', 'Component', 'Module structure']) {
    await open(SOURCE);
    await button('Code').click();
    await button('Code → diagram').click();
    await view.getByLabel('Diagram').selectOption({ label });
    await status.filter({ hasText: 'no model' }).waitFor({ timeout: 5000 });
    page.once('dialog', (d) => d.accept());
    await button('Open in editor →').click();
    await page.locator('.editor-status', { hasText: 'Rendered' }).waitFor({ timeout: 15000 });
  }
  assert.equal(asked, 0);
  await page.unroute('**/api/generate');
});

await test('a draft with mistakes is asked again with them, then listed', async () => {
  const asked = [];
  await page.route('**/api/generate', (route) => {
    asked.push(route.request().postDataJSON().description);
    return route.fulfill({ json: { ok: true, diagram: DRAFT } });
  });
  await open(SOURCE);
  await button('Code').click();
  await button('Code → diagram').click();
  await view.getByLabel('Diagram').selectOption({ label: 'ER' });
  await button('Generate ✦').click();
  await status.filter({ hasText: 'send_email' }).waitFor({ timeout: 10000 });
  assert.equal(await status.getAttribute('data-kind'), 'warn');
  assert.equal(asked.length, 2);
  assert.match(asked[1], /names are not in the diagram: send_email/);
  await page.unroute('**/api/generate');
});

const BOOT = '@startuml\n[*] --> Running\nstate "Normal run" as Running {\n  state "Network up" as Net\n  [*] --> Net\n  Net --> App : streams\n  App --> [*]\n}\nRunning --> Off : power cut\nOff --> [*]\n@enduml';
const PARTS = '@startuml\ncomponent "Web app" as web {\n  component "Router" as r\n}\ndatabase "Store" as db\nr --> db : reads\n@enduml';

await test('every computed view of a nested [*] diagram and of components renders', async () => {
  const cases = [[BOOT, ['Component', 'Sequence', 'Mind map', 'Call graph', 'Control flow'], 'PlantUML'],
    [PARTS, ['State', 'Sequence', 'Mind map', 'Module structure'], 'PlantUML'],
    [BOOT, ['Sequence', 'Mind map', 'Component'], 'Mermaid']];
  const bad = [];
  for (const [source, labels, format] of cases) {
    for (const label of labels) {
      await open(source);
      await button('Code').click();
      await button('Code → diagram').click();
      await view.getByLabel('Diagram').selectOption({ label });
      await view.locator('label', { hasText: /^\s*as/ }).locator('select').selectOption({ label: format });
      try {
        await status.filter({ hasText: 'no model' }).waitFor({ timeout: 5000 });
      } catch (err) {
        console.error(`not computed: ${label} as ${format}:`, err.message.split('\n')[0]);
        bad.push(`${label} as ${format} not computed: ${await status.innerText()}`);
        continue;
      }
      page.once('dialog', (d) => d.accept());
      await button('Open in editor →').click();
      try {
        await page.locator('.editor-status', { hasText: 'Rendered' }).waitFor({ timeout: 15000 });
      } catch (err) {
        console.error(`not rendered: ${label} as ${format}:`, err.message.split('\n')[0]);
        bad.push(`${label} as ${format}: ${await page.locator('.editor-status').innerText()}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

await test('a draft that passes the check still carries the warning shape', async () => {
  await page.route('**/api/generate', (route) => route.fulfill({
    json: { ok: true, diagram: '@startuml\nentity "BIOS Auto Power-On" as a\nentity "Ubuntu 26.04 Headless Boot" as b\na -- b\n@enduml' },
  }));
  await open(SOURCE);
  await button('Code').click();
  await button('Code → diagram').click();
  await view.getByLabel('Diagram').selectOption({ label: 'ER' });
  await button('Generate ✦').click();
  await status.filter({ hasText: 'Unchecked draft' }).waitFor({ timeout: 10000 });
  assert.equal(await status.getAttribute('data-kind'), 'warn');
  assert.match(await status.evaluate((el) => getComputedStyle(el, '::before').content), /▲/);
  await page.unroute('**/api/generate');
});

await test('the component view of a mixed diagram says what it left out', async () => {
  await open(SOURCE);
  await button('Code').click();
  await button('Code → diagram').click();
  await view.getByLabel('Diagram').selectOption({ label: 'Component' });
  await status.filter({ hasText: /\d+ line\(s\).*left out/ }).waitFor({ timeout: 5000 });
});

await test('a draft that does not render says so, and gets facts rather than the source', async () => {
  const asked = [];
  await page.route('**/api/generate', (route) => {
    asked.push(route.request().postDataJSON().description);
    return route.fulfill({ json: { ok: false, diagram: '@startuml\nentity BIOS\n???\n@enduml', note: 'Still invalid' } });
  });
  await open(SOURCE);
  await button('Code').click();
  await button('Code → diagram').click();
  await view.getByLabel('Diagram').selectOption({ label: 'ER' });
  await button('Generate ✦').click();
  await status.filter({ hasText: 'does not render' }).waitFor({ timeout: 10000 });
  assert.equal(await status.getAttribute('data-kind'), 'error');
  assert.match(asked[0], /"BIOS Auto Power-On" leads to/);
  assert.doesNotMatch(asked[0], /@startuml/);
  await page.unroute('**/api/generate');
});

for (const tab of ['Graph', 'Designer']) {
  await test(`${tab} draws every arrow, including those on groups`, async () => {
    const refused = [];
    const watch = (m) => { if (/Couldn't create edge/.test(m.text())) refused.push(m.text()); };
    await open(SOURCE);
    page.on('console', watch);
    await button(tab).click();
    await page.waitForTimeout(2500);
    page.off('console', watch);
    const ids = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).edges.map((e) => e.id), `plantuml-editor.${tab.toLowerCase()}`);
    const drawn = await page.locator('.react-flow:visible').locator('.react-flow__edge').evaluateAll((els) => els.map((e) => e.dataset.id));
    assert.deepEqual(ids.filter((id) => !drawn.includes(id)), []);
    assert.deepEqual(refused, []);
  });
}

await test('deleting a group in Graph throws nothing', async () => {
  const errors = [];
  const watch = (e) => errors.push(e.message);
  await open(SOURCE);
  page.on('pageerror', watch);
  await button('Graph').click();
  await page.locator('.group-header', { hasText: 'Hardware & OS Boot' }).click();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(800);
  page.off('pageerror', watch);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('plantuml-editor.graph')));
  assert.ok(!saved.nodes.some((n) => n.label === 'Hardware & OS Boot'), 'the group is still there');
  assert.deepEqual(errors, []);
});

await test('editing in Graph keeps boxes inside their groups', async () => {
  await open(SOURCE);
  await button('Graph').click();
  const box = page.locator('.react-flow__node', { hasText: 'BIOS Auto Power-On' });
  await box.locator('span, .gnode-label').first().dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('BIOS on');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('plantuml-editor.graph')));
  const node = saved.nodes.find((n) => n.label === 'BIOS on');
  assert.equal(node?.parent, 'BIOSBoot');
  const parent = saved.nodes.find((n) => n.id === 'BIOSBoot');
  assert.ok(node.x >= parent.x && node.y >= parent.y, `child at ${node.x},${node.y} is outside ${parent.x},${parent.y}`);
});

await browser.close();
process.exit(failed ? 1 : 0);
