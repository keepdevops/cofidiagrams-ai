// Fix / Convert's bottom bar: the status line, and Export for what is in Output.

import Popover from './Popover.jsx';

export default function ConvertFoot({ status, out, isLean, onSave, onOpenInEditor }) {
  return (
    <div className="convert-foot">
      <footer className="statusbar" data-kind={status.kind}>{status.text}</footer>
      <Popover label="Export ▾" title="Save or open what is in Output" align="right">
        {(close) => (
          <div className="convert-export">
            <button type="button" disabled={!out} onClick={() => { close(); onSave(); }}>
              {isLean ? 'Save .lean' : 'Save output'}
            </button>
            {!isLean && (
              <button type="button" disabled={!out} onClick={() => { close(); onOpenInEditor(out); }}>Open in editor →</button>
            )}
          </div>
        )}
      </Popover>
    </div>
  );
}
