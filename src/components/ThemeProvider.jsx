import { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'juowmusic-theme';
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
 * Scope: light mode re-skins Home, Explore and Profile (their header, footer
 * and surfaces, via the `.themed` tokens in index.css). /lyrics and /artist
 * keep their own song/artist-colored header and footer, and the audio player
 * stays dark in both modes.
 */
export default function ThemeProvider({ children, defaultTheme = 'dark' }) {
  const [theme, setThemeState] = useState(() => {
    if (typeof window === 'undefined') return defaultTheme;
    return localStorage.getItem(STORAGE_KEY) ?? defaultTheme;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  const setTheme = (next) => setThemeState(next === 'dark' ? 'dark' : 'light');
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
