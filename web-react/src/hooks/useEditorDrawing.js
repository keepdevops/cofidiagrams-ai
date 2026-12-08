// The drawing in Graph / Designer, kept in step with the Editor's diagram.
// Stored under `key` (drawing), `key.meta` (what it was drawn from) and
// `key.previous` (an edited drawing the Editor replaced).

import { useCallback, useEffect, useRef, useState } from 'react';
import { followPlan, signature } from '../lib/compute/follow.js';
import { parseGraph, graphProblem } from '../lib/compute/graphParse.js';

function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value && typeof value === 'object' ? value : null;
  } catch (err) {
    console.error(`stored drawing ${key} is unreadable:`, err);
    return null;
  }
}

const write = (key, value) => {
  if (value) localStorage.setItem(key, JSON.stringify(value));
  else localStorage.removeItem(key);
};

// show(model) puts a drawing on the canvas; layout(parsed) places its boxes.
export default function useEditorDrawing({ key, text, model, show, layout, setStatus, force, onForced }) {
  const [previous, setPrevious] = useState(() => read(`${key}.previous`));
  const [problem, setProblem] = useState(null); // why the Editor's diagram isn't drawn
  const textRef = useRef(text);
  const modelRef = useRef(model);
  textRef.current = text;
  modelRef.current = model;

  const put = useCallback((m, source) => {
    // Stored at once, not on the next render: a second mount must see both.
    write(key, m);
    write(`${key}.meta`, { source, sig: signature(m) });
    show(m);
  }, [key, show]);

  const keep = useCallback((m) => { write(`${key}.previous`, m); setPrevious(m); }, [key]);

  // Draw the Editor's diagram. Returns whether it could.
  const draw = useCallback((replacing, mustKeep) => {
    const source = textRef.current || '';
    const refuse = (why, kind) => { setProblem(why); setStatus?.(why, kind); return false; };
    if (!source.trim()) return refuse('Editor is empty: nothing to import', 'warn');
    const why = graphProblem(source);
    if (why) return refuse(why, 'warn');
    try {
      const m = layout(parseGraph(source));
      if (!m.nodes.length) return refuse('No boxes or arrows found in the Editor diagram', 'warn');
      if (mustKeep) keep(replacing);
      setProblem(null);
      put(m, source);
      setStatus?.(`Imported ${m.nodes.length} nodes, ${m.edges.length} edges (${m.type})`, 'ok');
      return true;
    } catch (err) {
      console.error('import from editor failed:', err);
      return refuse(`Import failed: ${err.message}`, 'error');
    }
  }, [layout, put, keep, setStatus]);

  useEffect(() => {
    const saved = read(key);
    const meta = read(`${key}.meta`);
    const plan = followPlan(saved, meta, textRef.current);
    if (force) {
      if (!draw(saved, followPlan(saved, meta, '\0').keep) && saved) show(saved);
      onForced?.();
    } else if (plan.action === 'restore') show(saved);
    else if (!draw(saved, plan.keep) && saved) show(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (model) write(key, model); }, [key, model]);

  const importFromEditor = useCallback(() => {
    const current = modelRef.current;
    const meta = read(`${key}.meta`);
    draw(current, !!current?.nodes?.length && (!meta || meta.sig !== signature(current)));
  }, [key, draw]);

  const bringBack = useCallback(() => {
    if (!previous) return;
    // Counts as this text's drawing (so it stays), and as edited (so it is kept again).
    write(key, previous);
    write(`${key}.meta`, { source: textRef.current || '', sig: '' });
    show(previous);
    keep(null);
    setProblem(null);
    setStatus?.('Your earlier drawing is back', 'ok');
  }, [key, previous, show, keep, setStatus]);

  // After "Apply to editor": the Editor now holds this drawing; keep its layout.
  const applied = useCallback((source) => {
    write(`${key}.meta`, { source, sig: signature(modelRef.current) });
    setProblem(null);
  }, [key]);

  return { importFromEditor, bringBack, applied, hasPrevious: !!previous, problem };
}
