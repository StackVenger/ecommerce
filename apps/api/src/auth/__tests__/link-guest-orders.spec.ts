import { AuthService } from '../auth.service';

/** Issue 44: guest orders did not follow the customer into a new account. */
describe('AuthService.verifyEmail links guest orders', () => {
  function build() {
    const prisma = {
      user: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'u1', email: 'buyer@example.com', emailVerified: false }),
        update: jest.fn().mockResolvedValue({}),
      },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const config = { get: jest.fn((_k: string, d?: unknown) => d ?? 'x') };
    const service = new AuthService(prisma as any, {} as any, config as any, {} as any);
    return { service, prisma };
  }

  it('attaches guest orders with the verified email, only unowned ones', async () => {
    const { service, prisma } = build();
    const result = await service.verifyEmail({ token: 't', email: 'buyer@example.com' } as any);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          email: { equals: 'buyer@example.com', mode: 'insensitive' },
        }),
      }),
    );
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { userId: null, guestEmail: { equals: 'buyer@example.com', mode: 'insensitive' } },
      data: { userId: 'u1' },
    });
    expect(result.message).toMatch(/2 earlier orders/);
  });

  it('does not link orders when the code was not bound to an email', async () => {
    const { service, prisma } = build();
    await service.verifyEmail({ token: 't' } as any);
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('locks codes for that email for a while after 5 wrong attempts, keeping the code', async () => {
    const { service, prisma } = build();
    prisma.user.findFirst.mockResolvedValue(null);
    for (let i = 0; i < 5; i++) {
      await service
        .verifyEmail({ token: '000000', email: 'buyer@example.com' } as any)
        .catch(() => undefined);
    }
    prisma.user.findFirst.mockClear();
    const locked = await service
      .verifyEmail({ token: '123456', email: 'Buyer@example.com' } as any)
      .catch((e) => e);
    expect(locked.getStatus()).toBe(429);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('counts parallel guesses before looking them up, so they cannot exceed the limit', async () => {
    const { service, prisma } = build();
    prisma.user.findFirst.mockResolvedValue(null);
    await Promise.all(
      Array.from({ length: 10 }, () =>
        service
          .verifyEmail({ token: '000000', email: 'buyer@example.com' } as any)
          .catch(() => undefined),
      ),
    );
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(5);
  });
});
