// Fix / Convert "Activity → State (AI)": the bridge asks the model to redraw a
// flowchart as a flat state diagram, checks it with the Lean export's parser, and
// returns review notes. The panel owns the output text and the busy flag; every
// outcome is reported through `say`. `run` resolves to the accepted diagram (the
// panel then converts it to Lean) or null.

import { useState } from 'react';
import { convert } from '../lib/data/agentClient.js';
import { leanKind } from '../lib/compute/leanExport.js';

export default function useStateDraft({ setOut, setBusy, say }) {
  const [notes, setNotes] = useState([]);       // review notes for the last draft
  const [isState, setIsState] = useState(false); // output holds an accepted state draft

  const reset = () => { setNotes([]); setIsState(false); };

  const run = async (block, srcFmt) => {
    const kind = leanKind(block.code, srcFmt);
    if (kind !== 'flowchart' && kind !== 'state') {
      say(`Activity → State needs a flowchart (PlantUML activity or Mermaid flowchart); this looks like a ${kind} diagram`, 'warn');
      return null;
    }
    setBusy(true);
    say('Drafting a state diagram with the model… (local models can be slow)', 'info');
    try {
      const t = await convert(block.code, 'state');
      setOut(t.diagram || '');
      setNotes(t.warnings || []);
      setIsState(Boolean(t.ok));
      say(t.ok ? t.note : (t.note || t.error || 'Could not draft a state diagram'), t.ok ? 'warn' : 'error');
      return t.ok ? t.diagram : null;
    } catch (err) {
      console.error('activity → state failed:', err);
      setOut('');
      reset();
      say(`Activity → State error: ${err.message}`, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { notes, isState, reset, run };
}
