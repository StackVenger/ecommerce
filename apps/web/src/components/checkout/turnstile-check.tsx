'use client';

import { useEffect, useRef, useState } from 'react';

interface Turnstile {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<Turnstile> | null = null;

/** Loads Cloudflare's script once, and only for customers who need the check. */
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile missing'));
    script.onerror = () => reject(new Error('Turnstile did not load'));
    document.head.appendChild(script);
  }).catch((err) => {
    loading = null; // a retry may work
    throw err;
  });
  return loading;
}

/** The security check at checkout. Give it a new `key` for every new attempt: a token works once. */
export function TurnstileCheck({
  siteKey,
  onToken,
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onToken);
  report.current = onToken;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let widget: string | undefined;
    let gone = false;
    setFailed(false);
    loadTurnstile()
      .then((turnstile) => {
        if (gone || !box.current) {
          return;
        }
        widget = turnstile.render(box.current, {
          sitekey: siteKey,
          action: 'checkout',
          callback: (token: string) => report.current(token),
          'expired-callback': () => report.current(null),
          'error-callback': () => {
            report.current(null);
            setFailed(true);
          },
        });
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      if (widget) {
        window.turnstile?.remove(widget);
      }
    };
  }, [siteKey, attempt]);

  return (
    <div>
      <div ref={box} />
      {failed && (
        <p role="alert" className="mt-2 text-sm text-rose-600">
          The security check could not load.{' '}
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="underline">
            Try again
          </button>
        </p>
      )}
    </div>
  );
}
