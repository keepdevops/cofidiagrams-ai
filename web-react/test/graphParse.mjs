// parseGraph (Graph + Designer import): declared PlantUML elements and the
// arrows that use them must be the same node, with the declared shape kept.
// Run: node test/graphParse.mjs
import assert from 'node:assert/strict';
import { parseGraph } from '../src/lib/compute/graphParse.js';
import { serializeGraph } from '../src/lib/compute/graphSerialize.js';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const byLabel = (g) => Object.fromEntries(g.nodes.map((n) => [n.label, n]));
const edgeLabels = (g) => {
  const lab = Object.fromEntries(g.nodes.map((n) => [n.id, n.label]));
  return g.edges.map((e) => `${lab[e.source]}->${lab[e.target]}${e.label ? `:${e.label}` : ''}`).sort();
};

const WEB = '@startuml\ncomponent Web\ncomponent API\ndatabase DB\nWeb --> API : REST\nAPI --> DB\n@enduml';

check('declared components and their arrows are one node each', () => {
  const g = parseGraph(WEB);
  assert.deepEqual(g.nodes.map((n) => n.label).sort(), ['API', 'DB', 'Web']);
  assert.deepEqual(edgeLabels(g), ['API->DB', 'Web->API:REST']);
});

check('the declared kind is kept (component, database, actor, node, card)', () => {
  const g = byLabel(parseGraph('@startuml\ncomponent Web\ndatabase DB\nactor User\nnode Host\ncard Note1\nUser --> Web\nWeb --> DB\nHost --> Note1\n@enduml'));
  assert.equal(g.Web.kind, 'component');
  assert.equal(g.DB.kind, 'database');
  assert.equal(g.User.kind, 'actor');
  assert.equal(g.Host.kind, 'node');
  assert.equal(g.Note1.kind, 'rounded');
});

check('declared after use: still one node, and it takes the declared kind', () => {
  const g = parseGraph('@startuml\nWeb --> DB\ndatabase DB\ncomponent Web\n@enduml');
  assert.equal(g.nodes.length, 2);
  assert.equal(byLabel(g).DB.kind, 'database');
});

check('[Web] and "Web" refer to component Web', () => {
  const g = parseGraph('@startuml\ncomponent Web\ndatabase DB\n[Web] --> DB\n"Web" ..> DB\n@enduml');
  assert.deepEqual(g.nodes.map((n) => n.label).sort(), ['DB', 'Web']);
  assert.equal(g.edges.length, 2);
});

// Matches the PlantUML server: once aliased, the quoted name is only a display
// label, so [Web Server] is a separate element (PlantUML draws WS, MDB, Web Server).
check('an alias names the element; [Display Name] is a different element', () => {
  const g = parseGraph('@startuml\ncomponent "Web Server" as WS\ndatabase "Main DB" as MDB\nWS --> MDB\n[Web Server] --> MDB\n@enduml');
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ['MDB', 'WS', 'web_server']);
  assert.deepEqual(edgeLabels(g), ['Web Server->Main DB', 'Web Server->Main DB']);
  assert.equal(new Set(g.nodes.map((n) => n.id)).size, 3);
});

check('two aliased elements with the same display name stay two', () => {
  const g = parseGraph('@startuml\ncomponent "API" as A1\ncomponent "API" as A2\nA1 --> A2\n@enduml');
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ['A1', 'A2']);
  assert.equal(g.edges[0].source, 'A1');
  assert.equal(g.edges[0].target, 'A2');
});

check('an unaliased API and an aliased "API" as A2 are two (as PlantUML draws them)', () => {
  const g = parseGraph('@startuml\ncomponent API\ncomponent "API" as A2\nAPI --> A2\n@enduml');
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ['A2', 'API']);
  assert.equal(g.edges[0].source, 'API');
  assert.equal(g.edges[0].target, 'A2');
});

check('names are case-sensitive, as in PlantUML (Web and web are two elements)', () => {
  const g = parseGraph('@startuml\ncomponent Web\ncomponent web\nWeb --> web\n@enduml');
  assert.equal(g.nodes.length, 2);
  assert.equal(new Set(g.nodes.map((n) => n.id)).size, 2);
  assert.equal(g.edges.length, 1);
  assert.notEqual(g.edges[0].source, g.edges[0].target);
});

check('an actor in a component diagram keeps it a component diagram', () => {
  const g = parseGraph('@startuml\nactor User\ncomponent Web\nUser --> Web\nUser --> [Admin]\n@enduml');
  assert.equal(g.type, 'component');
  assert.equal(byLabel(g).User.kind, 'actor');
  assert.equal(byLabel(g).Web.kind, 'component');
  assert.equal(g.nodes.length, 3);
});

check('a use-case diagram imports its use cases and arrows, typed usecase', () => {
  const g = parseGraph('@startuml\nactor User\nactor Admin\nrectangle Editor {\n  User --> (Edit diagram)\n  Admin --> (Manage server)\n  (Edit diagram) ..> (Validate) : include\n}\n@enduml');
  assert.equal(g.type, 'usecase');
  assert.ok(['Edit diagram', 'Manage server', 'Validate'].every((u) => byLabel(g)[u]), g.nodes.map((n) => n.label).join());
  assert.equal(g.edges.length, 3);
});

check('brackets in an arrow label do not make it a use-case diagram', () => {
  assert.equal(parseGraph('@startuml\nactor User\ncomponent Web\nUser --> Web : login (v2)\n@enduml').type, 'component');
});

check('a real sequence diagram with an actor is still a sequence', () => {
  assert.equal(parseGraph('@startuml\nactor Alice\nAlice -> Bob : hi\nBob --> Alice : ok\n@enduml').type, 'sequence');
});

check('applying the import back keeps shapes and makes no duplicates', () => {
  const out = serializeGraph(parseGraph(WEB), 'plantuml');
  assert.match(out, /\bcomponent\b[^\n]*Web/);
  assert.match(out, /\bdatabase\b[^\n]*DB/);
  const again = parseGraph(out);
  assert.equal(again.nodes.length, 3);
  assert.equal(again.edges.length, 2);
});

check('state diagrams: each [*] start/end stays its own node', () => {
  const g = parseGraph('@startuml\n[*] --> Idle\nIdle --> Busy : go\nBusy --> [*] : done\n@enduml');
  const stars = g.nodes.filter((n) => n.label === '*');
  assert.equal(stars.length, 2);
  assert.ok(!g.edges.some((e) => e.source === e.target), 'no self-loop through a merged [*]');
});

check('Mermaid: ids stay case-sensitive and equal labels stay separate nodes', () => {
  const g = parseGraph('flowchart TD\n  A[Start] --> a[Next]\n  B[Start] --> a');
  assert.equal(g.nodes.length, 3);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
