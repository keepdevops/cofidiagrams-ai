// Lean 4 writer for class skeletons (see classEmit.js). Core Lean only: classes
// are structures, interfaces are type classes, method bodies are `sorry`.
// Lean needs a type declared before it is used, so a field that points forward
// (a loop in the diagram) is written as a comment to add by hand.

const HEAD = 'Skeleton written from a class diagram: bodies are left to write (`sorry`).';

const RESERVED = new Set(['at', 'axiom', 'by', 'class', 'def', 'deriving', 'do', 'else', 'end', 'example', 'extends',
  'for', 'from', 'fun', 'have', 'if', 'import', 'in', 'inductive', 'instance', 'let', 'match', 'mutual', 'namespace',
  'open', 'private', 'section', 'show', 'structure', 'then', 'theorem', 'universe', 'variable', 'where', 'with',
  'Type', 'Prop', 'Sort', 'syntax', 'macro', 'return']);
// Names core Lean already uses for its own types.
const TAKEN = new Set(['String', 'Int', 'Nat', 'Float', 'Bool', 'Unit', 'List', 'Option', 'Array', 'Type', 'Prop',
  'Empty', 'Task', 'Thread', 'IO', 'Char', 'Prod', 'Sum', 'Error', 'Function', 'Monad', 'Ord', 'Repr', 'Add']);

const field = (n) => (RESERVED.has(n) ? `«${n}»` : n);
const typeName = (n) => (TAKEN.has(n) ? `${n}'` : field(n));

export function emitLean(classes, resolve) {
  const byName = new Map(classes.map((c) => [c.name, c]));
  const declared = new Set();
  const out = [`/-! ${HEAD} -/`, 'set_option linter.unusedVariables false'];

  // -> { type, zero } or { why } when Lean can't say it here.
  const lean = (written, self) => {
    const t = resolve(written);
    const simple = {
      int: ['Int', '0'], float: ['Float', '0.0'], string: ['String', '""'], bool: ['Bool', 'false'], void: ['Unit', '()'],
    }[t.base];
    let one;
    let zero;
    if (simple) [one, zero] = simple;
    else if (t.base === 'any') return { why: t.written ? `type ${t.written} is not in the diagram` : 'no type given' };
    else if (t.cls.kind === 'interface') return { why: `${t.cls.name} is an interface` };
    else if (!declared.has(t.cls.name) && t.cls.name !== self) return { why: `refers forward to ${t.cls.name}` };
    else {
      one = typeName(t.cls.name);
      if (t.cls.kind !== 'enum') [one, zero] = [`Option ${one}`, 'none'];
    }
    if (t.list) return { type: `List ${one.includes(' ') ? `(${one})` : one}`, zero: '[]' };
    return { type: one, zero };
  };
  const value = (written) => {
    const t = lean(written);
    return t.why ? 'Unit' : t.type;
  };

  for (const c of classes.filter((x) => x.kind === 'enum')) {
    declared.add(c.name);
    out.push('', `inductive ${typeName(c.name)} where`, ...c.values.map((v) => `  | ${field(v)}`));
  }

  const inherited = (c) => c.parents.flatMap((p) => [...byName.get(p).fields.map((f) => f.name), ...inherited(byName.get(p))]);
  for (const c of classes.filter((x) => x.kind === 'class' || x.kind === 'abstract')) {
    const parents = c.parents.filter((p) => declared.has(p)).map(typeName);
    out.push('', `structure ${typeName(c.name)}${parents.length ? ` extends ${parents.join(', ')}` : ''} where`);
    const have = new Set(inherited(c));
    for (const f of c.fields.filter((x) => !have.has(x.name))) {
      const t = lean(f.type, c.name);
      if (t.why) out.push(`  -- ${f.name} : ${f.type || '?'}  (${t.why}; add by hand)`);
      else out.push(`  ${field(f.name)} : ${t.type}${t.zero === undefined ? '' : ` := ${t.zero}`}`);
    }
    declared.add(c.name);
  }

  const signature = (m, first) => [first, ...m.params.map((p) => value(p.type)),
    m.returns ? value(m.returns) : 'Unit'].join(' → ');
  const interfaces = classes.filter((x) => x.kind === 'interface');
  // An interface's methods, with those of the interfaces it extends.
  const methodsOf = (name) => [...byName.get(name).parents.flatMap(methodsOf), ...byName.get(name).methods];
  const covers = (name, other) => byName.get(name).parents.some((p) => p === other || covers(p, other));
  for (const c of interfaces) {
    const supers = c.parents.map((p) => `${typeName(p)} α`).join(', ');
    const above = new Set(c.parents.flatMap(methodsOf).map((m) => m.name));
    out.push('', `class ${typeName(c.name)} (α : Type)${supers ? ` extends ${supers}` : ''} where`,
      ...c.methods.filter((m) => !above.has(m.name)).map((m) => `  ${field(m.name)} : ${signature(m, 'α')}`));
  }

  for (const c of classes.filter((x) => x.kind === 'class' || x.kind === 'abstract')) {
    const own = typeName(c.name);
    const taken = new Set([...c.fields.map((f) => f.name), ...inherited(c)]);
    const wanted = c.interfaces.filter((i) => !c.interfaces.some((other) => other !== i && covers(other, i)));
    const promised = new Set(wanted.flatMap(methodsOf).map((m) => m.name));
    for (const m of c.methods.filter((x) => !promised.has(x.name))) {
      const params = m.params.map((p) => `(${field(p.name)} : ${value(p.type)})`);
      out.push('', `def ${own}.${field(taken.has(m.name) ? `${m.name}'` : m.name)} ${['(self : ' + own + ')', ...params].join(' ')}`
        + ` : ${m.returns ? value(m.returns) : 'Unit'} := sorry`);
    }
    for (const name of wanted) {
      const methods = [...new Map(methodsOf(name).map((m) => [m.name, m])).values()];
      out.push('', `instance : ${typeName(name)} ${own} where`,
        ...methods.map((m) => `  ${field(m.name)} := ${m.params.length ? `fun ${['_', ...m.params.map(() => '_')].join(' ')}` : 'fun _'} => sorry`));
    }
  }
  return `${out.join('\n')}\n`;
}
