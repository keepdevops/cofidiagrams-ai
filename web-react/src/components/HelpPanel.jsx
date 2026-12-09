// Help popover body: a quick reference for the views, the per-view actions,
// and the keyboard shortcuts. Pairs with the Settings popover in the top bar.
// Static content only — no props — so it stays cheap to render.

const VIEWS = [
  ['Editor', 'Write PlantUML (or Mermaid) with live preview. Paste code, pick an Example, or Clear to start over.'],
  ['Fix / Convert', 'Load/paste a .md or diagram and convert PlantUML ↔ Mermaid, change diagram type, or generate diagrams from prose. Auto ✦ converts a whole doc.'],
  ['Graph', 'Edit the diagram as a node/edge graph and apply changes back to the editor.'],
  ['Designer', 'Visual canvas: drop shapes, group into containers, and apply the design to the editor.'],
  ['Code', 'Diagram → code takes the Editor’s diagram: state diagrams (and Lean state machines) give checked code, class diagrams give skeletons, anything else gets an unchecked model draft. Pick Python, C++, Rust, Go, Bash, Lean 4, or All languages to see them side by side. Code → diagram draws another view of the Editor’s diagram (from a state or component diagram, everything but class, ER and use case is computed from your boxes and arrows; those three, and other sources, are model drafts whose names and arrows are checked and listed) or draws pasted source code.'],
];

const ACTIONS = [
  ['Fix ✦', 'Repair the current diagram with a local model.'],
  ['Generate ✦', 'Generate a diagram from a text description.'],
  ['Clear', 'Empty the editor (confirms first) or the Convert source.'],
  ['Convert', 'Deterministic format/type conversion — no model needed.'],
  ['Activity → State (AI)', 'The model redraws a flowchart as a state diagram the Lean export accepts. It is added after the flowchart and converted to Lean in one click; review it (the notes list what to check).'],
  ['Fix with AI ✦ (Lean)', 'Lean output is editable. Open .lean loads a file; Check with Lean checks it; Fix with AI ✦ lets the model fix Lean\'s errors until every theorem is proved. Statements can\'t change and sorry/axiom are refused; a failed fix leaves your file as it was.'],
  ['Mermaid → Lean', 'A Mermaid stateDiagram-v2 converts like a PlantUML state diagram; a Mermaid flowchart is drafted into a Mermaid state diagram first.'],
  ['Lean ✦', 'In the Editor: open the current diagram as Lean code (a flowchart is drafted into a state diagram first). File ▸ Save As ▸ Lean saves a state diagram as .lean without changing the document.'],
  ['State → Lean 4', 'Turn a state diagram into Lean 4 with theorems (reachable, no dead ends, recovers to the \' lean-goal: state). Add your own with comments like \' property: from Broadcasting never Off (also: never S, from A can reach S, can always reach S, A on E goes to S, A ignores E). Properties that fail show a counterexample and suggested fixes: Apply edits the source and re-checks. Save .lean, or Check with Lean for ✓/✕ per theorem (needs the lean service).'],
  ['View ↗', 'Open the rendered SVG in a new browser tab (preview pane).'],
  ['Open web page…', 'File ▾: pick a folder to see its index.html with its CSS and images. Scripts do not run and nothing is fetched from outside.'],
  ['Read back a picture', 'File ▸ Open (or Load in Fix / Convert) on an SVG or a saved .html page gets the diagram source back: PlantUML drawings and picture links exactly, Mermaid state and flowchart drawings rebuilt (check them).'],
  ['Save HTML', 'Also File ▸ Save As ▸ Web page. One .html file with the drawing (PlantUML, Mermaid or Lean) and its source. Open reads it back.'],
  ['Save As ▸ Website', 'A state diagram becomes a clickable site in a .zip: one page per state (the start is index.html), one link per arrow, no scripts.'],
  ['Navigation → diagram', 'On an opened web page: draw which page of the folder links to which, as a state diagram. Lean ✦ then checks every page is reachable, none is a dead end, and you can always get back to the start. Links made by scripts and the Back button are not counted.'],
];

// Must match diagram_agent/lean (emit_lean.py, properties.py, check.py) and
// codegen/compute/lean_proof.py.
const LEAN_CHECKS = [
  ['Verifier', 'Lean 4’s kernel, using the tactic decide +kernel: it works out each statement by computing it. Core Lean only (no Mathlib), tested with Lean 4.36. Check with Lean runs it in the local lean service.'],
  ['What Lean gets', 'Your state diagram as two types, State and Event, a start (init) and a step function. Composite states are flattened first: one Lean state for each combination that can be active.'],
  ['Theorems', 'reachable_closed: nothing outside the listed reachable states can be reached. all_reachable: every state can be reached. no_dead_ends: every state has a way out, or ends at [*]. recovers: you can always get back to the \' lean-goal: state (only if you set one). Each \' property: comment you write adds its own.'],
  ['Evidence', 'The app finds the paths and the set of reachable states; Lean does not search, it replays them and rejects any that are wrong. A theorem containing sorry counts as not proved.'],
  ['Read warnings', 'Only properties that hold become theorems. One that fails is written as a comment with a counterexample, so every theorem passing does not mean every property holds. Determinism is not a theorem: it shows in the type of step.'],
  ['Not checked', '[conditions] are not evaluated (an arrow with one counts as possible), / actions and timing are ignored, and nothing checks that the diagram matches your real system.'],
  ['Get code', 'A separate proof: Lean applies the diagram’s rules itself and proves it gets each expected answer, the same cases the generated code is tested against.'],
];

const SHORTCUTS = [
  ['⌘/Ctrl + S', 'Save'],
  ['⌘/Ctrl + ⇧ + S', 'Save As'],
  ['⌘/Ctrl + O', 'Open'],
];

export default function HelpPanel() {
  return (
    <div className="help">
      <section className="help-section">
        <h3 className="help-h">Views</h3>
        <dl className="help-list">
          {VIEWS.map(([name, desc]) => (
            <div className="help-item" key={name}>
              <dt>{name}</dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="help-section">
        <h3 className="help-h">Actions</h3>
        <dl className="help-list">
          {ACTIONS.map(([name, desc]) => (
            <div className="help-item" key={name}>
              <dt>{name}</dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="help-section">
        <h3 className="help-h">How Lean 4 checks a state diagram</h3>
        <dl className="help-list">
          {LEAN_CHECKS.map(([name, desc]) => (
            <div className="help-item" key={name}>
              <dt>{name}</dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="help-section">
        <h3 className="help-h">Keyboard</h3>
        <dl className="help-list">
          {SHORTCUTS.map(([keys, desc]) => (
            <div className="help-item" key={keys}>
              <dt><span className="kbd">{keys}</span></dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="settings-hint">
        Fix / Generate need a local model (status badge top-right; choose one in ⚙ Settings).
        Live preview needs the PlantUML renderer; failures show in the preview pane.
        Configure endpoints under ⚙ Settings.
      </p>
    </div>
  );
}
