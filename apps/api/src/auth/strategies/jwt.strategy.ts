import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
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
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is deactivated or suspended');
    }

    // Every login stores a refresh token and logout clears it, so no refresh
    // token means the session was ended: refuse access tokens issued before.
    const { refreshToken, staffRole, ...activeUser } = user;
    if (!refreshToken) {
      throw new UnauthorizedException('Session has ended. Please log in again.');
    }

    // A custom staff role limits an ADMIN to its permissions (see
    // PermissionsInterceptor); null means no extra limits.
    return {
      ...activeUser,
      staffRoleName: user.role === 'ADMIN' ? (staffRole?.name ?? null) : null,
      staffPermissions: user.role === 'ADMIN' ? (staffRole?.permissions ?? null) : null,
    };
  }
}
