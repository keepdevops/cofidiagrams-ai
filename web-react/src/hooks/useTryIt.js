// "Try it": send events and see where the diagram goes. The bridge does the
// stepping with the generator's own rules; a reply for an older diagram is dropped.

import { useEffect, useRef, useState } from 'react';
import { stepDiagram } from '../lib/data/codeGen.js';

const EMPTY = { code: null, state: null, active: [], events: [], trail: [], actions: [], asking: null, problem: null };

export default function useTryIt(code, ready) {
  const [view, setView] = useState(EMPTY);
  const [pending, setPending] = useState(false);
  const latest = useRef(0);

  const go = async (state, event, answers) => {
    const mine = ++latest.current;
    setPending(true);
    try {
      const got = await stepDiagram({ source: code, state, event, answers });
      if (mine !== latest.current) return;
      if (got.need !== undefined) {
        setView((v) => ({ ...v, code, asking: { condition: got.need, state, event, answers }, problem: null }));
      } else if (got.stuck !== undefined) {
        setView((v) => ({ ...v, code, asking: null, problem: got.stuck }));
      } else {
        setView({
          code, state: got.state, active: got.active, events: got.events, actions: got.actions,
          trail: [...(event ? [event] : []), ...got.path], asking: null, problem: null,
        });
      }
    } catch (err) {
      if (mine !== latest.current) { console.warn('replaced step ended:', err.message); return; }
      console.error('try it failed:', err);
      setView((v) => ({ ...v, code, asking: null, problem: err.message }));
    } finally {
      if (mine === latest.current) setPending(false);
    }
  };

  const restart = () => { setView(EMPTY); go(null, null, {}); };

  useEffect(() => {
    latest.current += 1; // whatever is on its way belongs to the old diagram
    setView(EMPTY);
    setPending(false);
    if (ready && code !== null) go(null, null, {});
  }, [code, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = view.code === code ? view : EMPTY;
  return {
    ...shown,
    pending,
    restart,
    send: (event) => go(shown.state, event, {}),
    answer: (yes) => {
      const { condition, state, event, answers } = shown.asking;
      go(state, event, { ...answers, [condition]: yes });
    },
  };
}
