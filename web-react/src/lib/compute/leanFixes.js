// Suggested fixes from the Lean export (bridge: diagram_agent/lean/fixes.py).
// A fix carries the whole edited diagram; one that adds an arrow holds EVENT_TOKEN
// where the user names the event. Nothing here touches state: the panel applies
// the result and exports again, so every property is re-checked.

export const EVENT_TOKEN = '⟨event⟩';
// Same shape as an event label the Lean export parses without quoting.
const EVENT_NAME_RE = /^[A-Za-z_][\w.]*$/;

// Keep only well-formed fixes from the response (schema check at the API boundary).
export function validFixes(list) {
  if (!Array.isArray(list)) return [];
  const ok = list.filter((f) => f && typeof f.warning === 'string' && typeof f.title === 'string'
    && typeof f.diagram === 'string' && typeof f.needs_event === 'boolean'
    && (f.default_event == null || typeof f.default_event === 'string'));
  if (ok.length !== list.length) console.error('Dropped malformed Lean fixes:', list.length - ok.length);
  return ok;
}

// -> { code } or { problem } (a message for the status bar).
export function fixedDiagram(fix, event) {
  if (!fix.needs_event) return { code: fix.diagram };
  const name = (event || '').trim();
  if (!EVENT_NAME_RE.test(name)) {
    return { problem: `Event name "${name}" won't work: use letters, digits, _ or . (no spaces), starting with a letter` };
  }
  return { code: fix.diagram.split(EVENT_TOKEN).join(name) };
}

// Put the fixed diagram back where its block came from in the Source pane.
// -> { src } or { problem }; refuses when the block can't be found exactly once.
export function replaceBlock(src, oldCode, newCode) {
  const at = src.indexOf(oldCode);
  if (at < 0) return { problem: 'The diagram changed in the Source pane since the export; convert again first' };
  if (src.indexOf(oldCode, at + 1) >= 0) {
    return { problem: 'This diagram appears more than once in the source; apply the fix by hand' };
  }
  return { src: src.slice(0, at) + newCode + src.slice(at + oldCode.length) };
}

// Insert `newCode` as a new diagram right after the block `oldCode` (fenced source:
// a new ```plantuml fence after the block's closing fence; plain: after the diagram).
// Nothing is overwritten. -> { src } or { problem }.
export function insertAfterBlock(src, oldCode, fenced, newCode, lang = 'plantuml') {
  const at = src.indexOf(oldCode);
  if (at < 0) return { problem: 'The flowchart changed in the Source pane since the draft; draft again first' };
  let end = at + oldCode.length;
  if (fenced) {
    const close = src.indexOf('```', end);
    if (close < 0) return { problem: 'Could not find the end of the flowchart\'s code fence' };
    end = close + 3;
  }
  const fence = (code) => `\`\`\`${lang}\n${code.trim()}\n\`\`\``;
  if (!fenced && lang === 'mermaid') {
    // Two bare Mermaid diagrams would read back as one block: fence both.
    return { src: `${src.slice(0, at)}${fence(oldCode)}\n\n${fence(newCode)}${src.slice(end)}` };
  }
  const insert = fenced ? `\n\n${fence(newCode)}` : `\n\n${newCode}`;
  return { src: src.slice(0, end) + insert + src.slice(end) };
}
