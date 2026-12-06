// Buttons over the Lean output: Check with Lean, Fix with AI ✦ (Cancel while it
// runs), Use closest draft (after a failed fix), Open .lean and Save .lean. The
// output pane itself is an editable Lean editor, so hand edits are checked too.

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
  if (openOnly) return open;
  return (
    <>
      <button type="button" className="link" disabled={!out || busy} onClick={() => lean.checkNow(out)}
        title="Compile with Lean (needs the lean service: docker compose --profile lean)">Check with Lean</button>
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
      {open}
      <button type="button" className="link" disabled={!out} onClick={() => lean.save(out)}>Save .lean</button>
    </>
  );
}
