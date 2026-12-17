import {
  leadVariant,
  priceRange,
  productPricesFromVariants,
  variantsMissingPrice,
} from '../variant-pricing';

const v = (price: number | null, extra: object = {}) => ({
  price,
  compareAtPrice: null as number | null,
  costPrice: null as number | null,
  ...extra,
});

describe('variant pricing', () => {
  it('leads with the default variant on sale, else the first on sale', () => {
    expect(leadVariant([v(1), v(2, { isDefault: true })])?.price).toBe(2);
    expect(leadVariant([v(1, { isActive: false }), v(2)])?.price).toBe(2);
    expect(leadVariant([v(1, { isDefault: true, isActive: false }), v(3)])?.price).toBe(3);
    expect(leadVariant([])).toBeNull();
  });

  it('copies the lead variant prices to the product, dropping a compare-at that is no discount', () => {
    expect(
      productPricesFromVariants([
        v(1500, { isDefault: true, compareAtPrice: 2000, costPrice: 900 }),
        v(1800),
      ]),
    ).toEqual({ price: 1500, compareAtPrice: 2000, costPrice: 900 });
    expect(productPricesFromVariants([v(1500, { compareAtPrice: 1500 })])?.compareAtPrice).toBe(
      null,
    );
    expect(productPricesFromVariants([v(null)])).toBeNull();
  });

  it('ranges and missing prices', () => {
    const list = [v(1500), v(1800), v(900, { isActive: false }), v(null)];
    expect(priceRange(list, 'price')).toEqual({ min: 1500, max: 1800 });
    expect(priceRange(list, 'costPrice')).toBeNull();
    expect(variantsMissingPrice(list)).toBe(1);
  });
});
