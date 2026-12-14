import { AccountShell } from './account-shell';

import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';
import { getSiteConfig } from '@/lib/config/site-config';

/** Personal page: render per request and never store it in a shared cache. */
export const dynamic = 'force-dynamic';

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  // Load admin-controlled branding so the account header/footer match the
  // rest of the storefront instead of falling back to the "Veyborn" default.
  const config = await getSiteConfig();
  const g = config.settings.general;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header
        siteName={g.site_name}
        logoUrl={config.theme.logoUrl}
        menu={config.menus.header}
        social={config.settings.social}
      />
      <AccountShell>{children}</AccountShell>
      <Footer
        siteName={g.site_name}
        tagline={g.site_tagline}
        taglineBn={g.site_tagline_bn}
        phone={g.phone}
        email={g.support_email}
        payments={config.settings.payment}
        menu={config.menus.footer}
        social={config.settings.social}
        trust={{
          freeShippingThreshold: config.settings.shipping.enable_free_shipping
            ? config.settings.shipping.free_shipping_threshold
            : null,
          returnDays: g.return_policy_days,
        }}
      />
    </div>
  );
}
