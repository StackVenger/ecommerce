import { type Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Breadcrumbs } from '@/components/ui/bento';
import { getSiteConfig } from '@/lib/config/site-config';
import { serverGetEntity } from '@/lib/server-api';
import { whatsappDigits } from '@/lib/whatsapp';

interface CmsPageProps {
  params: { slug: string };
}

/** Shape returned by GET /pages/:slug — the parts we actually render. */
interface ApiPage {
  id: string;
  slug: string;
  title: string;
  titleBn?: string | null;
  content: string;
  contentBn?: string | null;
  excerpt?: string | null;
  featuredImage?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  metaTitle?: string | null;
  metaDescription?: string | null;
  updatedAt: string;
}

/**
 * Fetch a CMS page by slug. Uses Next's tagged cache so admin edits
 * invalidate via the /api/revalidate webhook on tag `pages`. DRAFT /
 * ARCHIVED pages resolve to null so we never render them.
 */
async function getCmsPage(slug: string): Promise<ApiPage | null> {
  // null only when the API says the page doesn't exist; an outage throws,
  // so it is never cached as a 404 (see serverGetEntity).
  const page = await serverGetEntity<ApiPage>(`/pages/${encodeURIComponent(slug)}`, {
    tags: ['pages', `page:${slug}`],
  });
  return page && page.status === 'PUBLISHED' ? page : null;
}

export async function generateMetadata({ params }: CmsPageProps): Promise<Metadata> {
  const page = await getCmsPage(params.slug);
  if (!page) {
    return { title: 'Page Not Found' };
  }

  return {
    title: page.metaTitle ?? page.title,
    description: page.metaDescription ?? page.excerpt ?? undefined,
  };
}

/**
 * Info pages are built on first visit and then served from cache (refreshed
 * every 5 minutes, or at once when the admin edits a page: tag `pages`)
 * instead of rendering on every request.
 */
export const revalidate = 300;

export function generateStaticParams(): { slug: string }[] {
  return [];
}

/**
 * Catch-all CMS page renderer for /about-us, /privacy-policy,
 * /terms-conditions, and any slug the admin creates in /admin/pages.
 *
 * Content is stored as HTML in the DB, written by the admin's rich-text
 * editor. Rendering via `dangerouslySetInnerHTML` is intentional — the
 * admin is the trusted author. If this ever changes (e.g. multi-tenant
 * authoring), sanitize server-side with isomorphic-dompurify before the
 * render. Consider that a Phase-8 gate.
 */
export default async function CmsPage({ params }: CmsPageProps) {
  const page = await getCmsPage(params.slug);
  if (!page) {
    notFound();
  }

  const { settings } = await getSiteConfig();
  const locale = settings.general.default_language === 'bn' ? 'bn' : 'en';

  const title = locale === 'bn' && page.titleBn ? page.titleBn : page.title;
  const content = fillStoreDetails(
    locale === 'bn' && page.contentBn ? page.contentBn : page.content,
    settings,
  );

  return (
    <>
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: title }]} />
      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <header className="mb-8 border-b border-gray-200 pb-6">
            <h1 className="shop-heading sm:text-[1.75rem]">{title}</h1>
            <p className="mt-4 text-[13px] text-gray-500">
              Last updated:{' '}
              {new Date(page.updatedAt).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                timeZone: 'Asia/Dhaka',
              })}
            </p>
          </header>
          <article
            className="prose max-w-none text-[15px] leading-relaxed prose-headings:font-heading prose-headings:font-semibold prose-headings:text-gray-900 prose-p:text-gray-600 prose-a:font-medium prose-a:text-primary prose-a:no-underline hover:prose-a:underline prose-strong:text-gray-900 prose-li:text-gray-600 prose-li:marker:text-primary prose-img:rounded-none"
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: content }}
          />
        </div>
      </div>
    </>
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Fill {{placeholders}} in page content from the store settings, so the
 * contact details and policies on info pages always match the footer and
 * checkout (one source: Admin → Settings). Unknown placeholders are left
 * as they are.
 */
function fillStoreDetails(
  html: string,
  settings: Awaited<ReturnType<typeof getSiteConfig>>['settings'],
): string {
  const g = settings.general;
  const whatsapp = settings.social.whatsapp_number || '';
  const values: Record<string, string> = {
    site_name: g.site_name,
    phone: g.phone,
    email: g.support_email,
    address: g.address,
    whatsapp,
    whatsapp_digits: whatsappDigits(whatsapp) ?? '',
    return_days: String(g.return_policy_days),
    home_city: settings.shipping.home_city,
    free_shipping_threshold: `৳${settings.shipping.free_shipping_threshold.toLocaleString('en-IN')}`,
  };
  return html.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) =>
    key in values ? escapeHtml(values[key] ?? '') : match,
  );
}
