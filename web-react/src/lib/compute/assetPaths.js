// References inside an opened web page: sort them, resolve them inside the picked
// folder, and rewrite CSS so it needs nothing outside itself. Pure: files are
// read through the `io` the caller passes in.

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

// 'local' (a file in the folder) | 'external' | 'data' | 'none' (empty or #anchor)
export function classifyRef(ref) {
  const r = String(ref || '').trim();
  if (!r || r.startsWith('#')) return 'none';
  if (/^data:/i.test(r)) return 'data';
  if (r.startsWith('//') || SCHEME_RE.test(r)) return 'external';
  return 'local';
}

function decodePart(part) {
  try {
    return decodeURIComponent(part);
  } catch (err) {
    console.error(`bad % escape in a page reference "${part}":`, err);
    return part;
  }
}

// Folder path of a local reference made by the file at `fromPath`; a leading "/"
// starts at `siteRoot`. Null when it climbs out of the folder.
export function resolveRef(ref, fromPath, siteRoot = '') {
  const clean = String(ref).trim().split(/[?#]/)[0];
  const absolute = clean.startsWith('/');
  const parts = (absolute ? siteRoot : fromPath.split('/').slice(0, -1).join('/')).split('/').filter(Boolean);
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') { parts.push(decodePart(part)); continue; }
    if (!parts.length) return null;
    parts.pop();
  }
  return parts.join('/') || null;
}

// The data: URL for a reference, or null. Outside and missing files are reported
// through io.note so the page's status line can count them.
export async function assetUrl(ref, fromPath, io, siteRoot = '') {
  const kind = classifyRef(ref);
  if (kind === 'data') return ref.trim();
  if (kind === 'none') return null;
  if (kind === 'external') { io.note('external', ref); return null; }
  const path = resolveRef(ref, fromPath, siteRoot);
  const url = path && await io.dataUrl(path);
  if (!url) io.note('missing', ref);
  return url || null;
}

// Comments and quoted strings are matched too, so references inside them are skipped.
const CSS_TOKEN = /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s;)'"]+))\s*\)?([^;]*);?|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/gi;

async function importedCss(ref, media, fromPath, io, siteRoot, open) {
  const kind = classifyRef(ref);
  if (kind === 'external') { io.note('external', ref); return ''; }
  const path = kind === 'local' ? resolveRef(ref, fromPath, siteRoot) : null;
  if (path && open.has(path)) return ''; // an @import loop
  const css = path ? await io.text(path) : null;
  if (css == null) { io.note('missing', ref); return ''; }
  const body = await rewriteCss(css, path, io, siteRoot, new Set([...open, path]));
  return media ? `@media ${media} {\n${body}\n}` : body;
}

export async function rewriteCss(css, fromPath, io, siteRoot = '', open = new Set([fromPath])) {
  let out = '';
  let from = 0;
  for (const m of css.matchAll(CSS_TOKEN)) {
    const imported = m[1] ?? m[2] ?? m[3];
    const used = m[5] ?? m[6] ?? m[7];
    let next = m[0];
    if (imported !== undefined) {
      next = await importedCss(imported, m[4].trim(), fromPath, io, siteRoot, open);
    } else if (used !== undefined && ['local', 'external'].includes(classifyRef(used))) {
      // data: and #anchor stay as written: re-quoting inline SVG would break it.
      next = `url("${await assetUrl(used, fromPath, io, siteRoot) || 'data:,'}")`;
    }
    out += css.slice(from, m.index) + next;
    from = m.index + m[0].length;
  }
  return out + css.slice(from);
}
