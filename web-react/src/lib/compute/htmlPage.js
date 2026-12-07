// Turn a web page from a folder into one self-contained, inert document for the
// sandboxed preview frame: its CSS and images become part of it, everything that
// runs or loads from elsewhere is taken out. DOMParser is only used inside
// buildPage (it neither runs scripts nor loads files), so this loads in Node.

import { assetUrl, classifyRef, rewriteCss } from './assetPaths.js';

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
const REMOVE = 'script, base, meta[http-equiv], iframe, frame, frameset, object, embed, applet, area, portal';
// Links would load their target inside the frame, so they cannot be clicked.
const GUARD_CSS = 'a, a * { pointer-events: none !important; }';
const MEDIA = [
  ['img', 'src'], ['source', 'src'], ['video', 'src'], ['video', 'poster'], ['audio', 'src'],
  ['track', 'src'], ['input[type="image"]', 'src'], ['body', 'background'], ['image', 'href'], ['image', 'xlink:href'],
];

const safeStyle = (css) => css.replace(/<\/style/gi, '<\\/style');

async function inlineStyles(doc, pagePath, siteRoot, io) {
  for (const style of doc.querySelectorAll('style')) {
    style.textContent = safeStyle(await rewriteCss(style.textContent, pagePath, io, siteRoot));
  }
  for (const link of doc.querySelectorAll('link')) {
    if (!/(^|\s)stylesheet(\s|$)/i.test(link.getAttribute('rel') || '')) { link.remove(); continue; }
    const media = link.getAttribute('media');
    const href = link.getAttribute('href') || '';
    // The same path as @import, so loops, outside and missing sheets behave alike.
    const css = classifyRef(href) === 'none' || href.includes('"') ? ''
      : await rewriteCss(`@import "${href}";`, pagePath, io, siteRoot);
    const style = doc.createElement('style');
    if (media) style.setAttribute('media', media);
    style.textContent = safeStyle(css);
    link.replaceWith(style);
  }
  for (const el of doc.querySelectorAll('[style]')) {
    el.setAttribute('style', await rewriteCss(el.getAttribute('style'), pagePath, io, siteRoot));
  }
}

async function inlineMedia(doc, pagePath, siteRoot, io) {
  const swap = async (el, attr) => {
    const ref = el.getAttribute(attr);
    if (ref == null || classifyRef(ref) === 'none') return;
    const url = await assetUrl(ref, pagePath, io, siteRoot);
    if (url) el.setAttribute(attr, url);
    else el.removeAttribute(attr);
  };
  for (const [selector, attr] of MEDIA) {
    for (const el of doc.querySelectorAll(selector)) await swap(el, attr);
  }
  // srcset is a list of "url size" entries; one picture is enough for a preview.
  for (const el of doc.querySelectorAll('[srcset]')) {
    const first = el.getAttribute('srcset').trim().split(/\s+/)[0].replace(/,$/, '');
    el.removeAttribute('srcset');
    if (!el.getAttribute('src') && first) { el.setAttribute('src', first); await swap(el, 'src'); }
  }
}

function disarm(doc) {
  doc.querySelectorAll(REMOVE).forEach((el) => el.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const { name } of [...el.attributes]) {
      if (/^on/i.test(name) || name === 'ping' || name === 'target') el.removeAttribute(name);
    }
  }
  doc.querySelectorAll('a').forEach((a) => a.setAttribute('tabindex', '-1'));
}

// True when there is nothing to look at: the page builds itself with scripts.
function isEmpty(doc) {
  const body = doc.body.cloneNode(true);
  body.querySelectorAll('style, template').forEach((el) => el.remove());
  return !body.textContent.trim()
    && !body.querySelector('img, svg, video, button, select, textarea, input:not([type="hidden"]), hr, table');
}

function addHead(doc) {
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', CSP);
  const guard = doc.createElement('style');
  guard.textContent = GUARD_CSS;
  doc.head.prepend(charset, csp, guard);
}

// files: { text(path), dataUrl(path) } → null when the folder has no such file.
// Returns { srcdoc, external, missing, empty }.
export async function buildPage(html, pagePath, files) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const seen = { external: new Set(), missing: new Set() };
  const io = { text: files.text, dataUrl: files.dataUrl, note: (kind, ref) => seen[kind].add(ref) };
  const siteRoot = pagePath.split('/').slice(0, -1).join('/');
  disarm(doc);
  await inlineStyles(doc, pagePath, siteRoot, io);
  await inlineMedia(doc, pagePath, siteRoot, io);
  const empty = isEmpty(doc);
  addHead(doc);
  return {
    srcdoc: `<!doctype html>\n${doc.documentElement.outerHTML}`,
    external: seen.external.size,
    missing: seen.missing.size,
    empty,
  };
}
