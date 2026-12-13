import type { Metadata } from 'next';

/** Order lookups are personal: render per request, never cache. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Track Your Order',
  robots: { index: false, follow: true },
};

export default function TrackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
