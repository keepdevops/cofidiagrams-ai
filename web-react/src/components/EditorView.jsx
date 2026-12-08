// The Editor tab: its action bar, the model log, the diagram text beside its
// preview, and the status line. App owns the state; this only lays it out.

import { lazy, Suspense } from 'react';
import CodeDock from './CodeDock.jsx';
import Editor from './Editor.jsx';
import EditorBar from './EditorBar.jsx';
import HtmlView from './HtmlView.jsx';
import ImageView from './ImageView.jsx';
import LeanPreview from './LeanPreview.jsx';
import Preview from './Preview.jsx';
import Split from './Split.jsx';
import SwarmLog from './SwarmLog.jsx';
import { isLean } from '../lib/compute/leanDiagram.js';
import { detectFormat } from '../lib/compute/mdBlocks.js';

// CodeMirror's language packs load only when generated code is viewed.
const CodeViewPane = lazy(() => import('./CodeViewPane.jsx'));
// mermaid is ~1.7 MB; load it only when a Mermaid diagram is actually previewed.
const MermaidView = lazy(() => import('./MermaidView.jsx'));

export default function EditorView({
  bar, log, dock, text, onEditText, serverBase, fileName, fileBusy, importedImage, onDrawNavigation, status, setStatus,
}) {
  let preview;
  if (dock.block && dock.code.viewing && dock.code.reply) {
    preview = (
      <Suspense fallback={<section className="preview-pane"><div className="preview-empty">Loading the code…</div></section>}>
        <CodeViewPane reply={dock.code.reply} onBack={() => dock.code.setViewing(false)} />
      </Suspense>
    );
  } else if (importedImage?.html) {
    preview = <HtmlView page={importedImage} busy={fileBusy} onDrawNavigation={onDrawNavigation} />;
  } else if (importedImage) {
    preview = <ImageView image={importedImage} name={fileName} />;
  } else if (detectFormat(text) === 'mermaid') {
    preview = (
      <Suspense fallback={<section className="preview-pane"><div className="preview-empty">Loading Mermaid…</div></section>}>
        <MermaidView text={text} onStatus={setStatus} />
      </Suspense>
    );
  } else if (isLean(text)) {
    preview = <LeanPreview text={text} server={serverBase} onStatus={setStatus} />;
  } else {
    preview = <Preview text={text} server={serverBase} onStatus={setStatus} />;
  }
  return (
    <>
      <EditorBar {...bar} />
      <SwarmLog {...log} />
      <main className="workspace">
        <Split storageKey="plantuml-editor.split">
          <div className="editor-pane">
            <Editor value={text} onChange={onEditText} />
          </div>
          {preview}
        </Split>
      </main>
      <CodeDock dock={dock} />
      <footer className="statusbar editor-status" data-kind={status.kind}>{status.text}</footer>
    </>
  );
}
