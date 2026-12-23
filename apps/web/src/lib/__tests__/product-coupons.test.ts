import {
  bestOffer,
  couponOfferLabel,
  couponShortLabel,
  indexOffers,
  slugFromHref,
} from '../product-coupons';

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

  it('keeps every offer of a product, by id and slug', () => {
    const index = indexOffers([offer('BIG', 200), offer('SMALL', 50)]);
    expect(index.get('p1')?.map((o) => o.code)).toEqual(['BIG', 'SMALL']);
    expect(index.get('watch-one')?.map((o) => o.code)).toEqual(['BIG', 'SMALL']);
  });

  it('picks the offer that saves the most at the price', () => {
    const capped = { ...offer('CAPPED', 50), type: 'PERCENTAGE' as const, maxDiscount: 100 };
    const highMinimum = { ...offer('MINIMUM', 900), minOrderAmount: 50000 };
    const offers = [capped, highMinimum, offer('FLAT', 300)];
    expect(bestOffer(offers, 2000)?.code).toBe('FLAT');
    expect(bestOffer(offers, 60000)?.code).toBe('MINIMUM');
    expect(bestOffer([], 2000)).toBeNull();
  });

  it('writes the short card text', () => {
    expect(couponShortLabel({ type: 'PERCENTAGE', value: 50, maxDiscount: 800 })).toBe(
      '50% off up to ৳800',
    );
    expect(couponShortLabel({ type: 'PERCENTAGE', value: 50, maxDiscount: 0 })).toBe('50% off');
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
