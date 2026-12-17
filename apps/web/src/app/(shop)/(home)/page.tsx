import type { ClientReviewPhoto } from '@/components/home/client-reviews-section';

import { HomePage } from '@/components/home/home-page';
import { getSiteConfig } from '@/lib/config/site-config';
import { parseHomeSections } from '@/lib/home-sections';
import { maxDiscountPercent } from '@/lib/max-discount';
import { serverGetRaw } from '@/lib/server-api';

export const revalidate = 300;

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
  const [{ banners, settings }, discount, featured, newArrivals, categories, clientReviews] =
    await Promise.all([
      getSiteConfig(),
      maxDiscountPercent(),
      listOf('/products?limit=8&sortBy=viewCount&sortOrder=desc&isFeatured=true', 'products'),
      listOf('/products?limit=8&sortBy=createdAt&sortOrder=desc', 'products'),
      listOf('/categories', 'categories'),
      listOf('/client-reviews', 'client-reviews'),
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
      clientReviews={(clientReviews ?? []) as ClientReviewPhoto[]}
    />
  );
}
