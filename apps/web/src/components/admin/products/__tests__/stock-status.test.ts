import { levelFor, needsRestock, summarizeStock } from '../stock-status';

describe('stock status', () => {
  it('rates a single stock line against its alert level', () => {
    expect(levelFor(0, 5)).toBe('out');
    expect(levelFor(5, 5)).toBe('low');
    expect(levelFor(6, 5)).toBe('in');
  });

  it('product without variants uses its own quantity and alert level', () => {
    const s = summarizeStock({ quantity: 4, threshold: 5 });
    expect(s).toMatchObject({ level: 'low', units: 4, threshold: 5, variantCount: 0 });
    expect(needsRestock(s)).toBe(true);
  });

  it('plenty in total but some variants low → "restock variants", not "low stock"', () => {
    const s = summarizeStock({
      quantity: 0,
      threshold: 10,
      variants: [
        { quantity: 30, lowStockThreshold: 5 },
        { quantity: 2, lowStockThreshold: 5 },
        { quantity: 2, lowStockThreshold: 5 },
      ],
    });
    expect(s).toMatchObject({ level: 'variants', units: 34, lowVariants: 2, soldOutVariants: 0 });
    expect(needsRestock(s)).toBe(true);
  });

  it('every variant low or sold out → low; all sold out → out', () => {
    expect(
      summarizeStock({
        quantity: 0,
        threshold: 0,
        variants: [
          { quantity: 1, lowStockThreshold: 3 },
          { quantity: 0, lowStockThreshold: 3 },
        ],
      }).level,
    ).toBe('low');
    expect(
      summarizeStock({
        quantity: 0,
        threshold: 0,
        variants: [{ quantity: 0, lowStockThreshold: 3 }],
      }).level,
    ).toBe('out');
  });

  it('ignores inactive variants', () => {
    const s = summarizeStock({
      quantity: 0,
      threshold: 0,
      variants: [
        { quantity: 20, lowStockThreshold: 5 },
        { quantity: 0, lowStockThreshold: 5, isActive: false },
      ],
    });
    expect(s).toMatchObject({ level: 'in', variantCount: 1, soldOutVariants: 0 });
  });
});
