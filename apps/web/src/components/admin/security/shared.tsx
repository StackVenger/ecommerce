'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { StatusPill } from '@/components/ui/bento';
import { getApiErrorMessage } from '@/lib/api/errors';

import type {
  BlacklistType,
  Paged,
  ReviewStatus,
  RiskLevel,
  SecurityEventType,
  SecurityQuery,
} from '@/lib/api/security';

export const PAGE_SIZE = 20;

export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-BD', { dateStyle: 'medium', timeStyle: 'short' });

export const LEVEL_LABELS: Record<RiskLevel, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const LEVEL_TONES = {
  LOW: 'success',
  MEDIUM: 'warning',
  HIGH: 'danger',
  CRITICAL: 'danger',
} as const;

export function RiskPill({ level, score }: { level: RiskLevel; score?: number | null }) {
  return (
    <StatusPill tone={LEVEL_TONES[level]}>
      {LEVEL_LABELS[level]}
      {score !== undefined && score !== null && ` · ${score}`}
    </StatusPill>
  );
}

const REVIEW = {
  NOT_REQUIRED: { tone: 'neutral', label: 'Not needed' },
  PENDING: { tone: 'warning', label: 'Needs review' },
  APPROVED: { tone: 'success', label: 'Marked safe' },
  REJECTED: { tone: 'danger', label: 'Marked fraud' },
} as const;

export function ReviewPill({ status }: { status: ReviewStatus }) {
  return <StatusPill tone={REVIEW[status].tone}>{REVIEW[status].label}</StatusPill>;
}

export const EVENT_LABELS: Record<SecurityEventType, string> = {
  RATE_LIMIT: 'Order limit reached',
  DUPLICATE_ORDER: 'Duplicate order',
  CAPTCHA_FAILED: 'CAPTCHA failed',
  SUSPICIOUS_ORDER: 'Suspicious order',
  TEMPORARY_RESTRICTION: 'Temporary restriction',
  BLACKLIST_BLOCK: 'Blacklisted customer',
  BLACKLIST_CHANGE: 'Blacklist change',
  SETTINGS_CHANGE: 'Settings change',
  REVIEW_DECISION: 'Review decision',
};

export const BLACKLIST_LABELS: Record<BlacklistType, string> = {
  PHONE: 'Phone',
  IP: 'IP address',
  DEVICE: 'Device',
};

/** Loads again whenever the query changes; a slow old answer never replaces a newer one. */
export function useSecurityData<T>(
  load: (query: SecurityQuery) => Promise<T>,
  query: SecurityQuery,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const key = JSON.stringify(query);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true);
    try {
      const next = await load(JSON.parse(key) as SecurityQuery);
      if (turn === latest.current) {
        setData(next);
        setError(null);
      }
    } catch (err) {
      if (turn === latest.current) {
        setError(getApiErrorMessage(err, 'Could not load this list'));
      }
    } finally {
      if (turn === latest.current) {
        setLoading(false);
      }
    }
  }, [load, key]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}

export type PagedResult<T> = ReturnType<typeof useSecurityData<Paged<T>>>;

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="bento-card flex flex-wrap items-center gap-3 p-5 text-sm text-gray-600"
    >
      {message}
      <button type="button" onClick={onRetry} className="btn btn-soft btn-sm">
        Try again
      </button>
    </div>
  );
}

export interface Filters {
  from: string;
  to: string;
  order: string;
  phone: string;
  ip: string;
  level: string;
}

/** Bangladesh date, `days` ago. */
const day = (days: number) =>
  new Date(Date.now() + 6 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);

export const defaultFilters = (): Filters => ({
  from: day(29),
  to: day(0),
  order: '',
  phone: '',
  ip: '',
  level: '',
});

const TEXT_FILTERS = [
  { key: 'order', label: 'Order ID', placeholder: 'ORD-…' },
  { key: 'phone', label: 'Phone', placeholder: '01…' },
  { key: 'ip', label: 'IP address', placeholder: '103.…' },
] as const;

/** One row of filters. Text boxes apply on Enter or when left. */
export function SecurityFilters({
  value,
  onChange,
  hide = [],
  children,
}: {
  value: Filters;
  onChange: (next: Filters) => void;
  hide?: Array<keyof Filters>;
  children?: React.ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const apply = (patch: Partial<Filters>) => {
    const next = { ...draft, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(value)) {
      onChange(next);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply({});
      }}
      className="bento-card mb-6 flex flex-wrap items-end gap-3 p-4"
    >
      {(['from', 'to'] as const).map((key) => (
        <label key={key} className="min-w-[9rem] flex-1 text-xs font-medium text-gray-600">
          {key === 'from' ? 'From' : 'To'}
          <input
            type="date"
            value={draft[key]}
            max={key === 'from' ? draft.to || undefined : undefined}
            min={key === 'to' ? draft.from || undefined : undefined}
            onChange={(e) => apply({ [key]: e.target.value })}
            className="field-input mt-1 px-3"
          />
        </label>
      ))}
      {TEXT_FILTERS.filter((f) => !hide.includes(f.key)).map((f) => (
        <label key={f.key} className="min-w-[9rem] flex-1 text-xs font-medium text-gray-600">
          {f.label}
          <input
            type="text"
            value={draft[f.key]}
            placeholder={f.placeholder}
            onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
            onBlur={() => apply({})}
            className="field-input mt-1 px-3"
          />
        </label>
      ))}
      {!hide.includes('level') && (
        <label className="min-w-[9rem] flex-1 text-xs font-medium text-gray-600">
          Risk level
          <select
            value={draft.level}
            onChange={(e) => apply({ level: e.target.value })}
            className="field-input mt-1 px-3"
          >
            <option value="">All levels</option>
            {Object.entries(LEVEL_LABELS).map(([level, label]) => (
              <option key={level} value={level}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {children}
      <button
        type="button"
        onClick={() => onChange(defaultFilters())}
        className="btn btn-soft h-11"
      >
        Clear
      </button>
    </form>
  );
}
