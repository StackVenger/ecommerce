/**
 * The public address of the storefront, for absolute URLs (canonical links,
 * sitemap, robots, Open Graph). NEXT_PUBLIC_APP_URL is the one the build
 * receives; NEXT_PUBLIC_SITE_URL is accepted for older setups.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '');

/** Absolute URL for a site path such as "/products/x". */
export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
