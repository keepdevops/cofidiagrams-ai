// Graph and Designer read every diagram type that has boxes in it, and say why
// for the ones that don't. Run: node test/graphAllTypes.mjs
import assert from 'node:assert/strict';
import { parseGraph, graphProblem } from '../src/lib/compute/graphParse.js';

let failed = 0;
const test = (name, fn) => {
  try { fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message}`); }
};
const labels = (m) => m.nodes.map((n) => n.label);
const links = (m) => {
  const by = Object.fromEntries(m.nodes.map((n) => [n.id, n.label]));
  return m.edges.map((e) => `${by[e.source]}>${by[e.target]}${e.label ? `:${e.label}` : ''}`).sort();
};

test('activity: steps, branches and loops', () => {
  const m = parseGraph(`@startuml
start
:Read file;
if (ok?) then (yes)
  :Parse;
else (no)
  :Log;
endif
while (more?) is (yes)
  :Next;
endwhile (no)
stop
@enduml`);
  assert.equal(m.type, 'activity');
  assert.deepEqual(links(m), [
    '*>Read file', 'Log>more?', 'Next>more?', 'Parse>more?', 'Read file>ok?',
    'more?>*:no', 'more?>Next:yes', 'ok?>Log:no', 'ok?>Parse:yes',
  ]);
});

test('activity: an if with no else keeps the way past it; fork joins', () => {
  const m = parseGraph(`@startuml
start
if (hot?) then (yes)
 :Cool;
endif
fork
 :A;
fork again
 :B;
end fork
:Done;
@enduml`);
  const got = links(m);
  for (const want of ['hot?>Cool:yes', 'fork>A', 'fork>B', 'A>join', 'B>join', 'join>Done', 'Cool>fork', 'hot?>fork']) {
    assert.ok(got.includes(want), `missing ${want} in ${got}`);
  }
});

test('WBS and Mermaid mindmap become trees', () => {
  assert.deepEqual(links(parseGraph('@startwbs\n* Root\n** A\n*** A1\n** B\n@endwbs')), ['A>A1', 'Root>A', 'Root>B']);
  assert.deepEqual(links(parseGraph('mindmap\n  root((R))\n    A\n      A1\n    B')), ['A>A1', 'R>A', 'R>B']);
});

test('JSON and YAML become trees', () => {
  const j = parseGraph('@startjson\n{"a":{"b":1},"c":[2]}\n@endjson');
  assert.deepEqual(labels(j), ['JSON', 'a', 'b: 1', 'c', '0: 2']);
  assert.equal(j.edges.length, 4);
  assert.deepEqual(links(parseGraph('@startyaml\nname: x\nlist:\n  - one\n  - two\n@endyaml')),
    ['YAML>list', 'YAML>name: x', 'list>one', 'list>two']);
});

test('arrows with a direction or a colour', () => {
  assert.deepEqual(links(parseGraph('@startuml\n[A] -down-> [B]\n[B] -[#blue]-> [C]\n[C] .up.> [D]\n@enduml')),
    ['A>B', 'B>C', 'C>D']);
});

test('hyphens and dots inside names and labels are left alone', () => {
  assert.deepEqual(links(parseGraph('@startuml\n[Top-down-view] -left-> [config.d.ts] : re-do-it\n@enduml')),
    ['Top-down-view>config.d.ts:re-do-it']);
  assert.deepEqual(links(parseGraph('flowchart TD\n A["pre-u-turn"] -->|x-r-y| B')), ['pre-u-turn>B:x-r-y']);
  assert.deepEqual(links(parseGraph('@startuml\n[A] -[hidden]-> [B]\n@enduml')), ['A>B']);
});

test('Mermaid text-on-arrow form', () => {
  assert.deepEqual(links(parseGraph('flowchart TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C\n  B -- no --> D')),
    ['Ok?>C:yes', 'Ok?>D:no', 'Start>Ok?']);
});

test('types without boxes say why', () => {
  for (const [src, word] of [
    ['@startgantt\n[Design] lasts 5 days\n@endgantt', 'Gantt'], ['pie\n "a" : 1', 'pie'],
    ['@startsalt\n{ [OK] }\n@endsalt', 'wireframe'], ['journey\n title x', 'journey'], ['gitGraph\n commit', 'gitGraph'],
  ]) {
    assert.match(graphProblem(src) || '', new RegExp(word, 'i'), src);
  }
  assert.equal(graphProblem('@startuml\nA -> B\n@enduml'), null);
});

process.exit(failed ? 1 : 0);
