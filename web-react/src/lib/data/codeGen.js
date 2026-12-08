// Code tab ▸ Diagram → code: the first state diagram in the text, turned into
// checked code by the bridge (POST /api/code; no model).

import { codeFromState } from './agentClient.js';
import { leanKind } from '../compute/leanExport.js';
import { extractBlocks } from '../compute/mdBlocks.js';

const CHECK = ['checked', 'not_checked', 'failed'];
const LEAN = ['confirmed', 'not_confirmed', 'disagrees'];

// The first diagram in the text, if code can be made from it; else throws why.
export function stateBlock(text) {
  const block = (text || '').trim() ? extractBlocks(text)[0] : null;
  if (!block) throw new Error('No diagram to generate code from');
  const kind = leanKind(block.code, block.lang);
  if (kind !== 'state') throw new Error(`Code needs a state diagram; this is a ${kind} diagram`);
  return block;
}

// -> the bridge's reply; throws an Error whose message is for the status bar.
export async function codeFromDiagram(text, language, signal) {
  const block = stateBlock(text);
  const reply = await codeFromState(block.code, language, signal);
  const valid = typeof reply.code === 'string' && reply.code && typeof reply.filename === 'string'
    && CHECK.includes(reply.check?.status) && LEAN.includes(reply.lean?.status) && Array.isArray(reply.warnings);
  if (!valid) throw new Error('The bridge sent an unexpected reply: is it up to date?');
  return reply;
}
