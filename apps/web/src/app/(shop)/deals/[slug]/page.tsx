
import { allProducts } from '@/lib/deals';
import { serverGetRaw } from '@/lib/server-api';

import DealsCategoryView from './deals-category-view';

/** Built on first visit, then cached and refreshed every 5 minutes. */
export const revalidate = 300;

export function generateStaticParams(): { slug: string }[] {
  return [];
}

/** Deals in one category, loaded on the server so they are in the first HTML. */
export default async function DealsCategoryPage({ params }: { params: { slug: string } }) {
  const initialRaw = await allProducts(
    (path) => serverGetRaw(path, { tags: ['products'] }),
    `categorySlug=${encodeURIComponent(params.slug)}`,
  );
  return <DealsCategoryView key={params.slug} slug={params.slug} initialRaw={initialRaw} />;
}
