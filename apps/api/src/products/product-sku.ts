/**
 * SKUs: a product has one SKU. With variants it is the base every variant
 * SKU starts with: base APPLE → variants APPLE-BLACK, APPLE-RED.
 * Keep in step with apps/web/src/lib/product-sku.ts.
 */

/** Upper-case letters and digits, joined by single hyphens. */
export function normalizeSku(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A base SKU from a product name: "Apple Watch S10" → "APPLE-WATCH-S10". */
export function skuBaseFromName(name: string): string {
  return normalizeSku(name).slice(0, 24).replace(/-+$/, '');
}

/** A variant's SKU: the base, then its option values ("APPLE-BLACK-XL"). */
export function variantSku(base: string, optionValues: string[]): string {
  return normalizeSku([base, ...optionValues].join('-'));
}
