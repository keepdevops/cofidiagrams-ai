// Top-level app: owns diagram text, server config, and the agent endpoint.
// Persists everything to localStorage and orchestrates editor ↔ preview ↔ swarm.

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Toolbar from './components/Toolbar.jsx';
import Editor from './components/Editor.jsx';
import Preview from './components/Preview.jsx';
import SwarmLog from './components/SwarmLog.jsx';
import ConvertPanel from './components/ConvertPanel.jsx';
import Split from './components/Split.jsx';
import EditorBar from './components/EditorBar.jsx';
import ImageView from './components/ImageView.jsx';
import HtmlView from './components/HtmlView.jsx';
import { getOrientation, setOrientation } from './lib/compute/orientation.js';
import { isLean } from './lib/compute/leanDiagram.js';
import LeanPreview from './components/LeanPreview.jsx';
import { detectFormat, looksLikeProse, docToDescription } from './lib/compute/mdBlocks.js';
import useFileActions from './hooks/useFileActions.js';
import useCodeRequest from './hooks/useCodeRequest.js';

// mermaid is ~1.7 MB; load it only when a Mermaid diagram is actually previewed.
const MermaidView = lazy(() => import('./components/MermaidView.jsx'));
// React Flow + dagre are heavy; load the Graph editor only when its tab is opened.
const GraphView = lazy(() => import('./components/GraphView.jsx'));
// CodeMirror language packs load with the Code tab.
const CodeView = lazy(() => import('./components/CodeView.jsx'));
// The visual Designer (React Flow + palette/inspector) loads with its tab.
const DesignerView = lazy(() => import('./components/DesignerView.jsx'));
// matrix-safe's own UI, framed; mounted on first visit, then kept alive.
const MatrixView = lazy(() => import('./components/MatrixView.jsx'));
import { useAgent } from './hooks/useAgent.js';
import { agentBase, setAgentBase, model as savedModel, setModel } from './lib/data/agentClient.js';
import { DEFAULT_DIAGRAM } from './lib/data/examples.js';
import { EXAMPLES } from './lib/data/examples.js';

const KEYS = {
  text: 'plantuml-editor.text',
  server: 'plantuml-editor.server',
};
// Same-origin by default so an air-gapped nginx can proxy /plantuml -> the render
// service (no external host reachable). Override at build time with VITE_PLANTUML_SERVER.
const DEFAULT_SERVER = import.meta.env.VITE_PLANTUML_SERVER || '/plantuml';

export default function App() {
  const [text, setText] = useState(() => localStorage.getItem(KEYS.text) || DEFAULT_DIAGRAM);
  const [server, setServer] = useState(() => localStorage.getItem(KEYS.server) || DEFAULT_SERVER);
  const [agentUrl, setAgentUrl] = useState(() => agentBase());
  const [chosenModel, setChosenModel] = useState(() => savedModel());
  const [status, setStatusState] = useState({ text: 'Ready', kind: 'info' });
  const [swarmInfo, setSwarmInfo] = useState(undefined); // undefined=checking, null=offline
  const [logOpen, setLogOpen] = useState(false);
  const [view, setView] = useState('editor'); // 'editor' | 'convert' | 'graph' | 'designer' | 'code' | 'matrix'
  const [matrixOpened, setMatrixOpened] = useState(false);
  useEffect(() => { if (view === 'matrix') setMatrixOpened(true); }, [view]);
  const [codeOpened, setCodeOpened] = useState(false);
  useEffect(() => { if (view === 'code') setCodeOpened(true); }, [view]);
  const [pendingGraphImport, setPendingGraphImport] = useState(false);

  // File document state.
  const [importedImage, setImportedImage] = useState(null); // { url, mime } | null
  const imgUrlRef = useRef(null);
  const shownRef = useRef(false); // an opened image or page is covering the preview

  const setStatus = useCallback((t, kind = 'info') => setStatusState({ text: t, kind }), []);

  // Track the imported-image object URL so we can revoke the previous one and
  // avoid leaks. Pass null to clear (and return to source-rendered preview).
  const showImage = useCallback((image) => {
    if (imgUrlRef.current) URL.revokeObjectURL(imgUrlRef.current);
    imgUrlRef.current = image?.url || null;
    shownRef.current = !!image;
    setImportedImage(image);
  }, []);
  useEffect(() => () => { if (imgUrlRef.current) URL.revokeObjectURL(imgUrlRef.current); }, []);

  // Editing the diagram returns to the rendered preview (drops the image or page).
  const onEditText = useCallback((t) => {
    setText(t);
    // '' is the editor echoing the clear that Open does, not typing.
    if (t && shownRef.current) showImage(null);
  }, [showImage]);

  // Persist on change.
  useEffect(() => { localStorage.setItem(KEYS.text, text); }, [text]);
  useEffect(() => { localStorage.setItem(KEYS.server, server.replace(/\/+$/, '') || DEFAULT_SERVER); }, [server]);

  const agent = useAgent({ applyDiagram: onEditText, setStatus });

  // Probe the agent bridge on mount and whenever its base changes.
  useEffect(() => {
    setSwarmInfo(undefined);
    let alive = true;
    agent.checkHealth().then((info) => { if (alive) setSwarmInfo(info); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentUrl]);

  const onAgentBase = useCallback((url) => {
    setAgentUrl(url);
    setAgentBase(url);
  }, []);

  const onModel = useCallback((id) => {
    setChosenModel(id);
    setModel(id);
  }, []);

  const onExample = useCallback((name) => {
    if (name && EXAMPLES[name]) onEditText(EXAMPLES[name]);
  }, [onEditText]);

  // Clear the pasted code/text in the editor. Confirm first so content isn't
  // lost by accident; clearing the text also drops any imported image preview.
  // (No success status here: the Preview re-renders empty text and immediately
  // sets its own "Empty diagram" status, so any message set here is unseen.)
  const onClearEditor = useCallback(() => {
    if (!text.trim()) { setStatus('Editor already empty', 'info'); return; }
    if (!window.confirm('Clear the editor content?')) return;
    onEditText('');
  }, [text, onEditText, setStatus]);

  const serverBase = (server.replace(/\/+$/, '')) || DEFAULT_SERVER;

  const {
    fileName, fileFormat, setFileFormat, fileBusy, dirty, resetDoc, onFileOpen, onOpenPage, onDrawNavigation, onFileSave, onFileSaveAs,
    onFilePrint,
  } = useFileActions({ text, setText, savedInitial: localStorage.getItem(KEYS.text) || DEFAULT_DIAGRAM,
    serverBase, showImage, setStatus });

  // Editor "Lean ✦": hand the diagram to Fix / Convert, which converts it (state)
  // or drafts a state diagram first (flowchart). Taken once, then cleared.
  const [leanRequest, setLeanRequest] = useState(null);
  const onLean = useCallback(() => {
    if (!text.trim()) { setStatus('Nothing to turn into Lean', 'warn'); return; }
    setLeanRequest({ text });
    setView('convert');
  }, [text, setStatus]);

  const toCode = useCodeRequest({ text, setStatus, setView });

  const onFix = useCallback(() => {
    if (!text.trim()) { setStatus('Nothing to fix', 'warn'); return; }
    setLogOpen(true);
    // A markdown/prose document can't be repaired into a diagram by the Fix loop
    // (it would just error on invalid syntax) — generate a diagram from the doc's
    // cleaned prose instead.
    if (looksLikeProse(text)) agent.convertDoc(docToDescription(text));
    else agent.fix(text);
  }, [text, agent, setStatus]);

  // Layout: rewrite the diagram's direction (saved with it), or say why it has none.
  const orientation = getOrientation(text);
  const onOrient = useCallback((dir) => {
    try {
      onEditText(setOrientation(text, dir));
      setStatus(dir === 'horizontal' ? 'Layout: horizontal (left to right)' : 'Layout: vertical (top to bottom)', 'ok');
    } catch (err) {
      console.warn('layout change refused:', err.message);
      setStatus(`Can't change the layout: ${err.message}`, 'warn');
    }
  }, [text, onEditText, setStatus]);

  const onGenerate = useCallback(() => {
    const description = window.prompt('Describe the diagram to generate:');
    if (description === null) return;
    if (!description.trim()) { setStatus('Empty description', 'warn'); return; }
    setLogOpen(true);
    agent.generate(description, null);
  }, [agent, setStatus]);

  return (
    <div className="app">
      <Toolbar
        view={view}
        onView={setView}
        swarmInfo={swarmInfo}
        settings={{ agentBaseValue: agentUrl, onAgentBase, server, onServer: setServer, model: chosenModel, onModel }}
        file={{
          name: fileName,
          dirty,
          format: fileFormat,
          busy: fileBusy,
          onFormat: setFileFormat,
          onNew: resetDoc,
          onOpen: onFileOpen,
          onOpenPage,
          onSave: onFileSave,
          onSaveAs: onFileSaveAs,
          onPrint: onFilePrint,
          onClose: resetDoc,
        }}
      />

      {/* Fix / Convert stays mounted (hidden when not shown), so its source, Lean
          output, check and fix results survive a trip to another tab. */}
      <div style={{ display: view === 'convert' ? 'contents' : 'none' }}>
        <ConvertPanel
          onOpenInEditor={(t) => { onEditText(t); setView('editor'); setStatus('Loaded converted diagram', 'ok'); }}
          server={serverBase} leanRequest={leanRequest} onLeanTaken={() => setLeanRequest(null)}
        />
      </div>
      {matrixOpened && (
        <div style={{ display: view === 'matrix' ? 'contents' : 'none' }}>
          <Suspense fallback={<div className="preview-empty">Loading matrix-safe…</div>}>
            <MatrixView />
          </Suspense>
        </div>
      )}
      {/* Code stays mounted once visited, so generated code isn't lost by switching tabs. */}
      {codeOpened && (
        <div style={{ display: view === 'code' ? 'contents' : 'none' }}>
          <Suspense fallback={<div className="preview-empty">Loading code view…</div>}>
            <CodeView
              diagram={text} visible={view === 'code'} request={toCode.request} onRequestTaken={toCode.taken}
              onOpenInEditor={(t) => { onEditText(t); setView('editor'); setStatus('Loaded generated diagram', 'ok'); }}
              onOpenInGraph={(t) => { onEditText(t); setPendingGraphImport(true); setView('graph'); }}
            />
          </Suspense>
        </div>
      )}
      {view === 'graph' ? (
        <Suspense fallback={<div className="preview-empty" style={{ padding: 24 }}>Loading graph editor…</div>}>
          <GraphView
            text={text}
            forceImport={pendingGraphImport}
            onConsumed={() => setPendingGraphImport(false)}
            onApply={(t) => { onEditText(t); setStatus('Applied graph to editor', 'ok'); }}
            setStatus={setStatus}
          />
        </Suspense>
      ) : view === 'designer' ? (
        <Suspense fallback={<div className="preview-empty" style={{ padding: 24 }}>Loading designer…</div>}>
          <DesignerView
            text={text}
            onApply={(t) => { onEditText(t); setStatus('Applied design to editor', 'ok'); }}
            setStatus={setStatus}
          />
        </Suspense>
      ) : view === 'convert' || view === 'matrix' || view === 'code' ? null : (
        <>
          <EditorBar
            onExample={onExample}
            onClear={onClearEditor}
            onFix={onFix}
            onGenerate={onGenerate}
            onLean={onLean}
            onToCode={toCode.onToCode}
            onSaveHtml={() => onFileSaveAs('html')}
            saving={fileBusy}
            running={agent.running}
            orientation={orientation}
            onOrient={onOrient}
          />

          <SwarmLog
            open={logOpen}
            title={agent.title}
            log={agent.log}
            running={agent.running}
            onClose={() => setLogOpen(false)}
            onCancel={agent.cancel}
          />

          <main className="workspace">
            <Split storageKey="plantuml-editor.split">
              <div className="editor-pane">
                <Editor value={text} onChange={onEditText} />
              </div>
              {importedImage?.html ? (
                <HtmlView page={importedImage} busy={fileBusy} onDrawNavigation={onDrawNavigation} />
              ) : importedImage ? (
                <ImageView image={importedImage} name={fileName} />
              ) : detectFormat(text) === 'mermaid' ? (
                <Suspense fallback={<section className="preview-pane"><div className="preview-empty">Loading Mermaid…</div></section>}>
                  <MermaidView text={text} onStatus={setStatus} />
                </Suspense>
              ) : isLean(text) ? (
                <LeanPreview text={text} server={serverBase} onStatus={setStatus} />
              ) : (
                <Preview
                  text={text}
                  server={serverBase}
                  onStatus={setStatus}
                />
              )}
            </Split>
          </main>

          <footer className="statusbar editor-status" data-kind={status.kind}>{status.text}</footer>
        </>
      )}
    </div>
  );
}
