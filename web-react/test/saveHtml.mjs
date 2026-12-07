// File ▾ → Save As → Web page: PlantUML, Mermaid and Lean each become one
// self-contained .html with the drawing and the source, which Open reads back.
// The PlantUML server is stubbed. Needs the dev server.
// Run: SMOKE_URL=http://localhost:5180/ node test/saveHtml.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import { diagramPage } from '../src/lib/compute/htmlExport.js';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const built = diagramPage({
  svg: '<?xml version="1.0"?><?plantuml 1?><svg><text>hi</text></svg>', source: 'title <b>x</b>\nA --> B </pre><script>1</script>',
  name: 'fallback', background: 'white', color: 'black', marker: 'MARK:abc',
});
check(built.includes('<svg><text>hi</text></svg>') && !built.includes('<?'), 'the drawing is inline, without XML declarations');
check(!/<script/i.test(built) && built.includes('&lt;/pre&gt;'), 'the source is escaped');
check(built.includes('<title>&lt;b&gt;x&lt;/b&gt;</title>') && built.includes('<!--MARK:abc-->'), 'title from the diagram, source marker kept');
check(built.includes("default-src 'none'"), 'the page forbids scripts and outside loads');

const SOURCES = {
  plantuml: '@startuml\nAlice -> Bob : héllo\n@enduml\n',
  mermaid: 'flowchart TD\n  A[Start] --> B[End]\n',
  lean: 'inductive State where\n  | off\n  | on\ndef init : State := .off\ndef step : State → Nat → Option State\n  | .off, _ => some .on\n  | _, _ => none\n',
};

const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
await page.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
page.on('dialog', (d) => d.accept());
await page.route(/\/(svg|png)\/[^/]+$/, (route) => route.fulfill({
  contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' },
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><text y="20">stub drawing</text></svg>',
}));
const seed = async (source) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), source);
  await page.reload({ waitUntil: 'networkidle' });
};

try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  for (const [kind, source] of Object.entries(SOURCES)) {
    await seed(source);
    // PlantUML and Mermaid use the toolbar button, Lean the File menu.
    let save = page.getByRole('button', { name: 'Save HTML' });
    if (kind === 'lean') {
      await page.getByRole('button', { name: 'File ▾' }).click();
      await page.locator('.filemenu-pop select').selectOption('html');
      save = page.getByRole('button', { name: 'Save As', exact: true });
    }
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    const html = fs.readFileSync(await download.path(), 'utf8');
    check(download.suggestedFilename() === 'untitled.html' && html.includes('<svg'), `${kind}: saved as a page with a drawing`);
    await page.locator('.editor-status', { hasText: 'untitled.html' }).waitFor();
    check(!(await page.locator('.filename').innerText()).includes('.html'), `${kind}: the document stays what it was`);

    await seed('');
    await page.getByRole('button', { name: 'File ▾' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu-item', { hasText: '⌘O' }).click()]);
    await chooser.setFiles({ name: 'back.html', mimeType: 'text/html', buffer: Buffer.from(html) });
    await page.locator('.filename', { hasText: 'back.html' }).waitFor();
    await page.waitForTimeout(300);
    const text = await page.evaluate(() => localStorage.getItem('plantuml-editor.text'));
    check(text === source, `${kind}: Open reads the same source back`, JSON.stringify(text));
  }
} catch (err) {
  console.error('save as web page test stopped:', err);
  failed++;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
