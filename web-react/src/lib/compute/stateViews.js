// Views that can be drawn straight from a diagram's boxes and arrows, with no
// model: control flow (every state and arrow), module structure (the outer
// blocks) and call graph (what leads to what, flat).

import { parseGraph } from './graphParse.js';
import { detectFormat } from './mdBlocks.js';

export const DIRECT_VIEWS = ['controlflow', 'modules', 'callgraph'];

const alias = (id) => String(id).replace(/[^\w]/g, '_') || 'n';
const text = (s) => String(s).replace(/"/g, "'").replace(/\\n/g, '<br/>'); // Mermaid only breaks lines on <br/>

function read(source) {
  const model = parseGraph(source);
  // Start and end markers get readable names instead of generated ones.
  const names = new Map();
  let count = 0;
  for (const n of model.nodes.filter((x) => x.label === '*')) {
    n.pseudo = model.edges.some((e) => e.source === n.id) ? 'start' : 'end';
    names.set(n.id, `${n.pseudo}_${++count}`);
    n.id = names.get(n.id);
  }
  for (const e of model.edges) {
    e.source = names.get(e.source) || e.source;
    e.target = names.get(e.target) || e.target;
  }
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const kids = new Map();
  for (const n of model.nodes) {
    if (!kids.has(n.parent || '')) kids.set(n.parent || '', []);
    kids.get(n.parent || '').push(n);
  }
  return { model, byId, kids };
}

// Outer states, and any state that holds others, are the blocks.
function blocks({ model, byId, kids }) {
  const isBlock = (n) => !n.pseudo && (!n.parent || kids.has(n.id));
  const lift = (id) => {
    let n = byId.get(id);
    while (n && !isBlock(n)) n = byId.get(n.parent);
    return n?.id;
  };
  const seen = new Set();
  const edges = [];
  for (const e of model.edges) {
    if (byId.get(e.source)?.pseudo || byId.get(e.target)?.pseudo) continue; // where a block begins or ends
    const [source, target] = [lift(e.source), lift(e.target)];
    const key = `${source}>${target}:${e.label}`;
    if (source && target && source !== target && !seen.has(key)) {
      seen.add(key);
      edges.push({ source, target, label: e.label });
    }
  }
  return { shown: isBlock, edges };
}

// When the view asked for is the kind of diagram already there, that diagram is
// the answer. -> its text, or null. `label` is codeSource's name for it.
export function ownView(source, label, view) {
  if (label === 'component diagram with state syntax') {
    if (view === 'state') return source.replace(/^(\s*)(?:rectangle|component)(?=\s)/gm, '$1state');
    // As components: the lines only a state diagram understands are left out.
    if (view === 'component') return source.split('\n').filter((l) => !/\[\*\]|^\s*\w+\s*:\s/.test(l)).join('\n');
    return null;
  }
  const own = { 'state diagram': 'state', 'Lean state machine': 'state', 'component diagram': 'component',
    'class diagram': 'class', 'sequence diagram': 'sequence', 'er diagram': 'er', 'usecase diagram': 'usecase',
    'mindmap diagram': 'mindmap' }[label];
  return own === view ? source : null;
}

// Every box an arrow touches, side by side, with the diagram's own arrows.
function calls({ model, byId }) {
  const edges = model.edges.filter((e) => !byId.get(e.source)?.pseudo && !byId.get(e.target)?.pseudo);
  const used = new Set(edges.flatMap((e) => [e.source, e.target]));
  return { shown: (n) => used.has(n.id), edges, flat: true };
}

// -> diagram text, or null when this view can't be drawn without a model.
export function stateView(source, view, target = 'plantuml') {
  if (!DIRECT_VIEWS.includes(view) || !source.trim()) return null;
  const graph = read(source);
  if (!graph.model.nodes.length) return null;
  const pick = { modules: blocks, callgraph: calls }[view] || (() => ({ shown: () => true, edges: graph.model.edges }));
  const { shown, edges, flat } = pick(graph);
  if (!edges.length && view === 'callgraph') return null;
  const mermaid = target === 'mermaid' || (target === 'same' && detectFormat(source) === 'mermaid');
  const out = mermaid ? ['flowchart TD'] : ['@startuml'];

  const declare = (n, indent) => {
    const inner = flat ? [] : (graph.kids.get(n.id) || []).filter(shown);
    const box = flat ? 'component' : 'rectangle';
    const id = alias(n.id);
    if (mermaid) {
      if (inner.length) {
        out.push(`${indent}subgraph ${id}["${text(n.label)}"]`);
        inner.forEach((c) => declare(c, `${indent}  `));
        out.push(`${indent}end`);
      } else out.push(n.pseudo ? `${indent}${id}(("${n.pseudo}"))` : `${indent}${id}["${text(n.label)}"]`);
    } else if (n.pseudo) out.push(`${indent}circle "${n.pseudo}" as ${id}`);
    else {
      out.push(`${indent}${box} "${n.label.replace(/"/g, "'")}" as ${id}${inner.length ? ' {' : ''}`);
      if (inner.length) {
        inner.forEach((c) => declare(c, `${indent}  `));
        out.push(`${indent}}`);
      }
    }
  };
  (flat ? graph.model.nodes : graph.kids.get('') || []).filter(shown).forEach((n) => declare(n, mermaid ? '  ' : ''));
  for (const e of edges) {
    const [a, b] = [alias(e.source), alias(e.target)];
    if (mermaid) out.push(`  ${a} -->${e.label ? `|"${text(e.label)}"|` : ''} ${b}`);
    else out.push(`${a} --> ${b}${e.label ? ` : ${e.label}` : ''}`);
  }
  if (!mermaid) out.push('@enduml');
  return out.join('\n');
}
