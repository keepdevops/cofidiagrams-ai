// File ▾ → Print… (and ⌘/Ctrl+P) prints only the rendered diagram, not the app:
//   A) PlantUML: the print document holds the server-rendered SVG, titled with the file name.
//   B) Mermaid: rendered with a light (paper) theme, not the dark editor theme.
//   C) Empty editor: a warning, and nothing is printed.
//   D) A diagram the renderer rejects: a loud error status, nothing printed.
// window.print in the print frame is replaced by a recorder, so no dialog opens.
// Run: SMOKE_URL=http://localhost:5180/ node test/print.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome'; // empty in CI → bundled chromium
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const pass = (m) => console.log('✅ ' + m);

const page = await browser.newPage();
await page.addInitScript(() => {
  window.__prints = [];
  const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    get() {
      const w = desc.get.call(this);
      if (w && !w.__recorded) {
        w.__recorded = true;
        w.print = () => window.__prints.push({ title: w.document.title, html: w.document.body.innerHTML });
      }
      return w;
    },
  });
});
await page.goto(URL);

const statusText = () => page.locator('footer.statusbar:visible').first().innerText();
const editor = page.locator('.cm-content:visible').first();
async function setText(t) {
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  if (t) await editor.fill(t);
}
async function printViaMenu() {
  await page.click('button:has-text("File ▾")');
  await page.click('.menu-item:has-text("Print")');
}
const prints = () => page.evaluate(() => window.__prints);
async function waitPrints(n) {
  for (let i = 0; i < 40 && (await prints()).length < n; i++) await page.waitForTimeout(250);
  return prints();
}

// --- A: PlantUML via the menu -------------------------------------------------
await setText('@startuml\nAlice -> Bob : hello\n@enduml');
await printViaMenu();
let p = await waitPrints(1);
if (p.length !== 1) fail(`A: expected one print, got ${p.length}`);
else if (!p[0].html.includes('<svg') || !p[0].html.includes('Alice')) fail('A: print document lacks the diagram SVG');
else if (p[0].html.includes('cofidiagrams')) fail('A: print document includes the app chrome');
else pass(`A: printed only the diagram (title "${p[0].title}")`);
if (!/print/i.test(await statusText())) fail(`A: status should mention printing, got "${await statusText()}"`);

// --- A2: keyboard shortcut ------------------------------------------------------
await page.keyboard.press('ControlOrMeta+p');
p = await waitPrints(2);
if (p.length !== 2) fail(`A2: ⌘/Ctrl+P should print the diagram, got ${p.length} prints`);
else pass('A2: ⌘/Ctrl+P prints the diagram');

// --- B: Mermaid uses a light theme -------------------------------------------
await setText('flowchart LR\n  A[Start] --> B[Done]');
await printViaMenu();
p = await waitPrints(3);
if (p.length !== 3) fail(`B: expected a third print, got ${p.length}`);
else if (!p[2].html.includes('Start')) fail('B: Mermaid diagram missing from print');
else if (/#1f2020/i.test(p[2].html) || !/#ececff/i.test(p[2].html)) fail('B: Mermaid printed with the dark theme');
else pass('B: Mermaid printed with a light theme');

// --- E: the live Mermaid preview keeps its dark theme after a light print --------
await setText('flowchart LR\n  P[Preview] --> Q[Again]');
await page.waitForTimeout(2000);
const previewSvg = await page.locator('svg:visible').filter({ hasText: 'Preview' }).first().evaluate((e) => e.outerHTML);
if (/#ececff/i.test(previewSvg)) fail('E: the live Mermaid preview turned light after printing');
else pass('E: the live Mermaid preview stays dark after printing');

// --- F: Lean prints the state machine it describes ---------------------------------
await setText('namespace M\ninductive State where\n  | idle\n  | busy\ndef init : State := .idle\n'
  + 'def step : State → Event → Option State\n  | .idle, .go => some .busy\n  | _, _ => none\nend M');
await page.waitForTimeout(1500);
const before = (await prints()).length;
await printViaMenu();
p = await waitPrints(before + 1);
if (p.length !== before + 1) fail('F: Lean did not print');
else if (!p[before].html.includes('busy') || !p[before].html.includes('<svg')) fail('F: Lean print lacks the drawn diagram');
else pass('F: Lean prints the state machine it describes');

// --- C: empty editor ------------------------------------------------------------
await setText('');
const beforeC = (await prints()).length;
await printViaMenu();
await page.waitForTimeout(500);
if ((await prints()).length !== beforeC) fail('C: empty editor still printed');
else if (!/nothing to print/i.test(await statusText())) fail(`C: expected "Nothing to print", got "${await statusText()}"`);
else pass('C: empty editor warns, prints nothing');

// --- D: render failure ------------------------------------------------------------
await setText('@startuml\nthis is ( not valid\n@enduml');
await page.waitForTimeout(2500); // let the live preview report its own error first
const beforeD = (await prints()).length;
await printViaMenu();
await page.waitForTimeout(1500);
if ((await prints()).length !== beforeD) fail('D: broken diagram still printed');
else if (!/print failed/i.test(await statusText())) fail(`D: expected "Print failed…", got "${await statusText()}"`);
else pass('D: broken diagram gives a loud error, prints nothing');

await browser.close();
