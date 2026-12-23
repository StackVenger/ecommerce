'use client';

import { useState } from 'react';

import { BlockDialog } from '@/components/admin/security/block-dialog';
import { ListTable } from '@/components/admin/security/list-table';
import {
  defaultFilters,
  PAGE_SIZE,
  SecurityFilters,
  useSecurityData,
  when,
} from '@/components/admin/security/shared';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getSecurityDevices } from '@/lib/api/security';

/** "Chrome on Android" from a user agent; good enough to recognise a device by. */
function describe(ua: string | null): string {
  if (!ua) {
    return 'Unknown browser';
  }
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /FBAN|FBAV/.test(ua)
        ? 'Facebook app'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Other browser';
  const system = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'unknown system';
  return `${browser} on ${system}`;
}

function Values({ list }: { list: string[] }) {
  return (
    <div className="font-mono text-xs text-gray-600">
      {list.length === 0 && 'None'}
      {list.slice(0, 4).map((v) => (
        <p key={v}>{v}</p>
      ))}
      {list.length > 4 && <p title={list.join(', ')}>+{list.length - 4} more</p>}
    </div>
  );
}

export default function SecurityDevicesPage() {
  const { user } = useAuth();
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [blocking, setBlocking] = useState<string | null>(null);
  const result = useSecurityData(getSecurityDevices, {
    from: filters.from,
    to: filters.to,
    phone: filters.phone,
    ip: filters.ip,
    page,
    limit: PAGE_SIZE,
  });

  return (
    <>
      <SecurityFilters
        value={filters}
        hide={['order', 'level']}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />
      <p className="mb-4 text-sm text-gray-600">
        Browsers that placed orders, those with the most phone numbers first. A family can share one
        device, so several numbers alone do not prove fraud.
      </p>
      <ListTable
        result={result}
        columns={['Device', 'Orders', 'Phone numbers', 'Email accounts', 'IP addresses', '']}
        noun="devices"
        empty="No devices yet"
        onPageChange={setPage}
        row={(d) => (
          <tr key={d.deviceId}>
            <td>
              <p className="text-gray-900" title={d.userAgent ?? undefined}>
                {describe(d.userAgent)}
              </p>
              <p className="font-mono text-xs text-gray-500">{d.deviceId}</p>
              <p className="text-xs text-gray-500">Last order: {when(d.lastAt)}</p>
            </td>
            <td className="font-semibold tabular-nums text-gray-900">{d.orders}</td>
            <td>
              <Values list={d.phones} />
            </td>
            <td>
              <Values list={d.emails} />
            </td>
            <td>
              <Values list={d.ips} />
            </td>
            <td className="text-right">
              {hasPermission(user, 'security:edit') && (
                <button
                  type="button"
                  onClick={() => setBlocking(d.deviceId)}
                  className="btn btn-soft btn-sm"
                >
                  Block
                </button>
              )}
            </td>
          </tr>
        )}
      />
      {blocking && (
        <BlockDialog
          type="DEVICE"
          value={blocking}
          onClose={() => setBlocking(null)}
          onSaved={() => undefined}
        />
      )}
    </>
  );
}
