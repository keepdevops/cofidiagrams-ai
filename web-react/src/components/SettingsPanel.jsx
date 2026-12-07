// Settings popover body: the model choice, the rarely-changed endpoints (agent
// bridge and PlantUML render server), and the live agent status.

import ModelPicker from './ModelPicker.jsx';

export default function SettingsPanel({ agentBaseValue, onAgentBase, server, onServer, model, onModel, badge, swarmInfo }) {
  return (
    <div className="settings">
      <div className="settings-row">
        <span className={`badge ${badge.cls}`}>{badge.text}</span>
      </div>
      {swarmInfo?.problem && <p className="settings-hint">{swarmInfo.problem}</p>}
      {swarmInfo?.engine === 'builtin' && (
        <ModelPicker models={swarmInfo.models || []} groups={swarmInfo.groups} value={model} onChange={onModel} />
      )}
      <label className="settings-field">
        Agent bridge URL
        <input
          type="text"
          spellCheck={false}
          value={agentBaseValue}
          placeholder="(blank = dev proxy /api)"
          onChange={(e) => onAgentBase(e.target.value)}
        />
      </label>
      <label className="settings-field">
        PlantUML server URL
        <input
          type="text"
          spellCheck={false}
          value={server}
          placeholder="/plantuml"
          onChange={(e) => onServer(e.target.value)}
        />
      </label>
      <p className="settings-hint">Fix / Generate use the agent bridge. Preview renders via the PlantUML server.</p>
    </div>
  );
}
