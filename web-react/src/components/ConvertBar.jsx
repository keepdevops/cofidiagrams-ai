// Controls row of the Fix / Convert panel: Load, Save, the source format, Auto, then
// at the right the mode, its target and the primary run button. Stateless: ConvertPanel owns all state and
// handlers and passes them in.

import { PUML_TYPES } from '../lib/compute/convertType.js';

export default function ConvertBar({
  fileRef, onLoadFile, onSave, runAuto, busy, genFmt, setGenFmt, cancelGenerate, mode, setMode, prompts, src, blocks, blockIdx, setBlockIdx, srcFmt, targetFmt, setTargetFmt, targetType, setTargetType, genType, setGenType, runGenerate, runConvert, runAI, aiDisabled,
}) {
  return (
  <div className="convert-bar">
    <button type="button" title="Load a Markdown or diagram file; an SVG or web page is read back into source" onClick={() => fileRef.current?.click()}>Load</button>
    <input ref={fileRef} type="file" accept=".md,.markdown,.txt,.puml,.mmd,.svg,.html,.htm" hidden onChange={onLoadFile} />
    <button type="button" title="Save the source" onClick={onSave} disabled={!src}>Save</button>
    <span className="convert-sep" />

    {mode !== 'generate' && (
      <>
        <label>
          Source format
          <span className={`badge ${srcFmt === 'unknown' ? 'err' : 'ok'}`}>{srcFmt}</span>
        </label>
        {blocks.length > 1 && (
          <label>
            Block
            <select value={blockIdx} onChange={(e) => setBlockIdx(Number(e.target.value))}>
              {blocks.map((b, i) => <option key={i} value={i}>#{i + 1} · {b.lang}</option>)}
            </select>
          </label>
        )}
      </>
    )}

    <button type="button" className="auto-btn" onClick={runAuto} disabled={busy}
      title="Auto-convert the whole .md to diagrams + code">Auto ✦</button>
    <label>
      as
      <select value={genFmt} onChange={(e) => setGenFmt(e.target.value)} title="Output format for Auto / Generate">
        <option value="plantuml">PlantUML</option>
        <option value="mermaid">Mermaid</option>
      </select>
    </label>
    {busy && <button type="button" onClick={cancelGenerate}>Stop</button>}

    <span className="spacer" />

    {mode === 'generate' && (
      <span className={`badge ${prompts.length || src.trim() ? 'ok' : 'err'}`}>
        {prompts.length ? `prompts: ${prompts.length}` : 'whole text'}
      </span>
    )}

    <label>
      Mode
      <select value={mode} onChange={(e) => setMode(e.target.value)}>
        <option value="format">Format (PlantUML ↔ Mermaid)</option>
        <option value="type">PlantUML type → type</option>
        <option value="generate">Generate from text</option>
        <option value="state">Activity → State (AI)</option>
        <option value="lean">Diagram → Lean 4 + statechart</option>
      </select>
    </label>

    {mode === 'format' && (
      <label>
        To
        <select value={targetFmt} onChange={(e) => setTargetFmt(e.target.value)}>
          <option value="plantuml">PlantUML</option>
          <option value="mermaid">Mermaid</option>
        </select>
      </label>
    )}
    {mode === 'type' && (
      <label>
        As type
        <select value={targetType} onChange={(e) => setTargetType(e.target.value)}>
          {PUML_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    )}
    {mode === 'generate' && (
      <label>
        Type
        <select value={genType} onChange={(e) => setGenType(e.target.value)}>
          <option value="auto">auto</option>
          {PUML_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    )}

    {mode === 'generate' ? (
      <button type="button" className="primary" onClick={runGenerate} disabled={busy || (prompts.length === 0 && !src.trim())}
        title="Generate diagram(s) from the prompts in the document, or from the whole text if none">
        {prompts.length ? `Generate diagrams (${prompts.length}) ✦` : 'Generate from text ✦'}
      </button>
    ) : mode === 'state' ? (
      <button type="button" className="primary" onClick={runConvert} disabled={busy}
        title="Ask the model to redraw a flowchart as a state diagram (added to Source) and convert it to Lean; review it before trusting proofs">
        Draft state + Lean ✦
      </button>
    ) : mode === 'lean' ? (
      <button type="button" className="primary" onClick={runConvert} disabled={busy}
        title="State diagrams translate to Lean 4 with checkable theorems (no model); flowcharts get a state diagram drafted by the model first. The statechart is drawn under the Lean.">
        Convert to Lean
      </button>
    ) : (
      <>
        <button type="button" onClick={runAI} disabled={aiDisabled} title="Use the local model (PlantUML output only)">
          Convert with AI ✦
        </button>
        <button type="button" className="primary" onClick={runConvert} disabled={busy}>Convert</button>
      </>
    )}
  </div>
  );
}
