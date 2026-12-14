'use client';

import { Toaster } from 'sonner';

import { AuthProvider } from './auth-provider';
import { CartProvider } from './cart-provider';

import type { ReactNode } from 'react';

import { CartDrawer } from '@/components/cart/cart-drawer';
import { type StorePolicy, StorePolicyProvider } from '@/components/cart/store-policy';
import { ScrollToTop } from '@/components/ui/scroll-to-top';
import { useColorMode } from '@/lib/theme/color-mode';

// import { ChatWidget } from '@/components/chat'; // temporarily hidden — re-enable to bring back the Shopping Assistant launcher

export function Providers({
  children,
  storePolicy,
}: {
  children: ReactNode;
  /** Free-delivery amount and tax switch from admin settings, for the cart. */
  storePolicy?: StorePolicy;
}) {
  const { resolved } = useColorMode();

  return (
    <AuthProvider>
      <CartProvider>
        <StorePolicyProvider
          value={storePolicy ?? { freeShippingThreshold: null, taxEnabled: false }}
        >
          {children}
          <CartDrawer />
          <ScrollToTop />
        </StorePolicyProvider>
        {/* <ChatWidget /> */}
        <Toaster position="top-right" theme={resolved} richColors closeButton duration={3000} />
      </CartProvider>
    </AuthProvider>
  );
}
