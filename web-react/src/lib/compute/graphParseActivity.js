// PlantUML activity diagrams (the ":step;" syntax) -> boxes and arrows, so Graph
// and Designer can show them. Branches, loops and forks are followed; swimlanes,
// notes and styling are ignored.

import { emptyModel } from './graphModel.js';

export function isActivity(code) {
  return /^\s*(start|stop)\s*$/m.test(code) || /^\s*(#\w+\s*)?:[^\n]*[;|<>\]}/]\s*$/m.test(code)
    || /^\s*if\s*\(.*\)\s*(then|is)\b/m.test(code);
}

const paren = (s) => (s || '').replace(/^\(|\)$/g, '').trim();

export function parseActivity(code) {
  const model = emptyModel('plantuml', 'activity');
  const add = (label, kind = 'box') => {
    const id = `a${model.nodes.length}`;
    model.nodes.push({ id, label, kind, x: 0, y: 0, w: 120, h: 44 });
    return id;
  };
  // The arrows waiting for the next step: [{ from, label }].
  let open = [];
  const link = (to) => {
    for (const { from, label } of open) {
      model.edges.push({ id: `e${model.edges.length}`, source: from, target: to, label: label || '', dashed: false });
    }
  };
  const step = (label, kind) => {
    const id = add(label, kind);
    link(id);
    open = [{ from: id }];
    return id;
  };
  const blocks = []; // open if / while / repeat / fork, innermost last
  let pending = null; // a ":" step still waiting for its closing ";"

  for (const raw of code.split('\n')) {
    const line = raw.trim().replace(/^#\w+\s*/, '');
    if (pending !== null) {
      pending += ` ${line}`;
      if (/[;|<>\]}]$/.test(line)) { step(pending.slice(0, -1).trim()); pending = null; }
      continue;
    }
    const top = blocks[blocks.length - 1];
    let m;
    if (!line || line.startsWith("'") || line.startsWith('|') || /^(@|title|skinparam|note|end note)/i.test(line)) continue;
    if (line.startsWith(':')) {
      if (/[;|<>\]}/]$/.test(line)) step(line.slice(1, -1).trim()); else pending = line.slice(1);
    } else if (line === 'start') {
      step('*');
    } else if (/^(stop|end|kill|detach)$/.test(line)) {
      if (line !== 'kill' && line !== 'detach') step('*');
      open = [];
    } else if ((m = line.match(/^elseif\s*\((.*?)\)\s*(?:then)?\s*(\(.*\))?$/))) {
      top.done.push(...open);
      open = [{ from: top.test, label: top.no || 'no' }];
      top.test = step(m[1], 'decision');
      open = [{ from: top.test, label: paren(m[2]) }];
      top.no = '';
    } else if ((m = line.match(/^if\s*\((.*?)\)\s*(?:then|is)?\s*(\(.*?\))?$/))) {
      const test = step(m[1], 'decision');
      blocks.push({ kind: 'if', test, done: [], hasElse: false, no: '' });
      open = [{ from: test, label: paren(m[2]) }];
    } else if ((m = line.match(/^else\b\s*(\(.*\))?$/)) && top?.kind === 'if') {
      top.done.push(...open);
      top.hasElse = true;
      open = [{ from: top.test, label: paren(m[1]) }];
    } else if (/^end\s*if$/.test(line) && top?.kind === 'if') {
      blocks.pop();
      open = [...top.done, ...open, ...(top.hasElse ? [] : [{ from: top.test }])];
    } else if ((m = line.match(/^while\s*\((.*?)\)\s*(?:is\s*(\(.*\)))?$/))) {
      const test = step(m[1], 'decision');
      blocks.push({ kind: 'while', test });
      open = [{ from: test, label: paren(m[2]) }];
    } else if ((m = line.match(/^end\s*while\s*(\(.*\))?$/)) && top?.kind === 'while') {
      blocks.pop();
      link(top.test);
      open = [{ from: top.test, label: paren(m[1]) }];
    } else if (line === 'repeat') {
      blocks.push({ kind: 'repeat', first: model.nodes.length });
    } else if ((m = line.match(/^repeat\s*while\s*\((.*?)\)\s*(?:is\s*(\(.*?\)))?/)) && top?.kind === 'repeat') {
      blocks.pop();
      const test = step(m[1], 'decision');
      const first = model.nodes[top.first];
      if (first) {
        open = [{ from: test, label: paren(m[2]) }];
        link(first.id);
      }
      open = [{ from: test }];
    } else if (/^(fork|split)$/.test(line)) {
      const fork = step('fork');
      blocks.push({ kind: 'fork', fork, done: [] });
    } else if (/^(fork|split)\s+again$/.test(line) && top?.kind === 'fork') {
      top.done.push(...open);
      open = [{ from: top.fork }];
    } else if (/^end\s*(fork|split|merge)\b/.test(line) && top?.kind === 'fork') {
      blocks.pop();
      open = [...top.done, ...open];
      step('join');
    }
  }
  return model;
}
