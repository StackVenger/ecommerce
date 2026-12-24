import { SocialAuthService } from '../social-auth.service';

/**
 * A Google access token doesn't say which app it was issued to in a way this
 * endpoint checked, so any other site a person signed in to with Google could
 * use theirs to log in here. Only ID tokens issued to this shop are accepted.
 */
describe('SocialAuthService.googleLogin', () => {
  function build(clientId = '') {
    const prisma = {
      account: { findUnique: jest.fn(), create: jest.fn() },
      user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    };
    const config = {
      get: jest.fn((key: string, d?: unknown) => (key === 'GOOGLE_CLIENT_ID' ? clientId : d)),
    };
    const sessions = { start: jest.fn() };
    const service = new SocialAuthService(
      prisma as any,
      {} as any,
      config as any,
      sessions as any,
      {} as any,
      {} as any,
    );
    return { service, prisma, sessions };
  }

  afterEach(() => jest.restoreAllMocks());

  it('never signs anyone in with an access token', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ sub: '1', email: 'admin@example.com', email_verified: true }),
    } as any);
    const { service, prisma, sessions } = build('shop-client-id');
    await expect((service.googleLogin as any)(undefined, 'token-of-another-app')).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(sessions.start).not.toHaveBeenCalled();
  });

  it('refuses ID tokens when the shop has no Google client ID', async () => {
    const { service } = build('');
    const verify = jest.spyOn((service as any).googleClient, 'verifyIdToken');
    await expect(service.googleLogin('some-id-token')).rejects.toMatchObject({ status: 400 });
    expect(verify).not.toHaveBeenCalled();
  });

  it('checks that the ID token was issued to this shop', async () => {
    const { service } = build('shop-client-id');
    const verify = jest
      .spyOn((service as any).googleClient, 'verifyIdToken')
      .mockRejectedValue(new Error('Wrong recipient') as never);
    await expect(service.googleLogin('some-id-token')).rejects.toMatchObject({ status: 401 });
    expect(verify).toHaveBeenCalledWith({ idToken: 'some-id-token', audience: 'shop-client-id' });
  });
});
