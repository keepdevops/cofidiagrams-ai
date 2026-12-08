// The bar under the Editor for a diagram that can become code: whether it is
// ready, with a Fix where the app can fix it without a model, Try it (which lights
// the current state in the drawing) and Get code.

import GetCode from './GetCode.jsx';
import TryIt from './TryIt.jsx';
import { checkLine } from '../lib/compute/dock.js';
import { highlightCss } from '../lib/compute/highlight.js';

export default function CodeDock({ dock }) {
  if (!dock.block) return null;
  const line = checkLine(dock.verdict, dock.failure);
  return (
    <section className="code-dock" aria-label="Code">
      <div className="dock-row dock-check" data-kind={line.kind} role="status">
        <span>{line.text}</span>
        {dock.verdict?.fixed && <button type="button" onClick={dock.fix}>Fix</button>}
      </div>
      {!dock.verdict?.fixed && dock.verdict?.problems.length > 1 && (
        <ul className="dock-warnings dock-problems">{dock.verdict.problems.map((p) => <li key={p.message}>▲ {p.message}</li>)}</ul>
      )}
      {dock.verdict?.changes.length > 0 && (
        <div className="dock-changes">
          Fix will:
          <ul>{dock.verdict.changes.map((c) => <li key={c}>→ {c}</li>)}</ul>
        </div>
      )}
      {dock.verdict?.warnings.length > 0 && (
        <ul className="dock-warnings">{dock.verdict.warnings.map((w) => <li key={w}>▲ {w}</li>)}</ul>
      )}
      <style>{highlightCss(dock.tryIt.active)}</style>
      <TryIt tryIt={dock.tryIt} />
      <GetCode code={dock.code} ready={Boolean(dock.verdict?.ready)} />
    </section>
  );
}
