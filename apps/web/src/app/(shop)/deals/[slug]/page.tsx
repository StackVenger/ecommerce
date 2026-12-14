import DealsCategoryView from './deals-category-view';

import { serverGetRaw } from '@/lib/server-api';

/** Built on first visit, then cached and refreshed every 5 minutes. */
export const revalidate = 300;

export function generateStaticParams(): { slug: string }[] {
  return [];
}

/** Deals in one category, loaded on the server so they are in the first HTML. */
export default async function DealsCategoryPage({ params }: { params: { slug: string } }) {
  const body = await serverGetRaw<{ data?: unknown[] | { products?: unknown[] } }>(
    `/products?limit=30&categorySlug=${encodeURIComponent(params.slug)}`,
    { tags: ['products'] },
  );
  const d = body?.data;
  const initialRaw = body ? (Array.isArray(d) ? d : (d?.products ?? [])) : null;
  return <DealsCategoryView key={params.slug} slug={params.slug} initialRaw={initialRaw} />;
}
