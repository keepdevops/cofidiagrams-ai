// Vertical / horizontal layout for the Editor. Rewrites the diagram text itself,
// so the choice is saved with the diagram and works in every renderer:
//   PlantUML  `top to bottom direction` / `left to right direction` after @start…
//   Mermaid   flowchart/graph header token (TD / LR), `direction TB|LR` in
//             stateDiagram / classDiagram, `gitGraph TB:` / `gitGraph LR:`.
// Diagram kinds with no layout direction (sequence, new-style activity, pie…)
// are refused with a reason instead of producing a diagram that won't render.

import { isLean } from './leanDiagram.js';

const PUML_DIR_RE = /^\s*(left\s+to\s+right|top\s+to\s+bottom)\s+direction\s*$/i;
const PUML_START_RE = /^\s*@start\w+/i;
// Element keywords of diagrams that accept a direction line (checked by rendering).
const PUML_LAYOUT_RE = /(^|\n)\s*(component|class|interface|abstract|enum|usecase|state|node|package|rectangle|artifact|cloud|entity|object|folder|frame)\b|\[\*\]|(^|\n)\s*\(\w[^)]*\)/i;
const PUML_PARTICIPANT_RE = /(^|\n)\s*(participant|boundary|control|collections|queue)\b/i;
const PUML_SEQUENCE_RE = /(^|\n)\s*\w+\s*-+>>?\s*\w+\s*:/i;
const PUML_ACTIVITY_RE = /(^|\n)\s*(start|stop|end)\s*(\n|$)|(^|\n)\s*:[^\n]*;\s*(\n|$)|(^|\n)\s*if\s*\(/i;

const MMD_HEAD_SKIP_RE = /^\s*(%%.*)?$/;
const MMD_FLOW_RE = /^(\s*(?:flowchart|graph))(?:\s+(TB|TD|BT|LR|RL))?\s*$/i;
const MMD_DIRECTION_RE = /^\s*direction\s+(TB|TD|BT|LR|RL)\s*$/i;
const MMD_GIT_RE = /^(\s*gitGraph)(?:\s+(TB|BT|LR)\s*:)?\s*$/i;

const isHorizontal = (token) => /^(LR|RL)$/i.test(token || '');

// Index of a Mermaid diagram's header line, after any front matter and %% lines.
function mermaidHead(lines) {
  let i = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    i = end < 0 ? lines.length : end + 1;
  }
  while (i < lines.length && MMD_HEAD_SKIP_RE.test(lines[i])) i++;
  return i < lines.length ? i : -1;
}

function looksMermaid(text) {
  const lines = text.split('\n');
  const i = mermaidHead(lines);
  return i >= 0 && !PUML_START_RE.test(lines[i]) && /^\s*[\w-]+(\s|$)/.test(lines[i])
    && /^\s*(flowchart|graph|stateDiagram|classDiagram|sequenceDiagram|erDiagram|gitGraph|pie|journey|mindmap|gantt|timeline|quadrantChart|requirementDiagram|C4\w*|sankey|xychart|block)/i.test(lines[i]);
}

// Why a PlantUML diagram can't take a direction, or null when it can.
function plantumlRefusal(text) {
  if (/@start(mindmap|wbs)\b/i.test(text)) return null;
  // Strongest signs first: activity steps and sequence participants never mix with layouts.
  if (PUML_ACTIVITY_RE.test(text)) return 'activity diagrams (start / :step; / stop) always run top to bottom';
  if (PUML_PARTICIPANT_RE.test(text)) return 'sequence diagrams always run top to bottom';
  if (PUML_LAYOUT_RE.test(text)) return null;
  if (PUML_SEQUENCE_RE.test(text)) return 'sequence diagrams always run top to bottom';
  return null;
}

function mermaidKind(line) {
  const word = line.trim().split(/\s+/)[0].toLowerCase();
  if (word === 'flowchart' || word === 'graph') return 'flow';
  if (word.startsWith('statediagram') || word === 'classdiagram') return 'direction';
  if (word === 'gitgraph') return 'git';
  return word;
}

/** 'vertical' | 'horizontal' for a diagram that has a layout direction, else null. */
export function getOrientation(text) {
  if (!text || !text.trim() || isLean(text)) return null;
  const lines = text.split('\n');
  if (looksMermaid(text)) {
    const i = mermaidHead(lines);
    const kind = mermaidKind(lines[i]);
    if (kind === 'flow') return isHorizontal(lines[i].match(MMD_FLOW_RE)?.[2]) ? 'horizontal' : 'vertical';
    if (kind === 'git') return isHorizontal(lines[i].match(MMD_GIT_RE)?.[2] || 'LR') ? 'horizontal' : 'vertical';
    if (kind === 'direction') {
      const d = topLevelDirection(lines, i);
      return d >= 0 && isHorizontal(lines[d].match(MMD_DIRECTION_RE)[1]) ? 'horizontal' : 'vertical';
    }
    return null;
  }
  if (plantumlRefusal(text)) return null;
  const line = lines.find((l) => PUML_DIR_RE.test(l));
  if (line) return /left/i.test(line) ? 'horizontal' : 'vertical';
  return /@start(mindmap|wbs)\b/i.test(text) ? 'horizontal' : 'vertical';
}

// The diagram-level `direction` line: before the first nested `{` block.
function topLevelDirection(lines, head) {
  for (let k = head + 1; k < lines.length; k++) {
    if (lines[k].includes('{')) return -1;
    if (MMD_DIRECTION_RE.test(lines[k])) return k;
  }
  return -1;
}

/** The text with its layout set to `dir` ('vertical' | 'horizontal'). Throws with a reason. */
export function setOrientation(text, dir) {
  if (dir !== 'vertical' && dir !== 'horizontal') throw new Error('choose vertical or horizontal');
  if (!text || !text.trim()) throw new Error('the editor is empty');
  if (isLean(text)) throw new Error('Lean code has no layout; change it on the diagram it was made from');
  const h = dir === 'horizontal';
  const lines = text.split('\n');
  if (looksMermaid(text)) {
    const i = mermaidHead(lines);
    const kind = mermaidKind(lines[i]);
    if (kind === 'flow') {
      lines[i] = `${lines[i].match(MMD_FLOW_RE)?.[1] ?? lines[i].trimEnd()} ${h ? 'LR' : 'TD'}`;
    } else if (kind === 'git') {
      lines[i] = `${lines[i].match(MMD_GIT_RE)?.[1] ?? lines[i].trimEnd()} ${h ? 'LR' : 'TB'}:`;
    } else if (kind === 'direction') {
      const d = topLevelDirection(lines, i);
      const indent = (lines[i + 1] || '').match(/^\s*/)[0] || '  ';
      const line = `${d >= 0 ? lines[d].match(/^\s*/)[0] : indent}direction ${h ? 'LR' : 'TB'}`;
      if (d >= 0) lines[d] = line; else lines.splice(i + 1, 0, line);
    } else {
      throw new Error(`${kind} diagrams have no vertical/horizontal layout`);
    }
    return lines.join('\n');
  }
  const why = plantumlRefusal(text);
  if (why) throw new Error(why);
  const kept = lines.filter((l) => !PUML_DIR_RE.test(l));
  const at = kept.findIndex((l) => PUML_START_RE.test(l)) + 1; // 0 when there is no @start line
  kept.splice(at, 0, h ? 'left to right direction' : 'top to bottom direction');
  return kept.join('\n');
}
