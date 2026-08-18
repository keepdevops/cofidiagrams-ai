// serverRenderer fetches the encoded URL and classifies the body (SVG vs HTML).
import assert from 'node:assert/strict';
import { serverRenderer } from '../src/renderers/serverRenderer.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
const HTML = '<!DOCTYPE html><html><body>index</body></html>';

function mockFetch(status, contentType, body, extraHeaders = {}) {
  return async (url) => {
    mockFetch.lastUrl = url;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers({ 'content-type': contentType, ...extraHeaders }),
      text: async () => body,
    };
  };
}

const text = '@startuml\nA -> B\n@enduml';

{
  const r = await serverRenderer.render(text, {
    server: '/plantuml',
    fetch: mockFetch(200, 'image/svg+xml', SVG),
  });
  assert.ok(mockFetch.lastUrl.startsWith('/plantuml/svg/'));
  assert.equal(r.svg, SVG);
  assert.equal(r.error, undefined);
  assert.ok(r.encoded);
}

{
  const r = await serverRenderer.render(text, {
    server: '/plantuml',
    fetch: mockFetch(200, 'text/html', HTML),
  });
  assert.equal(r.svg, undefined);
  assert.ok(r.error);
  assert.match(r.error.message, /HTML not SVG/i);
}

{
  const r = await serverRenderer.render(text, {
    server: '/plantuml',
    fetch: mockFetch(400, 'image/svg+xml', SVG, {
      'X-PlantUML-Diagram-Error': 'Syntax Error?',
      'X-PlantUML-Diagram-Error-Line': '2',
    }),
  });
  assert.equal(r.svg, SVG);
  assert.match(r.error.message, /Syntax Error\?/);
  assert.match(r.error.message, /line 2/);
}

{
  const r = await serverRenderer.render(text, {
    server: '/plantuml',
    fetch: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.equal(r.svg, undefined);
  assert.match(r.error.message, /Failed to fetch/);
}

console.log('✅ serverRenderer.fetch classifies SVG / HTML / 400-error-svg / network');
