// The Editor's code bar: asks the bridge whether a state diagram can become code
// (POST /api/code/check) and for the checked code (POST /api/code). No model.

import { checkState, codeFromState, stepState } from './agentClient.js';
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

const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

// -> whether the diagram can become code; throws when the reply is not that.
export async function checkDiagram(code, signal) {
  const v = await checkState(code, signal);
  const valid = typeof v.ready === 'boolean' && strings(v.warnings) && strings(v.waits_in) && strings(v.events)
    && (v.fixed === null || typeof v.fixed === 'string') && strings(v.changes)
    && Array.isArray(v.problems) && v.problems.every((p) => typeof p?.message === 'string')
    && (v.ready ? v.problem === null : typeof v.problem?.message === 'string');
  if (!valid) throw new Error('The bridge sent an unexpected reply: is it up to date?');
  return v;
}

// -> { need } | { stuck } | { path, actions, state, active, events }.
export async function stepDiagram(body) {
  const v = await stepState(body);
  const valid = typeof v.need === 'string' || typeof v.stuck === 'string'
    || (typeof v.state === 'string' && strings(v.path) && strings(v.actions) && strings(v.active) && strings(v.events));
  if (!valid) throw new Error('The bridge sent an unexpected reply: is it up to date?');
  return v;
}
