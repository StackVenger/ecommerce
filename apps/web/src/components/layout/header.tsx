'use client';

import {
  BadgeCheck,
  ChevronDown,
  Compass,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Percent,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { CartIcon } from '@/components/cart/cart-icon';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { UserPhoto } from '@/components/ui/user-avatar';
import { useAuth } from '@/hooks/use-auth';
import { useAuthHref } from '@/lib/auth-redirect';
import { cn } from '@/lib/utils';

// ──────────────────────────────────────────────────────────
// Search Bar
// ──────────────────────────────────────────────────────────

function SearchBar() {
  const router = useRouter();
  const [query, setQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="relative w-full max-w-md">
      <div className="group/search relative">
        {/* Search icon */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 transition-colors group-focus-within/search:text-gray-900"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search products..."
          className="w-full rounded-2xl border border-foreground/[0.04] bg-card py-2.5 pl-11 pr-4 text-sm font-medium text-gray-900 shadow-sm outline-none transition-all placeholder:text-gray-400 focus:ring-4 focus:ring-primary/10"
          aria-label="Search products"
        />
      </div>
    </form>
  );
}

// ──────────────────────────────────────────────────────────
// Admin button (store staff only)
// ──────────────────────────────────────────────────────────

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
      className="inline-flex h-9 items-center gap-2 rounded-xl px-2.5 text-sm font-black text-gray-800 transition-all hover:bg-card hover:shadow-sm"
      aria-label="Open admin panel"
    >
      <LayoutDashboard className="h-5 w-5" strokeWidth={2.25} />
      <span className="hidden sm:inline">Admin</span>
    </Link>
  );
}

// ──────────────────────────────────────────────────────────
// Auth Links
// ──────────────────────────────────────────────────────────

const ACCOUNT_LINKS = [
  { href: '/account', label: 'My Account' },
  { href: '/account/orders', label: 'My Orders' },
  { href: '/account/wishlist', label: 'Wishlist' },
];

// ──────────────────────────────────────────────────────────
// Profile menu
// ──────────────────────────────────────────────────────────

/**
 * Profile menu for large screens, like the phone's Profile tab: a profile
 * icon (signed out) or the avatar and first name (signed in), opening on
 * hover or click — Sign In / Sign Up when signed out; My Account, My Orders,
 * Wishlist and Sign Out when signed in. Phones and tablets use the bottom
 * tab bar instead.
 */
function AuthLinks() {
  const loginHref = useAuthHref('/login');
  const registerHref = useAuthHref('/register');
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  // Click menu: close on navigation, outside click and Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (isLoading) {
    return <div className="hidden h-9 w-9 animate-pulse rounded-xl bg-gray-200 lg:block" />;
  }

  const item =
    'block rounded-2xl px-3 py-2.5 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-900';

  return (
    <div className="group relative hidden lg:block" ref={ref}>
      {isAuthenticated ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="flex items-center gap-2.5 rounded-2xl p-1 pr-2 text-gray-700 transition-all hover:bg-card hover:text-gray-900 hover:shadow-sm"
          aria-label={`Account menu for ${user?.firstName || 'you'}`}
        >
          <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-ink text-sm font-black text-white">
            <UserPhoto src={user?.avatar}>
              {user?.firstName?.charAt(0)?.toUpperCase() || 'U'}
            </UserPhoto>
          </div>
          <span className="max-w-[8rem] truncate text-sm font-black">{user?.firstName}</span>
          <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label="Profile"
          className="btn-icon h-9 w-9 rounded-xl text-gray-800 hover:bg-card hover:shadow-sm"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-current">
            <User className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
        </button>
      )}

      <div
        className={cn(
          'absolute right-0 top-full z-50 w-56 pt-2 transition-all duration-200',
          open
            ? 'visible translate-y-0 opacity-100'
            : 'invisible translate-y-1 opacity-0 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100',
        )}
      >
        <div
          role="menu"
          className="rounded-3xl border border-foreground/[0.04] bg-card p-2 shadow-bento-hover"
        >
          {isAuthenticated ? (
            <>
              <p className="px-3 pb-2 pt-1.5 text-xs font-medium text-gray-500">
                Signed in as{' '}
                <span className="font-black text-gray-900">
                  {[user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email}
                </span>
              </p>
              {ACCOUNT_LINKS.map((l) => (
                <Link key={l.href} href={l.href} role="menuitem" className={item}>
                  {l.label}
                </Link>
              ))}
              <hr className="mx-2 my-1.5 border-foreground/[0.05]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void logout();
                }}
                className="block w-full rounded-2xl px-3 py-2.5 text-left text-sm font-bold text-rose-600 transition-colors hover:bg-rose-50"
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
 * header row. Submenus would render as dropdowns — not wired yet; the
 * current DOM has no dropdown styling — so second-level items are dropped
 * for now and can be re-added when design lands.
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
      'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[11px] font-bold leading-none transition-colors',
      active ? 'text-primary' : 'text-gray-500 hover:text-gray-900',
    );
  const sheetLink = 'block rounded-2xl px-3 py-3 text-sm font-bold transition-colors';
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
            className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 max-h-[70dvh] overflow-y-auto rounded-t-[2rem] border-t border-foreground/[0.05] bg-card shadow-[0_-8px_24px_rgba(0,0,0,0.12)] lg:hidden"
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
            <div className="mx-auto max-w-7xl space-y-3 px-4 pb-5 pt-0 sm:px-6">
              {extra.length > 0 && (
                <nav className="flex flex-col gap-1" aria-label="More pages">
                  {extra.map((link) => (
                    <Link
                      key={link.id}
                      href={link.url}
                      onClick={onCloseMore}
                      className={cn(
                        sheetLink,
                        isActive(link.url)
                          ? 'bg-gray-50 text-gray-900'
                          : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
                      )}
                    >
                      {link.label}
                    </Link>
                  ))}
                </nav>
              )}

              {signedIn ? (
                <div className={cn(extra.length > 0 && 'border-t border-foreground/[0.05] pt-3')}>
                  <div className="flex items-center gap-3 px-3 pb-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-ink text-sm font-black text-white">
                      <UserPhoto src={user?.avatar}>
                        {profileName.charAt(0).toUpperCase()}
                      </UserPhoto>
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-gray-500">Signed in as</span>
                      <span className="block truncate text-sm font-black text-gray-900">
                        {[user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email}
                      </span>
                    </span>
                  </div>
                  <nav className="flex flex-col gap-1" aria-label="Account">
                    {ACCOUNT_LINKS.map((l) => (
                      <Link
                        key={l.href}
                        href={l.href}
                        onClick={onCloseMore}
                        className={cn(
                          sheetLink,
                          pathname === l.href
                            ? 'bg-gray-50 text-gray-900'
                            : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900',
                        )}
                      >
                        {l.label}
                      </Link>
                    ))}
                    <hr className="mx-3 my-1 border-foreground/[0.05]" />
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMore();
                        void logout();
                      }}
                      className={cn(sheetLink, 'w-full text-left text-rose-600 hover:bg-rose-50')}
                    >
                      Sign Out
                    </button>
                  </nav>
                </div>
              ) : (
                <div
                  className={cn(
                    'grid grid-cols-2 gap-2',
                    extra.length > 0 && 'border-t border-foreground/[0.05] pt-4',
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
        className="fixed inset-x-0 bottom-0 z-40 border-t border-foreground/[0.05] bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.06)] lg:hidden"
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
                <Icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.5 : 2} />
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
                'flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full border-[1.5px]',
                lastActive ? 'border-primary' : 'border-current',
              )}
            >
              <UserPhoto src={signedIn ? user?.avatar : null}>
                <User className="h-3.5 w-3.5" strokeWidth={2.25} />
              </UserPhoto>
            </span>
            <span className="max-w-full truncate px-1">{signedIn ? profileName : 'Profile'}</span>
          </button>
        </div>
      </nav>
    </>
  );
}

// ──────────────────────────────────────────────────────────
// Header Component
// ──────────────────────────────────────────────────────────

interface HeaderProps {
  /** Site name rendered next to / in place of the logo. */
  siteName?: string;
  /** Admin-uploaded logo URL; falls back to the default bag SVG when empty. */
  logoUrl?: string;
  /**
   * HEADER NavigationMenu fetched server-side. `null` when the admin
   * hasn't configured one yet — we fall back to a conservative default
   * so the site still has a navbar on a fresh install.
   */
  menu?: unknown;
}

/**
 * Main site header with navigation, search, cart icon, and auth links.
 *
 * Features:
 * - Sticky header with blur backdrop
 * - Responsive navigation (desktop links + mobile hamburger menu)
 * - Integrated search bar
 * - Cart icon with animated item count badge
 * - Auth links (sign in/up for guests, account dropdown for users)
 *
 * `siteName` and `logoUrl` come from the server-side site config so the
 * storefront reflects admin-edited branding without a rebuild.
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

  // Close the bottom sheet on navigation.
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
    <>
      <header className="header-blur sticky top-0 z-30 w-full">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-14 items-center justify-between gap-3 sm:gap-4">
            {/* Left: Logo (the menu is the bottom tab bar on phones and tablets) */}
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/"
                className="flex items-center gap-3 text-base font-black tracking-tight text-gray-900"
                aria-label={siteName}
              >
                {showLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt={siteName}
                    ref={logoRef}
                    onError={() => setLogoFailed(true)}
                    className="h-9 w-auto max-w-[160px] object-contain sm:max-w-[180px]"
                  />
                ) : (
                  <span className="flex items-center justify-center text-primary">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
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
                {!showLogo && <span className="hidden sm:inline">{siteName}</span>}
              </Link>
            </div>

            {/* Center: Desktop navigation */}
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
              {navItems.map((link) => (
                <Link
                  key={link.id}
                  href={link.url}
                  aria-current={isActiveLink(link.url) ? 'page' : undefined}
                  className={cn(
                    'rounded-[14px] px-4 py-2.5 text-sm font-bold transition-all',
                    isActiveLink(link.url)
                      ? 'bg-card text-gray-900 shadow-sm'
                      : 'text-gray-500 hover:bg-card/60 hover:text-gray-900',
                  )}
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            {/* Center: search with Track Order beside it, like the phone layout */}
            <div className="hidden flex-1 items-center justify-center gap-3 px-4 md:flex">
              <SearchBar />
              <Link
                href="/orders/track"
                aria-label="Track Order"
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-2xl px-2 py-2 text-[13px] font-bold transition-colors',
                  isActiveLink('/orders/track')
                    ? 'text-primary'
                    : 'text-gray-600 hover:text-gray-900',
                )}
              >
                <Truck className="h-4 w-4" strokeWidth={2.25} />
                <span className="lg:hidden xl:inline">Track Order</span>
              </Link>
            </div>

            {/* Right: Cart + Auth */}
            <div className="flex items-center gap-0.5">
              <AdminButton />
              <ThemeToggle className="h-9 w-9 rounded-xl border-0 bg-transparent shadow-none hover:bg-card hover:shadow-sm" />
              <CartIcon />
              <AuthLinks />
            </div>
          </div>
        </div>

        {/* Phones: search and Track Order (menu and account are in the bottom tab bar) */}
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 pb-3 sm:px-6 md:hidden">
          <div className="min-w-0 flex-1">
            <SearchBar />
          </div>
          <Link
            href="/orders/track"
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-2xl px-2 py-2 text-[13px] font-bold transition-colors',
              isActiveLink('/orders/track') ? 'text-primary' : 'text-gray-600 hover:text-gray-900',
            )}
          >
            <Truck className="h-4 w-4" strokeWidth={2.25} />
            Track Order
          </Link>
        </div>
      </header>

      {/* Phones & tablets: app-style bottom tab bar. Outside the header: its
          backdrop blur would otherwise pin fixed children to the header. */}
      <MobileTabBar
        items={navItems}
        isActive={isActiveLink}
        moreOpen={mobileMenuOpen}
        onToggleMore={() => setMobileMenuOpen((v) => !v)}
        onCloseMore={() => setMobileMenuOpen(false)}
      />
    </>
  );
}
