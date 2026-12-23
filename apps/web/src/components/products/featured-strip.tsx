'use client';

import { Package } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { ProductCouponTag } from '@/components/products/product-coupon';

export interface FeaturedStripItem {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  image?: string;
  price: number;
  originalPrice: number | null;
}

/**
 * Featured products as a short row of small cards (photo, brand, name,
 * price), for the product list view: the full featured cards would fill the
 * first screen and push the list below the fold.
 */
export function FeaturedStrip({
  items,
  formatPrice,
}: {
  items: FeaturedStripItem[];
  formatPrice: (value: number) => string;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <FeaturedStripCard key={item.id} item={item} formatPrice={formatPrice} />
      ))}
    </div>
  );
}

function FeaturedStripCard({
  item,
  formatPrice,
}: {
  item: FeaturedStripItem;
  formatPrice: (value: number) => string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const discounted = item.originalPrice !== null && item.originalPrice > item.price;
  return (
    <Link
      href={`/products/${item.slug}`}
      className="group flex items-center gap-3 rounded-2xl border border-gray-200 bg-card p-2 transition-colors hover:border-primary"
    >
      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-50">
        {item.image && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image}
            alt={item.name}
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-gray-300">
            <Package className="h-6 w-6" strokeWidth={1.25} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {item.brand && (
          <p className="truncate text-[11px] uppercase tracking-wide text-gray-500">{item.brand}</p>
        )}
        <p className="truncate text-sm font-medium text-gray-900 group-hover:text-primary">
          {item.name}
        </p>
        <p className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-sm font-semibold text-primary">{formatPrice(item.price)}</span>
          {discounted && (
            <span className="text-xs text-gray-400 line-through">
              {formatPrice(item.originalPrice!)}
            </span>
          )}
        </p>
        <ProductCouponTag
          href={`/products/${item.slug}`}
          price={item.price}
          small
          className="mt-1 max-w-full"
        />
      </div>
    </Link>
  );
}
