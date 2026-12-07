// Settings ▸ Model: which of the agent's local models answers AI requests.
import { groupModels } from '../lib/compute/modelGroups.js';

export default function ModelPicker({ models, groups, value, onChange }) {
  const options = (ids) => ids.map((id) => <option key={id} value={id}>{id}</option>);
  return (
    <label className="settings-field">
      Model
      <select aria-label="Model" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Default</option>
        {value && !models.includes(value) && <option value={value}>{value} (not available)</option>}
        {groupModels(models, groups).map(({ label, ids }) => (label
          ? <optgroup key={label} label={label}>{options(ids)}</optgroup>
          : options(ids)))}
      </select>
    </label>
  );
}
