'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { UserAvatar } from '@/components/ui/user-avatar';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

interface Review {
  id: string;
  rating: number;
  title: string | null;
  comment: string | null;
  status: string;
  adminReply: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string; avatar: string | null };
  product: { id: string; name: string; slug: string; images: string[] };
}

interface Pagination {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const STATUS_TABS = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const;

export default function AdminReviewsPage() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [status, setStatus] = useState<string>('PENDING');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [responseText, setResponseText] = useState('');
  const { confirm, dialog: confirmDialog } = useConfirm();

  const fetchReviews = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '20');
      if (status !== 'ALL') {
        params.set('status', status);
      }

      const { data } = await apiClient.get(`/admin/reviews?${params}`);
      const result = data.data ?? data;
      setReviews(result.reviews ?? result ?? []);
      setPagination(result.pagination ?? null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load reviews'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReviews();
  }, [page, status]);

  const moderate = async (id: string, newStatus: 'APPROVED' | 'REJECTED') => {
    try {
      await apiClient.patch(`/admin/reviews/${id}/moderate`, { status: newStatus });
      fetchReviews();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update review status'));
    }
  };

  /** Save the store's reply; an empty reply removes it. */
  const submitResponse = async (id: string, text = responseText) => {
    try {
      await apiClient.post(`/admin/reviews/${id}/respond`, { response: text.trim() });
      toast.success(text.trim() ? 'Reply saved' : 'Reply removed');
      setRespondingId(null);
      setResponseText('');
      fetchReviews();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save the reply'));
    }
  };

  const startResponding = (review: { id: string; adminReply: string | null }) => {
    setRespondingId(review.id);
    // Editing starts from the current reply.
    setResponseText(review.adminReply ?? '');
  };

  const deleteReview = async (id: string) => {
    const ok = await confirm({
      title: 'Permanently delete this review?',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    try {
      await apiClient.delete(`/admin/reviews/${id}`);
      fetchReviews();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete review'));
    }
  };

  const statusColor = (s: string) => {
    switch (s) {
      case 'APPROVED':
        return 'bg-emerald-50 text-emerald-600';
      case 'REJECTED':
        return 'bg-rose-50 text-rose-600';
      default:
        return 'bg-amber-50 text-amber-600';
    }
  };

  return (
    <div className="space-y-6">
      {confirmDialog}
      <div>
        <h1 className="page-title">Review Moderation</h1>
        <p className="page-subtitle">{pagination ? `${pagination.total} reviews` : 'Loading...'}</p>
      </div>

      {/* Status Tabs */}
      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-[1.5rem] border border-foreground/[0.04] bg-card p-2 shadow-bento scrollbar-none">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            onClick={() => {
              setStatus(tab);
              setPage(1);
            }}
            className={`chip uppercase tracking-wider ${status === tab ? 'chip-active' : ''}`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Reviews List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-lg bg-gray-100" />
          ))}
        </div>
      ) : reviews.length === 0 ? (
        <p className="py-12 text-center text-gray-400">No reviews found</p>
      ) : (
        <div className="space-y-4">
          {reviews.map((review) => (
            <div key={review.id} className="bento-tile p-5">
              <div className="flex items-start justify-between">
                <div className="flex gap-3">
                  {review.product.images?.[0] && (
                    <img
                      src={review.product.images[0]}
                      alt=""
                      className="h-12 w-12 rounded-md object-cover"
                    />
                  )}
                  <div>
                    <p className="text-sm font-medium text-gray-900">{review.product.name}</p>
                    <p className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                      <UserAvatar src={review.user.avatar} className="h-6 w-6" />
                      <span>
                        by {review.user.firstName} {review.user.lastName} ({review.user.email})
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`pill ${statusColor(review.status)}`}>{review.status}</span>
                  <span className="text-xs text-gray-400">
                    {new Date(review.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="mt-3">
                <div className="flex gap-0.5 text-sm">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <span
                      key={s}
                      className={s <= review.rating ? 'text-yellow-400' : 'text-gray-300'}
                    >
                      ★
                    </span>
                  ))}
                </div>
                {review.title && <p className="mt-1 font-medium text-gray-800">{review.title}</p>}
                {review.comment && <p className="mt-1 text-sm text-gray-600">{review.comment}</p>}
              </div>

              {review.adminReply && (
                <div className="mt-3 rounded-md bg-brand-50 p-3">
                  <p className="text-xs font-medium text-brand-700">Your Response</p>
                  <p className="text-sm text-brand-600">{review.adminReply}</p>
                </div>
              )}

              {/* Response Form */}
              {respondingId === review.id && (
                <div className="mt-3 space-y-2">
                  <textarea
                    value={responseText}
                    onChange={(e) => setResponseText(e.target.value)}
                    placeholder="Write a reply to this review..."
                    rows={3}
                    maxLength={2000}
                    className="field-input w-full text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => submitResponse(review.id)}
                      disabled={!responseText.trim()}
                      className="btn btn-primary btn-sm"
                    >
                      {review.adminReply ? 'Save reply' : 'Send reply'}
                    </button>
                    <button onClick={() => setRespondingId(null)} className="btn btn-soft btn-sm">
                      Cancel
                    </button>
                    {review.adminReply && (
                      <button
                        onClick={() => submitResponse(review.id, '')}
                        className="ml-auto px-3 py-1 text-xs font-semibold text-rose-500 hover:bg-rose-50"
                      >
                        Remove reply
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="mt-3 flex gap-2 border-t pt-3">
                {review.status === 'PENDING' && (
                  <>
                    <button
                      onClick={() => moderate(review.id, 'APPROVED')}
                      className="rounded-xl bg-emerald-50 px-4 py-2 text-xs text-emerald-600 hover:bg-emerald-100 font-bold transition-all"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => moderate(review.id, 'REJECTED')}
                      className="rounded-xl bg-rose-50 px-4 py-2 text-xs text-rose-600 hover:bg-rose-100 font-bold transition-all"
                    >
                      Reject
                    </button>
                  </>
                )}
                <button onClick={() => startResponding(review)} className="btn btn-soft btn-sm">
                  {review.adminReply ? 'Edit reply' : 'Respond'}
                </button>
                <button
                  onClick={() => deleteReview(review.id)}
                  className="ml-auto rounded-xl px-4 py-2 text-xs text-rose-500 hover:bg-rose-50 font-bold transition-all"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">
            Page {pagination.page} of {pagination.pages}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="rounded-md border px-3 py-1 text-sm disabled:opacity-50"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
              disabled={page === pagination.pages}
              className="rounded-md border px-3 py-1 text-sm disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
