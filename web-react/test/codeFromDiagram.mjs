// Code from a diagram: what is sent to the bridge, what is accepted back, and what the
// status line says. Plain Node, bridge stubbed. Run: node test/codeFromDiagram.mjs
import assert from 'node:assert/strict';
import { codeStatus } from '../src/lib/compute/codeStatus.js';
import { codeFromDiagram } from '../src/lib/data/codeGen.js';

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const reply = (status = 'checked', lean = 'confirmed', more = {}) => ({
  code: 'x = 1', filename: 'door.py', language: 'python', warnings: [],
  check: { status, detail: 'the reason', matched: 12, total: 12 },
  lean: { status: lean, detail: 'checker not running' }, ...more,
});
const sent = [];
let answer = reply();
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.fetch = async (url, opts) => {
  sent.push({ url, body: JSON.parse(opts.body) });
  return { ok: true, status: 200, json: async () => answer };
};
const STATE = '@startuml\n[*] --> Home\nHome --> About : about\n@enduml';

await check('checked and confirmed is the only ok', () => {
  const s = codeStatus(reply());
  assert.equal(s.kind, 'ok');
  assert.equal(s.canSave, true);
  assert.equal(s.text, "Checked: 12 of 12 cases match the app's reading of the diagram. Lean confirmed the expected answers.");
});
await check('not confirmed warns and says why', () => {
  const s = codeStatus(reply('checked', 'not_confirmed'));
  assert.deepEqual([s.kind, s.canSave], ['warn', true]);
  assert.match(s.text, /^Checked: 12 of 12 .*Lean did not confirm: checker not running/);
});
await check('not checked warns', () => {
  const s = codeStatus(reply('not_checked', 'confirmed'));
  assert.deepEqual([s.kind, s.canSave], ['warn', true]);
  assert.match(s.text, /^Not checked: the reason/);
});
await check('failed is an error and cannot be saved', () => {
  const s = codeStatus(reply('failed', 'confirmed'));
  assert.deepEqual([s.kind, s.canSave], ['error', false]);
  assert.match(s.text, /^Failed: the reason/);
});
await check('Lean disagreeing is a failure whatever the programs did', () => {
  for (const status of ['checked', 'not_checked']) {
    const s = codeStatus(reply(status, 'disagrees'));
    assert.deepEqual([s.kind, s.canSave], ['error', false]);
    assert.match(s.text, /^Failed: Lean disagrees: checker not running/);
  }
});
await check('edited or out-of-date results stop claiming to be checked', () => {
  const edited = codeStatus(reply(), { edited: true });
  assert.equal(edited.kind, 'warn');
  assert.doesNotMatch(edited.text, /^Checked/);
  const stale = codeStatus(reply(), { stale: true });
  assert.equal(stale.kind, 'warn');
  assert.match(stale.text, /Get code again/);
  assert.equal(codeStatus(reply('failed'), { edited: true }).canSave, false);
});

await check('sends the state diagram and the language', async () => {
  const got = await codeFromDiagram(STATE, 'rust');
  assert.equal(got.code, 'x = 1');
  assert.match(sent.at(-1).url, /\/api\/code$/);
  assert.deepEqual(sent.at(-1).body, { source: STATE, language: 'rust' });
});
await check('refuses other diagrams and prose without asking the bridge', async () => {
  const before = sent.length;
  await assert.rejects(codeFromDiagram('@startuml\nAlice -> Bob : hi\n@enduml', 'go'), /state diagram/);
  await assert.rejects(codeFromDiagram('# Notes\n\nJust words.', 'go'), /state diagram|No diagram/);
  await assert.rejects(codeFromDiagram('', 'go'), /No diagram/);
  assert.equal(sent.length, before);
});
await check('a reply missing its check result is rejected', async () => {
  answer = reply('checked', 'confirmed', { check: undefined });
  await assert.rejects(codeFromDiagram(STATE, 'go'), /unexpected reply/);
  answer = reply('great');
  await assert.rejects(codeFromDiagram(STATE, 'go'), /unexpected reply/);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
