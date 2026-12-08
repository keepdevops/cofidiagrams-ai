// The Fix / Convert Lean flows that edit the Source pane:
//  - draftAndExport: flowchart -> model-drafted state diagram (added after the
//    flowchart, nothing overwritten, selected) -> Lean code in Output;
//  - applyFix: a suggested fix edits the diagram, then every property is re-checked;
//  - startFrom: the Editor's "Lean ✦" button hands over its diagram text.
// Blocks and source are passed explicitly where a flow starts before React has
// re-rendered with new state (startFrom), so nothing runs on a stale block.

import { leanKind } from '../lib/compute/leanExport.js';
import { extractBlocks } from '../lib/compute/mdBlocks.js';
import { fixedDiagram, insertAfterBlock, replaceBlock } from '../lib/compute/leanFixes.js';

export default function useLeanFlow({ src, setSrc, block, blockIdx, setBlockIdx, setMode, lean, draft, say }) {
  const draftAndExport = async (blk = block, fullSrc = src, idx = blockIdx) => {
    const code = await draft.run(blk, blk.lang);
    if (!code) return;
    setMode('lean');
    if (code.trim() === blk.code.trim()) {  // already a state diagram: nothing to add
      lean.run(blk, blk.lang, 'Already a state diagram.');
      return;
    }
    const placed = insertAfterBlock(fullSrc, blk.code, blk.fenced, code, blk.lang);
    if (placed.problem) { say(placed.problem, 'error'); return; }
    setSrc(placed.src);
    setBlockIdx(idx + 1);
    const fenced = blk.fenced || blk.lang === 'mermaid';
    lean.run({ lang: blk.lang, code, fenced }, blk.lang,
      'Drafted a state diagram (review the notes) and added it to Source after the flowchart.');
  };

  const applyFix = (fix, event) => {
    const fixed = fixedDiagram(fix, event);
    if (fixed.problem) { say(fixed.problem, 'warn'); return; }
    const placed = replaceBlock(src, block.code, fixed.code);
    if (placed.problem) { say(placed.problem, 'error'); return; }
    setSrc(placed.src);
    const done = fix.needs_event ? fix.title.replace('⟨event⟩', event.trim()) : fix.title;
    lean.run({ ...block, code: fixed.code }, block.lang, `Applied: ${done}. Re-checked:`);
  };

  const applyFixAll = () => {
    const placed = replaceBlock(src, block.code, lean.fixAll);
    if (placed.problem) { say(placed.problem, 'error'); return; }
    setSrc(placed.src);
    lean.run({ ...block, code: lean.fixAll }, block.lang, 'Named the unnamed arrows. Re-checked:');
  };

  // Editor's diagram -> Lean: a state diagram converts directly, a flowchart is
  // drafted first, anything else is refused with a message.
  // Fix / Convert's "Diagram → Lean 4": route the selected block by its kind.
  const toLean = (blk = block, fullSrc = src, idx = blockIdx) => {
    if (!blk) { say('No diagram in the source to turn into Lean', 'warn'); return; }
    const kind = leanKind(blk.code, blk.lang);
    if (kind === 'flowchart') { setMode('state'); draftAndExport(blk, fullSrc, idx); return; }
    lean.run(blk, blk.lang); // state diagrams, and anything else for its precise error
  };

  const startFrom = (text) => {
    const blk = extractBlocks(text)[0];
    setSrc(text);
    setBlockIdx(0);
    lean.reset();
    draft.reset();
    if (!blk) { setMode('lean'); say('The editor has no diagram to turn into Lean', 'warn'); return; }
    const kind = leanKind(blk.code, blk.lang);
    if (kind === 'state') { setMode('lean'); lean.run(blk, blk.lang); return; }
    if (kind === 'flowchart') { setMode('state'); draftAndExport(blk, text, 0); return; }
    setMode('lean');
    say(`Lean needs a state diagram or a flowchart (PlantUML or Mermaid); the editor holds a ${kind} diagram`, 'warn');
  };

  return { draftAndExport, applyFix, applyFixAll, startFrom, toLean };
}
