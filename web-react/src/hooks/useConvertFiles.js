// Fix / Convert's files: load and save the Source, save a non-Lean Output, and
// open a .lean file. Every outcome goes to the status bar.

import { useRef } from 'react';
import { saveTextAs } from '../lib/data/fileAccess.js';
import { sourceFromSvg, svgStatus } from '../lib/data/svgRead.js';
import { diagramsFromHtml, unreadNote } from '../lib/data/htmlRead.js';
import { parseOpened } from '../lib/data/fileFormats.js';

// A name for what is being saved: Markdown unless the text is one bare diagram.
const extOf = (text) => {
  const start = text.trimStart();
  if (start.startsWith('@start')) return 'puml';
  return /^(stateDiagram|sequenceDiagram|classDiagram|erDiagram|flowchart|graph)\b/.test(start) ? 'mmd' : 'md';
};

const fence = ({ source }) => `\`\`\`${source.startsWith('@start') ? 'plantuml' : 'mermaid'}\n${source}\n\`\`\``;

// A loaded file -> the Source text. A page's diagrams become Markdown blocks.
async function load(name, text) {
  const loaded = { message: `Loaded ${name}`, kind: 'ok' };
  if (/\.svg$/i.test(name)) {
    const read = await sourceFromSvg(text);
    return { source: read.source, status: svgStatus(name, read) };
  }
  if (!/\.html?$/i.test(name)) return { source: text, status: loaded };
  if (text.includes('plantuml-editor-source:')) return { source: parseOpened(name, text, null), status: loaded };
  const found = await diagramsFromHtml(text);
  const { diagrams } = found;
  const note = unreadNote(found);
  if (!diagrams.length) throw new Error(`found no diagram in this page. ${note}`);
  const source = diagrams.length === 1 ? diagrams[0].source : diagrams.map(fence).join('\n\n');
  const message = `Loaded ${diagrams.length} diagram(s) from ${name}. ${note}`;
  return { source, status: { message, kind: found.unread.length ? 'warn' : 'ok' } };
}

export default function useConvertFiles({ setSrc, setBlockIdx, setMode, showOut, lean, say }) {
  const fileRef = useRef(null);
  const nameRef = useRef('diagram');

  const onLoadFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { source, status } = await load(file.name, await file.text());
      setSrc(source);
      setBlockIdx(0);
      nameRef.current = file.name;
      say(status.message, status.kind);
    } catch (err) {
      console.error('file read failed:', err);
      say(`Could not read ${file.name}: ${err.message}`, 'error');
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
