import { HomePage } from '@/components/home/home-page';
import { getSiteConfig } from '@/lib/config/site-config';
import { parseHomeSections } from '@/lib/home-sections';
import { serverGetRaw } from '@/lib/server-api';

export const revalidate = 300;

interface ListedProduct {
  price?: number | string;
  compareAtPrice?: number | string | null;
  variants?: { price?: number | string; compareAtPrice?: number | string | null }[];
}

/**
 * The biggest discount in the catalogue, in whole percent, so the home page
 * never promises more than the shop actually offers.
 */
async function maxDiscountPercent(): Promise<number> {
  let best = 0;
  for (let page = 1; page <= 10; page++) {
    const body = await serverGetRaw<{ data?: ListedProduct[]; meta?: { totalPages?: number } }>(
      `/products?limit=100&page=${page}`,
      { tags: ['products'] },
    );
    const items = Array.isArray(body?.data) ? body.data : [];
    for (const p of items) {
      for (const offer of [p, ...(p.variants ?? [])]) {
        const price = Number(offer.price);
        const was = Number(offer.compareAtPrice);
        if (price > 0 && was > price) {
          best = Math.max(best, Math.floor(((was - price) / was) * 100));
        }
      }
    }
    if (items.length === 0 || page >= (body?.meta?.totalPages ?? 1)) {
      break;
    }
  }
  return best;
}

/**
 * Storefront home. Banners, store name, tagline and the delivery / returns
 * figures come from the server-side site config; claims such as the top
 * discount are worked out from the catalogue. The product rows and
 * categories are loaded here too, so the page arrives filled in.
 */
/** A /products or /categories list from the API, or null when it couldn't be loaded. */
async function listOf(path: string, tag: string): Promise<unknown[] | null> {
  const body = await serverGetRaw<unknown>(path, { tags: [tag] });
  if (!body) {
    return null;
  }
  // Some endpoints answer with a plain list (/categories), others with
  // { data: [...] } or { data: { products: [...] } }.
  if (Array.isArray(body)) {
    return body;
  }
  const d = (body as { data?: unknown }).data as unknown[] | { products?: unknown[] } | undefined;
  return Array.isArray(d) ? d : (d?.products ?? []);
}

export default async function Page() {
  const [{ banners, settings }, discount, featured, newArrivals, categories] = await Promise.all([
    getSiteConfig(),
    maxDiscountPercent(),
    listOf('/products?limit=8&sortBy=viewCount&sortOrder=desc&isFeatured=true', 'products'),
    listOf('/products?limit=8&sortBy=createdAt&sortOrder=desc', 'products'),
    listOf('/categories', 'categories'),
  ]);

  return (
    <HomePage
      heroBanners={banners.hero}
      sidebarBanners={banners.sidebar}
      siteName={settings.general.site_name}
      tagline={settings.general.site_tagline}
      maxDiscountPercent={discount}
      sections={parseHomeSections(settings.general.home_sections)}
      initialFeatured={featured}
      initialNewArrivals={newArrivals}
      initialCategories={categories}
    />
  );
}
