import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const AuthModalContext = createContext(undefined);

/**
 * Controls the Log in / Sign up popup (see components/auth/AuthModal.jsx). Anything can
 * open it with `openAuth('login' | 'signup')` - the header buttons, the like button, the
 * old /login and /signup URLs (they redirect home and open it).
 *
 * `open` and `view` are separate on purpose: closing only flips `open`, so the popup keeps
 * showing the right form while it plays its exit animation instead of flashing the other one.
 */
export function AuthModalProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('login'); // 'login' | 'signup'

  const openAuth = useCallback((nextView = 'login') => {
    setView(nextView === 'signup' ? 'signup' : 'login');
    setOpen(true);
  }, []);
  const closeAuth = useCallback(() => setOpen(false), []);

  const value = useMemo(() => ({ open, view, openAuth, closeAuth }), [open, view, openAuth, closeAuth]);
  return <AuthModalContext.Provider value={value}>{children}</AuthModalContext.Provider>;
}

export function useAuthModal() {
  const ctx = useContext(AuthModalContext);
  if (!ctx) throw new Error('useAuthModal must be used within an <AuthModalProvider>');
  return ctx;
}
