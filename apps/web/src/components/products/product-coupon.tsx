'use client';

import { Check, Copy, Megaphone, Tag } from 'lucide-react';
import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { useAuthHref } from '@/lib/auth-redirect';
import { copyTextToClipboard } from '@/lib/clipboard';
import {
  bestOffer,
  couponOfferLabel,
  couponShortLabel,
  slugFromHref,
  useProductCoupons,
  type ProductCouponOffer,
} from '@/lib/product-coupons';
import { cn } from '@/lib/utils';

/**
 * Short green coupon tag for a product photo ("50% off up to ৳800"), kept
 * apart from the product's own sale badge. Shows the coupon that saves the
 * most, and how many more there are. Nothing if the product has none.
 */
export function ProductCouponTag({
  href,
  price,
  small = false,
  className,
}: {
  href: string;
  price: number;
  small?: boolean;
  className?: string;
}) {
  const offers = useProductCoupons(slugFromHref(href));
  const offer = bestOffer(offers, price);
  if (!offer) {
    return null;
  }
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[6px] bg-[#19EDB5] font-bold leading-tight text-[#003D33] shadow-sm',
        small ? 'gap-1 px-1.5 py-0.5 text-[10px]' : 'gap-1.5 px-2 py-1 text-xs',
        className,
      )}
      title={`Use code ${offer.code} at checkout`}
    >
      <Tag
        className={cn('shrink-0 fill-current', small ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5')}
        aria-hidden="true"
      />
      <span className="sr-only">Coupon: </span>
      <span>{couponShortLabel(offer)}</span>
      {offers.length > 1 && <span className="shrink-0 opacity-75">+{offers.length - 1}</span>}
    </span>
  );
}

/** Ticket colours: the main part, and the stub (also behind the discount). */
const TICKET_COLOURS = [
  { main: '#C81E1E', stub: '#FBB41A', stubText: '#5B1A00' },
  { main: '#0369A1', stub: '#BAE6FD', stubText: '#0C4A6E' },
  { main: '#6D28D9', stub: '#FBCFE8', stubText: '#701A75' },
  { main: '#047857', stub: '#FDE68A', stubText: '#064E3B' },
  { main: '#1F2937', stub: '#FB923C', stubText: '#1F1300' },
];

/** Bites out of the left and right edges, like a torn-off ticket. */
const TICKET_EDGE =
  'radial-gradient(circle at 0 50%, transparent 3px, #000 3.5px) left / 51% 10px no-repeat round, ' +
  'radial-gradient(circle at 100% 50%, transparent 3px, #000 3.5px) right / 51% 10px no-repeat round';

/** Every coupon of a product, each as a ticket in its own colours. */
export function ProductCouponTickets({ productId }: { productId: string }) {
  const offers = useProductCoupons(productId);
  const { isAuthenticated } = useAuth();
  const loginHref = useAuthHref('/login');
  if (offers.length === 0) {
    return null;
  }
  return (
    <section className="my-5" aria-label="Coupons for this product">
      <p className="mb-2 text-[13px] text-gray-500">
        <span className="font-semibold text-gray-900">
          {offers.length === 1 ? 'Coupon' : `${offers.length} coupons`} for this product.
        </span>{' '}
        {isAuthenticated ? (
          'Enter a code at checkout.'
        ) : (
          <>
            <Link
              href={loginHref}
              className="font-medium text-primary underline underline-offset-2"
            >
              Sign in
            </Link>{' '}
            to use a code at checkout.
          </>
        )}
      </p>
      <ul className="space-y-2">
        {offers.map((offer, i) => (
          <li key={offer.code}>
            <CouponTicket offer={offer} colours={TICKET_COLOURS[i % TICKET_COLOURS.length]!} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function CouponTicket({
  offer,
  colours,
}: {
  offer: ProductCouponOffer;
  colours: (typeof TICKET_COLOURS)[number];
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (await copyTextToClipboard(offer.code)) {
      setCopied(true);
      toast.success(`Code ${offer.code} copied`);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const taka = (value: number) => `৳${value.toLocaleString('en-US')}`;
  const conditions = [
    offer.type === 'PERCENTAGE' && offer.maxDiscount ? `Up to ${taka(offer.maxDiscount)}` : null,
    offer.minOrderAmount ? `Min. spend ${taka(offer.minOrderAmount)}` : null,
    offer.expiresAt
      ? `Until ${new Date(offer.expiresAt).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'Asia/Dhaka',
        })}`
      : null,
  ].filter(Boolean);

  const edge: CSSProperties = { mask: TICKET_EDGE, WebkitMask: TICKET_EDGE };
  const stub: CSSProperties = { backgroundColor: colours.stub, color: colours.stubText };

  return (
    <div className="flex max-w-[420px]">
      <div
        className="flex min-w-0 flex-1 p-1.5 text-white [--cut:56px] sm:[--cut:76px]"
        style={{
          ...edge,
          background: `radial-gradient(circle at -14px 50%, ${colours.stub} var(--cut), ${colours.main} calc(var(--cut) + 0.5px))`,
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 border border-dashed border-white/50 py-1.5 pl-1 pr-1 sm:gap-5 sm:pl-2.5 sm:pr-2">
          <Megaphone
            className="h-6 w-6 shrink-0 -rotate-12 sm:h-8 sm:w-8"
            style={{ color: colours.main }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p
              className="inline-block whitespace-nowrap px-1.5 text-base font-extrabold uppercase leading-6 sm:text-lg sm:leading-6"
              style={stub}
            >
              {couponOfferLabel(offer)}
            </p>
            {conditions.length > 0 && (
              <p className="mt-1 text-[11px] leading-snug">{conditions.join(' · ')}</p>
            )}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={copy}
        className="flex w-[100px] shrink-0 sm:w-[116px] p-1.5 transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-900"
        style={{ ...edge, ...stub }}
        aria-label={`Copy coupon code ${offer.code}`}
      >
        <span className="flex w-full min-w-0 flex-col items-center justify-center border border-dashed border-current px-1 py-1">
          <span className="text-[9px] font-bold uppercase tracking-[0.2em]">Coupon</span>
          <span className="max-w-full break-all text-center font-mono text-xs font-bold sm:text-[13px] leading-tight">
            {offer.code}
          </span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold">
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </span>
        </span>
      </button>
    </div>
  );
}
