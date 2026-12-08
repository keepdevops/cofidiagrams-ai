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
const button = (name) => page.getByRole('button', { name, exact: true }).first();
const codeText = () => side.locator('.cm-content').nth(1).innerText();
// Wait for one generation to start and finish -> [status kind, status text].
const finished = async (label) => {
  await side.locator('progress').waitFor({ timeout: 5000 });
  await side.locator('progress').waitFor({ state: 'detached', timeout: 200000 });
  check(true, `${label}: progress bar shown, then gone`);
  return [await status.getAttribute('data-kind'), await status.innerText()];
};
const seed = async (diagram) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), diagram);
  await page.reload({ waitUntil: 'networkidle' });
};
const typeInEditor = async (diagram) => {
  await button('Editor').click();
  await page.locator('.cm-content:visible').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(diagram);
};
const judge = (label, [kind, text]) => {
  if (leanOn) check(kind === 'ok' && /Lean confirmed/.test(text), `${label}: ${text}`);
  else check(kind === 'warn' && /Lean did not confirm/.test(text), `${label}: ${text}`);
};
const FIRST_LINE = { cpp: '#include', rust: 'use std::collections', go: 'package main', bash: '#!/usr/bin/env bash', python: 'STATES' };

try {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await seed(STATE);
  await button('Code').click();
  check(await page.locator('progress').count() === 0, 'nothing is generated while on Code → diagram');
  await button('Diagram → code').click();
  judge('python', await finished('clicking Diagram → code'));
  check((await codeText()).includes('STATES'), 'code appears without pressing Generate');
  for (const language of ['cpp', 'rust', 'go', 'python', 'bash']) {
    await side.locator('select').selectOption(language);
    judge(language, await finished(`picking ${language}`));
    check((await codeText()).includes(FIRST_LINE[language]), `${language}: that language is shown`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-${language}.png` });
  }

  await button('Editor').click();
  await button('Code').click();
  check(await page.locator('progress').count() === 0 && await saveButton().isEnabled(),
    'the code survives a trip to another tab, without regenerating');
  const [download] = await Promise.all([page.waitForEvent('download'), saveButton().click()]);
  check(download.suggestedFilename() === 'door.sh', 'saved under the title', download.suggestedFilename());
  check(fs.readFileSync(await download.path(), 'utf8').startsWith('#!/usr/bin/env bash'), 'the file is the code');

  await typeInEditor('@startuml\n[*] --> Other\n@enduml');
  await button('Code').click();
  await finished('a changed diagram, on returning');
  check((await side.locator('.cm-content').first().innerText()).includes('Other') && (await codeText()).length > 100,
    'the Code tab follows the editor\'s diagram');

  await typeInEditor(STATE);
  await button('→ Code').click();
  await finished('→ Code');
  check((await side.locator('.cm-content').first().innerText()).includes('Closed --> Open'), '→ Code uses the editor\'s diagram');

  await seed('@startuml\n[*] --> A\nA --> B : go\nA --> C : go\n@enduml');
  await button('Code').click();
  await button('Diagram → code').click();
  const [kind, text] = await finished('a diagram that is refused');
  check(kind === 'error' && /line 4: two arrows/.test(text), `refusal: ${text}`);
  check(await saveButton().isDisabled(), 'nothing to save after a refusal');
  const refused = side.locator('.code-refused');
  check(await refused.count() === 1 && /No code was generated[\s\S]*line 4/.test(await refused.innerText()),
    'the reason shows where the code would be');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/code-refused.png` });

  await seed('@startuml\nAlice -> Bob : hi\n@enduml');
  await button('→ Code').click();
  await page.locator('.editor-status').filter({ hasText: 'needs a state diagram' }).waitFor();
  check(true, '→ Code on a sequence diagram says why and stays in the Editor');

  await button('Code').click();
  await button('Code → diagram').click();
  check(await page.locator('.code-side:visible').getByRole('button', { name: 'Generate ✦' }).isVisible(), 'code → diagram still there');
} catch (err) {
  console.error('diagram to code drive stopped:', err);
  failed++;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
