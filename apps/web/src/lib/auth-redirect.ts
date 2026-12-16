'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const AUTH_PAGES = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];

/**
 * A `redirect` value that is safe to send the shopper to after signing in:
 * a path on this site (never another site, never an auth page). Anything
 * else falls back to the home page.
 */
export function safeRedirect(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/';
  }
  const path = value.split(/[?#]/)[0] ?? '/';
  if (AUTH_PAGES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return '/';
  }
  return value;
}

/** `/login` or `/register` with `?redirect=` set, unless it would be `/`. */
export function authHref(page: '/login' | '/register', redirect: string): string {
  const target = safeRedirect(redirect);
  return target === '/' ? page : `${page}?redirect=${encodeURIComponent(target)}`;
}

/**
 * Link to the sign-in / sign-up page that brings the shopper back to the
 * page they are on (path and query). On the auth pages themselves it keeps
 * the `redirect` they already carry.
 */
export function useAuthHref(page: '/login' | '/register'): string {
  const pathname = usePathname() || '/';
  const [href, setHref] = useState(() => authHref(page, pathname));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const onAuthPage = AUTH_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    const target = onAuthPage
      ? (params.get('redirect') ?? '/')
      : `${pathname}${window.location.search}`;
    setHref(authHref(page, target));
    // No dependency list: re-read the URL after every render (e.g. when a
    // menu opens), so query-only changes are picked up too. Setting the
    // same string again does not re-render.
  });

  return href;
}
