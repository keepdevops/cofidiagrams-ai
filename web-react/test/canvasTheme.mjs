// Dark/light on the Graph and Designer screens: the header's choice recolors the
// whole screen (bar, canvas, nodes) and the exported image's background.
// Run: SMOKE_URL=http://localhost:5180/ node test/canvasTheme.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
let failed = 0;
const pass = (m) => console.log('✅ ' + m);
const fail = (m) => { failed++; console.log('❌ ' + m); };

const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
await page.goto(URL);
await page.evaluate(() => {
  localStorage.removeItem('plantuml-editor.canvasTheme');
  localStorage.setItem('plantuml-editor.text', '@startuml\n[*] --> Idle\nIdle --> Busy : go\n@enduml');
});
await page.reload();

// Brightness (0..255) of an element's computed color property.
const lum = (sel, prop) => page.evaluate(([s, p]) => {
  const c = getComputedStyle(document.querySelector(s))[p].match(/[\d.]+/g).map(Number);
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}, [sel, prop]);
const toggle = () => page.getByRole('button', { name: /^(☀ Light|☾ Dark)$/ });

// --- Graph -------------------------------------------------------------------
await page.getByRole('button', { name: 'Graph', exact: true }).click();
await page.getByRole('button', { name: '↻ Import from editor' }).click();
await page.locator('.gnode').first().waitFor();
if (await lum('.graphview', 'backgroundColor') > 100) fail('A: Graph should start dark');
else if ((await toggle().innerText()) !== '☀ Light') fail('A: dark mode should offer "☀ Light"');
else pass('A: Graph starts dark and offers ☀ Light');

await toggle().click();
const bgL = await lum('.graphview', 'backgroundColor');
const nodeBg = await lum('.gnode', 'backgroundColor');
const nodeFg = await lum('.gnode', 'color');
const barFg = await lum('.graphview button', 'color');
if (bgL < 200 || nodeBg < 200) fail(`B: light Graph not light (screen ${bgL}, node ${nodeBg})`);
else if (nodeFg > 120 || barFg > 120) fail(`B: text not dark on light (node ${nodeFg}, bar ${barFg})`);
else if ((await toggle().innerText()) !== '☾ Dark') fail('B: light mode should offer "☾ Dark"');
else pass('B: ☀ Light recolors the Graph screen, nodes and bar');

const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export SVG' }).click()]);
const svg = fs.readFileSync(await dl.path(), 'utf8');
if (/#2f3147|rgb\(47, 49, 71\)/i.test(svg)) fail('C: light export still has the dark background');
else pass('C: exported image uses the light background');

// --- Designer shares the choice, and switching back works ---------------------
await page.getByRole('button', { name: 'Designer', exact: true }).click();
await page.locator('.designer').waitFor();
if (await lum('.designer', 'backgroundColor') < 200) fail('D: Designer did not pick up the light choice');
else if (await lum('.palette', 'backgroundColor') < 200) fail('D: Designer palette still dark');
else pass('D: Designer is light too (shared choice)');

await toggle().click();
if (await lum('.designer', 'backgroundColor') > 100) fail('E: ☾ Dark did not darken the Designer');
else pass('E: ☾ Dark switches back');

await page.reload();
await page.getByRole('button', { name: 'Graph', exact: true }).click();
await page.locator('.graphview').waitFor();
if (await lum('.graphview', 'backgroundColor') > 100) fail('F: dark choice not kept after reload');
else pass('F: the choice is saved across reloads');

// --- the same choice covers the rest of the app --------------------------------
await toggle().click();
await page.getByRole('button', { name: 'Editor', exact: true }).click();
if (await lum('.toolbar', 'backgroundColor') < 200) fail('G: light choice did not reach the app toolbar');
else pass('G: the app chrome follows too');
await page.evaluate(() => localStorage.removeItem('plantuml-editor.canvasTheme'));

await browser.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
