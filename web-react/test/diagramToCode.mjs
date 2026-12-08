// Code tab ▸ Diagram → code against the real bridge. Needs the app and the Lean
// checker running. Run: SMOKE_URL=http://localhost:5181/ SHOTS=dir node test/diagramToCode.mjs
// LEAN=off expects the checker to be stopped.
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const SHOTS = process.env.SHOTS;
const leanOn = process.env.LEAN !== 'off';
const channel = process.env.PW_CHANNEL ?? 'chrome';
const STATE = '@startuml\ntitle Door\n[*] --> Closed\nClosed --> Open : push [unlocked] / creak\n'
  + 'Open --> Closed : push\nClosed --> Locked : lock\nLocked --> Closed : unlock\n@enduml';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, acceptDownloads: true });
await page.addInitScript(() => { delete window.showSaveFilePicker; });
const side = page.locator('.code-side:visible');
const status = side.locator('.statusbar');
const generate = async (language) => {
  await side.locator('select').selectOption(language);
  await side.getByRole('button', { name: 'Generate', exact: true }).click();
  await side.locator('.statusbar[data-kind=info]').waitFor({ state: 'detached', timeout: 200000 });
  return [await status.getAttribute('data-kind'), await status.innerText()];
};
const open = async (diagram) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), diagram);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Code', exact: true }).click();
  await page.getByRole('button', { name: 'Diagram → code' }).first().click();
};

try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await open(STATE);
  for (const language of ['python', 'cpp', 'rust', 'go', 'bash']) {
    const [kind, text] = await generate(language);
    const want = leanOn ? ['ok', /Checked: (\d+) of \1 .*Lean confirmed/] : ['warn', /Checked: .*Lean did not confirm/];
    check(kind === want[0] && want[1].test(text), `${language}: ${text}`, `kind=${kind}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-${language}.png` });
  }
  const [download] = await Promise.all([page.waitForEvent('download'),
    side.getByRole('button', { name: 'Save', exact: true }).click()]);
  check(download.suggestedFilename() === 'door.sh', 'saved under the title', download.suggestedFilename());
  check(fs.readFileSync(await download.path(), 'utf8').startsWith('#!/usr/bin/env bash'), 'the file is the code');

  await side.locator('select').selectOption('go');
  check(/Generate again/.test(await status.innerText()), 'changing the language drops the old verdict');

  await open('@startuml\n[*] --> A\nA --> B : go\nA --> C : go\n@enduml');
  const [kind, text] = await generate('python');
  check(kind === 'error' && /line 4: two arrows/.test(text), `refusal: ${text}`);
  check(await side.getByRole('button', { name: 'Save', exact: true }).isDisabled(), 'nothing to save after a refusal');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-refused.png` });

  await page.getByRole('button', { name: 'Code → diagram' }).first().click();
  check(await page.locator('.code-side:visible').getByRole('button', { name: 'Generate ✦' }).isVisible(), 'code → diagram still there');
} catch (err) {
  console.error('diagram to code drive stopped:', err);
  failed++;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
