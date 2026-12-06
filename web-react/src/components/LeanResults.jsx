// Lean panel rows under the Fix / Convert bar: property warnings from the export
// (each with its suggested fixes),
// then the last "Check with Lean" verdict per theorem, plus any Lean error not
// tied to a theorem. A check is shown only for the exact text it ran on; after an
// edit it says the result is stale instead of showing old ticks.

import LeanFix from './LeanFix.jsx';

const firstLine = (s) => (s || '').split('\n')[0];

function theoremRow(t) {
  if (t.ok === true) return { cls: 'ok', text: `✅ ${t.name} — proved` };
  if (t.ok === false) return { cls: 'err', text: `❌ ${t.name} (line ${t.line}) — ${firstLine(t.message)}` };
  return { cls: 'warn', text: `⏳ ${t.name} — no verdict (Lean timed out)` };
}

export default function LeanResults({ warnings, fixes = [], check, text, busy, onApplyFix }) {
  const rows = warnings.map((w) => ({ cls: 'warn', text: `⚠ ${w}`, fixes: fixes.filter((f) => f.warning === w) }));
  if (check && check.text !== text) {
    rows.push({ cls: 'warn', text: 'Lean output edited since the last check; run Check with Lean again.' });
  } else if (check) {
    const thms = check.theorems || [];
    const helpers = thms.filter((t) => t.helper);
    rows.push(...thms.filter((t) => !t.helper || t.ok !== true).map(theoremRow));
    const okHelpers = helpers.filter((t) => t.ok === true).length;
    if (okHelpers) rows.push({ cls: 'ok', text: `✅ ${okHelpers} supporting lemma(s) for your "never" properties — proved` });
    const inTheorem = (m) => (check.theorems || []).some((t) => t.ok === false && t.message === m.message);
    (check.messages || [])
      .filter((m) => m.severity === 'error' && !inTheorem(m))
      .forEach((m) => rows.push({ cls: 'err', text: `❌ ${m.line ? `line ${m.line}: ` : ''}${firstLine(m.message)}` }));
  }
  if (!rows.length) return null;
  return (
    <div className="convert-progress lean-results">
      {rows.map((r, i) => (
        <div key={i}>
          <div className={`agent-log-row ${r.cls}`}>{r.text}</div>
          {(r.fixes || []).map((f) => (
            <LeanFix key={f.title} fix={f} disabled={busy} onApply={onApplyFix} />
          ))}
        </div>
      ))}
    </div>
  );
}
