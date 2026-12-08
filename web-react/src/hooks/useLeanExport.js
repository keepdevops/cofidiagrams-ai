// State + actions for the Fix / Convert "State → Lean 4" mode: convert a state
// diagram to Lean (bridge, no model), save it as .lean, and check it with the Lean
// checker service. Every action reports through `say` (status bar) so nothing
// fails silently; the panel owns the output text and the busy flag.

import { useState } from 'react';
import { checkLean, convert } from '../lib/data/agentClient.js';
import { saveTextAs } from '../lib/data/fileAccess.js';
import { leanBlockProblem, leanFileName } from '../lib/compute/leanExport.js';
import { validFixes } from '../lib/compute/leanFixes.js';

function checkSummary(r) {
  const thms = (r.theorems || []).filter((t) => !t.helper || t.ok !== true); // lemmas aren't properties
  const failed = thms.filter((t) => t.ok === false).length;
  const secs = r.seconds != null ? ` (${r.seconds}s)` : '';
  if (r.timed_out) return { text: `Lean timed out${secs}; no verdict`, kind: 'error' };
  if (r.ok) return { text: `Lean proved all ${thms.length} theorem(s)${secs}`, kind: 'ok' };
  if (failed) return { text: `Lean: ${failed} of ${thms.length} theorem(s) failed${secs}`, kind: 'error' };
  return { text: `Lean reported errors${secs}; see the list above`, kind: 'error' };
}

export default function useLeanExport({ setOut, setBusy, say }) {
  const [leanName, setLeanName] = useState(null); // file name; null = output isn't Lean
  const [warnings, setWarnings] = useState([]);   // properties that don't hold (from Python)
  const [fixes, setFixes] = useState([]);         // suggested fixes for those warnings
  const [check, setCheck] = useState(null);       // last checker reply + the text it checked
  const [fixAll, setFixAll] = useState(null);     // the diagram with every unnamed arrow named

  const reset = () => { setLeanName(null); setWarnings([]); setFixes([]); setCheck(null); setFixAll(null); };
  // A .lean file opened from disk: Lean output with no diagram behind it.
  const load = (name) => { setLeanName(name.replace(/\.lean$/i, '') || 'untitled'); setWarnings([]); setFixes([]); setCheck(null); setFixAll(null); };

  // `label` prefixes the status (e.g. which fix was just applied).
  const run = async (block, srcFmt, label = '') => {
    const problem = leanBlockProblem(block.code, srcFmt);
    // Clear the previous Lean (and its statechart): it described another diagram.
    if (problem) { setOut(''); reset(); say(problem, 'warn'); return; }
    setBusy(true);
    say('Converting the state diagram to Lean 4…', 'info');
    try {
      const t = await convert(block.code, 'lean4');
      if (!t.ok) { setOut(''); reset(); say(t.error || t.note || 'Lean export failed', 'error'); return; }
      setOut(t.diagram);
      setLeanName(leanFileName(block.code));
      setWarnings(t.warnings || []);
      setFixes(validFixes(t.fixes));
      setFixAll(typeof t.fix_all === 'string' && t.fix_all ? t.fix_all : null);
      setCheck(null);
      say(label ? `${label} ${t.note}` : t.note, (t.warnings || []).length ? 'warn' : 'ok');
    } catch (err) {
      console.error('Lean export failed:', err);
      setOut('');
      reset();
      say(`Lean export error: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = async (text) => {
    try {
      const saved = await saveTextAs(text, leanName, 'lean');
      if (!saved) { say('Save cancelled', 'warn'); return; }
      say(saved.downloaded ? `Downloaded ${saved.name} to your Downloads folder` : `Saved ${saved.name}`, 'ok');
    } catch (err) {
      console.error('save .lean failed:', err);
      say(`Save failed: ${err.message}`, 'error');
    }
  };

  // `label` prefixes the verdict (e.g. "Fixed after 2 model call(s).").
  const checkNow = async (text, label = '') => {
    setBusy(true);
    say('Checking with Lean…', 'info');
    try {
      const r = await checkLean(text);
      setCheck({ ...r, text });
      const s = checkSummary(r);
      say(label ? `${label} ${s.text}` : s.text, s.kind);
    } catch (err) {
      console.error('Lean check failed:', err);
      setCheck(null);
      say(`Lean check failed: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return { leanName, warnings, fixes, fixAll, check, isLean: leanName !== null, reset, load, run, save, checkNow };
}
