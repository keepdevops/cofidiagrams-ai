// Problems the final review found.
import { button, DOOR, dock, NAMED, page, pass, says, seed, typeInEditor } from './codeDockPage.mjs';

export default async function reviewFindings() {
  await seed(DOOR);
  await says('Ready');
  await dock.getByRole('button', { name: 'Get code', exact: true }).click();
  await page.locator('.code-view-pane').waitFor({ timeout: 200000 });
  await typeInEditor(NAMED);
  await says('waits only in: MainLoop');
  pass(await page.locator('.code-view-pane').count() === 0 && await page.locator('.preview-pane').count() === 1,
    'a changed diagram brings the drawing back, not the old code');

  await page.route('**/api/code/check', (route) => route.abort());
  await seed(NAMED);
  await says("Can't check the diagram");
  await page.unroute('**/api/code/check');
  const recovered = await says('waits only in').then(() => true, (err) => {
    console.error('no recovery:', err.message.split('\n')[0]);
    return false;
  });
  pass(recovered, 'the check recovers by itself once the bridge answers again');

  await button('Code').click();
  await button('Code → diagram').click();
  await button('Pasted code').click();
  const input = page.locator('.cm-content:visible').first();
  await input.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('class KeepMe: pass');
  await button('Editor').click();
  await button('Code').click();
  await input.waitFor();
  pass((await input.innerText()).includes('KeepMe'), 'the Code tab keeps what you pasted');
  await button('Editor').click();
}
