// "Code → diagram": a view of the Editor's diagram or of pasted code. Direct
// views are computed; the rest are drawn by the local model.

import { useMemo, useRef, useState } from 'react';
import { codeSource } from '../lib/compute/codeSource.js';
import { diagramFor, buildCodePrompt, buildViewPrompt } from '../lib/compute/codePrompt.js';
import { stateView } from '../lib/compute/stateViews.js';
import { plantumlToMermaid } from '../lib/compute/convert.js';
import { generate } from '../lib/data/agentClient.js';

const say = (text, kind = 'info') => ({ text, kind });

export default function useDrawView({ origin, text, code, lang, view, format }) {
  const [result, setResult] = useState(null); // { key, diagram, status }
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);

  const editor = useMemo(() => codeSource(text), [text]);
  const fromEditor = origin === 'editor';
  const input = fromEditor ? editor.source : code;
  const key = JSON.stringify([origin, input, view, format, fromEditor ? '' : lang]);
  const label = diagramFor(view).label;

  const direct = useMemo(() => {
    if (!fromEditor || editor.kind !== 'state') return null;
    try {
      return stateView(editor.source, view, format);
    } catch (err) {
      console.error('direct view failed:', err);
      return null;
    }
  }, [fromEditor, editor, view, format]);

  const run = async () => {
    if (!input.trim()) { setResult({ key, diagram: '', status: say(fromEditor ? 'The Editor is empty' : 'Paste some code first', 'warn') }); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setResult({ key, diagram: '', status: say(`The local model is drawing the ${label} view… (this can take a minute)`) });
    try {
      const d = diagramFor(view);
      const prompt = fromEditor ? buildViewPrompt(input, view) : buildCodePrompt(input, lang, view);
      const reply = await generate(prompt, d.plantumlType, controller.signal);
      if (abortRef.current !== controller) return;
      let diagram = reply.diagram || '';
      if (format === 'mermaid' && diagram) diagram = plantumlToMermaid(diagram);
      let status = say(reply.note || (reply.ok ? `Generated ${label}.` : 'Best effort.'), reply.ok ? 'ok' : 'warn');
      if (fromEditor && diagram) {
        status = say(`Unchecked draft: the model may have invented names or steps that your diagram does not have.${
          reply.ok ? '' : ' It does not render cleanly either.'}`, 'warn');
      }
      setResult({ key, diagram, status });
    } catch (err) {
      if (abortRef.current !== controller) { console.warn('replaced view request ended:', err.message); return; }
      if (err.name === 'AbortError') setResult({ key, diagram: '', status: say('Cancelled', 'warn') });
      else { console.error('draw view failed:', err); setResult({ key, diagram: '', status: say(`Error: ${err.message}`, 'error') }); }
    } finally {
      if (abortRef.current === controller) { setBusy(false); abortRef.current = null; }
    }
  };

  // An answer about another diagram or view is never shown for this one. Pasted
  // code keeps its last diagram while you edit.
  const current = result && (result.key === key || !fromEditor) ? result : null;
  let diagram = current?.diagram || '';
  let status = current?.status;
  if (direct !== null && !(result?.key === key && result.edited)) {
    diagram = direct;
    status = say(`${label} drawn straight from your state diagram: the same names and arrows, no model. State descriptions and notes are not carried over.`, 'ok');
  } else if (!status) {
    if (!fromEditor) status = say('Paste code, pick a diagram type, Generate ✦');
    else if (editor.kind === 'none') status = say('The Editor is empty: put a diagram there, or switch to Pasted code');
    else status = say(`Generate ✦ asks the local model for a ${label} view of your ${editor.label}.`);
  }

  return {
    editor, diagram, status, busy, run, direct: direct !== null,
    // The output box also reports the text it was just given: that is not an edit.
    edit: (next) => { if (next !== diagram) setResult({ key, diagram: next, edited: true, status: say('Edited by you') }); },
    stop: () => abortRef.current?.abort(),
  };
}
