// What a model-drafted view can be held to: its box names and arrows must be the
// diagram's own (or, for pasted code, its names must appear in the code).
// Wording, fields and order are not checked, and the report says so.

import { parseGraph } from './graphParse.js';

const norm = (s) => String(s).replace(/\\n/g, ' ').toLowerCase().replace(/[^a-z0-9]/g, '');
const DIRECTED = ['sequence', 'component', 'state', 'callgraph', 'controlflow', 'modules'];
const EITHER_WAY = ['class', 'er']; // a relationship has no one direction

// Lines that look like they join two things, whether or not the parser read them.
function arrowLines(draft) {
  return draft.split('\n')
    .map((l) => l.replace(/"[^"]*"/g, 'q').replace(/\[[^\]]*\]/g, 'b').split(' : ')[0].trim())
    .filter((l) => !/^('|skinparam|title|note|legend)/i.test(l) && /\S\s*[<|*o}]*(--|\.\.|->|<-)[->.|*o{\]]*\s*\S/.test(l))
    .length;
}

function againstCode(code, drawn) {
  const found = (name) => new RegExp(`(^|\\W)${name.replace(/[^\w]/g, '\\$&')}($|\\W)`).test(code);
  // Only names shaped like identifiers can be looked up; prose labels are not judged.
  return drawn.nodes
    .map((n) => n.label.replace(/\(.*\)$/, ''))
    .filter((l) => /^[A-Za-z_][\w.:]*$/.test(l) && !found(l) && !found(l.split(/\.|::/).pop()));
}

// -> { checked, against, invented, wrong, kept, total, used, boxes, unread }
export function checkDraft(source, draft, view, { code = false } = {}) {
  const drawn = parseGraph(draft);
  const real = drawn.nodes.filter((n) => n.label !== '*');
  const base = { checked: true, against: code ? 'code' : 'diagram', invented: [], added: [], wrong: [], kept: 0, total: 0, used: 0, boxes: 0 };
  const unread = Math.max(0, arrowLines(draft) - drawn.edges.length);
  if (code) return { ...base, invented: againstCode(source, { nodes: real }), unread };

  const model = parseGraph(source);
  const boxes = model.nodes.filter((n) => n.label !== '*');
  if (!boxes.length || !real.length) return { ...base, checked: false, unread };
  const byName = new Map();
  for (const n of boxes) for (const key of [norm(n.id), norm(n.label)]) if (!byName.has(key)) byName.set(key, n);

  const marker = { id: '*', label: '[*]' }; // start / end: no name, but its arrows count
  const match = new Map(real.map((n) => [n.id, byName.get(norm(n.label))]));
  // A use case diagram needs actors and a system box that no other diagram holds.
  const own = (n) => view === 'usecase' && (n.kind === 'actor' || drawn.nodes.some((c) => c.parent === n.id));
  const added = real.filter((n) => !match.get(n.id) && n.kind === 'actor' && own(n)).map((n) => n.label);
  for (const n of drawn.nodes) if (n.label === '*') match.set(n.id, marker);
  const invented = real.filter((n) => !match.get(n.id) && !own(n)).map((n) => n.label);
  const used = new Set([...match.values()].filter((n) => n && n !== marker).map((n) => n.id));

  const ids = new Set(boxes.map((n) => n.id));
  const end = (id) => (ids.has(id) ? id : '*');
  const every = new Set(model.edges.map((e) => `${end(e.source)}>${end(e.target)}`));
  const pairs = new Set([...every].filter((p) => !p.startsWith('*>') && !p.endsWith('>*')));
  const wrong = [];
  const kept = new Set();
  if (DIRECTED.includes(view) || EITHER_WAY.includes(view)) {
    for (const e of drawn.edges) {
      const [a, b] = [match.get(e.source), match.get(e.target)];
      if (!a || !b) continue; // already reported as a box that is not there
      const [forward, back] = [`${a.id}>${b.id}`, `${b.id}>${a.id}`];
      // In a sequence, a dashed arrow back is the reply to a message.
      const reply = EITHER_WAY.includes(view) || (view === 'sequence' && e.dashed);
      if (every.has(forward)) kept.add(forward);
      else if (reply && every.has(back)) kept.add(back);
      else wrong.push([a.label, b.label]);
    }
  }
  return { ...base, invented, added, wrong, kept: [...kept].filter((p) => pairs.has(p)).length, total: DIRECTED.includes(view) ? pairs.size : 0,
    used: used.size, boxes: boxes.length, unread };
}

const some = (list) => `${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`;

export const mistakes = (check) => check.invented.length + check.wrong.length + check.unread;

// -> { text, clean } for the status line.
export function describeCheck(check) {
  if (!check.checked) return { clean: false, text: 'Nothing in it could be checked against your diagram.' };
  const parts = [];
  if (check.invented.length) parts.push(`not in your ${check.against}: ${some(check.invented)}`);
  if (check.wrong.length) parts.push(`arrows your diagram does not have: ${some(check.wrong.map(([a, b]) => `${a} → ${b}`))}`);
  if (check.unread) parts.push(`${check.unread} line(s) could not be checked`);
  if (check.total) parts.push(`it has ${check.kept} of ${check.total} of your arrows`);
  else if (check.boxes) parts.push(`it uses ${check.used} of ${check.boxes} of your names`);
  if (check.added.length) parts.push(`actors the model added: ${some(check.added)}`);
  const clean = mistakes(check) === 0;
  if (clean) {
    parts.unshift(check.against === 'code' ? 'no box is named after something missing from your code' : 'every box and arrow checked is in your diagram');
    return { clean, text: `${parts.join('; ')}. Wording, fields and order are not checked.` };
  }
  return { clean, text: `${parts.join('; ')}.` };
}
