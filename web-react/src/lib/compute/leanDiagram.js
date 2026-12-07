// Lean → state diagram, so the Editor preview (and Graph import) can draw Lean.
// Reads the state machines this app exports (see diagram_agent/lean/emit_lean.py):
//   inductive State (with `/-- label -/` docs)  → states (`state "label" as s`)
//   def init : State := .s                    → `[*] --> s`
//   def step … Option State | List State      → `a --> b : event` per arm/target
//   a `done` state documented as `[*]`, or `isFinal … => true` → `s --> [*]`
// Anything else (hand-written proofs, other shapes) throws, saying what's missing.

const LEAN_RE = /(^|\n)\s*(inductive\s+State\b|namespace\s+\w|def\s+step\b|theorem\s+\w)/;
const CTOR_RE = /^\s*\|\s*(«[^»]+»|[\w']+)\s*$/;
const DOC_RE = /^\s*\/--\s*(.*?)\s*-\/\s*$/;
const FINAL_DOC_RE = /\[\*\]/;
const ARM_RE = /^\s*\|\s*\.(«[^»]+»|[\w']+)\s*,\s*(\.(?:«[^»]+»|[\w']+)|_)\s*=>\s*(.+?)\s*$/;
const TARGET_RE = /\.(«[^»]+»|[\w']+)/g;
const FINAL_ARM_RE = /^\s*\|\s*\.(«[^»]+»|[\w']+)\s*=>\s*true\s*$/;
const BLOCK_END_RE = /^\s*(def|theorem|lemma|end|namespace|inductive|structure|instance|abbrev|\/-(?!-))/;

const bare = (name) => name.replace(/^«|»$/g, '');

/** True when the text looks like Lean rather than PlantUML or Mermaid. */
export function isLean(text) {
  if (!text || /@start\w+/i.test(text)) return false;
  return LEAN_RE.test(text);
}

// Lines of a `def name …` / `inductive name …` block, with their 1-based numbers.
function block(lines, headRe) {
  const start = lines.findIndex((l) => headRe.test(l));
  if (start < 0) return null;
  const out = [];
  for (let k = start + 1; k < lines.length && !BLOCK_END_RE.test(lines[k]); k++) out.push([k + 1, lines[k]]);
  return { line: start + 1, head: lines[start], body: out };
}

/** { diagram, states, transitions } for a Lean state machine. Throws with what's missing. */
export function leanToPlantuml(text) {
  const lines = (text || '').split('\n');
  const inductive = block(lines, /^\s*inductive\s+State\b/);
  if (!inductive) throw new Error('no `inductive State` found: only Lean state machines can be drawn');

  const states = [];
  const labels = {};
  let finalState = null;
  let doc = null;
  for (const [, l] of inductive.body) {
    const d = l.match(DOC_RE);
    if (d) { doc = d[1]; continue; }
    const c = l.match(CTOR_RE);
    if (!c) continue;
    const name = bare(c[1]);
    if (doc && FINAL_DOC_RE.test(doc)) finalState = name;
    else { states.push(name); if (doc) labels[name] = doc; }
    doc = null;
  }
  if (!states.length) throw new Error(`line ${inductive.line}: \`inductive State\` has no states`);
  const known = new Set([...states, finalState].filter(Boolean));
  const ref = (name, n) => {
    const s = bare(name);
    if (!known.has(s)) throw new Error(`line ${n}: \`${s}\` is not a constructor of State`);
    return s === finalState ? '[*]' : s;
  };

  const initLine = lines.findIndex((l) => /^\s*def\s+init\s*:\s*State\s*:=/.test(l));
  if (initLine < 0) throw new Error('no `def init : State := …` found');
  const init = lines[initLine].match(/:=\s*\.(«[^»]+»|[\w']+)/);
  if (!init) throw new Error(`line ${initLine + 1}: can't read the initial state`);

  const step = block(lines, /^\s*def\s+step\b/);
  if (!step) throw new Error('no `def step` found: it holds the transitions');
  const arrows = [];
  for (const [n, l] of step.body) {
    const arm = l.match(ARM_RE);
    if (!arm) continue; // `| _, _ => none`, comments, blank lines
    const src = ref(arm[1], n);
    const event = arm[2] === '_' ? 'any' : bare(arm[2].slice(1));
    const targets = [...arm[3].matchAll(TARGET_RE)].map((m) => ref(m[1], n));
    for (const dst of targets) arrows.push(`${src} --> ${dst} : ${event}`);
  }

  if (!finalState) {
    const isFinal = block(lines, /^\s*def\s+isFinal\b/);
    for (const [n, l] of isFinal?.body || []) {
      const f = l.match(FINAL_ARM_RE);
      if (f) arrows.push(`${ref(f[1], n)} --> [*]`);
    }
  }

  const title = text.match(/^\s*#\s+(.+?)\s*$/m)?.[1];
  const diagram = [
    '@startuml',
    ...(title ? [`title ${title}`] : []),
    ...states.filter((s) => labels[s]).map((s) => `state "${labels[s].replace(/"/g, "'")}" as ${s}`),
    `[*] --> ${ref(init[1], initLine + 1)}`,
    ...arrows,
    '@enduml',
  ].join('\n');
  return { diagram, states: states.length, transitions: arrows.length };
}
