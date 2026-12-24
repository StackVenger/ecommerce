import type { Prisma } from '@prisma/client';

/**
 * The `accounts` row that says a customer's password is kept by Firebase.
 * With it, the password hash in `users` (if any) is no longer accepted.
 */
export const PASSWORD_PROVIDER = 'PASSWORD';

/** What an unconfirmed account loses when the owner of its address appears. */
export const UNCONFIRMED_LOGINS_REMOVED = {
  password: null,
  resetToken: null,
  resetTokenExp: null,
  verifyToken: null,
  verifyTokenExp: null,
} as const;

const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

export function isStaff(user: { role: string }): boolean {
  return STAFF_ROLES.has(user.role);
}

/** Link a customer to their Firebase account and hand the password over. */
export function firebasePasswordLink(userId: string, uid: string): Prisma.AccountUpsertArgs {
  return {
    where: {
      provider_providerAccountId: { provider: PASSWORD_PROVIDER, providerAccountId: uid },
    },
    create: { userId, type: 'credentials', provider: PASSWORD_PROVIDER, providerAccountId: uid },
    update: { userId },
  };
}
