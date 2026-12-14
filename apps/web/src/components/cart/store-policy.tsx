'use client';

import { createContext, useContext } from 'react';

/**
 * Store rules the cart needs in the browser (from admin settings, loaded on
 * the server in the root layout): the free-delivery amount and whether tax
 * is charged.
 */
export interface StorePolicy {
  /** Free standard delivery from this goods total; null when free delivery is off. */
  freeShippingThreshold: number | null;
  taxEnabled: boolean;
  /** VAT is already in the product prices (nothing added at checkout). */
  vatIncluded?: boolean;
  vatPercent?: number;
}

const StorePolicyContext = createContext<StorePolicy>({
  freeShippingThreshold: null,
  taxEnabled: false,
});

export function StorePolicyProvider({
  value,
  children,
}: {
  value: StorePolicy;
  children: React.ReactNode;
}) {
  return <StorePolicyContext.Provider value={value}>{children}</StorePolicyContext.Provider>;
}

export function useStorePolicy(): StorePolicy {
  return useContext(StorePolicyContext);
}

const taka = (n: number) => `৳${Math.ceil(n).toLocaleString('en-IN')}`;

/**
 * "Add ৳X more for free delivery" with a progress bar, or "You've got free
 * delivery" once the cart qualifies. Judged on the goods total after any
 * coupon, as checkout does. Nothing when free delivery is off.
 */
export function FreeShippingProgress({
  goodsTotal,
  className,
}: {
  goodsTotal: number;
  className?: string;
}) {
  const { freeShippingThreshold: threshold } = useStorePolicy();
  if (threshold === null || threshold <= 0) {
    return null;
  }
  const left = Math.max(0, threshold - goodsTotal);
  const pct = Math.min(100, Math.round((goodsTotal / threshold) * 100));
  return (
    <div className={className} aria-live="polite">
      <p className="text-[13px] text-gray-700">
        {left > 0 ? (
          <>
            {'Add '}
            <span className="font-semibold text-gray-900">{taka(left)}</span>
            {' more for '}
            <span className="font-semibold text-emerald-600">free delivery</span>
          </>
        ) : (
          <span className="font-semibold text-emerald-600">🎉 You've got free delivery</span>
        )}
      </p>
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-200"
        role="progressbar"
        aria-label="Progress to free delivery"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className={`h-full rounded-full transition-all ${left > 0 ? 'bg-primary' : 'bg-emerald-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
