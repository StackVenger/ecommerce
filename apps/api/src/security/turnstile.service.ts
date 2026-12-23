import { Injectable, Logger } from '@nestjs/common';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;

/** unavailable: Cloudflare gave no usable answer, which is not the customer's fault. */
export type CaptchaResult = 'passed' | 'failed' | 'unavailable';

interface VerifyReply {
  success?: boolean;
  'error-codes'?: string[];
}

/** Checks Cloudflare Turnstile tokens on the server. */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);

  async verify(token: string, secret: string, ip?: string | null): Promise<CaptchaResult> {
    // Tokens are at most 2048 characters.
    if (!token || token.length > 2048) {
      return 'failed';
    }
    const reply = await this.ask({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    if (!reply) {
      return 'unavailable';
    }
    if (reply.success === true) {
      return 'passed';
    }
    const codes = reply['error-codes'] ?? [];
    if (codes.some((c) => c.includes('secret') || c === 'internal-error')) {
      this.logger.error(`Turnstile cannot check tokens: ${codes.join(', ')}`);
      return 'unavailable';
    }
    return 'failed';
  }

  /** Is this a secret key Cloudflare knows? Null when it could not be asked. */
  async isSecretValid(secret: string): Promise<boolean | null> {
    const reply = await this.ask({ secret, response: 'settings-check' });
    return reply ? !(reply['error-codes'] ?? []).some((c) => c.includes('secret')) : null;
  }

  private async ask(fields: Record<string, string>): Promise<VerifyReply | null> {
    try {
      const res = await fetch(VERIFY_URL, {
        method: 'POST',
        body: new URLSearchParams(fields),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return (await res.json()) as VerifyReply;
    } catch (err) {
      this.logger.error(`Turnstile did not answer: ${(err as Error).name}`);
      return null;
    }
  }
}
