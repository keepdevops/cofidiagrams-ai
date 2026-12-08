// Rust and Go writers for class skeletons (see classEmit.js). Neither has class
// inheritance: a parent's data is held inside the child, and interfaces become
// traits / interfaces.

const HEAD = 'Skeleton written from a class diagram: bodies are left to write.';

const RUST_RESERVED = new Set(['as', 'async', 'await', 'box', 'break', 'const', 'continue', 'dyn', 'else', 'enum',
  'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref',
  'return', 'static', 'struct', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while', 'yield']);
const rs = (n) => (RUST_RESERVED.has(n) ? `${n}_` : n);

export function emitRust(classes, resolve) {
  const type = (written, inField) => {
    const t = resolve(written);
    let one = { int: 'i64', float: 'f64', string: 'String', bool: 'bool', void: '()', any: 'Box<dyn std::any::Any>' }[t.base];
    if (!one) one = t.cls.kind === 'interface' ? `Box<dyn ${rs(t.cls.name)}>` : rs(t.cls.name);
    if (t.list) return `Vec<${one}>`;
    // A struct field holding a struct is boxed: it may point back at its owner.
    if (inField && t.base === 'class' && t.cls.kind !== 'enum') {
      return t.cls.kind === 'interface' ? `Option<${one}>` : `Option<Box<${one}>>`;
    }
    return one;
  };
  const signature = (m) => {
    const params = ['&self', ...m.params.map((p) => `_${p.name}: ${type(p.type)}`)];
    const returns = m.returns && resolve(m.returns).base !== 'void' ? ` -> ${type(m.returns)}` : '';
    return `fn ${rs(m.name)}(${params.join(', ')})${returns}`;
  };
  const byName = new Map(classes.map((c) => [c.name, c]));
  const out = [`//! ${HEAD}`, '#![allow(dead_code, non_snake_case, non_camel_case_types)]'];
  for (const c of classes) {
    out.push('');
    if (c.kind === 'enum') {
      out.push(`pub enum ${rs(c.name)} {`, ...c.values.map((v) => `    ${rs(v)},`), '}');
    } else if (c.kind === 'interface') {
      const supers = c.parents.length ? `: ${c.parents.map(rs).join(' + ')}` : '';
      out.push(`pub trait ${rs(c.name)}${supers} {`, ...c.methods.map((m) => `    ${signature(m)};`), '}');
    } else {
      out.push(`pub struct ${rs(c.name)} {`,
        ...c.parents.map((p) => `    pub ${rs(p.toLowerCase())}_base: Box<${rs(p)}>,`),
        ...c.fields.map((f) => `    pub ${rs(f.name)}: ${type(f.type, true)},`), '}');
      // Methods an interface asks for go in its impl, the rest in the struct's.
      const claimed = new Set();
      // A trait that extends another needs that one implemented too.
      const lineage = (name) => [...byName.get(name).parents.flatMap(lineage), name];
      const traits = [...new Set(c.interfaces.flatMap(lineage))].map((name) => {
        const wanted = byName.get(name).methods.filter((m) => !claimed.has(m.name));
        wanted.forEach((m) => claimed.add(m.name));
        return [name, wanted];
      });
      const own = c.methods.filter((m) => !claimed.has(m.name));
      if (own.length) {
        out.push('', `impl ${rs(c.name)} {`, ...own.map((m) => `    pub ${signature(m)} { todo!("${m.name}") }`), '}');
      }
      for (const [name, wanted] of traits) {
        out.push('', `impl ${rs(name)} for ${rs(c.name)} {`,
          ...wanted.map((m) => `    ${signature(m)} { todo!("${m.name}") }`), '}');
      }
    }
  }
  return `${out.join('\n')}\n`;
}

const GO_RESERVED = new Set(['break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough',
  'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'package', 'range', 'return', 'select', 'struct',
  'switch', 'type', 'var']);
const local = (n) => (GO_RESERVED.has(n) ? `${n}_` : n);
const exported = (n) => n.charAt(0).toUpperCase() + n.slice(1);

export function emitGo(classes, resolve) {
  const type = (written) => {
    const t = resolve(written);
    let one = { int: 'int', float: 'float64', string: 'string', bool: 'bool', void: '', any: 'any' }[t.base];
    if (one === undefined) one = t.cls.kind === 'interface' || t.cls.kind === 'enum' ? exported(t.cls.name) : `*${exported(t.cls.name)}`;
    return t.list ? `[]${one}` : one;
  };
  const signature = (m) => {
    const params = m.params.map((p) => `${local(p.name)} ${type(p.type)}`).join(', ');
    const returns = m.returns ? type(m.returns) : '';
    return `${exported(m.name)}(${params})${returns ? ` ${returns}` : ''}`;
  };
  const out = [`// ${HEAD}`, 'package model'];
  for (const c of classes) {
    const name = exported(c.name);
    out.push('');
    if (c.kind === 'enum') {
      out.push(`type ${name} int`);
      if (c.values.length) {
        out.push('', 'const (', ...c.values.map((v, i) => (i ? `\t${name}${exported(v)}` : `\t${name}${exported(v)} ${name} = iota`)), ')');
      }
    } else if (c.kind === 'interface') {
      out.push(`type ${name} interface {`, ...c.parents.map((p) => `\t${exported(p)}`), ...c.methods.map((m) => `\t${signature(m)}`), '}');
    } else {
      const taken = new Set(c.methods.map((m) => exported(m.name)));
      out.push(`type ${name} struct {`, ...c.parents.map((p) => `\t${exported(p)}`),
        ...c.fields.map((f) => `\t${exported(f.name)}${taken.has(exported(f.name)) ? 'Field' : ''} ${type(f.type)}`), '}');
      for (const m of c.methods) {
        out.push('', `func (self *${name}) ${signature(m)} {`, `\tpanic("${m.name}: not written")`, '}');
      }
    }
  }
  return `${out.join('\n')}\n`;
}
