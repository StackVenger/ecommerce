import { serverGet, serverGetRaw } from '@/lib/server-api';

import { brandsFrom, filtersFromParams, listFromResponse, apiQuery } from './product-query';
import ProductsView, { type ProductsInitial } from './products-view';


/**
 * All products. The first page (for the filters in the address bar), the
 * category tree, the brand list and the featured row come from the server,
 * so the page arrives filled in instead of as skeletons; later filter and
 * page changes load in the browser.
 */
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const filters = filtersFromParams((key) => {
    const v = searchParams[key];
    return Array.isArray(v) ? v[0] : v;
  });

  const [list, categories, forBrands, featured] = await Promise.all([
    serverGetRaw<unknown>(`/products?${apiQuery(filters)}`, { tags: ['products'] }),
    serverGet<ProductsInitial['categories']>('/categories?tree=true', { tags: ['categories'] }),
    serverGetRaw<unknown>('/products?limit=100&sortBy=name&sortOrder=asc', { tags: ['products'] }),
    serverGetRaw<unknown>('/products?limit=4&sortBy=viewCount&sortOrder=desc&isFeatured=true', {
      tags: ['products'],
    }),
  ]);

  const first = list ? listFromResponse(list) : null;
  const initial: ProductsInitial = {
    filters,
    // null = the server could not load it; the browser then loads it itself.
    rawProducts: first ? first.items : null,
    meta: first?.meta ?? null,
    categories: Array.isArray(categories) ? categories : [],
    brands: forBrands ? brandsFrom(listFromResponse(forBrands).items) : [],
    rawFeatured: featured ? listFromResponse(featured).items : [],
  };

  return <ProductsView initial={initial} />;
}
