import { listingVariant } from '@/lib/listing-variant';
import { serverGetRaw } from '@/lib/server-api';

interface ListedOffer {
  price?: number | string;
  compareAtPrice?: number | string | null;
  isDefault?: boolean;
  quantity?: number | string | null;
}

interface ListedProduct extends ListedOffer {
  variants?: ListedOffer[];
}

/**
 * The price a shopper sees for a product: the variant its card shows when it
 * has variants (as the product cards and the deals page show it), otherwise its
 * own. A product-level compare-at price on a product with variants is never
 * shown, so it must not count.
 */
function shownOffer(p: ListedProduct): ListedOffer {
  return listingVariant<ListedOffer>(p.variants) ?? p;
}

/** Discount in whole percent, rounded down so a claim never exceeds the real one. */
function discountPercent(offer: ListedOffer): number {
  const price = Number(offer.price);
  const was = Number(offer.compareAtPrice);
  return price > 0 && was > price ? Math.floor(((was - price) / was) * 100) : 0;
}

/**
 * The biggest discount shoppers can actually see, in whole percent, so a
 * banner never promises more than the shop offers. `filter` narrows the
 * products (e.g. "categorySlug=electronics").
 */
export async function maxDiscountPercent(filter = ''): Promise<number> {
  let best = 0;
  for (let page = 1; page <= 10; page++) {
    const body = await serverGetRaw<{ data?: ListedProduct[]; meta?: { totalPages?: number } }>(
      `/products?limit=100&page=${page}${filter ? `&${filter}` : ''}`,
      { tags: ['products'] },
    );
    const items = Array.isArray(body?.data) ? body.data : [];
    for (const p of items) {
      best = Math.max(best, discountPercent(shownOffer(p)));
    }
    if (items.length === 0 || page >= (body?.meta?.totalPages ?? 1)) {
      break;
    }
  }
  return best;
}
