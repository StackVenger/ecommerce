'use client';

import {
  ChevronDown,
  LayoutDashboard,
  Search,
  User,
  X,
  Home,
  LayoutGrid,
  ShoppingBag,
  Percent,
  BadgeCheck,
  Sparkles,
  Truck,
  Compass,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { CartIcon } from '@/components/cart/cart-icon';
import { type SocialSettings } from '@/components/layout/social-links';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { UserPhoto } from '@/components/ui/user-avatar';
import { useAuth } from '@/hooks/use-auth';
import { useAuthHref } from '@/lib/auth-redirect';
import { cn } from '@/lib/utils';

// ──────────────────────────────────────────────────────────
// Search Bar
// ──────────────────────────────────────────────────────────

/**
 * Header search. `variant="onBrand"` is the translucent field that sits on
 * the coral header bar; `default` is the plain bordered field used inside
 * the mobile menu.
 */
function SearchBar({ variant = 'default' }: { variant?: 'default' | 'onBrand' }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const onBrand = variant === 'onBrand';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="relative w-full" role="search">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search our store"
        className={cn(
          'h-10 w-full rounded-lg pl-4 pr-11 text-sm outline-none transition-colors',
          onBrand
            ? 'border border-white/10 bg-white/20 text-white placeholder:text-white/80 focus:bg-white/30'
            : 'border border-gray-300 bg-card text-gray-900 placeholder:text-gray-400 focus:border-primary',
        )}
        aria-label="Search products"
      />
      <button
        type="submit"
        aria-label="Submit search"
        className={cn(
          'absolute right-0 top-0 flex h-10 w-10 items-center justify-center transition-opacity hover:opacity-80',
          onBrand ? 'text-white' : 'text-gray-500',
        )}
      >
        <Search className="h-[18px] w-[18px]" strokeWidth={2} />
      </button>
    </form>
  );
}

// ──────────────────────────────────────────────────────────
// Account links
// ──────────────────────────────────────────────────────────

const ACCOUNT_LINKS = [
  { href: '/account', label: 'My Account' },
  { href: '/account/orders', label: 'My Orders' },
  { href: '/account/wishlist', label: 'Wishlist' },
];

/**
 * "Admin" button for store staff (ADMIN / SUPER_ADMIN), opening the admin
 * panel. Customers and visitors never see it; /admin itself is also guarded.
 */
function AdminButton() {
  const { user, isAuthenticated } = useAuth();
  const role = (user as { role?: string } | null)?.role;
  if (!isAuthenticated || (role !== 'ADMIN' && role !== 'SUPER_ADMIN')) {
    return null;
  }
  return (
    <Link
      href="/admin"
      className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15"
      aria-label="Open admin panel"
    >
      <LayoutDashboard className="h-5 w-5" strokeWidth={1.75} />
      <span className="hidden sm:inline">Admin</span>
    </Link>
  );
}

/**
 * Profile button for the coral bar on large screens, like the phone's
 * Profile tab: the profile icon (plus the first name when signed in) opening
 * a menu — Sign In / Sign Up when signed out; My Account, My Orders,
 * Wishlist and Sign Out when signed in. Opens on hover and on click.
 */
function ProfileMenu() {
  const loginHref = useAuthHref('/login');
  const registerHref = useAuthHref('/register');
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (isLoading) {
    return <span className="h-9 w-9 animate-pulse bg-white/20" />;
  }

  const name = isAuthenticated ? user?.firstName?.trim() : '';
  const item =
    'block px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-50 hover:text-primary';

  return (
    <div className="group relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={isAuthenticated ? `Account menu for ${name || 'you'}` : 'Profile'}
        className={cn(
          'inline-flex h-9 items-center justify-center gap-2 rounded-lg text-white transition-colors hover:bg-white/15',
          name ? 'px-2.5' : 'w-9',
        )}
      >
        <span
          className={cn(
            'flex items-center justify-center overflow-hidden rounded-full border-[1.5px] border-current',
            user?.avatar ? 'h-7 w-7' : 'h-5 w-5',
          )}
        >
          <UserPhoto src={user?.avatar}>
            <User className="h-3.5 w-3.5" strokeWidth={2} />
          </UserPhoto>
        </span>
        {name && <span className="max-w-[8rem] truncate text-sm">{name}</span>}
        {name && <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />}
      </button>

      <div
        className={cn(
          'absolute right-0 top-full z-50 w-52 pt-1.5 transition-all duration-200',
          open
            ? 'visible translate-y-0 opacity-100'
            : 'invisible translate-y-1 opacity-0 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100',
        )}
      >
        <div role="menu" className="border border-gray-200 bg-card py-2 shadow-bento-hover">
          {isAuthenticated ? (
            <>
              <p className="px-4 pb-2 pt-1 text-xs text-gray-500">
                Signed in as{' '}
                <span className="font-semibold text-gray-900">
                  {[user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email}
                </span>
              </p>
              <hr className="mb-1.5 border-gray-200" />
              {ACCOUNT_LINKS.map((l) => (
                <Link key={l.href} href={l.href} role="menuitem" className={item}>
                  {l.label}
                </Link>
              ))}
              <hr className="my-1.5 border-gray-200" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void logout();
                }}
                className="block w-full px-4 py-2 text-left text-sm text-rose-600 transition-colors hover:bg-rose-50"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link href={loginHref} role="menuitem" className={item}>
                Sign In
              </Link>
              <Link href={registerHref} role="menuitem" className={item}>
                Sign Up
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Navigation Links
// ──────────────────────────────────────────────────────────

/** Default nav when no HEADER menu exists in the DB (first-boot / empty seed). */
const DEFAULT_NAV_LINKS: ReadonlyArray<{ href: string; label: string }> = [
  { href: '/', label: 'Home' },
  { href: '/categories', label: 'Categories' },
  { href: '/products', label: 'Products' },
  { href: '/deals', label: 'Deals' },
];

/**
 * Flatten the MenuItem tree into a single list of top-level links for the
 * header row. Submenus would render as dropdowns — not wired yet — so
 * second-level items are dropped for now.
 */
interface HeaderMenuItem {
  id: string;
  label: string;
  url: string;
}

function flattenMenu(menu: unknown): HeaderMenuItem[] {
  if (!menu || typeof menu !== 'object') {
    return [];
  }
  const m = menu as {
    items?: Array<{ id: string; label: string; url: string; isVisible?: boolean }>;
  };
  if (!Array.isArray(m.items)) {
    return [];
  }
  return m.items
    .filter((it) => it && it.label && it.url && it.isVisible !== false)
    .map((it) => ({ id: it.id, label: it.label, url: it.url }));
}

// ──────────────────────────────────────────────────────────
// Header Component
// ──────────────────────────────────────────────────────────

interface HeaderProps {
  /** Site name rendered next to / in place of the logo. */
  siteName?: string;
  /** Admin-uploaded logo URL; falls back to the default bag mark when empty. */
  logoUrl?: string;
  /**
   * HEADER NavigationMenu fetched server-side. `null` when the admin
   * hasn't configured one yet — we fall back to a conservative default
   * so the site still has a navbar on a fresh install.
   */
  menu?: unknown;
  /** Admin social links. No longer shown in the header (they are in the footer); kept so callers needn't change. */
  social?: SocialSettings;
}

/** Icon for a menu link, by where it goes. */
function iconForUrl(url: string): LucideIcon {
  const path = url.split('?')[0] ?? url;
  if (path === '/') {
    return Home;
  }
  if (path.startsWith('/categor')) {
    return LayoutGrid;
  }
  if (path.startsWith('/products') || path.startsWith('/shop')) {
    return ShoppingBag;
  }
  if (path.startsWith('/deals') || path.startsWith('/sale')) {
    return Percent;
  }
  if (path.startsWith('/brands')) {
    return BadgeCheck;
  }
  if (path.startsWith('/collections')) {
    return Sparkles;
  }
  if (path.startsWith('/orders/track')) {
    return Truck;
  }
  return Compass;
}

/**
 * Bottom navigation for phones and tablets, like a mobile app: the first
 * four menu links as tabs, then one more tab that depends on the visitor:
 *  - signed out: a "Profile" tab, opening Sign In / Sign Up;
 *  - signed in: a profile tab with the customer's first name, opening
 *    My Account, My Orders, Wishlist and Sign Out.
 * Menu links beyond the first four (if the admin adds more) are listed at
 * the top of that sheet so they stay reachable.
 */
function MobileTabBar({
  items,
  isActive,
  moreOpen,
  onToggleMore,
  onCloseMore,
}: {
  items: { id: string; label: string; url: string }[];
  isActive: (url: string) => boolean;
  moreOpen: boolean;
  onToggleMore: () => void;
  onCloseMore: () => void;
}) {
  const loginHref = useAuthHref('/login');
  const registerHref = useAuthHref('/register');
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const pathname = usePathname();
  const signedIn = !isLoading && isAuthenticated;
  const tabs = items.slice(0, 4);
  const extra = items.slice(4);
  const tabClass = (active: boolean) =>
    cn(
      'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[11px] font-medium leading-none transition-colors',
      active ? 'text-primary' : 'text-gray-500 hover:text-gray-900',
    );
  const sheetLink = 'block py-3 font-heading text-sm font-semibold';
  const profileName = user?.firstName?.trim() || 'Profile';
  const onAccountPage = Boolean(pathname?.startsWith('/account'));
  const lastActive = moreOpen || (signedIn && onAccountPage);

  return (
    <>
      {moreOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/30 lg:hidden"
            onClick={onCloseMore}
            aria-hidden
          />
          <div
            role="dialog"
            aria-label={signedIn ? 'Account' : 'Profile'}
            className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 max-h-[70dvh] overflow-y-auto border-t border-gray-200 bg-card shadow-[0_-8px_24px_rgba(0,0,0,0.12)] lg:hidden"
          >
            <div className="sticky top-0 z-10 flex justify-end bg-card px-2 pt-2">
              <button
                type="button"
                onClick={onCloseMore}
                aria-label="Close menu"
                className="flex h-9 w-9 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
              >
                <X className="h-5 w-5" strokeWidth={2} />
              </button>
            </div>
            <div className="site-container space-y-4 px-4 pb-5 pt-0 sm:px-6">
              {extra.length > 0 && (
                <nav className="flex flex-col divide-y divide-gray-200" aria-label="More pages">
                  {extra.map((link) => (
                    <Link
                      key={link.id}
                      href={link.url}
                      onClick={onCloseMore}
                      className={cn(
                        sheetLink,
                        isActive(link.url) ? 'text-primary' : 'text-gray-900 hover:text-primary',
                      )}
                    >
                      {link.label}
                    </Link>
                  ))}
                </nav>
              )}

              {signedIn ? (
                <div className={cn(extra.length > 0 && 'border-t border-gray-200 pt-2')}>
                  <p className="pb-2 text-xs text-gray-500">
                    Signed in as{' '}
                    <span className="font-semibold text-gray-900">
                      {[user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email}
                    </span>
                  </p>
                  <nav className="flex flex-col divide-y divide-gray-200" aria-label="Account">
                    {ACCOUNT_LINKS.map((l) => (
                      <Link
                        key={l.href}
                        href={l.href}
                        onClick={onCloseMore}
                        className={cn(
                          sheetLink,
                          pathname === l.href ? 'text-primary' : 'text-gray-900 hover:text-primary',
                        )}
                      >
                        {l.label}
                      </Link>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMore();
                        void logout();
                      }}
                      className={cn(sheetLink, 'w-full text-left text-rose-600')}
                    >
                      Sign Out
                    </button>
                  </nav>
                </div>
              ) : (
                <div
                  className={cn(
                    'grid grid-cols-2 gap-2',
                    extra.length > 0 && 'border-t border-gray-200 pt-4',
                  )}
                >
                  <Link href={loginHref} className="btn btn-secondary" onClick={onCloseMore}>
                    Sign In
                  </Link>
                  <Link href={registerHref} className="btn btn-primary" onClick={onCloseMore}>
                    Sign Up
                  </Link>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.06)] lg:hidden"
      >
        <div className="mx-auto flex h-14 max-w-xl items-stretch">
          {tabs.map((link) => {
            const Icon = iconForUrl(link.url);
            const active = isActive(link.url) && !moreOpen;
            return (
              <Link
                key={link.id}
                href={link.url}
                aria-current={active ? 'page' : undefined}
                className={tabClass(active)}
                onClick={onCloseMore}
              >
                <Icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.25 : 1.75} />
                <span className="max-w-full truncate px-1">{link.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={onToggleMore}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            aria-label={
              signedIn
                ? moreOpen
                  ? 'Close account menu'
                  : `Account menu for ${profileName}`
                : moreOpen
                  ? 'Close profile menu'
                  : 'Profile'
            }
            className={tabClass(lastActive)}
          >
            <span
              className={cn(
                'flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full border',
                lastActive ? 'border-primary' : 'border-current',
              )}
            >
              <UserPhoto src={signedIn ? user?.avatar : null}>
                <User className="h-3.5 w-3.5" strokeWidth={2} />
              </UserPhoto>
            </span>
            <span className="max-w-full truncate px-1">{signedIn ? profileName : 'Profile'}</span>
          </button>
        </div>
      </nav>
    </>
  );
}

/**
 * Main site header:
 *  1. Coral bar — logo, search with Track Order beside it, theme toggle,
 *     admin, cart and (large screens) the account menu.
 *  2. White navigation row (large screens) / search and Track Order (phones).
 * Phones and tablets also get the bottom tab bar.
 *
 * `siteName`, `logoUrl` and `menu` come from the server-side
 * site config so the storefront reflects admin-edited branding.
 */
export function Header({ siteName = 'Store', logoUrl, menu }: HeaderProps = {}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Fall back to the brand mark when the admin logo fails to load (e.g. a
  // deleted CDN asset) instead of showing a broken-image glyph.
  const [logoFailed, setLogoFailed] = useState(false);
  const showLogo = Boolean(logoUrl) && !logoFailed;
  const logoRef = useRef<HTMLImageElement>(null);

  // The SSR'd <img> can fail before hydration attaches onError; catch that case too.
  useEffect(() => {
    const img = logoRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      setLogoFailed(true);
    }
  }, []);
  const pathname = usePathname();
  const isActiveLink = (url: string) =>
    url === '/' ? pathname === '/' : Boolean(pathname?.startsWith(url));

  // Close the mobile panel on navigation.
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const navItems = (() => {
    const fromMenu = flattenMenu(menu);
    return fromMenu.length > 0
      ? fromMenu
      : DEFAULT_NAV_LINKS.map((l) => ({ id: l.href, label: l.label, url: l.href }));
  })();

  return (
    <header className="sticky top-0 z-30 w-full shadow-[0_2px_8px_rgba(0,0,0,0.06)]">
      {/* ─── Coral brand block ─────────────────────────────── */}
      <div className="bg-primary text-white">
        {/* Brand bar */}
        <div className="site-container px-4 sm:px-6 lg:px-8">
          <div className="flex h-12 items-center justify-between gap-4 md:h-14 lg:gap-10">
            <Link
              href="/"
              className="flex min-w-0 shrink-0 items-center gap-2.5 font-heading text-lg font-semibold text-white"
              aria-label={siteName}
            >
              {showLogo ? (
                <span className="flex h-10 items-center bg-white px-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoUrl}
                    alt={siteName}
                    ref={logoRef}
                    onError={() => setLogoFailed(true)}
                    className="h-8 w-auto max-w-[140px] object-contain sm:max-w-[170px]"
                  />
                </span>
              ) : (
                <span className="flex items-center justify-center">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <path d="M16 10a4 4 0 01-8 0" />
                  </svg>
                </span>
              )}
              {!showLogo && <span className="truncate">{siteName}</span>}
            </Link>

            {/* Search with Track Order beside it, like the phone layout */}
            <div className="hidden max-w-[28rem] flex-1 items-center gap-4 md:flex lg:max-w-xl">
              <div className="min-w-0 flex-1">
                <SearchBar variant="onBrand" />
              </div>
              <Link
                href="/orders/track"
                className="flex shrink-0 items-center gap-1.5 text-sm text-white/90 transition-colors hover:text-white"
              >
                <Truck className="h-4 w-4" strokeWidth={1.75} />
                Track Order
              </Link>
            </div>

            <div className="flex items-center gap-0.5">
              <AdminButton />
              <ThemeToggle className="h-9 w-9 border-0 bg-transparent text-white shadow-none hover:bg-white/15" />
              <CartIcon />
              {/* Large screens: account menu or Sign In / Create Account
                  (phones and tablets have it in the bottom tab bar) */}
              <div className="hidden lg:block">
                <ProfileMenu />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Navigation row ────────────────────────────────── */}
      <div className="border-b border-gray-200 bg-card">
        <div className="site-container px-4 sm:px-6 lg:px-8">
          {/* Desktop */}
          <nav className="hidden h-10 items-center gap-10 lg:flex" aria-label="Main navigation">
            {navItems.map((link) => (
              <Link
                key={link.id}
                href={link.url}
                aria-current={isActiveLink(link.url) ? 'page' : undefined}
                className={cn(
                  'relative flex h-full items-center font-heading text-sm font-semibold transition-colors',
                  isActiveLink(link.url) ? 'text-primary' : 'text-gray-900 hover:text-primary',
                )}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Phones: search and Track Order (menu and account are in the bottom tab bar) */}
          <div className="flex h-12 items-center gap-3 md:hidden">
            <div className="min-w-0 flex-1">
              <SearchBar />
            </div>
            <Link
              href="/orders/track"
              className={cn(
                'flex shrink-0 items-center gap-1.5 py-2 text-[13px] transition-colors',
                isActiveLink('/orders/track') ? 'text-primary' : 'text-gray-600 hover:text-primary',
              )}
            >
              <Truck className="h-4 w-4" strokeWidth={1.75} />
              Track Order
            </Link>
          </div>
        </div>
      </div>

      {/* ─── Phones & tablets: app-style bottom tab bar ─────── */}
      <MobileTabBar
        items={navItems}
        isActive={isActiveLink}
        moreOpen={mobileMenuOpen}
        onToggleMore={() => setMobileMenuOpen((v) => !v)}
        onCloseMore={() => setMobileMenuOpen(false)}
      />
    </header>
  );
}
