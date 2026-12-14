'use client';

import { ShoppingCart, UserPlus, AlertTriangle, ArrowUpRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { useDashboardActivity } from './use-dashboard-activity';

import { formatBDT, type ActivityData } from '@/lib/api/admin';
import { cn } from '@/lib/utils';

// ──────────────────────────────────────────────────────────
// Activity Item Types
// ──────────────────────────────────────────────────────────

interface ActivityItem {
  id: string;
  type: 'order' | 'registration';
  title: string;
  description: string;
  time: Date;
  href?: string;
  icon: LucideIcon;
  iconClass: string;
}

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

function timeAgo(date: Date, now: number): string {
  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));

  if (seconds < 60) {
    return 'just now';
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ago`;
  }
  if (seconds < 86400) {
    return `${Math.floor(seconds / 3600)}h ago`;
  }
  if (seconds < 604800) {
    return `${Math.floor(seconds / 86400)}d ago`;
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function mergeAndSortActivities(data: ActivityData): ActivityItem[] {
  const items: ActivityItem[] = [];

  // Add recent orders
  for (const order of data.recentOrders) {
    items.push({
      id: `order-${order.id}`,
      type: 'order',
      title: order.customerName,
      description: `Placed order #${order.orderNumber} · ${formatBDT(order.totalAmount)}`,
      time: new Date(order.createdAt),
      href: `/admin/orders/${order.id}`,
      icon: ShoppingCart,
      iconClass: 'bg-brand-50 text-brand-600',
    });
  }

  // Add recent registrations
  for (const reg of data.recentRegistrations) {
    items.push({
      id: `reg-${reg.id}`,
      type: 'registration',
      title: reg.name,
      description: `Created an account · ${reg.email}`,
      time: new Date(reg.createdAt),
      icon: UserPlus,
      iconClass: 'bg-emerald-50 text-emerald-500',
    });
  }

  // Stock levels are not events (they have no time), so they are not in
  // this timeline: they would always read "just now" and push real activity
  // down. The feed shows a restock summary line instead.

  // Sort by time, most recent first
  return items.sort((a, b) => b.time.getTime() - a.time.getTime()).slice(0, 15);
}

// ──────────────────────────────────────────────────────────
// Activity Feed Component
// ──────────────────────────────────────────────────────────

interface ActivityFeedProps {
  /** Pre-fetched activity; omit to let the widget fetch its own. */
  data?: ActivityData | null;
  loading?: boolean;
  /** When the shared feed last refreshed (controlled mode). */
  updatedAt?: Date | null;
  /** The last refresh failed (controlled mode). */
  stale?: boolean;
  /** Max items to render. */
  limit?: number;
  className?: string;
}

/** Under an hour old: marked with the green "new" dot. */
const NEW_FOR_MS = 60 * 60 * 1000;

/**
 * "Pulse" feed — recent orders and new customer accounts, newest first, with
 * real times that keep counting. It refreshes every 30 seconds (see
 * useDashboardActivity); the header says when it last updated, and the dot
 * turns grey if a refresh failed. Products that need restocking are one
 * summary line at the bottom, not timeline events.
 */
export function ActivityFeed({
  data,
  loading,
  updatedAt: updatedAtProp,
  stale: staleProp,
  limit = 15,
  className,
}: ActivityFeedProps = {}) {
  const own = useDashboardActivity(data, loading);
  const { activity, isLoading } = own;
  const updatedAt = updatedAtProp !== undefined ? updatedAtProp : own.updatedAt;
  const stale = staleProp !== undefined ? staleProp : own.stale;
  const activities = activity ? mergeAndSortActivities(activity).slice(0, limit) : [];
  const restockCount = activity?.lowStockCount ?? activity?.lowStockAlerts.length ?? 0;

  // Re-render every 15 seconds so "2m ago" and "updated 20s ago" keep counting.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => setNow(Date.now()), [updatedAt]);

  const live = Boolean(updatedAt) && !stale;

  return (
    <div className={cn('bento-card bento-card-hover flex flex-col p-6 sm:p-8', className)}>
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              live
                ? 'animate-pulse bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                : 'bg-gray-400',
            )}
            aria-hidden
          />
          <h3 className="section-title">Pulse</h3>
        </div>
        <span
          className="text-xs text-gray-500"
          title={updatedAt ? `Last updated ${updatedAt.toLocaleTimeString()}` : undefined}
        >
          {stale
            ? 'Couldn’t refresh — retrying'
            : updatedAt
              ? `Live · updated ${timeAgo(updatedAt, now)}`
              : 'Live activity'}
        </span>
      </div>

      {/* Activity List */}
      <div className="scrollbar-thin -mr-2 flex max-h-[26rem] flex-1 flex-col gap-6 overflow-y-auto pr-2">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex gap-4">
              <div className="h-12 w-12 shrink-0 animate-pulse rounded-2xl bg-gray-100" />
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-3 w-2/3 animate-pulse rounded-full bg-gray-100" />
                <div className="h-2.5 w-full animate-pulse rounded-full bg-gray-50" />
              </div>
            </div>
          ))
        ) : activities.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-8 text-sm font-bold text-gray-400">
            No orders or new customers yet.
          </div>
        ) : (
          activities.map((item) => {
            const body = (
              <>
                <div className="relative shrink-0">
                  <div
                    className={cn(
                      'flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-500 group-hover/item:scale-110',
                      item.iconClass,
                    )}
                  >
                    <item.icon className="h-5 w-5" strokeWidth={2.25} />
                  </div>
                  <span
                    className={cn(
                      'absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-card',
                      now - item.time.getTime() < NEW_FOR_MS ? 'bg-emerald-500' : 'bg-gray-300',
                    )}
                  />
                </div>
                <div className="flex min-w-0 flex-col justify-center">
                  <p className="mb-0.5 truncate text-xs font-black text-gray-900 transition-colors group-hover/item:text-primary">
                    {item.title}
                  </p>
                  <p className="line-clamp-2 text-[11px] font-bold leading-tight text-gray-500">
                    {item.description}
                  </p>
                  <p
                    className="mt-1.5 text-[9px] font-black uppercase tracking-wider text-gray-400"
                    title={item.time.toLocaleString()}
                  >
                    {timeAgo(item.time, now)}
                  </p>
                </div>
              </>
            );
            return item.href ? (
              <Link key={item.id} href={item.href} className="group/item flex gap-4">
                {body}
              </Link>
            ) : (
              <div key={item.id} className="group/item flex gap-4">
                {body}
              </div>
            );
          })
        )}
      </div>

      {/* Stock is a state, not an event: one summary line */}
      {restockCount > 0 && (
        <Link
          href="/admin/products?status=low-stock"
          className="mt-5 flex items-center gap-3 rounded-2xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 transition-colors hover:bg-amber-100"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={2.25} />
          <span className="flex-1 font-black">
            {`${restockCount} ${restockCount === 1 ? 'product needs' : 'products need'} restocking`}
          </span>
          <span className="font-black">Review →</span>
        </Link>
      )}

      <div className="mt-6 border-t border-foreground/[0.04] pt-5">
        <Link
          href="/admin/orders"
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gray-50 py-3.5 text-[10px] font-black uppercase tracking-widest text-gray-500 transition-all hover:bg-primary hover:text-white"
        >
          Open order log
          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.5} />
        </Link>
      </div>
    </div>
  );
}
