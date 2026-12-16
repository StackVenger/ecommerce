'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface LightboxImage {
  url: string;
  alt: string;
}

/**
 * Full-screen product image viewer: close button / Esc / click outside to
 * close, arrows / arrow keys / swipe to move between images.
 */
export function ImageLightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: LightboxImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const count = images.length;
  const swipeStartX = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const go = (step: number) => onIndexChange((index + step + count) % count);
  // Latest handlers for the key listener without re-subscribing each render.
  const goRef = useRef(go);
  goRef.current = go;
  const closeFnRef = useRef(onClose);
  closeFnRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeFnRef.current();
      } else if (e.key === 'ArrowRight') {
        goRef.current(1);
      } else if (e.key === 'ArrowLeft') {
        goRef.current(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const image = images[index] ?? images[0];
  if (!image) {
    return null;
  }

  // Rendered on <body> so no sticky / stacked parent (or the site header)
  // can sit above it.
  return createPortal(
    // Clicking the dark backdrop closes; keys are handled on window above.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Product images"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90"
      onClick={onClose}
      onTouchStart={(e) => {
        swipeStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = swipeStartX.current;
        const end = e.changedTouches[0]?.clientX;
        swipeStartX.current = null;
        if (start === null || end === undefined || count < 2) {
          return;
        }
        const moved = end - start;
        if (Math.abs(moved) >= 40) {
          go(moved < 0 ? 1 : -1);
        }
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <img
        src={image.url}
        alt={image.alt}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] max-w-[94vw] select-none object-contain"
      />

      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30"
      >
        <X className="h-6 w-6" />
      </button>

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              go(-1);
            }}
            aria-label="Previous image"
            className="absolute left-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30 sm:left-6"
          >
            <ChevronLeft className="h-7 w-7" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            aria-label="Next image"
            className="absolute right-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/30 sm:right-6"
          >
            <ChevronRight className="h-7 w-7" />
          </button>
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-sm tabular-nums text-white">
            {index + 1} / {count}
          </span>
        </>
      )}
    </div>,
    document.body,
  );
}
