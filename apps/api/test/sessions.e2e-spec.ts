/**
 * Logins per device, against a real database. Needs a migrated, throwaway one:
 * SESSIONS_E2E_DATABASE_URL=... npx jest --config test/jest-e2e.json sessions --forceExit
 */
import { randomUUID } from 'crypto';

import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

import { SessionsService } from '../src/auth/sessions.service';
import { JwtStrategy } from '../src/auth/strategies/jwt.strategy';

const url = process.env.SESSIONS_E2E_DATABASE_URL;
const DAY = 24 * 60 * 60 * 1000;

(url ? describe : describe.skip)('sessions per device', () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const jwt = new JwtService({ secret: 'access', signOptions: { expiresIn: '15m' } });
  const config = {
    get: (key: string, fallback?: unknown) =>
      ({ JWT_SECRET: 'access', JWT_REFRESH_SECRET: 'refresh' })[key] ?? fallback,
  } as unknown as ConfigService;
  const sessions = new SessionsService(prisma as any, jwt, config);
  const strategy = new JwtStrategy(config, prisma as any);

  const makeUser = (data = {}) =>
    prisma.user.create({
      data: { email: `${randomUUID()}@example.com`, firstName: 'T', lastName: 'U', ...data },
    });
  /** Whether the API lets this access token in. */
  const works = (accessToken: string) =>
    strategy.validate(jwt.verify(accessToken)).then(
      () => true,
      () => false,
    );
  const sid = (token: string) => (jwt.decode(token) as { sid: string }).sid;

  beforeAll(async () => {
    await prisma.$connect();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lasts 7 days from the last visit', async () => {
    const tokens = await sessions.start(await makeUser());
    expect(tokens.refreshExpiresIn).toBe('7d');
    const row = await prisma.userSession.findUniqueOrThrow({
      where: { id: sid(tokens.accessToken) },
    });
    expect(Math.abs(row.expiresAt.getTime() - Date.now() - 7 * DAY)).toBeLessThan(5000);
  });

  it('lasts 1 day without "remember me", also after renewing', async () => {
    const first = await sessions.start(await makeUser(), { remember: false });
    const { tokens } = await sessions.renew(first.refreshToken);
    for (const t of [first, tokens]) {
      const { iat, exp } = jwt.decode(t.refreshToken) as { iat: number; exp: number };
      expect(t.refreshExpiresIn).toBe('1d');
      expect((exp - iat) * 1000).toBe(DAY);
    }
    const row = await prisma.userSession.findUniqueOrThrow({
      where: { id: sid(first.accessToken) },
    });
    expect(Math.abs(row.expiresAt.getTime() - Date.now() - DAY)).toBeLessThan(5000);
  });

  it('logging out ends that device only', async () => {
    const user = await makeUser();
    const phone = await sessions.start(user);
    const laptop = await sessions.start(user);
    await sessions.end(user.id, sid(phone.accessToken));

    expect(await works(phone.accessToken)).toBe(false);
    await expect(sessions.renew(phone.refreshToken)).rejects.toThrow('Session has ended');
    expect(await works(laptop.accessToken)).toBe(true);
    await expect(sessions.renew(laptop.refreshToken)).resolves.toBeDefined();
    // A later login must not bring the ended one back.
    await sessions.start(user);
    await expect(sessions.renew(phone.refreshToken)).rejects.toThrow('Session has ended');
  });

  it('survives two tabs renewing at once and a lost answer', async () => {
    const user = await makeUser();
    const { refreshToken } = await sessions.start(user);
    const all = await Promise.all(Array.from({ length: 5 }, () => sessions.renew(refreshToken)));
    for (const { tokens } of all) {
      expect(await works(tokens.accessToken)).toBe(true);
    }
    // The answer never arrived: the browser still holds the first token.
    const again = await sessions.renew(refreshToken);
    await expect(sessions.renew(again.tokens.refreshToken)).resolves.toBeDefined();
    await expect(sessions.renew(all[0]!.tokens.refreshToken)).resolves.toBeDefined();
  });

  it('ends the session when a long-replaced token comes back', async () => {
    const user = await makeUser();
    const other = await sessions.start(user);
    const first = await sessions.start(user);
    const second = (await sessions.renew(first.refreshToken)).tokens;
    const third = (await sessions.renew(second.refreshToken)).tokens;
    await expect(sessions.renew(first.refreshToken)).rejects.toThrow('Session has ended');
    await expect(sessions.renew(third.refreshToken)).rejects.toThrow('Session has ended');
    expect(await works(other.accessToken)).toBe(true);
  });

  it('ends the session when a replaced token comes back after two minutes', async () => {
    const first = await sessions.start(await makeUser());
    const { tokens } = await sessions.renew(first.refreshToken);
    await prisma.userSession.update({
      where: { id: sid(first.accessToken) },
      data: { lastUsedAt: new Date(Date.now() - 2 * 60 * 1000 - 1) },
    });
    await expect(sessions.renew(first.refreshToken)).rejects.toThrow('Session has ended');
    expect(await works(tokens.accessToken)).toBe(false);
  });

  it('a password change ends every device but the one used', async () => {
    const user = await makeUser();
    const here = await sessions.start(user);
    const there = await sessions.start(user);
    await sessions.endAll(user.id, sid(here.accessToken));
    expect(await works(here.accessToken)).toBe(true);
    expect(await works(there.accessToken)).toBe(false);
    await sessions.endAll(user.id);
    expect(await works(here.accessToken)).toBe(false);
  });

  it('refuses deactivated users and other users’ sessions', async () => {
    const user = await makeUser();
    const stranger = await makeUser();
    const tokens = await sessions.start(user);
    await sessions.end(stranger.id, sid(tokens.accessToken));
    expect(await works(tokens.accessToken)).toBe(true);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'INACTIVE' } });
    await expect(sessions.renew(tokens.refreshToken)).rejects.toThrow('deactivated');
  });

  describe('customers signed in before sessions existed', () => {
    const old = async () => {
      const user = await makeUser();
      const claims = { sub: user.id, email: user.email, role: user.role };
      const refreshToken = jwt.sign(claims, { secret: 'refresh', expiresIn: '30d' });
      await prisma.user.update({
        where: { id: user.id },
        data: { refreshToken: await bcrypt.hash(refreshToken, 4) },
      });
      return { user, refreshToken, accessToken: jwt.sign(claims) };
    };

    it('stay signed in, also with two tabs open', async () => {
      const { refreshToken, accessToken } = await old();
      expect(await works(accessToken)).toBe(true);
      const [a, b] = await Promise.all([
        sessions.renew(refreshToken),
        sessions.renew(refreshToken),
      ]);
      expect(sid(a.tokens.accessToken)).toBe(sid(b.tokens.accessToken));
      expect(await works(b.tokens.accessToken)).toBe(true);
    });

    it('stay signed out after logging out', async () => {
      const { user, refreshToken } = await old();
      const { tokens } = await sessions.renew(refreshToken);
      await sessions.end(user.id, sid(tokens.accessToken));
      await sessions.start(user);
      await expect(sessions.renew(refreshToken)).rejects.toThrow('Session has ended');
    });

    it('are signed out by a password reset', async () => {
      const { user, refreshToken, accessToken } = await old();
      await sessions.endAll(user.id);
      expect(await works(accessToken)).toBe(false);
      await expect(sessions.renew(refreshToken)).rejects.toThrow('revoked');
    });
  });
});
