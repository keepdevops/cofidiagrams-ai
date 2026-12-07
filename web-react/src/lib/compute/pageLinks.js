// The ways one page leads to another without scripts: links, form targets and a
// meta refresh. DOMParser neither runs nor loads anything.

const text = (el) => (el.textContent || '').trim() || el.getAttribute('aria-label')
  || el.querySelector('img[alt]')?.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('alt') || '';

export function pageLinks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = [];
  const add = (href, label) => { if (href != null) links.push({ href, label }); };
  doc.querySelectorAll('a[href], area[href]').forEach((el) => add(el.getAttribute('href'), text(el)));
  doc.querySelectorAll('form').forEach((form) => {
    const button = form.querySelector('button:not([type="button"]):not([type="reset"]), input[type="submit"]');
    const label = button?.textContent.trim() || button?.getAttribute('value') || 'submit';
    add(form.getAttribute('action'), label);
    form.querySelectorAll('[formaction]').forEach((el) => add(el.getAttribute('formaction'), el.textContent.trim() || el.getAttribute('value') || 'submit'));
  });
  doc.querySelectorAll('meta[http-equiv="refresh" i]').forEach((el) => {
    const m = /url\s*=\s*['"]?([^'"]+)/i.exec(el.getAttribute('content') || '');
    if (m) add(m[1].trim(), '');
  });
  return links;
}
