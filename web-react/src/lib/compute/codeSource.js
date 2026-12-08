// What the Code tab can do with the Editor's text.
// -> { kind: 'state' | 'class' | 'other' | 'none', source, format, label, note }
//    state: checked code · class: skeleton · other: a model draft

import { extractBlocks, detectFormat } from './mdBlocks.js';
import { detectLanguage } from './codeDetect.js';
import { leanKind } from './leanExport.js';
import { isLean, leanToPlantuml } from './leanDiagram.js';

const LEAN_NOTE = 'Rebuilt from Lean: states and arrows only (no conditions, actions and nesting). Everything here comes from '
  + 'the diagram shown, not your Lean file.';

const READ_ARM = /^\|\s*\.(«[^»]+»|[\w']+)\s*,\s*(\.(«[^»]+»|[\w']+)|_)\s*=>\s*\S/;
const CATCH_ALL = /^\|\s*_\s*,\s*_\s*=>\s*(none|\[\])\s*$/;

// Lines of `def step` that the diagram reader would pass over without a word.
function unreadArms(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^\s*def\s+step\b/.test(l));
  let unread = 0;
  for (let k = start + 1; start >= 0 && k < lines.length; k++) {
    const line = lines[k].trim();
    if (/^(def|theorem|lemma|end|namespace|inductive|structure|instance|abbrev|\/-)/.test(line)) break;
    if (line.startsWith('|') && !READ_ARM.test(line) && !CATCH_ALL.test(line)) unread++;
  }
  return unread;
}

const result = (kind, source, format, label, note = null) => ({ kind, source, format, label, note });

// Class diagrams that never say the word `class`.
const CLASSY = /<\|[-.]|[-.]\|>|^\s*(interface|enum|abstract)\s+[\w"]/m;

function fromLean(trimmed) {
  const unread = unreadArms(trimmed);
  if (unread) {
    return result('other', trimmed, 'lean4', 'Lean code',
      `${unread} line${unread > 1 ? 's' : ''} of \`step\` can't be read back, so checked code would miss transitions.`);
  }
  try {
    return result('state', leanToPlantuml(trimmed).diagram, 'plantuml', 'Lean state machine', LEAN_NOTE);
  } catch (err) {
    console.info('Lean that is not a state machine, so it can only be drafted:', err.message);
    return result('other', trimmed, 'lean4', 'Lean code', `Not a state machine Code can rebuild (${err.message}).`);
  }
}

export function codeSource(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return result('none', '', null, 'nothing');
  // Lean input is also kept as written: asked for Lean 4, that is the answer.
  // (isLean looks for a state machine or a theorem; a file of plain defs is Lean too.)
  const plain = !/@start\w+|```/.test(trimmed) && detectFormat(trimmed) === 'unknown';
  if (isLean(trimmed) || (plain && detectLanguage(trimmed) === 'lean')) return { ...fromLean(trimmed), lean: trimmed };
  const block = extractBlocks(trimmed)[0];
  if (!block) return result('other', trimmed, 'text', 'text');
  const { code, lang: format } = block;
  let kind = leanKind(code, format);
  if (format === 'mermaid' && /^Mermaid classDiagram/i.test(kind)) kind = 'class';
  if (format === 'plantuml' && (kind === 'sequence' || kind === 'component') && CLASSY.test(code)) kind = 'class';
  if (/@start(json|yaml|wbs|mindmap|gantt|salt)\b/i.test(code)) kind = code.match(/@start(\w+)/i)[1].toLowerCase();
  // `[*]` among rectangles / components reads as "state" but cannot render.
  if (format === 'plantuml' && kind === 'state' && /^\s*(rectangle|component)\s/m.test(code)) {
    return result('other', code, format, 'component diagram with state syntax',
      'This mixes component and state syntax, so it does not render. In the Editor, press Fix ✦.');
  }
  if (kind === 'state' || kind === 'class') return result(kind, code, format, `${kind} diagram`);
  return result('other', code, format, `${kind} diagram`);
}
