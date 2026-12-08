// When Graph / Designer should redraw from the Editor, and when the drawing they
// hold has work in it that must not be thrown away.

// What a drawing says, without where its boxes sit.
export function signature(model) {
  return JSON.stringify([
    (model?.nodes || []).map((n) => [n.id, n.label, n.kind || '', n.parent || '', n.color || '']).sort(),
    (model?.edges || []).map((e) => [e.source, e.target, e.label || '', e.line || '', e.arrow ?? '', !!e.dashed]).sort(),
  ]);
}

// Types serializeGraph writes back as themselves; the others become plain boxes.
const FAITHFUL = new Set(['component', 'flow', 'sequence', 'mindmap']);

export function applyWarning(model) {
  if (!model || FAITHFUL.has(model.type)) return null;
  return `Apply to editor rewrites this ${model.type} diagram as plain boxes and arrows: it will no longer be a diagram of type “${model.type}”`;
}

// saved: the stored drawing; meta: { source, sig } from when it was drawn.
export function followPlan(saved, meta, text) {
  if (!saved) return { action: 'import', keep: false };
  if (!(text || '').trim() || meta?.source === text) return { action: 'restore', keep: false };
  const edited = !!saved.nodes?.length && (!meta || meta.sig !== signature(saved));
  return { action: 'import', keep: edited };
}
