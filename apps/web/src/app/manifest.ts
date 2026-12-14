import type { MetadataRoute } from 'next';

import { getSiteConfig } from '@/lib/config/site-config';

/**
 * Web app manifest, named from the store settings so it always matches the
 * site (it used to be a static "Bangladesh E-Commerce" template file).
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { settings } = await getSiteConfig();
  const g = settings.general;
  const sizes = [72, 96, 128, 144, 152, 192, 384, 512];
  return {
    name: g.site_name,
    short_name: g.site_name,
    description: g.site_tagline || settings.seo.meta_description || undefined,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#fbf9f6',
    theme_color: '#f46e54',
    lang: g.default_language === 'bn' ? 'bn' : 'en',
    categories: ['shopping'],
    icons: sizes.map((size) => ({
      src: `/icons/icon-${size}x${size}.png`,
      sizes: `${size}x${size}`,
      type: 'image/png',
      purpose: 'any',
    })),
    shortcuts: [
      { name: 'Shop', url: '/products', icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }] },
      {
        name: 'My orders',
        url: '/account/orders',
        icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }],
      },
      { name: 'Cart', url: '/cart', icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }] },
    ],
  };
}
