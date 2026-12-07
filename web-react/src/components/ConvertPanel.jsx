// Fix / Convert editor. Load or paste Markdown (*.md) or raw diagram text and:
//  - Format: convert a diagram block PlantUML <-> Mermaid
//  - Type:   convert one PlantUML diagram type to another
//  - Generate from text: generate diagrams from ```diagram / <!-- diagram -->
//    prompts (or the whole prose), expanding the doc in place
//  - Auto ✦: one-click "convert the whole .md to diagrams + code"
//  - State → Lean 4: export a state diagram as Lean 4 with checkable theorems
//    (done by the bridge, no model); warnings list properties that don't hold;
//    Check with Lean compiles it via the lean service and shows ✅/❌ per theorem
//  - Activity → State (AI): flowchart -> state diagram (model) -> Lean, one click;
//    the Editor's Lean ✦ button starts here with the editor's diagram
// Deterministic where possible; the model handles generation/AI conversion.

import { useEffect, useMemo, useRef, useState } from 'react';
import Editor from './Editor.jsx';
import Split from './Split.jsx';
import ConvertBar from './ConvertBar.jsx';
import { extractBlocks } from '../lib/compute/mdBlocks.js';
import { convertBlock, detectPlantumlType, plantumlToMermaid } from '../lib/compute/convert.js';
import { convertPlantumlType } from '../lib/compute/convertType.js';
import { generate } from '../lib/data/agentClient.js';
import useLeanExport from '../hooks/useLeanExport.js';
import LeanResults from './LeanResults.jsx';
import LeanOutputHead from './LeanOutputHead.jsx';
import LeanStatechart from './LeanStatechart.jsx';
import useLeanFix from '../hooks/useLeanFix.js';
import { lean4 } from '../lib/ui/leanLang.js';
import useLeanFlow from '../hooks/useLeanFlow.js';
import useStateDraft from '../hooks/useStateDraft.js';
import { findPrompts } from '../lib/compute/docPrompts.js';
import { runDocGeneration } from '../lib/compute/docGenerate.js';
import { autoConvertDoc } from '../lib/compute/docAuto.js';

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

export default function ConvertPanel({ onOpenInEditor, server, leanRequest = null, onLeanTaken = () => {} }) {
  const [src, setSrc] = useState(SAMPLE);
  const [out, setOut] = useState('');
  const [mode, setMode] = useState('format'); // 'format' | 'type' | 'generate' | 'state' | 'lean'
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

  // Lean mode state/actions; any non-Lean result clears them (and Save / Check).
  const lean = useLeanExport({ setOut, setBusy, say });
  const draft = useStateDraft({ setOut, setBusy, say });
  const fix = useLeanFix({ setOut, setBusy, say, checkNow: lean.checkNow });
  const leanLang = useMemo(() => lean4(), []);
  const showOut = (text) => { setOut(text); lean.reset(); draft.reset(); fix.reset(); };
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

  // Source-editing Lean flows (draft + export, fixes, hand-over from the Editor).
  const flow = useLeanFlow({ src, setSrc, block, blockIdx, setBlockIdx, setMode, lean, draft, say });
  const { applyFix } = flow;

  // The Editor's "Lean ✦" button: take its diagram once, on arrival (the ref keeps
  // StrictMode's second effect run from starting a second model call).
  const takenRef = useRef(null);
  useEffect(() => {
    if (!leanRequest || takenRef.current === leanRequest) return;
    takenRef.current = leanRequest;
    onLeanTaken();
    flow.startFrom(leanRequest.text);
  }, [leanRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  const runConvert = () => {
    fix.reset();
    if (!block) { say('No diagram block detected', 'warn'); return; }
    if (mode === 'lean') { draft.reset(); flow.toLean(); return; }
    if (mode === 'state') { lean.reset(); flow.draftAndExport(); return; }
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
    say('Converting with AI with the local model… (local models can be slow)', 'info');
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
        say(`Generating ${prompts.length} diagram(s) with the local model… (local models are slow)`, 'info');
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
        say('Generating from text with the local model… (local models are slow)', 'info');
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

      {draft.isState && <LeanResults warnings={draft.notes} />}
      {lean.isLean && <LeanResults warnings={lean.warnings} fixes={lean.fixes} check={lean.check} text={out}
        busy={busy} onApplyFix={applyFix} />}
      {fix.log.length > 0 && <LeanResults warnings={fix.log} />}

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
              {lean.isLean ? 'Output (Lean 4)' : 'Output'}
              <span className="spacer" />
              <button type="button" className="link" disabled={!out} onClick={() => navigator.clipboard?.writeText(out)}>Copy</button>
              {lean.isLean ? <LeanOutputHead out={out} busy={busy} lean={lean} fix={fix} onOpenLean={openLean} /> : (
                <>
                  <LeanOutputHead busy={busy} onOpenLean={openLean} openOnly />
                  <button type="button" className="link" disabled={!out} onClick={() => onOpenInEditor(out)}>Open in editor →</button>
                </>
              )}
            </div>
            <div className="convert-edit">
              <Editor key={lean.isLean ? 'lean' : 'diagram'} value={out} onChange={setOut} language={lean.isLean ? leanLang : null} />
            </div>
            {lean.isLean && out && <LeanStatechart lean={out} server={server} />}
          </div>
        </Split>
      </div>

      <footer className="statusbar" data-kind={status.kind}>{status.text}</footer>
    </div>
  );
}
