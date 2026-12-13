import type { Metadata } from 'next';

/** Search results are thin, endless pages: keep them out of search engines. */
export const metadata: Metadata = {
  title: 'Search',
  robots: { index: false, follow: true },
};

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
