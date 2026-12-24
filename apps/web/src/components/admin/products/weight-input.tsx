'use client';

import { useState } from 'react';

import { AmountInput } from '@/components/ui/number-input';
import { cn } from '@/lib/utils';

type WeightUnit = 'g' | 'kg';

const UNITS: { value: WeightUnit; label: string }[] = [
  { value: 'g', label: 'Gram' },
  { value: 'kg', label: 'KG' },
];
const GRAMS_IN: Record<WeightUnit, number> = { g: 1, kg: 1000 };

const toGrams = (amount: number, unit: WeightUnit) => Number((amount * GRAMS_IN[unit]).toFixed(2));
const fromGrams = (grams: number, unit: WeightUnit) => Number((grams / GRAMS_IN[unit]).toFixed(5));

/**
 * Weight box with a gram / kg choice. The form always holds grams, whichever
 * unit is picked. A saved weight of 1 kg or more opens in kg.
 */
export function WeightInput({
  id,
  grams,
  onGramsChange,
}: {
  id: string;
  grams: number | null;
  onGramsChange: (grams: number | null) => void;
}) {
  // Null until the admin types or picks: the saved weight may load later.
  const [picked, setPicked] = useState<WeightUnit | null>(null);
  const unit = picked ?? (grams !== null && grams >= 1000 ? 'kg' : 'g');
  const amount = grams === null ? null : fromGrams(grams, unit);
  const other = unit === 'g' ? 'kg' : 'g';

  // The number stays as typed, so "1.5" and then KG means 1.5 kg.
  const pick = (next: WeightUnit) => {
    setPicked(next);
    if (amount !== null && next !== unit) {
      onGramsChange(toGrams(amount, next));
    }
  };

  return (
    <div>
      <label htmlFor={id} className="field-label">
        Weight
      </label>
      <div className="flex gap-2">
        <AmountInput
          id={id}
          value={amount}
          decimals={unit === 'kg' ? 3 : 2}
          onValueChange={(v) => {
            setPicked(unit);
            onGramsChange(v === null ? null : toGrams(v, unit));
          }}
          placeholder={unit === 'kg' ? 'e.g., 1.5' : 'e.g., 500'}
          className="field-input w-full min-w-0 flex-1"
        />
        <div
          role="group"
          aria-label="Weight unit"
          className="flex shrink-0 overflow-hidden rounded-xl border border-gray-300"
        >
          {UNITS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={unit === value}
              onClick={() => pick(value)}
              className={cn(
                'px-3 text-sm font-medium transition-colors',
                unit === value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-gray-600 hover:text-gray-900',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="field-hint">
        {grams
          ? `= ${fromGrams(grams, other).toLocaleString('en-US', { maximumFractionDigits: 5 })} ${other}`
          : 'Used for shipping cost calculation'}
      </p>
    </div>
  );
}
