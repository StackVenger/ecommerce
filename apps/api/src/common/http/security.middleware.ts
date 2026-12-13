import { randomUUID } from 'crypto';

import type { NextFunction, Request, Response } from 'express';

/**
 * Headers every API response carries. The API only serves JSON (and
 * uploaded images), so the content policy can be strict.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (!req.path.startsWith('/api/docs')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  next();
}

const CORRELATION_ID = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Give every request an id, echoed in the X-Correlation-Id response header
 * and in error bodies, so a customer's error report can be matched to the
 * server log line.
 */
export function correlationId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-correlation-id'];
  const id =
    typeof incoming === 'string' && CORRELATION_ID.test(incoming) ? incoming : randomUUID();
  req.headers['x-correlation-id'] = id;
  res.setHeader('X-Correlation-Id', id);
  next();
}
