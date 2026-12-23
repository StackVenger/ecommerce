'use client';

import Link from 'next/link';
import { useState } from 'react';

import { ListTable } from '@/components/admin/security/list-table';
import {
  defaultFilters,
  EVENT_LABELS,
  PAGE_SIZE,
  RiskPill,
  SecurityFilters,
  useSecurityData,
  when,
} from '@/components/admin/security/shared';
import { StatusPill } from '@/components/ui/bento';
import { getSecurityEvents } from '@/lib/api/security';

export default function SecurityLogsPage() {
  const [filters, setFilters] = useState(defaultFilters);
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const result = useSecurityData(getSecurityEvents, { ...filters, type, page, limit: PAGE_SIZE });

  return (
    <>
      <SecurityFilters
        value={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      >
        <label className="min-w-[9rem] flex-1 text-xs font-medium text-gray-600">
          Event
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="field-input mt-1 px-3"
          >
            <option value="">All events</option>
            {Object.entries(EVENT_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </SecurityFilters>
      <ListTable
        result={result}
        columns={['Time', 'Event', 'Reason', 'Who', 'Order']}
        noun="events"
        empty="Nothing logged"
        onPageChange={setPage}
        row={(e) => (
          <tr key={e.id}>
            <td className="whitespace-nowrap text-xs text-gray-500">{when(e.createdAt)}</td>
            <td className="whitespace-nowrap">
              <p className="font-medium text-gray-900">{EVENT_LABELS[e.type]}</p>
              {e.blocked && <StatusPill tone="danger">Refused</StatusPill>}
            </td>
            <td className="max-w-sm break-words text-xs text-gray-600">{e.reason}</td>
            <td className="text-xs text-gray-600">
              {e.actorName && <p className="font-medium text-gray-900">{e.actorName}</p>}
              {e.phone && <p className="font-mono">{e.phone}</p>}
              {e.email && <p>{e.email}</p>}
              {e.ipAddress && <p className="font-mono">{e.ipAddress}</p>}
              {e.deviceId && (
                <p className="font-mono text-gray-500" title={e.deviceId}>
                  Device {e.deviceId.slice(0, 8)}
                </p>
              )}
            </td>
            <td className="whitespace-nowrap">
              {e.orderId && e.orderNumber ? (
                <Link
                  href={`/admin/orders/${e.orderId}`}
                  className="font-medium text-gray-900 hover:text-primary"
                >
                  {e.orderNumber}
                </Link>
              ) : (
                <span className="text-xs text-gray-400">None</span>
              )}
              {e.riskLevel && (
                <div className="mt-1">
                  <RiskPill level={e.riskLevel} score={e.riskScore} />
                </div>
              )}
            </td>
          </tr>
        )}
      />
    </>
  );
}
