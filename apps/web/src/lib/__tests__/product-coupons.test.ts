import { couponOfferLabel, indexOffers, slugFromHref } from '../product-coupons';

describe('product coupons', () => {
  const offer = (code: string, value: number) => ({
    code,
    type: 'FIXED_AMOUNT' as const,
    value,
    maxDiscount: null,
    minOrderAmount: null,
    expiresAt: null,
    products: [{ id: 'p1', slug: 'watch-one' }],
  });

  it('keeps the first (biggest) offer per product, by id and slug', () => {
    const index = indexOffers([offer('BIG', 200), offer('SMALL', 50)]);
    expect(index.get('p1')?.code).toBe('BIG');
    expect(index.get('watch-one')?.code).toBe('BIG');
  });

  it('reads the slug from a product link', () => {
    expect(slugFromHref('/products/watch-one?ref=home')).toBe('watch-one');
    expect(slugFromHref('/categories/watches')).toBeNull();
  });

  it('labels fixed and percentage offers', () => {
    expect(couponOfferLabel({ type: 'FIXED_AMOUNT', value: 1000 })).toBe('৳1,000 off');
    expect(couponOfferLabel({ type: 'PERCENTAGE', value: 10 })).toBe('10% off');
  });
});
