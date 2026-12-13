/**
 * Display helpers shared by checkout review, the order tracker and admin
 * order views, so every screen describes an order the same way.
 */

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  // Checkout codes (CheckoutDto.paymentMethod)
  COD: 'Cash on Delivery',
  CARD: 'Card',
  // Stored Payment.method enum values (Prisma PaymentMethod)
  CASH_ON_DELIVERY: 'Cash on Delivery',
  CREDIT_CARD: 'Card',
  DEBIT_CARD: 'Card',
  STRIPE: 'Card',
  BKASH: 'bKash',
  NAGAD: 'Nagad',
  ROCKET: 'Rocket',
  BANK_TRANSFER: 'Bank Transfer',
};

/**
 * Human label for a payment method. Unknown values are title-cased rather
 * than guessed, so a new method can never be mislabelled as "Card".
 */
export function getPaymentMethodLabel(method: string): string {
  const known = PAYMENT_METHOD_LABELS[method.toUpperCase()];
  if (known) {
    return known;
  }
  return method
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export interface AddressLocality {
  area?: string | null;
  district?: string | null;
  division?: string | null;
  postalCode?: string | null;
}

/**
 * Format the area / district / division / postcode part of an address:
 * each place once (Chattogram area + district + division → "Chattogram"),
 * separated by ", ", with the postcode after the last place and a final
 * "Bangladesh". Example: "Agrabad, Chattogram 4100, Bangladesh".
 */
export function formatAddressLocality(address: AddressLocality): string {
  const seen = new Set<string>();
  const places: string[] = [];
  for (const raw of [address.area, address.district, address.division]) {
    const value = raw?.trim();
    if (!value) {
      continue;
    }
    const key = value.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    places.push(value);
  }

  const postalCode = address.postalCode?.trim();
  if (postalCode && places.length > 0) {
    places[places.length - 1] = `${places[places.length - 1]} ${postalCode}`;
  } else if (postalCode) {
    places.push(postalCode);
  }

  places.push('Bangladesh');
  return places.join(', ');
}

/** Session-storage key the checkout uses to hand a guest's phone to the tracker. */
export const TRACK_CONTACT_KEY = 'track-contact';
