// Pick a folder and read its index.html for the preview. Only the files the page
// refers to are read, so a large folder costs nothing extra. Nothing is uploaded.

import { buildPage } from '../compute/htmlPage.js';
import { pageLinks } from '../compute/pageLinks.js';
import { isPage, linkTarget, navDiagram } from '../compute/navDiagram.js';

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_NAV_PAGES = 50;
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

// Every page at or below the start page's folder, plus any a link reaches.
async function navigation(byPath, start) {
  const siteRoot = start.split('/').slice(0, -1).join('/');
  const queue = [...byPath.keys()].filter((p) => isPage(p) && (!siteRoot || p.startsWith(`${siteRoot}/`))
    && !/(^|\/)node_modules\//.test(p)).sort((a, b) => a.localeCompare(b));
  const wanted = new Set(queue);
  const pages = new Map();
  let bytes = 0;
  for (let i = 0; i < queue.length && i <= MAX_NAV_PAGES; i++) {
    const path = queue[i];
    const file = byPath.get(path);
    bytes += file.size;
    if (bytes > MAX_BYTES) throw new Error(`the site's pages are more than ${MAX_BYTES / 1024 / 1024} MB`);
    const links = pageLinks(await file.text());
    pages.set(path, links);
    for (const { href } of links) {
      const next = linkTarget(href, path, siteRoot, byPath)?.page;
      if (next && !wanted.has(next)) { wanted.add(next); queue.push(next); }
    }
  }
  // Too many pages: hand navDiagram the full count so its message is right.
  for (const path of queue) if (!pages.has(path)) pages.set(path, []);
  return navDiagram({ start, pages });
}

// Returns { folder, name, navigation(), srcdoc, external, missing, empty }, or null if cancelled.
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
  return { folder, name: `${folder}/${pagePath}`, navigation: () => navigation(byPath, pagePath), ...built };
}
