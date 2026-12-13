import { HomePage } from '@/components/home/home-page';
import { getSiteConfig } from '@/lib/config/site-config';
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
 * discount are worked out from the catalogue. Products load client-side.
 */
export default async function Page() {
  const [{ banners, settings }, discount] = await Promise.all([
    getSiteConfig(),
    maxDiscountPercent(),
  ]);
  return (
    <HomePage
      heroBanners={banners.hero}
      sidebarBanners={banners.sidebar}
      siteName={settings.general.site_name}
      tagline={settings.general.site_tagline}
      freeShippingThreshold={
        settings.shipping.enable_free_shipping ? settings.shipping.free_shipping_threshold : null
      }
      returnDays={settings.general.return_policy_days}
      maxDiscountPercent={discount}
    />
  );
}
