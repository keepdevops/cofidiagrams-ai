// "Code → diagram": a view of the Editor's diagram or of pasted code. Direct
// views are computed; the rest are drawn by the local model.

import { useMemo, useRef, useState } from 'react';
import { codeSource } from '../lib/compute/codeSource.js';
import { diagramFor, buildCodePrompt, buildViewPrompt, buildOutlinePrompt } from '../lib/compute/codePrompt.js';
import { stateView, ownView } from '../lib/compute/stateViews.js';
import { detectFormat } from '../lib/compute/mdBlocks.js';
import { plantumlToMermaid } from '../lib/compute/convert.js';
import { draftView } from '../lib/data/viewDraft.js';
import { describeCheck } from '../lib/compute/draftCheck.js';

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

  const own = useMemo(() => {
    if (!fromEditor) return null;
    const same = ownView(editor.source, editor.label, view);
    if (same === null) return null;
    return format === 'mermaid' && detectFormat(same) !== 'mermaid' ? plantumlToMermaid(same) : same;
  }, [fromEditor, editor, view, format]);

  const direct = useMemo(() => {
    if (own !== null) return own;
    const boxes = /component/.test(editor.label);
    if (!fromEditor || (editor.kind !== 'state' && !boxes)) return null;
    try {
      return stateView(editor.source, view, format);
    } catch (err) {
      console.error('direct view failed:', err);
      return null;
    }
  }, [own, fromEditor, editor, view, format]);

  const run = async () => {
    if (!input.trim()) { setResult({ key, diagram: '', status: say(fromEditor ? 'The Editor is empty' : 'Paste some code first', 'warn') }); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setResult({ key, diagram: '', status: say(`The local model is drawing the ${label} view… (this can take a minute)`) });
    try {
      const d = diagramFor(view);
      // Shown a state or component diagram, the model copies its syntax and the
      // result rarely renders; the same facts in words do much better.
      const facts = fromEditor && (editor.kind === 'state' || /component/.test(editor.label))
        ? buildOutlinePrompt(input, view) : null;
      const prompt = facts || (fromEditor ? buildViewPrompt(input, view) : buildCodePrompt(input, lang, view));
      const got = await draftView({
        prompt, input, fromEditor, view, type: d.plantumlType, signal: controller.signal,
        onNote: (note) => { if (abortRef.current === controller) setResult({ key, diagram: '', status: say(note) }); },
      });
      if (abortRef.current !== controller) return;
      if (got.copied) {
        console.error(`the model returned the Editor diagram as its ${label} view`);
        setResult({ key, diagram: '', status: say(`The model copied your diagram instead of drawing a ${label} view.`, 'error') });
        return;
      }
      const { reply, check } = got;
      let diagram = reply.diagram || '';
      if (format === 'mermaid' && diagram) diagram = plantumlToMermaid(diagram);
      let status = say(reply.note || 'The model returned no diagram.', 'error');
      if (diagram) {
        const found = describeCheck(check);
        if (!reply.ok) status = say(`Unchecked draft that does not render: do not rely on it. ${found.text}`, 'error');
        // Passing the check is not being checked: every model draft keeps the ▲.
        else status = say(`Unchecked draft: ${found.text}`, 'warn');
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
    if (own !== null) {
      const left = view === 'component' && /state syntax/.test(editor.label)
        ? editor.source.split('\n').length - own.split('\n').length : 0;
      status = say(`Your diagram shown as a ${label} diagram: no model needed.${
        left > 0 ? ` ${left} line(s) only a state diagram understands ([*] arrows and descriptions) are left out.` : ''}`, 'info');
    }
    else if (view === 'callgraph') {
      status = say('Call graph drawn from your arrows, no model: an arrow means “leads to”, not a function call. '
        + 'Nesting is flattened, and state descriptions and notes are left out.', 'info');
    } else {
      const how = { sequence: ' Each arrow is a message, in the order written, which may not be the order things happen.',
        mindmap: ' It shows what is inside what; arrows are not part of a mind map.' }[view] || '';
      status = say(`${label} drawn straight from your ${editor.kind === 'state' ? 'state diagram' : 'diagram'}: the same names, no model.${how} Descriptions and notes are not carried over.`,
        how ? 'info' : 'ok');
    }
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
