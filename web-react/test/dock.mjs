// The Editor's code bar, pure parts: which diagrams get it and what its check
// line says. Plain Node. Run: node test/dock.mjs
import assert from 'node:assert/strict';
import { checkLine, dockBlock } from '../src/lib/compute/dock.js';
import { highlightCss } from '../src/lib/compute/highlight.js';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};

check('state diagrams get the bar, PlantUML and Mermaid', () => {
  assert.match(dockBlock('@startuml\n[*] --> A\n@enduml').code, /A/);
  assert.match(dockBlock('stateDiagram-v2\n[*] --> A').code, /A/);
  assert.match(dockBlock('# doc\n\n```plantuml\n@startuml\n[*] --> A\n@enduml\n```\n').code, /A/);
});

check('anything else gets none', () => {
  for (const text of ['@startuml\nAlice -> Bob : hi\n@enduml', '@startuml\nclass A\n@enduml', 'just words', '', null]) {
    assert.equal(dockBlock(text), null, String(text));
  }
});

check('the check line', () => {
  const ready = { ready: true, waits_in: ['MainLoop', 'Idle'], problem: null };
  assert.deepEqual(checkLine(ready), { kind: 'ok', text: '✓ Ready · the program waits only in: MainLoop, Idle' });
  assert.equal(checkLine({ ...ready, waits_in: [] }).text, '✓ Ready · the program never waits for an event');
  assert.deepEqual(checkLine({ ready: false, problem: { line: 3, message: 'line 3: no' } }), { kind: 'warn', text: '▲ Not ready  line 3: no' });
  assert.deepEqual(checkLine(null, 'agent unreachable'), { kind: 'warn', text: "▲ Can't check the diagram: agent unreachable" });
  assert.deepEqual(checkLine(null), { kind: 'info', text: 'Checking the diagram…' });
});

check('several problems: the line counts them', () => {
  const problems = [{ line: 1, message: 'line 1: no' }, { line: 3, message: 'line 3: nor' }];
  assert.deepEqual(checkLine({ ready: false, problem: problems[0], problems }), { kind: 'warn', text: '▲ Not ready  2 problems' });
});

check('lighting a state: both selectors, quotes escaped, nothing for none', () => {
  const css = highlightCss(['wifi "x"']);
  assert.ok(css.includes('[data-qualified-name="wifi \\"x\\""] > rect'), css);
  assert.ok(css.includes('[data-qualified-name$=".wifi \\"x\\""] > rect'), css);
  assert.match(css, /stroke-dasharray/);
  assert.equal(highlightCss([]), '');
});

process.exit(failed ? 1 : 0);
