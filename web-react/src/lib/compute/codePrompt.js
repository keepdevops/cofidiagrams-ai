// Diagram-type switcher config for "code → diagram", and the prompt builder that
// turns pasted code + a chosen type into a `description` for agentClient.generate.
// No backend change: the description carries the code and the instruction, and the
// existing generate + validate/guard loop produces a validated PlantUML diagram.

import { CODE_LANGS } from './codeDetect.js';
import { parseGraph } from './graphParse.js';

const labelOf = Object.fromEntries(CODE_LANGS.map((l) => [l.id, l.label]));

// key -> { label, plantumlType (hint for generate), instruction }
export const CODE_DIAGRAMS = [
  {
    key: 'class',
    label: 'Class / struct',
    plantumlType: 'class',
    instruction:
      'a UML class diagram of the types/classes/structs: their fields, methods, '
      + 'and inheritance/composition relationships.',
  },
  {
    key: 'callgraph',
    label: 'Call graph',
    plantumlType: 'component',
    instruction:
      'a call graph: one node per function/method, and an arrow A --> B whenever '
      + 'function A calls function B.',
  },
  {
    key: 'controlflow',
    label: 'Control flow',
    plantumlType: 'activity',
    instruction:
      'an activity (control-flow) diagram of the primary function: start, the '
      + 'conditionals and loops (if/else, for/while) and their branches, then stop.',
  },
  {
    key: 'modules',
    label: 'Module structure',
    plantumlType: 'component',
    instruction:
      'a component diagram of the modules/files/packages and their import or '
      + 'dependency relationships.',
  },
  {
    key: 'state', label: 'State', plantumlType: 'state',
    instruction: 'a state diagram: the states it can be in, a [*] start, and one labelled arrow for each change of state.',
  },
  {
    key: 'sequence', label: 'Sequence', plantumlType: 'sequence',
    instruction: 'a sequence diagram: who takes part and the messages between them, in order.',
  },
  {
    key: 'component', label: 'Component', plantumlType: 'component',
    instruction: 'a component diagram: the parts of the system and what each one uses.',
  },
  {
    key: 'er', label: 'ER', plantumlType: 'er',
    instruction: 'an entity-relationship diagram: the entities, their attributes and the relationships between them.',
  },
  {
    key: 'usecase', label: 'Use case', plantumlType: 'usecase',
    instruction: 'a use case diagram: the actors and what each of them does.',
  },
  {
    key: 'mindmap', label: 'Mind map', plantumlType: 'mindmap',
    instruction: 'a mind map of its main ideas.',
  },
];

// Whether the model only handed the diagram back (perhaps with other keywords).
const KEYWORD = /^(state|rectangle|component|class|entity|usecase|object|node|package|interface|participant|card)\s+/;
export function isEcho(source, reply) {
  const lines = (s) => s.split('\n').map((l) => l.trim().replace(KEYWORD, '').replace(/\s+/g, ' '))
    .filter((l) => l && l !== '}' && !l.startsWith('@'));
  const given = new Set(lines(source));
  const got = lines(reply);
  return got.length > 0 && got.filter((l) => given.has(l)).length >= got.length * 0.9;
}

// The same request as plain facts: a small model cannot copy what it was not given.
export function buildOutlinePrompt(source, key) {
  const model = parseGraph(source);
  const name = new Map(model.nodes.map((n) => [n.id, n.label === '*' ? null : n.label]));
  const facts = model.edges.filter((e) => name.get(e.source) && name.get(e.target)).map((e) => (
    `- "${name.get(e.source)}" leads to "${name.get(e.target)}"${e.label ? ` when: ${e.label.replace(/\\n/g, ' ')}` : ''}`));
  if (!facts.length) return null;
  return `Draw ${diagramFor(key).instruction}\nDescribe the system given by these facts. Use their names.\n\n${facts.join('\n')}`;
}

// The generate() description for another view of the diagram in the Editor.
export function buildViewPrompt(source, key) {
  return (
    `The diagram below describes a system. Draw the same system as ${diagramFor(key).instruction}\n`
    + 'Use the names in the diagram. Output only the new diagram.\n\n'
    + source.trim()
  );
}

export const diagramFor = (key) => CODE_DIAGRAMS.find((d) => d.key === key) || CODE_DIAGRAMS[0];

// Build the generate() description from code + language + diagram key.
export function buildCodePrompt(code, lang, key) {
  const d = diagramFor(key);
  const language = labelOf[lang] || lang || 'source';
  return (
    `From the following ${language} code, create ${d.instruction}\n`
    + 'Use the actual identifiers from the code. Output only the diagram.\n\n'
    + `\`\`\`${lang}\n${code.trim()}\n\`\`\``
  );
}
