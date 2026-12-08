// "All languages": the same diagram in each, side by side, each saying how far
// it was checked.

import CodeEditor from './CodeEditor.jsx';
import { CODE_LANGS } from '../lib/compute/codeDetect.js';

export default function CodeGrid({ code }) {
  return (
    <div className="code-grid">
      {CODE_LANGS.map(({ id, label }) => {
        const result = code.view(id);
        return (
          <section key={id} className="code-card" aria-label={label}>
            <div className="convert-col-head">
              {label}
              <span className="spacer" />
              <button type="button" className="link" disabled={!result.canSave} onClick={() => code.save(result)}>Save</button>
              <button type="button" className="link" disabled={!result.reply} onClick={() => code.copy(result)}>Copy</button>
            </div>
            <div className="code-card-status statusbar" data-kind={result.status.kind}>{result.status.text}</div>
            <div className="convert-edit"><CodeEditor value={result.reply?.code || ''} lang={id} readOnly /></div>
          </section>
        );
      })}
    </div>
  );
}
