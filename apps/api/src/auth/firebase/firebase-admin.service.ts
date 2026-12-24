/* eslint-disable import/namespace -- the firebase-admin CJS namespace import
   confuses eslint-plugin-import; the members used here exist at runtime. */
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as admin from 'firebase-admin';

const REQUEST_TIMEOUT_MS = 10_000;

/** What Firebase answers when a person's own request is refused. */
export class FirebaseRequestError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

/** The Firebase account is disabled (deactivated by the shop). */
export class FirebaseUserDisabledError extends Error {}

/**
 * Everything the API asks of Firebase Authentication. Server only: the
 * service account in FIREBASE_* must never reach the browser.
 */
@Injectable()
export class FirebaseAdminService {
  private readonly logger = new Logger(FirebaseAdminService.name);
  private readonly app: admin.app.App | null;
  private readonly webApiKey: string;
  private readonly emulatorHost: string;
  /**
   * Firebase holds the customers' passwords (FIREBASE_PASSWORD_LOGIN=true).
   * Off: only Google sign-in uses Firebase and passwords stay in the shop.
   */
  readonly passwordLogin: boolean;

  constructor(private readonly config: ConfigService) {
    this.emulatorHost = config.get<string>('FIREBASE_AUTH_EMULATOR_HOST', '');
    // The web key only names the project; it is public.
    this.webApiKey =
      config.get<string>('FIREBASE_WEB_API_KEY', '') ||
      config.get<string>('NEXT_PUBLIC_FIREBASE_API_KEY', '');
    this.app = this.start();

    const wanted = config.get<string>('FIREBASE_PASSWORD_LOGIN', 'false') === 'true';
    this.passwordLogin = wanted && this.app !== null && this.webApiKey !== '';
    if (wanted && !this.passwordLogin) {
      this.logger.error(
        'FIREBASE_PASSWORD_LOGIN is on, but the service account or web API key is missing',
      );
    }
  }

  private start(): admin.app.App | null {
    const projectId = this.config.get<string>('FIREBASE_PROJECT_ID', '');
    if (this.emulatorHost) {
      // The emulator accepts unsigned tokens: anyone could be anyone.
      if (this.config.get<string>('NODE_ENV') === 'production') {
        this.logger.error('FIREBASE_AUTH_EMULATOR_HOST is set in production: Firebase is off');
        return null;
      }
      return admin.apps[0] ?? admin.initializeApp({ projectId });
    }
    const clientEmail = this.config.get<string>('FIREBASE_CLIENT_EMAIL', '');
    const privateKey = this.config.get<string>('FIREBASE_PRIVATE_KEY', '')?.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) {
      return null;
    }
    try {
      const app =
        admin.apps[0] ??
        admin.initializeApp({
          credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
          projectId,
        });
      this.logger.log('Firebase Admin SDK initialized');
      return app;
    } catch {
      // Not the error itself: it can quote the key.
      this.logger.warn('Firebase Admin SDK initialization failed: check the FIREBASE_* values');
      return null;
    }
  }

  get configured(): boolean {
    return this.app !== null;
  }

  private get auth(): admin.auth.Auth {
    if (!this.app) {
      throw new BadRequestException('Firebase authentication is not configured');
    }
    return this.app.auth();
  }

  /** Signature, project, expiry, and that the login was not revoked since. */
  async verify(idToken: string): Promise<admin.auth.DecodedIdToken> {
    const auth = this.auth;
    try {
      return await auth.verifyIdToken(idToken, true);
    } catch (error) {
      const code = codeOf(error);
      if (code === 'auth/user-disabled') {
        throw new FirebaseUserDisabledError();
      }
      if (code === 'auth/internal-error' || code.startsWith('app/')) {
        this.logger.error(`Could not check a Firebase token: ${code}`);
        throw new ServiceUnavailableException('Sign-in is not available right now. Please retry.');
      }
      throw new UnauthorizedException('Invalid Firebase token');
    }
  }

  // ── Accounts ────────────────────────────────────────────

  async findByEmail(email: string): Promise<admin.auth.UserRecord | null> {
    try {
      return await this.auth.getUserByEmail(email);
    } catch (error) {
      if (codeOf(error) === 'auth/user-not-found') {
        return null;
      }
      throw error;
    }
  }

  /** Logins from before this moment were ended by Firebase (a password reset). */
  async loginsValidSince(uid: string): Promise<Date | null> {
    const { tokensValidAfterTime } = await this.auth.getUser(uid);
    return tokensValidAfterTime ? new Date(tokensValidAfterTime) : null;
  }

  /** Whether every Google or Facebook account attached has this address. */
  async providerHasEmail(uid: string, email: string): Promise<boolean> {
    const { providerData } = await this.auth.getUser(uid);
    const social = providerData.filter((p) => p.providerId !== 'password');
    return social.length > 0 && social.every((p) => p.email?.toLowerCase() === email.toLowerCase());
  }

  async hasPassword(uid: string): Promise<boolean> {
    const { providerData } = await this.auth.getUser(uid);
    return providerData.some((p) => p.providerId === 'password');
  }

  createUser(data: admin.auth.CreateRequest): Promise<admin.auth.UserRecord> {
    return this.auth.createUser(data);
  }

  updateUser(uid: string, data: admin.auth.UpdateRequest): Promise<admin.auth.UserRecord> {
    return this.auth.updateUser(uid, data);
  }

  async deleteUser(uid: string): Promise<void> {
    try {
      await this.auth.deleteUser(uid);
    } catch (error) {
      if (codeOf(error) !== 'auth/user-not-found') {
        throw error;
      }
    }
  }

  // ── What the person themselves would ask, with the web key ──

  /** Send Firebase's own password reset email. */
  async sendPasswordReset(email: string): Promise<void> {
    await this.request('sendOobCode', { requestType: 'PASSWORD_RESET', email });
  }

  /** The email a reset link belongs to, without using the link up. */
  async readResetCode(oobCode: string): Promise<string> {
    const { email, requestType } = await this.request('resetPassword', { oobCode });
    if (requestType !== 'PASSWORD_RESET' || !email) {
      throw new FirebaseRequestError('INVALID_OOB_CODE');
    }
    return email;
  }

  async redeemResetCode(oobCode: string, newPassword: string): Promise<void> {
    await this.request('resetPassword', { oobCode, newPassword });
  }

  /** Whether this is the account's password now. */
  async checkPassword(email: string, password: string): Promise<boolean> {
    try {
      await this.request('signInWithPassword', { email, password, returnSecureToken: false });
      return true;
    } catch (error) {
      if (
        error instanceof FirebaseRequestError &&
        ['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND'].includes(error.code)
      ) {
        return false;
      }
      throw error;
    }
  }

  private async request(
    method: string,
    body: Record<string, unknown>,
  ): Promise<{ email?: string; requestType?: string }> {
    const host = this.emulatorHost
      ? `http://${this.emulatorHost}/identitytoolkit.googleapis.com`
      : 'https://identitytoolkit.googleapis.com';
    let response: Response;
    try {
      response = await fetch(`${host}/v1/accounts:${method}?key=${this.webApiKey}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        'We could not reach the sign-in service. Please try again.',
      );
    }
    const data = (await response.json().catch(() => ({}))) as {
      email?: string;
      requestType?: string;
      error?: { message?: string };
    };
    if (!response.ok) {
      // "WEAK_PASSWORD : Password should be at least 6 characters"
      const code = (data.error?.message ?? `HTTP_${response.status}`).split(' ')[0] ?? 'UNKNOWN';
      throw new FirebaseRequestError(code);
    }
    return data;
  }
}

export function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}
