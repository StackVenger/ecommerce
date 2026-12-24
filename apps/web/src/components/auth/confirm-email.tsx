'use client';

import { sendEmailVerification, type User } from 'firebase/auth';
import { Loader2, Mail } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';


import { useAuth } from '@/hooks/use-auth';
import { ApiClientError } from '@/lib/api/client';
import { authHref, safeRedirect } from '@/lib/auth-redirect';
import { getFirebaseAuth } from '@/lib/firebase';
import { fromFirebaseError } from '@/lib/firebase-login';

import { AuthNotice } from './auth-notice';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * After registering, or signing in before confirming: open the link in the
 * email, then continue here. The API refuses the account until then.
 */
export function ConfirmEmail() {
  const router = useRouter();
  const redirectTo = safeRedirect(useSearchParams().get('redirect'));
  const loginHref = authHref('/login', redirectTo);
  const { loginWithFirebase } = useAuth();

  const [account, setAccount] = useState<User | null | undefined>(undefined);
  const [isChecking, setIsChecking] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // An email usually went out a moment ago.
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const busy = useRef(false);

  useEffect(() => {
    const auth = getFirebaseAuth();
    void auth.authStateReady().then(() => setAccount(auth.currentUser));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }
    const timer = setTimeout(() => setCooldown((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const check = useCallback(
    async (asked: boolean) => {
      if (!account || busy.current) {
        return;
      }
      busy.current = true;
      setIsChecking(asked);
      try {
        await account.reload();
        if (!account.emailVerified) {
          if (asked) {
            setMessage('Your email is not confirmed yet. Please open the link we sent you.');
          }
          return;
        }
        setMessage(null);
        // A new token: the old one still says "not confirmed".
        await loginWithFirebase(await account.getIdToken(true), false);
        toast.success('Email confirmed. Welcome!');
        router.push(redirectTo);
        router.refresh();
      } catch (error) {
        const known = fromFirebaseError(error);
        if (known instanceof ApiClientError && known.code === 'SIGN_IN_AGAIN') {
          router.push(loginHref);
        } else if (asked || !(known instanceof ApiClientError && known.status === 0)) {
          setMessage(
            known instanceof ApiClientError
              ? known.message
              : 'An unexpected error occurred. Please try again.',
          );
        }
      } finally {
        busy.current = false;
        setIsChecking(false);
      }
    },
    [account, loginHref, loginWithFirebase, redirectTo, router],
  );

  // Back from the mail app or the tab the link opened.
  useEffect(() => {
    const onFocus = () => void check(false);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [check]);

  async function resend() {
    if (!account) {
      return;
    }
    setIsSending(true);
    setMessage(null);
    try {
      await sendEmailVerification(account);
      toast.success('Email sent. Please check your inbox and spam folder.');
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      const known = fromFirebaseError(error);
      setMessage(
        known instanceof ApiClientError ? known.message : 'We could not send the email right now.',
      );
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } finally {
      setIsSending(false);
    }
  }

  if (account === undefined) {
    return <AuthNotice icon={Loader2} tone="brand" spin title="One moment..." text="" />;
  }

  if (!account) {
    return (
      <AuthNotice
        icon={Mail}
        tone="brand"
        title="Confirm your email"
        text="Open the link in the email we sent you, then sign in. Need a new link? Sign in and we will help you send it again."
      >
        <a href={loginHref} className="btn btn-dark btn-lg w-full max-w-xs">
          Go to sign in
        </a>
      </AuthNotice>
    );
  }

  return (
    <AuthNotice
      icon={Mail}
      tone="brand"
      title="Check your email"
      text={
        <>
          We sent a link to <span className="font-medium text-gray-900">{account.email}</span>. Open
          it to confirm your email, then come back here. Please check your spam folder too.
        </>
      }
    >
      {message && (
        <div
          role="alert"
          className="border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600"
        >
          {message}
        </div>
      )}
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          className="btn btn-dark btn-lg w-full max-w-xs"
          onClick={() => void check(true)}
          disabled={isChecking}
        >
          {isChecking ? 'Checking...' : 'I have confirmed my email'}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-lg w-full max-w-xs"
          onClick={() => void resend()}
          disabled={isSending || cooldown > 0}
        >
          {isSending
            ? 'Sending...'
            : cooldown > 0
              ? `Send again in ${cooldown}s`
              : 'Send the email again'}
        </button>
        <a href={loginHref} className="text-sm text-gray-700 transition-colors hover:text-primary">
          Use another account
        </a>
      </div>
    </AuthNotice>
  );
}
