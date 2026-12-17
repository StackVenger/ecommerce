'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';

/** What the API pushes when a customer places an order. */
interface OrderAlert {
  orderId: string;
  orderNumber: string;
  title: string;
  message: string;
  link: string;
}

/** Other admin widgets (the bell) refresh when they hear this. */
export const ADMIN_NOTIFICATION_EVENT = 'admin:notification';

/** A short two-note chime, made in the browser (no sound file to load). */
function chime(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) {
      return;
    }
    const ctx = new Ctx();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = ctx.currentTime + i * 0.16;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.32);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // Browsers may block sound until the page has been clicked; the toast still shows.
  }
}

/**
 * Live "new order" alerts on every admin page, over Server-Sent Events: a
 * toast with a link to the order, a chime, a count in the tab title while
 * the tab is in the background, and an instant refresh of the bell.
 */
export function LiveOrderAlerts() {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;
    let unseen = 0;
    const baseTitle = () => document.title.replace(/^\(\d+\) /, '');

    const clearTitle = () => {
      if (document.visibilityState === 'visible' && unseen > 0) {
        unseen = 0;
        document.title = baseTitle();
      }
    };

    const onOrder = (event: MessageEvent<string>) => {
      let alert: OrderAlert;
      try {
        alert = JSON.parse(event.data) as OrderAlert;
      } catch {
        return;
      }
      chime();
      window.dispatchEvent(new CustomEvent(ADMIN_NOTIFICATION_EVENT));
      if (document.visibilityState !== 'visible') {
        unseen += 1;
        document.title = `(${unseen}) ${baseTitle()}`;
      }
      toast.success(alert.title, {
        id: `order-${alert.orderId}`,
        description: alert.message,
        duration: 20_000,
        action: { label: 'View order', onClick: () => routerRef.current.push(alert.link) },
      });
    };

    // Reconnect after a drop, waiting longer each time (2 s … 30 s).
    const retry = () => {
      if (stopped) {
        return;
      }
      const wait = Math.min(30_000, 2_000 * 2 ** attempt);
      attempt += 1;
      retryTimer = setTimeout(connect, wait);
    };

    async function connect() {
      try {
        const { data } = await apiClient.post('/admin/notifications/stream-ticket');
        const ticket: string | undefined = (data.data ?? data)?.ticket;
        if (!ticket || stopped) {
          retry();
          return;
        }
        const base = String(apiClient.defaults.baseURL ?? '').replace(/\/$/, '');
        source = new EventSource(
          `${base}/admin/notifications/stream?ticket=${encodeURIComponent(ticket)}`,
        );
        source.addEventListener('ready', () => {
          attempt = 0;
        });
        source.addEventListener('order', onOrder as EventListener);
        // A ticket works once, so the browser's own reconnect can't be used:
        // close and start over with a fresh ticket.
        source.onerror = () => {
          source?.close();
          source = null;
          retry();
        };
      } catch {
        retry();
      }
    }

    void connect();
    document.addEventListener('visibilitychange', clearTitle);
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      source?.close();
      document.removeEventListener('visibilitychange', clearTitle);
    };
  }, []);

  return null;
}
