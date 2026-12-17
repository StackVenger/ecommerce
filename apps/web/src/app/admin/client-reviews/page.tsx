'use client';

import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  ImagePlus,
  MessageSquareQuote,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { EmptyState, LoadingState, PageHeader } from '@/components/ui/bento';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { cn } from '@/lib/utils';

interface ClientReview {
  id: string;
  imageUrl: string;
  caption: string | null;
  isActive: boolean;
  sortOrder: number;
}

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Admin → Content → Client reviews: photos of customer reviews for the home
 * page slider. Upload, caption, order, hide and delete them here; place or
 * hide the whole section in Home page layout.
 */
export default function AdminClientReviewsPage() {
  const [reviews, setReviews] = useState<ClientReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/admin/client-reviews');
      setReviews((data?.data ?? []) as ClientReview[]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load client reviews'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (files: FileList | null) => {
    const list = Array.from(files ?? []).filter((f) => {
      if (!f.type.startsWith('image/')) {
        toast.error(`${f.name} is not an image`);
        return false;
      }
      if (f.size > MAX_BYTES) {
        toast.error(`${f.name} is larger than 10 MB`);
        return false;
      }
      return true;
    });
    if (list.length === 0) {
      return;
    }
    setUploading(list.length);
    let added = 0;
    for (const file of list) {
      try {
        const body = new FormData();
        body.append('file', file);
        const { data } = await apiClient.post('/upload/image', body, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        const url = (data?.data?.url ?? data?.url) as string | undefined;
        if (!url) {
          throw new Error('Upload returned no URL');
        }
        await apiClient.post('/admin/client-reviews', { imageUrl: url });
        added += 1;
      } catch (err) {
        toast.error(getApiErrorMessage(err, `Failed to upload ${file.name}`));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (added > 0) {
      toast.success(added === 1 ? 'Review photo added' : `${added} review photos added`);
    }
    if (fileInput.current) {
      fileInput.current.value = '';
    }
    await load();
  };

  const patch = async (id: string, body: Partial<Pick<ClientReview, 'caption' | 'isActive'>>) => {
    setBusyId(id);
    try {
      const { data } = await apiClient.patch(`/admin/client-reviews/${id}`, body);
      const row = data?.data as ClientReview;
      setReviews((list) => list.map((r) => (r.id === id ? row : r)));
      if (body.isActive !== undefined) {
        toast.success(body.isActive ? 'Shown on the home page' : 'Hidden from the home page');
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save'));
    } finally {
      setBusyId(null);
    }
  };

  const move = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= reviews.length) {
      return;
    }
    const next = [...reviews];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setReviews(next);
    try {
      await apiClient.post('/admin/client-reviews/reorder', { ids: next.map((r) => r.id) });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save the order'));
      await load();
    }
  };

  const remove = async (review: ClientReview) => {
    const ok = await confirm({
      title: 'Delete this review photo?',
      description: 'It disappears from the home page slider. This can’t be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    setBusyId(review.id);
    try {
      await apiClient.delete(`/admin/client-reviews/${review.id}`);
      setReviews((list) => list.filter((r) => r.id !== review.id));
      toast.success('Review photo deleted');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete'));
    } finally {
      setBusyId(null);
    }
  };

  const shown = reviews.filter((r) => r.isActive).length;

  return (
    <div>
      {dialog}
      <PageHeader
        title="Client reviews"
        description={
          <>
            Photos of customer reviews, shown as a sliding row on the home page ({shown} shown).
            Place or hide the section in{' '}
            <Link href="/admin/appearance/home" className="text-primary hover:underline">
              Home page layout
            </Link>
            .
          </>
        }
        actions={
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void upload(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading > 0}
              className="btn btn-primary"
            >
              <ImagePlus className="h-4 w-4" strokeWidth={2} />
              {uploading > 0 ? `Uploading ${uploading}…` : 'Upload photos'}
            </button>
          </>
        }
      />

      {loading ? (
        <LoadingState label="Loading client reviews" className="min-h-[300px]" />
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={MessageSquareQuote}
          title="No review photos yet"
          description="Upload screenshots or photos of customer reviews. You can pick several at once."
          action={
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="btn btn-primary"
            >
              <ImagePlus className="h-4 w-4" strokeWidth={2} /> Upload photos
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {reviews.map((review, i) => (
            <div
              key={review.id}
              className={cn(
                'flex flex-col border bg-card',
                review.isActive ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70',
              )}
            >
              <div className="relative bg-gray-50">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={review.imageUrl}
                  alt={review.caption || `Review photo ${i + 1}`}
                  className="aspect-[4/5] w-full object-cover object-center"
                />
                <span className="absolute left-2 top-2 bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">
                  {i + 1}
                </span>
                {!review.isActive && (
                  <span className="absolute right-2 top-2 bg-gray-800 px-1.5 py-0.5 text-xs text-white">
                    Hidden
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-2 p-2">
                <input
                  type="text"
                  defaultValue={review.caption ?? ''}
                  maxLength={120}
                  placeholder="Caption (optional)"
                  aria-label={`Caption for photo ${i + 1}`}
                  className="field-input h-9 text-sm"
                  onBlur={(e) => {
                    const value = e.target.value.trim();
                    if (value !== (review.caption ?? '')) {
                      void patch(review.id, { caption: value });
                    }
                  }}
                />
                <div className="mt-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void move(i, -1)}
                    disabled={i === 0}
                    className="btn btn-soft btn-sm px-2"
                    aria-label="Move earlier"
                    title="Move earlier"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void move(i, 1)}
                    disabled={i === reviews.length - 1}
                    className="btn btn-soft btn-sm px-2"
                    aria-label="Move later"
                    title="Move later"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void patch(review.id, { isActive: !review.isActive })}
                    disabled={busyId === review.id}
                    className="btn btn-soft btn-sm ml-auto px-2"
                    aria-label={review.isActive ? 'Hide' : 'Show'}
                    title={review.isActive ? 'Hide from the home page' : 'Show on the home page'}
                  >
                    {review.isActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(review)}
                    disabled={busyId === review.id}
                    className="btn btn-danger-soft btn-sm px-2"
                    aria-label="Delete"
                    title="Delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
