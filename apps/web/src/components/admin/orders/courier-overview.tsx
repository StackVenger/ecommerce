'use client';

import { PackageSearch, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  courierExplanation,
  formatRate,
  humanize,
  overallExplanation,
  reportsText,
} from './delivery-rate';

import { SectionHeader, SkeletonBlock } from '@/components/ui/bento';
import {
  COURIER_LABELS,
  COURIER_LOGOS,
  getOrderCourierHistory,
  refreshOrderCourierHistory,
  type CourierHistory,
  type CourierName,
  type CourierRefreshOutcome,
  type DeliveryLevel,
  type DeliveryOverview,
} from '@/lib/api/couriers';
import { getApiErrorMessage } from '@/lib/api/errors';
import { cn } from '@/lib/utils';

const NOT_GIVEN = 'Not given';

function when(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString('en-BD', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Never';
}

/**
 * A parcel count over the given couriers: "5", or "12+" when one of them only
 * says how many there are at least. Undefined when one gave no count at all.
 */
function count(
  couriers: CourierHistory[],
  key: 'total' | 'delivered' | 'returned',
): string | undefined {
  let sum = 0;
  let atLeast = false;
  for (const c of couriers) {
    const exact = c[`${key}Parcels`];
    const value = exact ?? c.leastParcels?.[key];
    if (value === undefined) {
      return undefined;
    }
    sum += value;
    atLeast ||= exact === null;
  }
  return couriers.length > 0 ? `${sum.toLocaleString()}${atLeast ? '+' : ''}` : undefined;
}

function announce({ courier, result, message }: CourierRefreshOutcome) {
  const name = COURIER_LABELS[courier];
  if (result === 'updated') {
    toast.success(`${name}: history updated`);
  } else if (result === 'no_history') {
    toast.info(`${name}: no parcels for this customer`);
  } else if (result === 'recent') {
    toast.info(`${name}: checked less than a minute ago`);
  } else if (result === 'failed') {
    toast.error(message ?? `${name} could not be checked`);
  }
}

/** "Customer Courier Delivery Overview" on the order page. */
export function CourierOverview({ orderId }: { orderId: string }) {
  const [overview, setOverview] = useState<DeliveryOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setOverview(await getOrderCourierHistory(orderId));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the courier history'));
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const { outcomes, overview: next } = await refreshOrderCourierHistory(orderId);
      setOverview(next);
      outcomes.forEach(announce);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not refresh the courier history'));
    } finally {
      setRefreshing(false);
    }
  };

  const allOff = overview?.couriers.every((c) => c.status === 'off') ?? false;

  return (
    <section className="bento-card mb-6 p-6 sm:p-8">
      <SectionHeader
        title="Customer Courier Delivery Overview"
        caption={overview?.phone ?? 'Past deliveries to this customer'}
        icon={PackageSearch}
      />

      {error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600" role="alert">
          {error}
          <button type="button" onClick={load} className="btn btn-soft btn-sm">
            Try again
          </button>
        </div>
      ) : !overview ? (
        <div
          className="grid gap-4 md:grid-cols-3"
          role="status"
          aria-label="Loading courier history"
        >
          <SkeletonBlock className="h-56" />
          <SkeletonBlock className="h-56" />
          <SkeletonBlock className="h-56" />
        </div>
      ) : allOff ? (
        <CouriersOff connected={overview.couriers.filter((c) => c.hasKeys)} />
      ) : !overview.phone ? (
        <p className="text-sm text-gray-600">
          This order has no valid Bangladesh mobile number, so couriers cannot be asked about it.
        </p>
      ) : (
        <OverviewBody overview={overview} refreshing={refreshing} onRefresh={refresh} />
      )}
    </section>
  );
}

/** Shown while no courier is in use: not connected, or connected but off. */
function CouriersOff({ connected }: { connected: CourierHistory[] }) {
  const names = connected.map((c) => COURIER_LABELS[c.courier]).join(' and ');
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600">
      <p>
        {names
          ? `${names} ${connected.length > 1 ? 'are' : 'is'} connected but turned off, so customers are not checked.`
          : 'No courier is connected yet. Add your Pathao or Steadfast keys to see how often this customer accepts their parcels.'}
      </p>
      <Link href="/admin/settings/couriers" className="btn btn-secondary btn-sm">
        {names ? 'Turn on in Settings' : 'Connect a courier'}
      </Link>
    </div>
  );
}

const LEVEL_TEXT = {
  high: 'text-emerald-600',
  medium: 'text-amber-600',
  low: 'text-rose-600',
} as const;
const LEVEL_BAR = { high: 'bg-emerald-600', medium: 'bg-amber-600', low: 'bg-rose-600' } as const;

/** Each courier's own colour, so the cards are told apart at a glance. */
const COURIER_HEADER: Record<CourierName, string> = {
  PATHAO: 'bg-[#d92b2b]',
  STEADFAST: 'bg-[#14806c]',
};

function OverviewBody({
  overview: { couriers, overall },
  refreshing,
  onRefresh,
}: {
  overview: DeliveryOverview;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const withFigures = couriers.filter((c) => c.status === 'ok');
  const lastChecked = couriers
    .map((c) => c.lastCheckedAt)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);

  return (
    <div className="grid gap-4 md:grid-cols-3" aria-busy={refreshing}>
      <RateCard
        header={
          <div className="flex h-11 items-center justify-center gap-2 border-b border-gray-200 px-4 text-gray-900">
            <h4 className="font-heading text-base font-semibold">Overall</h4>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh Courier History"
              title="Refresh Courier History"
              className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} strokeWidth={2} />
            </button>
          </div>
        }
        rate={overall.rate}
        level={overall.level}
        total={count(withFigures, 'total')}
        success={count(withFigures, 'delivered')}
        cancelled={count(withFigures, 'returned')}
      >
        <p>{refreshing ? 'Checking both couriers…' : overallExplanation(overall)}</p>
        <p>Last successful check: {when(lastChecked ?? null)}</p>
      </RateCard>
      {couriers.map((c) => (
        <CourierCard key={c.courier} history={c} />
      ))}
    </div>
  );
}

function CourierCard({ history: c }: { history: CourierHistory }) {
  const name = COURIER_LABELS[c.courier];
  const logo = COURIER_LOGOS[c.courier];
  const risk = [
    c.customerRating && humanize(c.customerRating),
    c.riskLevel && `${humanize(c.riskLevel)} risk`,
    c.riskScore !== null && `Risk score ${c.riskScore}`,
    reportsText(c),
  ].filter(Boolean);

  return (
    <RateCard
      header={
        <div
          className={cn(
            'relative flex h-11 items-center justify-center gap-2 overflow-hidden px-4 text-white',
            COURIER_HEADER[c.courier],
          )}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white p-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo} alt="" className="h-full w-full object-contain" />
          </span>
          <h4 className="font-heading text-base font-semibold text-white">{name}</h4>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logo}
            alt=""
            className="pointer-events-none absolute -right-2 -top-1 h-14 w-14 object-contain opacity-20 brightness-0 invert"
          />
        </div>
      }
      rate={c.successRate}
      level={c.level}
      total={count([c], 'total') ?? c.volumeRange ?? undefined}
      success={
        count([c], 'delivered') ?? (c.successRate === null ? undefined : formatRate(c.successRate))
      }
      cancelled={
        count([c], 'returned') ??
        (c.cancellationRate === null ? undefined : formatRate(c.cancellationRate))
      }
    >
      {c.status === 'ok' ? (
        <>
          {risk.length > 0 && <p className="font-medium text-gray-700">{risk.join(' · ')}</p>}
          {c.error && <p className="text-amber-700">Showing the earlier result. {c.error}</p>}
        </>
      ) : (
        <p className={c.fraudReports ? 'font-medium text-rose-600' : undefined}>
          {c.status === 'not_checked'
            ? `Not checked with ${name} yet. Press the refresh button on the Overall card.`
            : courierExplanation(c)}
        </p>
      )}
      <p>Last checked: {when(c.lastCheckedAt)}</p>
    </RateCard>
  );
}

function RateCard({
  header,
  rate,
  level,
  total,
  success,
  cancelled,
  children,
}: {
  header: React.ReactNode;
  rate: number | null;
  level: DeliveryLevel | null;
  total?: string;
  success?: string;
  cancelled?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-gray-300 bg-card">
      {header}
      <div className="flex flex-1 flex-col p-4">
        <dl className="space-y-1.5 text-sm">
          <Row label="Success Rate" className={level ? LEVEL_TEXT[level] : undefined}>
            {rate === null ? 'N/A' : formatRate(rate)}
          </Row>
          <Row label="Total">{total}</Row>
          <Row label="Success">{success}</Row>
          <Row label="Cancelled">{cancelled}</Row>
        </dl>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-200" aria-hidden>
          {rate !== null && level && (
            <div
              className={cn('h-full rounded-full', LEVEL_BAR[level])}
              style={{ width: `${rate}%` }}
            />
          )}
        </div>
        <div className="mt-3 space-y-1 text-xs text-gray-500">{children}</div>
      </div>
    </div>
  );
}

function Row({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const known = children !== undefined && children !== 'N/A';
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-gray-600">{label}</dt>
      <dd
        className={cn(
          'tabular-nums',
          known ? 'font-semibold text-gray-900' : 'text-gray-500',
          className,
        )}
      >
        {children ?? NOT_GIVEN}
      </dd>
    </div>
  );
}
