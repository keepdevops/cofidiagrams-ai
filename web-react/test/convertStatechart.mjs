// Fix / Convert → "Diagram → Lean 4 + statechart": the Lean output comes with
// the statechart drawn from it, which follows edits to the Lean; diagrams with
// no states get a clear message, not a chart. Needs the editor + bridge + render.
// Run: SMOKE_URL=http://localhost:5180/ node test/convertStatechart.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
let failed = 0;
const pass = (m) => console.log('✅ ' + m);
const fail = (m) => { failed++; console.log('❌ ' + m); };

const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 850 } });
page.on('pageerror', (e) => fail('page error: ' + e.message));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.click('.seg button:has-text("Fix / Convert")');
const modeSel = page.locator('.convert-bar label:has-text("Mode") select');
const label = await modeSel.locator('option[value="lean"]').innerText();
if (!/statechart/i.test(label)) fail(`A: mode label "${label}" doesn't mention the statechart`);
else pass(`A: mode reads "${label}"`);
await modeSel.selectOption('lean');

const setSource = async (text) => {
  await page.locator('.convert-col:has(.convert-col-head:has-text("Source")) .cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
};
const convert = async (text) => {
  await setSource(text);
  await page.click('.convert-bar button:has-text("Convert to Lean")');
  await page.waitForFunction(() => !document.querySelector('.convert-bar button[disabled]'), null, { timeout: 30000 });
  await page.waitForTimeout(300);
};
const chartText = async () => {
  await page.locator('.lean-chart svg').first().waitFor({ timeout: 15000 });
  return page.locator('.lean-chart svg').first().textContent();
};

await convert('@startuml\n[*] --> Idle\nIdle --> Busy : go\nBusy --> Idle : done\n@enduml');
try {
  const t = await chartText();
  if (!['Idle', 'Busy', 'go'].every((w) => t.toLowerCase().includes(w.toLowerCase()))) fail(`B: chart lacks states/events: ${t.slice(0, 120)}`);
  else pass('B: the statechart is drawn next to the Lean output');
} catch { fail('B: no statechart after Convert to Lean'); }

// Editing the Lean redraws the chart.
const out = page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .cm-content');
const lean = await out.innerText();
const edited = lean.replace(/\| \.busy, \.done => some \.idle/, '| .busy, .done => some .idle\n  | .busy, .zap => some .busy');
if (edited === lean) fail('C: could not find the step arm to edit');
else {
  await out.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(edited);
  await page.waitForFunction(() => document.querySelector('.lean-chart svg')?.textContent.includes('zap'), null, { timeout: 15000 })
    .then(() => pass('C: editing the Lean redraws the statechart'), () => fail('C: chart did not follow the Lean edit'));
}

// Hide / show.
await page.click('.lean-chart button:has-text("Hide")');
if (await page.locator('.lean-chart svg').count()) fail('D: Hide left the chart');
else {
  await page.click('.lean-chart button:has-text("Show")');
  await page.locator('.lean-chart svg').first().waitFor({ timeout: 15000 })
    .then(() => pass('D: the statechart can be hidden and shown'), () => fail('D: Show did not bring it back'));
}

// No states → a clear message, and no stale chart.
await convert('@startuml\nAlice -> Bob : hi\n@enduml');
const status = await page.locator('.convert .statusbar').innerText();
if (!/state diagram/i.test(status)) fail(`E: unclear message for a sequence diagram: ${status}`);
else if (await page.locator('.lean-chart svg').count()) fail('E: old chart still shown');
else pass('E: a sequence diagram gets a clear message and no chart');

await page.screenshot({ path: '../scripts/.playwright-mcp/convert-statechart.png' });
// The statechart window's top edge drags up and down; the size is remembered.
await convert('@startuml\n[*] --> Idle\nIdle --> Busy : go\nBusy --> Idle : done\n@enduml');
const chartHeight = () => page.locator('.lean-chart').evaluate((e) => e.getBoundingClientRect().height);
const dragBy = async (dy) => {
  const box = await page.locator('.lean-chart-gutter').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 5 });
  await page.mouse.up();
};
try {
  const start = await chartHeight();
  await dragBy(-120);
  const taller = await chartHeight();
  await dragBy(200);
  const shorter = await chartHeight();
  if (Math.abs(taller - start - 120) > 8 || Math.abs(taller - shorter - 200) > 8) fail(`R1: drag gave ${start} → ${taller} → ${shorter}`);
  else pass('R1: the statechart window drags up and down');
  await dragBy(2000);
  const smallest = await chartHeight();
  await dragBy(-2000);
  const code = await page.locator('.convert-col:has(.convert-col-head:has-text("Output")) .convert-edit').evaluate((e) => e.getBoundingClientRect().height);
  if (smallest < 60 || code < 60) fail(`R2: a window can be dragged out of sight (chart ${smallest}, code ${code})`);
  else pass('R2: neither window can be dragged out of sight');
  const kept = await chartHeight();
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('.seg button:has-text("Fix / Convert")');
  await modeSel.selectOption('lean');
  await convert('@startuml\n[*] --> Idle\nIdle --> Busy : go\nBusy --> Idle : done\n@enduml'); // same diagram: same room
  if (Math.abs(await chartHeight() - kept) > 8) fail('R3: the size was not remembered');
  else pass('R3: the size is remembered');
  await page.locator('.lean-chart-gutter').dblclick();
  if (Math.abs(await chartHeight() - start) > 8) fail('R4: double-click did not reset');
  else pass('R4: double-click resets the size');
  await page.click('.lean-chart button:has-text("Hide")');
  if (await page.locator('.lean-chart-gutter').count() || await chartHeight() > 60) fail('R5: hidden chart still takes room');
  else pass('R5: Hide still collapses it');
  await page.click('.lean-chart button:has-text("Show")');
} catch (err) { fail('R: ' + err.message.split('\n')[0]); }

await browser.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
