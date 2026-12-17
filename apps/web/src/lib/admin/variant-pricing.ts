/** The price fields every variant row has in the product form. */
export interface PricedVariant {
  price: number | null;
  compareAtPrice?: number | null;
  costPrice?: number | null;
  isActive?: boolean;
  isDefault?: boolean;
  options?: Record<string, string>;
}

/**
 * The variant the shop shows first: the default one if it is on sale,
 * else the first on sale, else the first.
 */
export function leadVariant<T extends PricedVariant>(variants: T[]): T | null {
  const active = variants.filter((v) => v.isActive !== false);
  return active.find((v) => v.isDefault) ?? active[0] ?? variants[0] ?? null;
}

/** Variants still without a usable selling price. */
export function variantsMissingPrice(variants: PricedVariant[]): number {
  return variants.filter((v) => !v.price || v.price <= 0).length;
}

/** Lowest and highest value of a price field across the variants on sale. */
export function priceRange(
  variants: PricedVariant[],
  field: 'price' | 'compareAtPrice' | 'costPrice',
): { min: number; max: number } | null {
  const values = variants
    .filter((v) => v.isActive !== false)
    .map((v) => v[field])
    .filter((n): n is number => typeof n === 'number' && n > 0);
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

/**
 * With variants, the product's own price fields are not entered by the
 * admin: they are copied from the variant the shop shows first, so price
 * filters and sorting see a real price.
 */
export function productPricesFromVariants(variants: PricedVariant[]): {
  price: number;
  compareAtPrice?: number | null;
  costPrice?: number | null;
} | null {
  const lead = leadVariant(variants);
  if (!lead || !lead.price || lead.price <= 0) {
    return null;
  }
  const compare =
    lead.compareAtPrice && lead.compareAtPrice > lead.price ? lead.compareAtPrice : null;
  return { price: lead.price, compareAtPrice: compare, costPrice: lead.costPrice || null };
}
