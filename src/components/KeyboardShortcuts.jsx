import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/components/ThemeProvider';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { FOCUS_SEARCH_EVENT, SHORTCUTS, SHOW_SHORTCUTS_EVENT } from '@/lib/shortcuts';

export function Kbd({ children }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded-[3px] border border-ui-fg/25 bg-ui-fg/[0.06] px-1.5 py-0.5 font-mono text-[0.7rem] font-semibold text-ui-fg">
      {children}
    </kbd>
  );
}

/** One row of the shortcut list: label on the left, keys on the right. */
export function ShortcutRow({ item }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2.5">
      <span className="text-sm">{item.label}</span>
      <span className="flex items-center gap-1">
        {item.keys.map((k, i) => (
          <span key={k} className="flex items-center gap-1">
            {i > 0 && <span className="text-xs opacity-40">+</span>}
            <Kbd>{k}</Kbd>
          </span>
        ))}
      </span>
    </li>
  );
}

const THEME_ORDER = ['light', 'dark', 'default'];
const THEME_NAMES = { light: 'Light', dark: 'Dark', default: 'Default (glass)' };

const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/**
 * Registers the global shortcuts and renders the help dialog (opened with "?"
 * or from the account menu). Plain-key shortcuts are ignored while typing in a
 * field; Ctrl+K and Ctrl+I work everywhere.
 */
export default function KeyboardShortcuts() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { theme, cycleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    let timer;
    const say = (text) => {
      setToast(text);
      clearTimeout(timer);
      timer = setTimeout(() => setToast(''), 1600);
    };

    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key;

      if (mod && !e.altKey && key.toLowerCase() === 'k') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT));
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key.toLowerCase() === 'm') {
        e.preventDefault();
        cycleTheme();
        say(`Theme: ${THEME_NAMES[THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length]]}`);
        return;
      }
      if (mod && !e.altKey && key.toLowerCase() === 'i') {
        e.preventDefault();
        navigate(user ? '/profile?tab=settings' : '/login');
        return;
      }
      if (mod || e.altKey || isTyping(e.target)) return;
      if (e.target.closest?.('[role="dialog"]') && key !== 'Escape' && key !== '?') return;

      if (key === 'Escape') setOpen(false);
      else if (key === '/') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT));
      } else if (key === '?') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (key.toLowerCase() === 'f' && !e.shiftKey) {
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (key === '-') {
        e.preventDefault();
        usePlayerStore.getState().toggleCrossfade();
        say(`Crossfade ${usePlayerStore.getState().crossfadeEnabled ? 'on' : 'off'}`);
      } else if (key === '.') {
        e.preventDefault();
        usePlayerStore.getState().toggleMini();
      }
    };

    const onShow = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(SHOW_SHORTCUTS_EVENT, onShow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(SHOW_SHORTCUTS_EVENT, onShow);
    };
  }, [navigate, user, theme, cycleTheme]);

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-[400] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Keyboard shortcuts"
              className="w-full max-w-md rounded-[4px] border border-ui-fg/15 bg-ui p-6 text-ui-fg shadow-2xl"
              initial={{ y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 12, opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-[family-name:var(--font-anton)] text-xl tracking-wide">
                  <Keyboard className="size-5" /> Keyboard shortcuts
                </h2>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 opacity-60 hover:opacity-100">
                  <X className="size-5" />
                </button>
              </div>
              <ul className="divide-y divide-ui-fg/10">
                {SHORTCUTS.map((s) => (
                  <ShortcutRow key={s.label} item={s} />
                ))}
              </ul>
              <p className="mt-4 text-xs opacity-50">Single-key shortcuts are paused while you are typing in a field.</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {toast && (
        <div role="status" className="fixed bottom-24 left-1/2 z-[400] -translate-x-1/2 rounded-[3px] bg-ui-fg px-3 py-1.5 text-xs font-semibold text-ui shadow-lg">
          {toast}
        </div>
      )}
    </>
  );
}
