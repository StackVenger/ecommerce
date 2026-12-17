import { allProducts, discountPercent } from '@/lib/deals';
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

/**
 * The biggest discount shoppers can actually see, in whole percent, so a
 * banner never promises more than the deals page shows. `filter` narrows the
 * products (e.g. "categorySlug=electronics").
 */
export async function maxDiscountPercent(filter = ''): Promise<number> {
  const items = (await allProducts(
    (path) => serverGetRaw(path, { tags: ['products'] }),
    filter,
  )) as ListedProduct[] | null;
  let best = 0;
  for (const p of items ?? []) {
    const offer = shownOffer(p);
    best = Math.max(best, discountPercent(Number(offer.price), Number(offer.compareAtPrice)));
  }
  return best;
}
