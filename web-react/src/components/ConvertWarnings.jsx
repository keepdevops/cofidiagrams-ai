// Fix / Convert: the export's warnings as one bar under the two columns. Show
// lists them with their fixes; Fix all names every unnamed arrow; Ignore hides
// the bar until the diagram is converted again.

import { useState } from 'react';
import LeanResults from './LeanResults.jsx';

export default function ConvertWarnings({ warnings, fixes, busy, onApplyFix, onFixAll }) {
  const [ignored, setIgnored] = useState(null); // the warnings list that was dismissed
  const [open, setOpen] = useState(null);       // likewise for the opened list
  if (!warnings.length || ignored === warnings) return null;
  const unnamed = warnings.filter((w) => w.includes('has no event label')).length;
  const shown = open === warnings;
  return (
    <>
      <div className="convert-warnings" role="status">
        <strong>▲ {warnings.length} warning{warnings.length > 1 ? 's' : ''}</strong>
        <span className="convert-warnings-what">
          {unnamed > 0 ? `${unnamed} arrow${unnamed > 1 ? 's have' : ' has'} no event` : warnings[0]}
        </span>
        <span className="spacer" />
        <button type="button" onClick={() => setOpen(shown ? null : warnings)}>{shown ? 'Close' : 'Show'}</button>
        {onFixAll && (
          <button type="button" disabled={busy} onClick={onFixAll}
            title="Give every unnamed arrow an event name (no arrow is removed)">Fix all</button>
        )}
        <button type="button" onClick={() => setIgnored(warnings)}>Ignore</button>
      </div>
      {shown && <LeanResults warnings={warnings} fixes={fixes} busy={busy} onApplyFix={onApplyFix} />}
    </>
  );
}
