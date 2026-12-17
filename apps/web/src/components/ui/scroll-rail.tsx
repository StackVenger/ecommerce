'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Children, useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * A row of items that slides sideways: arrow buttons on both sides, swipe on
 * phones, and (with autoPlayMs) an automatic step to the next item that
 * starts over at the end. Auto-sliding pauses while the pointer is over the
 * row, while it has keyboard focus, for a while after a touch, when the tab
 * is hidden, and never runs for people who ask for reduced motion.
 */
export function ScrollRail({
  children,
  label,
  itemClassName,
  autoPlayMs,
  className,
}: {
  children: React.ReactNode;
  /** Accessible name for the row and its buttons. */
  label: string;
  /** Item widths, e.g. "w-[46%] sm:w-[31%] lg:w-[23%]". */
  itemClassName: string;
  autoPlayMs?: number;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const paused = useRef(false);
  const touchTimer = useRef<ReturnType<typeof setTimeout>>();

  const update = useCallback(() => {
    const el = track.current;
    if (!el) {
      return;
    }
    setEdge({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    const el = track.current;
    if (!el) {
      return;
    }
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [update]);

  const glide = useRef<number | null>(null);

  /**
   * Glide to a scroll position: slow start, slow stop (ease-in-out), about
   * 0.6 s per card. Snapping is off while gliding, otherwise the browser
   * pulls the row to a card mid-way and it jerks.
   */
  const glideTo = useCallback((left: number) => {
    const el = track.current;
    if (!el) {
      return;
    }
    if (glide.current !== null) {
      cancelAnimationFrame(glide.current);
    }
    const from = el.scrollLeft;
    const distance = left - from;
    if (Math.abs(distance) < 1) {
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.scrollLeft = left;
      return;
    }
    const duration = Math.min(1000, 450 + Math.abs(distance) * 0.5);
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    el.style.scrollSnapType = 'none';
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      el.scrollLeft = from + distance * ease(t);
      if (t < 1) {
        glide.current = requestAnimationFrame(frame);
      } else {
        glide.current = null;
        el.style.scrollSnapType = '';
      }
    };
    glide.current = requestAnimationFrame(frame);
  }, []);

  useEffect(
    () => () => {
      if (glide.current !== null) {
        cancelAnimationFrame(glide.current);
      }
    },
    [],
  );

  /** One card to the left or right; past the end, back to the start. */
  const step = useCallback(
    (dir: 1 | -1, wrap = false) => {
      const el = track.current;
      const first = el?.firstElementChild as HTMLElement | null;
      if (!el || !first) {
        return;
      }
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const card = first.getBoundingClientRect().width + gap;
      const max = el.scrollWidth - el.clientWidth;
      if (wrap && dir === 1 && el.scrollLeft >= max - 4) {
        glideTo(0);
        return;
      }
      // Land on a card edge even if a swipe left the row between cards.
      const index = Math.round(el.scrollLeft / card) + dir;
      glideTo(Math.max(0, Math.min(max, index * card)));
    },
    [glideTo],
  );

  useEffect(() => {
    if (!autoPlayMs || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = setInterval(() => {
      if (!paused.current && !document.hidden) {
        step(1, true);
      }
    }, autoPlayMs);
    return () => clearInterval(timer);
  }, [autoPlayMs, step]);

  useEffect(() => () => clearTimeout(touchTimer.current), []);

  const scrollable = !(edge.start && edge.end);
  const arrow =
    'absolute top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-gray-200 bg-card/95 text-gray-800 shadow-md transition hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-0';

  return (
    <div
      className={cn('relative', className)}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') {
          paused.current = true;
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') {
          paused.current = false;
        }
      }}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
      onTouchStart={() => {
        paused.current = true;
        clearTimeout(touchTimer.current);
        touchTimer.current = setTimeout(() => (paused.current = false), 8000);
      }}
    >
      <div
        ref={track}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:gap-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {Children.map(children, (child) => (
          <div className={cn('shrink-0 snap-start', itemClassName)}>{child}</div>
        ))}
      </div>
      {scrollable && (
        <>
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={edge.start}
            aria-label={`Previous — ${label}`}
            className={cn(arrow, 'left-1 sm:-left-4')}
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={edge.end}
            aria-label={`Next — ${label}`}
            className={cn(arrow, 'right-1 sm:-right-4')}
          >
            <ChevronRight className="h-5 w-5" strokeWidth={2} />
          </button>
        </>
      )}
    </div>
  );
}
