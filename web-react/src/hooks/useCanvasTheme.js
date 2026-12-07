// Dark/light choice shared by the Graph and Designer screens, saved in the
// browser. Applied as a `theme-light` / `theme-dark` class on each screen's root.

import { useCallback, useState } from 'react';

const KEY = 'plantuml-editor.canvasTheme';

function load() {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch (err) {
    console.error('reading the canvas theme failed:', err);
    return 'dark';
  }
}

export function useCanvasTheme() {
  const [theme, setTheme] = useState(load);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === 'light' ? 'dark' : 'light';
      try { localStorage.setItem(KEY, next); } catch (err) { console.error('saving the canvas theme failed:', err); }
      return next;
    });
  }, []);
  return [theme, toggle];
}

/** The themed canvas color for image exports, read from the element's tokens. */
export function canvasBackground(el) {
  const c = el && getComputedStyle(el).getPropertyValue('--color-panel-2').trim();
  if (!c) console.error('canvas background token missing; exporting without a background');
  return c || undefined;
}
