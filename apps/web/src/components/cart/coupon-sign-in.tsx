'use client';

import { BadgePercent } from 'lucide-react';
import Link from 'next/link';

import { useAuth } from '@/hooks/use-auth';
import { useAuthHref } from '@/lib/auth-redirect';
import { cn } from '@/lib/utils';

/** True once we know the shopper is a guest (coupons need an account). */
export function useCouponNeedsSignIn(): boolean {
  const { isAuthenticated, isLoading } = useAuth();
  return !isLoading && !isAuthenticated;
}

/** Shown to guests instead of the coupon box. */
export function CouponSignInPrompt({ className }: { className?: string }) {
  const loginHref = useAuthHref('/login');
  return (
    <p className={cn('flex items-center gap-2 text-sm text-gray-600', className)}>
      <BadgePercent className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
      <span>
        Have a coupon?{' '}
        <Link href={loginHref} className="font-medium text-primary underline underline-offset-2">
          Sign in
        </Link>{' '}
        to use it. Guest orders can&apos;t use coupons.
      </span>
    </p>
  );
}
