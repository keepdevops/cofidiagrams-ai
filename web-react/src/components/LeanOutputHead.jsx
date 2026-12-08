// Buttons over the output: Open .lean, Fix with AI ✦ (Cancel while it runs), Use
// closest draft (after a failed fix), Copy and Check with Lean; only Open .lean and
// Copy when the output isn't Lean. The Lean output is editable, so hand edits are
// checked too. Save .lean lives in the bottom bar's Export.

import { useRef } from 'react';

export default function LeanOutputHead({ out, busy, lean, fix, onOpenLean, openOnly = false }) {
  const fileRef = useRef(null);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onOpenLean(file);
  };
  const open = (
    <>
      <button type="button" className="link" disabled={busy} onClick={() => fileRef.current?.click()}
        title="Open a .lean file to edit, check and fix">Open .lean</button>
      <input ref={fileRef} type="file" accept=".lean,text/plain" hidden onChange={pick} />
    </>
  );
  const copy = (
    <button type="button" className="link" disabled={!out} onClick={() => navigator.clipboard?.writeText(out)}>Copy</button>
  );
  if (openOnly) return <>{open}{copy}</>;
  return (
    <>
      {open}
      {fix.running ? (
        <button type="button" className="link" onClick={fix.cancel}>Cancel fix</button>
      ) : (
        <button type="button" className="link" disabled={!out || busy} onClick={() => fix.run(out)}
          title="Let the model fix Lean's errors, re-checking each try with Lean. Theorem statements can't change; sorry and axiom are refused.">Fix with AI ✦</button>
      )}
      {fix.candidate && !busy && (
        <button type="button" className="link" onClick={fix.useCandidate}
          title="Load the model's closest attempt (still rejected by Lean) to finish by hand">Use closest draft</button>
      )}
      {copy}
      <button type="button" className="primary" disabled={!out || busy} onClick={() => lean.checkNow(out)}
        title="Compile with Lean (needs the lean service: docker compose --profile lean)">Check with Lean</button>
    </>
  );
}
