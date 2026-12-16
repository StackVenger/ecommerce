interface ListingVariant {
  isDefault?: boolean;
  quantity?: number | string | null;
}

/**
 * The variant a product card shows (price, picture, Quick add): the default
 * one, or, when that is sold out, the first option still in stock. So a card
 * never says "Sold out" while the product page has stock, and Quick add adds
 * something that can be bought. Null for a product without variants.
 */
export function listingVariant<T extends ListingVariant>(variants: unknown): T | null {
  if (!Array.isArray(variants) || variants.length === 0) {
    return null;
  }
  const list = variants as T[];
  const preferred = list.find((v) => v.isDefault === true) ?? list[0] ?? null;
  if (preferred && Number(preferred.quantity ?? 0) > 0) {
    return preferred;
  }
  return list.find((v) => Number(v.quantity ?? 0) > 0) ?? preferred;
}
