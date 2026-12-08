// Load the CodeMirror language extension for a language id (lazily), for the
// Code tab's editor. Detection itself is in lib/compute/codeDetect.js.

// Lazily import the CodeMirror language extension for a language id.
export async function langExtension(lang) {
  switch (lang) {
    case 'cpp': return (await import('@codemirror/lang-cpp')).cpp();
    case 'rust': return (await import('@codemirror/lang-rust')).rust();
    case 'go': return (await import('@codemirror/lang-go')).go();
    case 'bash': {
      const { StreamLanguage } = await import('@codemirror/language');
      const { shell } = await import('@codemirror/legacy-modes/mode/shell');
      return StreamLanguage.define(shell);
    }
    case 'lean': return []; // no Lean highlighter is bundled
    case 'python':
    default: return (await import('@codemirror/lang-python')).python();
  }
}
