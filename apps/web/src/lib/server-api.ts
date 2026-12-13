/** API base for server-to-server calls (inside Docker: http://api:4000). */
export function apiBaseUrl(): string {
  const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
  const trimmed = base.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
}

/**
 * GET a public API resource while rendering on the server. Cached for
 * `revalidate` seconds and tagged so the admin's revalidate webhook can
 * refresh it. Resolves to null on 404 or any failure, so pages can call
 * notFound() or fall back to client loading.
 */
export async function serverGet<T>(
  path: string,
  { tags = [], revalidate = 300 }: { tags?: string[]; revalidate?: number } = {},
): Promise<T | null> {
  try {
    const res = await fetch(`${apiBaseUrl()}${path}`, {
      headers: { accept: 'application/json' },
      next: { tags, revalidate },
    });
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as unknown;
    if (body && typeof body === 'object' && 'data' in body && Object.keys(body).length <= 4) {
      return (body as { data: T }).data;
    }
    return body as T;
  } catch {
    return null;
  }
}

/** Like serverGet, but returns the whole response body (e.g. to read `meta`). */
export async function serverGetRaw<T>(
  path: string,
  { tags = [], revalidate = 300 }: { tags?: string[]; revalidate?: number } = {},
): Promise<T | null> {
  try {
    const res = await fetch(`${apiBaseUrl()}${path}`, {
      headers: { accept: 'application/json' },
      next: { tags, revalidate },
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * GET the one thing a page is about (a product, category or CMS page).
 * Resolves to null only when the API answers that it doesn't exist (4xx),
 * so the page can call notFound(). A network error, timeout or 5xx throws
 * instead: Next.js never caches a thrown render, so a short API outage (a
 * restart during a deploy) can't leave a live product cached as a 404.
 * During a background refresh the last good copy keeps being served.
 */
export async function serverGetEntity<T>(
  path: string,
  { tags = [], revalidate = 300 }: { tags?: string[]; revalidate?: number } = {},
): Promise<T | null> {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    headers: { accept: 'application/json' },
    next: { tags, revalidate },
  });
  if (res.status >= 400 && res.status < 500) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`API ${res.status} for ${path}`);
  }
  const body = (await res.json()) as unknown;
  if (body && typeof body === 'object' && 'data' in body && Object.keys(body).length <= 4) {
    return (body as { data: T }).data;
  }
  return body as T;
}
