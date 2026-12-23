'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { SectionHeader } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getApiErrorMessage } from '@/lib/api/errors';
import { getOrderAssessment, reviewOrder, type OrderAssessment } from '@/lib/api/security';

import { BlockDialog } from './block-dialog';
import { ReviewPill, RiskPill } from './shared';

/** Risk score on the order page. Hidden for orders placed before the security checks existed. */
export function OrderRiskCard({ orderId }: { orderId: string }) {
  const { user } = useAuth();
  const canView = hasPermission(user, 'security:view');
  const canEdit = hasPermission(user, 'security:edit');
  const [risk, setRisk] = useState<OrderAssessment | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocking, setBlocking] = useState(false);

  useEffect(() => {
    if (!canView) {
      return undefined;
    }
    let cancelled = false;
    getOrderAssessment(orderId)
      .then((data) => !cancelled && setRisk(data))
      .catch((err) => toast.error(getApiErrorMessage(err, 'Could not load the risk check')));
    return () => {
      cancelled = true;
    };
  }, [orderId, canView]);

  if (!risk) {
    return null;
  }

  const decide = async (decision: 'APPROVED' | 'REJECTED') => {
    setBusy(true);
    try {
      setRisk(await reviewOrder(orderId, decision));
      toast.success(
        decision === 'APPROVED'
          ? 'Marked safe'
          : 'Marked as fraud. Use Update Status to cancel the order.',
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the decision'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bento-card mb-6 p-5 sm:p-6">
      <SectionHeader
        title="Fraud risk"
        className="mb-4"
        action={
          <>
            <RiskPill level={risk.level} score={risk.score} />
            {risk.reviewStatus !== 'NOT_REQUIRED' && <ReviewPill status={risk.reviewStatus} />}
          </>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-4 text-sm text-gray-600">
        <div className="space-y-1">
          {risk.reasons.length === 0 && <p>Nothing unusual about this order.</p>}
          {risk.reasons.map((r) => (
            <p key={r.rule}>{`${r.detail} (+${r.points})`}</p>
          ))}
          {risk.reviewStatus === 'PENDING' && risk.reviewNote && <p>{risk.reviewNote}</p>}
          {risk.reviewedByName && <p>Reviewed by {risk.reviewedByName}</p>}
          <p className="text-xs text-gray-500">
            IP address {risk.ipAddress ?? 'unknown'}
            {risk.captchaPassed && ' · CAPTCHA passed'}
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {risk.reviewStatus === 'PENDING' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide('APPROVED')}
                  className="btn btn-soft btn-sm"
                >
                  Mark safe
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide('REJECTED')}
                  className="btn btn-danger-soft btn-sm"
                >
                  Mark as fraud
                </button>
              </>
            )}
            <button type="button" onClick={() => setBlocking(true)} className="btn btn-soft btn-sm">
              Block this phone
            </button>
          </div>
        )}
      </div>
      {blocking && (
        <BlockDialog
          type="PHONE"
          value={risk.phone}
          onClose={() => setBlocking(false)}
          onSaved={() => undefined}
        />
      )}
    </section>
  );
}
