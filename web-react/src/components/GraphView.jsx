// Graph editor view: imports the editor diagram into an interactive node/edge
// canvas (drag, connect, inline rename + edge labels, delete). Applies the edited
// structure back to the editor (PlantUML/Mermaid), exports the arranged canvas as
// PNG/SVG, and opens/saves the layout-capable .graph.json (structure + positions).

import { useCallback, useRef, useState } from 'react';
import { useTheme } from '../hooks/useTheme.js';
import GraphCanvas from './GraphCanvas.jsx';
import { serializeGraph } from '../lib/compute/graphSerialize.js';
import { autoLayout } from '../lib/compute/graphLayout.js';
import { addNode, uid } from '../lib/compute/graphModel.js';
import { openJsonFile, saveJsonFile } from '../lib/data/jsonFile.js';
import useEditorDrawing from '../hooks/useEditorDrawing.js';
import DrawingNote from './DrawingNote.jsx';
import { applyWarning } from '../lib/compute/follow.js';

const LS_KEY = 'plantuml-editor.graph';
// Types Graph reads but writes back as something simpler.
const APPROX = new Set(['sequence', 'mindmap', 'activity', 'wbs', 'json', 'yaml', 'state', 'class', 'er']);
const dirFor = (type) => (['mindmap', 'wbs', 'sequence', 'json', 'yaml'].includes(type) ? 'LR' : 'TB');
const layout = (parsed) => autoLayout(parsed, dirFor(parsed.type));

export default function GraphView({ text, onApply, setStatus, forceImport, onConsumed }) {
  const theme = useTheme();
  const [model, setModel] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [target, setTarget] = useState('plantuml');
  const exportRef = useRef(null);
  const handleRef = useRef(null); // FS handle for re-saving .graph.json

  const reset = useCallback((m) => { setModel(m); setResetKey((k) => k + 1); }, []);

  const drawing = useEditorDrawing({
    key: LS_KEY, text, model, show: reset, layout, setStatus, force: forceImport, onForced: onConsumed,
  });

  const relayout = () => { if (model) reset(autoLayout(model, dirFor(model.type))); };
  const onAddNode = () => { if (model) reset(addNode(model, 'New', { id: uid('n'), x: 60, y: 60 })); };
  const applyToEditor = () => {
    if (!model) return;
    const lossy = applyWarning(model);
    if (lossy && !window.confirm(`${lossy}. Replace the Editor text?`)) {
      setStatus?.('Not applied: the Editor is unchanged', 'warn');
      return;
    }
    const source = serializeGraph(model, target);
    onApply?.(source);
    drawing.applied(source);
    setStatus?.(`Applied ${model.type} → ${target} to editor`, 'ok');
  };
  const exportImage = (kind) => {
    const fn = exportRef.current?.[kind === 'png' ? 'toPng' : 'toSvg'];
    if (fn) { fn(); setStatus?.(`Exported ${kind.toUpperCase()}`, 'ok'); }
  };

  const downloadSource = (kind) => {
    if (!model) return;
    const blob = new Blob([serializeGraph(model, kind)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `diagram.${kind === 'mermaid' ? 'mmd' : 'puml'}`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };

  const openGraph = async () => {
    try {
      const r = await openJsonFile();
      if (!r) return;
      handleRef.current = r.handle;
      reset(r.obj);
      setStatus?.(`Opened ${r.name} (${r.obj.nodes.length} nodes)`, 'ok');
    } catch (err) { console.error('open .graph.json failed:', err); setStatus?.(`Open failed: ${err.message}`, 'error'); }
  };
  const saveGraph = async () => {
    if (!model) return;
    try {
      const r = await saveJsonFile('diagram.graph.json', model, handleRef.current);
      if (!r) return;
      handleRef.current = r.handle;
      setStatus?.(`Saved ${r.name}`, 'ok');
    } catch (err) { console.error('save .graph.json failed:', err); setStatus?.(`Save failed: ${err.message}`, 'error'); }
  };

  return (
    <div className="graphview">
      <div className="convert-bar">
        <button type="button" onClick={drawing.importFromEditor}>↻ Import from editor</button>
        <button type="button" onClick={onAddNode} disabled={!model}>+ Node</button>
        <button type="button" onClick={relayout} disabled={!model}>Auto-layout</button>
        <span className="badge ok">{model ? `${model.nodes.length} nodes · ${model.edges.length} edges` : '—'}</span>
        {model && APPROX.has(model.type) && <span className="badge warn" title="Apply to editor writes this type back as plain boxes and arrows">approx</span>}
        <span className="spacer" />
        <span className="hint">drag · connect via handles · dbl-click to rename/label · ⌫ delete</span>
        <button type="button" onClick={() => exportImage('png')} disabled={!model}>Export PNG</button>
        <button type="button" onClick={() => exportImage('svg')} disabled={!model}>Export SVG</button>
        <button type="button" onClick={openGraph}>Open .json</button>
        <button type="button" onClick={saveGraph} disabled={!model}>Save .json</button>
        <label>
          as
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="plantuml">PlantUML</option>
            <option value="mermaid">Mermaid</option>
          </select>
        </label>
        <button type="button" onClick={() => downloadSource(target)} disabled={!model} title="Download diagram source">↓src</button>
        <button type="button" className="auto-btn" onClick={applyToEditor} disabled={!model}>Apply to editor →</button>
      </div>
      <DrawingNote drawing={drawing} lossy={applyWarning(model)} />
      <div className="graph-host">
        {model
          ? <GraphCanvas colorMode={theme} model={model} resetKey={resetKey} onModel={setModel} exportRef={exportRef} />
          : <div className="preview-empty">Import a diagram to start editing</div>}
      </div>
    </div>
  );
}
