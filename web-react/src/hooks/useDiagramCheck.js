// Asks the bridge whether the diagram can become code, shortly after typing
// stops, and again every few seconds while it cannot ask. Only an answer for the
// current text is ever returned.

import { useEffect, useState } from 'react';
import { checkDiagram } from '../lib/data/codeGen.js';

const DEBOUNCE_MS = 500;
const RETRY_MS = 5000;

export default function useDiagramCheck(code) {
  const [answer, setAnswer] = useState({ code: null, verdict: null, failure: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (code === null) return undefined;
    const controller = new AbortController();
    let retry;
    const timer = setTimeout(async () => {
      try {
        const verdict = await checkDiagram(code, controller.signal);
        setAnswer({ code, verdict, failure: null });
      } catch (err) {
        if (err.name === 'AbortError') { console.debug('diagram check replaced'); return; }
        console.error('diagram check failed:', err);
        setAnswer({ code, verdict: null, failure: err.message });
        retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
      }
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); clearTimeout(retry); controller.abort(); };
  }, [code, attempt]);
  const current = answer.code === code;
  return { verdict: current ? answer.verdict : null, failure: current ? answer.failure : null };
}
