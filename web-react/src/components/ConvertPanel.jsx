// Fix / Convert editor. Load or paste Markdown (*.md) or raw diagram text and:
//  - Format: convert a diagram block PlantUML <-> Mermaid
//  - Type:   convert one PlantUML diagram type to another
//  - Generate from text: generate diagrams from ```diagram / <!-- diagram -->
//    prompts (or the whole prose), expanding the doc in place
//  - Auto ✦: one-click "convert the whole .md to diagrams + code"
//  - State → Lean 4: export a state diagram as Lean 4 with checkable theorems
//    (done by the bridge, no model); warnings list properties that don't hold
// Deterministic where possible; the model handles generation/AI conversion.

import { useMemo, useRef, useState } from 'react';
import Editor from './Editor.jsx';
import Split from './Split.jsx';
import ConvertBar from './ConvertBar.jsx';
import { extractBlocks } from '../lib/mdBlocks.js';
import { convertBlock, detectPlantumlType, plantumlToMermaid } from '../lib/convert.js';
import { convertPlantumlType } from '../lib/convertType.js';
import { convert, generate } from '../lib/agentClient.js';
import { saveTextAs } from '../lib/fileAccess.js';
import { leanBlockProblem, leanFileName } from '../lib/leanExport.js';
import { findPrompts } from '../lib/docPrompts.js';
import { runDocGeneration } from '../lib/docGenerate.js';
import { autoConvertDoc } from '../lib/docAuto.js';

const SAMPLE = `# Design Notes

Generate-from-text prompts (run "Generate from text" mode):

\`\`\`diagram:sequence
User logs in, the app validates against the database, then returns a session token.
\`\`\`

<!-- diagram(component): a frontend editor and preview talking to a PlantUML server -->

An existing diagram to convert (Format / Type modes):

\`\`\`mermaid
sequenceDiagram
  participant U as User
  participant A as App
  U->>A: login(creds)
  A-->>U: token
\`\`\`
`;

export default function ConvertPanel({ onOpenInEditor }) {
  const [src, setSrc] = useState(SAMPLE);
  const [out, setOut] = useState('');
  const [leanName, setLeanName] = useState(null); // file name when the output is Lean
  const [warnings, setWarnings] = useState([]);   // Lean properties that don't hold
  const [mode, setMode] = useState('format'); // 'format' | 'type' | 'generate'
  const [targetFmt, setTargetFmt] = useState('plantuml');
  const [targetType, setTargetType] = useState('activity');
  const [genType, setGenType] = useState('auto');   // diagram-type hint for generate
  const [genFmt, setGenFmt] = useState('plantuml'); // generate output format
  const [blockIdx, setBlockIdx] = useState(0);
  const [status, setStatus] = useState({ text: 'Load a .md file or paste a diagram', kind: 'info' });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState([]); // [{ n, total, description, ok }]
  const fileRef = useRef(null);
  const abortRef = useRef(null);

  const blocks = useMemo(() => extractBlocks(src), [src]);
  const block = blocks[Math.min(blockIdx, Math.max(0, blocks.length - 1))];
  const srcFmt = block?.lang || 'unknown';
  const prompts = useMemo(() => findPrompts(src), [src]);

  const say = (text, kind = 'info') => setStatus({ text, kind });

  const onLoadFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setSrc(await file.text());
      setBlockIdx(0);
      say(`Loaded ${file.name}`, 'ok');
    } catch (err) {
      console.error('file read failed:', err);
      say(`Could not read file: ${err.message}`, 'error');
    } finally {
      e.target.value = '';
    }
  };

  // Any non-Lean result replaces a Lean one (and its warnings / Save .lean button).
  const showOut = (text) => { setOut(text); setLeanName(null); setWarnings([]); };

  const runLean = async () => {
    const problem = leanBlockProblem(block.code, srcFmt);
    if (problem) { say(problem, 'warn'); return; }
    setBusy(true);
    say('Converting the state diagram to Lean 4…', 'info');
    try {
      const t = await convert(block.code, 'lean4');
      if (!t.ok) { showOut(''); say(t.error || t.note || 'Lean export failed', 'error'); return; }
      setOut(t.diagram);
      setLeanName(leanFileName(block.code));
      setWarnings(t.warnings || []);
      say(t.note, (t.warnings || []).length ? 'warn' : 'ok');
    } catch (err) {
      console.error('Lean export failed:', err);
      showOut('');
      say(`Lean export error: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveLean = async () => {
    try {
      const saved = await saveTextAs(out, leanName, 'lean');
      if (!saved) { say('Save cancelled', 'warn'); return; }
      say(saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`, 'ok');
    } catch (err) {
      console.error('save .lean failed:', err);
      say(`Save failed: ${err.message}`, 'error');
    }
  };

  const runConvert = () => {
    if (!block) { say('No diagram block detected', 'warn'); return; }
    if (mode === 'lean') { runLean(); return; }
    try {
      if (mode === 'format') {
        showOut(convertBlock(block.code, srcFmt, targetFmt));
        say(`Converted ${srcFmt} → ${targetFmt}`, 'ok');
      } else {
        if (srcFmt !== 'plantuml') { say('Type conversion needs a PlantUML source', 'warn'); return; }
        const from = detectPlantumlType(block.code);
        const { code, exact } = convertPlantumlType(block.code, from, targetType);
        showOut(code);
        say(exact ? `Converted ${from} → ${targetType}` : `No exact ${from} → ${targetType} route — see TODO`, exact ? 'ok' : 'warn');
      }
    } catch (err) {
      console.error('convert failed:', err);
      say(`Convert error: ${err.message}`, 'error');
    }
  };

  const runAI = async () => {
    if (!block) { say('No diagram block detected', 'warn'); return; }
    const toType = mode === 'type' ? targetType : '';
    const description =
      `Convert the following ${srcFmt} diagram into a valid PlantUML ${toType} diagram. `
      + `Output only the diagram between @startuml and @enduml.\n\n${block.code}`;
    setBusy(true);
    say('Converting with AI via matrix-safe… (local models can be slow)', 'info');
    try {
      const t = await generate(description, toType || null);
      showOut(t.diagram || '');
      say(t.note || (t.ok ? 'Converted.' : 'Best effort.'), t.ok ? 'ok' : 'warn');
    } catch (err) {
      console.error('AI convert failed:', err);
      say(`AI error: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  // Generate from prompts (expand in place) or whole prose (one diagram).
  const runGenerate = async () => {
    const typeArg = genType === 'auto' ? null : genType;
    const toMermaid = genFmt === 'mermaid';
    if (prompts.length === 0 && !src.trim()) {
      say('Nothing to generate — paste a description or add ```diagram prompts', 'warn');
      return;
    }
    setBusy(true);
    setProgress([]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (prompts.length > 0) {
        say(`Generating ${prompts.length} diagram(s) via matrix-safe… (local models are slow)`, 'info');
        const { expanded, results } = await runDocGeneration(src, {
          generate, type: typeArg, toMermaid, signal: controller.signal,
          onProgress: (n, total, result) => {
            setProgress((prev) => [...prev, { n, total, description: result.description, ok: result.ok }]);
            say(`Generating ${n}/${total}…`, 'info');
          },
        });
        showOut(expanded || '');
        const ok = results.filter((r) => r.ok).length;
        const failed = results.length - ok;
        say(`Generated ${ok} of ${results.length}${failed ? ` (${failed} failed)` : ''}`, failed ? 'warn' : 'ok');
      } else {
        say('Generating from text via matrix-safe… (local models are slow)', 'info');
        const t = await generate(src.trim(), typeArg, controller.signal);
        let diagram = t.diagram || '';
        if (toMermaid && diagram) diagram = plantumlToMermaid(diagram);
        showOut(diagram);
        say(t.note || (t.ok ? 'Generated.' : 'Best effort.'), t.ok ? 'ok' : 'warn');
      }
    } catch (err) {
      if (err.name === 'AbortError') { say('Cancelled', 'warn'); }
      else { console.error('doc generate failed:', err); say(`Generate error: ${err.message}`, 'error'); }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };
  const cancelGenerate = () => abortRef.current?.abort();

  // One-click: convert the whole .md to diagrams + code in the target format.
  const runAuto = async () => {
    if (!src.trim()) { say('Load or paste a Markdown document first', 'warn'); return; }
    setBusy(true);
    setProgress([]);
    const controller = new AbortController();
    abortRef.current = controller;
    say(`Auto-converting markdown → ${genFmt}… (may call the model)`, 'info');
    try {
      const { kind, output, results } = await autoConvertDoc(src, {
        generate, target: genFmt, signal: controller.signal,
        onProgress: (n, total, r) => {
          setProgress((prev) => [...prev, { n, total, description: r.description, ok: r.ok }]);
          say(`Auto ${n}/${total}…`, 'info');
        },
      });
      showOut(output || '');
      const ok = results.filter((r) => r.ok).length;
      const total = results.length || 1;
      say(`Auto (${kind}): ${ok}/${total} → ${genFmt}`, ok === total ? 'ok' : 'warn');
    } catch (err) {
      if (err.name === 'AbortError') { say('Cancelled', 'warn'); }
      else { console.error('auto-convert failed:', err); say(`Auto error: ${err.message}`, 'error'); }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const aiDisabled = busy || (targetFmt === 'mermaid' && mode === 'format');

  return (
    <div className="convert">
      <ConvertBar
        fileRef={fileRef} onLoadFile={onLoadFile} runAuto={runAuto} busy={busy} genFmt={genFmt}
        setGenFmt={setGenFmt} cancelGenerate={cancelGenerate} mode={mode} setMode={setMode}
        prompts={prompts} src={src} blocks={blocks} blockIdx={blockIdx} setBlockIdx={setBlockIdx}
        srcFmt={srcFmt} targetFmt={targetFmt} setTargetFmt={setTargetFmt} targetType={targetType}
        setTargetType={setTargetType} genType={genType} setGenType={setGenType}
        runGenerate={runGenerate} runConvert={runConvert} runAI={runAI} aiDisabled={aiDisabled} />

      {leanName !== null && warnings.length > 0 && (
        <div className="convert-progress lean-warnings">
          {warnings.map((w, i) => <div key={i} className="agent-log-row warn">⚠ {w}</div>)}
        </div>
      )}

      {mode === 'generate' && progress.length > 0 && (
        <div className="convert-progress">
          {progress.map((p, i) => (
            <div key={i} className={`agent-log-row ${p.ok ? 'ok' : 'warn'}`}>
              {p.n}/{p.total} {p.ok ? '✅' : '❌'} {p.description.slice(0, 90)}
            </div>
          ))}
        </div>
      )}

      <div className="convert-cols">
        <Split storageKey="plantuml-editor.convert-split">
          <div className="convert-col">
            <div className="convert-col-head">
              Source (Markdown / diagram)
              <span className="spacer" />
              <button type="button" className="link" disabled={!src}
                onClick={() => { setSrc(''); setBlockIdx(0); say('Cleared source', 'info'); }}>Clear</button>
            </div>
            <div className="convert-edit"><Editor value={src} onChange={setSrc} /></div>
          </div>
          <div className="convert-col">
            <div className="convert-col-head">
              {leanName !== null ? 'Output (Lean 4)' : 'Output'}
              <span className="spacer" />
              <button type="button" className="link" disabled={!out} onClick={() => navigator.clipboard?.writeText(out)}>Copy</button>
              {leanName !== null ? (
                <button type="button" className="link" disabled={!out} onClick={saveLean}>Save .lean</button>
              ) : (
                <button type="button" className="link" disabled={!out} onClick={() => onOpenInEditor(out)}>Open in editor →</button>
              )}
            </div>
            <div className="convert-edit"><Editor value={out} onChange={setOut} /></div>
          </div>
        </Split>
      </div>

      <footer className="statusbar" data-kind={status.kind}>{status.text}</footer>
    </div>
  );
}
