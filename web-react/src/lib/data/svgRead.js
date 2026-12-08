// An SVG file -> editable PlantUML. Exact when the file carries its source;
// otherwise rebuilt from the drawing. Throws, saying why, when it can't.

import { embeddedPlantuml } from '../compute/svgEmbedded.js';
import { toPlantuml } from '../compute/svgEmit.js';
import { mercatState } from './svgMercat.js';
import { mermaidFlow, mermaidState } from './svgMermaid.js';
import { parseOpened } from './fileFormats.js';

const MAX_CHARS = 5_000_000;
const OWN_MARK = 'plantuml-editor-source:';

function scraper(root) {
  if (root.querySelector('.mercat') && root.getAttribute('data-diagram-type') === 'state') return mercatState;
  const kind = root.getAttribute('aria-roledescription') || '';
  if (/^flowchart/.test(kind)) return mermaidFlow;
  if (/^stateDiagram/.test(kind)) return mermaidState;
  return null;
}

// -> { source, rebuilt, warnings }
export async function sourceFromSvg(text) {
  if (text.length > MAX_CHARS) throw new Error('this SVG is too large to read back');
  if (text.includes(OWN_MARK)) return { source: parseOpened('a.svg', text, null), rebuilt: false, warnings: [] };
  const hidden = await embeddedPlantuml(text);
  if (hidden) return { source: hidden, rebuilt: false, warnings: [] };
  // Mermaid's HTML labels may use <br>, which is not XML.
  const xml = text.replace(/<br\s*>/g, '<br/>').replace(/&nbsp;/g, '&#160;');
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('this file is not well-formed SVG');
  const scrape = scraper(doc.documentElement);
  if (!scrape) throw new Error('this SVG is not a PlantUML, Mermaid state or flowchart drawing');
  const model = scrape(doc);
  if (!model.nodes.length) throw new Error('found no boxes in this drawing');
  return { source: toPlantuml(model), rebuilt: true, warnings: model.warnings };
}

// What the status line says after reading an SVG back.
export function svgStatus(name, { rebuilt, warnings }) {
  if (!rebuilt) return { message: `Opened ${name}: its exact source was inside`, kind: 'ok' };
  const checks = warnings.length ? ` ▲ ${warnings.length} thing(s) to check, noted at the top` : '';
  return { message: `Opened ${name}: rebuilt from the picture, so check it.${checks}`, kind: warnings.length ? 'warn' : 'ok' };
}
