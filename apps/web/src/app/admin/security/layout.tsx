'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode } from 'react';

const TABS = [
  { label: 'Overview', href: '/admin/security' },
  { label: 'Orders', href: '/admin/security/orders' },
  { label: 'Blacklist', href: '/admin/security/blacklist' },
  { label: 'Devices', href: '/admin/security/devices' },
  { label: 'Activity log', href: '/admin/security/activity' },
  { label: 'Settings', href: '/admin/security/settings' },
];

export default function SecurityLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="page-title">Security &amp; Fraud Prevention</h1>
        <p className="page-subtitle">Stop fake and repeated orders, and see what was stopped</p>
      </div>
      <nav
        className="flex gap-1 overflow-x-auto rounded-[1.5rem] border border-foreground/[0.04] bg-card p-2 shadow-bento scrollbar-none sm:w-fit"
        aria-label="Security sections"
      >
        {TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`chip ${active ? 'chip-active' : ''}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
      <div>{children}</div>
    </div>
  );
}
