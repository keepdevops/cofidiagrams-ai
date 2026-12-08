// The diagrams inside a saved web page: drawn SVGs, diagram text still in the
// page, and PlantUML picture links. The page is only parsed, never displayed:
// no script runs and nothing is fetched.

import { plantumlFromUrl } from '../compute/htmlLinks.js';
import { sourceFromSvg } from './svgRead.js';

const MAX_CHARS = 10_000_000;
const SVG_DATA_RE = /^data:image\/svg\+xml(;[^,]*)?,/i;

const drawsADiagram = (svg, markup) => svg.hasAttribute('data-diagram-type') || svg.hasAttribute('aria-roledescription')
  || Boolean(svg.querySelector('.mercat')) || /plantuml-src|plantuml-editor-source/.test(markup);

function dedent(text) {
  const lines = text.replace(/^\s*\n/, '').trimEnd().split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length));
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0)).join('\n').trim();
}

// Diagram text still written in the page, or null.
function written(el) {
  if (el.querySelector('svg') || (el.localName === 'pre' && el.querySelector('code'))) return null;
  const marked = `${el.className} ${el.localName === 'code' ? el.parentElement?.className : ''}`;
  const source = dedent(el.textContent);
  if (!source) return null;
  if (/(^|\s|-)mermaid(\s|$)/.test(marked)) return source;
  return source.startsWith('@start') ? source : null;
}

function svgText(url) {
  const [head] = url.match(SVG_DATA_RE);
  const body = url.slice(head.length);
  if (!/;base64/i.test(head)) return decodeURIComponent(body);
  return new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)));
}

// -> { diagrams: [{ source, how }], unread: [reason], linked: count of separate .svg files }
export async function diagramsFromHtml(html) {
  if (html.length > MAX_CHARS) throw new Error('this page is too large to read');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const diagrams = [];
  const unread = [];
  let linked = 0; // on most sites these are icons, so they are counted, not flagged
  const add = (source, how) => {
    if (!diagrams.some((d) => d.source === source)) diagrams.push({ source, how });
  };
  const drawing = async (markup, where) => {
    try {
      const { source, rebuilt } = await sourceFromSvg(markup);
      add(source, rebuilt ? 'rebuilt from the drawing' : `exact source, ${where}`);
    } catch (err) {
      console.error('a diagram in the page could not be read:', err);
      unread.push(err.message);
    }
  };

  for (const el of doc.querySelectorAll('svg, pre, code, .mermaid, img, a, object, embed')) {
    if (el.localName === 'svg') {
      if (el.parentElement?.closest('svg')) continue;
      const markup = new XMLSerializer().serializeToString(el);
      if (drawsADiagram(el, markup)) await drawing(markup, 'inside the drawing');
      // Two or more labels make it a drawing rather than an icon.
      else if (el.querySelectorAll('text, foreignObject').length > 1) unread.push('a drawing from another tool, with no source in it');
      continue;
    }
    const url = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('data');
    if (['img', 'a', 'object', 'embed'].includes(el.localName) && url) {
      if (SVG_DATA_RE.test(url)) {
        try {
          const markup = svgText(url);
          const root = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
          if (drawsADiagram(root, markup)) await drawing(markup, 'inside the picture');
        } catch (err) {
          console.error('an embedded picture could not be decoded:', err);
          unread.push(err.message);
        }
        continue;
      }
      const source = await plantumlFromUrl(url);
      if (source) add(source, 'exact source, from the picture’s address');
      else if (el.localName !== 'a' && /\.svg([?#]|$)/i.test(url)) linked += 1;
      continue;
    }
    const source = el.closest('svg') ? null : written(el);
    if (source) add(source, 'text in the page');
  }
  return { diagrams, unread, linked };
}

export function unreadNote({ unread, linked }) {
  const failed = unread.length ? `▲ ${unread.length} picture(s) not read: ${unread[0]}.` : '';
  const files = linked ? `${linked} separate .svg file(s) not read: if one is your diagram, open it by itself.` : '';
  return [failed, files].filter(Boolean).join(' ');
}
