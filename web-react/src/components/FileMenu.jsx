// File operations as a compact "File ▾" dropdown (New, Open, Open web page, Save, Save As ▸ with
// a format choice, Print (the diagram only), Close) plus the current filename + unsaved-changes dot shown
// next to the trigger. Save As takes a file name, used for both the native
// save dialog and the download fallback (browsers without one).

import { useState } from 'react';
import Popover from './Popover.jsx';

const FORMATS = [
  { value: 'source', label: 'Source (.puml/.mmd)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'json', label: 'JSON (.json)' },
  { value: 'html', label: 'Web page (.html)' },
  { value: 'svg', label: 'SVG (.svg)' },
  { value: 'png', label: 'PNG (.png)' },
  { value: 'jpg', label: 'JPG (.jpg)' },
  // An export, not a document format: never becomes the ⌘S format (see SaveAsRow).
  { value: 'lean', label: 'Lean 4 (.lean, state diagrams)' },
  { value: 'site', label: 'Website (.zip, state diagrams)' },
];
const EXPORTS = ['html', 'lean', 'site']; // never become the document's ⌘S format

export default function FileMenu({
  name, dirty, format, busy, onFormat, onNew, onOpen, onOpenPage, onSave, onSaveAs, onPrint, onClose,
}) {
  return (
    <div className="filemenu">
      <Popover label="File ▾" title="File operations" className="filemenu-pop" align="right">
        {(close) => (
          <div className="menu">
            <button type="button" className="menu-item" onClick={() => { onNew(); close(); }}>New</button>
            <button type="button" className="menu-item" disabled={busy} onClick={() => { onOpen(); close(); }}>Open…<span className="kbd">⌘O</span></button>
            <button type="button" className="menu-item" disabled={busy} title="Show a folder's index.html, scripts off"
              onClick={() => { onOpenPage(); close(); }}>Open web page…</button>
            <button type="button" className="menu-item" disabled={busy} onClick={() => { onSave(); close(); }}>Save<span className="kbd">⌘S</span></button>
            <div className="menu-sep" />
            <div className="menu-label">Save As</div>
            <SaveAsRow name={name} format={format} busy={busy} onFormat={onFormat}
              onSaveAs={(fmt, n) => { onSaveAs(fmt, n); close(); }} />
            <div className="menu-sep" />
            <button type="button" className="menu-item" disabled={busy} title="Print the diagram (not the app)"
              onClick={() => { onPrint(); close(); }}>Print…<span className="kbd">⌘P</span></button>
            <div className="menu-sep" />
            <button type="button" className="menu-item" onClick={() => { onClose(); close(); }}>Close</button>
          </div>
        )}
      </Popover>
      <span className="filename" title={name}>{dirty ? '● ' : ''}{name}</span>
    </div>
  );
}

// Name + format + button. The name starts from the current file name (without
// its extension) each time the menu opens; Enter in the field saves. Choosing
// an export is kept local to this row, so the document's ⌘S format stays a diagram one.
function SaveAsRow({ name, format, busy, onFormat, onSaveAs }) {
  const [draft, setDraft] = useState(() => (name || '').replace(/\.[^.]+$/, ''));
  const [fmt, setFmt] = useState(format);
  const choose = (v) => { setFmt(v); if (!EXPORTS.includes(v)) onFormat(v); };
  const submit = () => onSaveAs(fmt, draft);
  return (
    <>
      <div className="menu-saveas">
        <input className="menu-saveas-name" type="text" value={draft} placeholder="File name"
          aria-label="File name" disabled={busy} autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
      </div>
      <div className="menu-saveas">
        <select value={fmt} onChange={(e) => choose(e.target.value)} disabled={busy}>
          {FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <button type="button" disabled={busy} onClick={submit}>Save As</button>
      </div>
    </>
  );
}
