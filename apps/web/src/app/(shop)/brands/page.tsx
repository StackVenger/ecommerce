import { Tag } from 'lucide-react';
import Link from 'next/link';

import type { Metadata } from 'next';

import { Breadcrumbs, EmptyState, ShopSectionHeading } from '@/components/ui/bento';
import { serverGet } from '@/lib/server-api';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Brands',
  description: 'Every brand we sell, with the number of products from each.',
  alternates: { canonical: '/brands' },
};

interface Brand {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  productCount?: number;
  isActive?: boolean;
}

/** All brands with products, linking to the shop filtered by that brand. */
export default async function BrandsPage() {
  const list = await serverGet<Brand[]>('/brands?limit=100', { tags: ['brands'] });
  const brands = (Array.isArray(list) ? list : [])
    .filter((b) => b.isActive !== false && (b.productCount ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="min-h-screen bg-background">
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Brands' }]} />
      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <ShopSectionHeading
          as="h1"
          title="Shop by Brand"
          caption={
            <>
              <span className="font-medium text-gray-900">{brands.length} brands</span> in our store
            </>
          }
        />

        {brands.length === 0 ? (
          <EmptyState icon={Tag} title="No brands yet." description="Check back soon." />
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
            {brands.map((brand) => (
              <li key={brand.id}>
                <Link
                  href={`/products?brand=${encodeURIComponent(brand.slug)}`}
                  className="group flex h-full flex-col items-center justify-center gap-3 border border-gray-200 bg-card p-5 text-center transition-shadow hover:shadow-bento-hover"
                >
                  <div className="flex h-16 w-full items-center justify-center">
                    {brand.logo ? (
                      <img
                        src={brand.logo}
                        alt={`${brand.name} logo`}
                        width={120}
                        height={64}
                        loading="lazy"
                        className="max-h-16 max-w-[120px] object-contain"
                      />
                    ) : (
                      <span className="font-heading text-2xl font-semibold text-gray-300">
                        {brand.name.charAt(0)}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="font-heading text-base font-semibold text-gray-900 group-hover:text-primary">
                      {brand.name}
                    </p>
                    <p className="text-[13px] tabular-nums text-gray-500">
                      {brand.productCount} product{brand.productCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
