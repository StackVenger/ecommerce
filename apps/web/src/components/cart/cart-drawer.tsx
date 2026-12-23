'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Fragment, useState, useEffect } from 'react';

import { CouponSignInPrompt, useCouponNeedsSignIn } from '@/components/cart/coupon-sign-in';
import { CouponWarning } from '@/components/cart/coupon-warning';
import { FreeShippingProgress } from '@/components/cart/store-policy';
import { NumberInput } from '@/components/ui/number-input';
import { useCart } from '@/hooks/use-cart';
import { getApiErrorMessage } from '@/lib/api/errors';

import type { CartItem } from '@/lib/api/cart';

/**
 * Format price in BDT (Bangladeshi Taka).
 */
function formatPrice(amount: number): string {
  return `৳${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

// ──────────────────────────────────────────────────────────
// Quantity Selector
// ──────────────────────────────────────────────────────────

interface QuantitySelectorProps {
  itemId: string;
  quantity: number;
  maxStock: number;
}

function QuantitySelector({ itemId, quantity, maxStock }: QuantitySelectorProps) {
  const { updateItemQuantity, isUpdating, setTempQuantity } = useCart();
  const [inputValue, setInputValue] = useState<string>(quantity.toString());
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [initialQuantity, setInitialQuantity] = useState<number>(quantity);

  // Sync local input value with external quantity changes ONLY if the user is not actively typing
  useEffect(() => {
    if (!isFocused) {
      setInputValue(quantity.toString());
    }
  }, [quantity, isFocused]);

  const handleInputChange = (val: string) => {
    setInputValue(val);

    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      const clamped = Math.min(parsed, maxStock);
      setTempQuantity(itemId, clamped);
    } else {
      setTempQuantity(itemId, 0);
    }
  };

  const handleCommit = (valStr: string) => {
    const parsed = parseInt(valStr, 10);
    if (isNaN(parsed) || parsed < 1) {
      if (initialQuantity !== 1) {
        updateItemQuantity(itemId, 1);
      }
      setInputValue('1');
    } else if (parsed > maxStock) {
      if (initialQuantity !== maxStock) {
        updateItemQuantity(itemId, maxStock);
      }
      setInputValue(maxStock.toString());
    } else {
      if (initialQuantity !== parsed) {
        updateItemQuantity(itemId, parsed);
      }
      setInputValue(parsed.toString());
    }
    setTempQuantity(itemId, null);
  };

  const handleFocus = () => {
    setIsFocused(true);
    setInitialQuantity(quantity);
  };

  const handleBlur = () => {
    setIsFocused(false);
    handleCommit(inputValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      (e.target as HTMLInputElement).blur();
    }
  };

  return (
    <div className="flex items-center rounded-xl bg-gray-100 p-1">
      <button
        type="button"
        className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-600 transition-all hover:bg-card hover:text-gray-900 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
        disabled={quantity <= 1 || isUpdating}
        onClick={() => updateItemQuantity(itemId, quantity - 1)}
        aria-label="Decrease quantity"
      >
        <svg width="12" height="2" viewBox="0 0 12 2" fill="none">
          <path d="M0 1H12" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>

      <NumberInput
        whole
        value={inputValue}
        onValueChange={handleInputChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className="w-10 bg-transparent py-0.5 text-center text-sm font-black tabular-nums text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-lg"
        aria-label="Quantity"
      />

      <button
        type="button"
        className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-600 transition-all hover:bg-card hover:text-gray-900 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
        disabled={quantity >= maxStock || isUpdating}
        onClick={() => updateItemQuantity(itemId, quantity + 1)}
        aria-label="Increase quantity"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 0V12M0 6H12" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Cart Item Row
// ──────────────────────────────────────────────────────────

interface CartItemRowProps {
  item: CartItem;
}

function CartItemRow({ item }: CartItemRowProps) {
  const { removeItem, isUpdating } = useCart();
  const imageUrl = item.product.images?.[0]?.url || '/placeholder-product.png';

  return (
    <div className="group flex gap-4 border-b border-dashed border-foreground/[0.06] py-5 last:border-0">
      {/* Product image */}
      <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-2xl bg-gray-50">
        <Image
          src={imageUrl}
          alt={item.product.name}
          fill
          sizes="80px"
          quality={90}
          className="object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </div>

      {/* Product details */}
      <div className="flex flex-1 flex-col justify-between min-w-0">
        <div>
          <Link
            href={`/products/${item.product.slug}`}
            className="line-clamp-2 text-sm font-bold text-gray-900 transition-colors hover:text-primary"
          >
            {item.product.name}
          </Link>

          {item.variant && Object.keys(item.variant.options).length > 0 && (
            <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-gray-400">
              {Object.entries(item.variant.options)
                .map(([k, v]) => `${k}: ${v}`)
                .join(' · ')}
            </p>
          )}

          <p className="mt-1 text-xs font-black text-primary">{formatPrice(item.price)}</p>
        </div>

        <div className="mt-2 flex items-center justify-between">
          <QuantitySelector
            itemId={item.id}
            quantity={item.quantity}
            maxStock={item.variant ? item.variant.quantity : item.product.stock}
          />

          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-all hover:bg-rose-50 hover:text-rose-500 disabled:opacity-40"
            disabled={isUpdating}
            onClick={() => removeItem(item.id)}
            aria-label={`Remove ${item.product.name}`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
          </button>
        </div>
      </div>

      {/* Line total */}
      <div className="flex-shrink-0 text-sm font-black tabular-nums tracking-tight text-gray-900">
        {formatPrice(item.lineTotal)}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Empty Cart State
// ──────────────────────────────────────────────────────────

/**
 * Coupon box in the drawer footer: a small "Have a coupon code?" link that
 * opens an input, or, once applied, the coupon with a Remove button. Uses
 * the same cart actions as the cart and checkout pages, so the discount
 * carries through to checkout.
 */
function DrawerCoupon() {
  const { cart, applyCoupon, removeCoupon, isUpdating } = useCart();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const needsSignIn = useCouponNeedsSignIn();

  if (!cart) {
    return null;
  }

  if (needsSignIn) {
    return <CouponSignInPrompt className="text-[13px]" />;
  }

  if (cart.couponCode && cart.couponMessage) {
    return (
      <CouponWarning
        code={cart.couponCode}
        message={cart.couponMessage}
        disabled={isUpdating}
        onRemove={() => void removeCoupon().catch(() => undefined)}
      />
    );
  }

  if (cart.couponCode) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-50 px-4 py-2.5 text-sm">
        <span className="min-w-0 truncate font-medium text-emerald-700">
          Coupon <strong>{cart.couponCode}</strong> applied
          {cart.discount > 0 && <> · -{formatPrice(cart.discount)}</>}
        </span>
        <button
          type="button"
          onClick={() => void removeCoupon().catch(() => undefined)}
          disabled={isUpdating}
          className="shrink-0 text-xs font-black text-rose-600 hover:underline disabled:opacity-50"
        >
          Remove
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-bold text-brand-700 hover:underline"
      >
        Have a coupon code?
      </button>
    );
  }

  const apply = async () => {
    const value = code.trim();
    if (!value) {
      return;
    }
    setError(null);
    try {
      await applyCoupon(value);
      setCode('');
      setOpen(false);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Invalid or expired coupon code'));
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void apply();
      }}
    >
      <div className="flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/\s/g, ''));
            setError(null);
          }}
          placeholder="Coupon code"
          aria-label="Coupon code"
          aria-invalid={Boolean(error)}
          autoComplete="off"
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          className="field-input h-10 min-w-0 flex-1 uppercase"
        />
        <button
          type="submit"
          disabled={!code.trim() || isUpdating}
          className="btn btn-primary h-10 px-4"
        >
          {isUpdating ? 'Applying…' : 'Apply'}
        </button>
      </div>
      {error && (
        <p className="field-error mt-1.5" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function EmptyCartState() {
  const { closeCart } = useCart();

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="64"
        height="64"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mb-6 text-brand-500"
      >
        <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 01-8 0" />
      </svg>

      <h3 className="mb-1 text-lg font-black tracking-tight text-gray-900">Your cart is empty</h3>
      <p className="mb-6 text-sm font-medium text-gray-500">
        Looks like you haven&apos;t added anything to your cart yet.
      </p>

      <button type="button" onClick={closeCart} className="btn btn-primary">
        Continue Shopping
      </button>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Cart Drawer (slide-over from right)
// ──────────────────────────────────────────────────────────

/**
 * Cart drawer component that slides in from the right side.
 *
 * Displays all cart items with quantity selectors, subtotal,
 * and a checkout button. Supports optimistic updates for
 * a snappy user experience.
 */
export function CartDrawer() {
  const { cart, isOpen, closeCart, isLoading, itemCount } = useCart();

  // Freeze the page behind the open drawer so scrolling the drawer never
  // scrolls the site. Pad by the scrollbar width so the page doesn't shift.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const { body, documentElement: html } = document;
    const prev = {
      body: body.style.overflow,
      html: html.style.overflow,
      pad: body.style.paddingRight,
    };
    const scrollbar = window.innerWidth - html.clientWidth;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (scrollbar > 0) {
      body.style.paddingRight = `${scrollbar}px`;
    }
    return () => {
      html.style.overflow = prev.html;
      body.style.overflow = prev.body;
      body.style.paddingRight = prev.pad;
    };
  }, [isOpen]);

  return (
    <Fragment>
      {/* Backdrop overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm transition-opacity"
          onClick={closeCart}
          aria-hidden="true"
        />
      )}

      {/* Slide-over panel */}
      <div
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-card shadow-2xl transition-[transform,visibility] sm:inset-y-3 sm:right-3 sm:rounded-[2rem] duration-300 ease-in-out ${
          isOpen ? 'visible translate-x-0' : 'invisible translate-x-[calc(100%+1.5rem)]'
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="Shopping cart"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pb-4 pt-6">
          <h2 className="flex items-center gap-3 text-xl font-black tracking-tight text-gray-900">
            Shopping Cart
            {itemCount > 0 && (
              <span className="rounded-lg bg-gray-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-gray-500">
                ({itemCount} {itemCount === 1 ? 'item' : 'items'})
              </span>
            )}
          </h2>

          <button
            type="button"
            className="btn-icon h-10 w-10 bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-900"
            onClick={closeCart}
            aria-label="Close cart"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Loading state */}
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-gray-100 border-t-primary" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <EmptyCartState />
        ) : (
          <Fragment>
            {/* Items list (scrollable) */}
            <div className="scrollbar-thin flex-1 overflow-y-auto overscroll-contain px-6">
              {cart.items.map((item) => (
                <CartItemRow key={item.id} item={item} />
              ))}
            </div>

            {/* Footer with subtotal and checkout */}
            <div className="space-y-4 border-t-2 border-dashed border-foreground/[0.06] px-6 pb-6 pt-5">
              {/* How far from free delivery */}
              <FreeShippingProgress goodsTotal={Math.max(0, cart.subtotal - cart.discount)} />

              {/* Coupon: apply here, or see / remove the applied one */}
              <DrawerCoupon />

              {/* Subtotal */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm font-bold text-gray-500">
                  <span>Subtotal</span>
                  <span className="font-black tabular-nums text-gray-900">
                    {formatPrice(cart.subtotal)}
                  </span>
                </div>

                {cart.discount > 0 && (
                  <div className="flex items-center justify-between text-sm font-bold text-emerald-600">
                    <span>Discount</span>
                    <span>-{formatPrice(cart.discount)}</span>
                  </div>
                )}

                <div className="!mt-4 flex items-center justify-between rounded-2xl border border-brand-100 bg-brand-50 p-4">
                  <span className="text-sm font-bold text-brand-700">Total</span>
                  <span className="text-2xl font-black tabular-nums tracking-tighter text-brand-700">
                    {formatPrice(cart.total)}
                  </span>
                </div>
              </div>

              {/* Shipping notice */}
              <p className="text-center text-xs font-medium text-gray-400">
                Delivery charge is worked out from your district at checkout
              </p>

              {/* Checkout button */}
              <Link
                href="/checkout"
                onClick={closeCart}
                className="btn btn-primary btn-lg w-full uppercase tracking-widest"
              >
                Proceed to Checkout
              </Link>

              {/* Continue shopping link */}
              <button
                type="button"
                onClick={closeCart}
                className="block w-full text-center text-sm font-bold text-gray-500 transition-colors hover:text-gray-900"
              >
                or Continue Shopping
              </button>
            </div>
          </Fragment>
        )}
      </div>
    </Fragment>
  );
}
