'use client';

import { Bell, CheckCheck, MessageCircleQuestion, ShoppingBag, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ADMIN_NOTIFICATION_EVENT } from '@/components/admin/live-order-alerts';
import { apiClient } from '@/lib/api/client';
import { cn } from '@/lib/utils';

interface AdminNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

/** How often the unread badge is refreshed while the admin panel is open. */
const POLL_MS = 60_000;

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  });
}

function TypeIcon({ type }: { type: string }) {
  if (type === 'ORDER_UPDATE') {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <ShoppingBag className="h-4 w-4" strokeWidth={2} />
      </span>
    );
  }
  if (type === 'PRODUCT_QUESTION') {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
        <MessageCircleQuestion className="h-4 w-4" strokeWidth={2} />
      </span>
    );
  }
  if (type === 'REVIEW') {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-500">
        <Star className="h-4 w-4" strokeWidth={2} />
      </span>
    );
  }
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
      <Bell className="h-4 w-4" strokeWidth={2} />
    </span>
  );
}

/**
 * The bell in the admin top bar: an unread badge, and a drop-down list of
 * the latest notifications (new orders, reviews and product questions). Clicking a
 * notification marks it read and opens the page where it can be handled.
 */
export function NotificationsPanel() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get('/admin/notifications?limit=20');
      const body = data.data ?? data;
      setItems(body.items ?? []);
      setUnread(body.unreadCount ?? 0);
    } catch {
      // Leave the last known list; the badge simply stays as it was.
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshCount = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/admin/notifications/unread-count');
      setUnread((data.data ?? data).unreadCount ?? 0);
    } catch {
      // ignore: try again on the next tick
    }
  }, []);

  // Badge: on load, every minute, and when the tab becomes visible again.
  useEffect(() => {
    void refreshCount();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshCount();
      }
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void refreshCount();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshCount]);

  // A live alert (new order) arrived: update the badge, and the list if open.
  useEffect(() => {
    const onLive = () => {
      void refreshCount();
      if (open) {
        void load();
      }
    };
    window.addEventListener(ADMIN_NOTIFICATION_EVENT, onLive);
    return () => window.removeEventListener(ADMIN_NOTIFICATION_EVENT, onLive);
  }, [open, load, refreshCount]);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void load();
    }
  };

  const openNotification = async (n: AdminNotification) => {
    if (!n.isRead) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      apiClient.patch(`/admin/notifications/${n.id}/read`).catch(() => undefined);
    }
    setOpen(false);
    if (n.link) {
      router.push(n.link);
    }
  };

  const markAllRead = async () => {
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setUnread(0);
    await apiClient.patch('/admin/notifications/read-all').catch(() => undefined);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        className="btn-icon relative border border-foreground/[0.05] bg-card text-gray-700 shadow-sm hover:bg-gray-50"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Bell className="h-5 w-5" strokeWidth={2.25} />
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-3xl border border-foreground/[0.04] bg-card shadow-bento-hover"
        >
          <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
            <p className="font-heading text-base font-semibold text-gray-900">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-[70vh] overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-gray-500">Loading…</p>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell className="mx-auto h-8 w-8 text-gray-300" strokeWidth={1.5} />
                <p className="mt-2 text-sm text-gray-500">No notifications yet</p>
                <p className="text-xs text-gray-400">
                  New reviews and questions will show up here.
                </p>
              </div>
            ) : (
              <ul>
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNotification(n)}
                      className={cn(
                        'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50',
                        !n.isRead && 'bg-primary/[0.06]',
                      )}
                    >
                      <TypeIcon type={n.type} />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block text-sm text-gray-900',
                            !n.isRead ? 'font-semibold' : 'font-normal',
                          )}
                        >
                          {n.title}
                        </span>
                        <span className="mt-0.5 block line-clamp-2 text-[13px] text-gray-600">
                          {n.message}
                        </span>
                        <span
                          className={cn(
                            'mt-1 block text-xs',
                            !n.isRead ? 'font-medium text-primary' : 'text-gray-400',
                          )}
                        >
                          {timeAgo(n.createdAt)}
                        </span>
                      </span>
                      {!n.isRead && (
                        <span
                          className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
                          aria-label="Unread"
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
