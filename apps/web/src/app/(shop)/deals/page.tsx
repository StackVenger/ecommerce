import DealsView from './deals-view';

import { serverGetRaw } from '@/lib/server-api';

/** Deals are cached and refreshed every 5 minutes (or when products change). */
export const revalidate = 300;

/**
 * Discounted products, loaded on the server so the deals are in the first
 * HTML (they used to appear only after the browser loaded them).
 */
export default async function DealsPage() {
  const body = await serverGetRaw<{ data?: unknown[] | { products?: unknown[] } }>(
    '/products?limit=60&sortBy=price&sortOrder=asc',
    { tags: ['products'] },
  );
  const d = body?.data;
  const initialRaw = body ? (Array.isArray(d) ? d : (d?.products ?? [])) : null;
  return <DealsView initialRaw={initialRaw} />;
}
