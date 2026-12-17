'use client';

import { ChevronRight, Flame, Percent, Tag } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ProductCard, ProductCardSkeleton, ProductGrid } from '@/components/products/product-card';
import { BentoGlow, EmptyState, StatCard } from '@/components/ui/bento';
import { apiClient } from '@/lib/api/client';
import { allProducts, discountPercent } from '@/lib/deals';
import { listingVariant } from '@/lib/listing-variant';

interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  compareAtPrice: number | null;
  images: string[];
  /** The photo the card fades to on hover, or null. */
  hoverImage?: string | null;
  averageRating: number;
  reviewCount: number;
  categoryName: string | null;
  brandName: string | null;
}

function normalizeProduct(raw: any): Product {
  const defaultVariant = listingVariant<any>(raw.variants);

  const defaultVariantImage: string | null = (() => {
    const img = defaultVariant?.images?.[0];
    if (!img) {
      return null;
    }
    return typeof img === 'string' ? img : (img.url ?? null);
  })();

  const rawImages: string[] = Array.isArray(raw.images)
    ? raw.images.map((img: any) => (typeof img === 'string' ? img : img.url))
    : [];

  const price = defaultVariant ? Number(defaultVariant.price) : Number(raw.price);
  const cap = defaultVariant
    ? defaultVariant.compareAtPrice
      ? Number(defaultVariant.compareAtPrice)
      : null
    : raw.compareAtPrice
      ? Number(raw.compareAtPrice)
      : null;

  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    price,
    compareAtPrice: cap && cap > price ? cap : null,
    images: defaultVariantImage ? [defaultVariantImage, ...rawImages] : rawImages,
    hoverImage: raw.hoverImageUrl ?? null,
    averageRating: Number(raw.averageRating ?? 0),
    reviewCount: raw.totalReviews ?? raw._count?.reviews ?? 0,
    categoryName: raw.category?.name ?? null,
    brandName: raw.brand?.name ?? null,
  };
}

/** Discounted products, biggest saving first. */
function onSale(rawList: unknown[]): Product[] {
  return rawList
    .map(normalizeProduct)
    .filter((p) => p.compareAtPrice !== null)
    .sort(
      (a, b) =>
        discountPercent(b.price, b.compareAtPrice) - discountPercent(a.price, a.compareAtPrice),
    );
}

/**
 * Deals (discounted products). The server page passes the product list, so
 * the deals are in the HTML; the browser only loads them if it couldn't.
 */
export default function DealsView({ initialRaw }: { initialRaw: unknown[] | null }) {
  const [products, setProducts] = useState<Product[]>(() => onSale(initialRaw ?? []));
  const [loading, setLoading] = useState(initialRaw === null);

  useEffect(() => {
    if (initialRaw !== null) {
      return;
    }
    allProducts((path) => apiClient.get(path).then((r) => r.data), '')
      .then((rawList) => setProducts(onSale(rawList ?? [])))
      .catch(() => {})
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formatPrice = (price: number) => `৳${price.toLocaleString('en-IN')}`;

  const dealPercent = (product: Product) => discountPercent(product.price, product.compareAtPrice);
  const biggestDiscount = products.reduce((max, p) => Math.max(max, dealPercent(p)), 0);

  return (
    <div className="site-container px-4 py-6 sm:py-8">
      <nav className="mb-4 flex items-center gap-2 text-xs font-bold text-gray-400">
        <Link href="/" className="transition-colors hover:text-gray-900">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-gray-900">Deals</span>
      </nav>

      {/* Bento hero: coral banner + deal stats */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:mb-8 sm:gap-6 lg:grid-cols-12">
        <div className="bento-primary col-span-2 flex flex-col justify-between p-8 sm:p-10 lg:col-span-8">
          <BentoGlow />
          <div className="relative z-10">
            <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-md">
              <Flame className="h-6 w-6" strokeWidth={2.25} />
            </div>
            <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-white/70">
              Limited time only
            </p>
            <h1 className="text-3xl font-black leading-none tracking-tighter sm:text-5xl">
              Hot Deals & Offers
            </h1>
            <p className="mt-3 max-w-lg text-sm font-bold text-white/80 sm:text-base">
              Grab the best discounts on top products — limited time only!
            </p>
          </div>
        </div>
        <StatCard
          className="lg:col-span-2"
          icon={Tag}
          tone="rose"
          label="Live deals"
          value={loading ? '—' : products.length}
          loading={loading}
        />
        <StatCard
          className="lg:col-span-2"
          icon={Percent}
          tone="emerald"
          label="Max savings"
          value={loading ? '—' : `${biggestDiscount}%`}
          loading={loading}
        />
      </div>

      {loading ? (
        <ProductGrid>
          {Array.from({ length: 8 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </ProductGrid>
      ) : products.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="No deals available right now."
          description="Check back soon for exciting offers!"
          action={
            <Link href="/products" className="btn btn-primary">
              Browse all products
            </Link>
          }
        />
      ) : (
        <ProductGrid>
          {products.map((product) => (
            <ProductCard
              key={product.id}
              href={`/products/${product.slug}`}
              name={product.name}
              image={product.images?.[0]}
              hoverImage={product.hoverImage}
              brand={product.brandName}
              rating={product.reviewCount > 0 ? product.averageRating : null}
              reviewCount={product.reviewCount}
              price={product.price}
              originalPrice={product.compareAtPrice}
              formatPrice={formatPrice}
              badges={
                product.compareAtPrice
                  ? [{ label: `${dealPercent(product)}% OFF`, tone: 'sale' }]
                  : []
              }
            />
          ))}
        </ProductGrid>
      )}
    </div>
  );
}
