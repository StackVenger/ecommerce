type ProductPage = { data?: unknown; meta?: { totalPages?: number } } | null | undefined;

/** Requests per listing at most (100 products each). */
const MAX_PAGES = 10;

function itemsOf(body: ProductPage): unknown[] {
  const d = body?.data as unknown[] | { products?: unknown[] } | undefined;
  return Array.isArray(d) ? d : (d?.products ?? []);
}

/**
 * Every product matching `query` (e.g. "categorySlug=watches"), 100 per request.
 * Deals and "Save up to X%" must see the whole catalogue: a first page sorted
 * by price used to leave the dearest discounted products out.
 * `fetchPage` returns the API body or null on failure. Null if the first page failed.
 */
export async function allProducts(
  fetchPage: (path: string) => Promise<ProductPage>,
  query = '',
): Promise<unknown[] | null> {
  const out: unknown[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await fetchPage(`/products?limit=100&page=${page}${query ? `&${query}` : ''}`);
    if (!body) {
      if (page === 1) {
        return null;
      }
      break;
    }
    const items = itemsOf(body);
    out.push(...items);
    if (items.length === 0 || page >= (body.meta?.totalPages ?? 1)) {
      break;
    }
  }
  return out;
}

/** Discount in whole percent, rounded down so no badge or banner claims more than the real saving. */
export function discountPercent(price: number, compareAtPrice: number | null | undefined): number {
  const was = Number(compareAtPrice);
  return price > 0 && was > price ? Math.floor(((was - price) / was) * 100) : 0;
}
