// Classifier for PlantUML preview fetch results. A 200 HTML page (Vite SPA
// fallback / missing proxy) must not look like a successful render.
import assert from 'node:assert/strict';
import { classifyPlantumlResponse } from '../src/lib/data/renderResponse.js';

const svgBody = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';

{
  const r = classifyPlantumlResponse({
    status: 200,
    contentType: 'image/svg+xml',
    body: svgBody,
  });
  assert.equal(r.kind, 'svg');
  assert.equal(r.svg, svgBody);
  assert.equal(r.message, undefined);
}

{
  const r = classifyPlantumlResponse({
    status: 400,
    contentType: 'image/svg+xml',
    body: svgBody,
    headers: {
      'X-PlantUML-Diagram-Error': 'Syntax Error?',
      'X-PlantUML-Diagram-Error-Line': '3',
    },
  });
  assert.equal(r.kind, 'error-svg');
  assert.equal(r.svg, svgBody);
  assert.match(r.message, /Syntax Error\?/);
  assert.match(r.message, /line 3/);
}

{
  const r = classifyPlantumlResponse({
    status: 400,
    contentType: 'image/svg+xml',
    body: svgBody,
    headers: {},
  });
  assert.equal(r.kind, 'error-svg');
  assert.equal(r.svg, svgBody);
  assert.match(r.message, /HTTP 400/);
}

{
  const r = classifyPlantumlResponse({
    status: 200,
    contentType: 'text/html',
    body: '<!DOCTYPE html><html><body>index</body></html>',
  });
  assert.equal(r.kind, 'error');
  assert.equal(r.svg, undefined);
  assert.match(r.message, /HTML not SVG/i);
  assert.match(r.message, /200/);
  assert.match(r.message, /renderer\/proxy/i);
}

{
  const r = classifyPlantumlResponse({
    status: 502,
    contentType: 'text/plain',
    body: 'Bad gateway',
  });
  assert.equal(r.kind, 'error');
  assert.match(r.message, /502/);
}

console.log('✅ classifyPlantumlResponse: svg / error-svg / HTML / wrong type');
