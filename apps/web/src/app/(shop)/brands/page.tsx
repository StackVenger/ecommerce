import { Tag } from 'lucide-react';
import Link from 'next/link';

import { EmptyState, PageHeader } from '@/components/ui/bento';
import { serverGet } from '@/lib/server-api';

import type { Metadata } from 'next';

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
    <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <PageHeader title="Shop by Brand" description={`${brands.length} brands in our store`} />

      {brands.length === 0 ? (
        <EmptyState icon={Tag} title="No brands yet." description="Check back soon." />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
          {brands.map((brand) => (
            <li key={brand.id}>
              <Link
                href={`/products?brand=${encodeURIComponent(brand.slug)}`}
                className="bento-card bento-card-hover group flex h-full flex-col items-center justify-center gap-3 p-5 text-center"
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
                    <span className="text-2xl font-black text-gray-300">
                      {brand.name.charAt(0)}
                    </span>
                  )}
                </div>
                <div>
                  <p className="font-black text-gray-900 group-hover:text-primary">{brand.name}</p>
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
  );
}
