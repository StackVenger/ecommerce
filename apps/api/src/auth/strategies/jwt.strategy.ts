import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  /** The UserSession this token belongs to; missing on tokens from before sessions. */
  sid?: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET', 'super-secret-key-change-in-production'),
      issuer: 'ecommerce-api',
      audience: 'ecommerce-client',
    });
  }

  async validate(payload: JwtPayload) {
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
        avatar: true,
        refreshToken: true,
        staffRole: { select: { name: true, permissions: true } },
        sessions: {
          where: { id: payload.sid ?? '', revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is deactivated or suspended');
    }

    // Logging out ends the session: refuse access tokens issued before that.
    // Tokens without a session id (15 minutes at most after the update that
    // added sessions) still go by the old refresh token column.
    const { refreshToken, staffRole, sessions, ...activeUser } = user;
    if (payload.sid ? sessions.length === 0 : !refreshToken) {
      throw new UnauthorizedException('Session has ended. Please log in again.');
    }

    // A custom staff role limits an ADMIN to its permissions (see
    // PermissionsInterceptor); null means no extra limits.
    return {
      ...activeUser,
      sessionId: payload.sid ?? null,
      staffRoleName: user.role === 'ADMIN' ? (staffRole?.name ?? null) : null,
      staffPermissions: user.role === 'ADMIN' ? (staffRole?.permissions ?? null) : null,
    };
  }
}
