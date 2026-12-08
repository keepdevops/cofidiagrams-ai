// Fix / Convert: the statechart drawn from the Lean output (via LeanPreview),
// under the Lean code, so edits to the Lean redraw it. Its top edge drags up and
// down (double-click resets); the height and Hide/Show are remembered.

import { useState } from 'react';
import LeanPreview from './LeanPreview.jsx';

const KEY = 'plantuml-editor.convert-chart';
const HEIGHT_KEY = 'plantuml-editor.convert-chart-height'; // % of the output column
const DEFAULT = 45;
const MIN = 15;
const MAX = 80;

const saved = () => {
  const v = parseFloat(localStorage.getItem(HEIGHT_KEY));
  return Number.isFinite(v) ? Math.min(MAX, Math.max(MIN, v)) : DEFAULT;
};

export default function LeanStatechart({ lean, server }) {
  const [shown, setShown] = useState(() => localStorage.getItem(KEY) !== 'hidden');
  const flip = () => setShown((s) => { localStorage.setItem(KEY, s ? 'hidden' : 'shown'); return !s; });
  const [height, setHeight] = useState(saved);
  const [drag, setDrag] = useState(null); // { y, height, column } while dragging

  const resize = (value) => {
    const next = Math.min(MAX, Math.max(MIN, value));
    localStorage.setItem(HEIGHT_KEY, String(next));
    setHeight(next);
  };
  const onPointerDown = (e) => {
    const chart = e.currentTarget.parentElement;
    const column = chart.parentElement.getBoundingClientRect().height;
    setDrag({ y: e.clientY, height: (chart.getBoundingClientRect().height / column) * 100, column });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (drag) resize(drag.height + ((drag.y - e.clientY) / drag.column) * 100);
  };

  return (
    <div className={`lean-chart${shown ? '' : ' collapsed'}${drag ? ' dragging' : ''}`}
      style={shown ? { flexBasis: `${height}%` } : undefined}>
      {shown && (
        <div className="lean-chart-gutter" role="separator" aria-orientation="horizontal"
          title="Drag up or down to resize · double-click to reset"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
          onDoubleClick={() => resize(DEFAULT)} />
      )}
      <div className="lean-chart-head">
        Statechart (drawn from the Lean)
        <span className="spacer" />
        <button type="button" className="link" onClick={flip}>{shown ? 'Hide' : 'Show'}</button>
      </div>
      {shown && <LeanPreview text={lean} server={server} />}
    </div>
  );
}
