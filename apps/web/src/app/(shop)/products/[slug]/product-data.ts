/**
 * Product page data: types and normalisation shared by the server page
 * (first render, metadata, structured data) and the interactive view.
 */

import { listingVariant } from '@/lib/listing-variant';

export interface ProductImage {
  id: string;
  url: string;
  thumbnailUrl?: string;
  alt?: string;
  isPrimary?: boolean;
}

export interface ProductVariant {
  id: string;
  name: string;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  quantity: number;
  lowStockThreshold: number;
  isDefault?: boolean;
  images: ProductImage[];
  attributeValues: {
    value: string;
    attribute: { id: string; name: string; type: string };
  }[];
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription?: string;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  quantity: number;
  status: string;
  isFeatured: boolean;
  tags: string[];
  weight?: number;
  weightUnit?: string;
  category: {
    id: string;
    name: string;
    slug: string;
    parent?: { id: string; name: string; slug: string } | null;
  };
  brand?: {
    id: string;
    name: string;
    slug: string;
    logo?: string;
  } | null;
  images: ProductImage[];
  variants: ProductVariant[];
  inventory?: { lowStockThreshold: number } | null;
  attributes: { id: string; name: string; type: string; values: string[] }[];
  reviewSummary: {
    averageRating: number;
    totalReviews: number;
    ratingDistribution: Record<number, number>;
  };
}

/** Shape the API's product into what the page renders (numbers, defaults). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normaliseProduct(raw: any): Product {
  return {
    ...raw,
    price: Number(raw.price),
    compareAtPrice: raw.compareAtPrice ? Number(raw.compareAtPrice) : null,
    quantity: raw.quantity ?? 0,
    variants: Array.isArray(raw.variants)
      ? raw.variants.map((v: ProductVariant) => ({
          ...v,
          price: Number(v.price),
          compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null,
          quantity: v.quantity ?? 0,
          lowStockThreshold: v.lowStockThreshold ?? 10,
          attributeValues: v.attributeValues ?? [],
          images: v.images ?? [],
        }))
      : [],
    inventory: raw.inventory ? { lowStockThreshold: raw.inventory.lowStockThreshold ?? 10 } : null,
    images: Array.isArray(raw.images) ? raw.images : [],
    attributes: Array.isArray(raw.attributes) ? raw.attributes : [],
    reviewSummary: raw.reviewSummary ?? {
      averageRating: Number(raw.averageRating ?? 0),
      totalReviews: Number(raw.totalReviews ?? 0),
      ratingDistribution: {},
    },
  };
}

/**
 * The options pre-selected when the page opens: the default variant's, or
 * when it is sold out the first option in stock (the one the card shows).
 */
export function defaultOptions(product: Product): Record<string, string> {
  const variant = listingVariant<ProductVariant>(product.variants);
  const options: Record<string, string> = {};
  for (const av of variant?.attributeValues ?? []) {
    options[av.attribute.name] = av.value;
  }
  return options;
}

/** Units on hand: the options' total for a product sold in options. */
export function availableStock(product: Product): number {
  return product.variants.length > 0
    ? product.variants.reduce((sum, v) => sum + v.quantity, 0)
    : product.quantity;
}
