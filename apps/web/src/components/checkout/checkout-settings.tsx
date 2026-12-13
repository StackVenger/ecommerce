'use client';

import { createContext, useContext } from 'react';

/**
 * Admin-controlled rules the checkout must follow. Loaded on the server in
 * the checkout layout (from public settings) so the page shows and applies
 * the same limits the API enforces.
 */
export interface CheckoutSettings {
  enableCod: boolean;
  /** Card payments via Stripe (PAYMENT.enable_stripe). Off = card not offered. */
  enableStripe: boolean;
  /** Highest order total allowed on Cash on Delivery; 0 = no limit. */
  maxCodAmount: number;
  enableFreeShipping: boolean;
  freeShippingThreshold: number;
  /** Delivery rate card from admin settings, for the delivery-information note. */
  homeCity: string;
  standardInside: number;
  standardOutside: number;
  expressInside: number;
  expressOutside: number;
}

const DEFAULTS: CheckoutSettings = {
  enableCod: true,
  enableStripe: false,
  maxCodAmount: 0,
  enableFreeShipping: true,
  freeShippingThreshold: 2000,
  homeCity: 'Dhaka',
  standardInside: 60,
  standardOutside: 120,
  expressInside: 120,
  expressOutside: 200,
};

const CheckoutSettingsContext = createContext<CheckoutSettings>(DEFAULTS);

export function CheckoutSettingsProvider({
  value,
  children,
}: {
  value: CheckoutSettings;
  children: React.ReactNode;
}) {
  return (
    <CheckoutSettingsContext.Provider value={value}>{children}</CheckoutSettingsContext.Provider>
  );
}

export function useCheckoutSettings(): CheckoutSettings {
  return useContext(CheckoutSettingsContext);
}
