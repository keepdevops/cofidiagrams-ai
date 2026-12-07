// File ▸ Save As ▸ Lean: the editor's diagram as Lean 4 source, via the bridge
// (POST /api/convert target lean4; no model). Only a state diagram converts
// directly; a flowchart needs a reviewed state diagram first (Lean ✦), so it is
// refused with directions rather than drafted and saved unseen.

import { convert } from './agentClient.js';
import { leanKind } from '../compute/leanExport.js';
import { extractBlocks } from '../compute/mdBlocks.js';

// -> { lean, warnings, block }; throws an Error whose message is for the status bar.
export async function leanFromDiagram(text) {
  const block = extractBlocks(text)[0];
  if (!block) throw new Error('No diagram to save as Lean');
  const kind = leanKind(block.code, block.lang);
  if (kind === 'flowchart') {
    throw new Error('This is a flowchart: click Lean ✦ to draft a state diagram, review it, then Save .lean there');
  }
  if (kind !== 'state') throw new Error(`Save as Lean needs a state diagram; this is a ${kind} diagram`);
  const t = await convert(block.code, 'lean4');
  if (!t.ok) throw new Error(t.error || t.note || 'Lean export failed');
  if (typeof t.diagram !== 'string' || !t.diagram.trim()) throw new Error('The bridge returned no Lean code');
  return { lean: t.diagram, warnings: Array.isArray(t.warnings) ? t.warnings : [], block };
}
