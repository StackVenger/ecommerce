import { cn } from '@/lib/utils';

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';


const TONES = {
  brand: 'bg-brand-50 text-primary',
  success: 'bg-emerald-50 text-emerald-500',
  error: 'bg-rose-50 text-rose-500',
};

interface AuthNoticeProps {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  text: ReactNode;
  spin?: boolean;
  children?: ReactNode;
}

/** A sign-in step that is only a message, in the look of the auth pages. */
export function AuthNotice({ icon: Icon, tone, title, text, spin, children }: AuthNoticeProps) {
  return (
    <div className="w-full space-y-6 border border-gray-200 bg-card p-6 text-center sm:p-8">
      <div
        className={cn(
          'mx-auto flex h-14 w-14 items-center justify-center rounded-full',
          TONES[tone],
        )}
      >
        <Icon className={cn('h-7 w-7', spin && 'animate-spin')} strokeWidth={1.75} />
      </div>
      <div className="space-y-2">
        <h1 className="font-heading text-2xl font-semibold text-gray-900 sm:text-[1.75rem]">
          {title}
        </h1>
        <div className="text-sm text-gray-500">{text}</div>
      </div>
      {children}
    </div>
  );
}
