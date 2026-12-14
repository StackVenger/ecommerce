import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * One plain-language stock status for admin screens (products table, product
 * edit page, variant rows), so "low" always means the same thing:
 *
 * - out:      nothing left to sell
 * - low:      units at or below the alert level
 * - variants: enough in total, but some variants are low or sold out
 * - in:       fine
 */
export type StockLevel = 'in' | 'low' | 'variants' | 'out';

export interface StockSummary {
  level: StockLevel;
  units: number;
  /** Alert level for a product without variants. */
  threshold: number | null;
  variantCount: number;
  lowVariants: number;
  soldOutVariants: number;
}

interface StockVariant {
  quantity: number;
  lowStockThreshold: number;
  isActive?: boolean;
}

/** Level for a single stock line (a product without variants, or one variant). */
export function levelFor(units: number, threshold: number): 'in' | 'low' | 'out' {
  if (units <= 0) {
    return 'out';
  }
  return units <= threshold ? 'low' : 'in';
}

export function summarizeStock(input: {
  quantity: number;
  threshold: number;
  variants?: StockVariant[] | null;
}): StockSummary {
  const variants = (input.variants ?? []).filter((v) => v.isActive !== false);
  if (variants.length === 0) {
    return {
      level: levelFor(input.quantity, input.threshold),
      units: Math.max(0, input.quantity),
      threshold: input.threshold,
      variantCount: 0,
      lowVariants: 0,
      soldOutVariants: 0,
    };
  }
  const units = variants.reduce((sum, v) => sum + Math.max(0, v.quantity), 0);
  const soldOutVariants = variants.filter((v) => v.quantity <= 0).length;
  const lowVariants = variants.filter(
    (v) => v.quantity > 0 && v.quantity <= v.lowStockThreshold,
  ).length;
  const level: StockLevel =
    soldOutVariants === variants.length
      ? 'out'
      : lowVariants + soldOutVariants === variants.length
        ? 'low'
        : lowVariants + soldOutVariants > 0
          ? 'variants'
          : 'in';
  return {
    level,
    units,
    threshold: null,
    variantCount: variants.length,
    lowVariants,
    soldOutVariants,
  };
}

/** Low-stock attention: the product (or some of its variants) needs restocking. */
export function needsRestock(s: StockSummary): boolean {
  return s.level === 'low' || s.level === 'variants';
}

const LEVEL_STYLE: Record<
  StockLevel,
  { label: string; className: string; Icon: typeof CheckCircle2 }
> = {
  in: { label: 'In stock', className: 'bg-emerald-50 text-emerald-700', Icon: CheckCircle2 },
  low: { label: 'Low stock', className: 'bg-amber-50 text-amber-700', Icon: AlertTriangle },
  variants: {
    label: 'Restock variants',
    className: 'bg-amber-50 text-amber-700',
    Icon: AlertTriangle,
  },
  out: { label: 'Out of stock', className: 'bg-rose-50 text-rose-700', Icon: XCircle },
};

export function StockPill({ level, className }: { level: StockLevel; className?: string }) {
  const { label, className: tone, Icon } = LEVEL_STYLE[level];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-bold',
        tone,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
      {label}
    </span>
  );
}

/** Units line and variant chips under the pill. */
export function StockDetails({ summary }: { summary: StockSummary }) {
  const { units, threshold, variantCount, lowVariants, soldOutVariants } = summary;
  return (
    <div className="mt-1 space-y-1">
      <p className="text-xs tabular-nums text-gray-600">
        <span className="font-semibold text-gray-900">{units.toLocaleString()}</span>
        {variantCount > 0
          ? ` ${units === 1 ? 'unit' : 'units'} in ${variantCount} ${variantCount === 1 ? 'variant' : 'variants'}`
          : ` ${units === 1 ? 'unit' : 'units'}${threshold !== null ? ` · alert at ${threshold}` : ''}`}
      </p>
      {(lowVariants > 0 || soldOutVariants > 0) && (
        <div className="flex flex-wrap gap-1">
          {lowVariants > 0 && (
            <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
              {`${lowVariants} low`}
            </span>
          )}
          {soldOutVariants > 0 && (
            <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
              {`${soldOutVariants} sold out`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
