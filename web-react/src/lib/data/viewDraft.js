// Ask the local model for a view, check what comes back, and ask once more with
// the mistakes named. A reply that only copies the diagram counts as no reply.

import { generate } from './agentClient.js';
import { buildOutlinePrompt, isEcho } from '../compute/codePrompt.js';
import { checkDraft, mistakes } from '../compute/draftCheck.js';

const complaint = (check) => [
  'Your last answer was wrong.',
  check.invented.length ? `These names are not in the diagram: ${check.invented.join(', ')}.` : '',
  check.wrong.length ? `There is no arrow ${check.wrong.map(([a, b]) => `from "${a}" to "${b}"`).join(', or ')}.` : '',
  'Use only names and arrows from the diagram.',
].filter(Boolean).join(' ');

// -> { reply, check } or { copied: true }
export async function draftView({ prompt, input, fromEditor, view, type, signal, onNote }) {
  const check = (diagram) => checkDraft(input, diagram, view, { code: !fromEditor });
  const live = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };

  let asked = prompt;
  let reply = await generate(asked, type, signal);
  live();
  if (fromEditor && isEcho(input, reply.diagram || '')) {
    const outline = buildOutlinePrompt(input, view);
    if (outline) {
      onNote('The model copied your diagram; asking again from its arrows…');
      asked = outline;
      reply = await generate(asked, type, signal);
      live();
    }
    if (isEcho(input, reply.diagram || '')) return { copied: true };
    return { reply, check: check(reply.diagram || '') };
  }
  const first = check(reply.diagram || '');
  if (!reply.diagram || (!first.invented.length && !first.wrong.length)) return { reply, check: first };

  onNote('The draft has names or arrows that are not yours; asking once more…');
  const again = await generate(`${asked}\n\n${complaint(first)}`, type, signal);
  live();
  const second = check(again.diagram || '');
  const better = again.diagram && second.checked && mistakes(second) < mistakes(first);
  return better ? { reply: again, check: second } : { reply, check: first };
}
