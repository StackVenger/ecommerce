import { HomePage, type PromoTile } from '@/components/home/home-page';
import { getSiteConfig } from '@/lib/config/site-config';
import { serverGetRaw } from '@/lib/server-api';

export const revalidate = 300;

interface ListedProduct {
  price?: number | string;
  compareAtPrice?: number | string | null;
  category?: { slug?: string } | null;
  variants?: { price?: number | string; compareAtPrice?: number | string | null }[];
}

interface TreeCategory {
  slug: string;
  name: string;
  image?: string | null;
  productCount?: number;
  children?: TreeCategory[];
}

/**
 * The biggest discount in the catalogue, and per top-level category, in
 * whole percent, so the home page never promises more than the shop
 * actually offers.
 */
async function discounts(
  topOf: Map<string, string>,
): Promise<{ overall: number; byTop: Map<string, number> }> {
  let overall = 0;
  const byTop = new Map<string, number>();
  for (let page = 1; page <= 10; page++) {
    const body = await serverGetRaw<{ data?: ListedProduct[]; meta?: { totalPages?: number } }>(
      `/products?limit=100&page=${page}`,
      { tags: ['products'] },
    );
    const items = Array.isArray(body?.data) ? body.data : [];
    for (const p of items) {
      let best = 0;
      for (const offer of [p, ...(p.variants ?? [])]) {
        const price = Number(offer.price);
        const was = Number(offer.compareAtPrice);
        if (price > 0 && was > price) {
          best = Math.max(best, Math.floor(((was - price) / was) * 100));
        }
      }
      overall = Math.max(overall, best);
      const top = p.category?.slug ? topOf.get(p.category.slug) : undefined;
      if (top && best > (byTop.get(top) ?? 0)) {
        byTop.set(top, best);
      }
    }
    if (items.length === 0 || page >= (body?.meta?.totalPages ?? 1)) {
      break;
    }
  }
  return { overall, byTop };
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
  const tree = ((await listOf('/categories?tree=true', 'categories')) ?? []) as TreeCategory[];
  // Every category (and subcategory) slug → its top-level category.
  const topOf = new Map<string, string>();
  const walk = (cat: TreeCategory, top: string) => {
    topOf.set(cat.slug, top);
    (cat.children ?? []).forEach((c) => walk(c, top));
  };
  tree.forEach((c) => walk(c, c.slug));

  const [{ banners, settings }, offers, featured, newArrivals, categories] = await Promise.all([
    getSiteConfig(),
    discounts(topOf),
    listOf('/products?limit=8&sortBy=viewCount&sortOrder=desc&isFeatured=true', 'products'),
    listOf('/products?limit=8&sortBy=createdAt&sortOrder=desc', 'products'),
    listOf('/categories', 'categories'),
  ]);

  // Promo tiles: the first four top-level categories (Admin order) that have
  // products and a photo.
  const promoTiles: PromoTile[] = tree
    .filter((c) => (c.productCount ?? 0) > 0 && c.image)
    .slice(0, 4)
    .map((c) => ({
      name: c.name,
      slug: c.slug,
      image: c.image as string,
      discount: offers.byTop.get(c.slug) ?? 0,
    }));

  return (
    <HomePage
      heroBanners={banners.hero}
      sidebarBanners={banners.sidebar}
      siteName={settings.general.site_name}
      tagline={settings.general.site_tagline}
      maxDiscountPercent={offers.overall}
      promoTiles={promoTiles}
      initialFeatured={featured}
      initialNewArrivals={newArrivals}
      initialCategories={categories}
    />
  );
}
