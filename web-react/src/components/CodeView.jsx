// The Code tab, both ways. Both sides stay mounted, so pasted code and a draft
// survive switching direction.

import { useState } from 'react';
import CodeFromDiagram from './CodeFromDiagram.jsx';
import CodeToDiagram from './CodeToDiagram.jsx';

const DIRECTIONS = [['from', 'Diagram → code'], ['to', 'Code → diagram']];

export default function CodeView({ text, active, onOpenInEditor, onOpenInGraph }) {
  const [direction, setDirection] = useState('from');
  const shown = (id) => ({ display: direction === id ? 'contents' : 'none' });
  return (
    <div className="codeview">
      <div className="code-direction">
        <div className="seg" role="group" aria-label="Direction">
          {DIRECTIONS.map(([id, label]) => (
            <button key={id} type="button" className={direction === id ? 'on' : ''} aria-pressed={direction === id}
              onClick={() => setDirection(id)}>{label}</button>
          ))}
        </div>
      </div>
      <div style={shown('from')}><CodeFromDiagram text={text} active={active && direction === 'from'} /></div>
      <div style={shown('to')}><CodeToDiagram text={text} onOpenInEditor={onOpenInEditor} onOpenInGraph={onOpenInGraph} /></div>
    </div>
  );
}
