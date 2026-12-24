'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { clearTokens } from './auth/tokens';

const AUTH_PAGES = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/action',
];

/**
 * A `redirect` value that is safe to send the shopper to after signing in:
 * a path on this site (never another site, never an auth page). Anything
 * else falls back to the home page.
 */
export function safeRedirect(value: string | null | undefined): string {
  // Control characters (tab, newline...) are dropped by browsers when they
  // read a URL, so "/\t/evil.com" would become "//evil.com"; backslashes
  // act like slashes. Refuse both, then let the URL parser decide and only
  // keep a result that stays on this site.
  // eslint-disable-next-line no-control-regex
  if (!value || !value.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(value)) {
    return '/';
  }
  const base = 'https://this-site.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return '/';
  }
  if (url.origin !== base) {
    return '/';
  }
  const path = url.pathname;
  // "/../..//evil.com" normalises to "//evil.com": another site again.
  if (path.startsWith('//')) {
    return '/';
  }
  if (AUTH_PAGES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return '/';
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * After the visitor changed their own password: the server has ended every
 * login, so forget this one and open the login page, which says why. A full
 * page load, so nothing of the old login stays in memory.
 */
export function signInAgainAfterPasswordChange(redirect = '/'): void {
  clearTokens();
  const target = safeRedirect(redirect);
  window.location.replace(
    `/login?passwordChanged=1${target === '/' ? '' : `&redirect=${encodeURIComponent(target)}`}`,
  );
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
