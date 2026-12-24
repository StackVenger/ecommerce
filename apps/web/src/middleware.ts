import { NextResponse, type NextRequest } from 'next/server';

import { apiBaseUrl } from '@/lib/server-api';

// ──────────────────────────────────────────────────────────
// Route configuration
// ──────────────────────────────────────────────────────────

/**
 * Routes that are always accessible without authentication.
 * Includes static assets, API routes, and public pages.
 */
const PUBLIC_ROUTES = [
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/action',
  '/products',
  '/categories',
  '/search',
  '/about',
  '/contact',
  '/terms',
  '/privacy',
];

/**
 * Auth pages — authenticated users should be redirected away from these
 * to prevent confusion (e.g., showing the login form to someone already
 * logged in).
 */
const AUTH_ROUTES = ['/login', '/register', '/forgot-password', '/reset-password'];

/**
 * Routes that require authentication. Everything not in PUBLIC_ROUTES
 * is considered protected, but these prefixes are explicitly protected
 * to make intent clear.
 */
const PROTECTED_PREFIXES = ['/account'];

/**
 * Paths under protected prefixes that guests are allowed to access
 * (e.g. checkout flow and guest order tracking).
 */
const GUEST_ALLOWED_PATHS = ['/checkout', '/orders/track'];

/** Cookie names used to store the tokens (must match tokens.ts). */
const AUTH_COOKIE_NAME = 'ecom_access_token';
const REFRESH_COOKIE_NAME = 'ecom_refresh_token';

/** Roles that may open the admin panel. */
const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

/**
 * The role inside a JWT, read without verifying it. Only used to decide
 * whether to show the admin panel or a 404; every admin API call is still
 * checked by the server.
 */
function roleFromToken(token: string | undefined): string | null {
  if (!token) {
    return null;
  }
  try {
    const part = token.split('.')[1];
    if (!part) {
      return null;
    }
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

/** Where to send unauthenticated users. */
const LOGIN_PATH = '/login';

/** Where to send authenticated users who visit auth-only pages. */
const DEFAULT_AUTHENTICATED_REDIRECT = '/';

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

function isPublicRoute(pathname: string): boolean {
  // Exact match
  if (PUBLIC_ROUTES.includes(pathname)) {
    return true;
  }

  // Allow sub-paths of public routes like /products/[slug]
  return PUBLIC_ROUTES.some((route) => route !== '/' && pathname.startsWith(`${route}/`));
}

function isAuthRoute(pathname: string): boolean {
  return AUTH_ROUTES.includes(pathname);
}

function isProtectedRoute(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isGuestAllowed(pathname: string): boolean {
  return GUEST_ALLOWED_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

// ──────────────────────────────────────────────────────────
// Old product links
// ──────────────────────────────────────────────────────────

/** /products/<slug> (one segment, optional trailing slash). */
const PRODUCT_PATH = /^\/products\/([^/]+)\/?$/;

/** How long the old → new slug list is reused before it is loaded again. */
const SLUG_ALIASES_TTL_MS = 60_000;

let slugAliasCache: { at: number; map: Map<string, string> } | null = null;
let slugAliasLoad: Promise<Map<string, string>> | null = null;

/**
 * Old product slug → current slug (products renamed, or links from before
 * "-price-in-bangladesh"). Redirecting here rather than in the product page
 * matters: a redirect from a cached page is replayed without its Location
 * header, which left old links on a blank "redirect" page.
 */
function slugAliases(): Promise<Map<string, string>> {
  if (slugAliasCache && Date.now() - slugAliasCache.at < SLUG_ALIASES_TTL_MS) {
    return Promise.resolve(slugAliasCache.map);
  }
  slugAliasLoad ??= (async () => {
    let map = slugAliasCache?.map ?? new Map<string, string>();
    try {
      const res = await fetch(`${apiBaseUrl()}/products/slug-aliases`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (res.ok) {
        const body = (await res.json()) as { success?: boolean; data?: unknown };
        const data = body && typeof body === 'object' && 'success' in body ? body.data : body;
        if (data && typeof data === 'object') {
          map = new Map(
            Object.entries(data as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '',
            ),
          );
        }
      }
    } catch {
      // keep the list we had; try again after the TTL
    }
    slugAliasCache = { at: Date.now(), map };
    return map;
  })().finally(() => {
    slugAliasLoad = null;
  });
  return slugAliasLoad;
}

/** Where an old product link now lives, or null. */
async function productRedirect(request: NextRequest): Promise<NextResponse | null> {
  const match = PRODUCT_PATH.exec(request.nextUrl.pathname);
  if (!match?.[1]) {
    return null;
  }
  let slug: string;
  try {
    slug = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const target = (await slugAliases()).get(slug);
  if (!target || target === slug) {
    return null;
  }
  const url = request.nextUrl.clone();
  url.pathname = `/products/${encodeURIComponent(target)}`;
  return NextResponse.redirect(url, 308);
}

// ──────────────────────────────────────────────────────────
// Middleware
// ──────────────────────────────────────────────────────────

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── Old product links → the product's current address ──
  const moved = await productRedirect(request);
  if (moved) {
    return moved;
  }
  const accessToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const isAuthenticated = Boolean(accessToken);
  // The access cookie lasts 15 minutes; with the refresh cookie the page can
  // renew it, so coming back later is not the same as being signed out.
  const canSignIn = isAuthenticated || request.cookies.has(REFRESH_COOKIE_NAME);

  // ── Admin panel: anyone who is not signed in as staff gets the normal
  // 404 page, so visitors and customers cannot tell it exists. ──
  if (isAdminPath(pathname)) {
    const role =
      roleFromToken(accessToken) ?? roleFromToken(request.cookies.get(REFRESH_COOKIE_NAME)?.value);
    if (!role || !STAFF_ROLES.has(role)) {
      return NextResponse.rewrite(new URL('/404', request.url), { status: 404 });
    }
    return NextResponse.next();
  }

  // ── Authenticated user visiting auth pages → redirect away ──
  if (isAuthenticated && isAuthRoute(pathname)) {
    const redirectTo = request.nextUrl.searchParams.get('redirect');
    const destination = redirectTo ?? DEFAULT_AUTHENTICATED_REDIRECT;

    const url = request.nextUrl.clone();
    url.pathname = destination;
    url.searchParams.delete('redirect');

    return NextResponse.redirect(url);
  }

  // ── Unauthenticated user visiting protected routes → login ──
  if (!canSignIn && isProtectedRoute(pathname) && !isGuestAllowed(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = LOGIN_PATH;
    url.searchParams.set('redirect', pathname);

    return NextResponse.redirect(url);
  }

  // ── Public route or authenticated + non-auth route → pass through ──
  if (isPublicRoute(pathname) || isAuthenticated) {
    return NextResponse.next();
  }

  // ── Catch-all: unauthenticated users hitting unknown routes ──
  // For routes not explicitly public or protected, allow access
  // (e.g., static pages added later). If you prefer "deny by default",
  // swap this to a redirect.
  return NextResponse.next();
}

// ──────────────────────────────────────────────────────────
// Matcher — skip middleware for static files and internal routes
// ──────────────────────────────────────────────────────────

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image  (image optimization)
     * - favicon.ico  (browser favicon)
     * - public files (assets in /public)
     * - api routes   (handled by Next.js API routes)
     */
    '/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$|api/).*)',
  ],
};
