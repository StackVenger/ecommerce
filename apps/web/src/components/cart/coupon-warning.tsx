import { AlertTriangle } from 'lucide-react';

/** The cart's coupon when it gives no discount, with the reason and a way to remove it. */
export function CouponWarning({
  code,
  message,
  disabled,
  onRemove,
}: {
  code: string;
  message: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold">Coupon {code} is not applied</p>
        <p className="mt-0.5 break-words text-[13px]">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        className="shrink-0 text-xs font-semibold text-rose-600 hover:underline disabled:opacity-50"
      >
        Remove
      </button>
    </div>
  );
}
