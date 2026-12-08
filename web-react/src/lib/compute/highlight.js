// Lights the current states in the drawing with a stylesheet (the drawing itself
// is never edited). PlantUML labels each state shape data-qualified-name, with
// parents in front (Work.A). A thick dashed outline: shape, not only colour.

const quoted = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function highlightCss(names) {
  if (!names.length) return '';
  const selectors = names.flatMap((name) => ['=', '$='].map((op) => {
    const value = op === '=' ? name : `.${name}`;
    return `.workspace .preview-img g.entity[data-qualified-name${op}"${quoted(value)}"] > rect`;
  }));
  return `${selectors.join(',\n')} { stroke: var(--color-here) !important; stroke-width: 4px !important; stroke-dasharray: 8 3 !important; }`;
}
