// The code row of the Editor's bar: language, Get code, progress, what the check
// found, and Save / View / Copy.

import { LANGS } from '../lib/compute/codeDetect.js';

const SHAPES = { ok: '✓ ', warn: '▲ ', error: '✕ ', info: '' };

export default function GetCode({ code, ready }) {
  const { language, pick, run, stop, busy, seconds, reply, status, shown, setViewing, save, copy } = code;
  return (
    <div className="dock-row dock-code">
      <label>
        Code
        <select value={language} onChange={(e) => pick(e.target.value)}>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
      <button type="button" className="auto-btn" onClick={() => run()} disabled={!ready || busy}>Get code</button>
      {busy && (
        <>
          <button type="button" onClick={stop}>Stop</button>
          <progress aria-label="Generating code" />
          <span className="dock-seconds">Generating… {seconds} s</span>
        </>
      )}
      {shown && <span className="dock-code-status" data-kind={shown.kind} role="status">{SHAPES[shown.kind]}{shown.text}</span>}
      <span className="spacer" />
      <button type="button" onClick={save} disabled={!status?.canSave}
        title={status && !status.canSave ? 'This code failed its check, so it cannot be saved' : 'Save the generated code to a file'}>
        Save
      </button>
      <button type="button" onClick={() => setViewing(true)} disabled={!reply}>View</button>
      <button type="button" onClick={copy} disabled={!reply}>Copy</button>
    </div>
  );
}
