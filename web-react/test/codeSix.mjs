// Six languages in the Code tab: detection, Lean skeletons compiled by the real
// checker, and the side-by-side view. Run: node test/codeSix.mjs
// (app, bridge and Lean checker up; SMOKE_URL, BRIDGE_URL, SHOTS)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { detectLanguage, CODE_LANGS } from '../src/lib/compute/codeDetect.js';
import { classSkeleton } from '../src/lib/compute/classEmit.js';

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message.slice(0, 600)}`); }
};

const SAFE_DIV = {
  python: 'def safe_div(a: int, b: int) -> float | None:\n    if b == 0:\n        return None\n    return a / b\n\nprint(safe_div(10, 2))',
  cpp: '#include <iostream>\n#include <optional>\nstd::optional<double> safe_div(int a, int b) {\n    if (b == 0) return std::nullopt;\n    return static_cast<double>(a) / b;\n}',
  rust: 'fn safe_div(a: f64, b: f64) -> Result<f64, &\'static str> {\n    if b == 0.0 { Err("divide by zero") } else { Ok(a / b) }\n}\nfn main() {\n    match safe_div(10.0, 2.0) { Ok(r) => println!("{}", r), Err(e) => println!("{}", e) }\n}',
  bash: 'safe_div() {\n    local a=$1 b=$2\n    if [ "$b" -eq 0 ]; then\n        return 1\n    fi\n    awk "BEGIN {print $a / $b}"\n}',
  go: 'package main\n\nimport "fmt"\n\nfunc safeDiv(a, b float64) (float64, error) {\n    return a / b, nil\n}',
  lean: 'def safeDiv (a b : Float) : Option Float :=\n  if b == 0.0 then\n    none\n  else\n    some (a / b)\n\ndef main : IO Unit := do\n  match safeDiv 10.0 2.0 with\n  | some res => IO.println s!"Result: {res}"\n  | none     => IO.println "Error: divide by zero"',
};

await test('six languages, each recognised from your safe_div', () => {
  assert.deepEqual(CODE_LANGS.map((l) => l.label), ['Python', 'C++', 'Rust', 'Go', 'Bash', 'Lean 4']);
  for (const [lang, code] of Object.entries(SAFE_DIV)) assert.equal(detectLanguage(code), lang, `${lang} snippet`);
});

await test('Python that only looks a bit like Lean stays Python', () => {
  for (const code of ['print("it s!")\nimport os', 'def g(y: int = 2): return (y := 3)']) {
    assert.equal(detectLanguage(code), 'python', code);
  }
});

const SHOP = `@startuml
interface Priced {
  +price(): float
}
interface Taxed extends Priced {
  +tax(rate: float): float
}
enum Colour {
  RED
  GREEN
}
abstract class Item {
  +name: String
}
class Book extends Item implements Taxed {
  Colour colour
  tags: List<String>
  maker: Unknown
  shelf: Shelf
  +open(page: int, type: String): bool
  +name(): String
}
class Shelf {
  books: List<Book>
  next: Shelf
}
class Empty
enum Nothing
class Type
class String
class Pen implements Priced, Taxed
Item : favourite: Book
@enduml`;

const BRIDGE = process.env.BRIDGE_URL || 'http://127.0.0.1:8770';
await test('a Lean class skeleton compiles in the real checker', async () => {
  const { code, filename } = classSkeleton(SHOP, 'plantuml', 'lean');
  assert.ok(filename.endsWith('.lean'));
  assert.match(code, /structure Book extends Item where/);
  assert.match(code, /inductive Colour/);
  assert.match(code, /class Taxed .*extends Priced/);
  const reply = await (await fetch(`${BRIDGE}/api/lean/check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: code }),
  })).json();
  const errors = (reply.messages || []).filter((m) => m.severity === 'error').map((m) => `line ${m.line}: ${m.message}`);
  assert.deepEqual(errors, [], `${errors.join('\n')}\n${code}`);
});

const URL = process.env.SMOKE_URL || 'http://localhost:5180/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page.goto(URL);
const button = (name) => page.getByRole('button', { name, exact: true });
const view = page.locator('.from-diagram');
const open = async (text) => {
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), text);
  await page.reload();
  await button('Code').click();
};
const language = (value) => view.getByLabel('Language').selectOption(value);
const status = view.locator('.statusbar');
const card = (label) => view.locator(`.code-card[aria-label="${label}"]`);
const cardSays = (label, text) => card(label).locator('.code-card-status', { hasText: text }).waitFor({ timeout: 180000 });
const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const STATE = '@startuml\ntitle Lamp\n[*] --> Off\nOff --> On : press\nOn --> Off : press\n@enduml';
const LABELS = CODE_LANGS.map((l) => l.label);

await test('Lean 4 for a state diagram is checked by Lean', async () => {
  await open(STATE);
  await language('lean');
  await status.filter({ hasText: 'Lean checked' }).waitFor({ timeout: 120000 });
  assert.equal(await status.getAttribute('data-kind'), 'ok');
  await page.waitForFunction(() => /inductive State/.test(document.querySelector('.code-output .cm-content')?.textContent || ''));
});

await test('All languages: a state diagram, six checked results', async () => {
  await language('all');
  for (const label of LABELS) await cardSays(label, label === 'Lean 4' ? 'Lean checked' : 'Checked:');
  await shot('six-state');
});

await test('All languages: a class diagram, skeletons; Bash says why not', async () => {
  await open(SHOP);
  await language('all');
  for (const label of LABELS) await cardSays(label, label === 'Bash' ? 'Bash has no classes' : 'Skeleton');
  await cardSays('Lean 4', 'Lean accepts it');
  await shot('six-class');
});

await test('All languages: anything else drafts one at a time, marked unchecked', async () => {
  const asked = [];
  await page.route('**/api/code/draft', (route) => {
    const { language: lang } = route.request().postDataJSON();
    asked.push(lang);
    if (lang === 'go') return route.fulfill({ status: 502, json: { error: 'model fell over' } });
    return route.fulfill({ json: { code: `// ${lang}\n`, filename: `draft.${lang}`, language: lang, checked: false, model: 'stub' } });
  });
  await open('@startuml\nAlice -> Bob : ping\n@enduml');
  await language('all');
  assert.deepEqual(asked, []);
  await button('Draft code ✦').click();
  for (const label of LABELS) await cardSays(label, label === 'Go' ? 'model fell over' : 'Unchecked draft');
  assert.deepEqual(asked, ['python', 'cpp', 'rust', 'go', 'bash', 'lean']);
  await shot('six-draft');
  await page.unroute('**/api/code/draft');
});

await test('Lean in the Editor is shown as written for Lean 4, and checked', async () => {
  await open('theorem two : 1 + 1 = 2 := rfl');
  await language('lean');
  await status.filter({ hasText: 'Lean checked' }).waitFor({ timeout: 60000 });
  assert.match(await view.locator('.code-output .cm-content').innerText(), /theorem two/);
});

await test('sorry and axiom never get a green tick', async () => {
  for (const [source, word] of [['def answer : Nat := sorry', 'sorry'],
    ['axiom cheat : False\ntheorem t : 1 = 2 := cheat.elim', 'axiom'], ['theorem t : 1 = 2 := sorry', 'sorry']]) {
    await open(source);
    await language('lean');
    await status.filter({ hasText: word }).waitFor({ timeout: 60000 });
    assert.notEqual(await status.getAttribute('data-kind'), 'ok', source);
  }
});

await test('pasted Lean is recognised on Code → diagram', async () => {
  await open(STATE);
  await button('Code → diagram').click();
  await button('Pasted code').click();
  const input = page.locator('.to-diagram .cm-content:visible').first();
  await input.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(SAFE_DIV.lean);
  await page.locator('.to-diagram .badge', { hasText: 'lang: lean' }).waitFor({ timeout: 5000 });
});

await browser.close();
process.exit(failed ? 1 : 0);
