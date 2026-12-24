import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import { codeOf, FirebaseAdminService, FirebaseRequestError } from './firebase-admin.service';
import {
  firebasePasswordLink,
  isStaff,
  PASSWORD_PROVIDER,
  UNCONFIRMED_LOGINS_REMOVED,
} from './password-account';
import { PrismaService } from '../../prisma/prisma.service';
import { accountDeactivatedError } from '../account-deactivated';
import { SessionsService } from '../sessions.service';

/** How fresh the Google sign-in behind a first password must be. */
const CONFIRMED_WITHIN_S = 5 * 60;

interface PasswordOwner {
  id: string;
  role: string;
  password: string | null;
  firebaseUid: string | null;
}

/**
 * Passwords kept by Firebase. Changes go through here, not straight from the
 * browser to Firebase, so that every login in the shop ends with them.
 */
@Injectable()
export class FirebasePasswordService {
  private readonly logger = new Logger(FirebasePasswordService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly firebase: FirebaseAdminService,
  ) {}

  get enabled(): boolean {
    return this.firebase.passwordLogin;
  }

  /**
   * Whether this account's password is kept by Firebase; with `uid`, by
   * exactly that Firebase account.
   */
  async holdsPassword(userId: string, uid?: string): Promise<boolean> {
    if (!this.enabled) {
      return false;
    }
    const link = await this.prisma.account.findFirst({
      where: {
        userId,
        provider: PASSWORD_PROVIDER,
        ...(uid ? { providerAccountId: uid } : {}),
      },
      select: { id: true },
    });
    return link !== null;
  }

  /**
   * Whether a password this person sets now belongs in Firebase. Not for
   * staff and customers who still sign in with the shop's own password.
   */
  async setsPasswordInFirebase(user: PasswordOwner): Promise<boolean> {
    if (!this.enabled || !user.firebaseUid) {
      return false;
    }
    return !user.password || (await this.holdsPassword(user.id));
  }

  /**
   * Send the reset email for accounts Firebase keeps, including people who
   * registered but never confirmed their email (no customer yet). Returns
   * false when the shop's own reset email is the right one.
   */
  async sendReset(email: string, user: { id: string } | null): Promise<boolean> {
    if (!this.enabled) {
      return false;
    }
    // Customers without a password there (they use Google) get the shop's
    // email too: a password set on Firebase's own page isn't known here.
    if (user && !(await this.holdsPassword(user.id))) {
      return false;
    }
    try {
      await this.firebase.sendPasswordReset(email);
    } catch (error) {
      // Never tell the visitor: it would show which emails have an account.
      const reason = error instanceof FirebaseRequestError ? error.code : 'unreachable';
      if (reason !== 'EMAIL_NOT_FOUND') {
        this.logger.error(`Firebase did not send a password reset email: ${reason}`);
      }
    }
    return true;
  }

  /** Finish a reset with the code from Firebase's email. */
  async resetWithCode(code: string, newPassword: string): Promise<{ message: string }> {
    if (!this.enabled) {
      throw new BadRequestException('Firebase authentication is not configured');
    }
    const email = await this.asked(() => this.firebase.readResetCode(code));
    const account = await this.firebase.findByEmail(email);
    if (!account) {
      throw invalidLink();
    }
    const customer = await this.customerOf(account.uid, email);
    if (customer && customer.status !== 'ACTIVE') {
      throw await accountDeactivatedError(this.prisma);
    }

    // First, so that no old login outlives the change if a later step fails.
    if (customer) {
      await this.sessions.endAll(customer.id);
    }
    await this.asked(() => this.firebase.redeemResetCode(code, newPassword));
    if (customer) {
      if (!customer.emailVerified) {
        // Made by someone who never showed they own the address: no other way
        // in may stay.
        await this.prisma.account.deleteMany({ where: { userId: customer.id } });
      }
      // Rows of an earlier Firebase account must not open this one again.
      await this.prisma.account.deleteMany({
        where: {
          userId: customer.id,
          provider: PASSWORD_PROVIDER,
          providerAccountId: { not: account.uid },
        },
      });
      await this.handOver(customer.id, account.uid, {
        emailConfirmed: true,
        dropPhone: !customer.emailVerified,
      });
      this.logger.log(`Password reset completed for user: ${customer.id}`);
    }
    return {
      message: 'Password has been reset successfully. Please login with your new password.',
    };
  }

  async change(
    user: PasswordOwner & { firebaseUid: string; email: string },
    currentPassword: string | undefined,
    newPassword: string,
  ): Promise<void> {
    if (!(await this.holdsPassword(user.id))) {
      // A first password needs the owner's Google sign-in (passwordAdded), so
      // that an open browser alone is not enough to add one.
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Please confirm with Google to set a password.',
        errorCode: 'CONFIRM_WITH_GOOGLE',
      });
    }
    if (!currentPassword) {
      throw new BadRequestException('Current password is required');
    }
    if (!(await this.asked(() => this.firebase.checkPassword(user.email, currentPassword)))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('New password must be different from the current password.');
    }
    await this.setPassword(user.id, user.firebaseUid, newPassword);
  }

  /**
   * A customer who signs in with Google has added a password to the same
   * Firebase account. The token must be from Google, moments ago, and for
   * the account of the person signed in here.
   */
  async passwordAdded(userId: string, idToken: string): Promise<void> {
    if (!this.enabled) {
      throw new BadRequestException('Firebase authentication is not configured');
    }
    const token = await this.firebase.verify(idToken).catch((error: unknown) => {
      throw error instanceof HttpException
        ? error
        : new UnauthorizedException('Invalid Firebase token');
    });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firebaseUid: true },
    });
    const age = Date.now() / 1000 - token.auth_time;
    if (
      !user?.firebaseUid ||
      token.uid !== user.firebaseUid ||
      token.firebase?.sign_in_provider !== 'google.com' ||
      age > CONFIRMED_WITHIN_S ||
      !token.email ||
      !(await this.firebase.providerHasEmail(token.uid, token.email))
    ) {
      throw new BadRequestException('Please confirm with the Google account you sign in with.');
    }
    if (!(await this.firebase.hasPassword(token.uid))) {
      throw new BadRequestException('No password was set. Please try again.');
    }
    await this.handOver(userId, token.uid);
    this.logger.log(`Password added for user: ${userId}`);
  }

  /** Save a new password in Firebase and sign the person out everywhere. */
  async setPassword(userId: string, uid: string, newPassword: string): Promise<void> {
    await this.sessions.endAll(userId);
    try {
      await this.firebase.updateUser(uid, { password: newPassword });
    } catch (error) {
      const code = codeOf(error);
      if (code === 'auth/invalid-password' || code === 'auth/password-does-not-meet-requirements') {
        throw new BadRequestException('Please choose a stronger password.');
      }
      this.logger.error(`Firebase did not save a new password: ${code}`);
      throw new ServiceUnavailableException(
        'We could not change your password right now. Please try again.',
      );
    }
    await this.handOver(userId, uid);
  }

  /**
   * A reset finished on Firebase's own page never reaches the shop. Seen at
   * the next sign-in instead: logins from before it end then.
   */
  async endLoginsBeforeReset(userId: string, uid: string): Promise<void> {
    const since = await this.firebase.loginsValidSince(uid);
    if (since) {
      await this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null, createdAt: { lt: since } },
        data: { revokedAt: new Date() },
      });
    }
  }

  /** From now on only Firebase knows the password. Ends every login. */
  async handOver(
    userId: string,
    uid: string,
    { emailConfirmed = false, dropPhone = false } = {},
  ): Promise<void> {
    await this.prisma.account.upsert(firebasePasswordLink(userId, uid));
    await this.sessions.endAll(userId, {
      firebaseUid: uid,
      ...UNCONFIRMED_LOGINS_REMOVED,
      ...(emailConfirmed ? { emailVerified: true } : {}),
      ...(dropPhone ? { phoneVerified: false } : {}),
    });
  }

  /** The customer behind a Firebase account; staff only when already linked. */
  private async customerOf(uid: string, email: string) {
    const select = { id: true, role: true, status: true, emailVerified: true } as const;
    const linked = await this.prisma.user.findUnique({ where: { firebaseUid: uid }, select });
    if (linked) {
      return linked;
    }
    // The link in the email proves the person reads this mailbox.
    const byEmail = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select,
    });
    return byEmail && !isStaff(byEmail) ? byEmail : null;
  }

  private async asked<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof FirebaseRequestError)) {
        throw error;
      }
      switch (error.code) {
        case 'EXPIRED_OOB_CODE':
        case 'INVALID_OOB_CODE':
        case 'EMAIL_NOT_FOUND':
        case 'USER_NOT_FOUND':
          throw invalidLink();
        case 'USER_DISABLED':
          throw await accountDeactivatedError(this.prisma);
        case 'WEAK_PASSWORD':
        case 'PASSWORD_DOES_NOT_MEET_REQUIREMENTS':
          throw new BadRequestException('Please choose a stronger password.');
        case 'TOO_MANY_ATTEMPTS_TRY_LATER':
        case 'RESET_PASSWORD_EXCEED_LIMIT':
          throw new HttpException(
            'Too many attempts. Please wait a while and try again.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        default:
          this.logger.error(`Firebase refused a password request: ${error.code}`);
          throw new BadRequestException('That did not work. Please try again.');
      }
    }
  }
}

function invalidLink(): BadRequestException {
  return new BadRequestException({
    statusCode: HttpStatus.BAD_REQUEST,
    message: 'This password reset link is invalid or has expired. Please request a new one.',
    errorCode: 'RESET_LINK_INVALID',
  });
}
