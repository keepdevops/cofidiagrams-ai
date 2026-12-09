// "Fix with AI ✦" for the Lean output: the bridge loops model → guards → Lean
// (POST /api/lean/fix) until Lean proves every theorem, or gives up. On success
// the fixed file replaces the output and is re-checked so the ✓/✕ rows are
// current; on failure the output is left exactly as it was and the remaining
// errors are listed (with the closest draft offered, never applied silently).

import { useRef, useState } from 'react';
import { fixLean } from '../lib/data/agentClient.js';

export default function useLeanFix({ setOut, setBusy, say, checkNow }) {
  const [log, setLog] = useState([]);              // rows for LeanResults
  const [candidate, setCandidate] = useState(null); // closest failed draft
  const [running, setRunning] = useState(false);
  const ctrl = useRef(null);

  const reset = () => { setLog([]); setCandidate(null); };

  const run = async (source) => {
    if (!source.trim()) { say('No Lean code to fix', 'warn'); return; }
    reset();
    ctrl.current = new AbortController();
    setBusy(true);
    setRunning(true);
    say('Fixing with the model and the Lean checker… (each try is a whole-file rewrite; can take minutes)', 'info');
    try {
      const r = await fixLean(source, ctrl.current.signal);
      // One short line per failed try (the status already says when one succeeded);
      // Lean's multi-line errors are cut to their first line.
      const short = (e) => { const t = String(e).split('\n')[0]; return t.length > 140 ? `${t.slice(0, 140)}…` : t; };
      const tries = (r.attempts || []).filter((a) => !a.ok)
        .map((a) => `Try ${a.iteration}: ${a.rejected ? 'rejected: ' : ''}${(a.errors || []).slice(0, 2).map(short).join('; ')}`);
      setLog([...(r.warnings || []), ...tries]);
      if (r.ok) {
        setOut(r.source);
        say(r.note, (r.warnings || []).length ? 'warn' : 'ok');
        if ((r.attempts || []).length) await checkNow(r.source, r.note);
        return;
      }
      setCandidate(r.candidate || null);
      say(r.note, 'error');
    } catch (err) {
      if (err.name === 'AbortError') { say('Lean fix cancelled; your file is unchanged', 'warn'); return; }
      console.error('Lean fix failed:', err);
      say(`Lean fix failed: ${err.message}`, 'error');
    } finally {
      setBusy(false);
      setRunning(false);
      ctrl.current = null;
    }
  };

  const cancel = () => ctrl.current?.abort();
  const useCandidate = () => {
    if (!candidate) return;
    setOut(candidate);
    setCandidate(null);
    say('Loaded the closest draft (Lean still rejects it); edit it, then Check with Lean', 'warn');
  };

  return { log, candidate, running, reset, run, cancel, useCandidate };
}
