'use client';

import { MessageSquareQuote } from 'lucide-react';
import { useState } from 'react';

import { ImageLightbox } from '@/components/products/image-lightbox';
import { SectionHeader } from '@/components/ui/bento';
import { ScrollRail } from '@/components/ui/scroll-rail';

export interface ClientReviewPhoto {
  id: string;
  imageUrl: string;
  caption: string | null;
}

/**
 * Home page "Client Reviews": photos the admin uploads (Admin → Content →
 * Client reviews), sliding by themselves; a tap opens the full photo.
 */
export function ClientReviewsSection({
  heading,
  reviews,
}: {
  heading: string;
  reviews: ClientReviewPhoto[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (reviews.length === 0) {
    return null;
  }
  const alt = (r: ClientReviewPhoto, i: number) => r.caption || `Customer review ${i + 1}`;
  return (
    <section className="site-container px-4 pt-4 sm:pt-6">
      <div className="rounded-[2rem] border border-foreground/[0.04] bg-card p-5 shadow-bento sm:rounded-[2.5rem] sm:p-8">
        <SectionHeader
          as="h2"
          icon={MessageSquareQuote}
          title={heading}
          caption="What our customers say"
        />
        <ScrollRail
          label={heading}
          autoPlayMs={3000}
          itemClassName="w-[72%] sm:w-[40%] md:w-[31%] lg:w-[23.5%]"
        >
          {reviews.map((review, i) => (
            <figure key={review.id}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                className="group block w-full overflow-hidden rounded-2xl border border-foreground/[0.06] bg-gray-50"
                aria-label={`Open ${alt(review, i)}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={review.imageUrl}
                  alt={alt(review, i)}
                  loading="lazy"
                  draggable={false}
                  className="aspect-[4/5] h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
                />
              </button>
              {review.caption && (
                <figcaption className="mt-2 truncate text-center text-sm text-gray-600">
                  {review.caption}
                </figcaption>
              )}
            </figure>
          ))}
        </ScrollRail>
        {open !== null && (
          <ImageLightbox
            images={reviews.map((r, i) => ({ url: r.imageUrl, alt: alt(r, i) }))}
            index={open}
            onIndexChange={setOpen}
            onClose={() => setOpen(null)}
          />
        )}
      </div>
    </section>
  );
}
