// Editor preview for Lean: draws the state machine the Lean describes (converted
// client-side to PlantUML by lib/compute/leanDiagram.js) with the normal Preview, so a
// .lean file previews like a diagram. Lean it can't read shows why, loudly.

import { useCallback, useEffect, useMemo } from 'react';
import Preview from './Preview.jsx';
import { leanToPlantuml } from '../lib/compute/leanDiagram.js';

export default function LeanPreview({ text, server, onStatus }) {
  const drawn = useMemo(() => {
    try {
      return { ...leanToPlantuml(text), error: null };
    } catch (err) {
      console.error('lean preview failed:', err);
      return { diagram: '', error: err.message };
    }
  }, [text]);

  useEffect(() => {
    if (drawn.error) onStatus?.(`Can't draw this Lean: ${drawn.error}`, 'error');
  }, [drawn.error, onStatus]);

  // Say where the picture came from once it renders.
  const status = useCallback((msg, kind) => {
    if (kind === 'ok' && msg === 'Rendered') {
      onStatus?.(`Rendered from Lean (${drawn.states} states, ${drawn.transitions} transitions)`, 'ok');
    } else {
      onStatus?.(msg, kind);
    }
  }, [onStatus, drawn.states, drawn.transitions]);

  if (drawn.error) {
    return (
      <section className="preview-pane">
        <div className="preview-error">Can&apos;t draw this Lean: {drawn.error}</div>
      </section>
    );
  }
  return <Preview text={drawn.diagram} server={server} onStatus={status} />;
}
