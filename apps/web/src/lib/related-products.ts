import { listingVariant } from '@/lib/listing-variant';

/** What a product card needs, from a /products list item. */
export interface CardProduct {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  hoverImage: string | null;
  brand: string | null;
  price: number;
  compareAtPrice: number | null;
  rating: number;
  reviewCount: number;
  stock: number;
  defaultVariantId?: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function toCardProduct(raw: any): CardProduct {
  const variant = listingVariant<any>(raw.variants);
  const img = (i: any): string | null => (typeof i === 'string' ? i : (i?.url ?? null));
  const variantImage = variant?.images?.[0] ? img(variant.images[0]) : null;
  const productImage = Array.isArray(raw.images) && raw.images[0] ? img(raw.images[0]) : null;
  const price = Number(variant ? variant.price : raw.price);
  const compare = Number((variant ? variant.compareAtPrice : raw.compareAtPrice) ?? 0);
  return {
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    image: variantImage ?? productImage,
    hoverImage: raw.hoverImageUrl ?? null,
    brand: raw.brand?.name ?? raw.brandName ?? null,
    price,
    compareAtPrice: compare > price ? compare : null,
    rating: Number(raw.averageRating ?? 0),
    reviewCount: raw.totalReviews ?? raw._count?.reviews ?? 0,
    stock: Number(variant ? (variant.quantity ?? 0) : (raw.quantity ?? 0)),
    defaultVariantId: variant?.id,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * "You might also like": the lists in order of closeness (same category,
 * same brand, featured), each product once, never the one being viewed,
 * products in stock before sold-out ones, at most `limit`.
 */
export function pickRelated(currentId: string, lists: unknown[][], limit = 8): CardProduct[] {
  const seen = new Set([currentId]);
  const picked: CardProduct[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const id = (raw as { id?: string })?.id;
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      picked.push(toCardProduct(raw));
    }
  }
  const inStock = picked.filter((p) => p.stock > 0);
  const soldOut = picked.filter((p) => p.stock <= 0);
  return [...inStock, ...soldOut].slice(0, limit);
}
