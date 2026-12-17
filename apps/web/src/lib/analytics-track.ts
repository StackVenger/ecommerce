import { apiClient } from '@/lib/api/client';

const VISITOR_KEY = 'visitor_id';

/** A random id this browser keeps, so one shopper's repeat visits count once. */
function visitorId(): string | undefined {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

/**
 * Product pages and search results come from a cache, so the browser tells
 * the API about each visit (for Admin → Analytics). Failures are ignored.
 */
export function trackProductView(productId: string): void {
  apiClient.post('/track/view', { productId, visitorId: visitorId() }).catch(() => {});
}

export function trackSearch(term: string, resultsCount: number): void {
  if (!term.trim()) {
    return;
  }
  apiClient.post('/track/search', { term, resultsCount, visitorId: visitorId() }).catch(() => {});
}
