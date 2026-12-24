import { createHash, randomUUID } from 'crypto';

import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { USER_SIGNED_OUT_EVENT } from './signed-out.event';
import { PrismaService } from '../prisma/prisma.service';

import type { Prisma } from '@prisma/client';

interface RefreshPayload {
  sub: string;
  email: string;
  role: string;
  exp: number;
  /** Session id and version; both missing on tokens from before sessions. */
  sid?: string;
  ver?: number;
  /** Signed in without "remember me". */
  brief?: boolean;
}

/** The same for a login without "remember me". */
const BRIEF_LIFETIME = '1d';

/**
 * How long a just-replaced refresh token still works: a second tab, or a
 * phone that lost the connection before the answer arrived. Kept short, so a
 * stolen token can't be used side by side with the real one unnoticed.
 */
const REPLACED_TOKEN_GRACE_MS = 2 * 60 * 1000;

interface TokenUser {
  id: string;
  email: string;
  role: string;
}

/**
 * One session per signed-in browser. The refresh token names its session and
 * a version that goes up with every renewal, so a token that was replaced
 * long ago is recognised and ends the session.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);
  private readonly refreshSecret: string;
  /** How long a remembered login lasts, counted from the last renewal. */
  private readonly lifetime: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    config: ConfigService,
    private readonly events: EventEmitter2,
  ) {
    this.refreshSecret = config.get<string>(
      'JWT_REFRESH_SECRET',
      'refresh-super-secret-key-change-in-production',
    );
    this.lifetime = config.get<string>('JWT_REFRESH_EXPIRES_IN', '7d');
  }

  /** Sign a browser in: for 7 days when remembered, otherwise for 1 day. */
  async start(user: TokenUser, { remember = true } = {}) {
    // Ended or expired sessions are of no use once their tokens have expired.
    await this.prisma.userSession.deleteMany({
      where: { userId: user.id, expiresAt: { lt: new Date() } },
    });
    const id = randomUUID();
    const tokens = await this.sign(user, id, 0, !remember);
    await this.prisma.userSession.create({
      data: { id, userId: user.id, expiresAt: this.expiryOf(tokens.refreshToken) },
    });
    return tokens;
  }

  /** Swap a refresh token for a new pair. */
  async renew(refreshToken: string) {
    let payload: RefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(refreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw new ForbiddenException('Invalid or expired refresh token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        status: true,
        emailVerified: true,
        refreshToken: true,
        createdAt: true,
      },
    });
    if (!user) {
      throw new ForbiddenException('Access denied - user not found or token revoked');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is deactivated or suspended');
    }

    const sid = payload.sid ?? (await this.adoptOldToken(refreshToken, payload, user.refreshToken));
    const sent = payload.ver ?? 0;

    // Only one of several requests with the same token moves the version on.
    const moved = await this.prisma.userSession.updateMany({
      where: { id: sid, userId: user.id, version: sent, revokedAt: null },
      data: { version: sent + 1, lastUsedAt: new Date() },
    });
    if (moved.count === 0) {
      const session = await this.prisma.userSession.findFirst({
        where: { id: sid, userId: user.id },
      });
      if (!session || session.revokedAt) {
        throw new ForbiddenException('Session has ended. Please log in again.');
      }
      const justReplaced =
        session.version === sent + 1 &&
        Date.now() - session.lastUsedAt.getTime() < REPLACED_TOKEN_GRACE_MS;
      if (!justReplaced) {
        this.logger.warn(`Old refresh token used again, session ended for user: ${user.id}`);
        await this.end(user.id, sid);
        throw new ForbiddenException('Session has ended. Please log in again.');
      }
    }

    const tokens = await this.sign(user, sid, sent + 1, payload.brief === true);
    const expiresAt = this.expiryOf(tokens.refreshToken);
    // Never shortened: an ended session must be remembered as long as its
    // longest-lived token.
    await this.prisma.userSession.updateMany({
      where: { id: sid, expiresAt: { lt: expiresAt } },
      data: { expiresAt },
    });
    return { user, tokens };
  }

  /** End one session. A token from before sessions can only end them all. */
  async end(userId: string, sessionId?: string | null) {
    if (!sessionId) {
      await this.prisma.user.update({ where: { id: userId }, data: { refreshToken: null } });
      return;
    }
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * End every session of a user. `changes` (a new password) are saved in the
   * same step, so a password never changes with the old logins left alive.
   */
  async endAll(userId: string, changes: Prisma.UserUpdateInput = {}) {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { ...changes, refreshToken: null },
      }),
      this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.events.emit(USER_SIGNED_OUT_EVENT, userId);
  }

  async list(userId: string, currentId?: string | null) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return sessions.map((s) => ({ ...s, current: s.id === currentId }));
  }

  /**
   * Customers signed in before sessions existed stay signed in: their token
   * gets a session named after it. The last such token expires 30 days after
   * this went live; from then on this and User.refreshToken can be removed.
   */
  private async adoptOldToken(token: string, payload: RefreshPayload, savedHash: string | null) {
    if (!savedHash || !(await bcrypt.compare(token, savedHash))) {
      throw new ForbiddenException('Token has been revoked. Please login again.');
    }
    const id = `old-${createHash('sha256').update(token).digest('hex')}`;
    await this.prisma.userSession.createMany({
      data: [{ id, userId: payload.sub, expiresAt: new Date(payload.exp * 1000) }],
      skipDuplicates: true,
    });
    return id;
  }

  private async sign(user: TokenUser, sid: string, ver: number, brief: boolean) {
    const lifetime = brief ? BRIEF_LIFETIME : this.lifetime;
    const claims = { sub: user.id, email: user.email, role: user.role, sid };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(claims),
      this.jwt.signAsync(
        { ...claims, ver, ...(brief ? { brief } : {}) },
        { secret: this.refreshSecret, expiresIn: lifetime },
      ),
    ]);
    return { accessToken, refreshToken, refreshExpiresIn: lifetime };
  }

  private expiryOf(token: string): Date {
    return new Date(this.jwt.decode<{ exp: number }>(token).exp * 1000);
  }
}
