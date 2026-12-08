// Which programming language is this pasted code? Pure scoring over per-language
// signature patterns (Python, C++, Rust, Go, Bash); the CodeMirror highlighter for
// the answer is loaded by lib/ui/codeLang.js.

export const LANGS = [
  { id: 'python', label: 'Python' },
  { id: 'cpp', label: 'C++' },
  { id: 'rust', label: 'Rust' },
  { id: 'go', label: 'Go' },
  { id: 'bash', label: 'Bash' },
];

// The Code tab also takes and writes Lean 4 (the Editor's code bar does not).
export const CODE_LANGS = [...LANGS, { id: 'lean', label: 'Lean 4' }];

// Per-language signature patterns; each match scores a point.
const SIGNS = {
  python: [/^\s*def\s+\w+\s*\(/m, /^\s*import\s+\w/m, /^\s*from\s+\w[\w.]*\s+import/m, /\bself\b/, /:\s*$/m, /\bprint\s*\(/, /^\s*class\s+\w+.*:/m],
  cpp: [/#include\s*[<"]/, /\bstd::/, /\bint\s+main\s*\(/, /\btemplate\s*</, /\b(public|private|protected)\s*:/, /;\s*$/m, /::\w/],
  rust: [/\bfn\s+\w+\s*\(/, /\blet\s+mut\b/, /\bimpl\b/, /\bpub\s+fn\b/, /\bmatch\b/, /->\s*\w/, /\buse\s+\w[\w:]*;/, /#\[derive/],
  go: [/^\s*package\s+\w/m, /\bfunc\s+\w*\s*\(/, /:=/, /\btype\s+\w+\s+struct\s*\{/, /\bimport\s*\(/, /\bgo\s+func\b/, /\binterface\s*\{/],
  bash: [/^#!.*\b(bash|sh)\b/m, /^\s*(if|for|while)\b.*;\s*then|do\b/m, /\bfi\b/, /\bdone\b/, /\$\{?\w+\}?/, /\becho\s+/, /^\s*function\s+\w+/m],
};

// Lean shares words with the others (`def`, `import`, `match`), so signs that
// only Lean has decide it before the scores are compared.
// (Python writes `def name(`; Lean puts a space or a colon after the name.)
const LEAN_ONLY = [/^\s*def\s+[\w.'«»]+(\s+[({[:]|\s*:)[^\n]*:=/m, /^\s*(theorem|lemma)\s+[\w.'«»]+/m,
  /^\s*inductive\s+\w/m, /^\s*import\s+(Mathlib|Std|Lean)\b/m, /^\s*structure\s+[\w.]+[^\n{]*\bwhere\s*$/m,
  /:\s*IO\s+\w+\s*:=/];

// Returns the highest-scoring language id (default 'python').
export function detectLanguage(code) {
  const text = code || '';
  if (LEAN_ONLY.some((re) => re.test(text))) return 'lean';
  let best = 'python';
  let bestScore = -1;
  for (const [lang, pats] of Object.entries(SIGNS)) {
    const score = pats.reduce((s, re) => s + (re.test(text) ? 1 : 0), 0);
    if (score > bestScore) { bestScore = score; best = lang; }
  }
  return best;
}
