// A Mermaid flowchart or state diagram SVG -> the drawing model of svgEmit.js.

import { all, assignParents, centre, offset, rectBox, textOf } from './svgDom.js';

const NEAR = 3; // px: two boxes this close to an arrow's end make it uncertain

const edgePaths = (doc) => all(doc, 'path[data-edge="true"]');

function labels(doc) {
  return new Map(all(doc, 'g.label[data-id]').map((g) => [g.getAttribute('data-id'), textOf(g)]));
}

function style(path) {
  const classes = path.getAttribute('class') || '';
  return {
    line: classes.includes('edge-pattern-dotted') ? 'dotted' : classes.includes('edge-thickness-thick') ? 'thick' : undefined,
    head: path.hasAttribute('marker-end'),
    tail: path.hasAttribute('marker-start'),
  };
}

// A self-loop is drawn as three paths, X-cyclic-special-1 / mid / 2.
function loops(doc) {
  const text = labels(doc);
  const found = new Map();
  for (const path of edgePaths(doc)) {
    const m = /^(.*)-cyclic-special-(1|mid|2)$/.exec(path.getAttribute('data-id') || '');
    if (!m) continue;
    const edge = found.get(m[1]) || { from: m[1], to: m[1], label: '' };
    edge.label = text.get(path.getAttribute('data-id')) || edge.label;
    if (m[2] === '2') Object.assign(edge, style(path));
    found.set(m[1], edge);
  }
  return [...found.values()];
}

const plainEdges = (doc) => edgePaths(doc).filter((p) => !/-cyclic-special-|----note-/.test(p.getAttribute('data-id') || ''));

// ---- flowchart ---------------------------------------------------------------

function flowShape(g) {
  const shape = g.querySelector('.label-container');
  if (!shape) return 'rectangle';
  if (shape.localName === 'polygon') return 'hexagon';
  if (shape.localName === 'circle' || shape.localName === 'ellipse') return 'usecase';
  return shape.localName === 'path' && /^M[^a-z]*a/.test(shape.getAttribute('d') || '') ? 'database' : 'rectangle';
}

// 'L_a_b_c_0' -> the one split where both halves are boxes.
function ends(id, ids) {
  const parts = id.replace(/^L_/, '').replace(/_\d+$/, '').split('_');
  const found = [];
  for (let i = 1; i < parts.length; i += 1) {
    const [from, to] = [parts.slice(0, i).join('_'), parts.slice(i).join('_')];
    if (ids.has(from) && ids.has(to)) found.push({ from, to });
  }
  if (!found.length) throw new Error(`could not tell which boxes the arrow ${id} joins`);
  return found;
}

export function mermaidFlow(doc) {
  const svgId = doc.documentElement.getAttribute('id') || '';
  const warnings = [];
  const nodes = all(doc, 'g.cluster').map((g) => {
    const box = rectBox(g.querySelector('rect'));
    const raw = g.getAttribute('id') || '';
    const id = raw.startsWith(`${svgId}-`) ? raw.slice(svgId.length + 1) : raw;
    return { id, label: textOf(g.querySelector('.cluster-label')) || id, kind: 'group', box, at: centre(box) };
  });
  for (const g of all(doc, 'g.node')) {
    const found = /flowchart-(.+)-\d+$/.exec(g.getAttribute('id') || '');
    if (!found) continue;
    nodes.push({ id: found[1], label: textOf(g), kind: 'box', shape: flowShape(g), at: offset(g) });
  }
  const ids = new Set(nodes.map((n) => n.id));
  const text = labels(doc);
  const edges = plainEdges(doc).map((path) => {
    const id = path.getAttribute('data-id');
    const found = ends(id, ids);
    if (found.length > 1) warnings.push(`arrow ${id} could join ${found.map((e) => `${e.from} → ${e.to}`).join(' or ')}`);
    return { ...found[0], label: text.get(id) || '', ...style(path) };
  });
  const placed = nodes.filter((n) => n.kind === 'box');
  const spread = (axis) => Math.max(...placed.map((n) => n.at[axis])) - Math.min(...placed.map((n) => n.at[axis]));
  return {
    type: 'flow',
    direction: placed.length > 1 && spread('x') > spread('y') ? 'LR' : 'TB',
    nodes: assignParents(nodes),
    edges: [...edges, ...loops(doc)],
    warnings,
  };
}

// ---- state diagram -----------------------------------------------------------

function stateNode(g) {
  const found = /state-(.+)-\d+$/.exec(g.getAttribute('id') || '');
  if (!found) return null;
  const id = found[1];
  const at = offset(g);
  const rect = g.querySelector('rect.basic, rect.label-container');
  const half = (w, h) => ({ x: at.x - w, y: at.y - h, right: at.x + w, bottom: at.y + h });
  const box = rect ? rectBox(rect) : half(7, 7);
  if (g.querySelector('circle.state-start')) return { id, label: '', kind: 'start', box, at };
  if (id.endsWith('_end')) return { id, label: '', kind: 'end', box, at };
  const rows = textOf(g);
  const outline = g.querySelector('path')?.getAttribute('d') || '';
  // Unlabelled shapes: a choice is a diamond, a fork or join a thin bar.
  if (!rows && /^M0 14 C/.test(outline)) return { id, label: '', kind: 'choice', box: half(14, 14), at };
  const bar = !rows && /^M-([\d.]+) -([\d.]+) L/.exec(outline);
  if (bar && Math.min(bar[1], bar[2]) <= 6) return { id, label: '', kind: 'fork', box: half(Number(bar[1]), Number(bar[2])), at };
  return { id, label: rows || id, kind: 'box', box, at };
}

// How far a point is from a box's outline.
function away(p, b) {
  const dx = Math.max(b.x - p.x, 0, p.x - b.right);
  const dy = Math.max(b.y - p.y, 0, p.y - b.bottom);
  if (dx || dy) return Math.hypot(dx, dy);
  return Math.min(p.x - b.x, b.right - p.x, p.y - b.y, b.bottom - p.y);
}

function touching(point, nodes, id, warnings) {
  const near = nodes.map((n) => ({ n, d: away(point, n.box) })).sort((a, b) => a.d - b.d);
  if (!near.length) throw new Error('the picture has arrows but no boxes');
  if (near[1] && near[1].d - near[0].d < NEAR) {
    warnings.push(`arrow ${id}: its end touches both ${near[0].n.id} and ${near[1].n.id}; took ${near[0].n.id}`);
  }
  return near[0].n.id;
}

export function mermaidState(doc) {
  const warnings = [];
  const nodes = all(doc, 'g.statediagram-cluster').map((g) => {
    const box = rectBox(g.querySelector('rect.outer') || g.querySelector('rect'));
    const id = g.getAttribute('data-id');
    return { id, label: textOf(g.querySelector('.cluster-label')) || id, kind: 'group', box, at: centre(box) };
  }).filter((n) => n.id);
  for (const g of all(doc, 'g.node:not(.statediagram-note)')) {
    const node = stateNode(g);
    if (node && !nodes.some((n) => n.id === node.id)) nodes.push(node);
  }
  for (const g of all(doc, 'g.statediagram-note')) {
    const id = /state-(.+)----note-\d+$/.exec(g.getAttribute('id') || '')?.[1];
    const state = nodes.find((n) => n.id === id);
    if (state) state.note = textOf(g);
    else warnings.push(`a note was left out: "${textOf(g)}"`);
  }
  if (doc.querySelector('.divider')) warnings.push('concurrent regions are not rebuilt: add the -- lines yourself');
  const text = labels(doc);
  const edges = plainEdges(doc).map((path) => {
    const id = path.getAttribute('data-id');
    const raw = path.getAttribute('data-points');
    if (!raw) throw new Error('this Mermaid version does not record where its arrows go');
    const points = JSON.parse(atob(raw));
    const at = offset(path);
    const end = (p) => touching({ x: p.x + at.x, y: p.y + at.y }, nodes, id, warnings);
    return { from: end(points[0]), to: end(points[points.length - 1]), label: text.get(id) || '' };
  });
  // A bar that more arrows enter than leave is a join.
  for (const n of nodes.filter((x) => x.kind === 'fork')) {
    if (edges.filter((e) => e.to === n.id).length > edges.filter((e) => e.from === n.id).length) n.kind = 'join';
  }
  return { type: 'state', nodes: assignParents(nodes), edges: [...edges, ...loops(doc)], warnings };
}
