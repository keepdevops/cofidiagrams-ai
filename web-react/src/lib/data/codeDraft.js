// POST /api/code/draft: the local model writes code from any diagram. Nothing
// checks it, and a reply that claims otherwise is refused.

import { draftFromDiagram } from './agentClient.js';

// -> { code, filename, language, checked: false, model }
export async function draftCode(source, language, signal) {
  const reply = await draftFromDiagram(source, language, signal);
  const valid = typeof reply.code === 'string' && reply.code && typeof reply.filename === 'string'
    && reply.checked === false && typeof reply.model === 'string';
  if (!valid) throw new Error('The bridge sent an unexpected reply: is it up to date?');
  return reply;
}
