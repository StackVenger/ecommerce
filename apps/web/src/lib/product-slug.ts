/** Added to every product URL: /products/vivo-f23-price-in-bangladesh */
export const PRODUCT_SLUG_SUFFIX = 'price-in-bangladesh';

/**
 * A product's URL slug comes from its name and cannot be edited: "vivo f23"
 * becomes "vivo-f23-price-in-bangladesh". The API makes the real one; this
 * is the admin form preview. Keep in step with
 * apps/api/src/products/product-slug.ts.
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

/**
 * Start of the generated variant SKUs, from the product name:
 * "Vivo F23" → "VIVOF23", so variants become VIVOF23-RED-8GB.
 */
export function skuBaseFromName(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
}
