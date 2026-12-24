import { ForbiddenException, HttpStatus, UnauthorizedException } from '@nestjs/common';

import type { auth } from 'firebase-admin';

/** Sign-in methods the shop accepts, by Firebase's name for them. */
const PROVIDERS: Record<string, string> = {
  'google.com': 'GOOGLE',
  'facebook.com': 'FACEBOOK',
  password: 'PASSWORD',
};

/** A Firebase login older than this has to be done again. */
const MAX_SIGN_IN_AGE_S = 60 * 60;
const MAX_NAME_LENGTH = 50;

export interface FirebaseProfile {
  uid: string;
  provider: string;
  email: string;
  firstName: string;
  lastName: string;
  avatar?: string;
}

/**
 * Who a verified Firebase token stands for. Only what Firebase vouches for:
 * a confirmed email address and an allowed sign-in method.
 */
export function readFirebaseToken(
  token: auth.DecodedIdToken,
  { passwordLogin, now = Date.now() }: { passwordLogin: boolean; now?: number },
): FirebaseProfile {
  const provider = PROVIDERS[token.firebase?.sign_in_provider ?? ''];
  if (!provider || (provider === 'PASSWORD' && !passwordLogin)) {
    throw new UnauthorizedException('This sign-in method is not available');
  }
  if (now / 1000 - token.auth_time > MAX_SIGN_IN_AGE_S) {
    throw new UnauthorizedException({
      statusCode: HttpStatus.UNAUTHORIZED,
      message: 'Please sign in again.',
      errorCode: 'SIGN_IN_AGAIN',
    });
  }
  // Without this, registering with someone else's address in Firebase would
  // be enough to get into their account here.
  if (!token.email || token.email_verified !== true) {
    throw new ForbiddenException({
      statusCode: HttpStatus.FORBIDDEN,
      message: 'Please confirm your email address first.',
      errorCode: 'EMAIL_NOT_VERIFIED',
    });
  }
  return {
    uid: token.uid,
    provider,
    email: token.email.trim().toLowerCase(),
    ...splitName(typeof token.name === 'string' ? token.name : ''),
    avatar: token.picture,
  };
}

/** "Md Rahim Uddin" → first "Md Rahim", last "Uddin". */
export function splitName(name: string): { firstName: string; lastName: string } {
  const words = name.split(/\s+/).filter(Boolean);
  const last = words.length > 1 ? (words.pop() ?? '') : '';
  return {
    firstName: (words.join(' ') || 'Customer').slice(0, MAX_NAME_LENGTH),
    lastName: last.slice(0, MAX_NAME_LENGTH),
  };
}
