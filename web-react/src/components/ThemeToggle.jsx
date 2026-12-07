// The header's ☀ Light / ☾ Dark button: themes the whole app, diagrams included.
import { useTheme } from '../hooks/useTheme.js';
import { toggleTheme } from '../lib/data/themeStore.js';

export default function ThemeToggle() {
  const light = useTheme() === 'light';
  return (
    <button type="button" onClick={toggleTheme} title={light ? 'Switch to dark' : 'Switch to light'}>
      {light ? '☾ Dark' : '☀ Light'}
    </button>
  );
}
