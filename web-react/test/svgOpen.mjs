// Opening an SVG gives PlantUML back: PlantUML's own, Mermaid state and flowchart,
// "mercat" state, and a plain refusal for anything else. Needs the app and the
// renderer. Run: SMOKE_URL=http://localhost:5180/ node test/svgOpen.mjs
import { chromium } from 'playwright';
import { encodePlantUml } from '../src/lib/compute/encoder.js';
import { MERCAT, FLOW, STATE } from './svgFixtures.mjs';

const URL_ = process.env.SMOKE_URL || 'http://localhost:5180/';
const RENDER = process.env.RENDER_URL || 'http://127.0.0.1:8079';
let failed = 0;
const pass = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : `\n${extra}`}`); };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
await page.goto(URL_);
const stored = () => page.evaluate(() => localStorage.getItem('plantuml-editor.text') || '');

const mermaidSvg = (source, html) => page.evaluate(async ([s, h, id]) => {
  const m = (await import('/node_modules/.vite/deps/mermaid.js')).default;
  m.initialize({ startOnLoad: false, htmlLabels: h, flowchart: { htmlLabels: h }, securityLevel: 'loose' });
  return (await m.render(id, s)).svg;
}, [source, html, `t${Math.random().toString(36).slice(2)}`]);

async function open(name, svg) {
  await page.evaluate(() => localStorage.removeItem('plantuml-editor.text'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^File/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.menu-item', { hasText: /^Open…/ }).click();
  await (await chooser).setFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.waitForFunction((n) => document.body.innerText.includes(`Opened ${n}`), name);
  await page.waitForTimeout(700);
  return stored();
}

async function renders(source) {
  const resp = await fetch(`${RENDER}/svg/${await encodePlantUml(source)}`);
  return Boolean(source) && resp.ok && !resp.headers.get('x-plantuml-diagram-error');
}

const has = (text, parts, name) => {
  const missing = parts.filter((p) => !(p instanceof RegExp ? p.test(text) : text.includes(p)));
  pass(!missing.length, name, `missing ${missing.join(' | ')}\n${text}`);
};

const own = '@startuml\nstate A\n[*] --> A\nA --> B : go [ok]\n@enduml';
const drawn = await (await fetch(`${RENDER}/svg/${await encodePlantUml(own)}`)).text();
pass(await open('own.svg', drawn) === own, 'PlantUML SVG: the exact source', await stored());

for (const html of [true, false]) {
  const kind = html ? 'html labels' : 'text labels';
  const state = await open('s.svg', await mermaidSvg(STATE, html));
  has(state, ['state "Waiting for work" as Idle', /^\[\*\] --> Idle$/m, 'Idle --> Busy : go [ready] / start',
    /state Busy \{[\s\S]*\[\*\] --> Warm[\s\S]*Warm --> Run : ok[\s\S]*Run --> \[\*\][\s\S]*\n\}/,
    /^Busy --> Pick : done$/m, 'Idle --> Idle : tick', /^Pick --> \[\*\]$/m, 'note right of Idle : hello'], `Mermaid state, ${kind}`);
  pass(await renders(state), `Mermaid state, ${kind}: PlantUML accepts it`, state);

  const flow = await open('f.svg', await mermaidSvg(FLOW, html));
  has(flow, ['left to right direction', /rectangle "Start here" as A/, /hexagon "Is it.*ok\?" as B/, /database "Store" as D/,
    'A --> B', 'B --> C : yes', 'B --> D : no', 'D ..> A', 'A -[thickness=3]-> A', 'C -- E', 'E <--> F', 'E --> H',
    /rectangle "My group" as G \{[\s\S]*rectangle "H" as H \{\s*rectangle "F" as F/], `Mermaid flowchart, ${kind}`);
  pass(await renders(flow), `Mermaid flowchart, ${kind}: PlantUML accepts it`, flow);
}

const mercat = await open('m.svg', MERCAT);
has(mercat, [/state "Normal Operation" as Op \{\s*state "Net Up" as Net/, 'Net : sleep 10s\\n(settle)', /^\[\*\] --> Op : boot$/m, 'Net --> Net : tick\\nagain'], 'mercat state: declarations merged back');
pass(await renders(mercat), 'mercat state: PlantUML accepts it', mercat);

// With a real file handle (as in Chrome), ⌘S must not write over the picture.
const guarded = await browser.newPage();
await guarded.addInitScript((svg) => {
  window.__written = [];
  const handle = (name) => ({ name, getFile: async () => new File([svg], name),
    createWritable: async () => ({ write: async () => window.__written.push(name), close: async () => {} }) });
  window.showOpenFilePicker = async () => [handle('mine.svg')];
  window.showSaveFilePicker = async () => { window.__asked = true; throw new DOMException('no', 'AbortError'); };
}, drawn);
await guarded.goto(URL_);
await guarded.getByRole('button', { name: /^File/ }).click();
await guarded.locator('.menu-item', { hasText: /^Open…/ }).click();
await guarded.waitForFunction(() => (localStorage.getItem('plantuml-editor.text') || '').includes('A --> B'));
await guarded.keyboard.press('Meta+s');
await guarded.waitForTimeout(700);
const wrote = await guarded.evaluate(() => ({ written: window.__written, asked: Boolean(window.__asked) }));
pass(!wrote.written.length && wrote.asked, '⌘S after opening an SVG asks where to save', JSON.stringify(wrote));
await guarded.close();

const choice = await open('c.svg', await mermaidSvg(`stateDiagram-v2
  state pick <<choice>>
  state split <<fork>>
  [*] --> pick
  pick --> A : yes
  pick --> split : no
  split --> B
  split --> C
  state meet <<join>>
  B --> meet
  C --> meet
  meet --> D`, true));
has(choice, ['state pick <<choice>>', 'state split <<fork>>', 'pick --> A : yes', 'pick --> split : no', 'split --> B', 'split --> C', 'state meet <<join>>', 'meet --> D'], 'Mermaid choice, fork and join keep their kind');
pass(await renders(choice), 'choice, fork and join: PlantUML accepts it', choice);

const regions = await open('r.svg', await mermaidSvg(`stateDiagram-v2
  [*] --> P
  state P {
    [*] --> A
    A --> A2 : a
    --
    [*] --> B
    B --> B2 : b
  }`, true));
has(regions, [/' ▲ concurrent regions/], 'concurrent regions: says they are not rebuilt');

await open('x.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="20" height="20"/></svg>');
const said = await page.locator('body').innerText();
pass(await stored() === '' && said.includes('not a PlantUML, Mermaid state or flowchart'), 'another SVG: shown, with the reason', said.slice(-200));

await page.getByRole('button', { name: 'Fix / Convert' }).click();
const picker = page.waitForEvent('filechooser');
await page.getByRole('button', { name: 'Load', exact: true }).click();
await (await picker).setFiles({ name: 'own.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(drawn) });
await page.waitForFunction(() => document.body.innerText.includes('A --> B : go [ok]'), null, { timeout: 8000 }).then(
  () => pass(true, 'Fix / Convert Load reads an SVG back into PlantUML'),
  (err) => pass(false, 'Fix / Convert Load reads an SVG back into PlantUML', err.message));

await browser.close();
process.exit(failed ? 1 : 0);
