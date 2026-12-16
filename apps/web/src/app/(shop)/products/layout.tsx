import type { Metadata } from 'next';

/** /products is the one product listing (/shop redirects here). */
export const metadata: Metadata = {
  title: 'All Products',
  description: 'Browse every product in the shop, with prices in Taka and Cash on Delivery.',
  alternates: { canonical: '/products' },
};

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
