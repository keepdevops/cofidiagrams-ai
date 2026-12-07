// Pick a folder and read its index.html for the preview. Only the files the page
// refers to are read, so a large folder costs nothing extra. Nothing is uploaded.

import { buildPage } from '../compute/htmlPage.js';

const MAX_BYTES = 20 * 1024 * 1024;
const MIME = {
  css: 'text/css', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2',
  ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg',
};

function pickFolder() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

const depth = (p) => p.split('/').length;

// The shallowest index.html outside node_modules.
function choosePage(paths) {
  return paths
    .filter((p) => /(^|\/)index\.html?$/i.test(p) && !/(^|\/)node_modules\//.test(p))
    .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))[0] || null;
}

function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('could not read a file in the folder'));
    reader.readAsDataURL(blob);
  });
}

function folderFiles(byPath) {
  let total = 0;
  const take = (path) => {
    const file = byPath.get(path);
    if (!file) return null;
    total += file.size;
    if (total > MAX_BYTES) throw new Error(`the page uses more than ${MAX_BYTES / 1024 / 1024} MB of files`);
    return file;
  };
  const urls = new Map();
  return {
    text: async (path) => take(path)?.text() ?? null,
    dataUrl: async (path) => {
      if (urls.has(path)) return urls.get(path);
      const file = take(path);
      const type = MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
      const url = file ? await readAsDataUrl(new Blob([file], { type })) : null;
      urls.set(path, url);
      return url;
    },
  };
}

// Returns { folder, name, srcdoc, external, missing, empty }, or null if cancelled.
export async function openWebPage() {
  const picked = await pickFolder();
  if (!picked) return null;
  if (!picked.length) throw new Error('that folder is empty');
  const folder = picked[0].webkitRelativePath.split('/')[0];
  const byPath = new Map(picked.map((f) => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
  const pagePath = choosePage([...byPath.keys()]);
  if (!pagePath) throw new Error(`no index.html in "${folder}"`);
  const files = folderFiles(byPath);
  const built = await buildPage(await files.text(pagePath), pagePath, files);
  return { folder, name: `${folder}/${pagePath}`, ...built };
}
