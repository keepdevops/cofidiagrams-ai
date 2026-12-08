// The Editor's code bar: which diagrams get it and what its lines say. A new
// diagram type plugs in at dockBlock.

import { leanKind } from './leanExport.js';
import { extractBlocks } from './mdBlocks.js';

// The first diagram in the text, if the bar knows its type (state), else null.
export function dockBlock(text) {
  const block = (text || '').trim() ? extractBlocks(text)[0] : null;
  return block && leanKind(block.code, block.lang) === 'state' ? block : null;
}

export function checkLine(verdict, failure) {
  if (failure) return { kind: 'warn', text: `▲ Can't check the diagram: ${failure}` };
  if (!verdict) return { kind: 'info', text: 'Checking the diagram…' };
  if (!verdict.ready) {
    const count = verdict.problems?.length ?? 1;
    return { kind: 'warn', text: `▲ Not ready  ${count > 1 ? `${count} problems` : verdict.problem.message}` };
  }
  const waits = verdict.waits_in.length
    ? `the program waits only in: ${verdict.waits_in.join(', ')}`
    : 'the program never waits for an event';
  return { kind: 'ok', text: `✓ Ready · ${waits}` };
}
