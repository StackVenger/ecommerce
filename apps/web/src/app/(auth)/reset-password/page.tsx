'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { NewPasswordForm } from '@/components/auth/new-password-form';
import { ResetLinkInvalid } from '@/components/auth/reset-link-invalid';
import { resetPassword } from '@/lib/api/auth';

/** Links from the shop's own reset email; Firebase's open /auth/action. */
function ResetPasswordContent() {
  const token = useSearchParams().get('token');
  if (!token) {
    return <ResetLinkInvalid />;
  }
  return (
    <NewPasswordForm
      onSave={async (newPassword) => {
        await resetPassword({ token, newPassword });
      }}
    />
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="w-full" />}>
      <ResetPasswordContent />
    </Suspense>
  );
}
