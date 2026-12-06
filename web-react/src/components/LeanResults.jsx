// Lean panel rows under the Fix / Convert bar: property warnings from the export,
// then the last "Check with Lean" verdict per theorem, plus any Lean error not
// tied to a theorem. A check is shown only for the exact text it ran on; after an
// edit it says the result is stale instead of showing old ticks.

const firstLine = (s) => (s || '').split('\n')[0];

function theoremRow(t) {
  if (t.ok === true) return { cls: 'ok', text: `✅ ${t.name} — proved` };
  if (t.ok === false) return { cls: 'err', text: `❌ ${t.name} (line ${t.line}) — ${firstLine(t.message)}` };
  return { cls: 'warn', text: `⏳ ${t.name} — no verdict (Lean timed out)` };
}

export default function LeanResults({ warnings, check, text }) {
  const rows = warnings.map((w) => ({ cls: 'warn', text: `⚠ ${w}` }));
  if (check && check.text !== text) {
    rows.push({ cls: 'warn', text: 'Lean output edited since the last check; run Check with Lean again.' });
  } else if (check) {
    rows.push(...(check.theorems || []).map(theoremRow));
    const inTheorem = (m) => (check.theorems || []).some((t) => t.ok === false && t.message === m.message);
    (check.messages || [])
      .filter((m) => m.severity === 'error' && !inTheorem(m))
      .forEach((m) => rows.push({ cls: 'err', text: `❌ ${m.line ? `line ${m.line}: ` : ''}${firstLine(m.message)}` }));
  }
  if (!rows.length) return null;
  return (
    <div className="convert-progress lean-results">
      {rows.map((r, i) => <div key={i} className={`agent-log-row ${r.cls}`}>{r.text}</div>)}
    </div>
  );
}
