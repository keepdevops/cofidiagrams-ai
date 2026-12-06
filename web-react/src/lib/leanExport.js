// Helpers for the Fix / Convert "State → Lean 4" mode. The translation itself is
// done by the bridge (POST /api/convert, target 'lean4'); this only decides what
// can be sent and what the exported file is called.

import { detectPlantumlType } from './convert.js';

// Why a block can't be exported, or null when it can.
export function leanBlockProblem(code, srcFmt) {
  if (srcFmt !== 'plantuml') return 'Lean export needs a PlantUML state diagram (this block is ' + srcFmt + ')';
  const type = detectPlantumlType(code);
  if (type !== 'state') return `Lean export needs a state diagram; this looks like a ${type} diagram`;
  return null;
}

// File name from the diagram's `title`, e.g. "ESP32 camera" -> "esp32-camera".
export function leanFileName(code) {
  const m = /^\s*title\s+(.+)$/im.exec(code || '');
  const slug = (m ? m[1] : '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'state-machine';
}
