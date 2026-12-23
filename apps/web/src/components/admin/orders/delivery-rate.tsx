import { StatusPill } from '@/components/ui/bento';
import {
  COURIER_LABELS,
  type CourierHistory,
  type DeliveryLevel,
  type OverallDeliveryRate,
} from '@/lib/api/couriers';

const LEVEL_TONE = { high: 'success', medium: 'warning', low: 'danger' } as const;
const LEVEL_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const;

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

function RatePill({
  rate,
  level,
  text,
  hint,
  className,
}: {
  rate: number | null;
  level: DeliveryLevel | null;
  /** Shown in grey when there is no percentage. */
  text?: string;
  hint: string;
  className?: string;
}) {
  const known = rate !== null && level !== null;
  return (
    <span
      className="relative inline-block"
      title={known ? `${LEVEL_LABEL[level]} delivery success. ${hint}` : hint}
    >
      <StatusPill
        tone={known ? LEVEL_TONE[level] : 'neutral'}
        className={`whitespace-nowrap tabular-nums ${className ?? ''}`}
      >
        {known ? formatRate(rate) : (text ?? 'N/A')}
        <span className="sr-only">. {hint}</span>
      </StatusPill>
    </span>
  );
}

export function CourierRatePill({ history }: { history: CourierHistory | undefined }) {
  if (!history) {
    return <RatePill rate={null} level={null} hint="Not checked yet." />;
  }
  const text =
    history.status === 'no_history'
      ? 'No history'
      : history.status === 'ok' && history.customerRating
        ? humanize(history.customerRating)
        : 'N/A';
  return (
    <RatePill
      rate={history.successRate}
      level={history.level}
      text={text}
      hint={courierExplanation(history)}
    />
  );
}

export function OverallRatePill({
  overall,
  className,
}: {
  overall: OverallDeliveryRate | undefined;
  className?: string;
}) {
  const value = overall ?? { rate: null, level: null, basis: null };
  return (
    <RatePill
      rate={value.rate}
      level={value.level}
      hint={overallExplanation(value)}
      className={className}
    />
  );
}
