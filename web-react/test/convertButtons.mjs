// Fix / Convert: where the buttons are, the warning bar and Export.
import { browser, button, finish, NAMED, page, pass, seed, SHOTS } from './codeDockPage.mjs';

const status = page.locator('.convert .statusbar');
const names = async (selector) => (await page.locator(`${selector} button:visible`).allInnerTexts()).map((t) => t.trim());
const banner = page.locator('.convert-warnings');

try {
  await seed(NAMED);
  await button('Lean ✦').click();
  await status.filter({ hasText: 'Converted to Lean 4' }).waitFor({ timeout: 60000 });

  const bar = await names('.convert-bar');
  pass(bar[0] === 'Load' && bar[1] === 'Save' && bar.at(-1) === 'Convert to Lean', 'toolbar: Load, Save … Convert last', bar.join(' | '));
  pass(await page.locator('.convert-bar button.primary').innerText() === 'Convert to Lean', 'Convert is the one primary button');
  const head = await names('.convert-col:nth-child(1) .convert-col-head, .convert-col-head:has-text("Output")');
  pass(head.at(-1) === 'Check with Lean' && head.at(-2) === 'Copy', 'output head ends: Copy, Check with Lean', head.join(' | '));
  pass(!head.includes('Save .lean'), 'Save .lean left the output head');

  await banner.waitFor();
  pass(/6 warnings/.test(await banner.innerText()) && /6 arrows have no event/.test(await banner.innerText()), 'one warning bar with the count', await banner.innerText());
  pass(await page.locator('.lean-results .agent-log-row:visible').count() === 0, 'the list is closed until asked for');
  const below = await page.evaluate(() => document.querySelector('.convert-warnings').getBoundingClientRect().top
    >= document.querySelector('.convert-cols').getBoundingClientRect().bottom - 1);
  pass(below, 'the warning bar is under the two columns');
  await banner.getByRole('button', { name: 'Show' }).click();
  pass(await page.locator('.lean-results .agent-log-row:visible').count() === 6, 'Show lists them');
  await banner.getByRole('button', { name: 'Ignore' }).click();
  pass(await banner.count() === 0 && /6 warning/.test(await status.innerText()), 'Ignore hides it; the count stays below');
  await button('Convert to Lean').click();
  await banner.waitFor();
  pass(true, 'converting again brings it back');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/convert-buttons.png` });

  await banner.getByRole('button', { name: 'Fix all' }).click();
  await status.filter({ hasText: 'Named' }).waitFor({ timeout: 60000 });
  const source = await page.locator('.convert .convert-edit .cm-content').first().innerText();
  pass(source.includes('Booting --> MainLoop : toMainLoop') && await banner.count() === 0, 'Fix all names the arrows and the warnings go', await status.innerText());

  await button('Export ▾').click();
  const download = page.waitForEvent('download', { timeout: 10000 });
  await button('Save .lean').click();
  pass((await download).suggestedFilename().endsWith('.lean'), 'Export ▸ Save .lean saves the file');
  await button('Save').click();
  await status.filter({ hasText: /\.puml/ }).waitFor({ timeout: 10000 });
  pass(true, 'Save saves the source');
} catch (err) {
  console.error('convert buttons drive stopped:', err);
  pass(false, 'the drive ran to the end');
}
await browser.close();
finish();
