// The status line for generated code. "ok" means the programs matched AND Lean
// confirmed the expected answers; anything short of that says what is missing.

export function codeStatus(reply, { edited = false, stale = false } = {}) {
  const { check, lean } = reply;
  const failed = check.status === 'failed' || lean.status === 'disagrees';
  const canSave = !failed;
  if (stale) return { kind: 'warn', canSave, text: 'The diagram or language changed since this code was written: Generate again.' };
  if (edited) return { kind: 'warn', canSave, text: 'You edited the code, so the check no longer applies to it.' };
  if (check.status === 'failed') return { kind: 'error', canSave, text: `Failed: ${check.detail}` };
  if (lean.status === 'disagrees') return { kind: 'error', canSave, text: `Failed: Lean disagrees: ${lean.detail}` };
  if (check.status !== 'checked') return { kind: 'warn', canSave, text: `Not checked: ${check.detail}` };
  const matched = `Checked: ${check.matched} of ${check.total} cases match the app's reading of the diagram.`;
  if (lean.status === 'confirmed') return { kind: 'ok', canSave, text: `${matched} Lean confirmed the expected answers.` };
  return { kind: 'warn', canSave, text: `${matched} Lean did not confirm: ${lean.detail}` };
}
