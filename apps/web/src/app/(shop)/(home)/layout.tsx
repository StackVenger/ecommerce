import type { Metadata } from 'next';

import { OrganizationJsonLd } from '@/components/seo/organization-json-ld';

/** The homepage's own address (the title is the site's default title). */
export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <OrganizationJsonLd />
      {children}
    </>
  );
}
