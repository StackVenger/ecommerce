import { getSiteConfig } from '@/lib/config/site-config';
import { absoluteUrl } from '@/lib/site-url';

/** JSON for a <script> tag: "<" escaped so the text cannot close the tag. */
function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/**
 * Who runs the shop and how to search it, for search engines (homepage):
 * name, address, logo, helpline, email and social profiles from Admin →
 * Settings, plus the site search.
 */
export async function OrganizationJsonLd() {
  const { settings, theme } = await getSiteConfig();
  const g = settings.general;
  const social = settings.social;
  const home = absoluteUrl('/');
  const logo = theme.logoUrl?.trim();
  const phone = g.phone?.trim().replace(/[^\d+]/g, '');
  const email = social.email?.trim();
  const sameAs = [
    social.facebook_url,
    social.twitter_url,
    social.tiktok_url,
    social.youtube_url,
    social.instagram_url,
  ]
    .map((url) => url?.trim() ?? '')
    .filter((url) => /^https?:\/\//i.test(url));

  const organization = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: g.site_name,
    url: home,
    ...(logo ? { logo: logo.startsWith('/') ? absoluteUrl(logo) : logo } : {}),
    ...(email ? { email } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(phone
      ? {
          contactPoint: [
            {
              '@type': 'ContactPoint',
              telephone: phone,
              contactType: 'customer service',
              areaServed: 'BD',
            },
          ],
        }
      : {}),
  };
  const website = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: g.site_name,
    url: home,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${absoluteUrl('/search')}?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: jsonLd(organization) }}
      />
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: jsonLd(website) }}
      />
    </>
  );
}
