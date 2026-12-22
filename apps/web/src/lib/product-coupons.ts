'use client';

import { useEffect, useState } from 'react';

import { apiClient } from '@/lib/api/client';

/** A coupon limited to certain products, as listed for the shop. */
export interface ProductCouponOffer {
  code: string;
  type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  value: number;
  maxDiscount: number | null;
  minOrderAmount: number | null;
  expiresAt: string | null;
  products: { id: string; slug: string }[];
}

type OfferIndex = Map<string, ProductCouponOffer>;

const REFRESH_MS = 5 * 60 * 1000;
let cache: { at: number; index: OfferIndex } | null = null;
let pending: Promise<OfferIndex> | null = null;

/** Best offer per product id and per slug (the list comes biggest first). */
export function indexOffers(offers: ProductCouponOffer[]): OfferIndex {
  const index: OfferIndex = new Map();
  for (const offer of offers) {
    for (const p of offer.products) {
      if (!index.has(p.id)) {
        index.set(p.id, offer);
      }
      if (!index.has(p.slug)) {
        index.set(p.slug, offer);
      }
    }
  }
  return index;
}

/** One shared request for every card on the page, refreshed every 5 minutes. */
function loadOffers(): Promise<OfferIndex> {
  if (cache && Date.now() - cache.at < REFRESH_MS) {
    return Promise.resolve(cache.index);
  }
  pending ??= apiClient
    .get<{ data: ProductCouponOffer[] }>('/coupons/product-offers')
    .then(({ data }) => indexOffers(data.data ?? []))
    .catch(() => new Map() as OfferIndex)
    .then((index) => {
      cache = { at: Date.now(), index };
      pending = null;
      return index;
    });
  return pending;
}

/** Slug from a product link such as `/products/casio-watch?x=1`. */
export function slugFromHref(href: string): string | null {
  const match = /\/products\/([^/?#]+)/.exec(href);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** The coupon for a product (by id or slug), or null. */
export function useProductCoupon(key: string | null | undefined): ProductCouponOffer | null {
  const [offer, setOffer] = useState<ProductCouponOffer | null>(
    () => (key && cache?.index.get(key)) || null,
  );
  useEffect(() => {
    if (!key) {
      return;
    }
    let alive = true;
    void loadOffers().then((index) => {
      if (alive) {
        setOffer(index.get(key) ?? null);
      }
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return offer;
}

/** "৳100 off" / "10% off". */
export function couponOfferLabel(offer: Pick<ProductCouponOffer, 'type' | 'value'>): string {
  return offer.type === 'PERCENTAGE'
    ? `${Number(offer.value)}% off`
    : `৳${Number(offer.value).toLocaleString('en-US')} off`;
}
