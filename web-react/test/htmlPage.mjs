// File ▾ → Open web page…: shows a folder's index.html with its own CSS and
// images, runs none of its scripts and asks nothing of the internet. Needs the
// dev server. Run: SMOKE_URL=http://localhost:5180/ node test/htmlPage.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const channel = process.env.PW_CHANNEL ?? 'chrome';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cari_page-'));
const write = (name, body) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), body);
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
write('site/img/a dot.png', PNG);
write('site/css/site.css', '@import "more.css";\nbody { background-image: url("../img/a%20dot.png") }');
write('site/css/more.css', 'h1 { color: rgb(1, 2, 3) }\n/* </style><b id="broke">x</b> */');
write('site/index.html', `<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://example.com/">
<link rel="stylesheet" href="css/site.css"><link rel="stylesheet" href="https://example.com/f.css"></head>
<body onload="localStorage.setItem('pwned','onload')"><h1>Hello page</h1>
<img id="local" src="img/a%20dot.png"><img id="far" src="https://example.com/i.png">
<img src="nope.png" onerror="localStorage.setItem('pwned','onerror')">
<a id="go" href="https://example.com/">away</a>
<script>localStorage.setItem('pwned','script'); document.body.append('SCRIPT RAN')</script></body></html>`);
write('blank/index.html', '<!doctype html><title>app</title><div id="root"></div><script src="/main.js"></script>');
write('none/readme.txt', 'no page here');
write('nav/index.html', '<a href="about.html">About us</a> <a href="contact.html"><img src="x.png" alt="Contact"></a>');
write('nav/about.html', '<meta http-equiv="refresh" content="30; url=index.html">');
write('nav/contact.html', '<form action="thanks.html"><button>Send it</button></form><script>location="about.html"</script>');
write('nav/thanks.html', '<p>Thanks</p>');
write('nav/node_modules/x/index.html', '<p>not part of the site</p>');

const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
const outside = [];
const errors = [];
page.on('request', (r) => { if (/^https?:/.test(r.url()) && !/\/\/(localhost|127\.0\.0\.1)[:/]/.test(r.url())) outside.push(r.url()); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());

const openFolder = async (dir) => {
  await page.getByRole('button', { name: 'File ▾' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open web page…' }).click(),
  ]);
  await chooser.setFiles(path.join(root, dir));
};
const status = page.locator('.editor-status');
const statusWith = (text) => status.filter({ hasText: text }).waitFor({ timeout: 10000 });

try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await openFolder('site');
  await statusWith('Showing site/index.html');
  const frame = page.frameLocator('iframe.page-frame');
  await frame.locator('h1').waitFor();
  await page.waitForTimeout(500);

  check(await page.locator('iframe.page-frame').getAttribute('sandbox') === '', 'the frame is fully sandboxed');
  check(await page.evaluate(() => localStorage.getItem('pwned')) === null, 'no script or event handler ran');
  const body = await frame.locator('body').innerHTML();
  check(!/<script|onerror|onload|SCRIPT RAN/i.test(body), 'scripts and handlers are removed', body);
  check(await frame.locator('#broke').count() === 0, 'CSS text cannot break out of its <style>');
  const color = await frame.locator('h1').evaluate((el) => getComputedStyle(el).color);
  check(color === 'rgb(1, 2, 3)', 'a stylesheet imported by a stylesheet applies', color);
  const bg = await frame.locator('body').evaluate((el) => getComputedStyle(el).backgroundImage);
  check(bg.includes('data:image/png'), 'a CSS url() relative to its stylesheet loads', bg);
  check(await frame.locator('#local').evaluate((el) => el.naturalWidth) === 1, 'an image with a space in its name loads');
  check(await frame.locator('#go').evaluate((el) => getComputedStyle(el).pointerEvents) === 'none', 'links cannot be clicked');
  check(outside.length === 0, 'nothing was requested from outside', outside.join(' '));
  const line = await status.innerText();
  check(line.includes('scripts off') && line.includes('2 outside files blocked') && line.includes('1 missing'), 'the status counts what is not shown', line);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'page.png') });

  await page.locator('.editor-pane .cm-content').click();
  await page.keyboard.type('x');
  await page.locator('iframe.page-frame').waitFor({ state: 'detached', timeout: 5000 });
  check(true, 'typing returns to the diagram preview');

  await openFolder('blank');
  await statusWith('empty without its scripts');
  check(await status.getAttribute('data-kind') === 'warn', 'a page that needs scripts warns instead of showing blank');

  await openFolder('nav');
  await statusWith('Showing nav/index.html');
  await page.getByRole('button', { name: 'Navigation → diagram' }).click();
  await page.locator('iframe.page-frame').waitFor({ state: 'detached', timeout: 5000 });
  const drawn = await page.locator('.editor-pane .cm-content').innerText();
  const arrows = drawn.split('\n').filter((l) => l.includes('-->'));
  const wanted = ['[*] --> index', 'about --> index : go_index', 'contact --> thanks : Send_it',
    'index --> about : About_us', 'index --> contact : Contact'];
  check(JSON.stringify([...arrows].sort()) === JSON.stringify([...wanted].sort()),
    'links, image links, forms and refreshes become arrows; scripts do not', drawn);
  check(drawn.includes('thanks has no links onward') && !drawn.includes('node_modules'), 'dead ends are noted, node_modules left out', drawn);

  await openFolder('none');
  await statusWith('no index.html');
  check(await status.getAttribute('data-kind') === 'error', 'a folder without index.html is an error');
  check(errors.length === 0, 'no page errors', errors.join(' '));
} catch (err) {
  console.error('html page test stopped:', err);
  failed++;
} finally {
  await browser.close();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
