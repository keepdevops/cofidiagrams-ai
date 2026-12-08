// PlantUML hides the diagram's source in the SVG it draws:
// <?plantuml-src …?> = raw DEFLATE in PlantUML's own base64. Reading it back is exact.

const THEIRS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const STANDARD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// What the preview adds for the dark theme (see diagramTheme.js): not the user's.
const THEME_RE = /^(@start\w+[^\n]*\n)?!theme cyborg\nskinparam backgroundColor [^\n]*\n/;

function toBytes(payload) {
  const standard = [...payload].map((c) => {
    const i = THEIRS.indexOf(c);
    if (i < 0) throw new Error(`unexpected character ${JSON.stringify(c)}`);
    return STANDARD[i];
  }).join('');
  return Uint8Array.from(atob(standard.padEnd(Math.ceil(standard.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

// An encoded payload -> source; `plain` skips inflating (a ~h address). Throws when damaged.
export async function decodePlantuml(payload, plain = null) {
  let text = plain;
  let reason = null;
  // The encoding pads to whole groups, so up to two zero bytes may trail the data.
  for (let cut = 0; cut < 3 && text === null; cut += 1) {
    try {
      const bytes = toBytes(payload);
      text = await inflate(bytes.subarray(0, bytes.length - cut));
    } catch (err) {
      reason = err;
    }
  }
  if (text === null) {
    console.warn('PlantUML source could not be decoded:', reason);
    throw new Error(`the embedded PlantUML source is damaged (${reason?.message || reason})`);
  }
  const source = text.replace(/\n\n\d+\.\d+[\w.]*\s*$/, '').replace(THEME_RE, '$1').trim();
  return source.startsWith('@start') ? source : `@startuml\n${source}\n@enduml`;
}

// -> the PlantUML source, or null when the SVG holds none; throws when it is damaged.
export async function embeddedPlantuml(svg) {
  // An HTML parser turns <?plantuml-src …?> into a comment: <!--?plantuml-src …?-->.
  const found = svg.match(/<(?:!--)?\?plantuml-src ([^?]*)\?/);
  return found ? decodePlantuml(found[1].trim()) : null;
}
