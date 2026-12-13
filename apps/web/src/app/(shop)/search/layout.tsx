import { Suspense } from 'react';

import type { Metadata } from 'next';

/** Search results are thin, endless pages: keep them out of search engines. */
export const metadata: Metadata = {
  title: 'Search',
  robots: { index: false, follow: true },
};

/** The page reads the query string (useSearchParams), which needs a Suspense boundary. */
export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
