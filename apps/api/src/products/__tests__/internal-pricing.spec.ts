import { withoutInternalPricing } from '../products.service';

/** Public product responses used to include the cost price. */
describe('withoutInternalPricing', () => {
  it('removes cost price from the product and its variants', () => {
    const result = withoutInternalPricing({
      id: 'p1',
      price: '100',
      costPrice: '60',
      variants: [{ id: 'v1', price: '110', costPrice: '65' }],
    });
    expect(result).toEqual({ id: 'p1', price: '100', variants: [{ id: 'v1', price: '110' }] });
  });

  it('leaves products without variants alone', () => {
    expect(withoutInternalPricing({ id: 'p1', costPrice: '60' })).toEqual({ id: 'p1' });
  });
});
