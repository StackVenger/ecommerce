'use client';

import { applyActionCode, checkActionCode, verifyPasswordResetCode } from 'firebase/auth';
import { CheckCircle2, Loader2, Mail, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

import { AuthNotice } from '@/components/auth/auth-notice';
import { NewPasswordForm } from '@/components/auth/new-password-form';
import { ResetLinkInvalid } from '@/components/auth/reset-link-invalid';
import { firebaseResetPassword } from '@/lib/api/auth';
import { getFirebaseAuth } from '@/lib/firebase';

type State =
  | { step: 'checking' }
  | { step: 'offline' }
  | { step: 'invalid' }
  | { step: 'invalid-reset' }
  | { step: 'confirm'; email: string; code: string }
  | { step: 'confirmed' }
  | { step: 'new-password'; email: string; code: string };

async function openLink(mode: string | null, code: string | null): Promise<State> {
  const isReset = mode === 'resetPassword';
  if (!code) {
    return { step: 'invalid' };
  }
  try {
    if (isReset) {
      const email = await verifyPasswordResetCode(getFirebaseAuth(), code);
      return { step: 'new-password', email, code };
    }
    if (mode === 'verifyEmail') {
      const { data } = await checkActionCode(getFirebaseAuth(), code);
      return { step: 'confirm', email: data.email ?? '', code };
    }
    if (mode === 'recoverEmail' || mode === 'verifyAndChangeEmail') {
      await applyActionCode(getFirebaseAuth(), code);
      return { step: 'confirmed' };
    }
    return { step: 'invalid' };
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/network-request-failed') {
      return { step: 'offline' };
    }
    return { step: isReset ? 'invalid-reset' : 'invalid' };
  }
}

async function confirmEmail(code: string): Promise<State> {
  try {
    await applyActionCode(getFirebaseAuth(), code);
    return { step: 'confirmed' };
  } catch (error) {
    const offline = (error as { code?: string }).code === 'auth/network-request-failed';
    return { step: offline ? 'offline' : 'invalid' };
  }
}

/** Where the links in Firebase's emails open (set in the Firebase console). */
function ActionContent() {
  const params = useSearchParams();
  const [state, setState] = useState<State>({ step: 'checking' });
  const [isConfirming, setIsConfirming] = useState(false);
  const opened = useRef(false);

  useEffect(() => {
    // Once only: a confirmation link works a single time.
    if (opened.current) {
      return;
    }
    opened.current = true;
    void openLink(params.get('mode'), params.get('oobCode')).then((next) => {
      if (next.step !== 'offline') {
        // The code is a secret: keep it out of the history and of analytics.
        window.history.replaceState(null, '', '/auth/action');
      }
      setState(next);
    });
  }, [params]);

  switch (state.step) {
    case 'checking':
      return (
        <AuthNotice
          icon={Loader2}
          tone="brand"
          spin
          title="One moment..."
          text="Checking your link."
        />
      );
    case 'new-password':
      return (
        <NewPasswordForm
          email={state.email}
          onSave={(password) => firebaseResetPassword(state.code, password)}
        />
      );
    case 'confirm':
      // Not at once: an account someone else made with this address must not
      // be confirmed by just opening the link (mail scanners do that too).
      return (
        <AuthNotice
          icon={Mail}
          tone="brand"
          title="Confirm your email"
          text={
            <>
              Did you create an account with{' '}
              <span className="font-medium text-gray-900">{state.email}</span>? If it wasn&apos;t
              you, close this page and nothing happens.
            </>
          }
        >
          <button
            type="button"
            className="btn btn-dark btn-lg w-full max-w-xs"
            disabled={isConfirming}
            onClick={() => {
              setIsConfirming(true);
              void confirmEmail(state.code).then(setState);
            }}
          >
            {isConfirming ? 'Confirming...' : 'Yes, confirm my email'}
          </button>
        </AuthNotice>
      );
    case 'invalid-reset':
      return <ResetLinkInvalid />;
    case 'confirmed':
      return (
        <AuthNotice
          icon={CheckCircle2}
          tone="success"
          title="Email confirmed!"
          text="Thank you. You can sign in now."
        >
          <Link href="/login" className="btn btn-dark btn-lg w-full max-w-xs">
            Go to sign in
          </Link>
        </AuthNotice>
      );
    case 'offline':
      return (
        <AuthNotice
          icon={XCircle}
          tone="error"
          title="No connection"
          text="We could not check your link. Please check your internet."
        >
          <button
            type="button"
            className="btn btn-dark btn-lg w-full max-w-xs"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </AuthNotice>
      );
    default:
      return (
        <AuthNotice
          icon={XCircle}
          tone="error"
          title="This link no longer works"
          text="It has expired or was already used. If you have confirmed your email, just sign in. Otherwise sign in to get a new link."
        >
          <Link href="/login" className="btn btn-dark btn-lg w-full max-w-xs">
            Go to sign in
          </Link>
        </AuthNotice>
      );
  }
}

export default function AuthActionPage() {
  return (
    <Suspense fallback={<div className="w-full" />}>
      <ActionContent />
    </Suspense>
  );
}
