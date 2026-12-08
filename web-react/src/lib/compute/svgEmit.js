// A drawing scraped from an SVG -> PlantUML. Pure.
// model: { type: 'state'|'flow', direction?, warnings: [],
//   nodes: [{ id, label, parent, kind: 'box'|'group'|'start'|'end'|'choice'|'fork'|'join', shape?, note? }],
//   edges: [{ from, to, label, line?: 'dotted'|'thick', head?, tail? }] }

// Some renderers draw a PlantUML declaration they could not read as a box's text.
const DECL_RE = /^"([^"]*)"\s+as\s+([\w.]+)(?:\s*:\s*([\s\S]*))?$/;
const oneLine = (text) => String(text || '').trim().replace(/\r?\n/g, '\\n');
const quoted = (text) => `"${oneLine(text).replace(/"/g, '<U+0022>')}"`;

// Folds each declaration box into the state it names.
function mergeDeclarations({ nodes, edges }) {
  const byId = new Map(nodes.map((n) => [n.id, { ...n }]));
  const renamed = new Map();
  for (const n of [...byId.values()]) {
    const found = DECL_RE.exec(n.label || '');
    if (!found) continue;
    const [, label, alias, description] = found;
    const bare = byId.get(alias);
    const merged = {
      ...n, ...(bare && bare !== n ? { note: bare.note } : {}),
      id: alias, label, description, kind: bare?.kind === 'group' ? 'group' : n.kind,
    };
    byId.delete(n.id);
    byId.set(alias, merged);
    renamed.set(n.id, alias);
  }
  const now = (id) => renamed.get(id) ?? id;
  return {
    nodes: [...byId.values()].map((n) => ({ ...n, parent: n.parent === null ? null : now(n.parent) })),
    edges: edges.map((e) => ({ ...e, from: now(e.from), to: now(e.to) })),
  };
}

// PlantUML names are letters, digits, '_' and '.'.
function names(nodes) {
  const used = new Set();
  const out = new Map();
  for (const n of nodes) {
    const base = n.id.replace(/[^\p{L}\p{N}_.]/gu, '_') || 'node';
    let name = base;
    for (let i = 2; used.has(name); i += 1) name = `${base}_${i}`;
    used.add(name);
    out.set(n.id, name);
  }
  return out;
}

function arrow({ line, head = true, tail = false }) {
  const body = line === 'dotted' ? '..' : '--';
  const left = tail ? '<' : '';
  const right = head ? '>' : '';
  if (line === 'thick') return `${left}-[thickness=3]-${right}`;
  return `${left}${body}${right}`;
}

function declare(n, name, type) {
  const label = n.label && n.label !== name;
  if (type === 'flow') {
    return `${n.kind === 'group' ? 'rectangle' : n.shape || 'rectangle'} ${quoted(n.label || n.id)} as ${name}`;
  }
  const stereotype = n.kind === 'choice' ? ' <<choice>>' : n.kind === 'fork' ? ' <<fork>>' : n.kind === 'join' ? ' <<join>>' : '';
  return `state ${label ? `${quoted(n.label)} as ${name}` : name}${stereotype}`;
}

export function toPlantuml(model) {
  const { nodes, edges } = mergeDeclarations(model);
  const { type } = model;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const dot = (n) => n.kind === 'start' || n.kind === 'end';
  const real = nodes.filter((n) => !dot(n));
  const name = names(real);

  const chain = (id) => {
    const out = [];
    for (let p = byId.get(id)?.parent ?? null; p !== null && !out.includes(p); p = byId.get(p)?.parent ?? null) out.unshift(p);
    return out;
  };
  // An arrow is written where both its ends live; a [*] end lives with the other end.
  const home = (e) => {
    const ends = [byId.get(e.from), byId.get(e.to)];
    if (ends.some((n) => !n)) throw new Error(`an arrow joins an unknown box (${e.from} → ${e.to})`);
    const [a, b] = ends.map((n) => chain(n.id));
    if (dot(ends[0])) return b.at(-1) ?? null;
    if (dot(ends[1])) return a.at(-1) ?? null;
    let common = null;
    for (let i = 0; i < Math.min(a.length, b.length) && a[i] === b[i]; i += 1) common = a[i];
    return common;
  };
  const ref = (id) => (dot(byId.get(id)) ? '[*]' : name.get(id));

  const write = (scope, indent) => {
    const out = [];
    for (const n of real.filter((x) => (x.parent ?? null) === scope)) {
      const head = `${indent}${declare(n, name.get(n.id), type)}`;
      if (n.kind === 'group') out.push(`${head} {`, ...write(n.id, `${indent}  `), `${indent}}`);
      else out.push(head);
      if (n.description) out.push(`${indent}${name.get(n.id)} : ${oneLine(n.description)}`);
      if (n.note) out.push(`${indent}note right of ${name.get(n.id)} : ${oneLine(n.note)}`);
    }
    for (const e of edges.filter((x) => home(x) === scope)) {
      const label = oneLine(e.label);
      out.push(`${indent}${ref(e.from)} ${arrow(e)} ${ref(e.to)}${label ? ` : ${label}` : ''}`);
    }
    return out;
  };

  return [
    '@startuml',
    "' Rebuilt from the picture, not from the original source: check it.",
    ...model.warnings.map((w) => `' ▲ ${w}`),
    ...(model.direction === 'LR' ? ['left to right direction'] : []),
    ...write(null, ''),
    '@enduml',
  ].join('\n');
}
