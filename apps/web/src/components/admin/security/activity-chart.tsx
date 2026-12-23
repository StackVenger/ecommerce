'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { chartNeutrals } from '@/lib/theme/chart-colors';
import { useIsDark } from '@/lib/theme/color-mode';

import type { SecurityOverview } from '@/lib/api/security';

const SERIES = [
  { key: 'blocked', label: 'Refused', light: '#e34948', dark: '#e66767' },
  { key: 'flagged', label: 'Accepted but flagged', light: '#4f46e5', dark: '#7c78f0' },
] as const;

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** Order attempts that were refused or flagged, per day. */
export function ActivityChart({ trend }: { trend: SecurityOverview['trend'] }) {
  const dark = useIsDark();
  const neutral = chartNeutrals(dark);
  const color = (s: (typeof SERIES)[number]) => (dark ? s.dark : s.light);
  const quiet = trend.every((d) => d.blocked + d.flagged === 0);

  return (
    <section className="bento-card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title">Fraud activity per day</h2>
        <ul className="flex flex-wrap gap-4 text-xs text-gray-600">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color(s) }} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      {quiet ? (
        <p className="py-16 text-center text-sm text-gray-500">
          Nothing was refused or flagged in these days.
        </p>
      ) : (
        <>
          <div aria-hidden>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={trend} margin={{ left: -24, right: 4 }}>
                <CartesianGrid stroke={neutral.grid} vertical={false} />
                <XAxis
                  dataKey="day"
                  tickFormatter={shortDay}
                  tick={{ fontSize: 11, fill: neutral.tick }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: neutral.tick }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: neutral.grid }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as SecurityOverview['trend'][number];
                    return active && row ? (
                      <div className="rounded-2xl border border-foreground/[0.04] bg-card px-4 py-3 text-xs text-gray-600 shadow-bento-hover">
                        <p className="mb-1.5 font-semibold text-gray-900">{shortDay(row.day)}</p>
                        {SERIES.map((s) => (
                          <p key={s.key} className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-sm" style={{ background: color(s) }} />
                            {s.label}: {row[s.key]}
                          </p>
                        ))}
                      </div>
                    ) : null;
                  }}
                />
                {SERIES.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    stackId="day"
                    fill={color(s)}
                    stroke={neutral.pointBg}
                    strokeWidth={1}
                    maxBarSize={24}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-3 text-sm text-gray-600">
            <summary className="cursor-pointer">Show as a table</summary>
            <table className="bento-table mt-3">
              <thead>
                <tr>
                  <th>Day</th>
                  {SERIES.map((s) => (
                    <th key={s.key}>{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trend
                  .filter((d) => d.blocked + d.flagged > 0)
                  .map((d) => (
                    <tr key={d.day}>
                      <td>{shortDay(d.day)}</td>
                      <td>{d.blocked}</td>
                      <td>{d.flagged}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
