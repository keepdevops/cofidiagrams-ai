// Command-driven headless Chrome for the running editor. Commands come from
// stdin, one per line (# comments). Used by .claude/skills/verify/SKILL.md.
//   printf 'seed /tmp/a.puml\npreview\nss home\n' | node web-react/test/drive.mjs
// Env: URL (default :5180), SHOTS (screenshot dir), TIMEOUT (ms per command,
// default 15000), PW_CHANNEL (default chrome).
// Exit 1 on the first failed command, on any uncaught page error, or if the page
// requests a non-loopback host (the editor must work air-gapped).

import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright';

const URL = process.env.URL || 'http://localhost:5180/';
const SHOTS = process.env.SHOTS || join(tmpdir(), 'cofi-shots');
const TIMEOUT = Number(process.env.TIMEOUT || 15000);
if (!(TIMEOUT > 0)) throw new Error(`TIMEOUT must be a positive number, got ${process.env.TIMEOUT}`);
const pageErrors = [];
const external = new Set();
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

mkdirSync(SHOTS, { recursive: true });
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(TIMEOUT);
page.context().on('request', (r) => {
  const u = new globalThis.URL(r.url());
  if (/^(https?|wss?):$/.test(u.protocol) && !LOOPBACK.includes(u.hostname)) external.add(u.origin);
});
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log(`  [console] ${m.text()}`); });

const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();

async function replaceEditor(text, index) {
  await page.locator('.cm-content:visible').nth(index).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
}

const commands = {
  // Load a file into the Editor tab's saved document, then reload.
  async seed(file) {
    const text = readFileSync(file, 'utf8');
    await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
    await page.reload({ waitUntil: 'networkidle' });
  },
  // `type FILE [N]`: replace the Nth visible CodeMirror document (default 0).
  async type(arg) {
    const [file, index = '0'] = arg.split(' ');
    await replaceEditor(readFileSync(file, 'utf8'), Number(index));
  },
  async tab(name) { await button(name).click(); },
  async click(name) { await button(name).click(); },
  async wait(selector) { await page.locator(selector).first().waitFor(); },
  async sleep(ms) { await page.waitForTimeout(Number(ms)); },
  async text(selector) { console.log(await page.locator(selector).first().innerText()); },
  // Pass only if the status line says Rendered and the preview SVG has `needle`.
  // PlantUML syntax errors are drawn as SVGs that repeat the source, so the SVG
  // alone proves nothing. After an edit, pass a needle unique to the new text.
  async preview(needle = '') {
    try {
      await page.waitForFunction((n) => {
        const status = document.querySelector('.editor-status');
        const svg = document.querySelector('.preview-img svg');
        return status?.textContent === 'Rendered' && !!svg && svg.textContent.includes(n);
      }, needle);
    } catch (e) {
      console.error(`preview wait failed: ${e.message.split('\n')[0]}`);
      const status = await page.evaluate(() => document.querySelector('.editor-status')?.textContent);
      throw new Error(`preview did not render "${needle}" (status line: ${status})`);
    }
  },
  async eval(js) { console.log(JSON.stringify(await page.evaluate(js))); },
  async ss(name) {
    const path = join(SHOTS, `${name}.png`);
    await page.screenshot({ path });
    console.log(`  screenshot: ${path}`);
  },
};

let failed = false;
try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  for await (const raw of createInterface({ input: process.stdin })) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [cmd] = line.split(' ', 1);
    const arg = line.slice(cmd.length + 1).trim();
    if (!commands[cmd]) throw new Error(`unknown command "${cmd}" (have: ${Object.keys(commands).join(', ')})`);
    console.log(`> ${line}`);
    await commands[cmd](arg || undefined);
  }
} catch (e) {
  console.error(`FAIL: ${e.message}`);
  failed = true;
  await commands.ss('failure').catch((err) => console.error(`screenshot failed: ${err.message}`));
}
for (const e of pageErrors) console.error(`pageerror: ${e}`);
for (const origin of external) console.error(`external request: ${origin}`);
await browser.close();
process.exit(failed || pageErrors.length || external.size ? 1 : 0);
