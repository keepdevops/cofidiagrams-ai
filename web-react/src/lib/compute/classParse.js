// PlantUML class diagram text -> classes with fields, methods and parents.
// -> { title, classes: [{ name, kind, fields, methods, parents, interfaces, values }] }
//    kind: 'class' | 'abstract' | 'interface' | 'enum'

const DECL = /^(abstract\s+class|abstract|class|interface|enum|entity)\s+("[^"]+"|[\w.]+)(?:\s+as\s+(\w+))?(.*)$/i;
const RELATION = /^([\w.]+)\s*(?:"([^"]*)"\s*)?([<|*o#x+^}{]*[-.]+(?:(?:up|down|left|right|[udlr])[-.]+)?[>|*o#x+^{}]*)\s*(?:"([^"]*)"\s*)?([\w.]+)\s*(?::\s*(.*))?$/;

export const ident = (s) => String(s).trim().replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=\d)/, '_') || 'unnamed';

// A type as written -> { list, name } (name '' when none was written).
export function typeRef(written) {
  const t = String(written || '').trim().replace(/~([^~]+)~/g, '<$1>');
  const many = t.match(/^(?:list|array|set|vector|collection)\s*[<[](.+)[>\]]$/i) || t.match(/^(.+?)\s*(?:\[\s*\]|\[\*\])$/);
  return many ? { list: true, name: many[1].trim() } : { list: false, name: t };
}

// Split on top-level commas: "a: Map<K, V>, b: int" is two parameters.
function commas(text) {
  const out = [];
  let depth = 0;
  let part = '';
  for (const ch of text) {
    if ('<[('.includes(ch)) depth++;
    if ('>])'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(part); part = ''; } else part += ch;
  }
  return [...out, part].map((s) => s.trim()).filter(Boolean);
}

// "name: Type" or "Type name" or "name".
function named(text) {
  const bare = text.replace(/\s*=.*$/, '').trim();
  const colon = bare.match(/^([^:]+?)\s*:\s*(.+)$/);
  if (colon) return { name: ident(colon[1]), type: colon[2] };
  const spaced = bare.match(/^(.+?)\s+([A-Za-z_]\w*)$/);
  return spaced ? { name: spaced[2], type: spaced[1] } : { name: ident(bare), type: '' };
}

function addMember(cls, raw) {
  const isAbstract = /\{abstract\}/i.test(raw);
  const text = raw.replace(/\{[a-z]+\}/gi, '').trim().replace(/^[+\-#~]\s*/, '').replace(/;$/, '');
  if (!text || /^(--|\.\.|==|__)/.test(text)) return;
  if (cls.kind === 'enum' && !text.includes('(')) { cls.values.push(ident(text.replace(/[,(].*$/, ''))); return; }
  const call = text.match(/^(.*?)\(([^()]*(?:\([^()]*\))?[^()]*)\)\s*:?\s*(.*)$/);
  if (!call) {
    const field = named(text);
    if (!cls.fields.some((f) => f.name === field.name)) cls.fields.push(field);
    return;
  }
  const head = call[1].trim().match(/^(?:(.+?)\s+)?([^\s]+)$/);
  if (!head) return;
  cls.methods.push({
    name: ident(head[2]), params: commas(call[2]).map(named),
    returns: call[3] || head[1] || '', abstract: isAbstract,
  });
}

export function parseClasses(source) {
  const classes = new Map();
  const get = (name, kind) => {
    const key = ident(name);
    if (!classes.has(key)) {
      classes.set(key, { name: key, kind: kind || 'class', fields: [], methods: [], parents: [], interfaces: [], values: [] });
    } else if (kind) classes.get(key).kind = kind;
    return classes.get(key);
  };
  const aliases = new Map(); // "Order Line" -> the alias the diagram uses
  const relations = [];
  let open = null; // the class whose { } body we are in
  let note = false;
  let title = '';

  for (const raw of String(source).split('\n')) {
    const line = raw.trim();
    if (note) { note = !/^end\s*note/i.test(line); continue; }
    if (!line || line.startsWith("'") || line.startsWith('@')) continue;
    if (open) {
      if (line === '}') open = null; else addMember(open, line);
      continue;
    }
    let m;
    if (/^note\b/i.test(line)) { note = !line.includes(':'); continue; }
    if ((m = line.match(/^title\s+(.+)$/i))) { title = m[1]; continue; }
    if ((m = line.match(DECL))) {
      const word = m[1].toLowerCase();
      const kind = word.startsWith('abstract') ? 'abstract' : word === 'entity' ? 'class' : word;
      const shown = m[2].replace(/"/g, '');
      if (m[3]) aliases.set(shown, m[3]);
      const cls = get(m[3] || shown, kind);
      const rest = m[4].replace(/<<.*?>>|#\w+/g, '');
      const ext = rest.match(/\bextends\s+([\w.,\s]+?)(?=\bimplements\b|\{|$)/);
      const impl = rest.match(/\bimplements\s+([\w.,\s]+?)(?=\bextends\b|\{|$)/);
      if (ext) cls.parents.push(...commas(ext[1]).map((n) => get(n).name));
      if (impl) cls.interfaces.push(...commas(impl[1]).map((n) => get(n, 'interface').name));
      if (/\{\s*$/.test(rest)) open = cls;
      else if ((m = rest.match(/\{(.*)\}/))) for (const part of m[1].split(';')) addMember(cls, part);
      continue;
    }
    if ((m = line.match(RELATION))) { relations.push(m); continue; }
    if ((m = line.match(/^([\w.]+)\s*:\s*(.+)$/))) addMember(get(m[1]), m[2]);
  }

  for (const [, left, leftCount, arrow, rightCount, right, label] of relations) {
    const a = get(left);
    const b = get(right);
    if (arrow.startsWith('<|') || arrow.startsWith('^')) inherit(b, a);
    else if (arrow.endsWith('|>') || arrow.endsWith('^')) inherit(a, b);
    else {
      // Composition / aggregation: the diamond end holds the other end.
      const [whole, part, count] = /^[*o]/.test(arrow) ? [a, b, rightCount] : /[*o]$/.test(arrow) ? [b, a, leftCount] : [];
      if (!whole) continue;
      const many = /\*|many|\.\./i.test(count || '');
      const name = ident((label || '').replace(/[<>]/g, '') || `${part.name.toLowerCase()}${many ? 's' : ''}`);
      if (!whole.fields.some((f) => f.name === name)) whole.fields.push({ name, type: many ? `List<${part.name}>` : part.name });
    }
  }

  function inherit(child, parent) {
    const list = parent.kind === 'interface' && child.kind !== 'interface' ? child.interfaces : child.parents;
    if (child !== parent && !list.includes(parent.name)) list.push(parent.name);
  }

  // Types written with the shown name point at the alias.
  const rename = (t) => [...aliases].reduce((s, [shown, alias]) => s.split(shown).join(alias), t);
  for (const c of classes.values()) {
    for (const f of c.fields) f.type = rename(f.type);
    for (const m of c.methods) { m.returns = rename(m.returns); for (const p of m.params) p.type = rename(p.type); }
  }
  return { title, classes: ordered([...classes.values()]) };
}

// Parents and interfaces before the classes that use them; a loop is cut.
function ordered(list) {
  const byName = new Map(list.map((c) => [c.name, c]));
  const done = new Set();
  const seen = new Set();
  const out = [];
  const visit = (c) => {
    if (done.has(c.name)) return;
    seen.add(c.name);
    for (const key of ['parents', 'interfaces']) {
      c[key] = c[key].filter((n) => byName.has(n) && (done.has(n) || !seen.has(n)));
      for (const n of c[key]) visit(byName.get(n));
    }
    done.add(c.name);
    out.push(c);
  };
  list.forEach(visit);
  return out;
}
