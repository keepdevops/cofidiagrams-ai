// Editor-view action bar: insert example, Fix / Generate via the swarm, Lean ✦
// (open the diagram as Lean code in Fix / Convert), → Code (state diagram to Code tab), Save HTML, Layout (vertical / horizontal), Clear.
// Shown only in the Editor view. Preview owns View ↗; File ▾ owns save format.

import { EXAMPLES } from '../lib/data/examples.js';

export default function EditorBar({ onExample, onClear, onFix, onGenerate, onLean, onToCode, onSaveHtml, saving, running, orientation, onOrient }) {
  const noLayout = orientation === null;
  return (
    <div className="convert-bar editor-bar">
      <label>
        Example
        <select defaultValue="" onChange={(e) => { onExample(e.target.value); e.target.value = ''; }}>
          <option value="">— insert —</option>
          {Object.keys(EXAMPLES).map((name) => (
            <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>
          ))}
        </select>
      </label>

      <button type="button" className="auto-btn" onClick={onFix} disabled={running}
        title="Repair the current diagram via the swarm">Fix ✦</button>
      <button type="button" onClick={onGenerate} disabled={running}
        title="Generate a diagram from a description">Generate ✦</button>
      <button type="button" onClick={onLean} disabled={running}
        title="Show this diagram as Lean code in Fix / Convert: a state diagram converts directly; a flowchart is drafted into a state diagram first (model)">Lean ✦</button>
      <button type="button" onClick={onToCode} disabled={running}
        title="Turn this state diagram into Python, C++, Rust, Go or Bash (Code tab)">→ Code</button>
      <button type="button" onClick={onSaveHtml} disabled={saving}
        title="Save this diagram (PlantUML, Mermaid or Lean) as one .html file">Save HTML</button>

      <span className="seg" role="group" aria-label="Layout"
        title={noLayout ? 'This kind of diagram has no vertical/horizontal layout' : 'Lay the diagram out vertically or horizontally'}>
        <button type="button" className={orientation === 'vertical' ? 'on' : ''} aria-pressed={orientation === 'vertical'}
          disabled={noLayout} onClick={() => onOrient('vertical')}>↕ Vertical</button>
        <button type="button" className={orientation === 'horizontal' ? 'on' : ''} aria-pressed={orientation === 'horizontal'}
          disabled={noLayout} onClick={() => onOrient('horizontal')}>↔ Horizontal</button>
      </span>

      <button type="button" onClick={onClear}
        title="Clear the pasted code/text in the editor">Clear</button>
    </div>
  );
}
