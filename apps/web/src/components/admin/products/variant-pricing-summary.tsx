'use client';

import { AlertTriangle, ArrowRight, Layers } from 'lucide-react';

import {
  type PricedVariant,
  leadVariant,
  priceRange,
  variantsMissingPrice,
} from '@/lib/admin/variant-pricing';

const taka = (n: number) => `৳${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function Range({
  label,
  range,
  hint,
}: {
  label: string;
  range: { min: number; max: number } | null;
  hint: string;
}) {
  return (
    <div className="border border-gray-200 bg-gray-50 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">
        {range
          ? range.min === range.max
            ? taka(range.min)
            : `${taka(range.min)} – ${taka(range.max)}`
          : '—'}
      </p>
      <p className="mt-0.5 text-xs text-gray-500">{hint}</p>
    </div>
  );
}

/**
 * Shown on the Pricing tab instead of the price fields when the product has
 * variants: each variant has its own selling, compare-at and cost price, so
 * product-level fields would only confuse. Prices are edited per variant.
 */
export function VariantPricingSummary({
  variants,
  onOpenVariants,
}: {
  variants: PricedVariant[];
  onOpenVariants?: () => void;
}) {
  const lead = leadVariant(variants);
  const missing = variantsMissingPrice(variants);
  const leadName = lead?.options ? Object.values(lead.options).filter(Boolean).join(' / ') : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2">
          <Layers className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
          <span>
            This product has <strong>{variants.length} variants</strong>, each with its own selling,
            compare-at and cost price. Set them in the <strong>Variants</strong> tab.
          </span>
        </p>
        {onOpenVariants && (
          <button
            type="button"
            onClick={onOpenVariants}
            className="btn btn-primary btn-sm shrink-0"
          >
            Edit variant prices
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Range
          label="Selling price"
          range={priceRange(variants, 'price')}
          hint="What customers pay"
        />
        <Range
          label="Compare-at price"
          range={priceRange(variants, 'compareAtPrice')}
          hint="Shown struck through"
        />
        <Range
          label="Cost price"
          range={priceRange(variants, 'costPrice')}
          hint="Not shown to customers"
        />
      </div>

      {lead?.price ? (
        <p className="text-sm text-gray-600">
          Shown first on the shop (and used for price filters and sorting):{' '}
          <span className="font-semibold text-gray-900">{taka(lead.price)}</span>
          {leadName && <span className="text-gray-500"> · {leadName}</span>}
        </p>
      ) : null}

      {missing > 0 && (
        <p className="flex items-center gap-2 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {missing === 1 ? '1 variant has' : `${missing} variants have`} no selling price yet — the
          product can’t be saved until every variant has one.
        </p>
      )}
    </div>
  );
}
