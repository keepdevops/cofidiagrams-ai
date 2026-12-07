// One self-contained web page holding a drawn diagram and its source. Pure.

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The diagram's own title (PlantUML `title X`, Mermaid `title: X`), else `name`.
const titleOf = (source, name) => /^\s*title:?\s+(.+?)\s*$/m.exec(source)?.[1] || name || 'Diagram';

// background / color: the theme's, so the page looks like the preview.
// marker: the embedded-source comment that lets Open read the file back.
export function diagramPage({ svg, source, name, background, color, marker }) {
  const title = escapeHtml(titleOf(source, name));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
body { margin: 0; padding: 1rem; font-family: system-ui, sans-serif; background: ${background}; color: ${color}; }
svg { max-width: 100%; height: auto; }
pre { overflow: auto; }
</style>
</head>
<body>
<h1>${title}</h1>
${svg.replace(/<\?[^>]*\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '').trim()}
<details>
<summary>Source</summary>
<pre>${escapeHtml(source)}</pre>
</details>
<!--${marker}-->
</body>
</html>
`;
}
