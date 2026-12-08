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
// Hold each request a moment, so the progress bar can be seen.
await page.route('**/api/code', async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
const side = page.locator('.code-side:visible');
const saveButton = () => side.getByRole('button', { name: 'Save code', exact: true });
const status = side.locator('.statusbar');
const generate = async (language) => {
  await side.locator('select').selectOption(language);
  await side.getByRole('button', { name: 'Generate', exact: true }).click();
  await side.locator('progress').waitFor({ timeout: 5000 });
  await side.locator('.statusbar[data-kind=info]').waitFor({ state: 'detached', timeout: 200000 });
  check(await side.locator('progress').count() === 0, `${language}: progress bar gone when done`);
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
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), STATE);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '→ Code', exact: true }).click();
  await side.getByRole('button', { name: 'Generate', exact: true }).waitFor();
  check(await side.locator('.cm-content').first().innerText().then((t) => t.includes('Closed --> Open')),
    '→ Code opens Diagram → code with the editor\'s diagram');
  check(await saveButton().isDisabled(), 'nothing to save before generating');
  for (const language of ['python', 'cpp', 'rust', 'go', 'bash']) {
    const [kind, text] = await generate(language);
    const want = leanOn ? ['ok', /Checked: (\d+) of \1 .*Lean confirmed/] : ['warn', /Checked: .*Lean did not confirm/];
    check(kind === want[0] && want[1].test(text), `${language}: ${text}`, `kind=${kind}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-${language}.png` });
  }
  await page.getByRole('button', { name: 'Editor', exact: true }).click();
  await page.getByRole('button', { name: 'Code', exact: true }).click();
  check(await saveButton().isEnabled(), 'the code survives a trip to another tab');
  const [download] = await Promise.all([page.waitForEvent('download'), saveButton().click()]);
  check(download.suggestedFilename() === 'door.sh', 'saved under the title', download.suggestedFilename());
  check(fs.readFileSync(await download.path(), 'utf8').startsWith('#!/usr/bin/env bash'), 'the file is the code');

  await page.getByRole('button', { name: 'Editor', exact: true }).click();
  await page.locator('.cm-content:visible').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('@startuml\n[*] --> Other\n@enduml');
  await page.getByRole('button', { name: '→ Code', exact: true }).click();
  await status.filter({ hasText: 'Generate again' }).waitFor({ timeout: 5000 }).catch((err) => console.error('status never changed:', err.message.split('\n')[0]));
  const after = await status.innerText();
  check(/Generate again/.test(after), '→ Code with a new diagram marks the old code out of date', after);

  await side.locator('select').selectOption('go');
  check(/Generate again/.test(await status.innerText()), 'changing the language drops the old verdict');

  await open('@startuml\n[*] --> A\nA --> B : go\nA --> C : go\n@enduml');
  const [kind, text] = await generate('python');
  check(kind === 'error' && /line 4: two arrows/.test(text), `refusal: ${text}`);
  check(await saveButton().isDisabled(), 'nothing to save after a refusal');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-refused.png` });

  await page.evaluate(() => localStorage.setItem('plantuml-editor.text', '@startuml\nAlice -> Bob : hi\n@enduml'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '→ Code', exact: true }).click();
  await page.locator('.editor-status').filter({ hasText: 'needs a state diagram' }).waitFor();
  check(true, '→ Code on a sequence diagram says why and stays in the Editor');

  await page.getByRole('button', { name: 'Code', exact: true }).click();
  await page.getByRole('button', { name: 'Code → diagram' }).first().click();
  check(await page.locator('.code-side:visible').getByRole('button', { name: 'Generate ✦' }).isVisible(), 'code → diagram still there');
} catch (err) {
  console.error('diagram to code drive stopped:', err);
  failed++;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
