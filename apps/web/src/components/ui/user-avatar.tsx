'use client';

import { User } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * A person's picture, filling the box it sits in. Without a picture, or when
 * it can't be loaded, `children` (an icon or initials) is shown instead.
 */
export function UserPhoto({ src, children }: { src?: string | null; children: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!src || src === broken) {
    return <>{children}</>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // A picture that failed before the page's scripts ran sends no event.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) {
          setBroken(src);
        }
      }}
      src={src}
      alt=""
      // Google refuses some of its profile pictures when told the page.
      referrerPolicy="no-referrer"
      onError={() => setBroken(src)}
      className="h-full w-full object-cover"
    />
  );
}

/** Round profile picture, with a person icon for people without one. */
export function UserAvatar({ src, className }: { src?: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-primary',
        className,
      )}
    >
      <UserPhoto src={src}>
        <User className="h-1/2 w-1/2" strokeWidth={1.75} />
      </UserPhoto>
    </span>
  );
}
