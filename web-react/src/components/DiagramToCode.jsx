// "Diagram → code": a state diagram becomes Python, C++, Rust, Go or Bash. The
// bridge writes it by fixed rules (no model), runs it against every case and asks
// Lean to confirm the expected answers. The status line says how far that got.

import { useEffect, useRef, useState } from 'react';
import Split from './Split.jsx';
import Editor from './Editor.jsx';
import CodeEditor from './CodeEditor.jsx';
import { LANGS } from '../lib/compute/codeDetect.js';
import { codeStatus } from '../lib/compute/codeStatus.js';
import { codeFromDiagram } from '../lib/data/codeGen.js';
import { saveTextAs } from '../lib/data/fileAccess.js';

export default function DiagramToCode({ switcher, diagram, request, onRequestTaken }) {
  const [source, setSource] = useState(diagram || '');
  const [language, setLanguage] = useState('python');
  const [result, setResult] = useState(null); // { reply, source } of the last run
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ text: 'Put a state diagram on the left, pick a language, Generate', kind: 'info' });
  const [seconds, setSeconds] = useState(0);
  const abortRef = useRef(null);

  // "→ Code" in the Editor hands its diagram over.
  useEffect(() => {
    if (!request) return;
    setSource(request.text);
    onRequestTaken?.();
  }, [request, onRequestTaken]);

  useEffect(() => {
    if (!busy) return undefined;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);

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
        <button type="button" onClick={save} disabled={!status?.canSave}
          title={status && !status.canSave ? 'This code failed its check, so it cannot be saved' : 'Save the generated code to a file'}>
          Save code
        </button>
      </div>
      {busy && (
        <div className="code-progress">
          <progress aria-label="Generating code" />
          <span>Generating… {seconds} s</span>
        </div>
      )}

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
