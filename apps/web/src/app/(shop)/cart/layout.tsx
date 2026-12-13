import type { Metadata } from 'next';

/** Personal page: render per request and never store it in a shared cache. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shopping Cart',
  robots: { index: false, follow: true },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
