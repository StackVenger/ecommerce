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

  it('accepts a live session and never returns the refresh token hash', async () => {
    const user = await build({ ...base, refreshToken: null, sessions: [{ id: 's1' }] }).validate({
      ...payload,
      sid: 's1',
    });
    expect(user).toEqual({
      ...base,
      sessionId: 's1',
      staffRoleName: null,
      staffPermissions: null,
    });
  });

  it('refuses the token once its session has ended', async () => {
    await expect(
      build({ ...base, refreshToken: 'hash', sessions: [] }).validate({ ...payload, sid: 's1' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('goes by the old refresh token for tokens from before sessions', async () => {
    const signedIn = build({ ...base, refreshToken: 'hash', sessions: [] });
    await expect(signedIn.validate(payload)).resolves.toMatchObject({ sessionId: null });
    const signedOut = build({ ...base, refreshToken: null, sessions: [] });
    await expect(signedOut.validate(payload)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
