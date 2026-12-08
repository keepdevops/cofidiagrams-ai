// Shared page and helpers for the code bar's browser checks.
import { chromium } from 'playwright';

export const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
export const SHOTS = process.env.SHOTS;
export const leanOn = process.env.LEAN !== 'off';
const channel = process.env.PW_CHANNEL ?? 'chrome';
export const checks = { passed: 0, failed: 0 };
export const pass = (ok, name, detail = '') => {
  checks[ok ? 'passed' : 'failed']++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

export const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
export const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
await page.addInitScript(() => { delete window.showSaveFilePicker; });
await page.goto(URL, { waitUntil: 'networkidle' });

export const dock = page.locator('.code-dock');
export const checkText = page.locator('.dock-check');
export const button = (name) => page.getByRole('button', { name, exact: true }).first();
export const seed = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload({ waitUntil: 'networkidle' });
};
export const stored = () => page.evaluate(() => localStorage.getItem('plantuml-editor.text'));
export const typeInEditor = async (text) => {
  await page.locator('.editor-pane .cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
};
export const says = async (words) => {
  await checkText.filter({ hasText: words }).waitFor({ timeout: 15000 });
};
export const finish = async () => {
  await browser.close();
  console.log(`${checks.passed} passed, ${checks.failed} failed`);
  process.exit(checks.failed ? 1 : 0);
};

const arrows = (names) => ['Booting --> MainLoop', `MainLoop --> Idle${names[0]}`, 'Idle --> Capturing', 'Capturing --> MainLoop',
  `MainLoop --> Streaming${names[1]}`, 'Streaming --> MainLoop', `MainLoop --> Error${names[2]}`, 'Error --> MainLoop',
  `MainLoop --> Rebooting${names[3]}`, 'Rebooting --> Booting'];
const mainloop = (names) => `@startuml\ntop to bottom direction\n[*] --> Booting\n\n${arrows(names).join('\n')}\n@enduml`;
export const UNNAMED = mainloop(['', '', '', '']);
export const NAMED = mainloop([' : toIdle', ' : toStreaming', ' : toError', ' : toRebooting']);
export const DOOR = '@startuml\ntitle Door\n[*] --> Closed\nClosed --> Open : push [unlocked] / creak\n'
  + 'Open --> Closed : push\nClosed --> Locked : lock\nLocked --> Closed : unlock\n@enduml';
