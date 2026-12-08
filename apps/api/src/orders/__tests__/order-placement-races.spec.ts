import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { type CheckoutDto, PaymentMethod } from '../dto/checkout.dto';
import { OrdersService, isOrderNumberConflict } from '../orders.service';

/**
 * Two checkouts at the same moment used to get the same order number and the
 * second one failed with a 500. A double-submitted cart also failed with 500.
 */
describe('OrdersService.createOrder — concurrent placement', () => {
  const orderNumberTaken = () =>
    new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['orderNumber'] },
    });

  const dto = {
    addressId: 'addr-1',
    shippingMethodId: 'standard',
    paymentMethod: PaymentMethod.COD,
  } as CheckoutDto;

  function build() {
    const prisma: any = {
      cart: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cart-1',
          items: [
            {
              productId: 'p1',
              variantId: null,
              quantity: 1,
              price: 2450,
              product: { name: 'Watch', images: [] },
            },
          ],
        }),
      },
      address: { findFirst: jest.fn().mockResolvedValue({ id: 'addr-1' }) },
      order: { count: jest.fn().mockResolvedValue(2) },
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    const config = { get: jest.fn().mockReturnValue('http://localhost') };
    const events = { emit: jest.fn() };
    const service = new OrdersService(
      prisma,
      {} as any,
      config as any,
      events as any,
      {} as any,
      {} as any,
    );
    jest
      .spyOn(service, 'validateCheckout')
      .mockResolvedValue({ valid: true, total: 2450, errors: [] } as any);
    return { service, prisma };
  }

  it('recognises only order-number unique violations as retryable', () => {
    expect(isOrderNumberConflict(orderNumberTaken())).toBe(true);
    expect(isOrderNumberConflict(new Error('boom'))).toBe(false);
    expect(
      isOrderNumberConflict(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['email'] },
        }),
      ),
    ).toBe(false);
  });

  it('moves to the next number when the first is taken', async () => {
    const { service } = build();
    expect(await service.generateOrderNumber()).toMatch(/-0003$/);
    expect(await service.generateOrderNumber(1)).toMatch(/-0004$/);
  });

  it('retries with a new order number instead of failing', async () => {
    const { service, prisma } = build();
    prisma.$transaction
      .mockRejectedValueOnce(orderNumberTaken())
      .mockResolvedValueOnce({ id: 'o1', orderNumber: 'ORD-x-0004' });

    await service.createOrder(dto, 'user-1').catch(() => undefined);

    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.order.count).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const { service, prisma } = build();
    prisma.$transaction.mockRejectedValueOnce(new Error('stock conflict'));
    await expect(service.createOrder(dto, 'user-1')).rejects.toThrow('stock conflict');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('answers a double-submitted cart with 409, not 500', async () => {
    const { service, prisma } = build();
    const tx = { cartItem: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) } };
    prisma.$transaction.mockImplementation((fn: any) => fn(tx));
    await expect(service.createOrder(dto, 'user-1')).rejects.toThrow(ConflictException);
  });
});
