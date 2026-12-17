import { pickRelated, toCardProduct } from '../related-products';

const p = (id: string, extra: object = {}) => ({
  id,
  slug: id,
  name: id,
  price: 100,
  quantity: 5,
  ...extra,
});

describe('pickRelated', () => {
  it('keeps the order of closeness, skips the current product and duplicates', () => {
    const out = pickRelated('a', [[p('a'), p('b'), p('c')], [p('c'), p('d')], [p('e')]], 8);
    expect(out.map((x) => x.id)).toEqual(['b', 'c', 'd', 'e']);
  });

  it('puts sold-out products last and caps the count', () => {
    const out = pickRelated('x', [[p('b', { quantity: 0 }), p('c'), p('d')]], 2);
    expect(out.map((x) => x.id)).toEqual(['c', 'd']);
  });

  it('uses the default variant price and drops a compare-at that is no discount', () => {
    const card = toCardProduct(
      p('v', {
        compareAtPrice: 50,
        variants: [
          {
            id: 'v1',
            isDefault: true,
            price: 120,
            compareAtPrice: 150,
            quantity: 2,
            images: [{ url: '/v.jpg' }],
          },
        ],
      }),
    );
    expect(card).toMatchObject({
      price: 120,
      compareAtPrice: 150,
      stock: 2,
      image: '/v.jpg',
      defaultVariantId: 'v1',
    });
    expect(toCardProduct(p('n', { compareAtPrice: 80 })).compareAtPrice).toBeNull();
  });
});
