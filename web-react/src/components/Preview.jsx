// Live diagram preview. Debounces the text, then delegates to the active renderer
// (web-react/src/renderers). The server renderer fetches SVG and returns either
// inline SVG, an error, or both (PlantUML syntax-error diagrams). Failures land
// in the pane — never a silent blank after a render attempt.

import { useEffect, useRef, useState } from 'react';
import { getRenderer } from '../renderers/index.js';
import ZoomPane from './ZoomPane.jsx';

const DEBOUNCE_MS = 500;

export default function Preview({ text, server, onStatus }) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!text.trim()) {
      setSvg('');
      setError(null);
      onStatus?.('Empty diagram', 'warn');
      return undefined;
    }
    let cancelled = false;
    const renderer = getRenderer();
    timerRef.current = setTimeout(async () => {
      onStatus?.('Rendering…', 'info');
      let result;
      try {
        result = await renderer.render(text, { server, format: 'svg' });
      } catch (err) {
        console.error('render failed:', err);
        if (cancelled) return;
        setSvg('');
        setError(err.message || 'Render failed');
        onStatus?.(`Render error: ${err.message}`, 'error');
        return;
      }
      if (cancelled) return;
      if (result.error) {
        console.error('renderer reported error:', result.error);
        onStatus?.(result.error.message || 'Render failed', 'error');
        if (result.svg) {
          setError(null);
          setSvg(result.svg);
        } else {
          setSvg('');
          setError(result.error.message || 'Render failed');
        }
        return;
      }
      if (result.svg != null) {
        setError(null);
        setSvg(result.svg);
        onStatus?.('Rendered', 'ok');
        return;
      }
      setSvg('');
      setError('Renderer returned no SVG');
      onStatus?.('Renderer returned no SVG', 'error');
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timerRef.current);
    };
    // onStatus is a stable setState wrapper from App.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, server]);

  const openView = () => {
    if (!svg) { onStatus?.('Render first', 'warn'); return; }
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    window.open(url, '_blank', 'noopener');
  };

  return (
    <section className="preview-pane">
      {svg && (
        <button type="button" className="preview-view" onClick={openView} title="Open the rendered SVG in a new tab">
          View ↗
        </button>
      )}
      {error && !svg ? (
        <div className="preview-error">{error}</div>
      ) : svg ? (
        <ZoomPane resetKey={svg}>
          <div className="preview-img" dangerouslySetInnerHTML={{ __html: svg }} />
        </ZoomPane>
      ) : (
        <div className="preview-empty">Preview appears here</div>
      )}
    </section>
  );
}
