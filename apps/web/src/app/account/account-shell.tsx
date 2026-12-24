'use client';

import { LayoutDashboard, Package, MapPin, Heart, User, Lock, LogOut } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { Breadcrumbs, type BreadcrumbItem } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';

const LINKS = [
  { label: 'Dashboard', href: '/account/dashboard', icon: LayoutDashboard },
  { label: 'My Orders', href: '/account/orders', icon: Package },
  { label: 'Addresses', href: '/account/addresses', icon: MapPin },
  { label: 'Wishlist', href: '/account/wishlist', icon: Heart },
  { label: 'Profile', href: '/account/profile', icon: User },
  { label: 'Change Password', href: '/account/change-password', icon: Lock },
];

export function AccountShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();

  // Customers who only use Google have no password to change yet.
  const sidebarLinks = LINKS.map((link) =>
    link.href === '/account/change-password' && user?.hasPassword === false
      ? { ...link, label: 'Set Password' }
      : link,
  );
  const isActive = (href: string) => pathname === href;

  // Block unverified users from the account area. Middleware handles "not logged
  // in"; here we add the "logged in but email not verified" case.
  useEffect(() => {
    if (!isLoading && user && !user.emailVerified) {
      router.replace('/verify-email');
    }
  }, [isLoading, user, router]);

  if (user && !user.emailVerified) {
    return null;
  }

  const initial = (user?.fullName || user?.email || 'U').charAt(0).toUpperCase();

  // "Home › My Account › Section" — the section is the nav entry that owns
  // the current path (nested routes such as an order detail included).
  const section = sidebarLinks.find(
    (link) => pathname === link.href || pathname?.startsWith(`${link.href}/`),
  );
  const crumbs: BreadcrumbItem[] = [{ label: 'Home', href: '/' }];
  if (!section || section.href === '/account/dashboard') {
    crumbs.push({ label: 'My Account' });
  } else if (pathname === section.href) {
    crumbs.push({ label: 'My Account', href: '/account/dashboard' }, { label: section.label });
  } else {
    crumbs.push(
      { label: 'My Account', href: '/account/dashboard' },
      { label: section.label, href: section.href },
      { label: decodeURIComponent(pathname.split('/').pop() ?? '') },
    );
  }

  return (
    <div className="flex-1">
      <Breadcrumbs items={crumbs} />

      <div className="site-container px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
          {/* Mobile / tablet: every section visible at once as tiles (a
              sideways-scrolling row hid Profile and Change Password). */}
          <nav className="lg:hidden" aria-label="Account navigation">
            {user && (
              <p className="mb-3 truncate text-sm text-gray-600">
                Signed in as{' '}
                <span className="font-semibold text-gray-900">{user.fullName || user.email}</span>
              </p>
            )}
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {sidebarLinks.map((link) => {
                const Icon = link.icon;
                const active = isActive(link.href);
                return (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-full min-h-[4.5rem] flex-col items-center justify-center gap-1.5 border px-1 py-2.5 text-center text-xs font-medium leading-tight transition-colors',
                        active
                          ? 'border-primary bg-brand-50/40 text-primary'
                          : 'border-gray-200 bg-card text-gray-700 hover:border-primary hover:text-primary',
                      )}
                    >
                      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                      {link.label}
                    </Link>
                  </li>
                );
              })}
              <li>
                <button
                  type="button"
                  onClick={() => logout()}
                  className="flex h-full min-h-[4.5rem] w-full flex-col items-center justify-center gap-1.5 border border-gray-200 bg-card px-1 py-2.5 text-center text-xs font-medium leading-tight text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
                >
                  <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                  Sign Out
                </button>
              </li>
            </ul>
          </nav>

          {/* Desktop Sidebar */}
          <aside className="hidden w-64 flex-shrink-0 lg:block">
            <div className="sticky top-28 border border-gray-200 bg-card">
              {/* User Info */}
              <div className="flex items-center gap-3 border-b border-gray-200 bg-gray-50 p-5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary font-heading text-base font-semibold text-white">
                  {user?.avatar ? (
                    <img
                      src={user.avatar}
                      alt={user.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    initial
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-gray-500">Welcome back,</p>
                  <p className="truncate font-heading text-[15px] font-semibold text-gray-900">
                    {user?.fullName || 'User'}
                  </p>
                  <p className="truncate text-xs text-gray-500">{user?.email || ''}</p>
                </div>
              </div>

              {/* Navigation Links */}
              <nav aria-label="Account navigation">
                <ul className="divide-y divide-gray-200">
                  {sidebarLinks.map((link) => {
                    const Icon = link.icon;
                    const active = isActive(link.href);

                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'relative flex h-12 items-center gap-3 px-5 text-sm transition-colors',
                            active
                              ? 'font-medium text-primary before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary'
                              : 'text-gray-700 hover:text-primary',
                          )}
                        >
                          <Icon className="h-4 w-4" strokeWidth={1.75} />
                          {link.label}
                        </Link>
                      </li>
                    );
                  })}
                  <li>
                    <button
                      onClick={() => logout()}
                      className="flex h-12 w-full items-center gap-3 px-5 text-sm text-rose-600 transition-colors hover:bg-rose-50"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.75} />
                      Sign Out
                    </button>
                  </li>
                </ul>
              </nav>
            </div>
          </aside>

          {/* Main Content */}
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </div>
  );
}
