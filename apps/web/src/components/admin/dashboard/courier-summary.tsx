'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { SectionHeader, SkeletonBlock } from '@/components/ui/bento';
import { getCourierSummary, type CourierSummary } from '@/lib/api/couriers';
import { cn } from '@/lib/utils';

/** Customers by courier delivery record. Hidden until a courier is connected. */
export function CourierSummaryCard({ className }: { className?: string }) {
  const [summary, setSummary] = useState<CourierSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCourierSummary()
      .then((data) => !cancelled && setSummary(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed || (summary && !summary.anyEnabled && summary.customersChecked === 0)) {
    return null;
  }

  const facts = summary && [
    { label: 'Customers checked', value: summary.customersChecked },
    { label: 'High success (80% or more)', value: summary.high, dot: 'bg-emerald-500' },
    { label: 'Medium success (60–79%)', value: summary.medium, dot: 'bg-amber-500' },
    { label: 'Low success (below 60%)', value: summary.low, dot: 'bg-rose-500' },
    { label: 'No percentage available', value: summary.unavailable, dot: 'bg-gray-300' },
    { label: 'Pathao lookups', value: summary.pathaoLookups },
    { label: 'Steadfast lookups', value: summary.steadfastLookups },
  ];

  return (
    <section className={cn('bento-card p-5 sm:p-6', className)}>
      <SectionHeader
        title="Customer delivery record"
        caption="From courier lookups, all time"
        action={
          <Link href="/admin/orders" className="btn btn-soft btn-sm">
            View orders
          </Link>
        }
      />
      {facts ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4 xl:grid-cols-7">
          {facts.map((f) => (
            <div key={f.label} className="flex flex-col justify-between gap-1">
              <dt className="flex items-start gap-2 text-xs text-gray-500">
                {f.dot && <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', f.dot)} />}
                {f.label}
              </dt>
              <dd className="stat-value text-2xl">{f.value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <SkeletonBlock className="h-16" />
      )}
    </section>
  );
}
