import { maxDiscountPercent } from '@/lib/max-discount';
import { serverGetRaw } from '@/lib/server-api';

import HomeView, { type HomeInitial } from './home-view';

import type { ClientReviewPhoto } from '@/components/home/client-reviews-section';

/** Home is cached and refreshed every 5 minutes (or on admin edits via tags). */
export const revalidate = 300;

/** A list from the API (products, categories, banners), or null when it couldn't be loaded. */
async function listOf(path: string, tag: string): Promise<unknown[] | null> {
  const body = await serverGetRaw<unknown>(path, { tags: [tag] });
  if (!body) {
    return null;
  }
  // Some endpoints answer with a plain list (/categories), others with
  // { data: [...] }, { banners: [...] } or { data: { products: [...] } }.
  if (Array.isArray(body)) {
    return body;
  }
  const b = body as { data?: unknown; banners?: unknown };
  const d = (b.data ?? b.banners) as unknown[] | { products?: unknown[] } | undefined;
  return Array.isArray(d) ? d : (d?.products ?? []);
}

/**
 * Storefront home. The product rows, categories and HERO / SIDEBAR banners
 * are loaded here on the server, so the page arrives filled in instead of
 * showing skeletons (and the default slides) until the browser loads them.
 */
export default async function Page() {
  const [
    featured,
    newArrivals,
    categories,
    heroBanners,
    sidebarBanners,
    electronicsDiscount,
    clientReviews,
  ] = await Promise.all([
    listOf('/products?limit=8&sortBy=viewCount&sortOrder=desc&isFeatured=true', 'products'),
    listOf('/products?limit=8&sortBy=createdAt&sortOrder=desc', 'products'),
    listOf('/categories', 'categories'),
    listOf('/banners?position=HERO', 'banners'),
    listOf('/banners?position=SIDEBAR', 'banners'),
    // The Flash Sale tile promises only the discount Electronics really has.
    maxDiscountPercent('categorySlug=electronics'),
    listOf('/client-reviews', 'client-reviews'),
  ]);
  const initial: HomeInitial = {
    featured,
    newArrivals,
    categories,
    heroBanners,
    sidebarBanners,
    electronicsDiscount,
    clientReviews: (clientReviews ?? []) as ClientReviewPhoto[],
  };
  return <HomeView initial={initial} />;
}
