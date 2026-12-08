// Reading parts of a parsed (never displayed) SVG document.

export const all = (el, selector) => [...el.querySelectorAll(selector)];

// A label's lines, whether drawn as HTML (<br>) or as SVG text rows (<tspan>).
export function textOf(el) {
  if (!el) return '';
  const html = el.querySelector('foreignObject');
  if (html) {
    const walk = (n) => (n.nodeType === 3 ? n.nodeValue : n.localName === 'br' ? '\n' : [...n.childNodes].map(walk).join(''));
    const paragraphs = all(html, 'p');
    return (paragraphs.length ? paragraphs.map(walk).join('\n') : walk(html)).trim();
  }
  return all(el, 'text').map((text) => {
    const rows = [...text.children].filter((c) => c.localName === 'tspan');
    return (rows.length ? rows.map((r) => r.textContent.trim()).join('\n') : text.textContent).trim();
  }).filter(Boolean).join('\n');
}

// The sum of the translate()s on an element and its ancestors.
export function offset(el) {
  let x = 0;
  let y = 0;
  for (let n = el; n && n.nodeType === 1; n = n.parentNode) {
    const found = /translate\(\s*([-\d.e]+)[\s,]*([-\d.e]+)?/.exec(n.getAttribute('transform') || '');
    if (found) { x += Number(found[1]); y += Number(found[2] || 0); }
  }
  return { x, y };
}

const number = (el, name) => Number(el.getAttribute(name) || 0);

export function rectBox(rect) {
  const at = offset(rect);
  const x = at.x + number(rect, 'x');
  const y = at.y + number(rect, 'y');
  return { x, y, right: x + number(rect, 'width'), bottom: y + number(rect, 'height') };
}

export const centre = (box) => ({ x: (box.x + box.right) / 2, y: (box.y + box.bottom) / 2 });

const inside = (p, box) => p.x > box.x && p.x < box.right && p.y > box.y && p.y < box.bottom;
const area = (b) => (b.right - b.x) * (b.bottom - b.y);

// Gives each node the smallest group drawn around its centre.
export function assignParents(nodes) {
  const groups = nodes.filter((n) => n.kind === 'group');
  for (const n of nodes) {
    const around = groups.filter((g) => g !== n && n.at && inside(n.at, g.box) && (n.kind !== 'group' || area(g.box) > area(n.box)));
    n.parent = around.sort((a, b) => area(a.box) - area(b.box))[0]?.id ?? null;
  }
  return nodes;
}
