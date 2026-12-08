// A "mercat" state diagram SVG -> the drawing model of svgEmit.js. Its ids name
// each arrow's two ends.

import { all, assignParents, centre, rectBox, textOf } from './svgDom.js';

// '_20' -> ' ', '_5f' -> '_' (ids are escaped this way).
const unescapeId = (id) => id.replace(/_([0-9a-f]{2})/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)));
const idAfter = (el, kind) => (el.getAttribute('id') || '').split(`__${kind}__`)[1];

function vertex(g) {
  const raw = idAfter(g, 'node');
  const id = unescapeId(raw);
  const circle = g.querySelector('circle');
  if (circle) {
    const at = { x: Number(circle.getAttribute('cx')), y: Number(circle.getAttribute('cy')) };
    return { id, label: '', kind: g.classList.contains('m-node--state-end') ? 'end' : 'start', at };
  }
  const rect = g.querySelector('rect');
  const at = rect ? centre(rectBox(rect)) : null;
  return { id, label: textOf(g) || id, kind: 'box', at };
}

function pathMiddle(path) {
  const n = (path.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number) || [];
  return { x: (n[0] + n[n.length - 2]) / 2, y: (n[1] + n[n.length - 1]) / 2 };
}

export function mercatState(doc) {
  const warnings = [];
  const nodes = all(doc, 'g.m-group').map((g) => {
    const box = rectBox(g.querySelector('rect'));
    // The id is the group's own title; its texts also hold nested groups' titles.
    const id = unescapeId(idAfter(g, 'group'));
    return { id, label: id, kind: 'group', box, at: centre(box) };
  });
  nodes.push(...all(doc, 'g.m-node[data-role="vertex"]').map(vertex));
  const connectors = all(doc, 'g.m-edge');
  const edges = connectors.map((g) => {
    const [from, to] = idAfter(g, 'edge').split('__');
    return { from: unescapeId(from), to: unescapeId(to), label: '' };
  });
  const tags = all(doc, 'g.m-edge-label');
  if (tags.length === edges.length) {
    tags.forEach((tag, i) => { edges[i].label = textOf(tag); });
  } else {
    // Fewer labels than arrows: give each to the arrow drawn nearest, and say so.
    warnings.push('some arrows have no label: check which arrow each label is on');
    const middles = connectors.map((g) => pathMiddle(g.querySelector('path')));
    for (const tag of tags) {
      const at = centre(rectBox(tag.querySelector('rect')));
      const distance = middles.map((m, i) => (edges[i].label ? Infinity : Math.hypot(m.x - at.x, m.y - at.y)));
      const nearest = distance.indexOf(Math.min(...distance));
      if (nearest >= 0) edges[nearest].label = textOf(tag);
    }
  }
  return { type: 'state', nodes: assignParents(nodes), edges, warnings };
}
