import { listingVariant } from '../listing-variant';

describe('listingVariant', () => {
  it('is null without variants', () => {
    expect(listingVariant(undefined)).toBeNull();
    expect(listingVariant([])).toBeNull();
  });

  it('is the default variant while it is in stock', () => {
    const v = [
      { id: 'a', quantity: 5 },
      { id: 'b', isDefault: true, quantity: 2 },
    ];
    expect(listingVariant<{ id: string; quantity: number }>(v)?.id).toBe('b');
  });

  it('is the first option in stock when the default is sold out', () => {
    const v = [
      { id: 'a', isDefault: true, quantity: 0 },
      { id: 'b', quantity: 0 },
      { id: 'c', quantity: 10 },
    ];
    expect(listingVariant<{ id: string; quantity: number }>(v)?.id).toBe('c');
  });

  it('is the default when everything is sold out', () => {
    const v = [
      { id: 'a', quantity: 0 },
      { id: 'b', isDefault: true, quantity: 0 },
    ];
    expect(listingVariant<{ id: string; quantity: number }>(v)?.id).toBe('b');
  });
});
