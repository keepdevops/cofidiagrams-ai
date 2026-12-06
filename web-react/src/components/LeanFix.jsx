// One suggested fix under a Lean warning: "Apply" plus, for a fix that adds an
// arrow, a box for the event name (pre-filled with the bridge's suggestion).

import { useState } from 'react';

export default function LeanFix({ fix, disabled, onApply }) {
  const [event, setEvent] = useState(fix.default_event || '');
  const title = fix.needs_event ? fix.title.replace('⟨event⟩', '') : fix.title;
  return (
    <div className="lean-fix">
      <span className="lean-fix-title">↳ {title}</span>
      {fix.needs_event && (
        <input className="lean-fix-event" value={event} aria-label="event name"
          placeholder="event" onChange={(e) => setEvent(e.target.value)} />
      )}
      <button type="button" className="link" disabled={disabled} onClick={() => onApply(fix, event)}>Apply</button>
    </div>
  );
}
