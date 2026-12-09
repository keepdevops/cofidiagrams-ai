// The two direct views that are not boxes and arrows: a sequence diagram (each
// arrow is a message, in the order written) and a mind map (the nesting).

const alias = (id) => String(id).replace(/[^\w]/g, '_') || 'n';
// Words Mermaid reads as its own: a box of that name needs another id.
const RESERVED = /^(off|end|loop|alt|else|opt|par|and|rect|note|over|box|as|participant|actor|activate|deactivate|autonumber|critical|option|break|link|links|graph|subgraph|style|class|click|state)$/i;
export const mermaidId = (id) => (RESERVED.test(alias(id)) ? `n_${alias(id)}` : alias(id));
const plain = (s) => String(s).replace(/"/g, "'");

export function sequence({ model, byId }, mermaid) {
  const edges = model.edges.filter((e) => !byId.get(e.source)?.pseudo && !byId.get(e.target)?.pseudo);
  if (!edges.length) return null;
  const who = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
  const label = (id) => plain(byId.get(id).label);
  if (mermaid) {
    return ['sequenceDiagram',
      ...who.map((id) => `  participant ${mermaidId(id)} as ${label(id).replace(/;/g, ',')}`),
      ...edges.map((e) => `  ${mermaidId(e.source)}->>${mermaidId(e.target)}: ${(e.label || 'next').replace(/\\n/g, '<br/>').replace(/;/g, ',')}`),
    ].join('\n');
  }
  return ['@startuml',
    ...who.map((id) => `participant "${label(id)}" as ${alias(id)}`),
    ...edges.map((e) => `${alias(e.source)} -> ${alias(e.target)}${e.label ? ` : ${e.label}` : ''}`),
    '@enduml'].join('\n');
}

export function mindmap({ kids }, mermaid) {
  const out = mermaid ? ['mindmap', '  root((Your diagram))'] : ['@startmindmap', '* Your diagram'];
  const add = (n, depth) => {
    if (n.pseudo) return;
    out.push(mermaid ? `${'  '.repeat(depth)}${mermaidId(n.id)}["${plain(n.label)}"]` : `${'*'.repeat(depth)} ${plain(n.label)}`);
    (kids.get(n.id) || []).forEach((c) => add(c, depth + 1));
  };
  (kids.get('') || []).forEach((n) => add(n, 2));
  if (!mermaid) out.push('@endmindmap');
  return out.join('\n');
}
