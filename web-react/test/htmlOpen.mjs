// Opening a saved web page finds the diagrams in it. Needs the app and the
// renderer. Run: SMOKE_URL=http://localhost:5180/ node test/htmlOpen.mjs
import { chromium } from 'playwright';
import { encodePlantUml } from '../src/lib/compute/encoder.js';
import { MERCAT, STATE } from './svgFixtures.mjs';

const URL_ = process.env.SMOKE_URL || 'http://localhost:5180/';
const RENDER = process.env.RENDER_URL || 'http://127.0.0.1:8079';
let failed = 0;
const pass = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : `\n${extra}`}`); };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
const outside = [];
page.on('request', (r) => { if (!/^(http:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(r.url())) outside.push(r.url()); });
await page.goto(URL_);
const stored = () => page.evaluate(() => localStorage.getItem('plantuml-editor.text') || '');

const mermaidDrawn = await page.evaluate(async (s) => {
  const m = (await import('/node_modules/.vite/deps/mermaid.js')).default;
  m.initialize({ startOnLoad: false });
  return (await m.render('inpage', s)).svg;
}, STATE);
const own = '@startuml\nA -> B : drawn\n@enduml';
const plantumlDrawn = await (await fetch(`${RENDER}/svg/${await encodePlantUml(own)}`)).text();
const linked = '@startuml\nC -> D : linked\n@enduml';
const icon = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';

const MANY = `<!doctype html><html><head><title>t</title></head><body>${icon}
<h2>Drawn by PlantUML</h2>${plantumlDrawn.replace(/^<\?xml[^>]*>/, '')}
<h2>Drawn by Mermaid</h2><div class="mermaid">${mermaidDrawn}</div>
<h2>Drawn by mercat</h2>${MERCAT}
<pre class="mermaid">flowchart LR
  X--&gt;Y</pre>
<pre><code class="language-plantuml">@startuml
E -> F : typed
@enduml</code></pre>
<img src="https://www.plantuml.com/plantuml/png/${await encodePlantUml(linked)}">
<img src="data:image/svg+xml;base64,${Buffer.from(plantumlDrawn.replace('drawn', 'x')).toString('base64')}">
<img src="pictures/other.svg">
<script>window.parent.__ran = true</script><img src="x" onerror="window.__ran = true"></body></html>`;

async function open(name, html) {
  await page.evaluate(() => localStorage.setItem('plantuml-editor.text', ''));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^File/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.menu-item', { hasText: /^Open…/ }).click();
  await (await chooser).setFiles({ name, mimeType: 'text/html', buffer: Buffer.from(html) });
}
const picker = page.getByRole('dialog', { name: 'Diagrams in this page' });

await open('many.html', MANY);
await picker.waitFor({ timeout: 8000 }).catch((err) => pass(false, 'a list of diagrams appears', err.message));
const items = picker.locator('li button');
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
pass(await items.count() === 6, 'six diagrams listed (the icon is not one)', await picker.innerText().catch(() => ''));
pass(/1 separate \.svg file\(s\) not read/.test(await picker.innerText()) && !(await picker.innerText()).includes('▲'), 'a linked picture file is mentioned, not flagged', await picker.innerText());
const pick = async (words) => {
  await open('many.html', MANY);
  await items.filter({ hasText: words }).first().click();
  await page.waitForTimeout(500);
  return stored();
};
pass(await pick('A -> B : drawn') === own, 'inline PlantUML drawing: exact source', await stored());
pass((await pick('Waiting for work')).includes('Idle --> Busy : go [ready] / start'), 'inline Mermaid drawing: rebuilt', await stored());
pass((await pick('Normal Operation')).includes('state "Normal Operation" as Op'), 'inline mercat drawing: rebuilt', await stored());
pass(await pick('flowchart LR') === 'flowchart LR\n  X-->Y', 'Mermaid text in the page: as written', await stored());
pass((await pick('E -> F : typed')).includes('E -> F : typed'), 'PlantUML text in the page', await stored());
pass(await pick('C -> D : linked') === linked, 'PlantUML picture link: source from the address', await stored());
pass(!outside.length && !await page.evaluate(() => window.__ran), 'nothing fetched from outside, no page script run', outside.join(' '));

await open('one.html', `<p>x</p><pre>@startuml\nG -> H : only\n@enduml</pre>`);
await page.waitForTimeout(800);
pass((await stored()).includes('G -> H : only') && await picker.count() === 0, 'one diagram: opened without asking', await stored());

await open('none.html', `<p>just words</p>${icon}`);
await page.waitForTimeout(800);
pass((await page.locator('body').innerText()).includes('no diagram'), 'no diagram: says so', (await page.locator('body').innerText()).slice(-200));

const foreign = '<svg viewBox="0 0 90 90"><rect width="40" height="20"/><text>Start</text><text>Stop</text></svg>';
await open('other.html', `<p>x</p>${icon}${foreign}`);
await page.waitForTimeout(800);
const told = await page.locator('body').innerText();
pass(/1 picture\(s\) not read: a drawing from another tool/.test(told), 'a drawing from another tool is reported, the icon is not', told.slice(-250));

await open('many.html', MANY);
await picker.waitFor();
const before = await stored();
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
pass(await picker.count() === 0 && await stored() === before, 'Escape closes the list and changes nothing', await stored());

await page.getByRole('button', { name: 'Fix / Convert' }).click();
const load = page.waitForEvent('filechooser');
await page.getByRole('button', { name: 'Load', exact: true }).click();
await (await load).setFiles({ name: 'many.html', mimeType: 'text/html', buffer: Buffer.from(MANY) });
await page.waitForTimeout(1500);
const options = await page.locator('.convert-bar label', { hasText: 'Block' }).locator('option').count().catch(() => 0);
pass(options === 6, 'Fix / Convert: all six as blocks to choose from', `blocks=${options}`);

await browser.close();
process.exit(failed ? 1 : 0);
