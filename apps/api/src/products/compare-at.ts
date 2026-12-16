import { BadRequestException } from '@nestjs/common';

/**
 * A compare-at ("was") price more than this many times the price, i.e. over
 * 90% off, is taken for a typo: it would make the shop advertise discounts
 * it does not give (e.g. "Save up to 94%").
 */
export const MAX_COMPARE_AT_RATIO = 10;

/**
 * Check a compare-at price against the selling price. Nothing to check when
 * there is no compare-at price. `mustBeAbove` also requires it to be higher
 * than the price (products; variants may repeat the price).
 */
export function assertCompareAtPrice(
  price: unknown,
  compareAt: unknown,
  {
    mustBeAbove = false,
    label = 'Compare-at price',
  }: { mustBeAbove?: boolean; label?: string } = {},
): void {
  if (compareAt === undefined || compareAt === null) {
    return;
  }
  const p = Number(price);
  const c = Number(compareAt);
  if (!Number.isFinite(p) || !Number.isFinite(c)) {
    return;
  }
  if (mustBeAbove && c <= p) {
    throw new BadRequestException(
      'compareAtPrice must be greater than price (otherwise the storefront would show a negative discount)',
    );
  }
  if (p > 0 && c > p * MAX_COMPARE_AT_RATIO) {
    throw new BadRequestException(
      `${label} ৳${c} is more than ${MAX_COMPARE_AT_RATIO} times the price ৳${p} (over 90% off). Please check it for a typo.`,
    );
  }
}
