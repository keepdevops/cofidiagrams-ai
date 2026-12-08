// Editor "→ Code": hand the state diagram to Code ▸ Diagram → code. Anything else
// is refused where the person is, with the reason in the status bar.

import { useCallback, useState } from 'react';
import { stateBlock } from '../lib/data/codeGen.js';

export default function useCodeRequest({ text, setStatus, setView }) {
  const [request, setRequest] = useState(null); // { text }, taken once by CodeView
  const onToCode = useCallback(() => {
    try {
      stateBlock(text);
    } catch (err) {
      console.warn('→ Code refused:', err.message);
      setStatus(err.message, 'warn');
      return;
    }
    setRequest({ text });
    setView('code');
  }, [text, setStatus, setView]);
  const taken = useCallback(() => setRequest(null), []);
  return { request, onToCode, taken };
}
