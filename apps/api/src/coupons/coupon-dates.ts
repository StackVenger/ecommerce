/** Bangladesh time, all year round (no daylight saving). */
const SHOP_OFFSET = '+06:00';
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Start of a coupon: a plain day begins at 00:00 in Bangladesh. */
export function couponStart(value: string): Date {
  return new Date(DAY_ONLY.test(value) ? `${value}T00:00:00.000${SHOP_OFFSET}` : value);
}

/** End of a coupon: a plain day counts in full, up to its last moment. */
export function couponEnd(value: string): Date {
  return new Date(DAY_ONLY.test(value) ? `${value}T23:59:59.999${SHOP_OFFSET}` : value);
}
