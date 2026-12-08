// Views that can be drawn straight from a state diagram, with no model:
// control flow (every state and arrow) and module structure (the outer blocks).

import { parseGraph } from './graphParse.js';
import { detectFormat } from './mdBlocks.js';

export const DIRECT_VIEWS = ['controlflow', 'modules'];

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

// -> diagram text, or null when this view can't be drawn without a model.
export function stateView(source, view, target = 'plantuml') {
  if (!DIRECT_VIEWS.includes(view) || !source.trim()) return null;
  const graph = read(source);
  if (!graph.model.nodes.length) return null;
  const { shown, edges } = view === 'modules' ? blocks(graph) : { shown: () => true, edges: graph.model.edges };
  const mermaid = target === 'mermaid' || (target === 'same' && detectFormat(source) === 'mermaid');
  const out = mermaid ? ['flowchart TD'] : ['@startuml'];

  const declare = (n, indent) => {
    const inner = (graph.kids.get(n.id) || []).filter(shown);
    const id = alias(n.id);
    if (mermaid) {
      if (inner.length) {
        out.push(`${indent}subgraph ${id}["${text(n.label)}"]`);
        inner.forEach((c) => declare(c, `${indent}  `));
        out.push(`${indent}end`);
      } else out.push(n.pseudo ? `${indent}${id}(("${n.pseudo}"))` : `${indent}${id}["${text(n.label)}"]`);
    } else if (n.pseudo) out.push(`${indent}circle "${n.pseudo}" as ${id}`);
    else {
      out.push(`${indent}rectangle "${n.label.replace(/"/g, "'")}" as ${id}${inner.length ? ' {' : ''}`);
      if (inner.length) {
        inner.forEach((c) => declare(c, `${indent}  `));
        out.push(`${indent}}`);
      }
    }
  };
  (graph.kids.get('') || []).filter(shown).forEach((n) => declare(n, mermaid ? '  ' : ''));
  for (const e of edges) {
    const [a, b] = [alias(e.source), alias(e.target)];
    if (mermaid) out.push(`  ${a} -->${e.label ? `|"${text(e.label)}"|` : ''} ${b}`);
    else out.push(`${a} --> ${b}${e.label ? ` : ${e.label}` : ''}`);
  }
  if (!mermaid) out.push('@enduml');
  return out.join('\n');
}
