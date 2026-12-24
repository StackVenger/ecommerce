import { readFirebaseToken, splitName } from '../firebase/firebase-login';
import { SocialAuthService } from '../social-auth.service';

const now = Date.now();
const token = (over: Record<string, unknown> = {}, provider = 'google.com') =>
  ({
    uid: 'fb1',
    email: 'Buyer@Example.com',
    email_verified: true,
    auth_time: Math.floor(now / 1000),
    name: 'Md Rahim Uddin',
    firebase: { sign_in_provider: provider },
    ...over,
  }) as any;

describe('readFirebaseToken', () => {
  it('reads a confirmed Google login', () => {
    expect(readFirebaseToken(token(), { passwordLogin: false })).toMatchObject({
      uid: 'fb1',
      provider: 'GOOGLE',
      email: 'buyer@example.com',
      firstName: 'Md Rahim',
      lastName: 'Uddin',
    });
  });

  it('refuses an unconfirmed email', () => {
    expect(() =>
      readFirebaseToken(token({ email_verified: false }, 'password'), { passwordLogin: true }),
    ).toThrow('confirm your email');
  });

  it('refuses passwords while they are kept by the shop, and unknown methods', () => {
    expect(() => readFirebaseToken(token({}, 'password'), { passwordLogin: false })).toThrow();
    for (const method of ['anonymous', 'custom', 'phone', 'emailLink']) {
      expect(() => readFirebaseToken(token({}, method), { passwordLogin: true })).toThrow();
    }
  });

  it('asks to sign in again after an hour', () => {
    const old = token({ auth_time: Math.floor(now / 1000) - 3700 });
    expect(() => readFirebaseToken(old, { passwordLogin: true })).toThrow('sign in again');
  });

  it('copes with short and missing names', () => {
    expect(splitName('Rahim')).toEqual({ firstName: 'Rahim', lastName: '' });
    expect(splitName('  ')).toEqual({ firstName: 'Customer', lastName: '' });
    expect(splitName('x'.repeat(200)).firstName).toHaveLength(50);
  });
});

describe('SocialAuthService.firebaseLogin', () => {
  function build(existing: any, { byUid = null as any, passwordLogin = true } = {}) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(byUid),
        findFirst: jest.fn().mockResolvedValue(existing),
        create: jest.fn(async ({ data }) => ({ id: 'new', ...data })),
        update: jest.fn(async ({ data }) => ({ ...(byUid ?? existing), ...data })),
      },
      account: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      settings: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const sessions = { start: jest.fn().mockResolvedValue({}), endAll: jest.fn() };
    const auth = { linkGuestOrders: jest.fn() };
    const firebase = {
      passwordLogin,
      verify: jest.fn().mockResolvedValue(token()),
      providerHasEmail: jest.fn().mockResolvedValue(true),
    };
    const passwords = {
      holdsPassword: jest.fn().mockResolvedValue(false),
      handOver: jest.fn(),
      endLoginsBeforeReset: jest.fn(),
    };
    const config = { get: (_k: string, d?: unknown) => d };
    const service = new SocialAuthService(
      prisma as any,
      auth as any,
      config as any,
      sessions as any,
      firebase as any,
      passwords as any,
    );
    return { service, prisma, sessions, auth, firebase, passwords };
  }
  const customer = {
    id: 'u1',
    email: 'buyer@example.com',
    role: 'CUSTOMER',
    status: 'ACTIVE',
    emailVerified: true,
    password: 'hash',
    avatar: null,
  };

  it('creates new people as customers only', async () => {
    const { service, prisma, auth } = build(null);
    await service.firebaseLogin('t');
    expect(prisma.user.create.mock.calls[0]![0].data).toMatchObject({
      email: 'buyer@example.com',
      role: 'CUSTOMER',
      emailVerified: true,
      firebaseUid: 'fb1',
    });
    expect(auth.linkGuestOrders).toHaveBeenCalled();
  });

  it('keeps an existing customer, their id and their password with Google', async () => {
    const { service, prisma, sessions, passwords } = build({ ...customer });
    const result = await service.firebaseLogin('t');
    expect(result.user.id).toBe('u1');
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(sessions.endAll).not.toHaveBeenCalled();
    expect(passwords.handOver).not.toHaveBeenCalled();
  });

  it('never opens a staff account by email', async () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      const { service, prisma, sessions } = build({ ...customer, role });
      await expect(service.firebaseLogin('t')).rejects.toMatchObject({ status: 403 });
      expect(prisma.account.upsert).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(sessions.start).not.toHaveBeenCalled();
    }
  });

  it('removes the password and logins of an account nobody had confirmed', async () => {
    const { service, prisma, sessions } = build({ ...customer, emailVerified: false });
    await service.firebaseLogin('t');
    expect(prisma.account.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(sessions.endAll).toHaveBeenCalledWith('u1', expect.objectContaining({ password: null }));
  });

  it('does the same when that account was already linked', async () => {
    const unconfirmed = { ...customer, emailVerified: false };
    const { service, prisma, sessions } = build(null, { byUid: unconfirmed });
    await service.firebaseLogin('t');
    expect(prisma.account.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', providerAccountId: { not: 'fb1' } },
    });
    expect(sessions.endAll).toHaveBeenCalledWith('u1', expect.objectContaining({ password: null }));
  });

  it('changes nothing for a deactivated account', async () => {
    const { service, prisma, sessions } = build({ ...customer, status: 'INACTIVE' });
    await expect(service.firebaseLogin('t')).rejects.toMatchObject({ status: 403 });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(sessions.start).not.toHaveBeenCalled();
  });

  it('finds the account when two first sign-ins happen at once', async () => {
    const { service, prisma } = build(null);
    prisma.user.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValue({ ...customer });
    prisma.user.update.mockResolvedValue({ ...customer } as any);
    await expect(service.firebaseLogin('t')).resolves.toMatchObject({ user: { id: 'u1' } });
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
  });

  it('does not open an existing account with a password the shop did not set', async () => {
    for (const byUid of [null, { ...customer, password: null }]) {
      const { service, firebase, sessions, prisma } = build({ ...customer }, { byUid });
      firebase.verify.mockResolvedValue(token({}, 'password'));
      await expect(service.firebaseLogin('t')).rejects.toMatchObject({
        response: { errorCode: 'EXISTING_ACCOUNT' },
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(sessions.start).not.toHaveBeenCalled();
    }
  });

  it('refuses a Google account attached under someone else’s address', async () => {
    const { service, firebase, sessions, prisma } = build(null, { byUid: { ...customer } });
    firebase.providerHasEmail.mockResolvedValue(false);
    await expect(service.firebaseLogin('t')).rejects.toMatchObject({ status: 403 });
    expect(prisma.account.upsert).not.toHaveBeenCalled();
    expect(sessions.start).not.toHaveBeenCalled();
  });

  it('remembers a password login only when asked to', async () => {
    const { service, firebase, sessions, passwords } = build({ ...customer });
    passwords.holdsPassword.mockResolvedValue(true);
    firebase.verify.mockResolvedValue(token({}, 'password'));
    await service.firebaseLogin('t');
    expect(sessions.start).toHaveBeenLastCalledWith(expect.anything(), { remember: false });
    await service.firebaseLogin('t', { rememberMe: true });
    expect(sessions.start).toHaveBeenLastCalledWith(expect.anything(), { remember: true });
  });
});
