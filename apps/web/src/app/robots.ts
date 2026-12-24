import type { MetadataRoute } from 'next';

import { getSiteConfig } from '@/lib/config/site-config';
import { SITE_URL } from '@/lib/site-url';

/**
 * robots.txt is admin-gated via Settings.seo.allow_indexing. Turning
 * that off in /admin/settings/seo replies with a universal disallow so
 * crawlers stay out of staging / pre-launch environments.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const { settings } = await getSiteConfig();

  if (!settings.seo.allow_indexing) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
      sitemap: `${SITE_URL}/sitemap.xml`,
    };
  }

  const privateRoutes = [
    '/admin/',
    '/api/',
    '/account/',
    '/cart',
    '/checkout/',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/auth/',
    '/orders/track',
    '/search',
  ];

  return {
    // /_next/ stays crawlable: search engines need the scripts and styles
    // to render pages.
    rules: [{ userAgent: '*', allow: '/', disallow: privateRoutes }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
