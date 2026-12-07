// Helpers for the Fix / Convert "State → Lean 4" mode. The translation itself is
// done by the bridge (POST /api/convert, target 'lean4'); this only decides what
// can be sent and what the exported file is called.

import { detectPlantumlType } from './convert.js';

// What a block is, for Lean: 'state' (exports directly), 'flowchart' (draft a
// state diagram first: PlantUML activity or Mermaid flowchart/graph), or the
// diagram's own kind (sequence, class, …), which Lean can't use.
export function leanKind(code, srcFmt) {
  if (srcFmt === 'mermaid') {
    const head = (code || '').split('\n').map((l) => l.trim())
      .find((l) => l && l !== '---' && !l.startsWith('%%') && !/^\w+\s*:/.test(l)) || '';
    if (/^stateDiagram(-v2)?\b/i.test(head)) return 'state';
    if (/^(flowchart|graph)\b/i.test(head)) return 'flowchart';
    return `Mermaid ${head.split(/\s/)[0] || 'unknown'}`;
  }
  if (srcFmt !== 'plantuml') return srcFmt;
  const type = detectPlantumlType(code);
  return type === 'activity' ? 'flowchart' : type;
}

// Why a block can't be exported, or null when it can.
export function leanBlockProblem(code, srcFmt) {
  const kind = leanKind(code, srcFmt);
  if (kind === 'state') return null;
  if (kind === 'flowchart') return 'This is a flowchart: use Activity → State (AI) to draft a state diagram first';
  return `Lean export needs a state diagram (PlantUML or Mermaid stateDiagram); this looks like a ${kind} diagram`;
}

// File name from the diagram's `title` (PlantUML `title X`, Mermaid `title: X`),
// e.g. "ESP32 camera" -> "esp32-camera".
export function leanFileName(code) {
  const m = /^\s*title\s*:?\s+(.+)$/im.exec(code || '');
  const slug = (m ? m[1] : '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'state-machine';
}
