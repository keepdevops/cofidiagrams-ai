// Save As names the file from the File menu's Name field, in both paths:
//   A) File System Access API (Chrome): suggestedName reaches the native picker.
//   B) No FS API (Safari/Firefox): a download with that name + a status saying so.
// Run: SMOKE_URL=http://localhost:5180/ node test/saveAs.mjs
import { chromium } from 'playwright';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome'; // empty in CI → bundled chromium
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const fail = (m) => { console.log('❌ ' + m); process.exitCode = 1; };
const pass = (m) => console.log('✅ ' + m);

async function saveAs(page, name) {
  await page.click('button:has-text("File ▾")');
  await page.fill('.menu-saveas-name', name);
  await page.click('.menu-saveas button:has-text("Save As")');
}

const statusText = (page) => page.locator('footer.statusbar:visible').first().innerText();

// --- A: native picker -------------------------------------------------------
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    window.__picked = [];
    window.showSaveFilePicker = async (opts) => {
      window.__picked.push(opts.suggestedName);
      return {
        name: opts.suggestedName,
        createWritable: async () => ({ write: async () => {}, close: async () => {} }),
      };
    };
  });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'networkidle' });
  await saveAs(page, 'esp32-cam');
  await page.waitForFunction(() => window.__picked.length > 0, null, { timeout: 5000 })
    .catch((err) => console.error('picker never called:', err.message));
  const picked = await page.evaluate(() => window.__picked);
  picked[0] === 'esp32-cam.puml' ? pass(`picker got ${picked[0]}`) : fail(`picker got ${JSON.stringify(picked)}`);
  const shown = await page.locator('.filename').innerText();
  shown.includes('esp32-cam.puml') ? pass(`title shows ${shown}`) : fail(`title shows ${shown}`);
  const st = await statusText(page);
  /Saved esp32-cam\.puml/.test(st) ? pass(`status: ${st}`) : fail(`status: ${st}`);

  // Cancel → visible feedback, not silence.
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => { throw new DOMException('cancelled', 'AbortError'); };
  });
  await saveAs(page, 'other');
  await page.waitForTimeout(300);
  const st2 = await statusText(page);
  /cancelled/i.test(st2) ? pass(`cancel status: ${st2}`) : fail(`cancel status: ${st2}`);
  await ctx.close();
}

// --- B: download fallback (no FS API) ---------------------------------------
{
  const ctx = await browser.newContext({ acceptDownloads: true });
  await ctx.addInitScript(() => {
    delete window.showSaveFilePicker;
    delete window.showOpenFilePicker;
    delete Window.prototype.showSaveFilePicker;
    delete Window.prototype.showOpenFilePicker;
  });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'networkidle' });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), saveAs(page, 'my diagram')]);
  const got = dl.suggestedFilename();
  got === 'my diagram.puml' ? pass(`download named ${got}`) : fail(`download named ${got}`);
  const st = await statusText(page);
  /Downloaded my diagram\.puml/.test(st) ? pass(`status: ${st}`) : fail(`status: ${st}`);
  await ctx.close();
}

await browser.close();
