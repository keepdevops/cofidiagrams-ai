// Slim top app bar (chrome only): logo, the primary tab nav, agent status, the
// File dropdown, and a Settings popover. View-specific actions live in each
// view's own bar (EditorBar / convert-bar / GraphView / CodeView).

import Popover from './Popover.jsx';
import FileMenu from './FileMenu.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import HelpPanel from './HelpPanel.jsx';
import ThemeToggle from './ThemeToggle.jsx';

const TABS = [
  ['editor', 'Editor'],
  ['convert', 'Fix / Convert'],
  ['graph', 'Graph'],
  ['designer', 'Designer'],
  ['code', 'Code'],
  ['matrix', 'Matrix'],
];

export default function Toolbar({ view, onView, file, swarmInfo, settings }) {
  // Only the built-in agent takes a per-request model.
  const picked = swarmInfo?.engine === 'builtin' ? settings.model : '';
  const agentName = (picked || swarmInfo?.agent)?.replace(/\.json$/, '');
  const badge = swarmInfo === undefined
    ? { cls: 'pending', text: 'checking…' }
    : swarmInfo && swarmInfo.ready !== false
      ? { cls: 'ok', text: `agent: ${agentName}` }
      : { cls: 'err', text: 'agent offline' };

  return (
    <header className="toolbar">
      <h1 className="brand" title="cofidiagrams — by Coficube">
        <svg className="brand-logo" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <polygon points="12,2 21,7 12,12 3,7" fill="currentColor" opacity="0.95" />
          <polygon points="3,7 12,12 12,22 3,17" fill="currentColor" opacity="0.55" />
          <polygon points="21,7 12,12 12,22 21,17" fill="currentColor" opacity="0.78" />
        </svg>
        cofidiagrams
      </h1>

      <div className="seg">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={view === id ? 'on' : ''} onClick={() => onView(id)}>{label}</button>
        ))}
      </div>

      <span className="spacer" />

      <span className={`badge ${badge.cls}`} title={swarmInfo?.problem || badge.text}>{badge.text}</span>

      <FileMenu {...file} />

      <ThemeToggle />

      <Popover label="?" title="Help" align="right" className="help-pop">
        <HelpPanel />
      </Popover>

      <Popover label="⚙" title="Settings" align="right" className="settings-pop">
        <SettingsPanel {...settings} badge={badge} swarmInfo={swarmInfo} />
      </Popover>
    </header>
  );
}
