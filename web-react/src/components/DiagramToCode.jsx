// "Diagram → code": a state diagram becomes Python, C++, Rust, Go or Bash. The
// bridge writes it by fixed rules (no model), runs it against every case and asks
// Lean to confirm the expected answers. The status line says how far that got.

import { useRef, useState } from 'react';
import Split from './Split.jsx';
import Editor from './Editor.jsx';
import CodeEditor from './CodeEditor.jsx';
import { LANGS } from '../lib/compute/codeDetect.js';
import { codeStatus } from '../lib/compute/codeStatus.js';
import { codeFromDiagram } from '../lib/data/codeGen.js';
import { saveTextAs } from '../lib/data/fileAccess.js';

export default function DiagramToCode({ switcher, diagram }) {
  const [source, setSource] = useState(diagram || '');
  const [language, setLanguage] = useState('python');
  const [result, setResult] = useState(null); // { reply, source } of the last run
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ text: 'Put a state diagram on the left, pick a language, Generate', kind: 'info' });
  const abortRef = useRef(null);

  const reply = result?.reply;
  const status = reply && codeStatus(reply, {
    stale: result.source !== source || reply.language !== language,
    edited: code !== reply.code,
  });
  const shown = note || status;
  const say = (text, kind = 'info') => setNote({ text, kind });

  const run = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setResult(null);
    setCode('');
    say('Writing, running and checking the code…');
    try {
      const got = await codeFromDiagram(source, language, controller.signal);
      setResult({ reply: got, source });
      setCode(got.code);
      setNote(null);
    } catch (err) {
      if (err.name === 'AbortError') { say('Cancelled', 'warn'); }
      else { console.error('diagram to code failed:', err); say(err.message, 'error'); }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      say('Copied', 'ok');
    } catch (err) {
      console.error('copy failed:', err);
      say(`Copy failed: ${err.message}`, 'error');
    }
  };

  const save = async () => {
    const [, base, ext] = reply.filename.match(/^(.*)\.([^.]+)$/) || [null, reply.filename, 'txt'];
    try {
      const saved = await saveTextAs(code, base, ext);
      if (!saved) { say('Save cancelled', 'warn'); return; }
      say(saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`, 'ok');
    } catch (err) {
      console.error('save code failed:', err);
      say(`Save failed: ${err.message}`, 'error');
    }
  };

  const edit = (setter) => (value) => { setter(value); if (reply) setNote(null); };

  return (
    <div className="convert">
      <div className="convert-bar">
        {switcher}
        <label>
          Language
          <select value={language} onChange={(e) => edit(setLanguage)(e.target.value)}>
            {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => edit(setSource)(diagram || '')}>Use editor's diagram</button>
        <span className="spacer" />
        <button type="button" className="auto-btn" onClick={run} disabled={busy}>Generate</button>
        {busy && <button type="button" onClick={() => abortRef.current?.abort()}>Stop</button>}
      </div>

      <div className="convert-cols">
        <Split storageKey="plantuml-editor.tocode-split">
          <div className="convert-col">
            <div className="convert-col-head">State diagram</div>
            <div className="convert-edit"><Editor value={source} onChange={edit(setSource)} /></div>
          </div>
          <div className="convert-col">
            <div className="convert-col-head">
              Code
              <span className="spacer" />
              <button type="button" className="link" disabled={!code} onClick={copy}>Copy</button>
              <button type="button" className="link" disabled={!status?.canSave} onClick={save}>Save</button>
            </div>
            <div className="convert-edit"><CodeEditor value={code} onChange={edit(setCode)} lang={reply?.language || language} /></div>
          </div>
        </Split>
      </div>

      {reply?.warnings.length > 0 && (
        <ul className="code-warnings">{reply.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}
      <footer className="statusbar" data-kind={shown.kind}>{shown.text}</footer>
    </div>
  );
}
