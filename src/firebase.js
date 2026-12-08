import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyCvdpH41WmqRCeAri0CU6XXRecDIhbDlBk',
  authDomain: 'juowmusic.firebaseapp.com',
  projectId: 'juowmusic',
  storageBucket: 'juowmusic.firebasestorage.app',
  messagingSenderId: '466598925021',
  appId: '1:466598925021:web:ee0ede41f74255ee5f0134',
  measurementId: 'G-7Y82G30JPL',
};

const app = initializeApp(firebaseConfig);

// Firebase App Check: Firestore / Auth only answer requests that come from this
// real web app (proved with reCAPTCHA v3), not from scripts reusing the public
// API key. Enabled when VITE_RECAPTCHA_SITE_KEY is set; start with monitoring
// in the Firebase console and only switch on enforcement once the "verified"
// share of traffic is ~100 %. Local dev uses a debug token (see docs/SECURITY_HARDENING.md).
const recaptchaKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
if (recaptchaKey) {
  if (import.meta.env.DEV) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(recaptchaKey), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
// Backs the admin dashboard's Songs/Artists CRUD (see src/lib/adminData.js).
export const db = getFirestore(app);

export default app;
