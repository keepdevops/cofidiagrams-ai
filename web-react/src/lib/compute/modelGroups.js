// Arrange the agent's models under headings taken from their folder names.
const SIZES = ['small', 'medium', 'large'];

const rank = (folder) => {
  if (!folder) return -1;
  const i = SIZES.indexOf(folder.toLowerCase());
  return i === -1 ? SIZES.length : i;
};

// models: string[]; groups: { id: folder } -> [{ label | null, ids }]
export function groupModels(models, groups = {}) {
  const folders = [...new Set(models.map((id) => groups[id] || ''))]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return folders.map((folder) => ({
    label: folder ? folder[0].toUpperCase() + folder.slice(1) : null,
    ids: models.filter((id) => (groups[id] || '') === folder),
  }));
}
