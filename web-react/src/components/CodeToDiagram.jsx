// Code tab, "Code → diagram": pick a view of the Editor's diagram, or of pasted
// source code (Python/C++/Rust/Go/Bash/Lean 4), and get it as PlantUML or Mermaid.

import { useState } from 'react';
import Split from './Split.jsx';
import Editor from './Editor.jsx';
import CodeEditor from './CodeEditor.jsx';
import useDrawView from '../hooks/useDrawView.js';
import { CODE_LANGS, detectLanguage } from '../lib/compute/codeDetect.js';
import { CODE_DIAGRAMS } from '../lib/compute/codePrompt.js';

const SAMPLE = `class Animal:
    def __init__(self, name):
        self.name = name
    def speak(self):
        raise NotImplementedError

class Dog(Animal):
    def speak(self):
        return "woof"

class Cat(Animal):
    def speak(self):
        return "meow"
`;

const ORIGINS = [['editor', 'Editor diagram'], ['pasted', 'Pasted code']];

export default function CodeToDiagram({ text, onOpenInEditor, onOpenInGraph }) {
  const [origin, setOrigin] = useState('editor');
  const [code, setCode] = useState(SAMPLE);
  const [langSel, setLangSel] = useState('auto');
  const [view, setView] = useState('class');
  const [format, setFormat] = useState('plantuml');
  const lang = langSel === 'auto' ? detectLanguage(code) : langSel;
  const drawing = useDrawView({ origin, text, code, lang, view, format });
  const { diagram, status, editor } = drawing;
  const fromEditor = origin === 'editor';

  // Both buttons replace the Editor's text, which here is what the view came from.
  const open = (send) => {
    if (fromEditor && !window.confirm('Replace the Editor’s diagram with this view?')) return;
    send?.(diagram);
  };

  return (
    <div className="convert to-diagram">
      <div className="convert-bar">
        <div className="seg" role="group" aria-label="From">
          {ORIGINS.map(([id, name]) => (
            <button key={id} type="button" className={origin === id ? 'on' : ''} aria-pressed={origin === id}
              onClick={() => setOrigin(id)}>{name}</button>
          ))}
        </div>
        {fromEditor ? <span className="badge ok">from the Editor: {editor.label}</span> : (
          <>
            <span className="badge ok">lang: {lang}{langSel === 'auto' ? ' (auto)' : ''}</span>
            <label>
              Language
              <select value={langSel} onChange={(e) => setLangSel(e.target.value)}>
                <option value="auto">auto-detect</option>
                {CODE_LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
          </>
        )}
        <label>
          Diagram
          <select value={view} onChange={(e) => setView(e.target.value)}>
            {CODE_DIAGRAMS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </label>
        <label>
          as
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="plantuml">PlantUML</option>
            <option value="mermaid">Mermaid</option>
          </select>
        </label>
        <span className="spacer" />
        {!drawing.direct && (
          <button type="button" className="auto-btn" onClick={drawing.run} disabled={drawing.busy}>Generate ✦</button>
        )}
        {drawing.busy && (
          <>
            <button type="button" onClick={drawing.stop}>Stop</button>
            <progress aria-label="Drawing" />
          </>
        )}
      </div>
      {fromEditor && editor.note && <div className="view-note code-note">▲ {editor.note}</div>}

      <div className="convert-cols">
        <Split storageKey="plantuml-editor.code-split">
          <div className="convert-col">
            <div className="convert-col-head">{fromEditor ? 'Editor diagram' : `Code (${lang})`}</div>
            {fromEditor && <pre className="code-source">{editor.source}</pre>}
            <div className="convert-edit" style={{ display: fromEditor ? 'none' : undefined }}>
              <CodeEditor value={code} onChange={setCode} lang={lang} />
            </div>
          </div>
          <div className="convert-col view-output">
            <div className="convert-col-head">
              Diagram
              <span className="spacer" />
              <button type="button" className="link" disabled={!diagram} onClick={() => navigator.clipboard?.writeText(diagram)
                .catch((err) => console.error('copy failed:', err))}>Copy</button>
              <button type="button" className="link" disabled={!diagram} onClick={() => open(onOpenInGraph)}>Open in graph →</button>
              <button type="button" className="link" disabled={!diagram} onClick={() => open(onOpenInEditor)}>Open in editor →</button>
            </div>
            <div className="convert-edit"><Editor value={diagram} onChange={drawing.edit} /></div>
          </div>
        </Split>
      </div>

      <footer className="statusbar" data-kind={status.kind} role="status">{status.text}</footer>
    </div>
  );
}
