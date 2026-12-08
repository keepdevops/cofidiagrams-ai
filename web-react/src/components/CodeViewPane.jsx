// The generated code, read-only, where the drawing was.

import CodeEditor from './CodeEditor.jsx';

export default function CodeViewPane({ reply, onBack }) {
  return (
    <section className="code-view-pane">
      <div className="convert-col-head">
        {reply.filename}
        <span className="spacer" />
        <button type="button" className="link" onClick={onBack}>Back to diagram</button>
      </div>
      <div className="convert-edit"><CodeEditor value={reply.code} lang={reply.language} readOnly /></div>
    </section>
  );
}
