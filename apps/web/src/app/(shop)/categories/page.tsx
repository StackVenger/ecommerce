import { LayoutGrid } from 'lucide-react';
import Link from 'next/link';

import type { Metadata } from 'next';

import { Breadcrumbs, EmptyState, ShopSectionHeading } from '@/components/ui/bento';
import { serverGet } from '@/lib/server-api';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Browse Categories',
  description: 'Every category in our store, with the number of products in each.',
  alternates: { canonical: '/categories' },
};

interface Category {
  id: string;
  name: string;
  nameBn: string | null;
  slug: string;
  description: string | null;
  image: string | null;
  productCount?: number;
  _count?: { products: number };
  children?: Category[];
}

/**
 * Products under a category. The API's productCount already includes every
 * subcategory, so it is used as is (adding the children again counted each
 * product twice: "168 products" for 86). Only an old-style _count (own
 * products only) is rolled up here.
 */
function getCatProductCount(cat: Category): number {
  if (typeof cat.productCount === 'number') {
    return cat.productCount;
  }
  const own = cat._count?.products ?? 0;
  return own + (cat.children ?? []).reduce((sum, c) => sum + getCatProductCount(c), 0);
}

/**
 * Rendered on the server, so the first HTML already has every category and
 * the real counts (it used to say "0 categories" until scripts loaded).
 */
export default async function CategoriesPage() {
  const tree = await serverGet<Category[]>('/categories?tree=true', { tags: ['categories'] });
  // Only categories a customer can open: with products, or with subcategories.
  const categories = (Array.isArray(tree) ? tree : []).filter(
    (cat) => getCatProductCount(cat) > 0 || (cat.children?.length ?? 0) > 0,
  );

  const totalProducts = categories.reduce((sum, cat) => sum + getCatProductCount(cat), 0);

  return (
    <div className="min-h-screen bg-background">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Categories' }]} />

      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <ShopSectionHeading
          as="h1"
          title="Browse Categories"
          caption={
            <>
              {'Explore our wide range of products across '}
              <span className="font-medium text-gray-900">{`${categories.length} categories`}</span>
              {totalProducts > 0 && (
                <>
                  {' with '}
                  <span className="font-medium text-gray-900">
                    {`${totalProducts.toLocaleString()} products`}
                  </span>
                </>
              )}
            </>
          }
        />

        {/* Category grid */}
        {categories.length === 0 ? (
          <EmptyState
            icon={LayoutGrid}
            title="No categories found."
            description="Check back soon for new arrivals!"
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-7 lg:grid-cols-3">
            {categories.map((cat) => {
              const totalCount = getCatProductCount(cat);
              const hasChildren = cat.children && cat.children.length > 0;
              const bgImage = cat.image;

              return (
                <section
                  key={cat.id}
                  className="flex flex-col border border-gray-200 bg-card transition-shadow duration-300 hover:shadow-bento-hover"
                >
                  {/* Parent category tile */}
                  <Link
                    href={`/categories/${cat.slug}`}
                    className="group relative block aspect-[4/3] overflow-hidden bg-gray-50"
                  >
                    {bgImage ? (
                      <img
                        src={bgImage}
                        alt={cat.name}
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-gray-300">
                        <LayoutGrid className="h-12 w-12" strokeWidth={1.25} />
                      </div>
                    )}
                  </Link>

                  <div className="flex flex-1 flex-col border-t border-gray-200 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-heading text-lg font-semibold text-gray-900">
                          <Link
                            href={`/categories/${cat.slug}`}
                            className="transition-colors hover:text-primary"
                          >
                            {cat.name}
                          </Link>
                        </h3>
                        {cat.nameBn && <p className="mt-0.5 text-sm text-gray-500">{cat.nameBn}</p>}
                      </div>
                      {totalCount > 0 && (
                        <span className="shrink-0 pt-1 text-[13px] tabular-nums text-gray-500">
                          {`${totalCount} ${totalCount === 1 ? 'product' : 'products'}`}
                        </span>
                      )}
                    </div>

                    {cat.description && (
                      <p className="mt-2 line-clamp-2 text-sm text-gray-500">{cat.description}</p>
                    )}

                    {/* Subcategory links */}
                    {hasChildren && (
                      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-gray-200 pt-4">
                        {cat.children!.map((sub) => {
                          const subCount = sub.productCount ?? sub._count?.products ?? 0;
                          return (
                            <li key={sub.id}>
                              <Link
                                href={`/categories/${sub.slug}`}
                                className="text-[13px] text-gray-700 transition-colors hover:text-primary"
                              >
                                {sub.name}
                                {subCount > 0 && (
                                  <span className="ml-1 tabular-nums text-gray-500">
                                    ({subCount})
                                  </span>
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
