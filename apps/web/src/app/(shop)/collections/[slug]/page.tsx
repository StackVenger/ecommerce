import { serverGetRaw } from '@/lib/server-api';

import CollectionView from './collection-view';

import type { Metadata } from 'next';



/** Collections are cached and refreshed every 5 minutes (or when products change). */
export const revalidate = 300;

/** "new-arrivals" → "New Arrivals". */
function collectionTitle(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  return {
    title: collectionTitle(params.slug),
    alternates: { canonical: `/collections/${params.slug}` },
  };
}

/**
 * A collection: the products with the collection's tag. Loaded on the
 * server so the products are in the first HTML (it used to be an empty
 * shell until the browser loaded them).
 */
export default async function CollectionPage({ params }: { params: { slug: string } }) {
  const body = await serverGetRaw<{ data?: unknown[] | { products?: unknown[] } }>(
    `/products?tag=${encodeURIComponent(params.slug)}&limit=30`,
    { tags: ['products'] },
  );
  const d = body?.data;
  const initialRaw = body
    ? ((Array.isArray(d) ? d : (d?.products ?? [])) as Record<string, unknown>[])
    : null;
  return <CollectionView slug={params.slug} initialRaw={initialRaw} />;
}
