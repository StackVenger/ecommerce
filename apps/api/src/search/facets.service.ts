import { Injectable } from '@nestjs/common';

import { buildSearchWhere } from './search.service';
import { PrismaService } from '../prisma/prisma.service';

interface FacetBucket {
  value: string;
  label: string;
  count: number;
}

interface PriceRange {
  min: number;
  max: number;
}

interface FacetResult {
  categories: FacetBucket[];
  brands: FacetBucket[];
  priceRange: PriceRange;
  priceRanges: FacetBucket[];
  ratings: FacetBucket[];
  availability: { inStock: number; outOfStock: number };
}

@Injectable()
export class FacetsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Generate faceted filters for product listing.
   * Can be scoped by category or search query.
   */
  async getFacets(params: { categoryId?: string; query?: string }): Promise<FacetResult> {
    const { categoryId, query } = params;

    // Same matching as product search; Prisma parameterises every value.
    const baseWhere = buildSearchWhere({ query, categoryId });

    const [categoryFacets, brandFacets, priceAgg, ratingFacets, inStock, outOfStock] =
      await Promise.all([
        this.prisma.product.groupBy({ by: ['categoryId'], where: baseWhere, _count: { id: true } }),
        this.prisma.product.groupBy({ by: ['brandId'], where: baseWhere, _count: { id: true } }),
        this.prisma.product.aggregate({
          where: baseWhere,
          _min: { price: true },
          _max: { price: true },
        }),
        // Products by whole-star rating, from the stored review average.
        this.prisma.product.findMany({
          where: { AND: [baseWhere, { averageRating: { gte: 1 } }] },
          select: { averageRating: true },
        }),
        this.prisma.product.count({ where: { AND: [baseWhere, { quantity: { gt: 0 } }] } }),
        this.prisma.product.count({ where: { AND: [baseWhere, { quantity: { lte: 0 } }] } }),
      ]);

    // Resolve category names
    const categoryIds = categoryFacets.map((f) => f.categoryId).filter(Boolean);
    const categories = categoryIds.length
      ? await this.prisma.category.findMany({
          where: { id: { in: categoryIds } },
          select: { id: true, name: true },
        })
      : [];

    // Resolve brand names
    const brandIds = brandFacets.map((f) => f.brandId).filter(Boolean) as string[];
    const brands = brandIds.length
      ? await this.prisma.brand.findMany({
          where: { id: { in: brandIds } },
          select: { id: true, name: true },
        })
      : [];

    // Build price ranges (BDT)
    const minPrice = Number(priceAgg._min.price ?? 0);
    const maxPrice = Number(priceAgg._max.price ?? 10000);
    const priceRanges = this.buildPriceRanges(minPrice, maxPrice);

    const ratingCounts = new Map<number, number>();
    for (const { averageRating } of ratingFacets) {
      const stars = Math.floor(Number(averageRating));
      ratingCounts.set(stars, (ratingCounts.get(stars) ?? 0) + 1);
    }
    const ratings = [...ratingCounts.entries()]
      .sort(([a], [b]) => b - a)
      .map(([rating, count]) => ({ rating, count }));

    return {
      categories: categoryFacets.map((f) => {
        const cat = categories.find((c) => c.id === f.categoryId);
        return {
          value: f.categoryId ?? '',
          label: cat?.name ?? 'Uncategorized',
          count: f._count.id,
        };
      }),
      brands: brandFacets
        .filter((f) => f.brandId)
        .map((f) => {
          const brand = brands.find((b) => b.id === f.brandId);
          return {
            value: f.brandId ?? '',
            label: brand?.name ?? 'Unknown',
            count: f._count.id,
          };
        }),
      priceRange: { min: minPrice, max: maxPrice },
      priceRanges,
      ratings: ratings.map((r) => ({
        value: String(r.rating),
        label: `${r.rating}+ stars`,
        count: r.count,
      })),
      availability: { inStock, outOfStock },
    };
  }

  private buildPriceRanges(min: number, max: number): FacetBucket[] {
    // BDT price ranges
    const ranges = [
      { min: 0, max: 500, label: 'Under ৳500' },
      { min: 500, max: 1000, label: '৳500 - ৳1,000' },
      { min: 1000, max: 2500, label: '৳1,000 - ৳2,500' },
      { min: 2500, max: 5000, label: '৳2,500 - ৳5,000' },
      { min: 5000, max: 10000, label: '৳5,000 - ৳10,000' },
      { min: 10000, max: Infinity, label: 'Over ৳10,000' },
    ];

    return ranges
      .filter((r) => r.min < max)
      .map((r) => ({
        value: `${r.min}-${r.max === Infinity ? '' : r.max}`,
        label: r.label,
        count: 0, // Count will be computed client-side or via a follow-up query
      }));
  }
}
