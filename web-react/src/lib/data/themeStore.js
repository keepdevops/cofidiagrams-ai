// The app-wide dark/light choice: saved in the browser and applied as a
// `theme-dark` / `theme-light` class on <html>, so every CSS token follows it.

// Key kept from when only Graph / Designer had the switch, so the choice carries over.
const KEY = 'plantuml-editor.canvasTheme';
const listeners = new Set();

function load() {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch (err) {
    console.error('reading the theme failed:', err);
    return 'dark';
  }
}

const hasDom = typeof document !== 'undefined';
let theme = hasDom ? load() : 'dark';

function apply() {
  document.documentElement.classList.remove('theme-dark', 'theme-light');
  document.documentElement.classList.add(`theme-${theme}`);
}
if (hasDom) apply();

export const getTheme = () => theme;

export function subscribeTheme(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toggleTheme() {
  theme = theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(KEY, theme); } catch (err) { console.error('saving the theme failed:', err); }
  apply();
  listeners.forEach((listener) => listener());
}

/** A color token's current value, for output CSS can't reach (renders, exports). */
export function themeToken(name, el) {
  if (!hasDom) return undefined;
  const value = getComputedStyle(el || document.documentElement).getPropertyValue(name).trim();
  if (!value) console.error(`theme token ${name} is missing`);
  return value || undefined;
}
