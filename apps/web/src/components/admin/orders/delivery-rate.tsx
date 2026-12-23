import { StatusPill } from '@/components/ui/bento';
import {
  COURIER_LABELS,
  type CourierHistory,
  type DeliveryOverview,
  type OverallDeliveryRate,
} from '@/lib/api/couriers';

const LEVEL_TONE = { high: 'success', medium: 'warning', low: 'danger' } as const;

/** 90 -> "90%", 89.22 -> "89.2%". */
export function formatRate(rate: number): string {
  return `${Math.round(rate * 10) / 10}%`;
}

/** "good_customer" -> "Good customer". */
export function humanize(value: string): string {
  const text = value.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "4 merchant reports: No response (3), Refused (1)"; null when not given. */
export function reportsText({
  fraudReports,
  fraudCategories,
}: Pick<CourierHistory, 'fraudReports' | 'fraudCategories'>): string | null {
  if (fraudReports === null) {
    return null;
  }
  const reasons = Object.entries(fraudCategories ?? {}).sort(([, a], [, b]) => b - a);
  const about = reasons.map(([code, times]) => `${humanize(code)} (${times})`).join(', ');
  return `${fraudReports} merchant report${fraudReports === 1 ? '' : 's'}${about && `: ${about}`}`;
}

/**
 * A parcel count over the given couriers: "5", or "12+" when one of them only
 * says how many there are at least. Undefined when one gave no count at all.
 */
export function parcelCount(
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

/** What the overall figure is based on, in words. */
export function overallExplanation(overall: OverallDeliveryRate): string {
  switch (overall.basis) {
    case 'counts':
      return 'Delivered parcels out of all completed parcels, both couriers together. Courier-reported estimate.';
    case 'single':
      return 'Based on the one courier that has a percentage for this customer.';
    case 'lowest':
      return 'The lower of the two couriers’ percentages: without exact parcel counts from both, they cannot be combined. “+” means at least.';
    default:
      return 'No courier has given a delivery percentage for this customer.';
  }
}

export function courierExplanation(c: CourierHistory): string {
  const name = COURIER_LABELS[c.courier];
  switch (c.status) {
    case 'ok': {
      const parts = [
        c.deliveredParcels !== null && c.totalParcels !== null
          ? `${c.deliveredParcels} of ${c.totalParcels} parcels delivered`
          : c.volumeRange && `${c.volumeRange} parcels`,
        c.lastCheckedAt && `checked ${new Date(c.lastCheckedAt).toLocaleString('en-BD')}`,
        c.error,
      ].filter(Boolean);
      return `${name}: ${parts.join(' · ')}`;
    }
    case 'no_history':
      return `${name} has no finished parcels for this customer.${c.fraudReports ? ` ${reportsText(c)}.` : ''}`;
    case 'unavailable':
      return c.error ?? `${name} could not be checked.`;
    case 'off':
      return c.hasKeys
        ? `${name} is connected but turned off. Turn it on in Settings > Couriers.`
        : `${name} is not connected. Add its keys in Settings > Couriers.`;
    default:
      return `Not checked with ${name} yet. Open the order to check.`;
  }
}

/** The customer's overall delivery success: "80%" and "4/5" (delivered/finished). */
export function DeliverySuccess({ delivery }: { delivery: DeliveryOverview | undefined }) {
  const { rate, level, basis } = delivery?.overall ?? { rate: null, level: null, basis: null };
  if (rate === null || level === null) {
    const hint = overallExplanation({ rate, level, basis });
    return (
      <span className="text-sm text-gray-500" title={hint}>
        N/A
        <span className="sr-only">. {hint}</span>
      </span>
    );
  }
  const couriers = delivery?.couriers.filter((c) => c.status === 'ok') ?? [];
  const delivered = parcelCount(couriers, 'delivered');
  const total = parcelCount(couriers, 'total');
  return (
    <span
      className="inline-flex items-center gap-2 whitespace-nowrap tabular-nums"
      title={couriers.map(courierExplanation).join('\n')}
    >
      <StatusPill tone={LEVEL_TONE[level]}>{formatRate(rate)}</StatusPill>
      {delivered && total && (
        <span className="text-sm font-semibold text-gray-900">
          {/* "12+/13+" would look like a real fraction next to the percentage. */}
          {total.endsWith('+') ? `${total} parcels` : `${delivered}/${total}`}
        </span>
      )}
    </span>
  );
}
