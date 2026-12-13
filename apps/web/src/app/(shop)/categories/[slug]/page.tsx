import { notFound } from 'next/navigation';

import { serverGetEntity, serverGetRaw } from '@/lib/server-api';

import CategoryView, { type CategoryInitialData } from './category-view';

import type { Metadata } from 'next';

interface CategoryPageProps {
  params: { slug: string };
}

export const revalidate = 300;

/**
 * Category pages are built on first visit and then served from cache (refreshed
 * every 5 minutes or on admin edits) instead of rendering on every request.
 */
export function generateStaticParams(): { slug: string }[] {
  return [];
}

type Category = CategoryInitialData['category'];

function getCategory(slug: string) {
  return serverGetEntity<Category>(`/categories/${encodeURIComponent(slug)}`, {
    tags: ['categories', `category:${slug}`],
  });
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const category = await getCategory(params.slug);
  if (!category?.slug) {
    return { title: 'Category not found', robots: { index: false, follow: true } };
  }
  const description = category.description?.trim() || `Shop ${category.name} online in Bangladesh.`;
  const url = `/categories/${category.slug}`;
  return {
    title: category.name,
    description,
    alternates: { canonical: url },
    openGraph: {
      url,
      title: category.name,
      description,
      images: (category as { image?: string | null }).image
        ? [(category as { image?: string | null }).image as string]
        : undefined,
    },
  };
}

/**
 * Rendered on the server: the category name, description and first page of
 * products are in the first HTML (it used to show the raw slug and
 * "Loading..."). An unknown category is a real 404.
 */
export default async function CategoryPage({ params }: CategoryPageProps) {
  const category = await getCategory(params.slug);
  if (!category?.slug) {
    notFound();
  }

  const body = await serverGetRaw<{
    data?: unknown[];
    meta?: { total?: number; page?: number; limit?: number; totalPages?: number };
  }>(
    `/products?categorySlug=${encodeURIComponent(category.slug)}&page=1&limit=24&sortBy=createdAt&sortOrder=desc`,
    { tags: ['products', `category:${category.slug}`] },
  );
  const products = Array.isArray(body?.data) ? body.data : [];
  const meta = body?.meta;

  return (
    <CategoryView
      initial={{
        category,
        products,
        pagination: meta
          ? {
              total: meta.total ?? products.length,
              page: meta.page ?? 1,
              limit: meta.limit ?? 24,
              pages: meta.totalPages ?? 1,
            }
          : null,
      }}
    />
  );
}
