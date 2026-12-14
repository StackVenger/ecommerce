/**
 * Digits for a wa.me link from a Bangladeshi phone number as the admin typed
 * it ("+880 151-8966098", "01518966098", "8801518966098"). WhatsApp needs the
 * full international number without "+" or spaces. Returns null when there
 * aren't enough digits to be a real number.
 */
export function whatsappDigits(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2); // 00880… international prefix
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = `88${digits}`; // local 01XXXXXXXXX
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = `880${digits}`; // 1XXXXXXXXX without the leading 0
  }
  return digits.length >= 11 ? digits : null;
}

/** wa.me link for a phone number, or null. */
export function whatsappUrl(phone: string | null | undefined): string | null {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}` : null;
}
