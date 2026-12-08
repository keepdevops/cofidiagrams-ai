// Tree-shaped diagrams (mind map, WBS, Mermaid mindmap, JSON, YAML) -> a root
// with children, so Graph and Designer can show them.

import { emptyModel } from './graphModel.js';

// rows: [{ depth, label }] in reading order -> a model with parent -> child edges.
function fromRows(rows, format, type) {
  const model = emptyModel(format, type);
  const path = []; // the latest row at each depth
  for (const { depth, label } of rows) {
    const id = `t${model.nodes.length}`;
    model.nodes.push({ id, label, kind: 'box', x: 0, y: 0, w: 120, h: 44 });
    while (path.length && path[path.length - 1].depth >= depth) path.pop();
    const parent = path[path.length - 1];
    if (parent) model.edges.push({ id: `e${model.edges.length}`, source: parent.id, target: id, label: '', dashed: false });
    path.push({ depth, id });
  }
  return model;
}

const body = (code) => code.split('\n').filter((l) => l.trim() && !/^\s*(@|%%|'|<\/?style)/.test(l));

// @startmindmap / @startwbs: the number of *, + or - is the depth.
export function parseStarTree(code, type) {
  const rows = [];
  for (const line of body(code)) {
    const m = line.trim().match(/^([*+-]+)_?\s*(?:\[#\w+\])?\s*:?(.*?);?$/);
    if (m) rows.push({ depth: m[1].length, label: m[2].replace(/^\(\(|\)\)$/g, '').trim() });
  }
  return fromRows(rows, 'plantuml', type);
}

// Mermaid `mindmap`: indentation is the depth; the shape around a label is dropped.
export function parseMermaidMindmap(code) {
  const rows = body(code).filter((l) => !/^\s*(mindmap|---|title\b)/.test(l)).map((l) => ({
    depth: l.match(/^\s*/)[0].length,
    label: l.trim().replace(/^\w*(\(\(|\{\{|\)\)|\(|\[|\))(.*?)(\)\)|\}\}|\(\(|\)|\]|\()$/, '$2').trim(),
  }));
  return fromRows(rows, 'mermaid', 'mindmap');
}

const scalar = (v) => (v === null || typeof v !== 'object' ? String(v) : null);

export function parseJsonTree(code) {
  const text = body(code).filter((l) => !/^\s*#highlight/.test(l)).join('\n');
  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    console.warn('JSON diagram did not parse:', err.message);
    throw new Error(`the JSON is not valid: ${err.message}`);
  }
  const rows = [{ depth: 0, label: 'JSON' }];
  const walk = (v, depth) => {
    for (const [key, child] of Object.entries(v)) {
      const leaf = scalar(child);
      rows.push({ depth, label: leaf === null ? key : `${key}: ${leaf}` });
      if (leaf === null) walk(child, depth + 1);
    }
  };
  if (scalar(value) === null) walk(value, 1); else rows.push({ depth: 1, label: scalar(value) });
  return fromRows(rows, 'plantuml', 'json');
}

// Plain YAML (maps and "- " lists), read by indentation.
export function parseYamlTree(code) {
  const rows = [{ depth: -1, label: 'YAML' }];
  for (const line of body(code).filter((l) => !/^\s*(#|---)/.test(l))) {
    const item = line.trim().startsWith('- ');
    const depth = line.match(/^\s*/)[0].length + (item ? 1 : 0);
    rows.push({ depth, label: line.trim().replace(/^- /, '').replace(/:$/, '') });
  }
  return fromRows(rows, 'plantuml', 'yaml');
}
