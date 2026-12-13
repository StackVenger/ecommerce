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
    const result = await service.verifyEmail({ token: 't' } as any);
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { userId: null, guestEmail: { equals: 'buyer@example.com', mode: 'insensitive' } },
      data: { userId: 'u1' },
    });
    expect(result.message).toMatch(/2 earlier orders/);
  });
});
