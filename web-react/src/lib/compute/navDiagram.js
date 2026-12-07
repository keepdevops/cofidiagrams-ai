// Which page of a static site leads where, as a flat PlantUML state diagram the
// Lean export accepts (diagram_agent/lean/parse_state.py). Pure.

import { classifyRef, resolveRef } from './assetPaths.js';

const MAX_PAGES = 50;
export const isPage = (path) => /\.html?$/i.test(path);
// Line starts the Lean parser or PlantUML would read as something else.
const RESERVED = /^(legend.*|\d.*|note|title|state|scale|header|footer|show|hide|caption|skinparam|end)$/i;

const unique = (name, taken) => {
  let candidate = name;
  for (let i = 2; taken.has(candidate); i++) candidate = `${name}_${i}`;
  taken.add(candidate);
  return candidate;
};
const words = (text) => (String(text).match(/[\p{L}\p{N}_.]+/gu) || []).join('_').slice(0, 30);
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, 120);

// The page a link leads to: { page } | { broken } | { outside } | null (not navigation).
export function linkTarget(href, fromPath, siteRoot, pages) {
  const kind = classifyRef(href);
  if (kind === 'external') return { outside: oneLine(href) };
  if (kind !== 'local') return null;
  const clean = String(href).trim().split(/[?#]/)[0];
  if (!clean) return null; // "?q=1": the same page
  const path = resolveRef(clean, fromPath, siteRoot);
  if (path === null && !/^(\/|\.\/?$|\.\.\/?$)/.test(clean)) return { broken: oneLine(href) };
  const index = path ? `${path}/index.html` : 'index.html';
  const found = [path, index, path && `${path}.html`].find((p) => p && pages.has(p) && isPage(p));
  if (found) return { page: found };
  // A link to a picture or a PDF is not a page to go to.
  if (path && /\.[a-z0-9]+$/i.test(path) && !isPage(path)) return null;
  return { broken: oneLine(href) };
}

function stateNames(paths, siteRoot) {
  const taken = new Set();
  return new Map(paths.map((path) => {
    const short = siteRoot && path.startsWith(`${siteRoot}/`) ? path.slice(siteRoot.length + 1) : path;
    let name = short.replace(/\.html?$/i, '').replace(/[^\p{L}\p{N}_]+/gu, '_') || 'page';
    if (RESERVED.test(name)) name = `page_${name}`;
    return [path, { name: unique(name, taken), label: short.replace(/"/g, "'") }];
  }));
}

// pages: Map(path → [{ href, label }]) holding every page of the site.
export function navDiagram({ start, pages }) {
  if (pages.size > MAX_PAGES) throw new Error(`the folder has ${pages.size} pages; the navigation diagram takes at most ${MAX_PAGES}`);
  const siteRoot = start.split('/').slice(0, -1).join('/');
  const order = [start, ...[...pages.keys()].filter((p) => p !== start)];
  const names = stateNames(order, siteRoot);
  const arrows = [];
  const notes = new Set();
  const deadEnds = [];
  for (const path of order) {
    const from = names.get(path).name;
    const reached = new Set();
    const events = new Set();
    for (const { href, label } of pages.get(path)) {
      const target = linkTarget(href, path, siteRoot, pages);
      if (!target) continue;
      if (target.outside) { notes.add(`' outside link, not drawn: ${target.outside} (on ${from})`); continue; }
      if (target.broken) { notes.add(`' broken link: ${target.broken} (on ${from})`); continue; }
      if (target.page === path || reached.has(target.page)) continue; // one arrow per pair
      reached.add(target.page);
      const to = names.get(target.page).name;
      let event = words(label) || `go_${to}`;
      if (!/^\p{L}/u.test(event)) event = `go_${event}`;
      if (events.has(event)) event = `${event}_${to}`;
      events.add(event);
      arrows.push(`${from} --> ${to} : ${event}`);
    }
    if (!reached.size) deadEnds.push(`' ${from} has no links onward`);
  }
  const goal = names.get(start).name;
  return [
    '@startuml',
    `' Navigation of ${oneLine(start)}: ${order.length} page(s), ${arrows.length} link(s). Press Lean ✦ to check it.`,
    `' lean-goal: ${goal}`,
    ...order.map((p) => `state "${names.get(p).label}" as ${names.get(p).name}`),
    `[*] --> ${goal}`,
    ...arrows,
    ...deadEnds,
    ...notes,
    '@enduml',
    '',
  ].join('\n');
}
