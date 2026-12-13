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

  it('cancels the code after 5 wrong attempts for that email', async () => {
    const { service, prisma } = build();
    prisma.user.findFirst.mockResolvedValue(null);
    (prisma.user as any).updateMany = jest.fn().mockResolvedValue({ count: 1 });
    for (let i = 0; i < 5; i++) {
      await service
        .verifyEmail({ token: '000000', email: 'buyer@example.com' } as any)
        .catch(() => undefined);
    }
    expect((prisma.user as any).updateMany).toHaveBeenCalledTimes(1);
    expect((prisma.user as any).updateMany).toHaveBeenCalledWith({
      where: { email: { equals: 'buyer@example.com', mode: 'insensitive' }, emailVerified: false },
      data: { verifyToken: null, verifyTokenExp: null },
    });
  });
});
