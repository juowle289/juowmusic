import { signInAnonymously } from 'firebase/auth';
import { auth } from '@/firebase';

/**
 * Returns the current Firebase user, silently creating an ANONYMOUS one if
 * nobody is signed in. Listening-party hosting and chat use it so every room
 * and message belongs to a real (if nameless) account that Firestore rules can
 * check, without forcing a visitor to register. Anonymous accounts are hidden
 * from the rest of the UI (AuthContext treats them as "signed out").
 *
 * Needs the "Anonymous" sign-in provider enabled in Firebase Console ->
 * Authentication -> Sign-in method. Resolves to null if that isn't the case.
 */
export async function ensureFirebaseUser() {
  if (auth.currentUser) return auth.currentUser;
  try {
    return (await signInAnonymously(auth)).user;
  } catch {
    return null;
  }
}
