import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';

import { type CheckoutDto, PaymentMethod } from '../dto/checkout.dto';
import { IdempotencyCache, parseIdempotencyKey } from '../idempotency';
import {
  ORDERS_PER_HOUR_LIMIT,
  OrdersService,
  dhakaDateStamp,
  normalizeBdPhone,
  randomOrderSuffix,
} from '../orders.service';

function service(prisma: any) {
  return new OrdersService(
    prisma,
    {} as any,
    { get: jest.fn() } as any,
    { emit: jest.fn() } as any,
    {} as any,
    {} as any,
  );
}

/** SEC-11 / BE-15: order numbers were sequential and dated in UTC. */
describe('order numbers', () => {
  it('use the Bangladesh date: 00:30 on 9 Dec (BDT) is still 8 Dec in UTC', () => {
    expect(dhakaDateStamp(new Date('2026-12-08T18:30:00Z'))).toBe('261209');
    expect(dhakaDateStamp(new Date('2026-12-08T17:59:00Z'))).toBe('261208');
  });

  it('end in 5 unpredictable, unambiguous characters', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 50 }, () => service({}).generateOrderNumber()),
    );
    for (const n of numbers) {
      expect(n).toMatch(/^ORD-\d{6}-[2-9A-HJKMNP-Z]{5}$/);
    }
    expect(new Set(numbers).size).toBe(50);
    expect(randomOrderSuffix()).toHaveLength(5);
  });
});

describe('normalizeBdPhone', () => {
  it('reads common ways of writing a BD mobile number', () => {
    expect(normalizeBdPhone('01712345678')).toBe('01712345678');
    expect(normalizeBdPhone('+880 1712-345678')).toBe('01712345678');
    expect(normalizeBdPhone('8801712345678')).toBe('01712345678');
    expect(normalizeBdPhone('12345')).toBeNull();
    expect(normalizeBdPhone('01212345678')).toBeNull();
  });
});

/** SEC-05: the tracker answered for any order number, with no second check. */
describe('OrdersService.findGuestOrder', () => {
  const order = {
    orderNumber: 'ORD-261209-X8K2P',
    status: 'PENDING',
    createdAt: new Date(),
    subtotal: 2450,
    shippingCost: 0,
    discountAmount: 0,
    totalAmount: 2450,
    guestPhone: '01712345678',
    guestEmail: null,
    user: null,
    shippingAddress: { phone: '01712345678' },
    items: [],
    payments: [{ method: 'CASH_ON_DELIVERY' }],
  };
  const build = (found: unknown) =>
    service({ order: { findUnique: jest.fn().mockResolvedValue(found) } });

  it('shows the order when the phone matches, in any format', async () => {
    const result = await build(order).findGuestOrder('ORD-261209-X8K2P', {
      phone: '+880 1712 345678',
    });
    expect(result.total).toBe(2450);
    expect(result).not.toHaveProperty('guestPhone');
  });

  it('gives the same 404 for a wrong phone and for a missing order', async () => {
    const wrong = await build(order)
      .findGuestOrder('ORD-261209-X8K2P', { phone: '01899999999' })
      .catch((e) => e);
    const missing = await build(null)
      .findGuestOrder('ORD-261209-AAAAA', { phone: '01899999999' })
      .catch((e) => e);
    expect(wrong).toBeInstanceOf(NotFoundException);
    expect(missing).toBeInstanceOf(NotFoundException);
    expect(wrong.message).toBe(missing.message);
    expect(wrong.message).not.toContain('ORD-');
  });

  it('needs a phone or email', async () => {
    await expect(build(order).findGuestOrder('ORD-261209-X8K2P')).rejects.toThrow(
      /phone number or email/,
    );
  });
});

/** SEC-03: unlimited guest COD orders could be placed by a script. */
describe('OrdersService.createOrder hourly limit', () => {
  const dto = {
    shippingMethodId: 'standard',
    paymentMethod: PaymentMethod.COD,
    guestPhone: '+8801712345678',
  } as CheckoutDto;

  it(`refuses a phone number's order beyond ${ORDERS_PER_HOUR_LIMIT} an hour (429)`, async () => {
    const prisma = { order: { count: jest.fn().mockResolvedValue(ORDERS_PER_HOUR_LIMIT) } };
    const svc = service(prisma);
    jest.spyOn(svc, 'validateCheckout').mockResolvedValue({ valid: true, errors: [] } as any);
    const err = await svc.createOrder(dto, undefined, 'sess').catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(prisma.order.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: [{ guestPhone: '01712345678' }, { shippingAddress: { phone: '01712345678' } }],
      }),
    });
  });
});

/** BE-13: the last unit must go to exactly one buyer. */
describe('stock commit', () => {
  it('turns a sale that would take stock below zero into a 409', async () => {
    const svc = service({});
    const tx = { product: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } };
    await expect(
      (svc as any).commitOrderStock(tx, [
        { productId: 'p1', variantId: null, quantity: 1, productName: 'Casio W-800H' },
      ]),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('IdempotencyCache', () => {
  it('returns the first result for a repeated key and runs the work once', async () => {
    const cache = new IdempotencyCache<string>();
    const work = jest.fn().mockResolvedValue('ORD-1');
    const [a, b] = await Promise.all([cache.run('k', work), cache.run('k', work)]);
    expect([a, b]).toEqual(['ORD-1', 'ORD-1']);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('forgets a failed attempt so it can be retried', async () => {
    const cache = new IdempotencyCache<string>();
    await expect(cache.run('k', () => Promise.reject(new Error('x')))).rejects.toThrow();
    await new Promise((r) => setImmediate(r));
    await expect(cache.run('k', () => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('accepts only sensible keys', () => {
    expect(parseIdempotencyKey('3f1c2d1e-6b8a-4c62-9d3e-0a1b2c3d4e5f')).not.toBeNull();
    expect(parseIdempotencyKey('short')).toBeNull();
    expect(parseIdempotencyKey(undefined)).toBeNull();
  });
});
