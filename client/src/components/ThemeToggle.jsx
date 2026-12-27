import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';

const STORAGE_KEY = 'krikbuzz:theme';
const THEME_COLOURS = { dark: '#050607', light: '#0b4a2b' };

// Dark (the default) or light. The choice is saved on this device; index.html applies it before the
// first paint. The colours themselves are in index.css.
export default function ThemeToggle() {
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
  const next = theme === 'dark' ? 'light' : 'dark';

  const toggle = () => {
    if (next === 'light') document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEME_COLOURS[next]);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // private mode: the theme still changes for this visit
    }
    setTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className="grid size-9 place-items-center rounded-xl border border-ink-700 text-ink-300 transition-colors hover:border-neon-400/60 hover:text-white"
    >
      {theme === 'dark' ? <Sun aria-hidden="true" className="size-4" /> : <Moon aria-hidden="true" className="size-4" />}
    </button>
  );
}
