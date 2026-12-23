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

/** What a coupon's product/category limits are checked against. */
export interface CouponLine {
  productId: string;
  categoryId?: string | null;
  lineTotal: number;
}

interface ScopedCoupon {
  applicableProducts?: string[] | null;
  applicableCategories?: string[] | null;
}

/** True when the coupon only works for certain products or categories. */
export function isScopedCoupon(coupon: ScopedCoupon): boolean {
  return (
    (coupon.applicableProducts?.length ?? 0) > 0 || (coupon.applicableCategories?.length ?? 0) > 0
  );
}

/**
 * The part of the order a coupon can discount: the whole subtotal for a
 * store-wide coupon, otherwise only the lines for its products/categories.
 */
export function couponEligibleAmount(coupon: ScopedCoupon, lines: CouponLine[]): number {
  const products = new Set(coupon.applicableProducts ?? []);
  const categories = new Set(coupon.applicableCategories ?? []);
  const scoped = products.size > 0 || categories.size > 0;
  const total = lines
    .filter(
      (l) =>
        !scoped ||
        products.has(l.productId) ||
        (l.categoryId !== null && l.categoryId !== undefined && categories.has(l.categoryId)),
    )
    .reduce((sum, l) => sum + l.lineTotal, 0);
  return Math.round(total * 100) / 100;
}

/**
 * Why the order doesn't reach the coupon's minimum, or null when it does.
 * For a product coupon the minimum counts only that coupon's products
 * (other items in the cart don't help reach it).
 */
export function couponMinimumError(
  coupon: ScopedCoupon & { minOrderAmount?: unknown },
  subtotal: number,
  eligible: number,
): string | null {
  const minimum = Number(coupon.minOrderAmount ?? 0);
  if (!(minimum > 0)) {
    return null;
  }
  const scoped = isScopedCoupon(coupon);
  if ((scoped ? eligible : subtotal) >= minimum) {
    return null;
  }
  const amount = `৳${minimum.toLocaleString('en-US')}`;
  return scoped
    ? `This coupon needs ${amount} or more of its own products in your cart.`
    : `Minimum order of ${amount} required for this coupon.`;
}

/** Message shown when the cart has none of a product coupon's products. */
export const COUPON_NOT_FOR_CART =
  'This coupon is only for specific products, and none of them are in your cart.';

/** The same, naming the coupon's products when they are known. */
export function couponProductsMessage(names: string[]): string {
  if (names.length === 0) {
    return COUPON_NOT_FOR_CART;
  }
  const shown = names.slice(0, 2).map((n) => `"${n}"`);
  const more = names.length - shown.length;
  if (more > 0) {
    shown.push(`${more} more product${more === 1 ? '' : 's'}`);
  }
  const list =
    shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
  return `This coupon only works for ${list}. Add it to your cart to get the discount.`;
}

/** Message shown when a guest tries to use a coupon. */
export const COUPON_SIGN_IN_REQUIRED = 'Please sign in to use a coupon.';
