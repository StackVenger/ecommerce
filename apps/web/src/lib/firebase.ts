import { getApps, initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  browserSessionPersistence,
  connectAuthEmulator,
  initializeAuth,
  type Auth,
} from 'firebase/auth';

// Public values: they name the project and give no access by themselves.
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let cachedAuth: Auth | null = null;

/** Set up on first use, so pages render without Firebase being configured. */
export function getFirebaseAuth(): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  if (!firebaseConfig.apiKey) {
    throw new Error('Firebase is not configured. Set the NEXT_PUBLIC_FIREBASE_* variables.');
  }
  // The shop has its own login; Firebase's is only needed on the way there,
  // so it is kept for this tab at most.
  cachedAuth = initializeAuth(getApps()[0] ?? initializeApp(firebaseConfig), {
    persistence: browserSessionPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  const emulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL;
  if (emulator) {
    connectAuthEmulator(cachedAuth, emulator, { disableWarnings: true });
  }
  return cachedAuth;
}
