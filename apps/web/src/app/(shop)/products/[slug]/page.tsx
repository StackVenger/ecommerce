import { notFound, permanentRedirect } from 'next/navigation';



import { RelatedProducts } from '@/components/products/related-products';
import { getSiteConfig } from '@/lib/config/site-config';
import { pickRelated } from '@/lib/related-products';
import { serverGet, serverGetEntity, serverGetRaw } from '@/lib/server-api';
import { absoluteUrl } from '@/lib/site-url';

import { type Product, availableStock, normaliseProduct } from './product-data';
import ProductView from './product-view';

import type { Metadata } from 'next';

interface ProductPageProps {
  params: { slug: string };
}

/** Product pages are rebuilt at most every 5 minutes (and on admin edits via tags). */
export const revalidate = 300;

/**
 * Product pages are built on first visit and then served from cache (refreshed
 * every 5 minutes or on admin edits) instead of rendering on every request.
 */
export function generateStaticParams(): { slug: string }[] {
  return [];
}

async function getProduct(slug: string): Promise<Product | null> {
  const raw = await serverGetEntity<Record<string, unknown>>(
    `/products/${encodeURIComponent(slug)}`,
    {
      tags: ['products', `product:${slug}`],
    },
  );
  return raw && typeof raw.slug === 'string' ? normaliseProduct(raw) : null;
}

/** Plain text for meta descriptions: no HTML, one line, at most ~160 characters. */
function plainText(html: string | undefined | null, max = 160): string {
  const text = (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const product = await getProduct(params.slug);
  if (!product) {
    return { title: 'Product not found', robots: { index: false, follow: true } };
  }
  const raw = product as Product & { metaTitle?: string | null; metaDescription?: string | null };
  const title = raw.metaTitle || product.name;
  const description =
    raw.metaDescription || plainText(product.shortDescription) || plainText(product.description);
  const image = product.images[0]?.url;
  const url = `/products/${product.slug}`;
  return {
    title,
    description,
    keywords: product.tags.length > 0 ? product.tags : undefined,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      url,
      title,
      description,
      images: image ? [{ url: image, alt: product.images[0]?.alt || product.name }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: image ? [image] : undefined,
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = await getProduct(params.slug);

  if (!product) {
    // An old slug (the product was renamed) moves permanently to the new one.
    const alias = await serverGet<{ slug?: string }>(
      `/products/slug-alias/${encodeURIComponent(params.slug)}`,
      { tags: ['products'] },
    );
    if (alias?.slug && alias.slug !== params.slug) {
      permanentRedirect(`/products/${alias.slug}`);
    }
    notFound();
  }

  // "You Might Also Like": same category first, then same brand, then featured.
  const listOf = async (query: string): Promise<unknown[]> => {
    const body = await serverGetRaw<{ data?: unknown }>(`/products?${query}`, {
      tags: ['products'],
    });
    return Array.isArray(body?.data) ? body.data : [];
  };
  const popular = 'limit=12&sortBy=viewCount&sortOrder=desc';
  const [{ settings }, sameCategory, sameBrand, featured] = await Promise.all([
    getSiteConfig(),
    product.category?.id
      ? listOf(`categoryId=${encodeURIComponent(product.category.id)}&${popular}`)
      : Promise.resolve([]),
    product.brand?.id
      ? listOf(`brandId=${encodeURIComponent(product.brand.id)}&${popular}`)
      : Promise.resolve([]),
    listOf(`isFeatured=true&${popular}`),
  ]);
  const related = pickRelated(product.id, [sameCategory, sameBrand, featured], 8);
  const url = absoluteUrl(`/products/${product.slug}`);
  const inStock = availableStock(product) > 0;
  const prices =
    product.variants.length > 0 ? product.variants.map((v) => v.price) : [product.price];

  // Structured data so search engines can show price, stock and rating.
  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: plainText(product.shortDescription || product.description, 5000) || undefined,
    image: product.images.map((i) => i.url),
    sku: product.sku || undefined,
    url,
    brand: product.brand ? { '@type': 'Brand', name: product.brand.name } : undefined,
    category: product.category?.name,
    keywords: product.tags.length > 0 ? product.tags.join(', ') : undefined,
    offers: {
      '@type': prices.length > 1 ? 'AggregateOffer' : 'Offer',
      priceCurrency: 'BDT',
      ...(prices.length > 1
        ? {
            lowPrice: Math.min(...prices),
            highPrice: Math.max(...prices),
            offerCount: prices.length,
          }
        : { price: prices[0] }),
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      url,
      seller: { '@type': 'Organization', name: settings.general.site_name },
    },
    aggregateRating:
      product.reviewSummary.totalReviews > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: Number(product.reviewSummary.averageRating.toFixed(1)),
            reviewCount: product.reviewSummary.totalReviews,
          }
        : undefined,
  };

  const crumbs = [
    { name: 'Home', path: '/' },
    ...(product.category
      ? [{ name: product.category.name, path: `/categories/${product.category.slug}` }]
      : []),
    { name: product.name, path: `/products/${product.slug}` },
  ];
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: jsonLd(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbJsonLd) }}
      />
      <ProductView
        initialProduct={product}
        related={<RelatedProducts products={related} />}
        policy={{
          freeShippingThreshold: settings.shipping.enable_free_shipping
            ? settings.shipping.free_shipping_threshold
            : null,
          returnDays: settings.general.return_policy_days,
        }}
      />
    </>
  );
}

/** JSON for a <script> tag: escape "<" so text from the catalogue cannot close the tag. */
function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
