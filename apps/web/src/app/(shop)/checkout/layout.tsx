import { Lock } from 'lucide-react';

import type { Metadata } from 'next';

import { CheckoutSettingsProvider } from '@/components/checkout/checkout-settings';
import { getSiteConfig } from '@/lib/config/site-config';

/** Personal page: render per request and never store it in a shared cache. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Complete your order with Cash on Delivery.',
};

/**
 * Checkout layout.
 *
 * Provides a clean, distraction-free layout for the checkout flow.
 * Removes the standard shop navigation to keep focus on completing the order.
 */
export default async function CheckoutLayout({ children }: { children: React.ReactNode }) {
  const { settings } = await getSiteConfig();
  const siteName = settings.general.site_name;
  const checkoutSettings = {
    enableCod: settings.payment.enable_cod,
    enableStripe: settings.payment.enable_stripe,
    // The COD limit is in force only while the admin has switched it on.
    maxCodAmount:
      settings.payment.cod_limit_enabled && settings.payment.max_cod_amount > 0
        ? settings.payment.max_cod_amount
        : 0,
    enableFreeShipping: settings.shipping.enable_free_shipping,
    freeShippingThreshold: settings.shipping.free_shipping_threshold,
    homeCity: settings.shipping.home_city,
    standardInside: settings.shipping.standard_inside,
    standardOutside: settings.shipping.standard_outside,
    expressInside: settings.shipping.express_inside,
    expressOutside: settings.shipping.express_outside,
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Minimal header */}
      <header className="site-container px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <div className="flex h-14 items-center justify-between gap-3 rounded-[1.5rem] border border-foreground/[0.04] bg-card px-4 shadow-bento sm:h-16 sm:px-6">
          <a href="/" className="truncate text-lg font-black tracking-tighter text-gray-900">
            {siteName}
          </a>

          <div className="flex shrink-0 items-center gap-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-emerald-600">
            <Lock className="h-3.5 w-3.5" strokeWidth={2.5} />
            <span>Secure Checkout</span>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main>
        <CheckoutSettingsProvider value={checkoutSettings}>{children}</CheckoutSettingsProvider>
      </main>
    </div>
  );
}
