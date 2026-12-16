'use client';

import { ArrowLeft, Check, Copy, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { EmptyState, LoadingState, PageHeader } from '@/components/ui/bento';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

interface AuditLogDetail {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  method: string | null;
  path: string | null;
  oldValues: unknown;
  newValues: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string; role?: string } | null;
}

/** Stored values are JSON text (older rows) or JSON; show them pretty-printed. */
function pretty(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

/** Admin page for the changed record, when there is one. */
function entityLink(entity: string, id: string | null): string | null {
  if (!id) {
    return null;
  }
  switch (entity) {
    case 'Product':
      return `/admin/products/${id}/edit`;
    case 'Order':
      return `/admin/orders/${id}`;
    case 'Customer':
      return `/admin/customers/${id}`;
    default:
      return null;
  }
}

function JsonBlock({ title, json, dark }: { title: string; json: string; dark?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="bento-card p-5 sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="eyebrow">{title}</h2>
        <button
          type="button"
          className="btn btn-soft btn-sm"
          onClick={() => {
            void navigator.clipboard?.writeText(json).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre
        className={`max-h-[70vh] overflow-auto rounded-xl p-4 text-xs leading-relaxed ${
          dark ? 'bg-ink text-white/85' : 'bg-gray-50 text-gray-700'
        }`}
      >
        {json}
      </pre>
    </section>
  );
}

export default function AuditLogDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [log, setLog] = useState<AuditLogDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiClient
      .get<{ data: AuditLogDetail }>(`/admin/audit-logs/${id}`)
      .then(({ data }) => {
        if (!cancelled) {
          setLog(data.data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(getApiErrorMessage(err, 'Could not load this audit entry'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const back = (
    <Link
      href="/admin/audit-logs"
      className="mb-1 inline-flex w-fit items-center gap-1.5 text-sm text-gray-500 transition-colors hover:text-primary"
    >
      <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.5} /> Back to audit logs
    </Link>
  );

  if (loading) {
    return <LoadingState label="Loading audit entry" />;
  }
  if (error || !log) {
    return (
      <div>
        <PageHeader eyebrow={back} title="Audit entry" />
        <EmptyState title={error ?? 'Audit entry not found'} />
      </div>
    );
  }

  const payload = pretty(log.newValues);
  const previous = pretty(log.oldValues);
  const link = entityLink(log.entity, log.entityId);
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: 'Time', value: new Date(log.createdAt).toLocaleString() },
    {
      label: 'User',
      value: log.user
        ? `${log.user.firstName} ${log.user.lastName} · ${log.user.email}${
            log.user.role ? ` · ${log.user.role}` : ''
          }`
        : 'System',
    },
    { label: 'Action', value: log.action },
    { label: 'Entity', value: log.entity },
    {
      label: 'Entity ID',
      value: log.entityId ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="font-mono">{log.entityId}</span>
          {link && (
            <Link
              href={link}
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              Open <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </span>
      ) : (
        '—'
      ),
    },
    {
      label: 'API endpoint',
      value: log.method ? (
        <span className="font-mono">
          <span className="font-bold">{log.method}</span> {log.path}
        </span>
      ) : (
        <span className="text-gray-500">
          Not recorded (entries before 16 Dec 2026 don't have it)
        </span>
      ),
    },
    { label: 'IP address', value: log.ipAddress ?? '—' },
    { label: 'Browser', value: log.userAgent ?? '—' },
    { label: 'Entry ID', value: <span className="font-mono">{log.id}</span> },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={back}
        title={`${log.action} ${log.entity}`}
        description={new Date(log.createdAt).toLocaleString()}
      />

      <div className="space-y-6">
        <section className="bento-card p-5 sm:p-6">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
            {rows.map((row) => (
              <div key={row.label} className="contents">
                <dt className="font-semibold text-gray-500">{row.label}</dt>
                <dd className="mb-2 break-all text-gray-900 sm:mb-0">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {payload ? (
          <JsonBlock title="Request payload" json={payload} dark />
        ) : (
          <section className="bento-card p-5 text-sm text-gray-500 sm:p-6">
            No request payload was sent with this call.
          </section>
        )}
        {previous && <JsonBlock title="Previous values" json={previous} />}
      </div>
    </div>
  );
}
