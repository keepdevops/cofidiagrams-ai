// Vertical / horizontal layout: setOrientation rewrites the diagram's direction
// line (PlantUML) or direction token (Mermaid); getOrientation reads it back.
// Pure functions, no browser. Run: node test/orientation.mjs
import assert from 'node:assert/strict';
import { getOrientation, setOrientation } from '../src/lib/compute/orientation.js';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};

const STATE = '@startuml\n[*] --> A\nA --> B : go\n@enduml';

check('PlantUML: horizontal inserts the line after @startuml', () => {
  const out = setOrientation(STATE, 'horizontal');
  assert.equal(out, '@startuml\nleft to right direction\n[*] --> A\nA --> B : go\n@enduml');
  assert.equal(getOrientation(out), 'horizontal');
});

check('PlantUML: vertical replaces an existing direction line (no duplicates)', () => {
  const out = setOrientation(setOrientation(STATE, 'horizontal'), 'vertical');
  assert.equal(out.match(/direction/g).length, 1);
  assert.match(out, /^@startuml\ntop to bottom direction\n/);
  assert.equal(getOrientation(out), 'vertical');
});

check('PlantUML: default (no line) reads as vertical', () => {
  assert.equal(getOrientation(STATE), 'vertical');
});

check('PlantUML: no @startuml → line goes first', () => {
  assert.equal(setOrientation('class A\nA --> B', 'horizontal'), 'left to right direction\nclass A\nA --> B');
});

check('PlantUML: mixed actor/component diagram is supported', () => {
  const t = '@startuml\nactor "C" as c\ncomponent "O" as os\nc -> os : Place\n@enduml';
  assert.equal(getOrientation(setOrientation(t, 'horizontal')), 'horizontal');
});

check('PlantUML: mind map is supported', () => {
  const out = setOrientation('@startmindmap\n* root\n** a\n@endmindmap', 'vertical');
  assert.equal(out, '@startmindmap\ntop to bottom direction\n* root\n** a\n@endmindmap');
});

check('PlantUML: sequence diagram is refused with a reason', () => {
  const t = '@startuml\nparticipant A\nA -> B : hi\n@enduml';
  assert.equal(getOrientation(t), null);
  assert.throws(() => setOrientation(t, 'horizontal'), /sequence/i);
});

check('PlantUML: new-style activity diagram is refused with a reason', () => {
  assert.throws(() => setOrientation('@startuml\nstart\n:step;\nstop\n@enduml', 'horizontal'), /activity/i);
});

check('PlantUML: sequence with a call like Login(credentials) is refused', () => {
  const t = '@startuml\nactor User\nparticipant "Web App" as App\nUser -> App: Login(credentials)\n@enduml';
  assert.equal(getOrientation(t), null);
  assert.throws(() => setOrientation(t, 'horizontal'), /sequence/i);
});

check('PlantUML: activity with if (…) and a class-like word is refused', () => {
  const t = '@startuml\nstart\n:Read config;\nif (valid?) then (yes)\n  :Start component;\nendif\nstop\n@enduml';
  assert.throws(() => setOrientation(t, 'vertical'), /activity/i);
});

check('PlantUML: use case in parentheses at line start is supported', () => {
  const t = '@startuml\nactor User\n(Log in) as L\nUser --> L\n@enduml';
  assert.equal(getOrientation(setOrientation(t, 'horizontal')), 'horizontal');
});

check('Mermaid flowchart: header token is replaced', () => {
  assert.equal(setOrientation('flowchart TD\n  A --> B', 'horizontal'), 'flowchart LR\n  A --> B');
  assert.equal(setOrientation('graph LR\n  A --> B', 'vertical'), 'graph TD\n  A --> B');
  assert.equal(setOrientation('flowchart\n  A --> B', 'horizontal'), 'flowchart LR\n  A --> B');
  assert.equal(getOrientation('flowchart RL\n  A --> B'), 'horizontal');
  assert.equal(getOrientation('flowchart BT\n  A --> B'), 'vertical');
});

check('Mermaid flowchart behind front matter and %% comments', () => {
  const t = '---\ntitle: x\n---\n%% note\nflowchart TD\n  A --> B';
  assert.equal(setOrientation(t, 'horizontal'), '---\ntitle: x\n---\n%% note\nflowchart LR\n  A --> B');
});

check('Mermaid state/class: direction line after the header, replaced not duplicated', () => {
  const t = 'stateDiagram-v2\n  [*] --> A\n  A --> B';
  const h = setOrientation(t, 'horizontal');
  assert.equal(h, 'stateDiagram-v2\n  direction LR\n  [*] --> A\n  A --> B');
  const v = setOrientation(h, 'vertical');
  assert.equal(v, 'stateDiagram-v2\n  direction TB\n  [*] --> A\n  A --> B');
  assert.equal(setOrientation('classDiagram\n  A <|-- B', 'horizontal'), 'classDiagram\n  direction LR\n  A <|-- B');
});

check('Mermaid state: a nested block keeps its own direction', () => {
  const t = 'stateDiagram-v2\n  state On {\n    direction LR\n    A --> B\n  }';
  const out = setOrientation(t, 'vertical');
  assert.equal(out, 'stateDiagram-v2\n  direction TB\n  state On {\n    direction LR\n    A --> B\n  }');
});

check('Mermaid gitGraph header form', () => {
  assert.equal(setOrientation('gitGraph\n  commit', 'vertical'), 'gitGraph TB:\n  commit');
  assert.equal(setOrientation('gitGraph TB:\n  commit', 'horizontal'), 'gitGraph LR:\n  commit');
});

check('Mermaid sequence / pie are refused with a reason', () => {
  assert.throws(() => setOrientation('sequenceDiagram\n  A->>B: hi', 'horizontal'), /sequence/i);
  assert.throws(() => setOrientation('pie\n  "a" : 1', 'vertical'), /pie/i);
  assert.equal(getOrientation('pie\n  "a" : 1'), null);
});

check('Lean source has no layout and is never edited', () => {
  const lean = 'namespace M\ninductive State where\n  | a\ndef init : State := .a\ndef step : State → Event → Option State\n  | _, _ => none\nend M';
  assert.equal(getOrientation(lean), null);
  assert.throws(() => setOrientation(lean, 'horizontal'), /Lean/);
});

check('empty text and a bad direction are refused', () => {
  assert.throws(() => setOrientation('', 'vertical'), /empty/i);
  assert.throws(() => setOrientation(STATE, 'diagonal'), /vertical or horizontal/i);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
