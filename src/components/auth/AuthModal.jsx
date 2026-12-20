import { useEffect } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import LoginForm from '@/components/auth/LoginForm';
import SignupForm from '@/components/auth/SignupForm';
import { useAuth } from '@/context/AuthContext';
import { useAuthModal } from '@/context/AuthModalContext';

/**
 * The Log in / Sign up popup, mounted once in App. Open it with
 * `useAuthModal().openAuth('login' | 'signup')`.
 *
 * - Stays open until the user is actually signed in, then closes itself - which also covers a
 *   Google popup whose promise never resolves back to us.
 * - Held back while Firebase is still restoring the session, so it never flashes for someone
 *   who is already signed in.
 * - The overlay and panel sit above the site header (z-[102]).
 */
export default function AuthModal() {
  const { open, view, openAuth, closeAuth } = useAuthModal();
  const { user, initializing } = useAuth();

  useEffect(() => {
    if (open && user) closeAuth();
  }, [open, user, closeAuth]);

  return (
    <Dialog open={open && !initializing && !user} onOpenChange={(next) => !next && closeAuth()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[200] bg-black/60 supports-backdrop-filter:backdrop-blur-sm"
        className="z-[201] max-h-[92dvh] gap-0 overflow-y-auto rounded-2xl bg-white p-0 text-black shadow-2xl shadow-black/40 ring-0 sm:max-w-md"
      >
        <DialogTitle className="sr-only">{view === 'signup' ? 'Create your account' : 'Log in'}</DialogTitle>

        <button
          type="button"
          onClick={closeAuth}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 grid size-9 place-items-center rounded-full text-black/50 transition-colors hover:bg-black/5 hover:text-black"
        >
          <X className="size-5" />
        </button>

        {view === 'signup' ? (
          <SignupForm onSuccess={closeAuth} onSwitch={() => openAuth('login')} onClose={closeAuth} />
        ) : (
          <LoginForm onSuccess={closeAuth} onSwitch={() => openAuth('signup')} onClose={closeAuth} />
        )}
      </DialogContent>
    </Dialog>
  );
}
