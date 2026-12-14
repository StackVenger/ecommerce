/**
 * SKUs: a product has one SKU. With variants it is the base every variant
 * SKU starts with: base APPLE → variants APPLE-BLACK, APPLE-RED.
 * Keep in step with apps/api/src/products/product-sku.ts.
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

/** While typing: upper case, anything else becomes a hyphen (not trimmed). */
export function skuInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9-]+/g, '-');
}

/**
 * The base SKU changed: move every variant SKU that started with the old
 * base onto the new one (APPLE-RED → IPHONE-RED). Variants without a SKU
 * get one from their option values; custom SKUs are left alone.
 */
export function rebaseVariantSkus<V extends { sku: string; options: Record<string, string> }>(
  variants: V[],
  oldBase: string,
  newBase: string,
): V[] {
  const from = normalizeSku(oldBase);
  const to = normalizeSku(newBase);
  if (from === to) {
    return variants;
  }
  return variants.map((v) => {
    if (!v.sku.trim()) {
      return to ? { ...v, sku: variantSku(to, Object.values(v.options)) } : v;
    }
    if (from && v.sku.startsWith(`${from}-`) && to) {
      return { ...v, sku: `${to}-${v.sku.slice(from.length + 1)}` };
    }
    return v;
  });
}
