import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export function ResetLinkInvalid() {
  return (
    <div className="w-full space-y-5 border border-gray-200 bg-card p-6 text-center sm:p-8">
      <h1 className="font-heading text-2xl font-semibold text-gray-900 sm:text-[1.75rem]">
        Invalid reset link
      </h1>
      <p className="text-sm text-gray-500">
        This password reset link is invalid or has expired. Please request a new one.
      </p>
      <div className="flex flex-col items-center gap-3">
        <Link href="/forgot-password" className="btn btn-dark btn-lg w-full max-w-xs">
          Request new reset link
        </Link>
        <Link href="/login" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
