/** Added to every product URL: /products/vivo-f23-price-in-bangladesh */
export const PRODUCT_SLUG_SUFFIX = 'price-in-bangladesh';

/**
 * A product's URL slug comes from its name and cannot be edited: "vivo f23"
 * becomes "vivo-f23-price-in-bangladesh". Product names are unique, so the
 * slug is too. Returns '' when the name has no Latin letters or digits (the
 * caller picks a fallback). Keep in step with apps/web/src/lib/product-slug.ts.
 */
export function productSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(new RegExp(`-?${PRODUCT_SLUG_SUFFIX}$`), '');
  return base ? `${base}-${PRODUCT_SLUG_SUFFIX}` : '';
}
