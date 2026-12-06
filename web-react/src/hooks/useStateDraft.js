// Fix / Convert "Activity → State (AI)": the bridge asks the model to redraw a
// flowchart as a flat state diagram, checks it with the Lean export's parser, and
// returns review notes. The panel owns the output text and the busy flag; every
// outcome is reported through `say`.

import { useState } from 'react';
import { convert } from '../lib/agentClient.js';
import { detectPlantumlType } from '../lib/convert.js';

export default function useStateDraft({ setOut, setBusy, say }) {
  const [notes, setNotes] = useState([]);       // review notes for the last draft
  const [isState, setIsState] = useState(false); // output holds an accepted state draft

  const reset = () => { setNotes([]); setIsState(false); };

  const run = async (block, srcFmt) => {
    if (srcFmt !== 'plantuml') { say('Activity → State needs a PlantUML activity diagram', 'warn'); return; }
    const kind = detectPlantumlType(block.code);
    if (kind !== 'activity' && kind !== 'state') {
      say(`Activity → State needs an activity diagram; this looks like a ${kind} diagram`, 'warn');
      return;
    }
    setBusy(true);
    say('Drafting a state diagram with the model… (local models can be slow)', 'info');
    try {
      const t = await convert(block.code, 'state');
      setOut(t.diagram || '');
      setNotes(t.warnings || []);
      setIsState(Boolean(t.ok));
      say(t.ok ? t.note : (t.note || t.error || 'Could not draft a state diagram'), t.ok ? 'warn' : 'error');
    } catch (err) {
      console.error('activity → state failed:', err);
      setOut('');
      reset();
      say(`Activity → State error: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return { notes, isState, reset, run };
}
