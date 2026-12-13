import { UnauthorizedException } from '@nestjs/common';

import { JwtStrategy } from '../strategies/jwt.strategy';

/** The access token kept working after logout (AUTH-11). */
describe('JwtStrategy.validate after logout', () => {
  function build(user: Record<string, unknown> | null) {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
    const config = { get: jest.fn((_k: string, fallback?: unknown) => fallback ?? 'secret') };
    return new JwtStrategy(config as any, prisma as any);
  }
  const payload = { sub: 'u1', email: 'a@example.com', role: 'CUSTOMER' };
  const base = { id: 'u1', email: 'a@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

  it('accepts a signed-in user and never returns the refresh token hash', async () => {
    const user = await build({ ...base, refreshToken: 'hash' }).validate(payload);
    expect(user).toEqual({ ...base, staffRoleName: null, staffPermissions: null });
    expect(user).not.toHaveProperty('refreshToken');
  });

  it('refuses the token once logout has cleared the refresh token', async () => {
    await expect(build({ ...base, refreshToken: null }).validate(payload)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
