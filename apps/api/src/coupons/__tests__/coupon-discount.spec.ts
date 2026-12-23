import { BadRequestException } from '@nestjs/common';

import {
  calculateCouponDiscount,
  couponEligibleAmount,
  couponMinimumError,
  couponProductsMessage,
  isScopedCoupon,
} from '../coupon-discount';
import { CouponsService } from '../coupons.service';

/** A 150% coupon used to be accepted and bring the items total to ৳0. */
describe('coupon discount rules', () => {
  it('caps a percentage at 100% and never exceeds the amount', () => {
    expect(calculateCouponDiscount({ type: 'PERCENTAGE', value: 150 }, 2450)).toBe(2450);
    expect(calculateCouponDiscount({ type: 'FIXED_AMOUNT', value: 5000 }, 2450)).toBe(2450);
  });

  it('applies a positive maximum discount and ignores a 0 maximum', () => {
    expect(calculateCouponDiscount({ type: 'PERCENTAGE', value: 10, maxDiscount: 300 }, 7350)).toBe(
      300,
    );
    expect(calculateCouponDiscount({ type: 'PERCENTAGE', value: 10, maxDiscount: 0 }, 7350)).toBe(
      735,
    );
    expect(
      calculateCouponDiscount({ type: 'PERCENTAGE', value: 10, maxDiscount: null }, 7350),
    ).toBe(735);
  });

  it('gives a fixed discount as is', () => {
    expect(calculateCouponDiscount({ type: 'FIXED_AMOUNT', value: '300' }, 2450)).toBe(300);
  });

  it('refuses to create or update a percentage coupon above 100%', async () => {
    const prisma = {
      coupon: {
        findUnique: jest.fn().mockResolvedValue({ id: 'c1', type: 'PERCENTAGE', value: 10 }),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };
    const service = new CouponsService(prisma as any);
    await expect(
      service.create({
        code: 'BAD',
        discountType: 'PERCENTAGE',
        discountValue: 150,
        startDate: new Date().toISOString(),
      } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(service.update('c1', { discountValue: 101 } as any)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.coupon.create).not.toHaveBeenCalled();
    expect(prisma.coupon.update).not.toHaveBeenCalled();
  });
});

describe('couponEligibleAmount', () => {
  const lines = [
    { productId: 'a', categoryId: 'c1', lineTotal: 1000 },
    { productId: 'b', categoryId: 'c2', lineTotal: 500 },
  ];

  it('uses the whole cart for a store-wide coupon', () => {
    expect(couponEligibleAmount({}, lines)).toBe(1500);
    expect(isScopedCoupon({ applicableProducts: [], applicableCategories: [] })).toBe(false);
  });

  it('uses only the coupon products', () => {
    expect(couponEligibleAmount({ applicableProducts: ['b'] }, lines)).toBe(500);
    expect(isScopedCoupon({ applicableProducts: ['b'] })).toBe(true);
  });

  it('counts category matches too', () => {
    expect(couponEligibleAmount({ applicableCategories: ['c1'] }, lines)).toBe(1000);
  });

  it('is 0 when none of the products are in the cart', () => {
    expect(couponEligibleAmount({ applicableProducts: ['z'] }, lines)).toBe(0);
  });

  it('caps a fixed product coupon at that product total', () => {
    const amount = couponEligibleAmount({ applicableProducts: ['b'] }, lines);
    expect(calculateCouponDiscount({ type: 'FIXED_AMOUNT', value: 800 }, amount)).toBe(500);
  });
});

describe('couponMinimumError', () => {
  it('counts only the coupon products for a product coupon', () => {
    const coupon = { applicableProducts: ['a'], minOrderAmount: 50000 };
    // ৳40,000 of the product + ৳10,000 of something else is not enough
    expect(couponMinimumError(coupon, 50000, 40000)).toMatch(/৳50,000 or more of its own products/);
    expect(couponMinimumError(coupon, 60000, 50000)).toBeNull();
  });

  it('counts the whole cart for a store-wide coupon', () => {
    const coupon = { minOrderAmount: 50000 };
    expect(couponMinimumError(coupon, 50000, 50000)).toBeNull();
    expect(couponMinimumError(coupon, 49000, 49000)).toMatch(/Minimum order of ৳50,000/);
  });

  it('is fine without a minimum', () => {
    expect(couponMinimumError({ applicableProducts: ['a'] }, 10, 0)).toBeNull();
  });
});

describe('couponProductsMessage', () => {
  it.each([
    [[], /only for specific products/],
    [['A'], /only works for "A"\. /],
    [['A', 'B'], /only works for "A" and "B"\. /],
    [['A', 'B', 'C', 'D'], /only works for "A", "B" and 2 more products\. /],
  ])('names the products: %j', (names, expected) => {
    expect(couponProductsMessage(names)).toMatch(expected);
  });
});
