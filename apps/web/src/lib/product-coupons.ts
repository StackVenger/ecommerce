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

type OfferIndex = Map<string, ProductCouponOffer[]>;

const NO_OFFERS: ProductCouponOffer[] = [];
const REFRESH_MS = 60 * 1000;
let cache: { at: number; index: OfferIndex } | null = null;
let pending: Promise<OfferIndex> | null = null;

/** Every offer per product id and per slug, in the order of the list. */
export function indexOffers(offers: ProductCouponOffer[]): OfferIndex {
  const index: OfferIndex = new Map();
  for (const offer of offers) {
    for (const key of new Set(offer.products.flatMap((p) => [p.id, p.slug]))) {
      index.set(key, [...(index.get(key) ?? []), offer]);
    }
  }
  return index;
}

/** What an offer takes off one piece at this price; 0 below its minimum. */
function savingAt(offer: ProductCouponOffer, price: number): number {
  if (offer.minOrderAmount && price < offer.minOrderAmount) {
    return 0;
  }
  const saving = offer.type === 'PERCENTAGE' ? (price * offer.value) / 100 : offer.value;
  return Math.min(saving, price, offer.maxDiscount || Infinity);
}

/** The offer that saves the most on one piece (the first one on a tie). */
export function bestOffer(offers: ProductCouponOffer[], price: number): ProductCouponOffer | null {
  return offers.reduce<ProductCouponOffer | null>(
    (best, offer) => (best && savingAt(best, price) >= savingAt(offer, price) ? best : offer),
    null,
  );
}

/** One shared request for every card on the page, refreshed every minute. */
function loadOffers(): Promise<OfferIndex> {
  if (cache && Date.now() - cache.at < REFRESH_MS) {
    return Promise.resolve(cache.index);
  }
  pending ??= apiClient
    .get<{ data: ProductCouponOffer[] }>('/coupons/product-offers')
    .then(({ data }) => indexOffers(data.data ?? []))
    .then((index) => {
      cache = { at: Date.now(), index };
      return index;
    })
    // Not remembered: the next card or page tries again.
    .catch(() => cache?.index ?? (new Map() as OfferIndex))
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Slug from a product link such as `/products/casio-watch?x=1`. */
export function slugFromHref(href: string): string | null {
  const match = /\/products\/([^/?#]+)/.exec(href);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** Every coupon for a product (by id or slug). */
export function useProductCoupons(key: string | null | undefined): ProductCouponOffer[] {
  const [offers, setOffers] = useState<ProductCouponOffer[]>(NO_OFFERS);
  useEffect(() => {
    let alive = true;
    if (!key) {
      setOffers(NO_OFFERS);
      return;
    }
    void loadOffers().then((index) => {
      if (alive) {
        setOffers(index.get(key) ?? NO_OFFERS);
      }
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return offers;
}

/** "৳100 off" / "10% off". */
export function couponOfferLabel(offer: Pick<ProductCouponOffer, 'type' | 'value'>): string {
  return offer.type === 'PERCENTAGE'
    ? `${Number(offer.value)}% off`
    : `৳${Number(offer.value).toLocaleString('en-US')} off`;
}

/** Short text for a product card: "50% off up to ৳800". */
export function couponShortLabel(
  offer: Pick<ProductCouponOffer, 'type' | 'value' | 'maxDiscount'>,
): string {
  return offer.type === 'PERCENTAGE' && offer.maxDiscount
    ? `${couponOfferLabel(offer)} up to ৳${offer.maxDiscount.toLocaleString('en-US')}`
    : couponOfferLabel(offer);
}
