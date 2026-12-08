// SVG -> PlantUML, pure parts: the source PlantUML hides in its SVG, and writing
// PlantUML from a scraped drawing. Plain Node. Run: node test/svgSource.mjs
import assert from 'node:assert/strict';
import { embeddedPlantuml } from '../src/lib/compute/svgEmbedded.js';
import { encodePlantUml } from '../src/lib/compute/encoder.js';
import { themePlantuml } from '../src/lib/compute/diagramTheme.js';
import { toPlantuml } from '../src/lib/compute/svgEmit.js';

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const svg = (payload) => `<svg><?plantuml-src ${payload}?></svg>`;

// Payloads captured from plantuml-server 1.2026.6.
await check('body-only payload: non-ASCII kept, @startuml added', async () => {
  assert.equal(await embeddedPlantuml(svg('SrJGjLDmKh1Io3YyCYSdN-7HdCaApwOlVJPd3G00')),
    '@startuml\nA -> B : héllo ✓ 日本\n@enduml');
});
await check('whole-document payload: version trailer dropped', async () => {
  assert.equal(await embeddedPlantuml(svg('SoWkIImgoStCIybDBE3IKaZaqj9IIE9oI0KAG0Mv3FMC38pCzCm0')),
    '@startmindmap\n* a\n** b\n@endmindmap');
});
await check('no payload -> null; a broken one throws', async () => {
  assert.equal(await embeddedPlantuml('<svg></svg>'), null);
  await assert.rejects(embeddedPlantuml(svg('!!!!')), /embedded PlantUML/);
});

await check('the preview\'s dark theme lines are removed, the user\'s own theme is not', async () => {
  const dark = themePlantuml('@startuml\nA -> B\n@enduml', 'dark', '#101010');
  assert.equal(await embeddedPlantuml(svg(await encodePlantUml(dark))), '@startuml\nA -> B\n@enduml');
  const own = '@startuml\ntitle t\n!theme cyborg\nA -> B\n@enduml';
  assert.equal(await embeddedPlantuml(svg(await encodePlantUml(own))), own);
});

const node = (id, extra = {}) => ({ id, label: id, parent: null, kind: 'box', ...extra });
const edge = (from, to, label = '', extra = {}) => ({ from, to, label, ...extra });

await check('state: composites, starts, ends, labels', () => {
  const out = toPlantuml({ type: 'state', warnings: [], nodes: [
    node('s0', { kind: 'start' }), node('Idle', { label: 'Waiting\nfor work' }), node('Busy', { kind: 'group' }),
    node('s1', { kind: 'start', parent: 'Busy' }), node('Run', { parent: 'Busy' }), node('e1', { kind: 'end', parent: 'Busy' }),
  ], edges: [edge('s0', 'Idle'), edge('Idle', 'Busy', 'go'), edge('s1', 'Run'), edge('Run', 'e1', 'done')] });
  assert.match(out, /state "Waiting\\nfor work" as Idle/);
  assert.match(out, /state Busy \{\n  state Run\n  \[\*\] --> Run\n  Run --> \[\*\] : done\n\}/);
  assert.match(out, /^\[\*\] --> Idle$/m);
  assert.match(out, /^Idle --> Busy : go$/m);
});

await check('boxes that are misread PlantUML declarations merge back into one state', () => {
  const out = toPlantuml({ type: 'state', warnings: [], nodes: [
    node('s', { kind: 'start' }),
    node('g', { kind: 'group', label: '"Normal Operation" as Op' }),
    node('d1', { label: '"Net Up" as Net : line one\n(two)', parent: 'g' }),
    node('Net'), node('Op'), node('Off'), node('d2', { label: '"Power off" as Off' }),
  ], edges: [edge('s', 'Op', 'boot'), edge('Op', 'Off', 'cut'), edge('Net', 'Net', 'tick')] });
  assert.match(out, /state "Normal Operation" as Op \{\n  state "Net Up" as Net\n  Net : line one\\n\(two\)\n  Net --> Net : tick\n\}/);
  assert.match(out, /state "Power off" as Off/);
  assert.equal((out.match(/\bOp\b/g) || []).length, 3, out);
});

await check('flowchart: shapes, arrow styles, groups, unsafe ids', () => {
  const out = toPlantuml({ type: 'flow', direction: 'LR', warnings: ['one thing'], nodes: [
    node('A', { label: 'Say "hi"' }), node('b-1', { shape: 'hexagon' }), node('G', { kind: 'group', label: 'My group' }),
    node('C', { shape: 'database', parent: 'G' }),
  ], edges: [edge('A', 'b-1', 'yes', { line: 'dotted' }), edge('b-1', 'C', '', { line: 'thick' }), edge('C', 'A', '', { head: false })] });
  assert.match(out, /^' ▲ one thing$/m);
  assert.match(out, /left to right direction/);
  assert.match(out, /rectangle "Say <U\+0022>hi<U\+0022>" as A/);
  assert.match(out, /hexagon "b-1" as b_1/);
  assert.match(out, /rectangle "My group" as G \{\n  database "C" as C\n\}/);
  assert.match(out, /^A \.\.> b_1 : yes$/m);
  assert.match(out, /^b_1 -\[thickness=3\]-> C$/m);
  assert.match(out, /^C -- A$/m);
});

process.exit(failed ? 1 : 0);
