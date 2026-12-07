// Matrix tab: matrix-safe's own UI (its multi-prompt window) framed inside
// cofidiagrams. The address is saved; an unreachable one says how to start it
// instead of showing a blank frame. App keeps this mounted after the first visit
// so a running prompt queue survives switching tabs.

import { useCallback, useEffect, useState } from 'react';

const KEY = 'plantuml-editor.matrixUi';
const DEFAULT_UI = import.meta.env.VITE_MATRIX_UI || 'http://localhost:5173';
const START = 'cd ~/matrix-safe && PYTHON=$HOME/matrix-safe/.venv/bin/python3 BACKEND_PORT=8765 FRONTEND_PORT=5173 ./scripts/matrix-2-launch.sh';

const clean = (u) => (u || '').trim().replace(/\/+$/, '');

export default function MatrixView() {
  const [url, setUrl] = useState(() => localStorage.getItem(KEY) || DEFAULT_UI);
  const [draft, setDraft] = useState(url);
  const [state, setState] = useState({ kind: 'checking', error: '' });
  const [frameKey, setFrameKey] = useState(0);
  const [addrError, setAddrError] = useState(''); // a typo, shown by the field

  // Reachability: a no-cors fetch resolves (opaque) when something answers.
  const probe = useCallback(async (target) => {
    setState({ kind: 'checking', error: '' });
    try {
      await fetch(target + '/', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(5000) });
      setState({ kind: 'ok', error: '' });
    } catch (err) {
      console.error('matrix-safe UI unreachable:', target, err);
      setState({ kind: 'error', error: err.message || String(err) });
    }
  }, []);

  useEffect(() => { probe(url); }, [url, probe]);

  const apply = () => {
    const next = clean(draft);
    // A typo is not an outage: flag it by the field and leave the running frame alone.
    if (!/^https?:\/\/[^/\s]+/.test(next)) {
      setAddrError('Use a full address starting with http:// or https://, e.g. http://localhost:5173');
      return;
    }
    setAddrError('');
    localStorage.setItem(KEY, next);
    setDraft(next);
    // Same address: nothing to do (↻ Reload re-checks); re-probing would reload
    // the frame and drop a running prompt queue.
    if (next !== url) setUrl(next);
  };

  return (
    <section className="matrix-view">
      <div className="matrix-bar">
        <label className="matrix-addr">
          matrix-safe UI
          <input
            type="text"
            spellCheck={false}
            aria-label="matrix-safe UI address"
            value={draft}
            aria-invalid={addrError ? 'true' : undefined}
            onChange={(e) => { setDraft(e.target.value); if (addrError) setAddrError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
            onBlur={() => { if (clean(draft) !== url) apply(); }}
          />
        </label>
        {addrError && <span className="matrix-addr-error" role="alert">{addrError}</span>}
        <button type="button" onClick={() => { setFrameKey((k) => k + 1); probe(url); }} title="Reload matrix-safe">↻ Reload</button>
        <a className="matrix-open" href={url} target="_blank" rel="noreferrer" title="Open matrix-safe in its own tab">Open ↗</a>
        <span className={`matrix-state ${state.kind}`}>
          {state.kind === 'checking' ? 'Connecting…' : state.kind === 'ok' ? 'Connected' : 'Unreachable'}
        </span>
      </div>
      {state.kind === 'error' ? (
        <div className="matrix-error" role="alert">
          <p>Can&apos;t reach matrix-safe&apos;s UI at <code>{url}</code> ({state.error}).</p>
          <p>Start it on the host, then press ↻ Reload:</p>
          <pre>{START}</pre>
        </div>
      ) : state.kind === 'ok' ? (
        <iframe key={frameKey} className="matrix-frame" src={url + '/'} title="matrix-safe" />
      ) : (
        <div className="preview-empty">Connecting to matrix-safe…</div>
      )}
    </section>
  );
}
