// The ☀ Light / ☾ Dark button in the Graph and Designer bars.
export default function ThemeToggle({ theme, onToggle }) {
  const light = theme === 'light';
  return (
    <button type="button" onClick={onToggle} title={light ? 'Switch this screen to dark' : 'Switch this screen to light'}>
      {light ? '☾ Dark' : '☀ Light'}
    </button>
  );
}
