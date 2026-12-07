// File ▾ → Save As → Website: sends the state diagram to the bridge and saves the
// zip it returns, leaving the document alone. The bridge is stubbed. Needs the
// dev server. Run: SMOKE_URL=http://localhost:5180/ node test/siteSave.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};
const STATE = '@startuml\n[*] --> Home\nHome --> About : about\n@enduml';
const SEQUENCE = '@startuml\nAlice -> Bob : hi\n@enduml';

const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
// No native picker: the file is downloaded, which the test can read.
await page.addInitScript(() => { delete window.showSaveFilePicker; });
const sent = [];
await page.route('**/api/site', async (route) => {
  sent.push(route.request().postDataJSON().text);
  await route.fulfill({ json: { zip: Buffer.from('PK-zip-bytes').toString('base64'), pages: 2, warnings: [] } });
});
const status = page.locator('.editor-status');
const saveWebsite = async (source) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), source);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'File ▾' }).click();
  await page.locator('.filemenu-pop select').selectOption('site');
  await page.getByRole('button', { name: 'Save As', exact: true }).click();
};

try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  const [download] = await Promise.all([page.waitForEvent('download'), saveWebsite(STATE)]);
  check(download.suggestedFilename() === 'untitled.zip', 'saved as a .zip', download.suggestedFilename());
  check(fs.readFileSync(await download.path(), 'utf8') === 'PK-zip-bytes', 'the file holds the bridge\'s bytes');
  check(sent[0] === STATE, 'the state diagram was sent', sent[0]);
  await status.filter({ hasText: '2 page(s)' }).waitFor();
  check(await page.locator('.filename').innerText().then((t) => t.includes('untitled') && !t.includes('.zip')), 'the document is unchanged');

  await saveWebsite(SEQUENCE);
  await status.filter({ hasText: 'needs a state diagram' }).waitFor();
  check(sent.length === 1, 'a sequence diagram is refused without asking the bridge');
} catch (err) {
  console.error('website save test stopped:', err);
  failed++;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
