import { FirebaseRequestError } from '../firebase/firebase-admin.service';
import { FirebasePasswordService } from '../firebase/firebase-password.service';

describe('FirebasePasswordService', () => {
  function build(user: any, { enabled = true, linked = false } = {}) {
    const steps: string[] = [];
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(linked ? user : null),
        findFirst: jest.fn().mockResolvedValue(user),
      },
      account: {
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      settings: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const sessions = {
      endAll: jest.fn(async (_id: string, changes?: object) => {
        steps.push(changes ? 'end logins, drop old password' : 'end logins');
      }),
    };
    const firebase = {
      passwordLogin: enabled,
      readResetCode: jest.fn().mockResolvedValue('buyer@example.com'),
      findByEmail: jest.fn().mockResolvedValue({ uid: 'fb1' }),
      redeemResetCode: jest.fn(async () => {
        steps.push('redeem');
      }),
      sendPasswordReset: jest.fn(),
    };
    const service = new FirebasePasswordService(prisma as any, sessions as any, firebase as any);
    return { service, prisma, sessions, firebase, steps };
  }
  const customer = {
    id: 'u1',
    role: 'CUSTOMER',
    status: 'ACTIVE',
    emailVerified: true,
    password: null,
    firebaseUid: 'fb1',
  };

  it('ends every login before and after a reset', async () => {
    const { service, steps } = build(customer, { linked: true });
    await service.resetWithCode('code', 'New-pass-1');
    expect(steps).toEqual(['end logins', 'redeem', 'end logins, drop old password']);
  });

  it('removes other sign-ins of an account that was never confirmed', async () => {
    const { service, prisma } = build({ ...customer, emailVerified: false }, { linked: true });
    await service.resetWithCode('code', 'New-pass-1');
    expect(prisma.account.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    const kept = build(customer, { linked: true });
    await kept.service.resetWithCode('code', 'New-pass-1');
    // Only rows of an earlier Firebase account.
    expect(kept.prisma.account.deleteMany).toHaveBeenCalledTimes(1);
    expect(kept.prisma.account.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', provider: 'PASSWORD', providerAccountId: { not: 'fb1' } },
    });
  });

  it('touches no login when the link is used up', async () => {
    const { service, sessions, firebase } = build(customer, { linked: true });
    firebase.readResetCode.mockRejectedValue(new FirebaseRequestError('EXPIRED_OOB_CODE'));
    await expect(service.resetWithCode('code', 'New-pass-1')).rejects.toMatchObject({
      status: 400,
      response: { errorCode: 'RESET_LINK_INVALID' },
    });
    expect(sessions.endAll).not.toHaveBeenCalled();
  });

  it('never changes a staff account through a Firebase reset', async () => {
    const { service, sessions, prisma } = build({ ...customer, role: 'ADMIN', firebaseUid: null });
    await service.resetWithCode('code', 'New-pass-1');
    expect(sessions.endAll).not.toHaveBeenCalled();
    expect(prisma.account.upsert).not.toHaveBeenCalled();
  });

  it('sends Firebase’s email when Firebase keeps the password', async () => {
    const { service, firebase, prisma } = build(customer);
    prisma.account.findFirst.mockResolvedValue({ id: 'a1' });
    expect(await service.sendReset('a@example.com', customer)).toBe(true);
    expect(firebase.sendPasswordReset).toHaveBeenCalledWith('a@example.com');
  });

  it('leaves reset emails of staff and shop passwords to the shop', async () => {
    const { service, firebase } = build(null);
    const shop = { id: 'u1', firebaseUid: null, password: 'hash', role: 'CUSTOMER' };
    expect(await service.sendReset('a@example.com', shop)).toBe(false);
    const google = { ...shop, password: null, firebaseUid: 'fb1' };
    expect(await service.sendReset('a@example.com', google)).toBe(false);
    expect(firebase.sendPasswordReset).not.toHaveBeenCalled();
    expect(await service.sendReset('a@example.com', null)).toBe(true);
  });

  describe('adding a password to a Google account', () => {
    const googleToken = (over = {}) => ({
      uid: 'fb1',
      email: 'buyer@example.com',
      auth_time: Math.floor(Date.now() / 1000),
      firebase: { sign_in_provider: 'google.com' },
      ...over,
    });
    function buildGoogle(over = {}, linked = true) {
      const built = build(customer, { linked });
      Object.assign(built.firebase, {
        verify: jest.fn().mockResolvedValue(googleToken(over)),
        providerHasEmail: jest.fn().mockResolvedValue(true),
        hasPassword: jest.fn().mockResolvedValue(true),
      });
      return built;
    }

    it('accepts it after a fresh Google sign-in to the same account', async () => {
      const { service, prisma, steps } = buildGoogle();
      await service.passwordAdded('u1', 't');
      expect(prisma.account.upsert).toHaveBeenCalled();
      expect(steps).toEqual(['end logins, drop old password']);
    });

    it('refuses another account, an old sign-in and a password sign-in', async () => {
      for (const over of [
        { uid: 'other' },
        { auth_time: Math.floor(Date.now() / 1000) - 600 },
        { firebase: { sign_in_provider: 'password' } },
      ]) {
        const { service, prisma } = buildGoogle(over);
        await expect(service.passwordAdded('u1', 't')).rejects.toMatchObject({ status: 400 });
        expect(prisma.account.upsert).not.toHaveBeenCalled();
      }
    });
  });

  it('does nothing while the setting is off', async () => {
    const { service, firebase } = build(customer, { enabled: false });
    expect(await service.holdsPassword('u1')).toBe(false);
    expect(await service.setsPasswordInFirebase(customer)).toBe(false);
    expect(await service.sendReset('a@example.com', customer)).toBe(false);
    await expect(service.resetWithCode('code', 'New-pass-1')).rejects.toMatchObject({
      status: 400,
    });
    expect(firebase.sendPasswordReset).not.toHaveBeenCalled();
  });
});
