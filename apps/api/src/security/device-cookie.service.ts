import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';

import { DEVICE_COOKIE, DEVICE_COOKIE_DAYS, newDeviceCookie, readDeviceCookie } from './identity';

/** Recognises a browser by a random, signed, first-party cookie. */
@Injectable()
export class DeviceCookieService {
  constructor(private readonly config: ConfigService) {}

  /** The browser's device id; a new browser gets one with this response. */
  identify(req: Request, res: Response): string {
    const secret = this.config.getOrThrow<string>('JWT_SECRET');
    const known = readDeviceCookie(req.headers.cookie, secret);
    if (known) {
      return known;
    }
    const { id, cookie } = newDeviceCookie(secret);
    res.cookie(DEVICE_COOKIE, cookie, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: DEVICE_COOKIE_DAYS * 24 * 60 * 60_000,
      path: '/',
    });
    return id;
  }
}
