// Pick one of the diagrams found in a web page.

import { useEffect, useRef } from 'react';

const SHOWN_CHARS = 2000;
// Without the opening line and comments, which look alike for every diagram.
const preview = (source) => source.split('\n').filter((l) => !/^\s*(@start|@end|')/.test(l)).join('\n').slice(0, SHOWN_CHARS);

export default function DiagramPicker({ found, onPick, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { if (found && !ref.current.open) ref.current.showModal(); }, [found]);
  if (!found) return null;
  return (
    <dialog ref={ref} className="diagram-picker" aria-label="Diagrams in this page" onCancel={onCancel}>
      <h3>{found.diagrams.length} diagrams in {found.name}</h3>
      {found.note && <p className="picker-note">{found.note}</p>}
      <ol>
        {found.diagrams.map((d, i) => (
          <li key={d.source}>
            <button type="button" onClick={() => onPick(d)}>
              <span>{i + 1} · {d.how}</span>
              <code>{preview(d.source)}</code>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={onCancel}>Cancel</button>
    </dialog>
  );
}
