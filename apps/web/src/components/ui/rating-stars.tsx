import { Star } from 'lucide-react';

import { cn } from '@/lib/utils';

export type StarFill = 'full' | 'half' | 'empty';

/**
 * How to fill the five stars. A whole rating fills whole stars; any fraction
 * makes the next star a half one (3.5 is three and a half). The rating is
 * first rounded to one decimal, so the stars match the number beside them.
 */
export function starFills(rating: number): StarFill[] {
  const shown = Math.round(rating * 10) / 10;
  return [1, 2, 3, 4, 5].map((star) =>
    shown >= star ? 'full' : shown > star - 1 ? 'half' : 'empty',
  );
}

/** Five stars for a rating. `className` sets the size of each star. */
export function RatingStars({ rating, className }: { rating: number; className?: string }) {
  const size = cn('h-3.5 w-3.5 shrink-0', className);
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {starFills(rating).map((fill, i) => (
        <span key={i} className="relative inline-flex" data-star={fill}>
          <Star
            className={cn(
              size,
              fill === 'full' ? 'fill-amber-400 text-amber-400' : 'fill-gray-200 text-gray-200',
            )}
          />
          {fill === 'half' && (
            <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
              <Star className={cn(size, 'max-w-none fill-amber-400 text-amber-400')} />
            </span>
          )}
        </span>
      ))}
    </span>
  );
}
