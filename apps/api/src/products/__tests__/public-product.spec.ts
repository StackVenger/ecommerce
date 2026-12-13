import { toPublicProduct } from '../products.service';

/**
 * Public product responses used to include the cost price (SEC-13) and still
 * exposed internal columns after that fix (SEC-01). The public shape is now
 * an allowlist.
 */
describe('toPublicProduct', () => {
  const product = {
    id: 'p1',
    name: 'Casio W-800H',
    slug: 'casio-w-800h',
    sku: 'CAS-W800H',
    price: '2450.00',
    compareAtPrice: null,
    costPrice: '1600.00',
    quantity: 39,
    brandId: 'b1',
    categoryId: 'c1',
    viewCount: 812,
    _count: { reviews: 3 },
    weight: 0.1,
    isDigital: false,
    newInternalColumn: 'secret',
    variants: [
      {
        id: 'v1',
        price: '2600.00',
        costPrice: '1700.00',
        productId: 'p1',
        weight: 0.1,
        quantity: 4,
      },
    ],
  };

  it('keeps only customer-facing fields, including any added later', () => {
    const result = toPublicProduct(product);
    for (const hidden of [
      'costPrice',
      'brandId',
      'categoryId',
      'viewCount',
      '_count',
      'weight',
      'isDigital',
      'newInternalColumn',
    ]) {
      expect(result).not.toHaveProperty(hidden);
    }
    expect(result).toMatchObject({
      id: 'p1',
      name: 'Casio W-800H',
      sku: 'CAS-W800H',
      quantity: 39,
    });
  });

  it('cleans variants the same way', () => {
    const [variant] = toPublicProduct(product).variants as Record<string, unknown>[];
    expect(variant).toEqual({ id: 'v1', price: 2600, quantity: 4 });
  });

  it('sends money as numbers', () => {
    const result = toPublicProduct(product);
    expect(result.price).toBe(2450);
    expect(result.compareAtPrice).toBeNull();
  });
});
