import { ConflictException, NotFoundException } from '@nestjs/common';

import { idempotencyHash, OrderIdempotencyService, parseIdempotencyKey } from '../idempotency';
import {
  OrdersService,
  dhakaDateStamp,
  normalizeBdPhone,
  randomOrderSuffix,
} from '../orders.service';
import { screeningStub } from '../../security/__tests__/screening-stub';

function service(prisma: any) {
  return new OrdersService(
    prisma,
    {} as any,
    { get: jest.fn() } as any,
    { emit: jest.fn() } as any,
    {} as any,
    {} as any,
    screeningStub() as any,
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

describe('Idempotency-Key', () => {
  it('accepts only sensible keys', () => {
    expect(parseIdempotencyKey('3f1c2d1e-6b8a-4c62-9d3e-0a1b2c3d4e5f')).not.toBeNull();
    expect(parseIdempotencyKey('short')).toBeNull();
    expect(parseIdempotencyKey(undefined)).toBeNull();
  });

  it('is tied to the buyer', () => {
    expect(idempotencyHash('buyer-1', 'k')).not.toBe(idempotencyHash('buyer-2', 'k'));
  });

  const redis = { run: jest.fn().mockResolvedValue(null) } as any;

  it('returns the saved order for a repeated key without creating another', async () => {
    const order = { id: 'o1' };
    const prisma = {
      orderSecurityAssessment: { findUnique: jest.fn().mockResolvedValue({ order }) },
    } as any;
    const create = jest.fn();
    await expect(new OrderIdempotencyService(prisma, redis).run('h', create)).resolves.toBe(order);
    expect(create).not.toHaveBeenCalled();
  });

  it('gives a losing simultaneous request the winning order, and passes on real failures', async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ order: 'won' });
    const run = new OrderIdempotencyService(
      { orderSecurityAssessment: { findUnique } } as any,
      redis,
    );
    await expect(run.run('h', () => Promise.reject(new Error('unique')))).resolves.toBe('won');
    findUnique.mockResolvedValue(null);
    await expect(run.run('h', () => Promise.reject(new Error('sold out')))).rejects.toThrow(
      'sold out',
    );
  });
});
