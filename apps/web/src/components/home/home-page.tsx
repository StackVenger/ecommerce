'use client';

import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, Zap } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';

import {
  ClientReviewsSection,
  type ClientReviewPhoto,
} from '@/components/home/client-reviews-section';
import { ProductCard, ProductCardSkeleton, ProductGrid } from '@/components/products/product-card';
import { EmptyState, ShopSectionHeading } from '@/components/ui/bento';
import { useCart } from '@/hooks/use-cart';
import { useWishlist } from '@/hooks/use-wishlist';
import { apiClient } from '@/lib/api/client';
import { DEFAULT_HOME_SECTIONS, type HomeSection, sectionHeading } from '@/lib/home-sections';
import { listingVariant } from '@/lib/listing-variant';

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  compareAtPrice?: number;
  images: string[];
  /** The photo the card fades to on hover, or null. */
  hoverImage?: string | null;
  averageRating: number;
  reviewCount: number;
  brandName: string | null;
  categoryName: string | null;
  isFeatured: boolean;
  shortDescription: string | null;
  stock: number;
  defaultVariantId?: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  icon?: string;
  image?: string | null;
  _count?: { products: number };
  children?: Category[];
}

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

function normalizeProduct(raw: any): Product {
  const defaultVariant = listingVariant<any>(raw.variants);

  const defaultVariantImage: string | null = (() => {
    const img = defaultVariant?.images?.[0];
    if (!img) {
      return null;
    }
    return typeof img === 'string' ? img : (img.url ?? null);
  })();

  const rawImages: string[] = Array.isArray(raw.images)
    ? raw.images.map((img: any) => (typeof img === 'string' ? img : img.url))
    : [];

  const price = defaultVariant ? Number(defaultVariant.price) : Number(raw.price);
  const compareAtPrice = defaultVariant
    ? defaultVariant.compareAtPrice
      ? Number(defaultVariant.compareAtPrice)
      : undefined
    : raw.compareAtPrice
      ? Number(raw.compareAtPrice)
      : undefined;
  const stock = defaultVariant ? (defaultVariant.quantity ?? 0) : (raw.quantity ?? 0);
  const defaultVariantId = defaultVariant ? defaultVariant.id : undefined;

  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    price,
    compareAtPrice,
    images: defaultVariantImage ? [defaultVariantImage, ...rawImages] : rawImages,
    hoverImage: raw.hoverImageUrl ?? null,
    averageRating: Number(raw.averageRating ?? 0),
    // Prefer the denormalized column — it's written by the same recompute
    // helper as averageRating, so the stars and count always agree. _count
    // is a fallback for any legacy response that lacks totalReviews.
    reviewCount: raw.totalReviews ?? raw._count?.reviews ?? 0,
    brandName: raw.brand?.name ?? raw.brandName ?? null,
    categoryName: raw.category?.name ?? raw.categoryName ?? null,
    isFeatured: raw.isFeatured ?? false,
    shortDescription: raw.shortDescription ?? null,
    stock,
    defaultVariantId,
  };
}

function formatBDT(amount: number): string {
  return `৳${amount.toLocaleString('en-IN')}`;
}

function discountPercent(price: number, compare?: number): number {
  if (!compare || compare <= price) {
    return 0;
  }
  return Math.round((1 - price / compare) * 100);
}

// A HERO slide derived from either an admin Banner row or the baked-in
// defaults below. Each slide is a single image + copy + link.
interface HeroSlide {
  id: string;
  title: string;
  subtitle?: string;
  cta?: string;
  href: string;
  image: string;
  /** CSS object-position chosen in admin ("x% y%"). */
  imagePosition?: string;
  /** Same, for phones (below the `sm` breakpoint). */
  mobileImagePosition?: string;
  /** Zoom around the focus point (1 = none). */
  imageZoom?: number;
  mobileImageZoom?: number;
  /** Picture for phones, when the admin uploaded one. */
  mobileImage?: string;
}

interface PromoBanner {
  id: string;
  title: string;
  subtitle?: string | null;
  image: string;
  link?: string | null;
}

// Fallbacks used when no HERO banners exist in the DB (fresh install /
// admin cleared the carousel). Keep this lean — admins are expected to
// replace these with real promotions in /admin/banners.
const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    id: 'default-shop',
    title: 'New Arrivals',
    subtitle: 'The latest additions to our collection',
    cta: 'Shop Now',
    href: '/products',
    image: 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1400&h=700&fit=crop&q=80',
  },
];

/** A stored zoom (1 to 3), or undefined when missing or out of range. */
function zoomLevel(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && value >= 1 && value <= 3 ? value : undefined;
}

/** A stored focus point ("x% y%"), or undefined when missing or malformed. */
function focusPoint(value: string | null | undefined): string | undefined {
  return value && /^\d{1,3}% \d{1,3}%$/.test(value) ? value : undefined;
}

/**
 * Normalise the Banner model rows coming from GET /banners?position=HERO
 * into the HeroSlide shape the carousel renders. Skips rows without an
 * image or title.
 */

function bannersToHeroSlides(raw: unknown): HeroSlide[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const rows = raw as Array<{
    id: string;
    title: string;
    subtitle?: string | null;
    image: string;
    link?: string | null;
    ctaText?: string | null;
    imagePosition?: string | null;
    mobileImagePosition?: string | null;
    imageZoom?: number | null;
    mobileImageZoom?: number | null;
    mobileImage?: string | null;
  }>;
  return rows
    .filter((r) => r?.image && r.title)
    .map((r) => ({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle ?? undefined,
      cta: r.ctaText ?? 'Shop Now',
      href: r.link ?? '/products',
      image: r.image,
      imagePosition: focusPoint(r.imagePosition),
      mobileImagePosition: focusPoint(r.mobileImagePosition) ?? focusPoint(r.imagePosition),
      imageZoom: zoomLevel(r.imageZoom),
      mobileImageZoom: zoomLevel(r.mobileImageZoom) ?? zoomLevel(r.imageZoom),
      mobileImage: r.mobileImage || undefined,
    }));
}

/** Normalise SIDEBAR Banner rows into promo tiles; skips rows without an image or title. */
function bannersToPromos(raw: unknown): PromoBanner[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return (
    raw as Array<{
      id: string;
      title?: string;
      subtitle?: string | null;
      image?: string;
      link?: string | null;
    }>
  )
    .filter((b) => b?.image && b?.title)
    .map((b) => ({
      id: b.id,
      title: b.title as string,
      subtitle: b.subtitle ?? null,
      image: b.image as string,
      link: b.link ?? null,
    }));
}

const CATEGORY_ICONS: Record<string, string> = {
  electronics: '📱',
  fashion: '👗',
  'home-living': '🏠',
  beauty: '💄',
  'sports-outdoors': '⚽',
  'books-stationery': '📚',
  'baby-kids': '👶',
  'food-grocery': '🛒',
};

// ────────────────────────────────────────────────────────────────────────────
// Component
// ────────────────────────────────────────────────────────────────────────────

interface HomePageProps {
  /**
   * HERO / SIDEBAR banners loaded on the server (getSiteConfig). Passing them
   * in means the first paint already shows the admin's slides — fetching
   * them client-side used to flash the built-in fallback slides first.
   */
  heroBanners?: unknown;
  sidebarBanners?: unknown;
  /** Store name and tagline: the page's single H1 and the hero eyebrow. */
  siteName: string;
  tagline: string;
  /** The biggest discount in the catalogue right now, in whole percent (0 = none). */
  maxDiscountPercent: number;
  /** Section order, visibility and headings (Admin → Content → Home page layout). */
  sections?: HomeSection[];
  /**
   * Product rows and categories loaded on the server (raw API items), so the
   * page arrives filled in instead of as skeletons. null = the server
   * couldn't load them; the browser then loads them itself.
   */
  initialFeatured?: unknown[] | null;
  initialNewArrivals?: unknown[] | null;
  initialCategories?: unknown[] | null;
  /** Client review photos (Admin → Content → Client reviews). */
  clientReviews?: ClientReviewPhoto[];
}

export function HomePage({
  heroBanners,
  sidebarBanners: sidebarBannerRows,
  siteName,
  tagline,
  maxDiscountPercent,
  sections = DEFAULT_HOME_SECTIONS,
  initialFeatured = null,
  initialNewArrivals = null,
  initialCategories = null,
  clientReviews = [],
}: HomePageProps) {
  const fromServer =
    initialFeatured !== null && initialNewArrivals !== null && initialCategories !== null;
  const [featuredProducts, setFeaturedProducts] = useState<Product[]>(() =>
    (initialFeatured ?? []).map(normalizeProduct),
  );
  const [newArrivals, setNewArrivals] = useState<Product[]>(() =>
    (initialNewArrivals ?? []).map(normalizeProduct),
  );
  const [categories, setCategories] = useState<Category[]>(
    () => (initialCategories ?? []) as Category[],
  );
  // Admin HERO banners when configured, the built-in slides otherwise.
  const heroSlides = useMemo(() => {
    const fromAdmin = bannersToHeroSlides(heroBanners);
    return fromAdmin.length > 0 ? fromAdmin : DEFAULT_HERO_SLIDES;
  }, [heroBanners]);
  const sidebarBanners = useMemo(() => bannersToPromos(sidebarBannerRows), [sidebarBannerRows]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [loading, setLoading] = useState(!fromServer);
  const { cart, addItem } = useCart();
  const { wishlist, toggleWishlist } = useWishlist();

  useEffect(() => {
    if (fromServer) {
      return; // already rendered from the server's data
    }
    async function fetchData() {
      try {
        const [featuredRes, newRes, catRes] = await Promise.all([
          apiClient.get('/products', {
            params: { limit: 8, sortBy: 'viewCount', sortOrder: 'desc', isFeatured: true },
          }),
          apiClient.get('/products', {
            params: { limit: 8, sortBy: 'createdAt', sortOrder: 'desc' },
          }),
          apiClient.get('/categories'),
        ]);

        setFeaturedProducts((featuredRes.data.data || []).map(normalizeProduct));
        setNewArrivals((newRes.data.data || []).map(normalizeProduct));
        setCategories(
          Array.isArray(catRes.data)
            ? catRes.data
            : Array.isArray(catRes.data.data)
              ? catRes.data.data
              : [],
        );
      } catch (err) {
        console.error('Failed to fetch homepage data:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // Auto-rotate hero.
  useEffect(() => {
    if (heroSlides.length <= 1) {
      return;
    }
    const timer = setInterval(() => setHeroIndex((i) => (i + 1) % heroSlides.length), 5000);
    return () => clearInterval(timer);
  }, [heroSlides.length]);

  const handleAddToCart = useCallback(
    (product: Product) => {
      addItem(
        {
          productId: product.id,
          variantId: product.defaultVariantId,
          quantity: 1,
        },
        { openDrawer: false },
      );
    },
    [addItem],
  );

  // Get top-level categories with product counts
  const topCategories = categories.slice(0, 8);

  // ── Render helpers ──

  function renderProductCard(product: Product) {
    const isAlreadyInCart = cart?.items?.some((item) => item.productId === product.id);
    const discount = discountPercent(product.price, product.compareAtPrice);

    return (
      <ProductCard
        key={product.id}
        href={`/products/${product.slug}`}
        name={product.name}
        image={product.images[0]}
        hoverImage={product.hoverImage}
        brand={product.brandName}
        rating={product.averageRating}
        reviewCount={product.reviewCount}
        price={product.price}
        originalPrice={product.compareAtPrice}
        formatPrice={formatBDT}
        badges={discount > 0 ? [{ label: `-${discount}%`, tone: 'sale' }] : []}
        inCart={isAlreadyInCart}
        outOfStock={product.stock <= 0}
        onAddToCart={() => handleAddToCart(product)}
        wishlisted={wishlist.has(product.id)}
        onToggleWishlist={() => toggleWishlist(product.id)}
      />
    );
  }

  // ── Skeleton loaders ──
  function renderProductSkeleton() {
    return Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />);
  }

  const activeSlide = heroSlides[heroIndex] ?? heroSlides[0];

  /**
   * One home section, as arranged in Admin → Content → Home page layout.
   * `afterHero`: the promo boxes sit close under the hero, otherwise they
   * get the normal gap between sections.
   */
  const renderSection = (section: HomeSection, afterHero: boolean) => {
    switch (section.type) {
      case 'hero':
        return (
          <>
            {/* ─── Hero: image-first banner carousel ──────────────────────── */}
            <section
              className="relative aspect-[2/1] max-h-[560px] w-full overflow-hidden bg-gray-100 sm:aspect-[5/2] lg:aspect-auto lg:h-[clamp(320px,calc(100vh-460px),520px)]"
              aria-roledescription="carousel"
              aria-label="Featured promotions"
            >
              {heroSlides.map((slide, i) => (
                <Link
                  key={slide.id}
                  href={slide.href}
                  tabIndex={i === heroIndex ? undefined : -1}
                  aria-hidden={i !== heroIndex}
                  className={`absolute inset-0 block transition-opacity duration-700 ease-in-out ${
                    i === heroIndex ? 'z-10 opacity-100' : 'z-0 opacity-0'
                  }`}
                >
                  <picture>
                    {slide.mobileImage && (
                      <source media="(max-width: 639px)" srcSet={slide.mobileImage} />
                    )}
                    <img
                      src={slide.image}
                      alt={slide.title}
                      // Phones and larger screens each crop around their own focus point.
                      style={
                        {
                          '--focus-phone': slide.mobileImagePosition ?? '50% 50%',
                          '--focus-wide': slide.imagePosition ?? '50% 50%',
                          '--zoom-phone': slide.mobileImageZoom ?? 1,
                          '--zoom-wide': slide.imageZoom ?? 1,
                        } as React.CSSProperties
                      }
                      className="absolute inset-0 h-full w-full object-cover [object-position:var(--focus-phone)] [scale:var(--zoom-phone)] [transform-origin:var(--focus-phone)] sm:[object-position:var(--focus-wide)] sm:[scale:var(--zoom-wide)] sm:[transform-origin:var(--focus-wide)]"
                      fetchPriority={i === 0 ? 'high' : 'auto'}
                    />
                  </picture>
                  {/* Caption: large title with the button under it, bottom-left */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-4 pb-7 pt-10 sm:px-8 sm:pb-12 sm:pt-16 lg:pb-14">
                    <div className="site-container flex flex-col items-start gap-3 sm:gap-5">
                      <h2 className="max-w-[90%] font-heading text-xl font-bold leading-[1.1] text-white drop-shadow-md sm:max-w-2xl sm:text-4xl lg:max-w-3xl lg:text-5xl">
                        {slide.title}
                      </h2>
                      <span className="inline-flex items-center gap-2 bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary/90 sm:px-6 sm:py-3 sm:text-base">
                        {slide.cta || 'Shop now'}
                        <ArrowRight className="h-4 w-4" strokeWidth={2.25} aria-hidden />
                      </span>
                    </div>
                  </div>
                </Link>
              ))}

              {heroSlides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setHeroIndex((i) => (i - 1 + heroSlides.length) % heroSlides.length)
                    }
                    aria-label="Previous slide"
                    className="absolute left-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-primary md:flex"
                  >
                    <ChevronLeft className="h-5 w-5" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroIndex((i) => (i + 1) % heroSlides.length)}
                    aria-label="Next slide"
                    className="absolute right-3 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-primary md:flex"
                  >
                    <ChevronRight className="h-5 w-5" strokeWidth={2} />
                  </button>
                  <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-1.5">
                    {heroSlides.map((slide, i) => (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setHeroIndex(i)}
                        aria-label={`Go to slide ${i + 1}`}
                        aria-current={i === heroIndex}
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                          i === heroIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/60 hover:bg-white'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
              <span className="sr-only" aria-live="polite">
                {activeSlide
                  ? `Slide ${heroIndex + 1} of ${heroSlides.length}: ${activeSlide.title}`
                  : ''}
              </span>
            </section>
          </>
        );
      case 'promo_boxes':
        return (
          <>
            {/* ─── Promo boxes: Deals, Brands and the SIDEBAR banners, as a
              compact 2×2 grid under the hero (4 across on desktop) ───────── */}
            <section
              className={`site-container px-3 sm:px-6 lg:px-8 ${
                afterHero ? 'pt-3 sm:pt-5' : 'pt-10 sm:pt-12'
              }`}
            >
              <ul className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
                <li>
                  <Link
                    href="/deals"
                    className="group relative block aspect-[7/4] overflow-hidden bg-ink text-white"
                  >
                    <Zap
                      className="absolute -right-4 -top-4 h-24 w-24 text-white/[0.07] transition-transform duration-700 group-hover:scale-110 sm:h-32 sm:w-32"
                      strokeWidth={1}
                      aria-hidden
                    />
                    <div className="relative flex h-full flex-col justify-center p-3 sm:p-5">
                      <p className="text-[10px] uppercase tracking-wider text-primary sm:text-xs">
                        Offers
                      </p>
                      <h3 className="font-heading text-base font-semibold leading-tight sm:text-2xl">
                        Deals
                      </h3>
                      <p className="mt-0.5 hidden text-xs text-white/80 sm:block">
                        {maxDiscountPercent > 0
                          ? `Save up to ${maxDiscountPercent}% on selected items`
                          : 'Handpicked offers, updated regularly'}
                      </p>
                      <span className="mt-1.5 w-fit border-b border-white pb-0.5 font-heading text-[10px] font-semibold uppercase tracking-wide transition-colors group-hover:border-primary group-hover:text-primary sm:mt-3 sm:text-xs">
                        View Deals
                      </span>
                    </div>
                  </Link>
                </li>
                <li>
                  <Link
                    href="/brands"
                    className="group relative block aspect-[7/4] overflow-hidden bg-gray-100"
                  >
                    <Sparkles
                      className="absolute -right-4 -top-4 h-24 w-24 text-gray-900/[0.06] transition-transform duration-700 group-hover:scale-110 sm:h-32 sm:w-32"
                      strokeWidth={1}
                      aria-hidden
                    />
                    <div className="relative flex h-full flex-col justify-center p-3 sm:p-5">
                      <p className="text-[10px] uppercase tracking-wider text-primary sm:text-xs">
                        Collection
                      </p>
                      <h3 className="font-heading text-base font-semibold leading-tight text-gray-900 sm:text-2xl">
                        Shop by Brand
                      </h3>
                      <p className="mt-0.5 hidden text-xs text-gray-600 sm:block">
                        Every brand we carry, in one place
                      </p>
                      <span className="mt-1.5 w-fit border-b border-gray-900 pb-0.5 font-heading text-[10px] font-semibold uppercase tracking-wide text-gray-900 transition-colors group-hover:border-primary group-hover:text-primary sm:mt-3 sm:text-xs">
                        Browse Brands
                      </span>
                    </div>
                  </Link>
                </li>
                {sidebarBanners.slice(0, 6).map((b) => {
                  const card = (
                    <>
                      <img
                        src={b.image}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/35 to-transparent" />
                      <div className="relative flex h-full flex-col justify-center p-3 sm:p-5 text-white">
                        <h3 className="font-heading text-base font-semibold leading-tight sm:text-2xl">
                          {b.title}
                        </h3>
                        {b.subtitle && (
                          <p className="mt-0.5 hidden text-xs text-white/85 sm:line-clamp-2">
                            {b.subtitle}
                          </p>
                        )}
                        {b.link && (
                          <span className="mt-1.5 w-fit border-b border-white pb-0.5 font-heading text-[10px] font-semibold uppercase tracking-wide sm:mt-3 sm:text-xs">
                            Shop Now
                          </span>
                        )}
                      </div>
                    </>
                  );
                  return (
                    <li key={b.id}>
                      {b.link ? (
                        <Link
                          href={b.link}
                          className="group relative block aspect-[7/4] overflow-hidden bg-gray-900"
                        >
                          {card}
                        </Link>
                      ) : (
                        <div className="group relative block aspect-[7/4] overflow-hidden bg-gray-900">
                          {card}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        );
      case 'categories':
        return (
          <>
            {/* ─── Shop by Category ────────────────────────────────────────── */}
            {topCategories.length > 0 && (
              <section className="site-container px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
                <ShopSectionHeading
                  title={sectionHeading(section)}
                  action={
                    <Link
                      href="/categories"
                      className="text-sm font-medium text-gray-700 transition-colors hover:text-primary"
                    >
                      View All
                    </Link>
                  }
                />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {topCategories.map((cat: any) => {
                    const productCount =
                      cat.productCount ??
                      cat._count?.products ??
                      cat.children?.reduce(
                        (s: number, c: any) => s + (c.productCount ?? c._count?.products ?? 0),
                        0,
                      ) ??
                      0;
                    return (
                      <Link
                        key={cat.id}
                        href={`/categories/${cat.slug}`}
                        className="group flex flex-col border border-gray-200 bg-card text-center transition-colors hover:border-primary"
                      >
                        {cat.image ? (
                          <span className="relative block aspect-square overflow-hidden bg-gray-50">
                            <img
                              src={cat.image}
                              alt={cat.name}
                              loading="lazy"
                              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          </span>
                        ) : (
                          <span className="mx-auto mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-gray-50 text-2xl transition-transform duration-300 group-hover:scale-110">
                            {CATEGORY_ICONS[cat.slug] || '📦'}
                          </span>
                        )}
                        <span className="px-3 pb-4 pt-3">
                          <h3 className="w-full truncate font-heading text-sm font-semibold text-gray-900 transition-colors group-hover:text-primary">
                            {cat.name}
                          </h3>
                          {productCount > 0 && (
                            <span className="mt-1 block text-xs text-gray-500">
                              {`${productCount} ${productCount === 1 ? 'product' : 'products'}`}
                            </span>
                          )}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        );
      case 'featured':
        return (
          <>
            {/* ─── Featured Products ───────────────────────────────────────── */}
            <section className="site-container px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
              <ShopSectionHeading
                title={sectionHeading(section)}
                action={
                  <Link
                    href="/products?isFeatured=true"
                    className="text-sm font-medium text-gray-700 transition-colors hover:text-primary"
                  >
                    View All
                  </Link>
                }
              />

              <ProductGrid>
                {loading ? renderProductSkeleton() : featuredProducts.map(renderProductCard)}
              </ProductGrid>

              {!loading && featuredProducts.length === 0 && (
                <EmptyState bare icon={Zap} title="No featured products available." />
              )}
            </section>
          </>
        );
      case 'new_arrivals':
        return (
          <>
            {/* ─── New Arrivals ────────────────────────────────────────────── */}
            <section className="site-container px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
              <ShopSectionHeading
                title={sectionHeading(section)}
                action={
                  <Link
                    href="/products?sortBy=createdAt&sortOrder=desc"
                    className="text-sm font-medium text-gray-700 transition-colors hover:text-primary"
                  >
                    View All
                  </Link>
                }
              />

              <ProductGrid>
                {loading ? renderProductSkeleton() : newArrivals.map(renderProductCard)}
              </ProductGrid>
            </section>
          </>
        );
      case 'client_reviews':
        return <ClientReviewsSection heading={sectionHeading(section)} reviews={clientReviews} />;
      default:
        return null;
    }
  };

  const visibleSections = sections.filter((x) => x.visible);

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* The page's one H1; slide titles are H2s. */}
      <h1 className="sr-only">{tagline ? `${siteName} — ${tagline}` : siteName}</h1>
      {/* Sections in the admin's order; hidden ones are skipped. */}
      {visibleSections.map((section, i) => (
        <Fragment key={section.type}>
          {renderSection(section, visibleSections[i - 1]?.type === 'hero' || i === 0)}
        </Fragment>
      ))}
    </div>
  );
}
