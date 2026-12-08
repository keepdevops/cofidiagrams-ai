// Try it: events, the way through states, conditions, the lit state.
import { button, DOOR, dock, NAMED, page, pass, says, seed, SHOTS, typeInEditor } from './codeDockPage.mjs';

const here = dock.locator('.dock-here');
const trail = dock.locator('.dock-trail');
const events = () => dock.locator('.dock-event').allInnerTexts();
const send = async (name) => dock.locator('.dock-event', { hasText: name }).click();
const strokeOf = (state) => page.evaluate((n) => {
  const rect = document.querySelector(`.workspace .preview-img g.entity[data-qualified-name="${n}"] > rect`);
  return rect ? getComputedStyle(rect).strokeWidth : null;
}, state);
const lit = async (state) => page.waitForFunction((n) => {
  const rect = document.querySelector(`.workspace .preview-img g.entity[data-qualified-name="${n}"] > rect`);
  return rect && getComputedStyle(rect).strokeWidth === '4px';
}, state, { timeout: 10000 });

export default async function tryIt() {
  await seed(NAMED);
  await here.filter({ hasText: '▶ MainLoop' }).waitFor({ timeout: 15000 });
  pass((await events()).join() === 'toIdle,toStreaming,toError,toRebooting', 'starts at MainLoop with its four events', (await events()).join());
  pass(/Booting → MainLoop/.test(await trail.innerText()), 'the start shows the way', await trail.innerText());
  await send('toStreaming');
  await trail.filter({ hasText: 'toStreaming' }).waitFor();
  pass(/toStreaming → Streaming → MainLoop/.test(await trail.innerText()), 'a state left at once is visible', await trail.innerText());

  await typeInEditor(NAMED.replace('Streaming --> MainLoop', 'Streaming --> MainLoop : streamEnded'));
  await says('waits only in: MainLoop, Streaming');
  await here.filter({ hasText: '▶ MainLoop' }).waitFor();
  await send('toStreaming');
  await here.filter({ hasText: '▶ Streaming' }).waitFor();
  await lit('Streaming');
  pass(await strokeOf('MainLoop') !== '4px', 'only the current state is lit in the drawing');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dock-try.png` });
  await dock.getByRole('button', { name: 'Start again' }).click();
  await here.filter({ hasText: '▶ MainLoop' }).waitFor();
  pass(true, '↺ starts again');

  await seed(DOOR);
  await here.filter({ hasText: '▶ Closed' }).waitFor({ timeout: 15000 });
  await send('push');
  await dock.locator('.dock-ask', { hasText: 'unlocked?' }).waitFor();
  await dock.getByRole('button', { name: 'No', exact: true }).click();
  await trail.filter({ hasText: 'push' }).waitFor();
  pass(/▶ Closed/.test(await here.innerText()), 'a condition is asked; No stays put');
  await send('push');
  await dock.getByRole('button', { name: 'Yes', exact: true }).click();
  await here.filter({ hasText: '▶ Open' }).waitFor();
  pass(/did: creak/.test(await trail.innerText()), 'actions are listed', await trail.innerText());

  await seed('stateDiagram-v2\n    [*] --> Closed\n    Closed --> Open : push\n');
  await here.filter({ hasText: '▶ Closed' }).waitFor({ timeout: 15000 });
  await send('push');
  await here.filter({ hasText: '▶ Open' }).waitFor();
  pass(true, 'Mermaid: the state is shown as text');

  await seed(DOOR.replace('push [unlocked] / creak', 'push'));
  await here.filter({ hasText: '▶ Closed' }).waitFor({ timeout: 15000 });
  await page.route('**/api/code/step', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch((err) => console.log('held step was dropped by the page:', err.message.split('\n')[0]));
  });
  await send('push');
  await typeInEditor(DOOR.replace('[*] --> Closed', '[*] --> Locked'));
  await here.filter({ hasText: '▶ Locked' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(2000);
  pass(/▶ Locked/.test(await here.innerText()), 'a reply for the old diagram is dropped', await here.innerText());
  await page.unroute('**/api/code/step');
  await button('Editor').click();
}
