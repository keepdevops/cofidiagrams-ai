// Fix / Convert's files: load and save the Source, save a non-Lean Output, and
// open a .lean file. Every outcome goes to the status bar.

import { useRef } from 'react';
import { saveTextAs } from '../lib/data/fileAccess.js';

// A name for what is being saved: Markdown unless the text is one bare diagram.
const extOf = (text) => {
  const start = text.trimStart();
  if (start.startsWith('@start')) return 'puml';
  return /^(stateDiagram|sequenceDiagram|classDiagram|erDiagram|flowchart|graph)\b/.test(start) ? 'mmd' : 'md';
};

export default function useConvertFiles({ setSrc, setBlockIdx, setMode, showOut, lean, say }) {
  const fileRef = useRef(null);
  const nameRef = useRef('diagram');

  const onLoadFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setSrc(await file.text());
      setBlockIdx(0);
      nameRef.current = file.name;
      say(`Loaded ${file.name}`, 'ok');
    } catch (err) {
      console.error('file read failed:', err);
      say(`Could not read file: ${err.message}`, 'error');
    } finally {
      e.target.value = '';
    }
  };

  const saveText = async (text, name) => {
    try {
      const saved = await saveTextAs(text, name, extOf(text));
      if (!saved) { say('Save cancelled', 'warn'); return; }
      say(saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`, 'ok');
    } catch (err) {
      console.error('save failed:', err);
      say(`Save failed: ${err.message}`, 'error');
    }
  };

  const openLean = async (file) => {
    try {
      showOut(await file.text());
      lean.load(file.name);
      setMode('lean');
      say(`Opened ${file.name}: edit it, Check with Lean, or Fix with AI ✦`, 'ok');
    } catch (err) {
      console.error('open .lean failed:', err);
      say(`Could not open ${file.name}: ${err.message}`, 'error');
    }
  };

  return {
    fileRef,
    onLoadFile,
    openLean,
    saveSource: (src) => saveText(src, nameRef.current),
    saveOutput: (out) => saveText(out, 'converted'),
  };
}
