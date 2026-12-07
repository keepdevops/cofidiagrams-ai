// One ☀ / ☾ button in the header themes the whole app, including PlantUML and
// Mermaid diagrams and their exports; printing stays light and the document is
// never rewritten. Needs the dev server and the local renderer.
// Run: SMOKE_URL=http://localhost:5180/ node test/globalTheme.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const PUML = '@startuml\nAlice -> Bob : hi\n@enduml';
const BROKEN = '@startuml\nAlice -> Bob : hi\nthis is not valid ((\n@enduml';
const MMD = 'flowchart TD\n  A[Start] --> B[End]';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
page.setDefaultTimeout(15000);

const brightness = (color) => {
  const [r, g, b] = color.match(/[\d.]+/g).map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const css = (sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);
const toggle = () => page.getByRole('button', { name: /^(☀ Light|☾ Dark)$/ });
const load = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload({ waitUntil: 'networkidle' });
};
const status = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.editor-status')?.textContent), re);
const svgStyle = () => page.evaluate(() => document.querySelector('.preview-img svg')?.getAttribute('style') || '');
const nodeFill = async () => brightness(await css('.mermaid-svg .node rect', 'fill'));
// What File ▸ Save As and Print would produce right now.
const output = (text, paper) => page.evaluate(async ([t, p]) => {
  const files = await import('/src/lib/data/fileFormats.js');
  return p ? files.renderSvg(t, '/plantuml', { paper: true }) : (await files.serialize('svg', t, '/plantuml')).blob.text();
}, [text, paper]);
const DARK_BG = /background:\s*#1E1E2E/i;

try {
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await load(PUML);
  await status('^Rendered$');

  check(await toggle().count() === 1, 'header has the theme button on the Editor tab');
  check(DARK_BG.test(await svgStyle()), 'dark: PlantUML diagram has the dark background', await svgStyle());
  check(DARK_BG.test(await output(PUML)), 'dark: PlantUML SVG export is dark');
  check(!DARK_BG.test(await output(PUML, true)), 'dark: PlantUML print stays light');

  await toggle().click();
  await page.waitForFunction(() => !/1e1e2e/i.test(document.querySelector('.preview-img svg')?.getAttribute('style') || '1e1e2e'));
  for (const sel of ['.toolbar', '.cm-editor', '.preview-pane', '.editor-status']) {
    const bg = await css(sel, 'backgroundColor');
    check(brightness(bg) > 200, `light: ${sel} is light`, bg);
  }
  check(brightness(await css('.cm-line span', 'color')) < 160, 'light: syntax colours are readable on white');
  check(await page.evaluate(() => localStorage.getItem('plantuml-editor.text')) === PUML, 'the document is not rewritten');

  await load(MMD);
  await page.waitForSelector('.mermaid-svg .node rect');
  const lightFill = await nodeFill();
  await toggle().click();
  await page.waitForFunction((was) => {
    const el = document.querySelector('.mermaid-svg .node rect');
    const [r, g, b] = (el ? getComputedStyle(el).fill : '').match(/[\d.]+/g)?.map(Number) || [];
    return el && 0.299 * r + 0.587 * g + 0.114 * b < was - 60;
  }, lightFill);
  check(lightFill > 180 && await nodeFill() < 100, 'Mermaid nodes follow the button', `light ${lightFill}`);
  check(DARK_BG.test(await output(MMD)), 'dark: Mermaid SVG export is dark');

  await load(BROKEN);
  await status('Syntax Error');
  const darkLine = await page.locator('.editor-status').innerText();
  check(DARK_BG.test(await svgStyle()), 'dark: the PlantUML error card is not a white page', await svgStyle());
  await toggle().click();
  await page.waitForFunction(() => /#FFFFFF/i.test(document.querySelector('.preview-img svg')?.getAttribute('style') || ''));
  await status('Syntax Error');
  const lightLine = await page.locator('.editor-status').innerText();
  check(/background:\s*#FFFFFF/i.test(await svgStyle()), 'light: the error card is shown as PlantUML draws it', await svgStyle());
  check(darkLine === lightLine, 'error line number is the same in both modes', `${darkLine} / ${lightLine}`);
  check(!/#33FF02|#FF0000/i.test(await page.locator('.preview-img').innerHTML()), 'error card has no green or red');
  const mark = await page.evaluate(() => getComputedStyle(document.querySelector('.editor-status'), '::before').content);
  check(mark.includes('✕'), 'an error is marked by a shape, not only a color', mark);

  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  check(await toggle().count() === 1, 'no second theme button on Graph');
  await page.reload({ waitUntil: 'networkidle' });
  check(brightness(await css('.toolbar', 'backgroundColor')) > 200, 'the choice survives a reload');
} catch (err) {
  console.error(`❌ ${err.message.split('\n')[0]}`);
  failed++;
}
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
