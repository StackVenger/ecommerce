'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchDashboardActivity, type ActivityData } from '@/lib/api/admin';

/** How often the live feed refreshes while the dashboard is open and visible. */
export const ACTIVITY_REFRESH_MS = 30_000;

/**
 * Activity data for the dashboard widgets. When the caller passes
 * `data` (even `null` while its own request is in flight) the widget is
 * controlled and does not fetch; otherwise it loads the feed itself and
 * keeps it live: it refreshes every 30 seconds while the tab is visible and
 * right away when the admin comes back to the tab.
 */
export function useDashboardActivity(data?: ActivityData | null, loading?: boolean) {
  const controlled = data !== undefined;
  const [fetched, setFetched] = useState<ActivityData | null>(null);
  const [isLoading, setIsLoading] = useState(!controlled);
  /** When the feed last loaded successfully. */
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  /** The last refresh failed (the previous data stays on screen). */
  const [stale, setStale] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    try {
      const result = await fetchDashboardActivity();
      setFetched(result);
      setUpdatedAt(new Date());
      setStale(false);
    } catch (err) {
      console.error('Failed to load dashboard activity:', err);
      setStale(true);
    } finally {
      inFlight.current = false;
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (controlled) {
      return;
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load();
      }
    }, ACTIVITY_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [controlled, load]);

  return {
    activity: controlled ? data : fetched,
    isLoading: controlled ? Boolean(loading) : isLoading,
    updatedAt: controlled ? null : updatedAt,
    stale: controlled ? false : stale,
  };
}
