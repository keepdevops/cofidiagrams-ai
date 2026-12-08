// "Get code" in the Editor's bar: asks the bridge for checked code, and keeps it
// until it is asked again. A newer request replaces one still running.

import { useEffect, useRef, useState } from 'react';
import { codeStatus } from '../lib/compute/codeStatus.js';
import { codeFromDiagram } from '../lib/data/codeGen.js';
import { saveTextAs } from '../lib/data/fileAccess.js';

export default function useGetCode(code) {
  const [language, setLanguage] = useState('python');
  const [result, setResult] = useState(null); // { reply, source } of the last run
  const [note, setNote] = useState(null);     // { text, kind } over the status
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [viewing, setViewing] = useState(false);
  const abortRef = useRef(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  // A changed diagram: back to the drawing, and drop messages about the old one.
  useEffect(() => { setNote(null); setViewing(false); }, [code]);
  useEffect(() => {
    if (!busy) return undefined;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  const reply = result?.reply ?? null;
  const status = reply && codeStatus(reply, { stale: result.source !== code || reply.language !== language });

  const run = async (lang = language) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const source = code;
    setBusy(true);
    setResult(null);
    setViewing(false);
    setNote({ text: 'Writing, running and checking the code…', kind: 'info' });
    try {
      const got = await codeFromDiagram(source, lang, controller.signal);
      if (abortRef.current !== controller) return;
      setResult({ reply: got, source });
      setNote(null);
      if (codeRef.current === source) setViewing(true); // show it, unless the diagram has moved on
    } catch (err) {
      if (abortRef.current !== controller) { console.warn('replaced code request ended:', err.message); return; }
      if (err.name === 'AbortError') setNote({ text: 'Cancelled', kind: 'warn' });
      else { console.error('get code failed:', err); setNote({ text: err.message, kind: 'error' }); }
    } finally {
      if (abortRef.current === controller) { setBusy(false); abortRef.current = null; }
    }
  };

  const pick = (lang) => {
    setLanguage(lang);
    if (result || busy) run(lang); // code already on show: give it in the new language
  };
  const stop = () => abortRef.current?.abort();

  const save = async () => {
    const [, base, ext] = reply.filename.match(/^(.*)\.([^.]+)$/) || [null, reply.filename, 'txt'];
    try {
      const saved = await saveTextAs(reply.code, base, ext);
      if (!saved) { setNote({ text: 'Save cancelled', kind: 'warn' }); return; }
      setNote({ text: saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`, kind: 'ok' });
    } catch (err) {
      console.error('save code failed:', err);
      setNote({ text: `Save failed: ${err.message}`, kind: 'error' });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reply.code);
      setNote({ text: 'Copied', kind: 'ok' });
    } catch (err) {
      console.error('copy failed:', err);
      setNote({ text: `Copy failed: ${err.message}`, kind: 'error' });
    }
  };

  return { language, pick, run, stop, busy, seconds, reply, status, shown: note || status, viewing, setViewing, save, copy };
}
