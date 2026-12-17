import { allProducts, discountPercent } from '../deals';

describe('allProducts', () => {
  it('follows every page, not just the first', async () => {
    const pages: Record<number, unknown[]> = { 1: [1, 2], 2: [3], 3: [4] };
    const seen: string[] = [];
    const items = await allProducts(async (path) => {
      seen.push(path);
      const page = Number(/page=(\d+)/.exec(path)?.[1]);
      return { data: pages[page], meta: { totalPages: 3 } };
    }, 'categorySlug=watches');
    expect(items).toEqual([1, 2, 3, 4]);
    expect(seen[0]).toBe('/products?limit=100&page=1&categorySlug=watches');
  });

  it('is null when the first page fails, and keeps what it has after that', async () => {
    expect(await allProducts(async () => null)).toBeNull();
    const items = await allProducts(async (path) =>
      path.includes('page=1') ? { data: { products: ['a'] }, meta: { totalPages: 2 } } : null,
    );
    expect(items).toEqual(['a']);
  });
});

describe('discountPercent', () => {
  it('rounds down and ignores non-discounts', () => {
    expect(discountPercent(150000, 200000)).toBe(25);
    expect(discountPercent(3450, 4500)).toBe(23);
    expect(discountPercent(99, 100.9)).toBe(1);
    expect(discountPercent(100, 100)).toBe(0);
    expect(discountPercent(100, null)).toBe(0);
  });
});
