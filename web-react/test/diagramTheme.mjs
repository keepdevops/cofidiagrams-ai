// Theming rules for diagrams: only the rendered copy changes, and a diagram that
// picks its own theme or background keeps it. Run: node test/diagramTheme.mjs
import assert from 'node:assert/strict';
import { darkenErrorSvg, recolorErrorBox, themePlantuml, withBackground } from '../src/lib/compute/diagramTheme.js';
import { serverRenderer } from '../src/renderers/serverRenderer.js';

const doc = "' note\n@startuml\nA -> B\n@enduml";
assert.equal(themePlantuml(doc, 'light', '#000'), doc);
assert.equal(themePlantuml(doc, undefined), doc);
assert.equal(themePlantuml(doc, 'dark', '#1e1e2e'),
  "' note\n@startuml\n!theme cyborg\nskinparam backgroundColor #1e1e2e\nA -> B\n@enduml");
assert.equal(themePlantuml('A -> B', 'dark'), '!theme cyborg\nA -> B');
for (const own of ['@startuml\n!theme plain\nA -> B', '@startuml\nskinparam backgroundColor red\nA -> B']) {
  assert.equal(themePlantuml(own, 'dark', '#000'), own);
}

assert.equal(withBackground('<svg style="max-width:9px"><g/></svg>', '#000'),
  '<svg style="background:#000;max-width:9px"><g/></svg>');
assert.equal(withBackground('<svg a="1"><g style="x"/></svg>', '#000'),
  '<svg style="background:#000" a="1"><g style="x"/></svg>');
assert.equal(withBackground('<svg/>', undefined), '<svg/>');

const card = '<svg style="background:#FFFFFF;"><text fill="#000000">a</text><rect fill="#000000"/><text fill="#000000">b</text></svg>';
assert.equal(darkenErrorSvg(card, '#111', '#eee'),
  '<svg style="background:#111;"><text fill="#eee">a</text><rect fill="#000000"/><text fill="#000000">b</text></svg>');

assert.equal(recolorErrorBox('<t fill="#33FF02"/><t fill="#FF0000"/>', '#aaa', '#bbb'),
  '<t fill="#aaa"/><t fill="#bbb"/>');

// A renderer that rejects the theme must say so, not quietly draw a light diagram.
const rejectsTheme = async (url) => {
  const themed = url.length > plainUrlLength;
  return new Response(themed ? 'nope' : '<svg></svg>',
    { status: themed ? 500 : 200, headers: { 'content-type': themed ? 'text/plain' : 'image/svg+xml' } });
};
let plainUrlLength = 0;
await serverRenderer.render(doc, { server: '/p', fetch: async (u) => { plainUrlLength = u.length; return new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } }); } });
const fallback = await serverRenderer.render(doc, { server: '/p', theme: 'dark', fetch: rejectsTheme });
assert.ok(fallback.svg, 'still shows the diagram');
assert.ok(fallback.themeError, 'reports that the dark theme was not applied');

console.log('✅ diagram theming rules');
