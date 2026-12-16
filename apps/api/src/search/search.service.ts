import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

export interface SearchParams {
  query: string;
  page?: number;
  limit?: number;
  categoryId?: string;
  brandId?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'rating';
  inStock?: boolean;
}

interface SearchResult {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  salePrice: number | null;
  images: string[];
  /** The photo cards cross-fade to on hover, or null. */
  hoverImageUrl: string | null;
  averageRating: number;
  reviewCount: number;
  categoryName: string | null;
  brandName: string | null;
}

interface SuggestResult {
  id: string;
  name: string;
  slug: string;
  price: number;
  salePrice: number | null;
  image: string | null;
  categoryName: string | null;
}

/**
 * Products on sale and sold-out ones are searchable (so customers can still
 * find something they saw before); sold-out ones come last, see IN_STOCK_FIRST.
 * Drafts and archived products never are.
 */
const SEARCHABLE: Prisma.ProductWhereInput = { status: { in: ['ACTIVE', 'OUT_OF_STOCK'] } };

/** ProductStatus sorts ACTIVE before OUT_OF_STOCK. */
const IN_STOCK_FIRST: Prisma.ProductOrderByWithRelationInput = { status: 'asc' };

const MAX_LIMIT = 100;

/**
 * Every word of the query must match the name, SKU, brand, tags or
 * description. Plain substring matching (not to_tsquery) so terms like
 * "G-Shock" or "GA-2100" match as typed.
 */
export function buildSearchWhere(params: {
  query?: string;
  categoryId?: string;
  brandId?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
}): Prisma.ProductWhereInput {
  const words = (params.query ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const and: Prisma.ProductWhereInput[] = words.map((word) => ({
    OR: [
      { name: { contains: word, mode: 'insensitive' } },
      { sku: { contains: word, mode: 'insensitive' } },
      { brand: { name: { contains: word, mode: 'insensitive' } } },
      { tags: { has: word.toLowerCase() } },
      { description: { contains: word, mode: 'insensitive' } },
    ],
  }));

  if (params.categoryId) {
    and.push({ categoryId: params.categoryId });
  }
  if (params.brandId) {
    and.push({ brandId: params.brandId });
  }
  if (params.minPrice !== undefined && Number.isFinite(params.minPrice)) {
    and.push({ price: { gte: params.minPrice } });
  }
  if (params.maxPrice !== undefined && Number.isFinite(params.maxPrice)) {
    and.push({ price: { lte: params.maxPrice } });
  }
  if (params.inStock) {
    and.push({ quantity: { gt: 0 } });
  }

  return { ...SEARCHABLE, AND: and };
}

/**
 * The storefront shows `salePrice` as the price to pay and `price` struck
 * through. Products store the selling price in `price` and the old price in
 * `compareAtPrice`, so map them when the product is discounted.
 */
export function toDisplayPrices(price: unknown, compareAtPrice: unknown) {
  const selling = Number(price);
  const was =
    compareAtPrice === null || compareAtPrice === undefined ? null : Number(compareAtPrice);
  return was !== null && was > selling
    ? { price: was, salePrice: selling }
    : { price: selling, salePrice: null };
}

function orderFor(sortBy: SearchParams['sortBy']): Prisma.ProductOrderByWithRelationInput[] {
  return [IN_STOCK_FIRST, ...sortOrderFor(sortBy)];
}

function sortOrderFor(sortBy: SearchParams['sortBy']): Prisma.ProductOrderByWithRelationInput[] {
  switch (sortBy) {
    case 'price_asc':
      return [{ price: 'asc' }];
    case 'price_desc':
      return [{ price: 'desc' }];
    case 'newest':
      return [{ createdAt: 'desc' }];
    case 'rating':
      return [{ averageRating: 'desc' }, { totalReviews: 'desc' }];
    default:
      return [{ isFeatured: 'desc' }, { viewCount: 'desc' }, { createdAt: 'desc' }];
  }
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Product search with filters. An empty query lists everything that
   * matches the filters (the category page uses it that way).
   */
  async search(params: SearchParams) {
    const page = Math.max(1, Math.floor(Number(params.page) || 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(params.limit) || 20)));
    const where = buildSearchWhere(params);

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: orderFor(params.sortBy),
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          shortDescription: true,
          price: true,
          compareAtPrice: true,
          averageRating: true,
          totalReviews: true,
          images: { orderBy: { sortOrder: 'asc' }, select: { url: true } },
          hoverImageUrl: true,
          category: { select: { name: true } },
          brand: { select: { name: true } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    const products: SearchResult[] = rows.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      description: p.shortDescription,
      ...toDisplayPrices(p.price, p.compareAtPrice),
      images: p.images.map((i) => i.url),
      hoverImageUrl: p.hoverImageUrl,
      averageRating: Number(p.averageRating),
      reviewCount: p.totalReviews,
      categoryName: p.category?.name ?? null,
      brandName: p.brand?.name ?? null,
    }));

    return {
      products,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * Autocomplete suggestions: name or SKU contains the text, names that
   * start with it first.
   */
  async suggest(query: string, limit = 8): Promise<SuggestResult[]> {
    const text = (query ?? '').trim();
    if (text.length < 2) {
      return [];
    }
    const take = Math.min(20, Math.max(1, Math.floor(Number(limit) || 8)));

    const rows = await this.prisma.product.findMany({
      where: {
        ...SEARCHABLE,
        OR: [
          { name: { contains: text, mode: 'insensitive' } },
          { sku: { contains: text, mode: 'insensitive' } },
          { brand: { name: { contains: text, mode: 'insensitive' } } },
        ],
      },
      orderBy: [IN_STOCK_FIRST, { viewCount: 'desc' }, { name: 'asc' }],
      take: take * 3,
      select: {
        id: true,
        name: true,
        slug: true,
        price: true,
        compareAtPrice: true,
        images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } },
        category: { select: { name: true } },
      },
    });

    const lower = text.toLowerCase();
    return rows
      .map((p, index) => ({ p, index, prefix: p.name.toLowerCase().startsWith(lower) ? 0 : 1 }))
      .sort((a, b) => a.prefix - b.prefix || a.index - b.index)
      .slice(0, take)
      .map(({ p }) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        ...toDisplayPrices(p.price, p.compareAtPrice),
        image: p.images[0]?.url ?? null,
        categoryName: p.category?.name ?? null,
      }));
  }

  /**
   * Log a search term for analytics.
   */
  async logSearch(term: string, resultsCount: number): Promise<void> {
    const trimmed = term.trim().toLowerCase();
    if (!trimmed) {
      return;
    }
    await this.prisma.searchLog.create({
      data: { term: trimmed, resultsCount },
    });
  }

  /**
   * Get popular search terms (based on recent searches).
   */
  async getPopularSearches(limit = 10): Promise<string[]> {
    const results = await this.prisma.$queryRawUnsafe<{ term: string }[]>(
      `
      SELECT term, COUNT(*)::int AS count
      FROM search_logs
      WHERE "createdAt" > NOW() - INTERVAL '7 days'
      GROUP BY term
      ORDER BY count DESC
      LIMIT $1
      `,
      limit,
    );

    return results.map((r) => r.term);
  }
}
