'use client';

import { ChevronLeft, ChevronRight, Maximize, Minimize, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface LightboxImage {
  url: string;
  alt: string;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.25;

// Dark, outlined buttons so the icons stay visible over white product
// photos as well as the dark backdrop (and in either colour mode).
const CONTROL =
  'flex items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30 backdrop-blur-sm transition hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-40';

// Every zoom level is a 25% step between 100% and 200%.
const clampZoom = (z: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z / ZOOM_STEP) * ZOOM_STEP));

/**
 * Full-screen product image viewer: close button / Esc / click outside to
 * close, arrows / arrow keys / swipe to move between images, zoom (buttons,
 * +/- keys, wheel, double-click, pinch) with drag to pan, and a full-screen
 * toggle where the browser supports it.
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
  const dialogRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const swipeStartX = useRef<number | null>(null);

  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  // Pointer tracking for drag-to-pan and pinch-to-zoom.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const gestured = useRef(false); // a pan or pinch happened: not a click/swipe

  const lastWheel = useRef(0);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const clampOffset = (x: number, y: number, z: number) => {
    const img = imgRef.current;
    if (!img || z <= 1) {
      return { x: 0, y: 0 };
    }
    const maxX = ((z - 1) * img.offsetWidth) / 2;
    const maxY = ((z - 1) * img.offsetHeight) / 2;
    return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
  };

  const applyZoom = (next: number) => {
    const z = clampZoom(next);
    setZoom(z);
    setOffset((o) => clampOffset(o.x, o.y, z));
  };

  const go = (step: number) => onIndexChange((index + step + count) % count);

  // Latest handlers for the key listener without re-subscribing each render.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // In full screen the browser uses Esc to leave it first.
      if (!document.fullscreenElement) {
        onClose();
      }
    } else if (e.key === 'ArrowRight' && count > 1) {
      go(1);
    } else if (e.key === 'ArrowLeft' && count > 1) {
      go(-1);
    } else if (e.key === '+' || e.key === '=') {
      applyZoom(zoomRef.current + ZOOM_STEP);
    } else if (e.key === '-') {
      applyZoom(zoomRef.current - ZOOM_STEP);
    } else if (e.key === '0') {
      applyZoom(1);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.body.style.overflow = overflow;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  // A new image always starts un-zoomed.
  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [index]);

  // Wheel zoom; a non-passive listener so the page itself doesn't scroll.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // One 25% step per wheel gesture tick (throttled for trackpads).
      const now = Date.now();
      if (e.deltaY === 0 || now - lastWheel.current < 150) {
        return;
      }
      lastWheel.current = now;
      const z = clampZoom(zoomRef.current + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
      setZoom(z);
      setOffset((o) => clampOffset(o.x, o.y, z));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void dialogRef.current?.requestFullscreen().catch(() => undefined);
    }
  };

  const image = images[index] ?? images[0];
  if (!image) {
    return null;
  }

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  // Rendered on <body> so no sticky / stacked parent (or the site header)
  // can sit above it.
  return createPortal(
    // Clicking the dark backdrop closes; keys are handled on window above.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Product images"
      className="fixed inset-0 z-[100] flex touch-none items-center justify-center overflow-hidden bg-black/95"
      onClick={(e) => {
        if (e.target === e.currentTarget && !gestured.current) {
          onClose();
        }
      }}
      onTouchStart={(e) => {
        swipeStartX.current = e.touches.length === 1 ? (e.touches[0]?.clientX ?? null) : null;
      }}
      onTouchEnd={(e) => {
        const start = swipeStartX.current;
        const end = e.changedTouches[0]?.clientX;
        swipeStartX.current = null;
        if (
          start === null ||
          end === undefined ||
          count < 2 ||
          zoomRef.current > 1 ||
          pinch.current
        ) {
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
        ref={imgRef}
        src={image.url}
        alt={image.alt}
        draggable={false}
        onClick={stop}
        onDoubleClick={() => applyZoom(zoom > 1 ? 1 : MAX_ZOOM)}
        onPointerDown={(e) => {
          gestured.current = false;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture(e.pointerId);
          if (pointers.current.size === 2) {
            pinch.current = { dist: distance(), zoom: zoomRef.current };
          }
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) {
            return;
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pinch.current && pointers.current.size === 2) {
            const d = distance();
            if (pinch.current.dist > 0) {
              gestured.current = true;
              applyZoom((pinch.current.zoom * d) / pinch.current.dist);
            }
          } else if (zoomRef.current > 1 && pointers.current.size === 1) {
            const dx = e.clientX - prev.x;
            const dy = e.clientY - prev.y;
            if (dx !== 0 || dy !== 0) {
              gestured.current = true;
              setOffset((o) => clampOffset(o.x + dx, o.y + dy, zoomRef.current));
            }
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) {
            // Clear after the touchend that follows, so it isn't read as a swipe.
            setTimeout(() => {
              pinch.current = null;
            }, 0);
          }
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
          transition: pointers.current.size > 0 ? 'none' : 'transform 150ms ease-out',
        }}
        className={`max-h-[88vh] max-w-[94vw] select-none object-contain ${
          zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        } ${isFullscreen ? 'max-h-[96vh] max-w-[98vw]' : ''}`}
      />

      {/* Toolbar: zoom out / level / zoom in / full screen / close */}
      <div className="absolute right-3 top-3 flex items-center gap-2 sm:right-4 sm:top-4">
        <button
          type="button"
          onClick={(e) => {
            stop(e);
            applyZoom(zoom - ZOOM_STEP);
          }}
          disabled={zoom <= MIN_ZOOM}
          aria-label="Zoom out"
          title="Zoom out (-)"
          className={`${CONTROL} h-10 w-10`}
        >
          <ZoomOut className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            stop(e);
            applyZoom(1);
          }}
          aria-label="Reset zoom"
          title="Reset zoom (0)"
          className={`${CONTROL} hidden h-10 min-w-[3.5rem] px-2 text-sm tabular-nums sm:flex`}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={(e) => {
            stop(e);
            applyZoom(zoom + ZOOM_STEP);
          }}
          disabled={zoom >= MAX_ZOOM}
          aria-label="Zoom in"
          title="Zoom in (+)"
          className={`${CONTROL} h-10 w-10`}
        >
          <ZoomIn className="h-5 w-5" />
        </button>
        {canFullscreen && (
          <button
            type="button"
            onClick={(e) => {
              stop(e);
              toggleFullscreen();
            }}
            aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            className={`${CONTROL} h-10 w-10`}
          >
            {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
          </button>
        )}
        <button
          ref={closeRef}
          type="button"
          onClick={(e) => {
            stop(e);
            onClose();
          }}
          aria-label="Close"
          title="Close (Esc)"
          className={`${CONTROL} h-10 w-10`}
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              stop(e);
              go(-1);
            }}
            aria-label="Previous image"
            className={`${CONTROL} absolute left-3 top-1/2 h-12 w-12 -translate-y-1/2 sm:left-6`}
          >
            <ChevronLeft className="h-7 w-7" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              stop(e);
              go(1);
            }}
            aria-label="Next image"
            className={`${CONTROL} absolute right-3 top-1/2 h-12 w-12 -translate-y-1/2 sm:right-6`}
          >
            <ChevronRight className="h-7 w-7" />
          </button>
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-sm tabular-nums text-white ring-1 ring-white/30">
            {index + 1} / {count}
          </span>
        </>
      )}
    </div>,
    document.body,
  );
}
