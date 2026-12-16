/**
 * The /products listing filters, shared by the server page (first render)
 * and the browser view (later changes) so both ask the API the same thing.
 * They live in the address bar too: ?category=&brand=&minPrice=&maxPrice=
 * &featured=1&sort=&page= (old /shop?brand= links redirect here and keep
 * working, and so do older ?isFeatured=true and ?sortBy=&sortOrder=).
 */
export interface ProductFilters {
  page: number;
  sortBy: string;
  category: string;
  brand: string;
  /** Only featured products. */
  featured: boolean;
  minPrice: string;
  maxPrice: string;
}

export const DEFAULT_SORT = 'createdAt:desc';

export const SORT_VALUES = [
  'createdAt:desc',
  'price:asc',
  'price:desc',
  'averageRating:desc',
  'viewCount:desc',
] as const;

export const PAGE_SIZE = 24;

const amount = (v: string) => v.trim().replace(/[^\d.]/g, '');

/** A category or brand slug as typed in a link: "Casio" → "casio". */
const slugParam = (v: string | null | undefined) =>
  (v ?? '').trim().toLowerCase().replace(/\s+/g, '-');

const isSort = (v: string) => (SORT_VALUES as readonly string[]).includes(v);

/** ?sort=price:asc, or the older ?sortBy=price&sortOrder=asc (or ?sortBy=price:asc). */
function sortFromParams(get: (key: string) => string | null | undefined): string {
  const sort = (get('sort') ?? '').trim();
  if (isSort(sort)) {
    return sort;
  }
  const by = (get('sortBy') ?? '').trim();
  if (!by) {
    return DEFAULT_SORT;
  }
  const order = (get('sortOrder') ?? '').trim().toLowerCase();
  const legacy = by.includes(':') ? by : `${by}:${order || (by === 'price' ? 'asc' : 'desc')}`;
  return isSort(legacy) ? legacy : DEFAULT_SORT;
}

/** Filters from the address bar (unknown or bad values fall back to defaults). */
export function filtersFromParams(get: (key: string) => string | null | undefined): ProductFilters {
  const featured = (get('featured') ?? get('isFeatured') ?? '').trim().toLowerCase();
  return {
    page: Math.max(1, parseInt(get('page') ?? '', 10) || 1),
    sortBy: sortFromParams(get),
    category: slugParam(get('category')),
    brand: slugParam(get('brand')),
    featured: featured === '1' || featured === 'true' || featured === 'yes',
    minPrice: amount(get('minPrice') ?? ''),
    maxPrice: amount(get('maxPrice') ?? ''),
  };
}

/** The API query for one page of the listing. */
export function apiQuery(f: ProductFilters): string {
  const params = new URLSearchParams();
  params.set('page', String(f.page));
  params.set('limit', String(PAGE_SIZE));
  const [sortField = 'createdAt', sortOrder = 'desc'] = f.sortBy.split(':');
  params.set('sortBy', sortField);
  params.set('sortOrder', sortOrder);
  if (f.category) {
    params.set('categorySlug', f.category);
  }
  if (f.minPrice) {
    params.set('priceMin', f.minPrice);
  }
  if (f.maxPrice) {
    params.set('priceMax', f.maxPrice);
  }
  if (f.brand) {
    params.set('brandSlug', f.brand);
  }
  if (f.featured) {
    params.set('isFeatured', 'true');
  }
  return params.toString();
}

/** The address-bar query for these filters (defaults left out). */
export function urlQuery(f: ProductFilters): string {
  const params = new URLSearchParams();
  if (f.category) {
    params.set('category', f.category);
  }
  if (f.brand) {
    params.set('brand', f.brand);
  }
  if (f.featured) {
    params.set('featured', '1');
  }
  if (f.minPrice) {
    params.set('minPrice', f.minPrice);
  }
  if (f.maxPrice) {
    params.set('maxPrice', f.maxPrice);
  }
  if (f.sortBy !== DEFAULT_SORT) {
    params.set('sort', f.sortBy);
  }
  if (f.page > 1) {
    params.set('page', String(f.page));
  }
  return params.toString();
}

/** Pull the product list and paging info out of a /products response. */
export function listFromResponse(body: unknown): { items: unknown[]; meta: unknown } {
  const b = (body ?? {}) as { data?: unknown; meta?: unknown; pagination?: unknown };
  const d = b.data as { products?: unknown[]; pagination?: unknown } | unknown[] | undefined;
  const items = Array.isArray(d) ? d : (d?.products ?? []);
  const meta = b.meta ?? (Array.isArray(d) ? undefined : d?.pagination) ?? b.pagination ?? null;
  return { items: Array.isArray(items) ? items : [], meta };
}

/** Brands that actually have products, for the brand filter. */
export function brandsFrom(items: unknown[]): { name: string; slug: string }[] {
  const map = new Map<string, { name: string; slug: string }>();
  for (const p of items as Array<{ brand?: { slug?: string; name?: string } }>) {
    if (p.brand?.slug && p.brand?.name) {
      map.set(p.brand.slug, { name: p.brand.name, slug: p.brand.slug });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}
