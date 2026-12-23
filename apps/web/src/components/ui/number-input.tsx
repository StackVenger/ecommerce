'use client';

import { type InputHTMLAttributes, useEffect, useState } from 'react';

type BaseProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'>;

/**
 * Keep only a non-negative decimal: digits and one dot, at most `decimals`
 * places. Spaces (leading, trailing or inside), minus signs, letters and
 * "e" are dropped, so a pasted " 1,250.50 " becomes "1250.50".
 */
export function cleanAmount(raw: string, decimals = 2): string {
  const kept = raw.trim().replace(/[^\d.]/g, '');
  const dot = kept.indexOf('.');
  if (dot === -1) {
    return kept;
  }
  const whole = kept.slice(0, dot);
  const fraction = kept
    .slice(dot + 1)
    .replace(/\./g, '')
    .slice(0, decimals);
  return decimals > 0 ? `${whole}.${fraction}` : whole;
}

/** Keep only digits: a whole number of 0 or more. */
export function cleanCount(raw: string): string {
  return raw.trim().replace(/\D/g, '');
}

function toText(value: number | null | undefined): string {
  return value === null || value === undefined || Number.isNaN(value) ? '' : String(value);
}

/**
 * Number box for a form that keeps the typed text: a plain input (no up/down
 * arrows) that takes only 0 or more. Everything but digits, and one dot unless
 * `whole`, is dropped as it is typed or pasted.
 */
export function NumberInput({
  value,
  onValueChange,
  whole = false,
  ...rest
}: BaseProps & {
  value: string | number;
  onValueChange: (text: string) => void;
  /** Whole numbers only, no decimals. */
  whole?: boolean;
}) {
  return (
    <input
      {...rest}
      type="text"
      inputMode={whole ? 'numeric' : 'decimal'}
      autoComplete="off"
      value={value}
      onChange={(e) => {
        const text = whole ? cleanCount(e.target.value) : cleanAmount(e.target.value);
        // ".5" becomes "0.5", so the text is always a usable number.
        onValueChange(text.startsWith('.') ? `0${text}` : text);
      }}
    />
  );
}

/**
 * Money / weight box: a plain text input (no up/down arrows) that accepts
 * only a positive decimal and reports a number, or null when empty. Phones
 * get the decimal keypad. "12." stays on screen while typing.
 */
export function AmountInput({
  value,
  onValueChange,
  decimals = 2,
  onBlur,
  ...rest
}: BaseProps & {
  value: number | null | undefined;
  onValueChange: (value: number | null) => void;
  decimals?: number;
}) {
  const [text, setText] = useState(() => toText(value));

  // Follow outside changes (data loaded, form reset) without fighting typing.
  useEffect(() => {
    setText((current) => {
      const parsed = current === '' || current === '.' ? null : Number(current);
      return parsed === (value ?? null) ? current : toText(value);
    });
  }, [value]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={(e) => {
        const next = cleanAmount(e.target.value, decimals);
        setText(next);
        onValueChange(next === '' || next === '.' ? null : Number(next));
      }}
      onBlur={(e) => {
        // Tidy "12." / ".5" / "007" once the box loses focus.
        setText(toText(text === '' || text === '.' ? null : Number(text)));
        onBlur?.(e);
      }}
    />
  );
}

/**
 * Whole-number box (stock, low-stock alert): plain text input without
 * arrows, digits only, reports 0 when left empty. Phones get the number pad.
 */
export function CountInput({
  value,
  onValueChange,
  onBlur,
  ...rest
}: BaseProps & {
  value: number | null | undefined;
  onValueChange: (value: number) => void;
}) {
  const [text, setText] = useState(() => toText(value));

  useEffect(() => {
    setText((current) => (Number(current || 0) === (value ?? 0) ? current : toText(value)));
  }, [value]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      value={text}
      onChange={(e) => {
        const next = cleanCount(e.target.value);
        setText(next);
        onValueChange(next === '' ? 0 : Number(next));
      }}
      onBlur={(e) => {
        setText(String(Number(text || 0)));
        onBlur?.(e);
      }}
    />
  );
}
