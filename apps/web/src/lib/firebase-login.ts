import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';

import { ApiClientError } from './api/client';
import { getFirebaseAuth } from './firebase';

/** The account exists, but its email address isn't confirmed yet. */
export const EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED';

/** The address belongs to a customer who didn't set this password. */
export const EXISTING_ACCOUNT = 'EXISTING_ACCOUNT';

/** Firebase's error as one the forms already know how to show. */
export function fromFirebaseError(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  if (error instanceof ApiClientError || typeof code !== 'string') {
    return error;
  }
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-email':
      return new ApiClientError('Invalid email or password', 401, code);
    case 'auth/user-disabled':
      return new ApiClientError(
        'Your account has been deactivated. Please contact us to reactivate it.',
        403,
        code,
      );
    case 'auth/too-many-requests':
      return new ApiClientError(
        'Too many attempts. Please wait a few minutes and try again.',
        429,
        code,
      );
    case 'auth/email-already-in-use':
      return new ApiClientError(
        'This email is already registered. If you signed up with Google, please use "Continue with Google" instead. Otherwise sign in with your password, or reset it.',
        409,
        code,
      );
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return new ApiClientError('Please choose a stronger password.', 400, code);
    case 'auth/network-request-failed':
      return new ApiClientError(
        'No connection. Please check your internet and try again.',
        0,
        code,
      );
    default:
      return new ApiClientError('That did not work. Please try again.', 500, code);
  }
}

/**
 * Check the password with Firebase and return the proof for the shop's API.
 * An unconfirmed email stops here; the Firebase login is kept so the next
 * page can send the email again.
 */
export async function passwordIdToken(email: string, password: string): Promise<string> {
  try {
    const { user } = await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
    if (!user.emailVerified) {
      throw new ApiClientError('Please confirm your email address first.', 403, EMAIL_NOT_VERIFIED);
    }
    return await user.getIdToken();
  } catch (error) {
    throw fromFirebaseError(error);
  }
}

/** Create the account and send the confirmation email. */
export async function registerWithFirebase(values: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}): Promise<{ verificationEmailSent: boolean }> {
  let user: User;
  try {
    ({ user } = await createUserWithEmailAndPassword(
      getFirebaseAuth(),
      values.email.trim(),
      values.password,
    ));
  } catch (error) {
    throw fromFirebaseError(error);
  }
  // The account exists from here on: a problem below must not look like a
  // failed registration.
  await updateProfile(user, {
    displayName: `${values.firstName.trim()} ${values.lastName.trim()}`.trim(),
  }).catch(() => undefined);
  try {
    await sendEmailVerification(user);
    return { verificationEmailSent: true };
  } catch {
    return { verificationEmailSent: false };
  }
}

/** Forget the Firebase login; the shop's own login stays. */
export async function leaveFirebase(): Promise<void> {
  await signOut(getFirebaseAuth()).catch(() => undefined);
}
