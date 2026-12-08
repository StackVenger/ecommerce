/** Highest percentage a coupon can take off. */
export const MAX_COUPON_PERCENT = 100;

/**
 * Discount a coupon gives on an amount. One rule for cart, coupon check and
 * checkout, so the three never disagree:
 * - percentage is capped at 100%;
 * - `maxDiscount` caps percentage coupons only when it is positive (0 or
 *   empty means "no cap");
 * - the discount never exceeds the amount.
 */
export function calculateCouponDiscount(
  coupon: { type: string; value: unknown; maxDiscount?: unknown },
  amount: number,
): number {
  if (!(amount > 0)) {
    return 0;
  }
  const value = Math.max(0, Number(coupon.value) || 0);

  let discount: number;
  if (coupon.type === 'PERCENTAGE') {
    discount = (amount * Math.min(value, MAX_COUPON_PERCENT)) / 100;
    const cap = Number(coupon.maxDiscount ?? 0);
    if (cap > 0) {
      discount = Math.min(discount, cap);
    }
  } else {
    discount = value;
  }

  return Math.round(Math.min(discount, amount) * 100) / 100;
}
