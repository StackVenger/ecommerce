import { customerListingWhere, customerListingOrder } from '../../products/customer-listing';
import { SearchService, buildSearchWhere, toDisplayPrices } from '../search.service';

/**
 * /search and /search/suggest returned 500 for every query: the raw SQL used
 * columns the products table does not have. Search now goes through Prisma.
 */
describe('product search', () => {
  it('matches every word against name, SKU, brand, tags or description', () => {
    const where = buildSearchWhere({ query: '  casio   G-Shock ' });
    // Sold-out products are found too (listed after the in-stock ones).
    expect(where.status).toEqual({ in: ['ACTIVE', 'OUT_OF_STOCK'] });
    const and = where.AND as Array<{ OR?: unknown[] }>;
    expect(and).toHaveLength(2);
    expect(JSON.stringify(and[1])).toContain('"contains":"G-Shock"');
  });

  it('lists everything matching the filters when the query is empty', () => {
    const where = buildSearchWhere({ query: '', categoryId: 'c1', inStock: true, maxPrice: 5000 });
    expect(where.AND).toEqual([
      { categoryId: 'c1' },
      { price: { lte: 5000 } },
      { quantity: { gt: 0 } },
    ]);
  });

  it('shows the compare-at price struck through only when it is higher', () => {
    expect(toDisplayPrices('13500', '14900')).toEqual({ price: 14900, salePrice: 13500 });
    expect(toDisplayPrices('13500', null)).toEqual({ price: 13500, salePrice: null });
    expect(toDisplayPrices('13500', '13000')).toEqual({ price: 13500, salePrice: null });
  });

  it('lists in-stock products before sold-out ones, whatever the sort', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { product: { findMany, count: jest.fn().mockResolvedValue(0) } };
    const service = new SearchService(prisma as any);
    await service.search({ query: 'vivo', sortBy: 'price_asc' });
    expect(findMany.mock.calls[0][0].orderBy).toEqual([{ status: 'asc' }, { price: 'asc' }]);
    await service.search({ query: 'vivo' });
    expect(findMany.mock.calls[1][0].orderBy[0]).toEqual({ status: 'asc' });
  });

  it('the product search page (product list with ?search) includes sold-out products', () => {
    expect(customerListingWhere(true)).toEqual({ in: ['ACTIVE', 'OUT_OF_STOCK'] });
    // Category pages and plain product lists keep hiding them.
    expect(customerListingWhere(false)).toBe('ACTIVE');
    expect(customerListingOrder(true, { createdAt: 'desc' })).toEqual([
      { status: 'asc' },
      { createdAt: 'desc' },
    ]);
    expect(customerListingOrder(false, { createdAt: 'desc' })).toEqual([{ createdAt: 'desc' }]);
  });

  it('returns the shape the storefront renders', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            name: 'Casio G-Shock',
            slug: 'casio-g-shock',
            shortDescription: null,
            price: '13500',
            compareAtPrice: '14900',
            averageRating: '4.5',
            totalReviews: 2,
            images: [{ url: 'a.webp' }, { url: 'b.webp' }],
            category: { name: 'Sports' },
            brand: { name: 'Casio' },
          },
        ]),
        count: jest.fn().mockResolvedValue(41),
      },
    };
    const result = await new SearchService(prisma as any).search({ query: 'casio', limit: 20 });
    expect(result.products[0]).toEqual({
      id: 'p1',
      name: 'Casio G-Shock',
      slug: 'casio-g-shock',
      description: null,
      price: 14900,
      salePrice: 13500,
      images: ['a.webp', 'b.webp'],
      averageRating: 4.5,
      reviewCount: 2,
      categoryName: 'Sports',
      brandName: 'Casio',
    });
    expect(result.pagination).toEqual({ total: 41, page: 1, limit: 20, pages: 3 });
  });

  it('puts suggestions whose name starts with the text first', async () => {
    const row = (name: string) => ({
      id: name,
      name,
      slug: name,
      price: '100',
      compareAtPrice: null,
      images: [],
      category: null,
    });
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([row('Edifice by Casio'), row('Casio Duro')]),
      },
    };
    const names = (await new SearchService(prisma as any).suggest('cas')).map((s) => s.name);
    expect(names).toEqual(['Casio Duro', 'Edifice by Casio']);
  });
});
