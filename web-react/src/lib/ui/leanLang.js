// A lightweight Lean 4 mode for CodeMirror6 (StreamLanguage): line and nested
// block comments, doc comments, strings, «quoted» names, numbers, keywords and
// tactics. Enough to read and edit the state-machine files; not a Lean parser
// (errors come from Check with Lean). Colours: the shared PlantUML style.

import { StreamLanguage, syntaxHighlighting, LanguageSupport } from '@codemirror/language';
import { highlight } from './plantumlLang.js';

const KEYWORDS = new Set((
  'def theorem lemma example abbrev instance structure class inductive where deriving '
  + 'namespace end section open import variable universe axiom noncomputable private '
  + 'protected partial mutual match with fun let in if then else do return by have show '
  + 'from at calc termination_by decreasing_by'
).split(' '));
const TACTICS = new Set((
  'decide simp rfl exact apply intro intros cases induction rw subst obtain constructor '
  + 'refine omega trivial contradiction exfalso assumption unfold split next all_goals '
  + 'any_goals first repeat sorry admit native_decide'
).split(' '));
const TYPES = new Set('Type Prop Sort Bool Nat Int List Option String True False'.split(' '));

// Inside /- … -/ (nested): consume to the closing -/ or the end of the line.
function blockComment(stream, state) {
  while (!stream.eol()) {
    if (stream.match('/-')) state.depth += 1;
    else if (stream.match('-/')) { state.depth -= 1; if (state.depth === 0) break; }
    else stream.next();
  }
  return 'comment';
}

const leanMode = StreamLanguage.define({
  name: 'lean4',
  startState: () => ({ depth: 0 }),  // nesting depth of /- … -/ comments
  token(stream, state) {  // called unbound by CodeMirror: no `this` here
    if (state.depth > 0) return blockComment(stream, state);
    if (stream.eatSpace()) return null;
    if (stream.match('--')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match('/-')) { state.depth = 1; return blockComment(stream, state); }
    if (stream.match(/"(?:[^"\\]|\\.)*"?/)) return 'string';
    if (stream.match(/«[^»]*»/)) return 'variableName';
    if (stream.match(/\d+/)) return 'atom';
    if (stream.match(/[:=]=|=>|->|→|←|↔|∀|∃|¬|∧|∨|≠|∈|∉|<;>|\|\||&&|[:=<>|+*\-]/)) return 'operator';
    if (stream.match(/[\w.'!?]+/)) {
      const w = stream.current();
      if (KEYWORDS.has(w)) return 'keyword';
      if (TACTICS.has(w)) return w === 'sorry' || w === 'admit' || w === 'native_decide' ? 'macroName' : 'meta';
      if (TYPES.has(w)) return 'typeName';
      return w.startsWith('.') ? 'atom' : 'variableName';
    }
    stream.next();
    return 'punctuation';
  },
});

export function lean4() {
  return new LanguageSupport(leanMode, [syntaxHighlighting(highlight)]);
}
