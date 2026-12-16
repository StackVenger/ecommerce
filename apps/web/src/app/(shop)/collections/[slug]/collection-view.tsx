'use client';

import { Layers } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ProductCard, ProductCardSkeleton, ProductGrid } from '@/components/products/product-card';
import { Breadcrumbs, EmptyState } from '@/components/ui/bento';
import { apiClient } from '@/lib/api/client';

interface Product {
  id: string;
  name: string;
  slug: string;
  /** What the customer pays. */
  price: number;
  /** The crossed-out price when the product is discounted, else null. */
  originalPrice: number | null;
  /** Image URLs, first = cover. */
  images: string[];
  /** The photo the card fades to on hover, or null. */
  hoverImage?: string | null;
}

/**
 * The products API sends images as objects ({ url, thumbnailUrl, … }) and a
 * discount as compareAtPrice; turn one item into what the card needs.
 */
function toCardProduct(raw: Record<string, unknown>): Product {
  const images = Array.isArray(raw.images)
    ? (raw.images as unknown[])
        .map((img) =>
          typeof img === 'string'
            ? img
            : ((img as { url?: string; thumbnailUrl?: string })?.url ??
              (img as { thumbnailUrl?: string })?.thumbnailUrl ??
              ''),
        )
        .filter(Boolean)
    : [];
  const price = Number(raw.price ?? 0);
  const compareAt =
    raw.compareAtPrice === null || raw.compareAtPrice === undefined
      ? null
      : Number(raw.compareAtPrice);
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    slug: String(raw.slug ?? ''),
    price,
    originalPrice: compareAt !== null && compareAt > price ? compareAt : null,
    images,
    hoverImage: typeof raw.hoverImageUrl === 'string' ? raw.hoverImageUrl : null,
  };
}

export default function CollectionView({
  slug,
  initialRaw,
}: {
  slug: string;
  /** Products from the server; null when it could not load them. */
  initialRaw: Record<string, unknown>[] | null;
}) {
  const [products, setProducts] = useState<Product[]>(() => (initialRaw ?? []).map(toCardProduct));
  const [loading, setLoading] = useState(initialRaw === null);

  const title = slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  useEffect(() => {
    // The server already sent the products; load here only if it couldn't.
    if (initialRaw !== null) {
      return;
    }
    // Server has no Collection model — use the slug as a product tag,
    // which the products list endpoint does support.
    apiClient
      .get(`/products?tag=${encodeURIComponent(slug)}&limit=30`)
      .then(({ data }) => {
        const raw: Record<string, unknown>[] = data.data?.products ?? data.data ?? [];
        setProducts(Array.isArray(raw) ? raw.map(toCardProduct) : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug, initialRaw]);

  const formatPrice = (price: number) => `৳${price.toLocaleString('en-IN')}`;

  return (
    <div className="min-h-screen bg-background">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: title }]} />

      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mb-8 flex flex-col gap-6 bg-gray-50 p-8 sm:mb-10 sm:flex-row sm:items-end sm:justify-between sm:p-10">
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-medium text-primary">
              <Layers className="h-4 w-4" strokeWidth={2} />
              Collection
            </p>
            <h1 className="font-heading text-3xl font-semibold text-gray-900 sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 text-sm text-gray-600 sm:text-base">
              Explore our curated {title.toLowerCase()} collection
            </p>
          </div>
          {!loading && products.length > 0 && (
            <div className="shrink-0 border-l-2 border-primary pl-4">
              <p className="font-heading text-2xl font-semibold tabular-nums text-gray-900">
                {products.length}
              </p>
              <p className="text-sm text-gray-500">Products</p>
            </div>
          )}
        </div>

        {loading ? (
          <ProductGrid>
            {Array.from({ length: 8 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </ProductGrid>
        ) : products.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="This collection is coming soon."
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
                image={product.images[0]}
                hoverImage={product.hoverImage}
                price={product.price}
                originalPrice={product.originalPrice}
                formatPrice={formatPrice}
                badges={
                  product.originalPrice
                    ? [
                        {
                          label: `${Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)}% OFF`,
                          tone: 'sale',
                        },
                      ]
                    : []
                }
              />
            ))}
          </ProductGrid>
        )}
      </div>
    </div>
  );
}
