/**
 * A Bangladeshi mobile number as 01XXXXXXXXX (accepts +880 / 880 / spaces /
 * dashes), or null when it is not one.
 */
export function normalizeBdPhone(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const digits = raw.replace(/\D/g, '').replace(/^(?:00)?880/, '0');
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}
