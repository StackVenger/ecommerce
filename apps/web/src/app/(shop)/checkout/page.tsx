'use client';

import { Loader2, MapPin, ShoppingBag, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { toast } from 'sonner';

import { AddressForm } from '@/components/account/address-form';
import { useCheckoutSettings } from '@/components/checkout/checkout-settings';
import { EmptyState, PageHeader } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { useCart } from '@/hooks/use-cart';
import {
  getAddresses,
  createAddress,
  type Address,
  type CreateAddressData,
} from '@/lib/api/addresses';
import { getSessionId } from '@/lib/api/cart';
import { getApiErrorMessage } from '@/lib/api/errors';
import {
  placeOrder,
  calculateShipping,
  type PlaceOrderPayload,
  type ShippingMethod,
  type ShippingZone,
} from '@/lib/api/orders';
import { formatAddressLocality, TRACK_CONTACT_KEY } from '@/lib/orders/format';

// ──────────────────────────────────────────────────────────
// Bangladesh Divisions and Districts
// ──────────────────────────────────────────────────────────

const BD_DIVISIONS: Record<string, string[]> = {
  Barishal: ['Barguna', 'Barishal', 'Bhola', 'Jhalokati', 'Patuakhali', 'Pirojpur'],
  Chattogram: [
    'Bandarban',
    'Brahmanbaria',
    'Chandpur',
    'Chattogram',
    'Comilla',
    "Cox's Bazar",
    'Feni',
    'Khagrachhari',
    'Lakshmipur',
    'Noakhali',
    'Rangamati',
  ],
  Dhaka: [
    'Dhaka',
    'Faridpur',
    'Gazipur',
    'Gopalganj',
    'Kishoreganj',
    'Madaripur',
    'Manikganj',
    'Munshiganj',
    'Narayanganj',
    'Narsingdi',
    'Rajbari',
    'Shariatpur',
    'Tangail',
  ],
  Khulna: [
    'Bagerhat',
    'Chuadanga',
    'Jessore',
    'Jhenaidah',
    'Khulna',
    'Kushtia',
    'Magura',
    'Meherpur',
    'Narail',
    'Satkhira',
  ],
  Mymensingh: ['Jamalpur', 'Mymensingh', 'Netrokona', 'Sherpur'],
  Rajshahi: [
    'Bogura',
    'Chapainawabganj',
    'Joypurhat',
    'Naogaon',
    'Natore',
    'Nawabganj',
    'Pabna',
    'Rajshahi',
    'Sirajganj',
  ],
  Rangpur: [
    'Dinajpur',
    'Gaibandha',
    'Kurigram',
    'Lalmonirhat',
    'Nilphamari',
    'Panchagarh',
    'Rangpur',
    'Thakurgaon',
  ],
  Sylhet: ['Habiganj', 'Moulvibazar', 'Sunamganj', 'Sylhet'],
};

// ──────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────

const CHECKOUT_STEPS = [
  { id: 'address', label: 'Address', icon: '📍' },
  { id: 'shipping', label: 'Shipping', icon: '🚚' },
  { id: 'payment', label: 'Payment', icon: '💳' },
  { id: 'review', label: 'Review', icon: '✅' },
] as const;

type StepId = (typeof CHECKOUT_STEPS)[number]['id'];

type PaymentMethodType = 'CARD' | 'COD' | 'BKASH' | 'NAGAD';

interface GuestInfo {
  fullName: string;
  email: string;
  phone: string;
}

interface GuestAddress {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  division: string;
  district: string;
  area: string;
  postalCode: string;
}

interface CheckoutData {
  addressId: string | null;
  shippingMethodId: string | null;
  shippingCost: number;
  paymentMethod: PaymentMethodType | null;
  couponCode: string | null;
  // Guest fields
  guestInfo: GuestInfo;
  guestAddress: GuestAddress;
}

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

function formatPrice(amount: number): string {
  return `৳${amount.toLocaleString('en-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

// ──────────────────────────────────────────────────────────
// Stepper Component
// ──────────────────────────────────────────────────────────

interface StepperProps {
  currentStep: StepId;
  completedSteps: StepId[];
  onStepClick: (step: StepId) => void;
}

function Stepper({ currentStep, completedSteps, onStepClick }: StepperProps) {
  return (
    <nav
      aria-label="Checkout progress"
      className="mb-6 rounded-[1.75rem] border border-foreground/[0.04] bg-card p-3 shadow-bento sm:mb-8 sm:p-4"
    >
      <ol className="flex items-center justify-between">
        {CHECKOUT_STEPS.map((step, index) => {
          const isCurrent = step.id === currentStep;
          const isCompleted = completedSteps.includes(step.id);
          const isClickable = isCompleted || isCurrent;

          return (
            <li key={step.id} className="flex items-center flex-1">
              <button
                type="button"
                onClick={() => isClickable && onStepClick(step.id)}
                disabled={!isClickable}
                aria-current={isCurrent ? 'step' : undefined}
                className={`group flex w-full flex-col items-center gap-2 ${
                  isClickable ? 'cursor-pointer' : 'cursor-not-allowed'
                }`}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-black tabular-nums transition-all ${
                    isCurrent
                      ? 'bg-primary text-white shadow-brand-glow ring-4 ring-primary/15'
                      : isCompleted
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-gray-100 text-gray-400'
                  }`}
                >
                  {isCompleted ? (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    index + 1
                  )}
                </div>

                <span
                  className={`text-[10px] font-black uppercase tracking-widest ${
                    isCurrent ? 'text-gray-900' : isCompleted ? 'text-emerald-600' : 'text-gray-400'
                  }`}
                >
                  {step.label}
                </span>
              </button>

              {index < CHECKOUT_STEPS.length - 1 && (
                <div
                  className={`mx-2 mt-[-1.5rem] hidden h-1 flex-1 rounded-full sm:block ${
                    isCompleted ? 'bg-emerald-400' : 'bg-gray-100'
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ──────────────────────────────────────────────────────────
// Order Summary Sidebar
// ──────────────────────────────────────────────────────────

interface OrderSummaryProps {
  subtotal: number;
  discount: number;
  shippingCost: number | null;
  total: number;
  itemCount: number;
  /** Rate-card cost before free-shipping kicks in; used for the strike-through. */
  shippingBaseCost?: number | null;
}

function OrderSummary({
  subtotal,
  discount,
  shippingCost,
  shippingBaseCost,
  total,
  itemCount,
}: OrderSummaryProps) {
  const isFreeShipping = shippingCost === 0 && (shippingBaseCost ?? 0) > 0;
  return (
    <div className="bento-card sticky top-24 p-6 sm:p-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h2 className="section-title">Order Summary</h2>
        <span className="pill pill-neutral">
          {itemCount} {itemCount === 1 ? 'Item' : 'Items'}
        </span>
      </div>

      <div className="space-y-3 text-sm">
        <div className="flex justify-between gap-3">
          <span className="font-bold text-gray-500">
            Subtotal ({itemCount} {itemCount === 1 ? 'item' : 'items'})
          </span>
          <span className="font-black tabular-nums text-gray-900">{formatPrice(subtotal)}</span>
        </div>

        {discount > 0 && (
          <div className="flex justify-between gap-3">
            <span className="font-bold text-emerald-600">Discount</span>
            <span className="font-black tabular-nums text-emerald-600">
              -{formatPrice(discount)}
            </span>
          </div>
        )}

        <div className="flex justify-between gap-3">
          <span className="font-bold text-gray-500">Shipping</span>
          {shippingCost === null ? (
            <span className="text-xs font-bold italic text-gray-400">Calculated next</span>
          ) : isFreeShipping ? (
            <span className="flex items-baseline gap-2 font-black">
              <span className="text-xs text-gray-400 line-through">
                {formatPrice(shippingBaseCost ?? 0)}
              </span>
              <span className="uppercase tracking-tight text-emerald-600">Free</span>
            </span>
          ) : shippingCost === 0 ? (
            <span className="font-black uppercase tracking-tight text-emerald-600">Free</span>
          ) : (
            <span className="font-black tabular-nums text-gray-900">
              {formatPrice(shippingCost)}
            </span>
          )}
        </div>
      </div>

      <div className="my-6">
        <CheckoutCouponInput />
      </div>

      <div className="border-t-2 border-dashed border-gray-200 pt-6">
        <div className="flex items-center justify-between gap-3 rounded-[1.25rem] border border-primary/10 bg-primary/5 p-4">
          <span className="text-sm font-black text-brand-700">Final Total</span>
          <span className="text-2xl font-black tabular-nums tracking-tighter text-brand-700">
            {formatPrice(total)}
          </span>
        </div>
        <p className="mt-2 text-right text-[10px] font-bold uppercase tracking-wider text-gray-400">
          BDT ৳ (Bangladeshi Taka)
        </p>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Checkout Coupon Input
// ──────────────────────────────────────────────────────────

function CheckoutCouponInput() {
  const { cart, applyCoupon, removeCoupon, isUpdating } = useCart();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleApply = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await applyCoupon(trimmed);
      setCode('');
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message)
          : 'Failed to apply coupon';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  if (cart?.couponCode) {
    return (
      <div className="rounded-[1.25rem] bg-emerald-50 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-black text-emerald-700">
              Coupon &quot;{cart.couponCode}&quot; applied
            </p>
            {cart.discount > 0 && (
              <p className="mt-0.5 text-[11px] font-bold text-emerald-600">
                You save {formatPrice(cart.discount)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={removeCoupon}
            disabled={isUpdating}
            className="btn btn-sm bg-card text-emerald-700 shadow-sm hover:text-rose-600"
          >
            Remove
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="field-label">Have a coupon?</p>
      <div className="flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            if (error) {
              setError(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApply();
            }
          }}
          placeholder="Enter code"
          aria-label="Coupon code"
          className="field-input min-w-0 flex-1 font-bold uppercase tracking-wider"
        />
        <button
          type="button"
          onClick={handleApply}
          disabled={!code.trim() || busy || isUpdating}
          className="btn btn-dark"
        >
          {busy ? 'Applying…' : 'Apply'}
        </button>
      </div>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Guest Contact Info Form
// ──────────────────────────────────────────────────────────

interface GuestInfoFormProps {
  guestInfo: GuestInfo;
  onChange: (info: GuestInfo) => void;
  errors?: Record<string, string>;
}

function GuestInfoForm({ guestInfo, onChange, errors }: GuestInfoFormProps) {
  return (
    <div className="bento-tile mb-6 p-5 sm:p-6">
      <div className="mb-3 flex items-center gap-3">
        <div className="icon-tile h-10 w-10 rounded-xl bg-amber-50 text-amber-500">
          <UserRound className="h-5 w-5" strokeWidth={2.25} />
        </div>
        <div>
          <h3 className="text-base font-black tracking-tight text-gray-900">Guest Checkout</h3>
          <p className="eyebrow mt-0.5">Contact details</p>
        </div>
      </div>
      <p className="mb-5 text-sm font-medium text-gray-500">
        We&apos;ll call this number to confirm your order and arrange delivery. Email is optional
        and only used for order updates.
      </p>

      <div className="space-y-4">
        <div>
          <label htmlFor="guestName" className="field-label">
            Full Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="guestName"
            type="text"
            value={guestInfo.fullName}
            onChange={(e) => onChange({ ...guestInfo, fullName: e.target.value })}
            className={`field-input ${
              errors?.fullName
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
            placeholder="Your full name"
          />
          {errors?.fullName && <p className="field-error">{errors.fullName}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="guestEmail" className="field-label">
              Email <span className="font-medium text-gray-400">(optional)</span>
            </label>
            <input
              id="guestEmail"
              type="email"
              value={guestInfo.email}
              onChange={(e) => onChange({ ...guestInfo, email: e.target.value })}
              className={`field-input ${
                errors?.email
                  ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                  : ''
              }`}
              placeholder="you@example.com"
            />
            {errors?.email && <p className="field-error">{errors.email}</p>}
          </div>
          <div>
            <label htmlFor="guestPhone" className="field-label">
              Mobile Number <span className="text-rose-500">*</span>
            </label>
            <input
              id="guestPhone"
              type="tel"
              value={guestInfo.phone}
              onChange={(e) => onChange({ ...guestInfo, phone: e.target.value })}
              className={`field-input ${
                errors?.phone
                  ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                  : ''
              }`}
              placeholder="+880 1XXX-XXXXXX"
            />
            {errors?.phone && <p className="field-error">{errors.phone}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Guest Address Form (Inline)
// ──────────────────────────────────────────────────────────

interface GuestAddressFormProps {
  address: GuestAddress;
  onChange: (address: GuestAddress) => void;
  errors?: Record<string, string>;
}

function GuestAddressForm({ address, onChange, errors }: GuestAddressFormProps) {
  const districts = address.division ? BD_DIVISIONS[address.division] || [] : [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="shipName" className="field-label">
            Recipient Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="shipName"
            type="text"
            required
            value={address.fullName}
            onChange={(e) => onChange({ ...address, fullName: e.target.value })}
            className={`field-input ${
              errors?.addressFullName
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
            placeholder="Recipient full name"
          />
          {errors?.addressFullName && <p className="field-error">{errors.addressFullName}</p>}
        </div>
        <div>
          <label htmlFor="shipPhone" className="field-label">
            Phone <span className="text-rose-500">*</span>
          </label>
          <input
            id="shipPhone"
            type="tel"
            required
            value={address.phone}
            onChange={(e) => onChange({ ...address, phone: e.target.value })}
            className={`field-input ${
              errors?.addressPhone
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
            placeholder="+880 1XXX-XXXXXX"
          />
          {errors?.addressPhone && <p className="field-error">{errors.addressPhone}</p>}
        </div>
      </div>

      <div>
        <label htmlFor="shipAddr1" className="field-label">
          Street Address <span className="text-rose-500">*</span>
        </label>
        <input
          id="shipAddr1"
          type="text"
          required
          value={address.addressLine1}
          onChange={(e) => onChange({ ...address, addressLine1: e.target.value })}
          className={`field-input ${
            errors?.addressLine1
              ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
              : ''
          }`}
          placeholder="House no., road, area"
        />
        {errors?.addressLine1 && <p className="field-error">{errors.addressLine1}</p>}
      </div>

      <div>
        <label htmlFor="shipAddr2" className="field-label">
          Apartment, Suite, etc. <span className="text-gray-400">(optional)</span>
        </label>
        <input
          id="shipAddr2"
          type="text"
          value={address.addressLine2}
          onChange={(e) => onChange({ ...address, addressLine2: e.target.value })}
          className="field-input"
          placeholder="Apartment, suite, floor"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="shipDivision" className="field-label">
            Division <span className="text-rose-500">*</span>
          </label>
          <select
            id="shipDivision"
            required
            value={address.division}
            onChange={(e) => onChange({ ...address, division: e.target.value, district: '' })}
            className={`field-input ${
              errors?.division
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
          >
            <option value="">Select Division</option>
            {Object.keys(BD_DIVISIONS).map((div) => (
              <option key={div} value={div}>
                {div}
              </option>
            ))}
          </select>
          {errors?.division && <p className="field-error">{errors.division}</p>}
        </div>
        <div>
          <label htmlFor="shipDistrict" className="field-label">
            District <span className="text-rose-500">*</span>
          </label>
          <select
            id="shipDistrict"
            required
            value={address.district}
            onChange={(e) => onChange({ ...address, district: e.target.value })}
            disabled={!address.division}
            className={`field-input disabled:cursor-not-allowed ${
              errors?.district
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
          >
            <option value="">Select District</option>
            {districts.map((dist) => (
              <option key={dist} value={dist}>
                {dist}
              </option>
            ))}
          </select>
          {errors?.district && <p className="field-error">{errors.district}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="shipArea" className="field-label">
            Area / Town <span className="text-rose-500">*</span>
          </label>
          <input
            id="shipArea"
            type="text"
            required
            value={address.area}
            onChange={(e) => onChange({ ...address, area: e.target.value })}
            className={`field-input ${
              errors?.area
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
            placeholder="Area or town"
          />
          {errors?.area && <p className="field-error">{errors.area}</p>}
        </div>
        <div>
          <label htmlFor="shipPostal" className="field-label">
            Postal Code <span className="text-rose-500">*</span>
          </label>
          <input
            id="shipPostal"
            type="text"
            required
            value={address.postalCode}
            onChange={(e) => onChange({ ...address, postalCode: e.target.value })}
            className={`field-input ${
              errors?.postalCode
                ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:border-rose-400 focus:ring-rose-500/10'
                : ''
            }`}
            placeholder="1000"
          />
          {errors?.postalCode && <p className="field-error">{errors.postalCode}</p>}
        </div>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Saved Address Card (for authenticated users)
// ──────────────────────────────────────────────────────────

interface AddressCardProps {
  address: Address;
  isSelected: boolean;
  onSelect: () => void;
}

function AddressCard({ address, isSelected, onSelect }: AddressCardProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`w-full rounded-[1.5rem] border-2 p-4 text-left transition-all sm:p-5 ${
        isSelected
          ? 'border-primary bg-brand-50/60 shadow-brand-glow'
          : 'border-foreground/[0.04] bg-card hover:border-foreground/[0.1] hover:shadow-bento-hover'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="pill pill-neutral">{address.label || 'Home'}</span>
            <p className="font-black text-gray-900">{address.fullName}</p>
          </div>
          <p className="mt-1.5 text-sm font-bold text-gray-600">{address.phone}</p>
          <p className="mt-1 text-sm font-medium text-gray-500">
            {address.addressLine1}
            {address.addressLine2 && `, ${address.addressLine2}`}
          </p>
          <p className="text-sm font-medium text-gray-500">
            {address.city}, {address.district}
            {address.division && `, ${address.division}`}
            {address.postalCode && ` ${address.postalCode}`}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {address.isDefault && <span className="pill pill-brand">Default</span>}
          <div
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
              isSelected ? 'border-primary' : 'border-gray-300'
            }`}
          >
            {isSelected && <div className="h-2.5 w-2.5 rounded-full bg-primary" />}
          </div>
        </div>
      </div>
    </button>
  );
}

// ──────────────────────────────────────────────────────────
// Shipping Method Card
// ──────────────────────────────────────────────────────────

interface ShippingMethodCardProps {
  method: ShippingMethod;
  isSelected: boolean;
  onSelect: () => void;
}

function ShippingMethodCard({ method, isSelected, onSelect }: ShippingMethodCardProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`w-full rounded-[1.5rem] border-2 p-4 text-left transition-all sm:p-5 ${
        isSelected
          ? 'border-primary bg-brand-50/60 shadow-brand-glow'
          : 'border-foreground/[0.04] bg-card hover:border-foreground/[0.1] hover:shadow-bento-hover'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <div
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
              isSelected ? 'border-primary' : 'border-gray-300'
            }`}
          >
            {isSelected && <div className="h-2.5 w-2.5 rounded-full bg-primary" />}
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="font-black text-gray-900">{method.name}</span>
              {method.isFree && <span className="pill pill-success">Free</span>}
            </div>
            <p className="mt-1 text-xs font-bold text-gray-500">
              Estimated delivery: {method.estimatedDays}
            </p>
            {!method.isFree && method.freeAbove > 0 && (
              <p className="mt-1 text-[11px] font-black text-brand-700">
                Free on orders above {formatPrice(method.freeAbove)}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 text-right">
          {method.isFree ? (
            <div className="flex items-baseline justify-end gap-2">
              <span className="text-xs font-bold text-gray-400 line-through">
                {formatPrice(method.baseCost)}
              </span>
              <span className="text-lg font-black uppercase tracking-tight text-emerald-600">
                Free
              </span>
            </div>
          ) : (
            <span className="text-lg font-black tabular-nums tracking-tighter text-gray-900">
              {formatPrice(method.cost)}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

// ──────────────────────────────────────────────────────────
// Payment Options
// ──────────────────────────────────────────────────────────

/** A random Idempotency-Key for one order attempt. */
function newAttemptKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethodType;
  name: string;
  description: string;
  badge?: string;
  disabled?: boolean;
}> = [
  // Cash on Delivery is the only live method. Online methods are listed so
  // customers know they are on the way, but cannot be chosen (the API
  // refuses them too).
  {
    id: 'COD',
    name: 'Cash on Delivery',
    description: 'Pay with cash when your order is delivered',
  },
  {
    id: 'BKASH',
    name: 'bKash',
    description: 'Pay using your bKash mobile wallet',
    badge: 'Coming Soon',
    disabled: true,
  },
  {
    id: 'NAGAD',
    name: 'Nagad',
    description: 'Pay using your Nagad mobile wallet',
    badge: 'Coming Soon',
    disabled: true,
  },
  {
    id: 'CARD',
    name: 'Credit / Debit Card',
    description: 'Visa, Mastercard and AMEX',
    badge: 'Coming Soon',
    disabled: true,
  },
];

// ──────────────────────────────────────────────────────────
// Checkout Login Form Component
// ──────────────────────────────────────────────────────────

function CheckoutLoginForm() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login({
        email,
        password,
        rememberMe: true,
      });
      toast.success('Welcome back!');
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Failed to sign in. Please try again.');
      setError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 max-w-md mx-auto py-2">
      {error && (
        <div className="rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm font-bold text-rose-700">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="checkoutEmail" className="field-label">
          Email Address <span className="text-rose-500">*</span>
        </label>
        <input
          id="checkoutEmail"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="field-input"
        />
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="checkoutPassword" className="field-label mb-0">
            Password <span className="text-rose-500">*</span>
          </label>
          <Link
            href="/forgot-password"
            className="text-xs font-bold text-brand-700 hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            Forgot password?
          </Link>
        </div>
        <input
          id="checkoutPassword"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          className="field-input"
        />
      </div>

      <button type="submit" disabled={isSubmitting} className="btn btn-primary btn-lg mt-2 w-full">
        {isSubmitting ? (
          <span className="flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.5} />
            Signing in...
          </span>
        ) : (
          'Sign In'
        )}
      </button>

      <p className="mt-4 text-center text-sm font-medium text-gray-500">
        Don&apos;t have an account?{' '}
        <Link
          href={`/register?redirect=${encodeURIComponent('/checkout')}`}
          className="font-bold text-brand-700 hover:underline"
        >
          Create one now
        </Link>
      </p>
    </form>
  );
}

// ──────────────────────────────────────────────────────────
// Checkout Page
// ──────────────────────────────────────────────────────────

export default function CheckoutPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { cart, refreshCart, isLoading: cartLoading } = useCart();

  const [currentStep, setCurrentStep] = useState<StepId>('address');
  const [completedSteps, setCompletedSteps] = useState<StepId[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const termsRef = useRef<HTMLInputElement>(null);
  // Synchronous guard: React state updates are async, so a fast double
  // click could otherwise send two POST /orders before isSubmitting renders.
  const submittingRef = useRef(false);
  // One key per order attempt: a retried or double submit returns the same order.
  const orderAttemptKey = useRef(newAttemptKey());
  const checkoutSettings = useCheckoutSettings();
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [checkoutMode, setCheckoutMode] = useState<'guest' | 'login'>('guest');

  const handleGuestInfoChange = (info: GuestInfo) => {
    setCheckoutData((prev) => ({ ...prev, guestInfo: info }));
    setValidationErrors((prev) => {
      const next = { ...prev };
      if (info.fullName !== checkoutData.guestInfo.fullName) {
        delete next.fullName;
      }
      if (info.email !== checkoutData.guestInfo.email) {
        delete next.email;
      }
      if (info.phone !== checkoutData.guestInfo.phone) {
        delete next.phone;
      }
      return next;
    });
  };

  const handleGuestAddressChange = (addr: GuestAddress) => {
    setCheckoutData((prev) => ({ ...prev, guestAddress: addr }));
    setValidationErrors((prev) => {
      const next = { ...prev };
      if (addr.fullName !== checkoutData.guestAddress.fullName) {
        delete next.addressFullName;
      }
      if (addr.phone !== checkoutData.guestAddress.phone) {
        delete next.addressPhone;
      }
      if (addr.addressLine1 !== checkoutData.guestAddress.addressLine1) {
        delete next.addressLine1;
      }
      if (addr.division !== checkoutData.guestAddress.division) {
        delete next.division;
      }
      if (addr.district !== checkoutData.guestAddress.district) {
        delete next.district;
      }
      if (addr.area !== checkoutData.guestAddress.area) {
        delete next.area;
      }
      if (addr.postalCode !== checkoutData.guestAddress.postalCode) {
        delete next.postalCode;
      }
      return next;
    });
  };

  // Saved addresses (authenticated users)
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);

  // Shipping methods
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const [shippingZone, setShippingZone] = useState<{ zone: ShippingZone; label: string } | null>(
    null,
  );
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState<string | null>(null);

  const [checkoutData, setCheckoutData] = useState<CheckoutData>({
    addressId: null,
    shippingMethodId: null,
    shippingCost: 0,
    paymentMethod: null,
    couponCode: null,
    guestInfo: { fullName: '', email: '', phone: '' },
    guestAddress: {
      fullName: '',
      phone: '',
      addressLine1: '',
      addressLine2: '',
      division: '',
      district: '',
      area: '',
      postalCode: '',
    },
  });

  const isGuest = !authLoading && !isAuthenticated;

  // Load saved addresses for authenticated users
  useEffect(() => {
    if (isAuthenticated) {
      setAddressesLoading(true);
      getAddresses()
        .then((addresses) => {
          setSavedAddresses(addresses);
          const defaultAddr = addresses.find((a) => a.isDefault);
          if (defaultAddr) {
            setCheckoutData((prev) => ({ ...prev, addressId: defaultAddr.id }));
          }
        })
        .catch(() => {})
        .finally(() => setAddressesLoading(false));
    }
  }, [isAuthenticated]);

  // Load shipping methods when address is selected or guest division changes
  const loadShipping = useCallback(async () => {
    setShippingLoading(true);
    try {
      const params: { addressId?: string; district?: string; subtotal?: number } = {};
      if (isGuest && checkoutData.guestAddress.district) {
        params.district = checkoutData.guestAddress.district;
      } else if (checkoutData.addressId) {
        params.addressId = checkoutData.addressId;
      } else {
        setShippingLoading(false);
        return false;
      }
      if (cart?.subtotal !== undefined && cart.subtotal !== null) {
        // Free delivery is judged on the goods total after any coupon,
        // the same figure the server uses.
        params.subtotal = Math.max(0, cart.subtotal - (cart.discount ?? 0));
      }
      const result = await calculateShipping(params);
      setShippingError(null);
      setShippingMethods(result.methods);
      setShippingZone({ zone: result.zone, label: result.zoneLabel });
      // Re-price (or clear) a previously chosen method so the summary never
      // keeps a cost from an earlier address or cart total.
      setCheckoutData((prev) => {
        const still = result.methods.find((m) => m.id === prev.shippingMethodId);
        return still
          ? { ...prev, shippingCost: still.cost }
          : { ...prev, shippingMethodId: null, shippingCost: 0 };
      });
      return true;
    } catch {
      // Never invent rates here: a guessed zone/price would disagree with
      // what the server charges when the order is placed.
      setShippingMethods([]);
      setCheckoutData((prev) => ({ ...prev, shippingMethodId: null, shippingCost: 0 }));
      setShippingError('We could not load delivery options for this address. Please try again.');
      return false;
    } finally {
      setShippingLoading(false);
    }
  }, [isGuest, checkoutData.addressId, checkoutData.guestAddress.district, cart?.subtotal]);

  // Cart-derived values
  const subtotal = cart?.subtotal ?? 0;
  const discount = cart?.discount ?? 0;
  const itemCount = cart?.itemCount ?? 0;
  const cartItems = cart?.items ?? [];

  const orderSummary = useMemo(() => {
    const shipping = checkoutData.shippingMethodId ? checkoutData.shippingCost : null;
    const total = subtotal - discount + (shipping ?? 0);
    const chosen = checkoutData.shippingMethodId
      ? shippingMethods.find((m) => m.id === checkoutData.shippingMethodId)
      : undefined;
    return {
      subtotal,
      discount,
      shippingCost: shipping,
      shippingBaseCost: chosen?.baseCost ?? null,
      total,
      itemCount,
    };
  }, [
    subtotal,
    discount,
    checkoutData.shippingMethodId,
    checkoutData.shippingCost,
    itemCount,
    shippingMethods,
  ]);

  // Cash on Delivery follows the admin settings the API also enforces
  // (PAYMENT.enable_cod, and the limit only when the admin turned it on).
  const codBlockedReason = !checkoutSettings.enableCod
    ? 'Cash on Delivery is not available right now. Please contact us to place your order.'
    : checkoutSettings.maxCodAmount > 0 && orderSummary.total > checkoutSettings.maxCodAmount
      ? `Cash on Delivery is available for orders up to ${formatPrice(checkoutSettings.maxCodAmount)}. Your total is ${formatPrice(orderSummary.total)}. Please contact us to place this order.`
      : null;

  // COD is the only live method: pick it for the customer when allowed, and
  // drop it if it stops being allowed (e.g. the total passed the COD limit).
  useEffect(() => {
    if (codBlockedReason && checkoutData.paymentMethod === 'COD') {
      setCheckoutData((prev) => ({ ...prev, paymentMethod: null }));
    } else if (!codBlockedReason && checkoutData.paymentMethod === null) {
      setCheckoutData((prev) => ({ ...prev, paymentMethod: 'COD' }));
    }
  }, [codBlockedReason, checkoutData.paymentMethod]);

  // Validation for each step (Bangladeshi perspective)

  const validateAddressStep = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (isGuest) {
      // 1. Guest contact: name and mobile are required so the shop can
      // confirm the order (essential for Cash on Delivery). Email is optional.
      const guestName = checkoutData.guestInfo.fullName.trim();
      if (!guestName) {
        newErrors.fullName = 'Full name is required';
      } else {
        if (guestName.length < 3) {
          newErrors.fullName = 'Name must be at least 3 characters long';
        } else if (!/^[a-zA-Z\s.]+$/.test(guestName)) {
          newErrors.fullName = 'Name can only contain letters, spaces, and periods (.)';
        }
      }

      const guestEmail = checkoutData.guestInfo.email.trim();
      if (guestEmail) {
        if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(guestEmail)) {
          newErrors.email = 'Please enter a valid email address';
        }
      }

      const guestPhone = checkoutData.guestInfo.phone.trim();
      if (!guestPhone) {
        newErrors.phone = 'Mobile number is required';
      } else {
        const cleanPhone = guestPhone.replace(/[\s-]/g, '');
        if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(cleanPhone)) {
          newErrors.phone =
            'Please enter a valid 11-digit Bangladeshi mobile number (e.g., 017XXXXXXXX)';
        }
      }

      // 2. Guest Address Validation
      const addressName = checkoutData.guestAddress.fullName.trim();
      if (!addressName) {
        newErrors.addressFullName = 'Recipient name is required';
      } else if (addressName.length < 3) {
        newErrors.addressFullName = 'Recipient name must be at least 3 characters long';
      } else if (!/^[a-zA-Z\s.]+$/.test(addressName)) {
        newErrors.addressFullName =
          'Recipient name can only contain letters, spaces, and periods (.)';
      }

      const addressPhone = checkoutData.guestAddress.phone.trim();
      if (!addressPhone) {
        newErrors.addressPhone = 'Recipient phone number is required';
      } else {
        const cleanAddrPhone = addressPhone.replace(/[\s-]/g, '');
        if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(cleanAddrPhone)) {
          newErrors.addressPhone =
            'Please enter a valid 11-digit Bangladeshi mobile number (e.g., 017XXXXXXXX)';
        }
      }

      const addressLine1 = checkoutData.guestAddress.addressLine1.trim();
      if (!addressLine1) {
        newErrors.addressLine1 = 'Street address is required';
      } else if (addressLine1.length < 6) {
        newErrors.addressLine1 = 'Please enter a detailed street address (minimum 6 characters)';
      }

      if (!checkoutData.guestAddress.division) {
        newErrors.division = 'Division is required';
      }

      if (!checkoutData.guestAddress.district) {
        newErrors.district = 'District is required';
      }

      const area = checkoutData.guestAddress.area.trim();
      if (!area) {
        newErrors.area = 'Area/town is required';
      } else if (area.length < 3) {
        newErrors.area = 'Area/town must be at least 3 characters long';
      }

      const postalCode = checkoutData.guestAddress.postalCode.trim();
      if (!postalCode) {
        newErrors.postalCode = 'Postal code is required';
      } else if (!/^\d{4}$/.test(postalCode)) {
        newErrors.postalCode = 'Postal code in Bangladesh must be exactly 4 digits (e.g., 1209)';
      }
    } else {
      if (!checkoutData.addressId) {
        newErrors.addressId = 'Please select a shipping address';
      }
    }

    setValidationErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Step navigation
  const goToNextStep = () => {
    const currentIndex = CHECKOUT_STEPS.findIndex((s) => s.id === currentStep);
    const nextStep = CHECKOUT_STEPS[currentIndex + 1];
    if (currentIndex < CHECKOUT_STEPS.length - 1 && nextStep) {
      if (!completedSteps.includes(currentStep)) {
        setCompletedSteps((prev) => [...prev, currentStep]);
      }
      setCurrentStep(nextStep.id);
    }
  };

  const goToPreviousStep = () => {
    const currentIndex = CHECKOUT_STEPS.findIndex((s) => s.id === currentStep);
    const prevStep = CHECKOUT_STEPS[currentIndex - 1];
    if (currentIndex > 0 && prevStep) {
      setCurrentStep(prevStep.id);
    }
  };

  const handleStepClick = (stepId: StepId) => {
    setCurrentStep(stepId);
  };

  // Save a new address from the inline form on the checkout address step.
  // The new address is appended to the saved list and auto-selected — users
  // can manage (rename, delete, set default) it later from /account/addresses.
  const handleCreateAddress = async (data: CreateAddressData) => {
    setSavingAddress(true);
    try {
      const created = await createAddress(data);
      setSavedAddresses((prev) => [created, ...prev]);
      setCheckoutData((prev) => ({ ...prev, addressId: created.id }));
      setShowAddAddress(false);
      toast.success('Address saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save address'));
    } finally {
      setSavingAddress(false);
    }
  };

  // Handle address continue - load shipping
  const handleAddressContinue = async () => {
    if (!validateAddressStep()) {
      toast.error('Please correct the validation errors before continuing');
      return;
    }
    const ok = await loadShipping();
    if (!ok) {
      toast.error('Could not load delivery options. Please try again.');
      return;
    }
    goToNextStep();
  };

  // Handle shipping selection
  const handleSelectShipping = (methodId: string, cost: number) => {
    setCheckoutData((prev) => ({
      ...prev,
      shippingMethodId: methodId,
      shippingCost: cost,
    }));
  };

  // Handle place order
  const handlePlaceOrder = async () => {
    if (submittingRef.current) {
      return;
    }
    if (!termsAccepted) {
      setTermsError(true);
      termsRef.current?.focus();
      termsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!checkoutData.shippingMethodId) {
      toast.error('Please choose a delivery option.');
      setCurrentStep('shipping');
      return;
    }
    if (!checkoutData.paymentMethod) {
      toast.error('Please choose a payment method.');
      setCurrentStep('payment');
      return;
    }
    if (checkoutData.paymentMethod !== 'COD' || codBlockedReason) {
      toast.error(
        codBlockedReason ?? 'Online payment is coming soon. Please choose Cash on Delivery.',
      );
      setCurrentStep('payment');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const payload: PlaceOrderPayload = {
        shippingMethodId: checkoutData.shippingMethodId,
        paymentMethod: 'COD',
      };

      const appliedCoupon = cart?.couponCode ?? checkoutData.couponCode;
      if (appliedCoupon) {
        payload.couponCode = appliedCoupon;
      }

      if (isGuest) {
        if (checkoutData.guestInfo.fullName.trim() !== '') {
          payload.guestFullName = checkoutData.guestInfo.fullName.trim();
        }
        if (checkoutData.guestInfo.email.trim() !== '') {
          payload.guestEmail = checkoutData.guestInfo.email.trim();
        }
        if (checkoutData.guestInfo.phone.trim() !== '') {
          payload.guestPhone = checkoutData.guestInfo.phone.trim();
        }
        payload.shippingFullName = checkoutData.guestAddress.fullName;
        payload.shippingPhone = checkoutData.guestAddress.phone;
        payload.shippingAddressLine1 = checkoutData.guestAddress.addressLine1;
        payload.shippingAddressLine2 = checkoutData.guestAddress.addressLine2;
        payload.shippingDivision = checkoutData.guestAddress.division;
        payload.shippingDistrict = checkoutData.guestAddress.district;
        payload.shippingArea = checkoutData.guestAddress.area;
        payload.shippingPostalCode = checkoutData.guestAddress.postalCode;
      } else {
        payload.addressId = checkoutData.addressId!;
      }

      const sessionId = isGuest ? getSessionId() : undefined;
      const result = await placeOrder(payload, sessionId, orderAttemptKey.current);
      // The next order (after this one went through) gets a fresh key.
      orderAttemptKey.current = newAttemptKey();

      toast.success(`Order placed successfully! Order #${result.orderNumber}`);
      await refreshCart();

      if (isGuest) {
        // The tracker needs the phone too; hand it over without putting it in the URL.
        sessionStorage.setItem(TRACK_CONTACT_KEY, checkoutData.guestInfo.phone.trim());
        router.push(`/orders/track?orderNumber=${encodeURIComponent(result.orderNumber)}`);
      } else {
        router.push(`/account/orders`);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to place order. Please try again.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // Get the selected address details for review
  const selectedAddress = savedAddresses.find((a) => a.id === checkoutData.addressId);

  const reviewAddress = isGuest
    ? {
        name: checkoutData.guestAddress.fullName,
        phone: checkoutData.guestAddress.phone,
        line1: checkoutData.guestAddress.addressLine1,
        line2: checkoutData.guestAddress.addressLine2,
        area: checkoutData.guestAddress.area,
        district: checkoutData.guestAddress.district,
        division: checkoutData.guestAddress.division,
        postalCode: checkoutData.guestAddress.postalCode,
      }
    : selectedAddress
      ? {
          name: selectedAddress.fullName,
          phone: selectedAddress.phone,
          line1: selectedAddress.addressLine1,
          line2: selectedAddress.addressLine2 || '',
          area: selectedAddress.city,
          district: selectedAddress.district,
          division: selectedAddress.division || '',
          postalCode: selectedAddress.postalCode || '',
        }
      : null;

  const selectedShippingMethod = shippingMethods.find(
    (m) => m.id === checkoutData.shippingMethodId,
  );

  // ── Render Step Content ──────────────────────────────────

  const renderStepContent = () => {
    switch (currentStep) {
      case 'address':
        return (
          <div className="bento-card p-5 sm:p-8">
            <h2 className="section-title mb-1">
              {isGuest ? 'Contact & Shipping Address' : 'Shipping Address'}
            </h2>
            <p className="page-subtitle mb-6">
              {isGuest
                ? 'Enter your contact details and delivery address'
                : 'Select or add a delivery address'}
            </p>

            {/* Mode Selector for unauthenticated guests */}
            {isGuest && (
              <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setCheckoutMode('guest')}
                  aria-pressed={checkoutMode === 'guest'}
                  className={`flex items-start gap-4 rounded-[1.5rem] border-2 p-4 text-left transition-all sm:p-5 ${
                    checkoutMode === 'guest'
                      ? 'border-primary bg-brand-50/60 shadow-brand-glow'
                      : 'border-foreground/[0.04] bg-card hover:border-foreground/[0.1] hover:shadow-bento-hover'
                  }`}
                >
                  <div
                    className={`mt-1 flex h-5 w-5 items-center justify-center rounded-full border-2 flex-shrink-0 ${
                      checkoutMode === 'guest' ? 'border-primary' : 'border-gray-300'
                    }`}
                  >
                    {checkoutMode === 'guest' && (
                      <div className="h-2.5 w-2.5 rounded-full bg-primary" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Checkout as Guest</h3>
                    <p className="mt-1 text-xs font-medium text-gray-500">
                      No account needed. Fast and simple checkout.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCheckoutMode('login')}
                  aria-pressed={checkoutMode === 'login'}
                  className={`flex items-start gap-4 rounded-[1.5rem] border-2 p-4 text-left transition-all sm:p-5 ${
                    checkoutMode === 'login'
                      ? 'border-primary bg-brand-50/60 shadow-brand-glow'
                      : 'border-foreground/[0.04] bg-card hover:border-foreground/[0.1] hover:shadow-bento-hover'
                  }`}
                >
                  <div
                    className={`mt-1 flex h-5 w-5 items-center justify-center rounded-full border-2 flex-shrink-0 ${
                      checkoutMode === 'login' ? 'border-primary' : 'border-gray-300'
                    }`}
                  >
                    {checkoutMode === 'login' && (
                      <div className="h-2.5 w-2.5 rounded-full bg-primary" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Sign In / Register</h3>
                    <p className="mt-1 text-xs font-medium text-gray-500">
                      Use saved addresses, track orders, and more.
                    </p>
                  </div>
                </button>
              </div>
            )}

            {/* Inline Login Form */}
            {isGuest && checkoutMode === 'login' && (
              <div className="bento-tile mb-6 p-6">
                <div className="mb-4 flex items-center gap-3">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-primary"
                  >
                    <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <h3 className="section-title text-base">Sign In to Your Account</h3>
                </div>
                <CheckoutLoginForm />
              </div>
            )}

            {/* Guest contact info */}
            {isGuest && checkoutMode === 'guest' && (
              <GuestInfoForm
                guestInfo={checkoutData.guestInfo}
                onChange={handleGuestInfoChange}
                errors={validationErrors}
              />
            )}

            {/* Guest address form */}
            {isGuest && checkoutMode === 'guest' && (
              <div className="mb-6">
                <h3 className="mb-4 text-base font-black tracking-tight text-gray-900">
                  Delivery Address
                </h3>
                <GuestAddressForm
                  address={checkoutData.guestAddress}
                  onChange={handleGuestAddressChange}
                  errors={validationErrors}
                />
              </div>
            )}

            {/* Saved addresses for authenticated users */}
            {!isGuest && (
              <>
                {addressesLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" strokeWidth={2.5} />
                  </div>
                ) : (
                  <>
                    {savedAddresses.length > 0 && (
                      <div className="space-y-3 mb-4">
                        {savedAddresses.map((address) => (
                          <AddressCard
                            key={address.id}
                            address={address}
                            isSelected={checkoutData.addressId === address.id}
                            onSelect={() =>
                              setCheckoutData((prev) => ({ ...prev, addressId: address.id }))
                            }
                          />
                        ))}
                      </div>
                    )}

                    {showAddAddress ? (
                      <div className="mb-6">
                        <AddressForm
                          onSubmit={handleCreateAddress}
                          onCancel={() => setShowAddAddress(false)}
                          isLoading={savingAddress}
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAddAddress(true)}
                        className="mb-6 w-full rounded-[1.5rem] border-2 border-dashed border-gray-200 bg-gray-50/60 px-4 py-4 text-sm font-black text-gray-500 transition-all hover:border-primary hover:bg-brand-50/50 hover:text-brand-700"
                      >
                        {savedAddresses.length > 0
                          ? '+ Deliver to a different address'
                          : '+ Add a delivery address'}
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {(!isGuest || checkoutMode === 'guest') && (
              <div className="flex justify-end border-t border-foreground/[0.04] pt-6">
                <button
                  type="button"
                  onClick={handleAddressContinue}
                  disabled={shippingLoading || isSubmitting}
                  className="btn btn-primary btn-lg w-full sm:w-auto"
                >
                  Continue to Shipping
                </button>
              </div>
            )}
          </div>
        );

      case 'shipping':
        return (
          <div className="bento-card p-5 sm:p-8">
            <h2 className="section-title mb-1">Shipping Method</h2>
            <p className="page-subtitle mb-6">Choose your preferred delivery option</p>

            {/* Zone indicator — from the server's calculation, never a default */}
            {shippingMethods.length > 0 && !shippingLoading && shippingZone && (
              <div
                className={`mb-6 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest ${
                  shippingZone.zone === 'INSIDE_CITY'
                    ? 'bg-brand-50 text-brand-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" strokeWidth={2.5} />
                <span>Delivering {shippingZone.label}</span>
              </div>
            )}

            {shippingLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" strokeWidth={2.5} />
              </div>
            ) : shippingError ? (
              <div className="border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
                <p>{shippingError}</p>
                <button
                  type="button"
                  onClick={() => void loadShipping()}
                  className="btn btn-secondary btn-sm mt-3"
                >
                  Try again
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {shippingMethods.map((method) => (
                  <ShippingMethodCard
                    key={method.id}
                    method={method}
                    isSelected={checkoutData.shippingMethodId === method.id}
                    onSelect={() => handleSelectShipping(method.id, method.cost)}
                  />
                ))}
              </div>
            )}

            <div className="bento-tile mt-6 p-5 text-xs font-bold text-gray-500">
              <p className="eyebrow mb-2">Delivery Information</p>
              <ul className="list-inside list-disc space-y-1">
                <li>
                  Inside {checkoutSettings.homeCity}: Standard{' '}
                  {formatPrice(checkoutSettings.standardInside)}
                  {checkoutSettings.expressInside > 0 &&
                    `, Express ${formatPrice(checkoutSettings.expressInside)}`}
                </li>
                <li>
                  Outside {checkoutSettings.homeCity}: Standard{' '}
                  {formatPrice(checkoutSettings.standardOutside)}
                  {checkoutSettings.expressOutside > 0 &&
                    `, Express ${formatPrice(checkoutSettings.expressOutside)}`}
                </li>
                {checkoutSettings.enableFreeShipping && (
                  <li>
                    Free standard shipping on orders of{' '}
                    {formatPrice(checkoutSettings.freeShippingThreshold)} or more, anywhere in
                    Bangladesh
                  </li>
                )}
              </ul>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-foreground/[0.04] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={goToPreviousStep}
                className="btn btn-soft w-full sm:w-auto"
              >
                Back to Address
              </button>
              <button
                type="button"
                onClick={goToNextStep}
                disabled={!checkoutData.shippingMethodId}
                className="btn btn-primary btn-lg w-full sm:w-auto"
              >
                Continue to Payment
              </button>
            </div>
          </div>
        );

      case 'payment':
        return (
          <div className="bento-card p-5 sm:p-8">
            <h2 className="section-title mb-1">Payment Method</h2>
            <p className="page-subtitle mb-6">How would you like to pay?</p>

            <div className="space-y-3">
              {PAYMENT_OPTIONS.map((baseOption) => {
                const blockedReason = baseOption.id === 'COD' ? codBlockedReason : null;
                const option = blockedReason
                  ? { ...baseOption, disabled: true, badge: 'Not available' }
                  : baseOption;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      !option.disabled &&
                      setCheckoutData((prev) => ({ ...prev, paymentMethod: option.id }))
                    }
                    disabled={option.disabled}
                    aria-pressed={checkoutData.paymentMethod === option.id}
                    className={`w-full rounded-[1.5rem] border-2 p-4 text-left transition-all sm:p-5 ${
                      option.disabled
                        ? 'cursor-not-allowed border-transparent bg-gray-50 opacity-60'
                        : checkoutData.paymentMethod === option.id
                          ? 'border-primary bg-brand-50/60 shadow-brand-glow'
                          : 'border-foreground/[0.04] bg-card hover:border-foreground/[0.1] hover:shadow-bento-hover'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                          option.disabled
                            ? 'border-gray-200'
                            : checkoutData.paymentMethod === option.id
                              ? 'border-primary'
                              : 'border-gray-300'
                        }`}
                      >
                        {checkoutData.paymentMethod === option.id && !option.disabled && (
                          <div className="h-2.5 w-2.5 rounded-full bg-primary" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-gray-900">{option.name}</span>
                          {option.badge && (
                            <span
                              className={`pill ${option.disabled ? 'pill-neutral' : 'pill-brand'}`}
                            >
                              {option.badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-bold text-gray-500">{option.description}</p>
                        {blockedReason && (
                          <p className="mt-1 text-[13px] font-medium text-amber-700">
                            {blockedReason}
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {checkoutData.paymentMethod === 'COD' && (
              <div className="mt-6 rounded-[1.5rem] bg-amber-50 p-5 text-sm text-amber-800">
                <p className="mb-2 font-black">Cash on Delivery</p>
                <ul className="list-inside list-disc space-y-1 text-xs font-bold">
                  <li>Pay the delivery person when you receive your order</li>
                  <li>Please keep exact change ready</li>
                  {checkoutSettings.maxCodAmount > 0 && (
                    <li>Available for orders up to {formatPrice(checkoutSettings.maxCodAmount)}</li>
                  )}
                </ul>
              </div>
            )}

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-foreground/[0.04] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={goToPreviousStep}
                className="btn btn-soft w-full sm:w-auto"
              >
                Back to Shipping
              </button>
              <button
                type="button"
                onClick={goToNextStep}
                disabled={!checkoutData.paymentMethod}
                className="btn btn-primary btn-lg w-full sm:w-auto"
              >
                Continue to Review
              </button>
            </div>
          </div>
        );

      case 'review':
        return (
          <div className="bento-card p-5 sm:p-8">
            <h2 className="section-title mb-1">Review Your Order</h2>
            <p className="page-subtitle mb-6">Please verify everything before placing your order</p>

            {/* Guest info */}
            {isGuest && (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="eyebrow">Contact Info</h3>
                  <button
                    type="button"
                    onClick={() => setCurrentStep('address')}
                    className="btn btn-soft btn-sm"
                  >
                    Edit
                  </button>
                </div>
                <div className="bento-tile p-4 text-sm sm:p-5">
                  <p className="font-black text-gray-900">{checkoutData.guestInfo.fullName}</p>
                  <p className="mt-1 font-bold text-gray-600">{checkoutData.guestInfo.email}</p>
                  <p className="font-bold text-gray-600">{checkoutData.guestInfo.phone}</p>
                </div>
              </div>
            )}

            {/* Cart items */}
            <div className="mb-6">
              <h3 className="eyebrow mb-3">Items</h3>
              <div className="divide-y divide-foreground/[0.04] overflow-hidden rounded-[1.5rem] border border-foreground/[0.04]">
                {cartItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 bg-card p-3 sm:gap-4 sm:p-4"
                  >
                    <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-[1rem] bg-gray-50 sm:h-16 sm:w-16">
                      {item.product.images[0] && (
                        <img
                          src={item.product.images[0].url}
                          alt={item.product.name}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="line-clamp-1 text-sm font-black text-gray-900">
                        {item.product.name}
                      </p>
                      <p className="mt-0.5 text-[11px] font-bold text-gray-400">
                        SKU: {item.product.sku} &middot; Qty: {item.quantity}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-black tabular-nums text-gray-900">
                        {formatPrice(item.lineTotal)}
                      </p>
                      <p className="text-[11px] font-bold text-gray-400">
                        {formatPrice(item.price)} each
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Shipping address */}
            {reviewAddress && (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="eyebrow">Shipping Address</h3>
                  <button
                    type="button"
                    onClick={() => setCurrentStep('address')}
                    className="btn btn-soft btn-sm"
                  >
                    Edit
                  </button>
                </div>
                <div className="bento-tile p-4 text-sm sm:p-5">
                  <p className="font-black text-gray-900">{reviewAddress.name}</p>
                  <p className="mt-1 font-bold text-gray-600">{reviewAddress.phone}</p>
                  <p className="mt-1 font-medium text-gray-500">
                    {reviewAddress.line1}
                    {reviewAddress.line2 && `, ${reviewAddress.line2}`}
                  </p>
                  <p className="font-medium text-gray-500">
                    {formatAddressLocality(reviewAddress)}
                  </p>
                </div>
              </div>
            )}

            {/* Shipping method */}
            {selectedShippingMethod && (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="eyebrow">Delivery Method</h3>
                  <button
                    type="button"
                    onClick={() => setCurrentStep('shipping')}
                    className="btn btn-soft btn-sm"
                  >
                    Edit
                  </button>
                </div>
                <div className="bento-tile p-4 text-sm sm:p-5">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-gray-900">{selectedShippingMethod.name}</span>
                    {selectedShippingMethod.isFree ? (
                      <span className="flex items-baseline gap-2 font-black">
                        <span className="text-xs text-gray-400 line-through">
                          {formatPrice(selectedShippingMethod.baseCost)}
                        </span>
                        <span className="text-emerald-600">Free</span>
                      </span>
                    ) : (
                      <span className="font-black tabular-nums text-gray-900">
                        {formatPrice(selectedShippingMethod.cost)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Payment method */}
            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="eyebrow">Payment Method</h3>
                <button
                  type="button"
                  onClick={() => setCurrentStep('payment')}
                  className="btn btn-soft btn-sm"
                >
                  Edit
                </button>
              </div>
              <div className="bento-tile p-4 text-sm sm:p-5">
                <span className="font-black text-gray-900">
                  {PAYMENT_OPTIONS.find((o) => o.id === checkoutData.paymentMethod)?.name ??
                    checkoutData.paymentMethod}
                </span>
              </div>
            </div>

            {/* Cost breakdown */}
            <div className="mb-6">
              <h3 className="eyebrow mb-3">Order Total</h3>
              <div className="bento-tile p-4 sm:p-5">
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-bold text-gray-500">
                      Subtotal ({itemCount} {itemCount === 1 ? 'item' : 'items'})
                    </span>
                    <span className="font-black tabular-nums text-gray-900">
                      {formatPrice(subtotal)}
                    </span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between gap-3 text-emerald-600">
                      <span className="font-bold">Discount</span>
                      <span className="font-black tabular-nums">-{formatPrice(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <span className="font-bold text-gray-500">Shipping</span>
                    {selectedShippingMethod?.isFree ? (
                      <span className="flex items-baseline gap-2 font-black">
                        <span className="text-gray-400 line-through">
                          {formatPrice(selectedShippingMethod.baseCost)}
                        </span>
                        <span className="text-emerald-600">Free</span>
                      </span>
                    ) : checkoutData.shippingCost === 0 ? (
                      <span className="font-black text-emerald-600">Free</span>
                    ) : (
                      <span className="font-black tabular-nums text-gray-900">
                        {formatPrice(checkoutData.shippingCost)}
                      </span>
                    )}
                  </div>
                  <div className="my-3 border-t-2 border-dashed border-gray-200" />
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-base font-black text-gray-900">Total</span>
                    <span className="text-2xl font-black tabular-nums tracking-tighter text-brand-700">
                      {formatPrice(orderSummary.total)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Terms */}
            <div className="mb-6">
              <label
                className={`flex items-start gap-3 cursor-pointer ${
                  termsError ? 'border border-rose-300 bg-rose-50 p-3' : ''
                }`}
              >
                <input
                  ref={termsRef}
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => {
                    setTermsAccepted(e.target.checked);
                    if (e.target.checked) {
                      setTermsError(false);
                    }
                  }}
                  aria-invalid={termsError}
                  aria-describedby={termsError ? 'terms-error' : undefined}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-sm font-bold text-gray-600">
                  I agree to the{' '}
                  <a href="/terms" className="font-black text-brand-700 hover:underline">
                    Terms &amp; Conditions
                  </a>{' '}
                  and{' '}
                  <a href="/privacy" className="font-black text-brand-700 hover:underline">
                    Privacy Policy
                  </a>
                  .
                </span>
              </label>
              {termsError && (
                <p id="terms-error" role="alert" className="field-error mt-2">
                  Please accept the Terms &amp; Conditions to place your order.
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-foreground/[0.04] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={goToPreviousStep}
                className="btn btn-soft w-full sm:w-auto"
              >
                Back to Payment
              </button>
              <button
                type="button"
                onClick={handlePlaceOrder}
                disabled={isSubmitting}
                aria-disabled={!termsAccepted || isSubmitting}
                className={`btn btn-lg w-full sm:w-auto ${
                  termsAccepted && !isSubmitting ? 'btn-primary' : 'bg-gray-200 text-gray-500'
                }`}
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.5} />
                    Processing...
                  </span>
                ) : (
                  `Place Order — ${formatPrice(orderSummary.total)}`
                )}
              </button>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  // Until the cart has loaded, show a loader rather than an empty "0 items,
  // ৳0" checkout.
  if (authLoading || cartLoading) {
    return (
      <div className="site-container flex items-center justify-center px-4 py-24">
        <h1 className="sr-only">Checkout</h1>
        <Loader2 className="h-8 w-8 animate-spin text-primary" strokeWidth={2.5} />
      </div>
    );
  }

  // Empty cart guard
  if (itemCount === 0) {
    return (
      <div className="site-container px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <EmptyState
          icon={ShoppingBag}
          title="Your cart is empty"
          description="Add some items to your cart before checkout."
          action={
            <a href="/shop" className="btn btn-primary btn-lg">
              Continue Shopping
            </a>
          }
          className="mx-auto max-w-2xl"
        />
      </div>
    );
  }

  // Surface cart price changes: CartItem.price is the snapshot at add-to-cart
  // time; the variant/product carry the live price. If the admin changed the
  // price since then, the customer's cart total still uses the snapshot —
  // warn them once so they can review before placing the order.
  const priceChangeNotices = (cart?.items ?? [])
    .map((item) => {
      const livePrice = Number(item.variant?.price ?? item.product.price);
      const snapshotPrice = Number(item.price);
      if (Math.abs(livePrice - snapshotPrice) <= 0.005) {
        return null;
      }
      const label = item.variant
        ? `${item.product.name} (${item.variant.name})`
        : item.product.name;
      return `The price of ${label} changed since you added it (was ৳${snapshotPrice.toFixed(2)}, now ৳${livePrice.toFixed(2)}).`;
    })
    .filter((m): m is string => m !== null);

  return (
    <div className="site-container px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
      <PageHeader title="Checkout" description="Complete your order in four quick steps." />

      {priceChangeNotices.length > 0 && (
        <div className="mb-6 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3">
          <p className="text-sm font-medium text-yellow-800">Prices have changed</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-yellow-700">
            {priceChangeNotices.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-yellow-700">
            Your cart total still uses the prices at the time you added these items. Remove and
            re-add the items to use the latest price.
          </p>
        </div>
      )}

      <Stepper
        currentStep={currentStep}
        completedSteps={completedSteps}
        onStepClick={handleStepClick}
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">{renderStepContent()}</div>

        <div className="lg:col-span-4">
          <OrderSummary {...orderSummary} />
        </div>
      </div>
    </div>
  );
}
