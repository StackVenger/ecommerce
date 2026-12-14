import { RotateCcw, ShieldCheck, Sparkles, Truck, type LucideIcon } from 'lucide-react';

export interface TrustStripProps {
  /** Free delivery from this order total; null when free delivery is off. */
  freeShippingThreshold: number | null;
  returnDays: number;
}

/**
 * Store promises (free delivery, COD, returns, authenticity), from admin
 * settings rather than fixed copy. Shown at the top of the footer on every
 * page.
 */
export function TrustStrip({ freeShippingThreshold, returnDays }: TrustStripProps) {
  const items: { title: string; caption: string; icon: LucideIcon }[] = [
    freeShippingThreshold !== null
      ? {
          title: 'Free Delivery',
          caption: `On orders of ৳${freeShippingThreshold.toLocaleString('en-IN')} or more`,
          icon: Truck,
        }
      : { title: 'Nationwide Delivery', caption: 'Anywhere in Bangladesh', icon: Truck },
    { title: 'Cash on Delivery', caption: 'Pay when your order arrives', icon: ShieldCheck },
    { title: `${returnDays}-Day Returns`, caption: 'Unused, with tags and box', icon: RotateCcw },
    { title: '100% Authentic', caption: 'Genuine and quality checked', icon: Sparkles },
  ];
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 border-b border-gray-200 py-7 sm:py-8 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.title} className="flex items-center gap-3 sm:gap-4">
          <item.icon className="h-9 w-9 shrink-0 text-primary sm:h-10 sm:w-10" strokeWidth={1.25} />
          <div className="min-w-0">
            <p className="font-heading text-sm font-semibold text-primary">{item.title}</p>
            <p className="text-[13px] text-gray-600">{item.caption}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
