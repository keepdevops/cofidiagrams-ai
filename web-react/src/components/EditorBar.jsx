// Editor-view action bar: insert example, Fix / Generate via the swarm, Clear.
// Shown only in the Editor view. Preview owns View ↗; File ▾ owns save format.

import { EXAMPLES } from '../lib/examples.js';

export default function EditorBar({ onExample, onClear, onFix, onGenerate, running }) {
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

      <button type="button" onClick={onClear}
        title="Clear the pasted code/text in the editor">Clear</button>
    </div>
  );
}
