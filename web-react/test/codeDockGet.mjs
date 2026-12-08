// Get code, Stop, Save, View, Copy, stale and refused results.
import fs from 'node:fs';
import { button, DOOR, dock, leanOn, page, pass, says, seed, SHOTS, typeInEditor, UNNAMED } from './codeDockPage.mjs';

const status = page.locator('.dock-code-status');
const FIRST_LINE = { cpp: '#include', rust: 'use std::collections', go: 'package main', bash: '#!/usr/bin/env bash' };
const inDock = (name) => dock.getByRole('button', { name, exact: true });
const finished = async (label) => {
  await dock.locator('progress').waitFor({ timeout: 5000 });
  await dock.locator('progress').waitFor({ state: 'detached', timeout: 200000 });
  pass(true, `${label}: progress bar shown, then gone`);
  return [await status.getAttribute('data-kind'), await status.innerText()];
};
const judge = (label, [kind, text]) => {
  if (leanOn) pass(kind === 'ok' && /^✓ .*Lean confirmed/.test(text), `${label}: ${text}`);
  else pass(kind === 'warn' && /Lean did not confirm/.test(text), `${label}: ${text}`);
};
const hold = (ms) => page.route('**/api/code', async (route) => {
  await new Promise((r) => setTimeout(r, ms));
  await route.continue().catch((err) => console.log('held request was dropped by the page:', err.message.split('\n')[0]));
});
const codeShown = () => page.locator('.code-view-pane .cm-content').innerText();

export default async function getCode() {
  await seed(UNNAMED);
  await says('Not ready');
  pass(await inDock('Get code').isDisabled(), 'Get code is off when not ready');

  await hold(700);
  await seed(DOOR);
  await says('Ready');
  pass(await inDock('Save').isDisabled(), 'nothing to save before Get code');
  await inDock('Get code').click();
  judge('python', await finished('Get code'));
  await page.locator('.code-view-pane .cm-content').waitFor({ timeout: 5000 }).catch((err) => console.error('no code on screen:', err.message.split('\n')[0]));
  pass(await page.locator('.code-view-pane .cm-content').count() === 1 && (await codeShown()).includes('STATES'),
    'the code appears by itself, where the drawing was');
  await page.getByRole('button', { name: 'Back to diagram' }).click();
  for (const language of ['cpp', 'rust', 'go', 'bash']) {
    await dock.locator('select').selectOption(language);
    judge(language, await finished(`picking ${language}`));
    await page.locator('.code-view-pane .cm-content').waitFor();
    pass((await codeShown()).includes(FIRST_LINE[language]), `${language}: that language is shown`);
    await page.getByRole('button', { name: 'Back to diagram' }).click();
  }

  await inDock('View').click();
  const code = await codeShown();
  pass(code.startsWith('#!/usr/bin/env bash'), 'View shows the code in place of the drawing');
  await page.locator('.code-view-pane .cm-content').click();
  await page.keyboard.type('zzz');
  await page.waitForTimeout(300);
  const typed = await codeShown();
  pass(!typed.includes('zzz') && typed.startsWith('#!/usr/bin/env bash'), 'the viewed code cannot be typed into');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dock-view.png` });
  await page.getByRole('button', { name: 'Back to diagram' }).click();
  pass(await page.locator('.preview-pane').count() === 1, 'Back to diagram');

  await button('Graph').click();
  await button('Editor').click();
  pass(await inDock('Save').isEnabled() && /Lean/.test(await status.innerText()), 'the code survives a visit to another tab');
  const [download] = await Promise.all([page.waitForEvent('download'), inDock('Save').click()]);
  pass(download.suggestedFilename() === 'door.sh', 'saved under the title', download.suggestedFilename());
  pass(fs.readFileSync(await download.path(), 'utf8').startsWith('#!/usr/bin/env bash'), 'the file is the code');
  await page.unroute('**/api/code');

  await hold(2000);
  await inDock('Get code').click();
  await inDock('Stop').click();
  await status.filter({ hasText: 'Cancelled' }).waitFor({ timeout: 5000 });
  pass(await inDock('Save').isDisabled(), 'Stop cancels; nothing to save');

  await inDock('Get code').click();
  await typeInEditor(DOOR.replace('unlock', 'open'));
  await finished('editing while it generates');
  pass(await page.locator('.code-view-pane').count() === 0, 'out-of-date code does not cover the drawing');
  pass(/Get code again/.test(await status.innerText()), 'the result is marked out of date', await status.innerText());
  await page.unroute('**/api/code');

  await page.route('**/api/code', (route) => route.fulfill({ json: {
    code: 'x', filename: 'door.py', language: 'bash', warnings: [],
    check: { status: 'failed', detail: 'case 3 differs', matched: 2, total: 3 }, lean: { status: 'confirmed', detail: '' } } }));
  await inDock('Get code').click();
  await status.filter({ hasText: 'case 3 differs' }).waitFor();
  pass(await inDock('Save').isDisabled() && (await status.innerText()).startsWith('✕'), 'failed code cannot be saved');
  await page.unroute('**/api/code');

  await page.route('**/api/code', (route) => route.fulfill({ status: 429, json: { error: 'the bridge is busy' } }));
  await inDock('Get code').click();
  await status.filter({ hasText: 'the bridge is busy' }).waitFor();
  pass(true, 'busy bridge: its message is shown');
  await page.unroute('**/api/code');
}
