// Parse PlantUML / Mermaid source into the interactive graph model. Phase 1
// targets box-and-arrow diagrams (component, deployment, flow, class, state, ER,
// usecase, object); sequence/mindmap are handled best-effort. Reuses the type
// detectors from convert.js.

import { detectFormat } from './mdBlocks.js';
import { detectPlantumlType, detectMermaidType } from './convert.js';
import { emptyModel, nodeId } from './graphModel.js';
import { isLean, leanToPlantuml } from './leanDiagram.js';
import { isActivity, parseActivity } from './graphParseActivity.js';
import { parseStarTree, parseMermaidMindmap, parseJsonTree, parseYamlTree } from './graphParseTree.js';

// -down-> / -[#blue]-> / .up.> are the same arrow with a hint inside it. Names,
// quoted text and labels are matched first so that nothing inside them changes.
const HINTED = /("[^"]*"|\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|\|[^|]*\|| : .*$)|([<|*o}]*[-.=])(?:\[[#\w,;=]+\]|up|down|left|right|[udlr])+(?=[-.=]|>)/g;
const plainArrow = (line) => line
  .replace(HINTED, (all, kept, start) => kept ?? start)
  // Mermaid `A -- text --> B` is `A -->|text| B`.
  .replace(/^(\s*\w+(?:[[({]+[^\])}]*[\])}]+)?)\s+--\s+([^-|>][^|>]*?)\s+-->\s*/, '$1 -->|$2| ');

const strip = (code) =>
  (code || '')
    .replace(/@start\w+.*\n?/i, '')
    .replace(/@end\w+.*\n?/i, '')
    .split('\n')
    .map((l) => l.replace(/^\s*'.*$/, '').trimEnd()) // drop puml line comments
    .map(plainArrow)
    .filter((l) => l.trim() && !/^%%/.test(l.trim()) && !/^(skinparam|title|hide|scale|@|note|end note|left to right|top to bottom)/i.test(l.trim()));

// A connector that joins two operands (longest, most-specific first).
const ARROW = '(?:<\\|--|--\\|>|\\|\\|--o\\{|\\}o--\\|\\||<\\.\\.|\\.\\.>|<--|-->|<-|->|\\*--|--\\*|o--|--o|--|\\.\\.+|==+>|<==+|==+)';
// One operand: [Label] | "Label" | (usecase) | id | id[Label] | id[(DB)] | id{Q} | id((X))
const OPND = '(\\[[^\\]]+\\]|"[^"]+"|\\w+(?:[\\[({]+[^\\]})]*[\\])}]+)?|\\([^)]+\\))';
const EDGE_RE = new RegExp(`^${OPND}\\s*${ARROW}(?:\\|([^|]*)\\|)?\\s*${OPND}\\s*(?::\\s*(.*))?$`);

const DECL_RE = /^(?:abstract\s+)?(component|node|rectangle|package|cloud|folder|frame|database|queue|artifact|card|class|state|object|usecase|participant|actor|entity|interface|boundary|control|collections|circle)\s+("[^"]+"|\w+)(?:\s+as\s+(\w+))?/i;

// Extract { id, label } from one operand token, or null.
function operand(tok) {
  const t = (tok || '').trim();
  let m;
  if ((m = t.match(/^\[(.+)\]$/))) return { id: nodeId(m[1]), label: m[1].trim() };
  if ((m = t.match(/^\((.+)\)$/))) return { id: nodeId(m[1]), label: m[1].trim() };
  if ((m = t.match(/^"(.+)"$/))) return { id: nodeId(m[1]), label: m[1].trim() };
  if ((m = t.match(/^(\w+)\s*[[({]+\s*["']?(.+?)["']?\s*[\])}]+$/))) return { id: m[1], label: m[2].replace(/^[([{]+|[)\]}]+$/g, '').trim() };
  if ((m = t.match(/^(\w+)$/))) return { id: m[1], label: m[1] };
  return null;
}

const isDashed = (arrow) => /\.\./.test(arrow);

// PlantUML grouping keywords map to our visual container kinds (cloud/folder/
// frame have no shape of their own → render as a package container).
const CONTAINER_KIND = {
  package: 'package', node: 'node', component: 'component',
  cloud: 'package', folder: 'package', frame: 'package', rectangle: 'package',
};

// Declared PlantUML element keyword → the Designer shape kind it draws as (the
// serializer writes these back as the same keywords). Others draw as a box.
const DECL_KIND = { component: 'component', database: 'database', actor: 'actor', node: 'node', card: 'rounded' };

// A declared name's id: the alias if given, the name as written if unquoted
// (PlantUML's own element code, which arrows use), else a slug of the quoted name.
const declId = (name, alias) => alias || (/^"/.test(name) ? nodeId(name.replace(/"/g, '')) : name);

// Generic box-and-arrow parser shared by most diagram types. A brace-depth stack
// tracks `package { … }` nesting so children get a `parent` (→ Designer groups).
function parseBoxArrow(code, format, type) {
  const model = emptyModel(format, type);
  const byId = new Map();
  const stack = []; // ids of the open container(s), innermost last
  // PlantUML: `Web`, `[Web]`, `"Web"` and `component Web` are one element, found by
  // its exact (case-sensitive) name; an alias (`as WS`) is the only name of an aliased
  // element. Mermaid matches node ids only (labels can repeat).
  const plant = format === 'plantuml';
  const names = new Map(); // exact name or alias → node
  // `[*]` is a start/end pseudo-state, not a name: every occurrence is its own node.
  const pseudo = (op) => op.label === '*';
  const remember = (node, keys) => {
    if (!plant || node.label === '*') return;
    for (const k of keys) if (k && !names.has(k)) names.set(k, node);
  };
  const find = (op, byName = true) => (pseudo(op) ? undefined
    : plant ? (byName && names.get(op.label)) || names.get(op.id) : byId.get(op.id));
  // Slug ids can clash for different names (Web / web); keep node ids unique.
  const freeId = (id) => { let n = 2; let out = id; while (byId.has(out)) out = `${id}_${n++}`; return out; };
  // kind: set for declarations (a later declaration also sets the kind of a node
  // first met in an arrow); byName: false when an explicit alias names it.
  const ensure = (op, { decl = false, kind, byName = true } = {}) => {
    if (!op) return null;
    const existing = find(op, byName);
    if (existing) {
      if (decl && op.label) existing.label = op.label;
      if (decl && kind) existing.kind = kind;
      remember(existing, [op.id, byName ? op.label : null]);
      return existing;
    }
    const node = { id: freeId(op.id), label: op.label, kind: kind || 'box', x: 0, y: 0, w: 120, h: 44 };
    if (stack.length) node.parent = stack[stack.length - 1];
    byId.set(node.id, node);
    remember(node, [op.id, byName ? op.label : null]);
    model.nodes.push(node);
    return node;
  };

  for (const raw of strip(code)) {
    const line = raw.trim();
    if (line === '}') { stack.pop(); continue; }
    if (line === '{') continue;
    if (/\{$/.test(line)) {
      const decl = line.match(DECL_RE);          // e.g. package "X" as Y {
      if (decl) {
        const kind = CONTAINER_KIND[decl[1].toLowerCase()] || 'package';
        const node = ensure({ id: declId(decl[2], decl[3]), label: decl[2].replace(/"/g, '') }, { decl: true, kind, byName: !decl[3] });
        if (node) stack.push(node.id);
      }
      continue;
    }
    const em = line.match(EDGE_RE);
    const connectorish = em && /[-.=]/.test(line.slice(em[1].length).split(em[3])[0] || '');
    if (em && connectorish) {
      const a = operand(em[1]);
      const b = operand(em[3]);
      if (a && b) {
        const na = ensure(a);
        const nb = ensure(b);
        const arrow = line.replace(em[1], '').replace(em[3], '');
        const label = (em[2] || em[4] || '').trim(); // mermaid |label| or : label
        model.edges.push({ id: `e_${na.id}_${nb.id}_${model.edges.length}`, source: na.id, target: nb.id, label, dashed: isDashed(arrow) });
        continue;
      }
    }
    const dm = line.match(DECL_RE);
    if (dm) {
      const kind = DECL_KIND[dm[1].toLowerCase()];
      ensure({ id: declId(dm[2], dm[3]), label: dm[2].replace(/"/g, '') }, { decl: true, kind, byName: !dm[3] });
      continue;
    }
    const bm = line.match(/^\[([^\]]+)\]$/);      // standalone [Component]
    if (bm) { ensure({ id: nodeId(bm[1]), label: bm[1].trim() }, { decl: true, kind: 'component' }); continue; }
    const cm = line.match(/^class\s+("[^"]+"|\w+)/i); // class without relations handled above
    if (cm) ensure({ id: nodeId(cm[1].replace(/"/g, '')), label: cm[1].replace(/"/g, '') }, { decl: true });
  }
  return model;
}

// Sequence: participants -> nodes; messages -> ordered edges (best-effort).
function parseSequence(code, format) {
  const model = emptyModel(format, 'sequence');
  const byId = new Map();
  const ensure = (id, label) => {
    if (!byId.has(id)) { const n = { id, label: label || id, kind: 'actor', x: 0, y: 0, w: 120, h: 44 }; byId.set(id, n); model.nodes.push(n); }
    return byId.get(id);
  };
  let seq = 0;
  for (const raw of strip(code)) {
    const line = raw.trim();
    let m;
    if ((m = line.match(/^(?:participant|actor|boundary|database|control)\s+"?([^"]+?)"?\s+as\s+(\w+)/i))) { ensure(m[2], m[1]); continue; }
    if ((m = line.match(/^(?:participant|actor|boundary|database|control)\s+(\w+)/i))) { ensure(m[1], m[1]); continue; }
    if ((m = line.match(/^(\w+)\s*(--?>>?|->>?)\s*(\w+)\s*:?\s*(.*)$/))) {
      ensure(m[1]); ensure(m[3]);
      model.edges.push({ id: `e${seq}`, source: m[1], target: m[3], label: `${++seq}. ${m[4].trim()}`.trim(), dashed: /--/.test(m[2]) });
    }
  }
  return model;
}

// Diagrams with no boxes to move: why Graph and Designer can't show them.
const NO_BOXES = [
  [/^\s*@startgantt|^\s*gantt\b/im, 'a Gantt chart'], [/^\s*@startsalt|^\s*salt\s*$/im, 'a wireframe (salt)'],
  [/^\s*@startmath|^\s*@startlatex/im, 'a formula'], [/^\s*pie\b/i, 'a pie chart'],
  [/^\s*journey\b/i, 'a user journey'], [/^\s*gitGraph\b/i, 'a gitGraph history'],
  [/^\s*(timeline|quadrantChart|xychart)/i, 'a chart'], [/^\s*@startditaa|^\s*ditaa\b/im, 'ASCII art (ditaa)'],
  [/^\s*(robust|concise)\s+"/m, 'a timing diagram'],
];

export function graphProblem(source) {
  const found = NO_BOXES.find(([re]) => re.test(source || ''));
  return found ? `This is ${found[1]}: it has no boxes and arrows to edit here` : null;
}

// Top-level: detect format + type and dispatch.
export function parseGraph(source) {
  // Lean state machines import as the state diagram they describe.
  if (isLean(source)) return parseGraph(leanToPlantuml(source).diagram);
  const text = source || '';
  const format = detectFormat(text) === 'mermaid' ? 'mermaid' : 'plantuml';
  if (/@startjson\b/i.test(text)) return parseJsonTree(text);
  if (/@startyaml\b/i.test(text)) return parseYamlTree(text);
  if (/@startwbs\b/i.test(text)) return parseStarTree(text, 'wbs');
  let type = format === 'mermaid' ? detectMermaidType(text) : detectPlantumlType(text);
  if (format === 'plantuml' && (type === 'activity' || type === 'sequence') && isActivity(text)) return parseActivity(text);
  // The `A --> B : label` heuristic over-claims sequence for box diagrams that
  // use bare aliases (e.g. our own serialized output). Only treat it as sequence
  // when there are real sequence signals.
  // An actor or database doesn't make it a sequence when the diagram also declares
  // box elements or uses [Component] brackets (PlantUML draws those as a component
  // diagram); `participant` and the like always mean sequence.
  if (type === 'sequence' && !/(^|\n)\s*(participant|boundary|control|collections)\b/i.test(text)
      && /((^|\n)\s*(rectangle|component|node|class|state|package|card|cloud|folder|frame|usecase)\b|[\s>-]\[[^\]\n]+\]|^\[[^\]\n]+\])/im.test(text)) {
    // A use case is `usecase X`, or `(X)` at a line start or right after an arrow.
    type = /(^|\n)\s*(usecase\b|\([^()\n]+\))|[->.]\s*\([^()\n]+\)/i.test(text) ? 'usecase' : 'component';
  }
  if (type === 'mindmap') return format === 'mermaid' ? parseMermaidMindmap(text) : parseStarTree(text, 'mindmap');
  if (type === 'sequence') return parseSequence(text, format);
  return parseBoxArrow(text, format, type === 'flow' ? 'flow' : type);
}
