// Class diagram -> skeleton code: every type, field and method, bodies left to
// write. No model; what the diagram does not say is not invented.

import { parseClasses, typeRef, ident } from './classParse.js';
import { mermaidToPlantuml } from './convert.js';
import { emitPython, emitCpp } from './classEmitPyCpp.js';
import { emitRust, emitGo } from './classEmitRustGo.js';
import { emitLean } from './classEmitLean.js';

const EMIT = { python: [emitPython, 'py'], cpp: [emitCpp, 'cpp'], rust: [emitRust, 'rs'], go: [emitGo, 'go'], lean: [emitLean, 'lean'] };

const PRIMITIVE = {
  int: 'int', integer: 'int', long: 'int', short: 'int', number: 'float', float: 'float', double: 'float',
  decimal: 'float', string: 'string', str: 'string', text: 'string', char: 'string', bool: 'bool', boolean: 'bool',
  void: 'void', none: 'void',
};

// What a written type means here: { list, base, cls } with base one of
// 'int' | 'float' | 'string' | 'bool' | 'void' | 'class' | 'any'.
function resolver(classes) {
  const byName = new Map(classes.map((c) => [c.name, c]));
  return (written) => {
    const { list, name } = typeRef(written);
    const base = PRIMITIVE[name.toLowerCase()];
    if (base) return { list, base };
    const cls = byName.get(ident(name));
    return cls ? { list, base: 'class', cls } : { list, base: 'any', written: name };
  };
}

// Interface and {abstract} methods a concrete class has to carry itself.
function owed(cls, byName) {
  const have = new Set();
  const need = [];
  const walk = (c, inherited) => {
    for (const m of c.methods) {
      if (inherited && (c.kind === 'interface' || m.abstract)) need.push(m); else have.add(m.name);
    }
    for (const n of [...c.parents, ...c.interfaces]) walk(byName.get(n), true);
  };
  walk(cls, false);
  return need.filter((m) => !have.has(m.name) && have.add(m.name));
}

const unique = (methods, key) => [...new Map(methods.map((m) => [key(m), m]).reverse()).values()].reverse();

export function classSkeleton(source, format, language) {
  if (language === 'bash') throw new Error('Bash has no classes: pick another language');
  if (!EMIT[language]) throw new Error(`No class skeletons for ${language}`);
  const puml = format === 'mermaid' ? mermaidToPlantuml(source, 'class') : source;
  const { title, classes } = parseClasses(puml);
  if (!classes.length) throw new Error('No classes found in the diagram');
  const byName = new Map(classes.map((c) => [c.name, c]));
  const overloads = language === 'cpp' ? (m) => `${m.name}/${m.params.length}` : (m) => m.name;
  const full = classes.map((c) => ({
    ...c,
    methods: unique(c.kind === 'class' ? [...c.methods, ...owed(c, byName)] : c.methods, overloads),
  }));
  const [emit, ext] = EMIT[language];
  const base = ident((format === 'mermaid' ? '' : title).toLowerCase());
  return {
    code: emit(full, resolver(full)),
    filename: `${base === 'unnamed' ? 'classes' : base}.${ext}`,
    count: full.length,
  };
}
