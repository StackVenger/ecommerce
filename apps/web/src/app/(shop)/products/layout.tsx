import type { Metadata } from 'next';

/**
 * /products lists the same catalogue as /shop (it also takes filters), so it
 * points search engines at /shop. Product pages set their own canonical.
 */
export const metadata: Metadata = {
  alternates: { canonical: '/shop' },
};

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
