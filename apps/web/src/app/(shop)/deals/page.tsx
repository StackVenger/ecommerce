import { allProducts } from '@/lib/deals';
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
  const initialRaw = await allProducts((path) => serverGetRaw(path, { tags: ['products'] }));
  return <DealsView initialRaw={initialRaw} />;
}
