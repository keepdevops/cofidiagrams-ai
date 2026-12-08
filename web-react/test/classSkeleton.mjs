// Class diagram -> skeleton code that really compiles. Compilers that are not
// installed are reported as skipped. Run: node test/classSkeleton.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classSkeleton } from '../src/lib/compute/classEmit.js';

let failed = 0;
const test = (name, fn) => {
  try { fn(); console.log(`✅ ${name}`); } catch (err) { failed++; console.error(`❌ ${name}\n   ${err.message}`); }
};

const SHOP = `@startuml
title Shop
interface Priced {
  +price(): float
}
enum Colour {
  RED
  GREEN
}
abstract class Item {
  +name: String
  -id : int
  +{abstract} describe(): String
}
class Book extends Item implements Priced {
  Colour colour
  tags: List<String>
  maker: Unknown
  +open(page: int, type: String): bool
  +open()
}
class "Order Line" as Line
class Order {
  +total(): float
  +add(line: Line): void
}
Order "1" *-- "many" Line : lines
Order --> Priced
Line : +book: Book
Line : next: Line
@enduml`;

const HARD = `@startuml
interface Priced {
  +price(): float
}
interface Taxed extends Priced {
  +tax(rate: float): float
}
class Book implements Taxed {
  label: String
}
class Pen implements Priced, Taxed
class Type
class String
enum Nothing
@enduml`;

const MERMAID = `classDiagram
  class Animal {
    +String name
    +speak() String
    +friends() List~Animal~
  }
  Animal <|-- Dog`;

const dir = mkdtempSync(join(tmpdir(), 'cari_skel_'));
const COMPILE = {
  python: (f) => ['python3', ['-I', '-B', '-c',
    `ns={'__name__':'skel'}; exec(compile(open(${JSON.stringify(f)}).read(),'skel','exec'),ns); [ns[n]() for n in ('Book','Order','Line','Pen') if n in ns]`]],
  cpp: (f) => ['c++', ['-std=c++17', '-fsyntax-only', '-x', 'c++', f]],
  rust: (f) => ['rustc', ['--edition', '2021', '--crate-type', 'lib', '--emit=metadata', '-o', join(dir, 'meta'), f]],
  go: (f) => ['go', ['vet', f]],
};
const EXT = { python: 'py', cpp: 'cpp', rust: 'rs', go: 'go' };

for (const [label, source, format] of [['PlantUML', SHOP, 'plantuml'], ['Hard', HARD, 'plantuml'], ['Mermaid', MERMAID, 'mermaid']]) {
  for (const lang of Object.keys(EXT)) {
    test(`${label} -> ${lang} compiles`, () => {
      const { code, filename } = classSkeleton(source, format, lang);
      assert.ok(filename.endsWith(`.${EXT[lang]}`), filename);
      const file = join(dir, `${label.toLowerCase()}_${lang}.${EXT[lang]}`);
      writeFileSync(file, code);
      const [cmd, args] = COMPILE[lang](file);
      const run = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, GOFLAGS: '' } });
      if (run.error?.code === 'ENOENT') { console.log(`   skipped: ${cmd} is not installed`); return; }
      assert.equal(run.status, 0, `${(run.stderr || run.stdout).slice(0, 900)}\n--- code ---\n${code}`);
    });
  }
}

test('what the diagram says is in the code', () => {
  const py = classSkeleton(SHOP, 'plantuml', 'python');
  assert.equal(py.filename, 'shop.py');
  assert.match(py.code, /class Book\(Item, Priced\):/);
  assert.match(py.code, /self\.lines: list\[Line\] = \[\]/);
  assert.match(py.code, /def open\(self, page: int, type: str\) -> bool:/);
  assert.match(py.code, /def price\(self\) -> float:/);
  assert.match(py.code, /class Order_?Line|class Line/);
});

test('Bash and a diagram with no classes are refused plainly', () => {
  assert.throws(() => classSkeleton(SHOP, 'plantuml', 'bash'), /Bash has no classes/);
  assert.throws(() => classSkeleton('@startuml\n@enduml', 'plantuml', 'python'), /No classes/);
});

process.exit(failed ? 1 : 0);
