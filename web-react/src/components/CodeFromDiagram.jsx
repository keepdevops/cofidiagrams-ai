// Code tab, "Diagram → code": the Editor's diagram on the left, code on the
// right, or all six languages side by side.

import CodeEditor from './CodeEditor.jsx';
import CodeGrid from './CodeGrid.jsx';
import Split from './Split.jsx';
import useDiagramCode from '../hooks/useDiagramCode.js';
import { CODE_LANGS } from '../lib/compute/codeDetect.js';

export default function CodeFromDiagram({ text, active }) {
  const code = useDiagramCode(text, active);
  const { input, language, busy, all } = code;
  const result = all ? null : code.view(language);
  const status = code.note || result?.status
    || { kind: 'info', text: code.canDraft ? 'Draft code ✦ asks the local model for what has no checked code or skeleton.' : 'Each language says how far it was checked.' };
  return (
    <div className="convert from-diagram">
      <div className="convert-bar">
        <span className="badge ok">from the Editor: {input.label}</span>
        <label>
          Language
          <select value={language} onChange={(e) => code.setLanguage(e.target.value)}>
            {CODE_LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            <option value="all">All languages</option>
          </select>
        </label>
        {code.canWrite && <button type="button" className="auto-btn" onClick={code.write} disabled={busy}>Get code</button>}
        {code.canDraft && <button type="button" className="auto-btn" onClick={code.runDraft} disabled={busy}>Draft code ✦</button>}
        {busy && (
          <>
            <button type="button" onClick={code.stop}>Stop</button>
            <progress aria-label="Generating code" />
            <span className="dock-seconds">{code.progress}</span>
          </>
        )}
        <span className="spacer" />
        {!all && (
          <>
            <button type="button" onClick={() => code.save(result)} disabled={!result.canSave}>Save</button>
            <button type="button" onClick={() => code.copy(result)} disabled={!result.reply}>Copy</button>
          </>
        )}
      </div>
      {input.note && <div className="view-note code-note">▲ {input.note}</div>}
      {all ? <CodeGrid code={code} /> : (
        <div className="convert-cols">
          <Split storageKey="plantuml-editor.from-diagram-split">
            <div className="convert-col">
              <div className="convert-col-head">Diagram</div>
              <pre className="code-source">{input.lean && language === 'lean' ? input.lean : input.source}</pre>
            </div>
            <div className="convert-col code-output">
              <div className="convert-col-head">{result.reply ? result.reply.filename : 'Code'}</div>
              <div className="convert-edit"><CodeEditor value={result.reply?.code || ''} lang={language} readOnly /></div>
            </div>
          </Split>
        </div>
      )}
      <footer className="statusbar" data-kind={status.kind} role="status">{status.text}</footer>
    </div>
  );
}
