// Settings ▸ Model: lists the agent's models under Small / Medium / Large, keeps
// the choice, sends it with AI requests, and says why when the agent is not
// ready. The bridge is stubbed. Needs the dev server.
// Run: SMOKE_URL=http://localhost:5180/ node test/modelPicker.mjs
import { chromium } from 'playwright';
import { groupModels } from '../src/lib/compute/modelGroups.js';

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const BROKEN = '@startuml\nAlice -> Bob : hi\nthis is not valid ((\n@enduml';
let failed = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const grouped = groupModels(['big', 'loose', 'mid', 'odd', 'tiny'],
  { big: 'large', mid: 'medium', tiny: 'small', odd: 'experimental' });
check(JSON.stringify(grouped) === JSON.stringify([
  { label: null, ids: ['loose'] }, { label: 'Small', ids: ['tiny'] }, { label: 'Medium', ids: ['mid'] },
  { label: 'Large', ids: ['big'] }, { label: 'Experimental', ids: ['odd'] },
]), 'models are grouped by folder: ungrouped, Small, Medium, Large, then others', JSON.stringify(grouped));

const HEALTH = {
  ok: true, engine: 'builtin', agent: 'coder-7b', ready: true, problem: null,
  models: ['big-14b', 'coder-7b', 'tiny-1b'],
  groups: { 'big-14b': 'large', 'coder-7b': 'medium', 'tiny-1b': 'small' },
};
let health = HEALTH;
const sent = [];
const waiting = []; // page text while a Fix is in flight

const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
page.setDefaultTimeout(10000);
await page.route('**/api/health', (r) => r.fulfill({ json: health }));
await page.route('**/api/fix', async (r) => {
  await new Promise((done) => setTimeout(done, 300));
  waiting.push(await page.locator('body').innerText());
  sent.push(r.request().postDataJSON());
  return r.fulfill({ json: { ok: true, diagram: '@startuml\nA -> B\n@enduml', note: 'stub', attempts: [] } });
});

const openSettings = () => page.getByTitle('Settings').click();
const select = () => page.getByLabel('Model', { exact: true });
const reload = async () => { await page.reload({ waitUntil: 'networkidle' }); };
const fix = async () => {
  const before = sent.length;
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), BROKEN);
  await reload();
  await page.locator('.editor-status[data-kind=error]').waitFor(); // else the preview overwrites the status
  await page.getByRole('button', { name: 'Fix ✦', exact: true }).click();
  for (let i = 0; i < 50 && sent.length === before; i++) await page.waitForTimeout(100);
  return sent.at(-1);
};

try {
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  check(!('model' in await fix()), 'with no choice made, no model is sent');
  check(/with the local model/.test(waiting[0]) && !/via matrix-safe/.test(waiting[0]),
    'while fixing, the page says the local model is working', waiting[0].slice(-300));

  await openSettings();
  const shape = await select().evaluate((s) => [...s.children].map((c) => (c.tagName === 'OPTGROUP'
    ? [c.label, [...c.children].map((o) => o.value)] : c.textContent)));
  check(JSON.stringify(shape) === JSON.stringify(
    ['Default', ['Small', ['tiny-1b']], ['Medium', ['coder-7b']], ['Large', ['big-14b']]]),
  'the picker lists Default, then the models under their folder headings', JSON.stringify(shape));

  await select().selectOption('big-14b');
  check(/big-14b/.test(await page.locator('.toolbar > .badge').textContent()), 'the header names the chosen model');
  await reload();
  await openSettings();
  check(await select().inputValue() === 'big-14b', 'the choice survives a reload');
  check((await fix()).model === 'big-14b', 'Fix sends the chosen model');

  health = { ...HEALTH, models: ['coder-7b'], groups: {} };
  await reload();
  await openSettings();
  check(await select().inputValue() === 'big-14b'
    && /not available/.test(await select().locator('option:checked').textContent()),
  'a chosen model that is gone is shown as not available');
  await select().selectOption('');
  check(!('model' in await fix()), 'choosing Default sends no model again');

  const long = 'qwen2.5-coder-7b-instruct-q4_k_m';
  health = { ...HEALTH, agent: long, models: [long], groups: {} };
  await page.setViewportSize({ width: 1100, height: 700 });
  await reload();
  const badge = page.locator('.toolbar > .badge');
  const height = (await badge.boundingBox()).height;
  check(height < 26, 'a long model name stays on one line in the header', `${height}px`);
  check((await badge.getAttribute('title')).includes(long), 'hovering the header badge shows the full name');
  await page.setViewportSize({ width: 1300, height: 800 });

  health = { ...HEALTH, ready: false, models: [], groups: {}, problem: 'The model server is not running.' };
  await reload();
  check(await page.locator('.toolbar > .badge').textContent() === 'agent offline', 'not ready: header says agent offline');
  await openSettings();
  check(await page.getByText('The model server is not running.').isVisible(), 'not ready: Settings says why');

  health = { ok: true, engine: 'matrix-safe', agent: 'local-coder-14b.json', ready: true, models: [], groups: {} };
  await reload();
  await openSettings();
  check(await select().count() === 0, 'matrix-safe: no model picker');
} catch (err) {
  console.error('model picker test crashed:', err);
  failed++;
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll model picker checks passed');
process.exit(failed ? 1 : 0);
