import { Injectable } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard } from '@nestjs/throttler';

interface RequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

const PRIVATE_ADDRESS = /^(::ffff:)?(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)|^::1$/;

/**
 * Rate limits per customer. Public traffic always arrives through nginx,
 * which adds X-Forwarded-For; with `trust proxy` set to one hop, req.ip is
 * the customer's own address. The storefront's server-side rendering calls
 * the API directly over the Docker network (no X-Forwarded-For, private
 * address): those calls serve every visitor, so they are not limited as if
 * they were one person.
 */
@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: RequestLike): Promise<string> {
    return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
  }

  protected override async shouldSkip(
    context: Parameters<ThrottlerGuard['shouldSkip']>[0],
  ): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestLike>();
    if (isInternalCall(req)) {
      return true;
    }
    return super.shouldSkip(context);
  }

  /** A message a customer can act on, instead of "ThrottlerException: Too Many Requests". */
  protected override async throwThrottlingException(): Promise<void> {
    throw new ThrottlerException('Too many requests. Please wait a few minutes and try again.');
  }
}

export function isInternalCall(req: RequestLike): boolean {
  if (req.headers['x-forwarded-for']) {
    return false;
  }
  const address = req.socket?.remoteAddress ?? req.ip ?? '';
  return PRIVATE_ADDRESS.test(address);
}
