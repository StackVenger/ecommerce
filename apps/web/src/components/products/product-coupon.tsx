'use client';

import { Check, Copy, BadgePercent } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { useAuthHref } from '@/lib/auth-redirect';
import { copyTextToClipboard } from '@/lib/clipboard';
import { couponOfferLabel, slugFromHref, useProductCoupon } from '@/lib/product-coupons';
import { cn } from '@/lib/utils';

/** Small "Coupon ৳100 off" tag for a product card; nothing if the product has none. */
export function ProductCouponTag({ href, className }: { href: string; className?: string }) {
  const offer = useProductCoupon(slugFromHref(href));
  if (!offer) {
    return null;
  }
  return (
    <p
      className={cn(
        'mt-1.5 inline-flex max-w-full items-center gap-1 self-start border border-dashed border-emerald-500/60 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400',
        className,
      )}
      title={`Use code ${offer.code} at checkout`}
    >
      <BadgePercent className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">Coupon {couponOfferLabel(offer)}</span>
    </p>
  );
}

/** Coupon box on the product page: the code with a copy button. */
export function ProductCouponBox({ productId }: { productId: string }) {
  const offer = useProductCoupon(productId);
  const { isAuthenticated } = useAuth();
  const loginHref = useAuthHref('/login');
  const [copied, setCopied] = useState(false);
  if (!offer) {
    return null;
  }

  const copy = async () => {
    if (await copyTextToClipboard(offer.code)) {
      setCopied(true);
      toast.success(`Code ${offer.code} copied`);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const conditions = [
    offer.type === 'PERCENTAGE' && offer.maxDiscount ? `up to ৳${offer.maxDiscount}` : null,
    offer.minOrderAmount
      ? `when you buy ৳${offer.minOrderAmount.toLocaleString('en-US')} or more of this product`
      : null,
    offer.expiresAt
      ? `until ${new Date(offer.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
      : null,
  ].filter(Boolean);

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-emerald-500/60 bg-emerald-50/70 px-4 py-3 dark:bg-emerald-500/10">
      <BadgePercent className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          {couponOfferLabel(offer)} this product with a coupon
        </p>
        <p className="mt-0.5 text-xs text-emerald-700/90 dark:text-emerald-400/90">
          {conditions.length > 0 && <>{conditions.join(' · ')}. </>}
          {isAuthenticated ? (
            'Apply the code at checkout.'
          ) : (
            <>
              <Link href={loginHref} className="font-medium underline underline-offset-2">
                Sign in
              </Link>{' '}
              to use it at checkout.
            </>
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={copy}
        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3 py-1.5 font-mono text-sm font-bold tracking-wider text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white dark:bg-transparent"
        aria-label={`Copy coupon code ${offer.code}`}
      >
        {offer.code}
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
