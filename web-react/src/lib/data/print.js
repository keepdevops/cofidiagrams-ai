// Print only the diagram: its SVG goes into a hidden, same-origin iframe holding
// nothing else, sized to fit the page, and that frame's print dialog is opened.
// The iframe is removed once printing is done (afterprint, or a fallback timer).

const CLEANUP_MS = 60_000;

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The whole print document: the SVG scaled to the page, the file name as title
// (browsers use it for "Save as PDF"). No app styles, no colours of its own.
export function printableHtml(svg, title) {
  if (!svg || !svg.includes('<svg')) throw new Error('nothing rendered to print');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title || 'diagram')}</title>
<style>
  @page { margin: 12mm; }
  html, body { margin: 0; padding: 0; }
  body { display: flex; justify-content: center; }
  svg { max-width: 100%; max-height: 100vh; width: auto; height: auto; }
</style></head><body>${svg}</body></html>`;
}

// Opens the browser's print dialog for `svg`. Throws when it can't be printed.
export async function printDiagram(svg, title) {
  const html = printableHtml(svg, title);
  const frame = document.createElement('iframe');
  frame.className = 'cari-print-frame';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) { frame.remove(); throw new Error('the browser blocked the print frame'); }
  win.document.open();
  win.document.write(html);
  win.document.close();
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const returnTo = document.activeElement;
  const cleanup = () => frame.remove();
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, CLEANUP_MS);
  win.focus();
  try {
    win.print(); // Chrome/Firefox block here until the dialog closes; Safari doesn't
  } finally {
    // Focus back to the app, or ⌘S / ⌘P would go to the hidden frame afterwards.
    // When nothing focusable was active (body, or the closed File menu's button),
    // move focus out of the frame back to the app window itself.
    if (returnTo instanceof HTMLElement && returnTo !== document.body && returnTo.isConnected) returnTo.focus();
    else { win.blur(); frame.blur(); window.focus(); }
  }
}
