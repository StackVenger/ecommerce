'use client';

import { Ban } from 'lucide-react';
import { useState } from 'react';

import { ActivityChart } from '@/components/admin/security/activity-chart';
import { BlockDialog } from '@/components/admin/security/block-dialog';
import {
  defaultFilters,
  LoadError,
  SecurityFilters,
  useSecurityData,
  when,
} from '@/components/admin/security/shared';
import { SkeletonBlock } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getSecurityOverview, type BlacklistType, type SecurityOverview } from '@/lib/api/security';

const STATS: Array<{ key: keyof SecurityOverview['stats']; label: string; hint: string }> = [
  { key: 'awaitingReview', label: 'Waiting for review', hint: 'Orders you should check' },
  { key: 'suspiciousOrders', label: 'Suspicious orders', hint: 'Placed, medium risk or flagged' },
  { key: 'highRiskOrders', label: 'High-risk orders', hint: 'High or critical, refused included' },
  { key: 'blockedOrders', label: 'Blocked attempts', hint: 'Orders that were refused' },
  { key: 'repeatedAttempts', label: 'Repeated attempts', hint: 'Over a limit, or duplicates' },
];

export default function SecurityOverviewPage() {
  const { user } = useAuth();
  const [filters, setFilters] = useState(defaultFilters);
  const [block, setBlock] = useState<{ type: BlacklistType; value: string } | null>(null);
  const { data, error, loading, reload } = useSecurityData(getSecurityOverview, { ...filters });

  const topLists = data && [
    { title: 'Most flagged IP addresses', type: 'IP' as const, rows: data.topIps },
    { title: 'Most flagged phone numbers', type: 'PHONE' as const, rows: data.topPhones },
  ];

  return (
    <>
      <SecurityFilters value={filters} onChange={setFilters} />
      {error ? (
        <LoadError message={error} onRetry={reload} />
      ) : !data || !topLists ? (
        <div className="space-y-6" role="status" aria-label="Loading">
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-80" />
        </div>
      ) : (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {STATS.map((s) => (
              <div key={s.key} className="bento-card flex flex-col gap-1 p-5">
                <dt className="text-sm font-medium text-gray-700">{s.label}</dt>
                <dd className="stat-value text-3xl">{data.stats[s.key].toLocaleString()}</dd>
                <dd className="text-xs text-gray-500">{s.hint}</dd>
              </div>
            ))}
          </dl>
          <ActivityChart trend={data.trend} />
          <div className="grid gap-6 lg:grid-cols-2">
            {topLists.map((list) => (
              <section key={list.title} className="bento-card p-5 sm:p-6">
                <h2 className="section-title mb-3">{list.title}</h2>
                {list.rows.length === 0 ? (
                  <p className="text-sm text-gray-500">None in these days.</p>
                ) : (
                  <ul className="divide-y divide-gray-200">
                    {list.rows.map((row) => (
                      <li key={row.value} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-sm text-gray-900">{row.value}</p>
                          <p className="text-xs text-gray-500">Last: {when(row.lastAt)}</p>
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-gray-900">
                          {row.count} {row.count === 1 ? 'time' : 'times'}
                        </span>
                        {hasPermission(user, 'security:edit') && (
                          <button
                            type="button"
                            onClick={() => setBlock({ type: list.type, value: row.value })}
                            className="btn btn-soft btn-sm"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Block
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
      {block && <BlockDialog {...block} onClose={() => setBlock(null)} onSaved={reload} />}
    </>
  );
}
