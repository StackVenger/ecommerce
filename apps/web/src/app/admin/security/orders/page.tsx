'use client';

import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { ListTable } from '@/components/admin/security/list-table';
import {
  defaultFilters,
  PAGE_SIZE,
  ReviewPill,
  RiskPill,
  SecurityFilters,
  useSecurityData,
  when,
} from '@/components/admin/security/shared';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getApiErrorMessage } from '@/lib/api/errors';
import { getAssessedOrders, reviewOrder } from '@/lib/api/security';

export default function SecurityOrdersPage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user, 'security:edit');
  const [filters, setFilters] = useState(defaultFilters);
  const [review, setReview] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const result = useSecurityData(getAssessedOrders, { ...filters, review, page, limit: PAGE_SIZE });

  const decide = async (orderId: string, decision: 'APPROVED' | 'REJECTED') => {
    setBusy(orderId);
    try {
      await reviewOrder(orderId, decision);
      toast.success(
        decision === 'APPROVED'
          ? 'Marked safe'
          : 'Marked as fraud. Open the order to cancel it, or block the customer.',
      );
      await result.reload();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the decision'));
    } finally {
      setBusy(null);
    }
  };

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
          Review
          <select
            value={review}
            onChange={(e) => {
              setReview(e.target.value);
              setPage(1);
            }}
            className="field-input mt-1 px-3"
          >
            <option value="">All orders</option>
            <option value="PENDING">Needs review</option>
            <option value="APPROVED">Marked safe</option>
            <option value="REJECTED">Marked fraud</option>
          </select>
        </label>
      </SecurityFilters>
      <ListTable
        result={result}
        columns={['Order', 'Customer', 'IP address', 'Risk', 'Why', 'Review']}
        noun="orders"
        empty="No orders match"
        onPageChange={setPage}
        row={(o) => (
          <tr key={o.id}>
            <td className="whitespace-nowrap">
              <Link
                href={`/admin/orders/${o.orderId}`}
                className="font-semibold text-gray-900 hover:text-primary"
              >
                {o.orderNumber}
              </Link>
              <p className="text-xs text-gray-500">{when(o.createdAt)}</p>
            </td>
            <td>
              <p className="text-gray-900">{o.customerName}</p>
              <p className="font-mono text-xs text-gray-500">{o.phone}</p>
            </td>
            <td className="font-mono text-xs text-gray-600">{o.ipAddress ?? 'Unknown'}</td>
            <td className="whitespace-nowrap">
              <RiskPill level={o.level} score={o.score} />
            </td>
            <td className="max-w-xs text-xs text-gray-600">
              {o.reasons.length === 0
                ? 'Nothing unusual'
                : o.reasons.map((r) => <p key={r.rule}>{`${r.detail} (+${r.points})`}</p>)}
            </td>
            <td>
              <ReviewPill status={o.reviewStatus} />
              {canEdit && o.reviewStatus === 'PENDING' && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => decide(o.orderId, 'APPROVED')}
                    className="btn btn-soft btn-sm"
                  >
                    Safe
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => decide(o.orderId, 'REJECTED')}
                    className="btn btn-danger-soft btn-sm"
                  >
                    Fraud
                  </button>
                </div>
              )}
            </td>
          </tr>
        )}
      />
    </>
  );
}
