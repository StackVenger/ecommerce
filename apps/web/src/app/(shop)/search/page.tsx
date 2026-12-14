import { serverGetRaw } from '@/lib/server-api';

import SearchView from './search-view';


/**
 * Search results for ?q=. The heading and first page of results are rendered
 * on the server (previously the whole page waited for the browser, so the
 * HTML had no heading or products).
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const raw = searchParams.q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 100) ?? '';

  let initialRaw: unknown[] | null = null;
  let initialMeta: unknown = null;
  if (q) {
    const params = new URLSearchParams({
      search: q,
      page: '1',
      limit: '24',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
    const body = await serverGetRaw<{
      data?: unknown[] | { products?: unknown[]; pagination?: unknown };
      meta?: unknown;
      pagination?: unknown;
    }>(`/products?${params}`, { tags: ['products'], revalidate: 60 });
    if (body) {
      const d = body.data;
      initialRaw = Array.isArray(d) ? d : (d?.products ?? []);
      initialMeta =
        body.meta ?? (Array.isArray(d) ? null : d?.pagination) ?? body.pagination ?? null;
    }
  }

  return <SearchView key={q} q={q} initialRaw={initialRaw} initialMeta={initialMeta} />;
}
