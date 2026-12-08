// Open/save plumbing. Prefers the File System Access API (real Save/overwrite
// via a file handle + native pickers) and falls back to <input type=file> +
// download for browsers without it (Firefox/Safari). Cancellation is signalled
// by returning null, not throwing.

import { serialize, parseOpened } from './fileFormats.js';
import { sourceFromSvg, svgStatus } from './svgRead.js';
import { diagramsFromHtml, unreadNote } from './htmlRead.js';

export const supportsFS =
  typeof window !== 'undefined' && 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;

const OPEN_ACCEPT = '.puml,.mmd,.txt,.md,.markdown,.json,.html,.htm,.svg,.png,.jpg,.jpeg';
const OPEN_TYPES = [{
  description: 'Diagrams & images',
  accept: {
    'text/plain': ['.puml', '.mmd', '.txt'],
    'text/markdown': ['.md', '.markdown'],
    'application/json': ['.json'],
    'text/html': ['.html', '.htm'],
    'image/svg+xml': ['.svg'],
    'image/png': ['.png'],
    'image/jpeg': ['.jpg', '.jpeg'],
  },
}];

const IMAGE_EXTS = ['svg', 'png', 'jpg', 'jpeg'];
const ext = (name) => (name.split('.').pop() || '').toLowerCase();

// An <svg> with only a viewBox (no width/height) renders at 0×0 inside an <img>.
// Derive width/height from the viewBox so it displays at a real size.
function ensureSvgSize(svg) {
  return svg.replace(/<svg\b([^>]*)>/i, (m, attrs) => {
    const hasW = /\bwidth\s*=/.test(attrs);
    const hasH = /\bheight\s*=/.test(attrs);
    if (hasW && hasH) return m;
    const vb = attrs.match(/viewBox\s*=\s*["']\s*[\d.eE+-]+\s+[\d.eE+-]+\s+([\d.eE+-]+)\s+([\d.eE+-]+)/i);
    if (!vb) return m;
    let a = attrs;
    if (!hasW) a += ` width="${vb[1]}"`;
    if (!hasH) a += ` height="${vb[2]}"`;
    return `<svg${a}>`;
  });
}

// Returns { name, handle, source } for editable files, or { name, handle, image }
// for images with no embedded source (displayed, not edited). svg/png are probed
// for embedded source first; jpg is always display-only. SVG is carried as inline
// markup (reliable sizing); png/jpg as an object URL.
async function readFileObject(file, handle) {
  const name = file.name;
  const e = ext(name);
  if (IMAGE_EXTS.includes(e)) {
    if (e === 'svg') {
      const text = await file.text();
      try {
        const read = await sourceFromSvg(text);
        return { name, handle, source: read.source, status: svgStatus(name, read) };
      } catch (err) {
        console.error('could not read the SVG back; showing it:', err);
        return { name, handle, image: { svg: ensureSvgSize(text) }, why: err.message };
      }
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const source = e === 'png' ? parseOpened(name, null, bytes) : null;
      if (source) return { name, handle, source };
    } catch (err) {
      console.error('no embedded source; showing the image:', err);
    }
    return { name, handle, image: { url: URL.createObjectURL(file) } };
  }
  const text = await file.text();
  if ((e === 'html' || e === 'htm') && !text.includes('plantuml-editor-source:')) {
    const found = await diagramsFromHtml(text);
    const { diagrams } = found;
    const note = unreadNote(found);
    if (!diagrams.length) throw new Error(`found no diagram to read in this page. ${note || 'Use Open web page… to view it'}`);
    if (diagrams.length > 1) return { name, handle: null, choices: diagrams, note };
    const message = `Opened ${name}: ${diagrams[0].how}. ${note}`;
    return { name, handle: null, source: diagrams[0].source, status: { message, kind: found.unread.length ? 'warn' : 'ok' } };
  }
  return { name, handle, source: parseOpened(name, text, null) };
}

function pickViaInput() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = OPEN_ACCEPT;
    input.onchange = () => resolve(input.files?.[0] || null);
    // If the dialog is dismissed there's no reliable event; resolve(null) on focus return.
    window.addEventListener('focus', () => setTimeout(() => resolve(input.files?.[0] || null), 300), { once: true });
    input.click();
  });
}

// Returns { name, handle, source } or null if cancelled. Throws on parse failure.
export async function openFile() {
  if (supportsFS) {
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({ types: OPEN_TYPES, multiple: false });
    } catch (err) {
      if (err.name === 'AbortError') return null;
      throw err;
    }
    return readFileObject(await handle.getFile(), handle);
  }
  const file = await pickViaInput();
  return file ? readFileObject(file, null) : null;
}

const KNOWN_EXT_RE = /\.(puml|plantuml|mmd|txt|md|markdown|json|svg|png|jpe?g|lean|zip|html?)$/i;

// User-typed name -> safe file name with the format's extension. Only a known
// diagram/image extension is replaced, so "v1.2" keeps its dot; path separators
// and characters filesystems reject are dropped.
export function ensureExt(name, ext) {
  const base = String(name || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(KNOWN_EXT_RE, '').trim();
  return `${base || 'diagram'}.${ext}`;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking synchronously can cancel the download in Safari; give it time to start.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function writeHandle(handle, blob) {
  const w = await handle.createWritable();
  await w.write(blob);
  await w.close();
}

// Native save picker (handle returned for a later Save) or download fallback.
// Returns { handle, name, downloaded } or null if the picker was cancelled.
async function saveBlob(blob, name, ext, mime) {
  if (supportsFS) {
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }],
      });
    } catch (err) {
      if (err.name === 'AbortError') return null;
      throw err;
    }
    await writeHandle(handle, blob);
    return { handle, name: handle.name || name, downloaded: false };
  }
  download(blob, name);
  return { handle: null, name, downloaded: true };
}

// Save As: serialize, then saveBlob. Returns { handle, name, ext, format, downloaded }
// or null if cancelled. `downloaded` is true when the browser has no picker and the
// file went straight to the Downloads folder, so the caller can say where it went.
export async function saveFileAs(format, source, server, suggestedName = 'diagram') {
  const { blob, ext, mime } = await serialize(format, source, server, suggestedName);
  const saved = await saveBlob(blob, ensureExt(suggestedName, ext), ext, mime);
  return saved && { ...saved, ext, format };
}

// Export plain text that isn't the editor's document (e.g. generated Lean), with
// no effect on the open file. Returns { name, downloaded } or null if cancelled.
export async function saveTextAs(text, suggestedName, ext, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  return saveBlob(blob, ensureExt(suggestedName, ext), ext, mime);
}

// Save to an existing handle in the given format (true overwrite, no dialog).
export async function saveToHandle(handle, format, source, server) {
  const { blob } = await serialize(format, source, server, handle.name);
  await writeHandle(handle, blob);
}
