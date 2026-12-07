// Classify a PlantUML render HTTP response so the preview can fail loudly:
// show the SVG when we got one (even on HTTP 400), otherwise an error message
// — never treat Vite's SPA HTML fallback as a successful diagram.

function header(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name) || undefined;
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === want) return v;
  }
  return undefined;
}

function isSvg(contentType, body) {
  const type = (contentType || '').toLowerCase();
  if (type.includes('image/svg+xml') || type.includes('svg+xml')) return true;
  const start = (body || '').trimStart().slice(0, 200).toLowerCase();
  return start.startsWith('<svg') || start.startsWith('<?xml');
}

function isHtml(contentType, body) {
  const type = (contentType || '').toLowerCase();
  if (type.includes('text/html')) return true;
  const start = (body || '').trimStart().slice(0, 200).toLowerCase();
  return start.startsWith('<!doctype html') || start.startsWith('<html');
}

export function classifyPlantumlResponse({ status, contentType, body, headers } = {}) {
  if (isSvg(contentType, body) && !isHtml(contentType, body)) {
    const plantErr = header(headers, 'X-PlantUML-Diagram-Error');
    const line = header(headers, 'X-PlantUML-Diagram-Error-Line');
    if (status >= 400 || plantErr) {
      const where = line ? ` (line ${line})` : '';
      return {
        kind: 'error-svg',
        svg: body,
        message: plantErr ? `${plantErr}${where}` : `PlantUML HTTP ${status}`,
      };
    }
    return { kind: 'svg', svg: body };
  }

  if (isHtml(contentType, body)) {
    return {
      kind: 'error',
      message:
        `got HTML not SVG (HTTP ${status}, ${contentType || 'no content-type'}) ` +
        '— renderer/proxy not reaching PlantUML',
    };
  }

  return {
    kind: 'error',
    message: `PlantUML returned ${contentType || 'unknown type'} (HTTP ${status}), expected SVG`,
  };
}
