import { createContext, useContext, useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAdditionalUserInfo,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateEmail as firebaseUpdateEmail,
  updatePassword as firebaseUpdatePassword,
  updateProfile,
} from 'firebase/auth';
import emailjs from '@emailjs/browser';
import { auth } from '@/firebase';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { useCollectionsStore } from '@/lib/collectionsStore';
import { syncUserProfile } from '@/lib/userProfileSync';
import { getFriendlyAuthError } from '@/utils/authErrors';
import { EMAILJS_PUBLIC_KEY, EMAILJS_SERVICE_ID, EMAILJS_WELCOME_TEMPLATE_ID } from '@/config/emailjs';

const AuthContext = createContext(undefined);

/** Asks api/delete-account.js to erase the account's data. Throws unless the server confirms, so the
 * Auth user is never removed while its data is left behind. */
async function eraseAccountData(firebaseUser) {
  const token = await firebaseUser.getIdToken(true); // fresh auth_time from the re-authentication
  let res;
  try {
    res = await fetch('/api/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('Could not reach the server, so your account was not deleted. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(`Your account was not deleted (some data may remain). ${data.error || `Server error ${res.status}.`} Please try again.`);
  }
}

/**
 * Wraps the Firebase `User` object in a plain, React-friendly snapshot.
 * `onAuthStateChanged` fires with the live SDK instance on sign-in/out, but
 * profile-only changes (updateProfile/updateEmail) don't retrigger it - so
 * `refreshUser()` below calls this again to force a fresh object reference
 * and get components to re-render with the new displayName/email.
 */
function toUserSnapshot(firebaseUser) {
  // Anonymous accounts (created silently for listening-party rooms/chat, see
  // lib/ensureAuth.js) count as "signed out" everywhere in the UI.
  if (!firebaseUser || firebaseUser.isAnonymous) return null;
  const { uid, email, displayName, photoURL, emailVerified, providerData } = firebaseUser;
  return { uid, email, displayName, photoURL, emailVerified, providers: (providerData ?? []).map((p) => p.providerId) };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    // Keeps the logged-in user in sync across the whole app, and restores
    // the session automatically on page reload (no more losing login state
    // on F5 - Firebase persists the session in IndexedDB itself).
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(toUserSnapshot(firebaseUser));
      setInitializing(false);
      syncUserProfile(firebaseUser);
    });
    return unsubscribe;
  }, []);

  function refreshUser() {
    setUser(toUserSnapshot(auth.currentUser));
    syncUserProfile(auth.currentUser); // keep the admin-visible mirror current after profile edits
  }

  async function register(email, password, username) {
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      if (username) {
        await updateProfile(credential.user, { displayName: username });
      }
      refreshUser();
      setUser(toUserSnapshot(auth.currentUser));
      sendWelcomeEmail(username || email, email);
      // Best-effort: ask them to confirm the address (Profile shows a reminder
      // + resend button until they do).
      sendEmailVerification(credential.user).catch(() => {});
      return credential.user;
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  /**
   * Fire-and-forget welcome email via EmailJS. Deliberately not awaited by
   * `register()` and its own failure is only logged - a flaky/misconfigured
   * email send should never block someone from finishing sign-up.
   */
  function sendWelcomeEmail(toName, toEmail) {
    emailjs
      .send(
        EMAILJS_SERVICE_ID,
        EMAILJS_WELCOME_TEMPLATE_ID,
        { to_name: toName, to_email: toEmail },
        { publicKey: EMAILJS_PUBLIC_KEY },
      )
      .catch((error) => {
        console.error('[juowmusic] Welcome email failed to send:', error);
      });
  }

  async function login(email, password) {
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      setUser(toUserSnapshot(credential.user));
      return credential.user;
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  async function loginWithGoogle() {
    try {
      const provider = new GoogleAuthProvider();
      const credential = await signInWithPopup(auth, provider);
      setUser(toUserSnapshot(credential.user));
      if (getAdditionalUserInfo(credential)?.isNewUser) {
        sendWelcomeEmail(credential.user.displayName || credential.user.email, credential.user.email);
      }
      return credential.user;
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  async function logout() {
    try {
      await signOut(auth);
      setUser(null);
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  async function resetPassword(email) {
    try {
      // Plain call, no actionCodeSettings: the emailed link uses
      // Firebase's own default hosted "reset your password" page
      // (`<project>.firebaseapp.com/__/auth/action`). Good enough for now
      // - a matching-branded in-app page can be built later without
      // touching this call again (it's just an actionCodeSettings.url
      // away).
      await sendPasswordResetEmail(auth, email);
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  /**
   * Firebase requires a "recent" login before letting an account change its
   * email or password. Since the settings form already asks for the current
   * password, we use it to silently re-authenticate right before a sensitive
   * update instead of forcing the user through a full re-login.
   */
  async function reauthenticate(currentPassword) {
    if (!auth.currentUser?.email) {
      throw new Error('No active session found. Please log in again.');
    }
    try {
      const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  /** Updates display name / email / password on the current account. Pass
   * only the fields that changed - untouched ones are skipped. */
  async function updateUserProfile({ username, email, newPassword }) {
    if (!auth.currentUser) {
      throw new Error('No active session found. Please log in again.');
    }
    try {
      if (username !== undefined && username !== auth.currentUser.displayName) {
        await updateProfile(auth.currentUser, { displayName: username });
      }
      if (email !== undefined && email !== auth.currentUser.email) {
        await firebaseUpdateEmail(auth.currentUser, email);
      }
      if (newPassword) {
        await firebaseUpdatePassword(auth.currentUser, newPassword);
      }
      refreshUser();
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  /** Re-sends the "confirm your email" message. */
  async function sendVerification() {
    if (!auth.currentUser) throw new Error('No active session found. Please log in again.');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (error) {
      throw new Error(getFriendlyAuthError(error));
    }
  }

  /**
   * Permanently deletes the signed-in account: re-authenticates first (the
   * password for email accounts, a Google popup for Google accounts), has the
   * server erase the account's data (history, imports, collections, activity,
   * profile, room presence), then deletes the Firebase Auth user itself.
   * Comments already posted are left in place.
   */
  async function deleteAccount(password) {
    const current = auth.currentUser;
    if (!current) throw new Error('No active session found. Please log in again.');
    try {
      if (current.providerData.some((p) => p.providerId === 'password')) {
        await reauthenticate(password);
      } else {
        await reauthenticateWithPopup(current, new GoogleAuthProvider());
      }
      usePlayerStore.getState().setPlaying(false); // no new history while it is being erased
      await eraseAccountData(current);
      await deleteUser(current);
      useCollectionsStore.getState().forgetUser(current.uid); // and the playlists cached on this device
      setUser(null);
    } catch (error) {
      throw new Error(error?.message?.startsWith('Firebase') ? getFriendlyAuthError(error) : error.message || getFriendlyAuthError(error));
    }
  }

  const value = {
    user,
    initializing,
    register,
    login,
    loginWithGoogle,
    logout,
    resetPassword,
    reauthenticate,
    updateUserProfile,
    sendVerification,
    deleteAccount,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an <AuthProvider>');
  return ctx;
}
