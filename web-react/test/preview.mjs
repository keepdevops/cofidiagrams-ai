// Preview fail-loudly: mocked /plantuml/svg responses must show SVG or an
// error panel — never the empty placeholder. Run: SMOKE_URL=... node test/preview.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#7aa2f7"/></svg>';
const HTML = '<!DOCTYPE html><html><body>index</body></html>';

const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };

async function run(name, fulfill, check) {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript(() => { localStorage.removeItem('plantuml-editor.text'); });
  await page.route('**/api/health', (r) => r.fulfill({ json: { ok: true, agent: 'test.json', matrix_url: 'x' } }));
  await page.route('**/plantuml/**', fulfill);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.toolbar', { timeout: 8000 });
  await page.waitForTimeout(800); // Preview debounce
  try {
    await check(page);
    console.log('✅', name);
  } catch (err) {
    fail(`${name}: ${err.message.split('\n')[0]}`);
  }
  await page.close();
}

await run('HTML 200 → error panel', (r) => r.fulfill({
  status: 200, contentType: 'text/html', body: HTML,
}), async (page) => {
  const err = page.locator('.preview-error');
  await err.waitFor({ timeout: 4000 });
  const text = await err.innerText();
  if (!/HTML not SVG/i.test(text)) throw new Error(`unexpected error text: ${text}`);
  if (await page.locator('.preview-empty').count()) throw new Error('empty placeholder still visible');
  if (await page.locator('.preview-img').count()) throw new Error('svg shown for HTML body');
});

await run('SVG 200 → diagram', (r) => r.fulfill({
  status: 200, contentType: 'image/svg+xml', body: SVG,
}), async (page) => {
  await page.locator('.preview-img').waitFor({ timeout: 4000 });
  if (await page.locator('.preview-error').count()) throw new Error('error panel on good SVG');
  if (await page.locator('.preview-empty').count()) throw new Error('empty placeholder on good SVG');
  const status = await page.locator('.editor-status').innerText();
  if (!/Rendered/i.test(status)) throw new Error(`status: ${status}`);
});

await run('SVG 400 → error diagram + status', (r) => r.fulfill({
  status: 400,
  contentType: 'image/svg+xml',
  headers: {
    'X-PlantUML-Diagram-Error': 'Syntax Error?',
    'X-PlantUML-Diagram-Error-Line': '3',
  },
  body: SVG,
}), async (page) => {
  await page.locator('.preview-img').waitFor({ timeout: 4000 });
  const status = await page.locator('.editor-status').innerText();
  if (!/Syntax Error\?/.test(status) || !/line 3/.test(status)) {
    throw new Error(`status missing plantuml error: ${status}`);
  }
  if (await page.locator('.preview-empty').count()) throw new Error('empty placeholder on 400 SVG');
});

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('✅ preview fail-loudly cases');
