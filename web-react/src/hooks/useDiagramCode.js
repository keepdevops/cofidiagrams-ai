// Code for the Editor's diagram in one language or all six. Results are kept per
// language until the diagram changes; requests run one at a time.

import { useEffect, useMemo, useRef, useState } from 'react';
import { codeSource } from '../lib/compute/codeSource.js';
import { CODE_LANGS } from '../lib/compute/codeDetect.js';
import { produce, needsModel } from '../lib/data/codeProduce.js';
import { saveTextAs } from '../lib/data/fileAccess.js';

const say = (text, kind = 'info') => ({ text, kind });
const NO_CLASSES = 'Bash has no classes: pick another language, or draft it with the model.';

export default function useDiagramCode(text, active) {
  const input = useMemo(() => codeSource(text), [text]);
  const [language, setLanguage] = useState('python');
  const identity = `${input.kind}\n${input.source}\n${input.lean || ''}`;
  const [store, setStore] = useState({ identity: '', results: {} });
  const [running, setRunning] = useState(null); // the language being written
  const [note, setNote] = useState(null);       // save / copy / cancel messages
  const abortRef = useRef(null);
  const results = store.identity === identity ? store.results : {};
  const all = language === 'all';
  const wanted = all ? CODE_LANGS.map((l) => l.id) : [language];

  const keep = (id, result) => setStore((old) => ({
    identity, results: { ...(old.identity === identity ? old.results : {}), [id]: result },
  }));

  const stop = () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setRunning(null);
    setNote(say('Cancelled', 'warn'));
  };

  const run = async (languages) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setNote(null);
    for (const id of languages) {
      if (abortRef.current !== controller) return;
      setRunning(id);
      try {
        const result = await produce(input, id, controller.signal);
        if (abortRef.current !== controller) return;
        keep(id, result);
      } catch (err) {
        if (abortRef.current !== controller) { console.warn('replaced code request ended:', err.message); return; }
        console.error(`code for ${id} failed:`, err);
        keep(id, { reply: null, status: say(err.message, 'error'), canSave: false });
      }
    }
    abortRef.current = null;
    setRunning(null);
  };

  // A new diagram: drop what is running and what was said about the old one.
  useEffect(() => { abortRef.current?.abort(); abortRef.current = null; setRunning(null); }, [identity]);
  useEffect(() => { setNote(null); }, [identity, language]);

  // What needs no model is written as soon as the tab shows it.
  useEffect(() => {
    if (!active || input.kind === 'none') return;
    const missing = wanted.filter((id) => !results[id] && !needsModel(input, id));
    if (missing.length) run(missing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, identity, language]);

  const drafts = wanted.filter((id) => needsModel(input, id));

  // What to show for one language before or instead of a result.
  const view = (id) => {
    if (results[id]) return results[id];
    const status = input.kind === 'none' ? say('The Editor is empty: put a diagram there first')
      : running === id ? say(needsModel(input, id) ? 'The local model is writing a draft…' : 'Writing, running and checking the code…')
        : input.kind === 'class' && id === 'bash' ? say(NO_CLASSES, 'warn')
          : needsModel(input, id) ? say(`A ${input.label} has no checked code: Draft code ✦ asks the local model.`)
            : say(running ? 'Waiting its turn…' : 'Press Get code');
    return { reply: null, status, canSave: false };
  };

  const save = async ({ reply }) => {
    const [, base, ext] = reply.filename.match(/^(.*)\.([^.]+)$/) || [null, reply.filename, 'txt'];
    try {
      const saved = await saveTextAs(reply.code, base, ext);
      setNote(saved ? say(`${saved.downloaded ? 'Downloaded' : 'Saved'} ${saved.name}`, 'ok') : say('Save cancelled', 'warn'));
    } catch (err) {
      console.error('save code failed:', err);
      setNote(say(`Save failed: ${err.message}`, 'error'));
    }
  };

  const copy = async ({ reply }) => {
    try {
      await navigator.clipboard.writeText(reply.code);
      setNote(say('Copied', 'ok'));
    } catch (err) {
      console.error('copy failed:', err);
      setNote(say(`Copy failed: ${err.message}`, 'error'));
    }
  };

  const finished = wanted.filter((id) => results[id]).length;
  return {
    input, language, setLanguage, view, note, save, copy, stop, all,
    busy: !!running,
    progress: running ? `${finished + 1} of ${wanted.length}` : null,
    canWrite: input.kind !== 'none' && wanted.some((id) => !needsModel(input, id)),
    canDraft: input.kind !== 'none' && drafts.length > 0,
    write: () => run(wanted.filter((id) => !needsModel(input, id))),
    runDraft: () => run(drafts),
  };
}
