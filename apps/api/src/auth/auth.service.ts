import { randomBytes, randomInt } from 'crypto';

import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
  NotFoundException,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';

import { accountDeactivatedError } from './account-deactivated';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { VerifyEmailDto, ResendVerificationDto } from './dto/verify-email.dto';
import { FirebasePasswordService } from './firebase/firebase-password.service';
import { SessionsService } from './sessions.service';

/** Wrong codes allowed per email before verification is locked for a while. */
export const MAX_VERIFY_FAILURES = 5;
const VERIFY_LOCK_MS = 15 * 60 * 1000;
/** Verification attempts per email per day, whatever number of new codes. */
const MAX_VERIFY_ATTEMPTS_PER_DAY = 20;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly bcryptSaltRounds: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    @Optional() private readonly firebasePasswords?: FirebasePasswordService,
  ) {
    this.bcryptSaltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS', 12);
  }

  /**
   * Generate a 6-digit numeric verification code (OTP) used for email verification.
   */
  private generateVerificationOtp(): string {
    return randomInt(100000, 1000000).toString();
  }

  /**
   * Send the verify-email template containing the 6-digit OTP. Failures are logged
   * but never thrown — registration must not fail because SMTP is misconfigured.
   */
  // Returns false when the email could not be sent (logged). Callers decide
  // what the customer sees; a mail outage must not fail a registration whose
  // account was already created.
  private async deliverVerificationEmail(to: string, name: string, otp: string): Promise<boolean> {
    try {
      await this.emailService.sendEmail({
        to,
        subject: 'Verify Your Email',
        template: 'verify-email',
        context: { name, code: otp, expiresIn: '24 hours' },
      });
      return true;
    } catch (error) {
      const err = error as Error & { code?: string; response?: string };
      this.logger.error(
        `Verification email failed for ${to}: ${err.message} (code=${err.code ?? 'n/a'})`,
        err.stack,
      );
      return false;
    }
  }

  // Send the password-reset link. Errors are logged but swallowed: the
  // /auth/forgot-password endpoint must return the same response regardless
  // of whether the email exists or whether SMTP succeeded — otherwise an
  // attacker can enumerate accounts by observing which addresses 500.
  private async deliverPasswordResetEmail(
    to: string,
    name: string,
    resetUrl: string,
  ): Promise<void> {
    try {
      await this.emailService.sendEmail({
        to,
        subject: 'Reset Your Password',
        template: 'password-reset',
        context: { name, resetUrl, expiresIn: '1 hour' },
      });
    } catch (error) {
      const err = error as Error & { code?: string };
      this.logger.error(
        `Password reset email failed for ${to}: ${err.message} (code=${err.code ?? 'n/a'})`,
        err.stack,
      );
    }
  }

  /**
   * Register a new user account.
   */
  async register(dto: RegisterDto) {
    const { email, password, firstName, lastName, acceptTerms } = dto;

    if (!acceptTerms) {
      throw new BadRequestException('You must accept the terms and conditions');
    }
    // One place to register: the website, through Firebase.
    if (this.firebasePasswords?.enabled) {
      throw new BadRequestException('Please create your account on the register page.');
    }

    // Check if the email is already registered
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException('An account with this email already exists');
    }

    // Hash the password
    const hashedPassword = await bcrypt.hash(password, this.bcryptSaltRounds);

    // Generate email verification OTP (6-digit code stored in verifyToken column)
    const verifyToken = this.generateVerificationOtp();
    const verifyTokenExp = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Create the user
    const user = await this.prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        firstName,
        lastName,
        verifyToken,
        verifyTokenExp,
        role: 'CUSTOMER',
        status: 'ACTIVE',
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    const tokens = await this.sessions.start(user);

    this.logger.log(`New user registered: ${user.email}`);

    // The account exists at this point. If the email fails, still sign the
    // customer in; they can resend the code from the verify-email page.
    const verificationEmailSent = await this.deliverVerificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`.trim(),
      verifyToken,
    );

    return {
      user,
      ...tokens,
      verificationEmailSent,
    };
  }

  /**
   * Authenticate a user with email and password.
   */
  async login(dto: LoginDto, ipAddress?: string) {
    const { email, password, rememberMe } = dto;

    // Find the user by email
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        password: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        emailVerified: true,
        avatar: true,
        createdAt: true,
      },
    });

    // A password kept by Firebase is only accepted there, so an old one saved
    // here can't be used after a change.
    if (!user || (await this.firebasePasswords?.holdsPassword(user.id))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Social/phone users don't have a password — they must use their provider
    if (!user.password) {
      throw new UnauthorizedException(
        'This account uses social login. Please sign in with Google, Facebook, or Phone.',
      );
    }

    // Compare the password
    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Only after the right password, so a stranger can't tell the account
    // is deactivated.
    if (user.status !== 'ACTIVE') {
      throw await accountDeactivatedError(this.prisma);
    }

    const tokens = await this.sessions.start(user, { remember: rememberMe === true });
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        lastLoginIp: ipAddress || null,
      },
    });

    this.logger.log(`User logged in: ${user.email}`);

    // Remove password from the response
    const { password: _, ...userWithoutPassword } = user;

    return {
      user: { ...userWithoutPassword, ...(await this.staffAccess(user.id, user.role)) },
      ...tokens,
    };
  }

  /** Swap a refresh token for a new pair; the login then lasts another 7 days. */
  async refreshTokens(dto: RefreshTokenDto) {
    const { user, tokens } = await this.sessions.renew(dto.refreshToken);

    const { refreshToken: _, ...userWithoutToken } = user;

    return {
      user: { ...userWithoutToken, ...(await this.staffAccess(user.id, user.role)) },
      ...tokens,
    };
  }

  /**
   * Verify a user's email address using the verification token.
   */
  /**
   * Verification attempts per email. Each attempt is counted before the
   * database lookup (so parallel guesses cannot slip past the limit); after
   * MAX_VERIFY_FAILURES unsuccessful ones, codes for that email are refused
   * for VERIFY_LOCK_MS. The code is kept, and requesting a new code clears
   * the lock, so a stranger cannot keep the real owner out. In memory: the
   * API runs as one instance.
   */
  private readonly verifyAttempts = new Map<
    string,
    { count: number; lockedUntil: number; day: number; dayCount: number }
  >();

  /** Count an attempt for this email, or refuse it while locked. */
  private reserveVerifyAttempt(email: string): void {
    const key = email.toLowerCase();
    const now = Date.now();
    const day = Math.floor(now / 86_400_000);
    const entry = this.verifyAttempts.get(key) ?? { count: 0, lockedUntil: 0, day, dayCount: 0 };
    if (entry.day !== day) {
      entry.day = day;
      entry.dayCount = 0;
    }
    // A daily cap that new codes do not reset, so cycling resends cannot buy
    // unlimited guesses.
    if (entry.dayCount >= MAX_VERIFY_ATTEMPTS_PER_DAY) {
      throw new HttpException(
        'Too many attempts today. Please try again tomorrow or contact us.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (entry.lockedUntil > now) {
      throw new HttpException(
        'Too many wrong codes. Request a new code, or wait 15 minutes and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    entry.dayCount += 1;
    entry.count = entry.lockedUntil !== 0 ? 1 : entry.count + 1; // a lapsed lock starts afresh
    entry.lockedUntil = entry.count >= MAX_VERIFY_FAILURES ? now + VERIFY_LOCK_MS : 0;
    if (entry.lockedUntil) {
      this.logger.warn(`Verification locked for 15 minutes after ${entry.count} attempts: ${key}`);
    }
    this.verifyAttempts.set(key, entry);
  }

  /** After success or a new code: reset the per-code count and lock, keep the daily count. */
  private clearVerifyAttempts(email: string): void {
    const entry = this.verifyAttempts.get(email.toLowerCase());
    if (entry) {
      entry.count = 0;
      entry.lockedUntil = 0;
    }
  }

  /** Attach guest orders placed with this (verified) email to the account. */
  async linkGuestOrders(userId: string, email: string): Promise<number> {
    try {
      const result = await this.prisma.order.updateMany({
        where: { userId: null, guestEmail: { equals: email, mode: 'insensitive' } },
        data: { userId },
      });
      return result.count;
    } catch (err) {
      this.logger.warn(`Could not link guest orders for ${email}: ${(err as Error).message}`);
      return 0;
    }
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const { token, email } = dto;
    if (email) {
      this.reserveVerifyAttempt(email);
    }

    // Find the user with this verification code, bound to their email when
    // the client sends it (a guessed code then only works for that account).
    const user = await this.prisma.user.findFirst({
      where: {
        verifyToken: token,
        verifyTokenExp: { gt: new Date() },
        ...(email ? { email: { equals: email, mode: 'insensitive' as const } } : {}),
      },
      select: {
        id: true,
        email: true,
        emailVerified: true,
      },
    });

    if (!user) {
      throw new BadRequestException(
        'Invalid or expired verification token. Please request a new one.',
      );
    }
    if (email) {
      this.clearVerifyAttempts(email);
    }

    if (user.emailVerified) {
      return { message: 'Email is already verified' };
    }

    // Mark the email as verified and clear the token
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        verifyToken: null,
        verifyTokenExp: null,
      },
    });

    this.logger.log(`Email verified for user: ${user.email}`);

    // Orders placed as a guest with this email now belong to the account.
    // Only after verification of a code bound to this email, so nobody can
    // claim another person's orders by registering with their address.
    const linked = email ? await this.linkGuestOrders(user.id, user.email) : 0;

    return {
      message:
        linked > 0
          ? `Email verified successfully. ${linked} earlier order${linked === 1 ? '' : 's'} added to your account.`
          : 'Email verified successfully',
    };
  }

  /**
   * Resend the email verification token.
   * Generates a new 6-digit OTP-style token for convenience.
   */
  async resendVerification(dto: ResendVerificationDto) {
    const { email } = dto;

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        emailVerified: true,
        verifyTokenExp: true,
      },
    });

    if (!user) {
      // Don't reveal whether the email exists for security
      return {
        message: 'If an account with this email exists, a verification email has been sent.',
      };
    }

    if (user.emailVerified) {
      throw new BadRequestException('Email is already verified');
    }

    const verifyToken = this.generateVerificationOtp();
    const verifyTokenExp = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verifyToken,
        verifyTokenExp,
      },
    });
    // A fresh code: the owner is not held up by earlier wrong guesses.
    this.clearVerifyAttempts(user.email);

    this.logger.log(`Verification email resent to: ${user.email}`);

    const sent = await this.deliverVerificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`.trim(),
      verifyToken,
    );
    if (!sent) {
      throw new ServiceUnavailableException(
        'We could not send the email right now. Please try again in a few minutes.',
      );
    }

    return {
      message: 'If an account with this email exists, a verification email has been sent.',
    };
  }

  /**
   * Initiate the password reset flow by generating a reset token.
   * Response is intentionally vague to prevent email enumeration.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const { email } = dto;

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        resetTokenExp: true,
      },
    });

    // Always return success to prevent email enumeration
    const successMessage =
      'If an account with this email exists, a password reset link has been sent.';

    if (!user) {
      // Perhaps registered, but the email is not confirmed yet.
      await this.firebasePasswords?.sendReset(email, null);
      return { message: successMessage };
    }

    // The shop owner wants a deactivated customer told why no link comes.
    if (user.status !== 'ACTIVE') {
      throw await accountDeactivatedError(this.prisma);
    }

    if (await this.firebasePasswords?.sendReset(user.email, user)) {
      return { message: successMessage };
    }

    // Rate limit: don't allow reset requests within 60 seconds
    if (
      user.resetTokenExp &&
      new Date(user.resetTokenExp).getTime() > Date.now() + 59 * 60 * 1000
    ) {
      return { message: successMessage };
    }

    // Generate a password reset token
    const resetToken = randomBytes(32).toString('hex');
    const resetTokenExp = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        resetToken,
        resetTokenExp,
      },
    });

    this.logger.log(`Password reset requested for: ${user.email}`);

    // Customer-facing — use FRONTEND_URL (public). WEB_URL is internal
    // docker DNS (http://web:3000) and would 404 in an inbox.
    const publicUrl = this.configService.get<string>(
      'FRONTEND_URL',
      this.configService.get<string>('WEB_URL', 'http://localhost:3000'),
    );
    const resetUrl = `${publicUrl}/reset-password?token=${resetToken}`;

    await this.deliverPasswordResetEmail(
      user.email,
      `${user.firstName} ${user.lastName}`.trim(),
      resetUrl,
    );

    return { message: successMessage };
  }

  /**
   * Reset the user's password using a valid reset token.
   */
  async resetPassword(dto: ResetPasswordDto) {
    const { token, newPassword } = dto;

    // Find the user with this reset token
    const user = await this.prisma.user.findFirst({
      where: {
        resetToken: token,
        resetTokenExp: { gt: new Date() },
      },
      select: {
        id: true,
        email: true,
        password: true,
        status: true,
        emailVerified: true,
      },
    });

    if (!user) {
      throw new BadRequestException(
        'Invalid or expired reset token. Please request a new password reset.',
      );
    }

    if (user.status !== 'ACTIVE') {
      throw await accountDeactivatedError(this.prisma);
    }

    // Ensure the new password is different from the current one (if they have one)
    if (user.password) {
      const isSamePassword = await bcrypt.compare(newPassword, user.password);
      if (isSamePassword) {
        throw new BadRequestException('New password must be different from the current password.');
      }
    }

    // Hash the new password
    const hashedPassword = await bcrypt.hash(newPassword, this.bcryptSaltRounds);

    // Update the password, clear the reset token and end every session
    // The emailed link also shows that this person owns the address. If nobody
    // had shown that before, other ways into the account may be a stranger's.
    const unconfirmed = user.emailVerified === false;
    if (unconfirmed) {
      await this.prisma.account.deleteMany({ where: { userId: user.id } });
    }
    await this.sessions.endAll(user.id, {
      password: hashedPassword,
      resetToken: null,
      resetTokenExp: null,
      ...(unconfirmed
        ? { emailVerified: true, phoneVerified: false, verifyToken: null, verifyTokenExp: null }
        : {}),
    });

    this.logger.log(`Password reset completed for: ${user.email}`);

    return {
      message: 'Password has been reset successfully. Please login with your new password.',
    };
  }

  /**
   * Change the authenticated user's password.
   * Requires the current password for verification. Ends every session.
   */
  async changePassword(userId: string, dto: ChangePasswordDto) {
    const { currentPassword, newPassword } = dto;

    // Find the user
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        password: true,
        role: true,
        firebaseUid: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { firebaseUid } = user;
    if (firebaseUid && (await this.firebasePasswords?.setsPasswordInFirebase(user))) {
      await this.firebasePasswords?.change({ ...user, firebaseUid }, currentPassword, newPassword);
      this.logger.log(`Password changed for user: ${user.id}`);
      return { message: 'Password changed. Please log in with your new password.' };
    }

    if (user.password) {
      // Password-backed account: current password is required
      if (!currentPassword) {
        throw new BadRequestException('Current password is required');
      }

      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password);
      if (!isCurrentPasswordValid) {
        throw new UnauthorizedException('Current password is incorrect');
      }

      const isSamePassword = await bcrypt.compare(newPassword, user.password);
      if (isSamePassword) {
        throw new BadRequestException('New password must be different from the current password.');
      }
    } else if (this.firebasePasswords?.enabled) {
      // A first password needs proof of who is asking: an open browser alone
      // is not enough. Customers linked to Firebase are handled above.
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'To set a password, log out and use "Forgot password" on the login page.',
        errorCode: 'CONFIRM_BY_EMAIL',
      });
    }
    // With Firebase passwords off, social users without one can set it directly.

    // Hash the new password
    const hashedPassword = await bcrypt.hash(newPassword, this.bcryptSaltRounds);

    // Everyone is signed out, this browser included. A reset link that was
    // sent earlier stops working too.
    await this.sessions.endAll(user.id, {
      password: hashedPassword,
      resetToken: null,
      resetTokenExp: null,
    });

    this.logger.log(`Password changed for user: ${user.email}`);

    return { message: 'Password changed. Please log in with your new password.' };
  }

  /** Log this browser out; the user's other devices stay signed in. */
  async logout(userId: string, sessionId?: string | null) {
    await this.sessions.end(userId, sessionId);

    this.logger.log(`User logged out: ${userId}`);

    return { message: 'Logged out successfully' };
  }

  /**
   * Logout from all devices by revoking all refresh tokens.
   * This effectively invalidates all sessions for the user.
   */
  async logoutAll(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });

    await this.sessions.endAll(userId);

    this.logger.log(`All sessions revoked for user: ${user?.email}`);

    return { message: 'Logged out from all devices successfully' };
  }

  /** The user's signed-in browsers, most recently used first. */
  async getSessions(userId: string, sessionId?: string | null) {
    const sessions = await this.sessions.list(userId, sessionId);
    return { sessions, totalSessions: sessions.length };
  }

  /**
   * Get the authenticated user's profile.
   */
  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        role: true,
        status: true,
        emailVerified: true,
        phoneVerified: true,
        dateOfBirth: true,
        gender: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        password: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { password, ...rest } = user;
    return {
      ...rest,
      hasPassword: !!password || ((await this.firebasePasswords?.holdsPassword(user.id)) ?? false),
      ...(await this.staffAccess(user.id, user.role)),
    };
  }

  /**
   * What an admin may open in the admin panel, for the browser (the API
   * enforces the same permissions on every request). An ADMIN with a staff
   * role gets that role's permissions; SUPER_ADMIN and an ADMIN without a
   * staff role get null, meaning full access; customers get null too.
   */
  private async staffAccess(
    userId: string,
    role: string,
  ): Promise<{ staffRoleName: string | null; staffPermissions: string[] | null }> {
    if (role !== 'ADMIN') {
      return { staffRoleName: null, staffPermissions: null };
    }
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { staffRole: { select: { name: true, permissions: true } } },
    });
    return {
      staffRoleName: row?.staffRole?.name ?? null,
      staffPermissions: row?.staffRole ? row.staffRole.permissions.map(String) : null,
    };
  }

  /**
   * Update the authenticated user's profile.
   * Only allows updating non-sensitive fields.
   */
  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Build update data from DTO, filtering out undefined values
    const updateData: Record<string, any> = {};

    if (dto.firstName !== undefined) {
      updateData.firstName = dto.firstName;
    }
    if (dto.lastName !== undefined) {
      updateData.lastName = dto.lastName;
    }
    if (dto.phone !== undefined) {
      updateData.phone = dto.phone;
    }
    if (dto.dateOfBirth !== undefined) {
      updateData.dateOfBirth = new Date(dto.dateOfBirth);
    }
    if (dto.gender !== undefined) {
      updateData.gender = dto.gender;
    }

    if (Object.keys(updateData).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        role: true,
        status: true,
        emailVerified: true,
        phoneVerified: true,
        dateOfBirth: true,
        gender: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    this.logger.log(`Profile updated for user: ${updatedUser.email}`);

    return { ...updatedUser, ...(await this.staffAccess(updatedUser.id, updatedUser.role)) };
  }
}
