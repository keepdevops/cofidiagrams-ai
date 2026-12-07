// How diagrams follow the app theme. Only the copy sent to a renderer is changed;
// the user's document is never rewritten.

export const MERMAID_THEME = { dark: 'dark', light: 'default' };

// PlantUML's bundled dark theme. It has no background of its own, so one is added.
const PLANTUML_DARK = 'cyborg';
// A diagram that picks its own theme or background keeps it.
const OWN_THEME_RE = /^\s*(!theme\b|skinparam\s+backgroundColor\b)/im;

export function themePlantuml(source, theme, background) {
  if (theme !== 'dark' || OWN_THEME_RE.test(source)) return source;
  const extra = [`!theme ${PLANTUML_DARK}`];
  if (background) extra.push(`skinparam backgroundColor ${background}`);
  const lines = source.split('\n');
  const start = lines.findIndex((l) => /^\s*@start\w+/i.test(l));
  lines.splice(start + 1, 0, ...extra);
  return lines.join('\n');
}

// PlantUML draws errors as a white page with black text, then a black source box,
// whatever the theme. Recolor only the page here; recolorErrorBox does the box.
export function darkenErrorSvg(svg, background, text) {
  if (!background || !text) return svg;
  const box = svg.indexOf('<rect fill="#000000"');
  const end = box < 0 ? svg.length : box;
  const page = svg.slice(0, end)
    .replace('background:#FFFFFF', `background:${background}`)
    .replace(/<rect fill="#FFFFFF"/g, `<rect fill="${background}"`)
    .replace(/<text fill="#000000"/g, `<text fill="${text}"`);
  return page + svg.slice(end);
}

// The error box prints the source in green and the error in red: unreadable apart
// with red-green color blindness.
export function recolorErrorBox(svg, source, error) {
  if (!source || !error) return svg;
  return svg.replace(/#33FF02/gi, source).replace(/#FF0000/gi, error);
}

/** Paint a background into a standalone SVG (Mermaid's has none). */
export function withBackground(svg, color) {
  if (!color) return svg;
  return svg.replace(/<svg\b[^>]*>/, (tag) => (/\sstyle="/.test(tag)
    ? tag.replace(/\sstyle="/, ` style="background:${color};`)
    : tag.replace(/^<svg/, `<svg style="background:${color}"`)));
}
