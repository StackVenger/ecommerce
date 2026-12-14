import type { Metadata } from 'next';

/** /products is the one product listing (/shop redirects here). */
export const metadata: Metadata = {
  alternates: { canonical: '/products' },
};

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
