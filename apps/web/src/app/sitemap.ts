import type { MetadataRoute } from 'next';

import { apiBaseUrl } from '@/lib/server-api';
import { SITE_URL } from '@/lib/site-url';

/**
 * Built on each request: a statically cached sitemap kept old product URLs
 * after a rename because tag revalidation does not reach it. The API calls
 * below still come from the tagged data cache, so this stays cheap.
 */
export const dynamic = 'force-dynamic';

interface SitemapEntry {
  slug: string;
  updatedAt: string;
}

/**
 * Pull a list of `{ slug, updatedAt }` for a collection. The API may
 * either expose a dedicated `/sitemap` sub-resource or return the full
 * list. In both cases we project to the minimal shape the Next sitemap
 * needs, and we tag the fetch so the revalidate webhook invalidates
 * sitemap.xml whenever the corresponding resource is edited.
 */
async function fetchList(
  path: string,
  tag: string,
  fallback: SitemapEntry[] = [],
): Promise<SitemapEntry[]> {
  try {
    const res = await fetch(`${apiBaseUrl()}${path}`, {
      next: { tags: [tag, 'sitemap'], revalidate: 3600 },
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      return fallback;
    }
    const raw = (await res.json()) as unknown;
    const list = normaliseList(raw);
    return list.length > 0 ? list : fallback;
  } catch {
    return fallback;
  }
}

function normaliseList(raw: unknown): SitemapEntry[] {
  // Accept `[...]`, `{ data: [...] }`, `{ products: [...] }`, etc.
  let arr: unknown[] | null = null;
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const v of Object.values(obj)) {
      if (Array.isArray(v)) {
        arr = v;
        break;
      }
    }
  }
  if (!arr) {
    return [];
  }
  return arr
    .map((item): SitemapEntry | null => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const r = item as Record<string, unknown>;
      const slug = typeof r.slug === 'string' ? r.slug : null;
      const updatedAt =
        typeof r.updatedAt === 'string'
          ? r.updatedAt
          : typeof r.createdAt === 'string'
            ? r.createdAt
            : new Date().toISOString();
      if (!slug) {
        return null;
      }
      return { slug, updatedAt };
    })
    .filter((x): x is SitemapEntry => x !== null);
}

/** Every product, page by page (the API returns at most 100 at a time). */
async function fetchAllProducts(): Promise<SitemapEntry[]> {
  const all: SitemapEntry[] = [];
  for (let page = 1; page <= 50; page++) {
    try {
      const res = await fetch(`${apiBaseUrl()}/products?limit=100&page=${page}`, {
        next: { tags: ['products', 'sitemap'], revalidate: 3600 },
        headers: { accept: 'application/json' },
      });
      if (!res.ok) {
        break;
      }
      const body = (await res.json()) as { meta?: { totalPages?: number } };
      const items = normaliseList(body);
      all.push(...items);
      const totalPages = body.meta?.totalPages ?? 1;
      if (items.length === 0 || page >= totalPages) {
        break;
      }
    } catch {
      break;
    }
  }
  return all;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, categories, pages] = await Promise.all([
    fetchAllProducts(),
    fetchList('/categories/flat', 'categories'),
    fetchList('/pages', 'pages'),
  ]);

  // Listing pages change when their products do: use the newest product edit.
  const newest = products.reduce<Date | undefined>((latest, p) => {
    const d = new Date(p.updatedAt);
    return !latest || d > latest ? d : latest;
  }, undefined);

  const staticPages: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: newest, changeFrequency: 'daily', priority: 1.0 },
    { url: `${SITE_URL}/products`, lastModified: newest, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/categories`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/brands`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE_URL}/deals`, lastModified: newest, changeFrequency: 'daily', priority: 0.7 },
  ];

  const productUrls: MetadataRoute.Sitemap = products.map((p) => ({
    url: `${SITE_URL}/products/${p.slug}`,
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const categoryUrls: MetadataRoute.Sitemap = categories.map((c) => ({
    url: `${SITE_URL}/categories/${c.slug}`,
    lastModified: new Date(c.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const pageUrls: MetadataRoute.Sitemap = pages.map((p) => ({
    url: `${SITE_URL}/${p.slug}`,
    lastModified: new Date(p.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.4,
  }));

  return [...staticPages, ...productUrls, ...categoryUrls, ...pageUrls];
}
