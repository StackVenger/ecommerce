import { planProductSkus } from '../product-sku-plan';

describe('giving existing products base and variant SKUs', () => {
  it('makes a base from the name and variant SKUs from it', () => {
    const changes = planProductSkus([
      {
        id: 'p1',
        name: 'Apple',
        sku: 'APPLE-7FBKCXE',
        variants: [
          { id: 'v1', name: 'Black', sku: 'APPLE-BLA-X1Z', values: ['Black'] },
          { id: 'v2', name: 'Red / XL', sku: 'R', values: [] },
        ],
      },
    ]);
    expect(changes.map((c) => [c.id, c.to])).toEqual([
      ['p1', 'APPLE'],
      ['v1', 'APPLE-BLACK'],
      ['v2', 'APPLE-RED-XL'],
    ]);
  });

  it('numbers clashes and skips SKUs that are already right', () => {
    const changes = planProductSkus([
      { id: 'p1', name: 'Vivo F23', sku: 'VIVO-F23', variants: [] },
      { id: 'p2', name: 'vivo f23!', sku: 'X', variants: [] },
    ]);
    expect(changes.map((c) => [c.id, c.to])).toEqual([['p2', 'VIVO-F23-2']]);
  });
});
