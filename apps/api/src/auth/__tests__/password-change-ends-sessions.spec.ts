import * as bcrypt from 'bcrypt';

import { AuthService } from '../auth.service';
import { SessionsService } from '../sessions.service';
import { USER_SIGNED_OUT_EVENT } from '../signed-out.event';

describe('changing the password', () => {
  function build(password: string) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', email: 'a@example.com', password }),
        update: jest.fn(),
      },
      userSession: { updateMany: jest.fn() },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    const events = { emit: jest.fn() };
    const config = { get: (_k: string, fallback?: unknown) => fallback };
    const sessions = new SessionsService(prisma as any, {} as any, config as any, events as any);
    const auth = Object.create(AuthService.prototype) as AuthService;
    Object.assign(auth, {
      prisma,
      sessions,
      bcryptSaltRounds: 4,
      logger: { log: jest.fn() },
    });
    return { auth, prisma, events };
  }

  it('ends every session, this browser included, together with the change', async () => {
    const { auth, prisma, events } = build(await bcrypt.hash('Old-pass-1', 4));
    await auth.changePassword('u1', { currentPassword: 'Old-pass-1', newPassword: 'New-pass-1' });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    const { data } = prisma.user.update.mock.calls[0][0];
    expect(await bcrypt.compare('New-pass-1', data.password)).toBe(true);
    expect(data).toMatchObject({ refreshToken: null, resetToken: null });
    expect(events.emit).toHaveBeenCalledWith(USER_SIGNED_OUT_EVENT, 'u1');
  });

  it('leaves the sessions alone when the current password is wrong', async () => {
    const { auth, prisma, events } = build(await bcrypt.hash('Old-pass-1', 4));
    await expect(
      auth.changePassword('u1', { currentPassword: 'nope', newPassword: 'New-pass-1' }),
    ).rejects.toThrow('Current password is incorrect');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('wants proof before a first password while Firebase holds the passwords', async () => {
    const { auth, prisma } = build(null as unknown as string);
    Object.assign(auth, { firebasePasswords: { enabled: true } });
    await expect(auth.changePassword('u1', { newPassword: 'New-pass-1' })).rejects.toMatchObject({
      response: { errorCode: 'CONFIRM_BY_EMAIL' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();

    Object.assign(auth, { firebasePasswords: { enabled: false } });
    await auth.changePassword('u1', { newPassword: 'New-pass-1' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
