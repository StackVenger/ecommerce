'use client';

import { ChevronRight, Layers } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ProductCard, ProductCardSkeleton, ProductGrid } from '@/components/products/product-card';
import { BentoGlow, EmptyState } from '@/components/ui/bento';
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
    <div className="site-container px-4 py-6 sm:py-8">
      <nav className="mb-4 flex items-center gap-2 text-xs font-bold text-gray-400">
        <Link href="/" className="transition-colors hover:text-gray-900">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-gray-900">{title}</span>
      </nav>

      <div className="bento-dark mb-6 rounded-[2rem] p-8 sm:mb-8 sm:p-10">
        <BentoGlow variant="dark" />
        <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-5 flex items-center gap-3 text-white/50">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 backdrop-blur-md">
                <Layers className="h-5 w-5" strokeWidth={2.25} />
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest">Collection</span>
            </div>
            <h1 className="text-3xl font-black leading-none tracking-tighter sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 text-sm font-bold text-white/60">
              Explore our curated {title.toLowerCase()} collection
            </p>
          </div>
          {!loading && products.length > 0 && (
            <div className="shrink-0 rounded-2xl bg-white/10 px-5 py-3 text-center backdrop-blur-md">
              <p className="text-2xl font-black tabular-nums tracking-tighter">{products.length}</p>
              <p className="text-[10px] font-black uppercase tracking-widest text-white/50">
                Products
              </p>
            </div>
          )}
        </div>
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
  );
}
