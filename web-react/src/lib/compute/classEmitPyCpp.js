// Python and C++ writers for class skeletons (see classEmit.js).

const HEAD = 'Skeleton written from a class diagram: bodies are left to write.';

const PY_RESERVED = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
  'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']);
const py = (n) => (PY_RESERVED.has(n) ? `${n}_` : n);

export function emitPython(classes, resolve) {
  const type = (written) => {
    const t = resolve(written);
    const one = { int: 'int', float: 'float', string: 'str', bool: 'bool', void: 'None', any: 'object' }[t.base]
      ?? py(t.cls.name);
    return t.list ? `list[${one}]` : one;
  };
  const field = (f) => {
    const t = resolve(f.type);
    if (t.list) return `self.${py(f.name)}: ${type(f.type)} = []`;
    const zero = { int: '0', float: '0.0', string: "''", bool: 'False' }[t.base];
    return zero ? `self.${py(f.name)}: ${type(f.type)} = ${zero}` : `self.${py(f.name)}: ${type(f.type)} | None = None`;
  };
  const out = [`"""${HEAD}"""`, 'from __future__ import annotations', '',
    'from abc import ABC, abstractmethod', 'from enum import Enum, auto'];
  const byName = new Map(classes.map((c) => [c.name, c]));
  // Naming a base that another base already has makes Python refuse the class.
  const covers = (name, other) => [...byName.get(name).parents, ...byName.get(name).interfaces]
    .some((p) => p === other || covers(p, other));
  for (const c of classes) {
    const listed = [...c.parents, ...c.interfaces];
    const bases = listed.filter((b) => !listed.some((other) => other !== b && covers(other, b))).map(py);
    if (c.kind === 'enum') bases.push('Enum');
    else if (!bases.length && c.kind !== 'class') bases.push('ABC');
    out.push('', '', `class ${py(c.name)}${bases.length ? `(${bases.join(', ')})` : ''}:`);
    const body = [];
    if (c.kind === 'enum') body.push(...c.values.map((v) => `    ${py(v)} = auto()`));
    else if (c.fields.length) {
      body.push('    def __init__(self) -> None:', '        super().__init__()', ...c.fields.map((f) => `        ${field(f)}`));
    }
    for (const m of c.methods) {
      const abstract = c.kind === 'interface' || (c.kind === 'abstract' && m.abstract);
      const params = ['self', ...m.params.map((p) => (p.type ? `${py(p.name)}: ${type(p.type)}` : py(p.name)))];
      if (body.length) body.push('');
      if (abstract) body.push('    @abstractmethod');
      body.push(`    def ${py(m.name)}(${params.join(', ')}) -> ${m.returns ? type(m.returns) : 'None'}:`,
        `        raise NotImplementedError('${m.name}')`);
    }
    out.push(...(body.length ? body : ['    pass']));
  }
  return `${out.join('\n')}\n`;
}

const CPP_RESERVED = new Set(['auto', 'bool', 'break', 'case', 'catch', 'char', 'class', 'const', 'continue',
  'default', 'delete', 'do', 'double', 'else', 'enum', 'explicit', 'export', 'extern', 'false', 'float', 'for',
  'friend', 'goto', 'if', 'inline', 'int', 'long', 'namespace', 'new', 'operator', 'private', 'protected', 'public',
  'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'template', 'this', 'throw',
  'true', 'try', 'typedef', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'while']);
const cc = (n) => (CPP_RESERVED.has(n) ? `${n}_` : n);

export function emitCpp(classes, resolve) {
  const type = (written, none = 'std::any') => {
    const t = resolve(written);
    const one = {
      int: 'int', float: 'double', string: 'std::string', bool: 'bool', void: 'void', any: t.written ? 'std::any' : none,
    }[t.base] ?? (t.cls.kind === 'enum' ? cc(t.cls.name) : `std::shared_ptr<${cc(t.cls.name)}>`);
    return t.list ? `std::vector<${one}>` : one;
  };
  const enums = classes.filter((c) => c.kind === 'enum');
  const others = classes.filter((c) => c.kind !== 'enum');
  const out = [`// ${HEAD}`, '#include <any>', '#include <memory>', '#include <stdexcept>', '#include <string>',
    '#include <vector>', ''];
  for (const e of enums) out.push(`enum class ${cc(e.name)} { ${e.values.map(cc).join(', ')} };`);
  for (const c of others) out.push(`class ${cc(c.name)};`);
  for (const c of others) {
    const bases = [...c.parents.map((p) => `public ${cc(p)}`), ...c.interfaces.map((i) => `public virtual ${cc(i)}`)];
    out.push('', `class ${cc(c.name)}${bases.length ? ` : ${bases.join(', ')}` : ''} {`, 'public:');
    if (c.kind !== 'class' || c.parents.length === 0) out.push(`    virtual ~${cc(c.name)}() = default;`);
    for (const f of c.fields) out.push(`    ${type(f.type)} ${cc(f.name)}{};`);
    for (const m of c.methods) {
      const returns = m.returns ? type(m.returns) : 'void';
      const params = m.params.map((p) => `${type(p.type)} ${cc(p.name)}`).join(', ');
      if (c.kind === 'interface' || m.abstract && c.kind === 'abstract') out.push(`    virtual ${returns} ${cc(m.name)}(${params}) = 0;`);
      else out.push(`    virtual ${returns} ${cc(m.name)}(${params}) { throw std::logic_error("${m.name}: not written"); }`);
    }
    out.push('};');
  }
  return `${out.join('\n')}\n`;
}
