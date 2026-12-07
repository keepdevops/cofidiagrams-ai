// Fix / Convert: the statechart drawn from the Lean output (via LeanPreview),
// under the Lean code, so edits to the Lean redraw it. Hide/Show is remembered.

import { useState } from 'react';
import LeanPreview from './LeanPreview.jsx';

const KEY = 'plantuml-editor.convert-chart';

export default function LeanStatechart({ lean, server }) {
  const [shown, setShown] = useState(() => localStorage.getItem(KEY) !== 'hidden');
  const flip = () => setShown((s) => { localStorage.setItem(KEY, s ? 'hidden' : 'shown'); return !s; });
  return (
    <div className={`lean-chart${shown ? '' : ' collapsed'}`}>
      <div className="lean-chart-head">
        Statechart (drawn from the Lean)
        <span className="spacer" />
        <button type="button" className="link" onClick={flip}>{shown ? 'Hide' : 'Show'}</button>
      </div>
      {shown && <LeanPreview text={lean} server={server} />}
    </div>
  );
}
