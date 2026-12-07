// Render-only Mermaid preview. Used for diagram types the PlantUML server can't
// draw (pie, journey, gitgraph, and any other Mermaid source). Renders client-
// side via mermaid.js, debounced, with explicit error reporting and SVG export.

import { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import ZoomPane from './ZoomPane.jsx';
import { useTheme } from '../hooks/useTheme.js';
import { themeToken } from '../lib/data/themeStore.js';
import { MERMAID_THEME, withBackground } from '../lib/compute/diagramTheme.js';

// Initialised before each render with the app's theme; startOnLoad off — we drive
// render() ourselves. securityLevel defaults to 'strict' (HTML in labels is
// encoded, click handlers disabled) so an air-gapped/locked-down deployment is
// safe by default. Set VITE_MERMAID_SECURITY=loose to re-enable rich HTML labels
// and clickable nodes for trusted single-user use.
const configure = (theme) => mermaid.initialize({
  startOnLoad: false,
  theme: MERMAID_THEME[theme],
  securityLevel: import.meta.env.VITE_MERMAID_SECURITY || 'strict',
});

const DEBOUNCE_MS = 400;

export default function MermaidView({ text, onStatus }) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const idRef = useRef(0);
  const theme = useTheme();

  useEffect(() => {
    let cancelled = false;
    if (!text.trim()) {
      setSvg('');
      setError(null);
      onStatus?.('Empty diagram', 'warn');
      return undefined;
    }
    const timer = setTimeout(async () => {
      onStatus?.('Rendering (mermaid)…', 'info');
      try {
        const id = `mmd-${++idRef.current}`;
        configure(theme);
        const { svg: out } = await mermaid.render(id, text);
        if (!cancelled) {
          setError(null);
          setSvg(out);
          onStatus?.('Rendered (mermaid)', 'ok');
        }
      } catch (err) {
        console.error('mermaid render failed:', err);
        if (!cancelled) {
          setSvg('');
          setError(err?.message || String(err));
          onStatus?.(`Mermaid error: ${err?.message || err}`, 'error');
        }
      }
    }, DEBOUNCE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [text, theme]);

  const downloadSvg = () => {
    if (!svg) { onStatus?.('Nothing to download yet', 'warn'); return; }
    try {
      const file = withBackground(svg, themeToken('--color-preview-bg'));
      const blob = new Blob([file], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'diagram.svg';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('svg download failed:', err);
      onStatus?.(`Download failed: ${err.message}`, 'error');
    }
  };

  return (
    <section className="preview-pane mermaid-pane">
      {svg && (
        <button type="button" className="mermaid-dl" onClick={downloadSvg} title="Download SVG">
          ↓ SVG
        </button>
      )}
      {error && !svg ? (
        <div className="preview-error">{error}</div>
      ) : svg ? (
        <ZoomPane resetKey={svg}>
          <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />
        </ZoomPane>
      ) : (
        <div className="preview-empty">Mermaid preview appears here</div>
      )}
    </section>
  );
}
