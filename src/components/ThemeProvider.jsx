import { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'juowmusic-theme';
const MODES = ['light', 'dark', 'default'];
const ThemeContext = createContext(null);

/**
 * Was a one-shot effect that only ever set the `.dark` class once at
 * startup, with `setTheme`/`toggleTheme` exported as free functions no UI
 * ever actually called - there was no toggle anywhere in the app. Now a
 * real context: Settings > Appearance reads `theme` to highlight the
 * active option and calls `setTheme` to switch it, and the change is
 * still mirrored onto `<html class="dark">` (and persisted) so Tailwind's
 * `dark:` variant keeps working exactly as it did before for anything
 * already using it (mainly the shadcn/ui primitives in components/ui,
 * which are built on the light/dark CSS variables in index.css).
 *
 * Modes: light | dark | default (frosted glass over a blurred cover/gradient).
 *
 * Scope: light mode re-skins Home, Explore and Profile (their header, footer
 * and surfaces, via the `.themed` tokens in index.css). /lyrics and /artist
 * keep their own song/artist-colored header and footer, and the audio player
 * stays dark in both modes.
 */
export default function ThemeProvider({ children, defaultTheme = 'dark' }) {
  const [theme, setThemeState] = useState(() => {
    if (typeof window === 'undefined') return defaultTheme;
    const saved = localStorage.getItem(STORAGE_KEY);
    return MODES.includes(saved) ? saved : defaultTheme;
  });

  useEffect(() => {
    // 'default' is the frosted-glass look: dark colours (so `.dark` stays on for
    // everything that already keys off it) plus `.glass` for the blurred backdrop
    // and translucent surfaces.
    document.documentElement.classList.toggle('dark', theme !== 'light');
    document.documentElement.classList.toggle('glass', theme === 'default');
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  const setTheme = (next) => setThemeState(MODES.includes(next) ? next : 'dark');
  // Admin's single button: light <-> dark (from the glass look it goes to light).
  const toggleTheme = () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  // Ctrl+M: light -> dark -> default (glass) -> light ...
  const cycleTheme = () => setThemeState((prev) => MODES[(MODES.indexOf(prev) + 1) % MODES.length]);

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme !== 'light', isGlass: theme === 'default', setTheme, toggleTheme, cycleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
