'use client';

import { PackageSearch, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';

import { ProductCard, ProductCardSkeleton, ProductGrid } from '@/components/products/product-card';
import { Breadcrumbs, EmptyState, ShopSectionHeading } from '@/components/ui/bento';
import { apiClient } from '@/lib/api/client';

interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  salePrice: number | null;
  images: string[];
  averageRating: number;
  reviewCount: number;
  categoryName: string | null;
  brandName: string | null;
}

interface Pagination {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest First' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'rating', label: 'Top Rated' },
  { value: 'popular', label: 'Most Popular' },
];

/**
 * Map a /products item (Decimal strings, image objects, nested brand) to
 * what the card needs. `salePrice` is the price to pay when the product has a
 * higher compare-at price, which is then shown struck through as `price`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toShopProduct(raw: any): Product {
  const selling = Number(raw.salePrice ?? raw.price ?? 0);
  const was =
    raw.compareAtPrice !== null && raw.compareAtPrice !== undefined
      ? Number(raw.compareAtPrice)
      : null;
  const discounted = was !== null && was > selling;
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    price: discounted ? was : selling,
    salePrice: discounted ? selling : null,
    images: Array.isArray(raw.images)
      ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
        raw.images.map((img: any) => (typeof img === 'string' ? img : img?.url)).filter(Boolean)
      : [],
    averageRating: Number(raw.averageRating ?? 0),
    reviewCount: raw.totalReviews ?? raw.reviewCount ?? 0,
    categoryName: raw.category?.name ?? raw.categoryName ?? null,
    brandName: raw.brand?.name ?? raw.brandName ?? null,
  };
}

/** UI sort keys → the API's sortBy / sortOrder (ProductFilterDto). */
const SORT_PARAMS: Record<string, { sortBy: string; sortOrder: 'asc' | 'desc' }> = {
  newest: { sortBy: 'createdAt', sortOrder: 'desc' },
  price_asc: { sortBy: 'price', sortOrder: 'asc' },
  price_desc: { sortBy: 'price', sortOrder: 'desc' },
  rating: { sortBy: 'averageRating', sortOrder: 'desc' },
  popular: { sortBy: 'viewCount', sortOrder: 'desc' },
};

interface ProductsMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export default function ShopPage() {
  // useSearchParams needs a Suspense boundary for the static build.
  return (
    <Suspense fallback={null}>
      <ShopContent />
    </Suspense>
  );
}

function ShopContent() {
  // ?brand=<slug> narrows the list to one brand (linked from product pages).
  const brandSlug = useSearchParams().get('brand') ?? '';
  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState('newest');

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '24');
      const sort = SORT_PARAMS[sortBy] ?? SORT_PARAMS.newest!;
      params.set('sortBy', sort.sortBy);
      params.set('sortOrder', sort.sortOrder);
      if (brandSlug) {
        params.set('brandSlug', brandSlug);
      }
      const { data } = await apiClient.get(`/products?${params}`);
      const items = data.data?.products ?? data.data ?? [];
      setProducts(Array.isArray(items) ? items.map(toShopProduct) : []);
      const meta: ProductsMeta | undefined = data.meta;
      setPagination(
        meta
          ? { total: meta.total, page: meta.page, limit: meta.limit, pages: meta.totalPages }
          : (data.data?.pagination ?? data.pagination ?? null),
      );
    } catch {
      // handle error
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, brandSlug]);

  useEffect(() => {
    setPage(1);
  }, [brandSlug]);

  const brandName = brandSlug ? (products[0]?.brandName ?? brandSlug) : null;

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const formatPrice = (price: number) => `৳${price.toLocaleString('en-BD')}`;

  return (
    <div className="min-h-screen bg-background">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'All Products' }]} />

      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <ShopSectionHeading
          as="h1"
          title={brandName ? `${brandName} Watches` : 'All Products'}
          className="mb-6"
        />
        {brandSlug && (
          <Link
            href="/shop"
            className="mb-6 inline-flex items-center gap-1.5 border border-gray-200 px-3 py-1.5 text-[13px] text-gray-700 hover:border-gray-400"
          >
            Brand: {brandName}
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Clear brand filter</span>
          </Link>
        )}

        {/* Toolbar */}
        <div className="mb-7 flex items-center justify-between gap-3 border border-gray-200 px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="truncate text-[13px] text-gray-500">
            {pagination
              ? `${pagination.total} product${pagination.total !== 1 ? 's' : ''} available`
              : null}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-[13px] text-gray-700 sm:inline">Sort by:</span>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              aria-label="Sort products"
              className="h-9 cursor-pointer border-0 bg-gray-100 px-3 pr-8 text-sm text-gray-700 outline-none focus:ring-1 focus:ring-primary"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <ProductGrid>
            {Array.from({ length: 12 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </ProductGrid>
        ) : products.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title="No products available yet."
            description="Check back soon for new arrivals!"
          />
        ) : (
          <ProductGrid>
            {products.map((product) => (
              <ProductCard
                key={product.id}
                href={`/products/${product.slug}`}
                name={product.name}
                image={product.images?.[0]}
                brand={product.brandName}
                rating={product.reviewCount > 0 ? product.averageRating : null}
                reviewCount={product.reviewCount}
                price={product.salePrice ?? product.price}
                originalPrice={product.salePrice ? product.price : null}
                formatPrice={formatPrice}
                badges={
                  product.salePrice
                    ? [
                        {
                          label: `${Math.round(((product.price - product.salePrice) / product.price) * 100)}% OFF`,
                          tone: 'sale',
                        },
                      ]
                    : []
                }
              />
            ))}
          </ProductGrid>
        )}

        {pagination && pagination.pages > 1 && (
          <div className="mt-10 flex flex-wrap items-center justify-center gap-1.5 border border-gray-200 px-3 py-3 sm:justify-start sm:px-4">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex h-9 min-w-[36px] items-center justify-center border border-gray-200 bg-card px-2.5 text-sm tabular-nums text-gray-700 transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-gray-700"
            >
              Previous
            </button>
            {Array.from({ length: Math.min(5, pagination.pages) }).map((_, i) => {
              const pageNum = i + 1;
              return (
                <button
                  key={pageNum}
                  onClick={() => setPage(pageNum)}
                  aria-current={pageNum === page ? 'page' : undefined}
                  className={`flex h-9 min-w-[36px] items-center justify-center border border-gray-200 bg-card px-2.5 text-sm tabular-nums text-gray-700 transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-gray-700 ${
                    pageNum === page ? 'border-primary bg-primary text-white hover:text-white' : ''
                  }`}
                >
                  {pageNum}
                </button>
              );
            })}
            <button
              onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
              disabled={page === pagination.pages}
              className="flex h-9 min-w-[36px] items-center justify-center border border-gray-200 bg-card px-2.5 text-sm tabular-nums text-gray-700 transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-gray-700"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
