import { serverGetRaw } from '@/lib/server-api';

import DealsView from './deals-view';

import type { Metadata } from 'next';



/** Deals are cached and refreshed every 5 minutes (or when products change). */
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Deals & Discounts',
  description: 'Discounted products: the current offers and how much you save on each.',
  alternates: { canonical: '/deals' },
};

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
