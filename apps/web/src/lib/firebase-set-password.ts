import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  signInWithCredential,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';

import { firebasePasswordAdded } from './api/auth';
import { ApiClientError } from './api/client';
import { getFirebaseAuth } from './firebase';
import { fromFirebaseError } from './firebase-login';

/** The shopper closed the Google window: nothing went wrong. */
export const GOOGLE_CANCELLED = 'GOOGLE_CANCELLED';

const CANCELLED = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
]);

function hasPassword(user: User): boolean {
  return user.providerData.some((p) => p.providerId === EmailAuthProvider.PROVIDER_ID);
}

async function addPassword(user: User, email: string, password: string): Promise<void> {
  // One that is already there was not set by this customer in the shop, so it
  // is replaced, never kept.
  if (hasPassword(user)) {
    await updatePassword(user, password);
    return;
  }
  try {
    await linkWithCredential(user, EmailAuthProvider.credential(email, password));
  } catch (error) {
    // "In use" by this very account: it has the address through Google.
    const code = (error as { code?: string }).code;
    if (code !== 'auth/email-already-in-use' && code !== 'auth/provider-already-linked') {
      throw error;
    }
    await updatePassword(user, password);
  }
}

/**
 * Give a customer who signs in with Google a password for the same account.
 * They confirm with Google first: it shows that it is really them, and
 * Firebase only accepts a new password shortly after a sign-in.
 */
export async function setPasswordWithGoogle(email: string, password: string): Promise<void> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ login_hint: email });
  try {
    const result = await signInWithPopup(auth, provider);
    const { user } = result;
    const google = GoogleAuthProvider.credentialFromResult(result);
    if (!google) {
      throw new ApiClientError('Please confirm with Google again.', 400, 'NO_CREDENTIAL');
    }
    if (user.email?.toLowerCase() !== email.toLowerCase()) {
      throw new ApiClientError(`Please choose the Google account ${email}.`, 400, 'WRONG_ACCOUNT');
    }
    await addPassword(user, email, password);
    // The shop has to know, or it would refuse the new password. Adding it
    // ended the sign-in above, so the same Google answer signs in once more
    // (no second window): the shop only accepts a token that Google confirmed.
    const again = await signInWithCredential(auth, google);
    await firebasePasswordAdded(await again.user.getIdToken());
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    if (CANCELLED.has(code)) {
      throw new ApiClientError('Google confirmation was cancelled.', 0, GOOGLE_CANCELLED);
    }
    if (code === 'auth/popup-blocked') {
      throw new ApiClientError(
        'Your browser blocked the Google window. Allow popups for this site and try again.',
        400,
        code,
      );
    }
    if (code === 'auth/requires-recent-login' || code === 'auth/user-token-expired') {
      throw new ApiClientError('Please confirm with Google again.', 400, code);
    }
    throw fromFirebaseError(error);
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}
