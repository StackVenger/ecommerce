'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';

import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

type BannerPosition = 'HERO' | 'SIDEBAR' | 'FOOTER' | 'POPUP';

const BANNER_POSITIONS: { value: BannerPosition; label: string; hint: string }[] = [
  { value: 'HERO', label: 'Hero (homepage carousel)', hint: 'Top of homepage' },
  { value: 'SIDEBAR', label: 'Sidebar (homepage promo strip)', hint: 'Below hero on home' },
  { value: 'FOOTER', label: 'Footer (above site footer)', hint: 'Every page' },
  { value: 'POPUP', label: 'Popup', hint: 'Modal overlay (not yet rendered)' },
];

interface Banner {
  id: string;
  title: string;
  titleBn: string;
  subtitle: string;
  subtitleBn: string;
  image: string;
  mobileImage: string;
  imagePosition?: string | null;
  mobileImagePosition?: string | null;
  imageZoom?: number | null;
  mobileImageZoom?: number | null;
  ctaText?: string | null;
  ctaTextBn?: string | null;
  link: string;
  position: BannerPosition;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

/** Width / height of the homepage banner on each kind of screen. */
const HERO_SHAPE = { desktop: 1.6, phone: 0.95 };

const FOCUS_PRESETS: { label: string; value: string }[] = [
  { label: 'Top', value: '50% 0%' },
  { label: 'Center', value: '50% 50%' },
  { label: 'Bottom', value: '50% 100%' },
  { label: 'Left', value: '0% 50%' },
  { label: 'Right', value: '100% 50%' },
];

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;

function parseFocus(value: string): { x: number; y: number } {
  const m = /^(\d{1,3})% (\d{1,3})%$/.exec(value);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 50, y: 50 };
}

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));

/**
 * The part of the photo the banner shows, as fractions of the photo:
 * `object-fit: cover` in a box of `boxRatio` (width / height), placed with
 * `object-position: x% y%`, then scaled by `zoom` around that same point.
 */
function visibleArea(imageRatio: number, boxRatio: number, x: number, y: number, zoom: number) {
  const fw = imageRatio > boxRatio ? boxRatio / imageRatio : 1;
  const fh = imageRatio > boxRatio ? 1 : imageRatio / boxRatio;
  const left = (1 - fw) * x + fw * x * (1 - 1 / zoom);
  const top = (1 - fh) * y + fh * y * (1 - 1 / zoom);
  return { left, top, width: fw / zoom, height: fh / zoom };
}

/**
 * Choose what the banner shows on one kind of screen: drag the dot to the
 * part that must stay in view and zoom in or out. The frame on the photo
 * and the preview below show exactly what the website will show.
 */
function FocusPointPicker({
  image,
  value,
  onChange,
  zoom,
  onZoomChange,
  device,
  boxRatio,
  extra,
}: {
  image: string;
  value: string;
  onChange: (value: string) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  /** Which screen this is for (labels only). */
  device: 'desktop' | 'phone';
  /** Width / height of the banner on that screen. */
  boxRatio: number;
  /** Extra control after the presets (e.g. "Same as desktop"). */
  extra?: React.ReactNode;
}) {
  const { x, y } = parseFocus(value);
  const [dragging, setDragging] = useState(false);
  const [imageRatio, setImageRatio] = useState<number | null>(null);

  const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
  const setPoint = (nx: number, ny: number) => onChange(`${clamp(nx)}% ${clamp(ny)}%`);
  const setFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPoint(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
  };

  const area = imageRatio ? visibleArea(imageRatio, boxRatio, x / 100, y / 100, zoom) : null;
  const deviceName = device === 'phone' ? 'Phone' : 'Desktop';

  return (
    <div className="space-y-3">
      {/* Drag the dot (or press anywhere on the photo and drag); arrow keys
          nudge it by 1%, with Shift by 10%. */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${deviceName} focus point: drag the dot to the part that must stay in view`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={x}
        aria-valuetext={`${x}% across, ${y}% down`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          setFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (dragging) {
            setFromPointer(e);
          }
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          const moves: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          };
          const move = moves[e.key];
          if (move) {
            e.preventDefault();
            setPoint(x + move[0], y + move[1]);
          }
        }}
        className={`relative block w-full touch-none select-none rounded-lg border border-gray-200 bg-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="relative overflow-hidden rounded-lg">
          <img
            src={image}
            alt=""
            className="pointer-events-none block h-auto w-full"
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setImageRatio(img.naturalWidth / img.naturalHeight);
              }
            }}
          />
          {/* What the banner shows: the frame; everything else is dimmed */}
          {area && (
            <span
              className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]"
              style={{
                left: `${area.left * 100}%`,
                top: `${area.top * 100}%`,
                width: `${area.width * 100}%`,
                height: `${area.height * 100}%`,
              }}
              aria-hidden
            />
          )}
        </div>
        <span
          className={`pointer-events-none absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-primary/80 shadow-[0_0_0_2px_rgba(0,0,0,0.45)] transition-transform ${
            dragging ? 'scale-125' : ''
          }`}
          style={{ left: `${x}%`, top: `${y}%` }}
          aria-hidden
        >
          <span className="h-2 w-2 rounded-full bg-white" />
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-gray-600">Zoom</span>
        <button
          type="button"
          onClick={() => onZoomChange(clampZoom(zoom - ZOOM_STEP))}
          disabled={zoom <= MIN_ZOOM}
          className="btn btn-sm btn-secondary w-9 px-0"
          aria-label={`${deviceName}: zoom out`}
        >
          −
        </button>
        <input
          type="range"
          min={MIN_ZOOM * 100}
          max={MAX_ZOOM * 100}
          step={5}
          value={Math.round(zoom * 100)}
          onChange={(e) => onZoomChange(clampZoom(Number(e.target.value) / 100))}
          className="w-40 accent-primary"
          aria-label={`${deviceName} zoom`}
        />
        <button
          type="button"
          onClick={() => onZoomChange(clampZoom(zoom + ZOOM_STEP))}
          disabled={zoom >= MAX_ZOOM}
          className="btn btn-sm btn-secondary w-9 px-0"
          aria-label={`${deviceName}: zoom in`}
        >
          +
        </button>
        <span className="w-12 text-xs tabular-nums text-gray-500">{Math.round(zoom * 100)}%</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FOCUS_PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => onChange(p.value)}
            className={`btn btn-sm ${value === p.value ? 'btn-primary' : 'btn-secondary'}`}
          >
            {p.label}
          </button>
        ))}
        {extra}
        <span className="text-xs tabular-nums text-gray-500">
          {x}% across, {y}% down
        </span>
      </div>

      <div className={boxRatio < 1.5 ? 'max-w-[14rem]' : device === 'phone' ? 'max-w-xs' : ''}>
        <p className="mb-1 text-xs text-gray-500">{deviceName} preview</p>
        <div
          className="overflow-hidden rounded border border-gray-200 bg-gray-100"
          style={{ aspectRatio: boxRatio }}
        >
          <img
            src={image}
            alt=""
            className="h-full w-full object-cover"
            style={{ objectPosition: value, transform: `scale(${zoom})`, transformOrigin: value }}
          />
        </div>
      </div>
    </div>
  );
}

interface BannerFormData {
  title: string;
  titleBn: string;
  subtitle: string;
  subtitleBn: string;
  image: string;
  imageMobile: string;
  imagePosition: string;
  mobileImagePosition: string;
  imageZoom: number;
  mobileImageZoom: number;
  link: string;
  position: BannerPosition;
  isActive: boolean;
  startDate: string;
  endDate: string;
  buttonText: string;
  buttonTextBn: string;
  backgroundColor: string;
  textColor: string;
}

const defaultFormData: BannerFormData = {
  title: '',
  titleBn: '',
  subtitle: '',
  subtitleBn: '',
  image: '',
  imageMobile: '',
  imagePosition: '50% 50%',
  mobileImagePosition: '50% 50%',
  imageZoom: 1,
  mobileImageZoom: 1,
  link: '',
  position: 'HERO',
  isActive: true,
  startDate: '',
  endDate: '',
  buttonText: 'Shop Now',
  buttonTextBn: 'এখনই কিনুন',
  backgroundColor: '#ffffff',
  textColor: '#000000',
};

export default function AdminBannersPage() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<BannerFormData>(defaultFormData);
  const [saving, setSaving] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [uploading, setUploading] = useState<'desktop' | 'mobile' | null>(null);
  const desktopFileRef = useRef<HTMLInputElement>(null);
  const mobileFileRef = useRef<HTMLInputElement>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();

  const fetchBanners = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/admin/banners');
      const result = data.data ?? data;
      setBanners(result.banners ?? result ?? []);
    } catch (error) {
      console.error('Fetch banners error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to load banners'));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleImageUpload = async (file: File, slot: 'desktop' | 'mobile') => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    setUploading(slot);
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
      setFormData((prev) =>
        slot === 'desktop' ? { ...prev, image: url } : { ...prev, imageMobile: url },
      );
      toast.success('Image uploaded');
    } catch (error) {
      console.error('Image upload error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to upload image'));
    } finally {
      setUploading(null);
    }
  };

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners]);

  const handleCreate = () => {
    setFormData(defaultFormData);
    setEditingId(null);
    setShowForm(true);
  };

  const handleEdit = (banner: Banner) => {
    setFormData({
      title: banner.title,
      titleBn: banner.titleBn || '',
      subtitle: banner.subtitle || '',
      subtitleBn: banner.subtitleBn || '',
      image: banner.image || '',
      imageMobile: banner.mobileImage || '',
      imagePosition: banner.imagePosition || '50% 50%',
      mobileImagePosition: banner.mobileImagePosition || banner.imagePosition || '50% 50%',
      imageZoom: banner.imageZoom ?? 1,
      mobileImageZoom: banner.mobileImageZoom ?? banner.imageZoom ?? 1,
      link: banner.link || '',
      position: banner.position,
      isActive: banner.isActive,
      startDate: banner.startsAt ? (banner.startsAt.split('T')[0] ?? '') : '',
      endDate: banner.endsAt ? (banner.endsAt.split('T')[0] ?? '') : '',
      buttonText: banner.ctaText ?? 'Shop Now',
      buttonTextBn: banner.ctaTextBn ?? 'এখনই কিনুন',
      backgroundColor: '#ffffff',
      textColor: '#000000',
    });
    setEditingId(banner.id);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.image) {
      toast.error('Please upload a desktop image first');
      return;
    }
    setSaving(true);

    try {
      // Leave blank dates out: the API only accepts real dates.
      const payload = {
        ...formData,
        startDate: formData.startDate || undefined,
        endDate: formData.endDate || undefined,
      };
      if (editingId) {
        await apiClient.patch(`/admin/banners/${editingId}`, payload);
      } else {
        await apiClient.post('/admin/banners', payload);
      }

      toast.success(editingId ? 'Banner updated' : 'Banner created');
      setShowForm(false);
      fetchBanners();
    } catch (error) {
      console.error('Save banner error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to save banner'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: 'Delete this banner?',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    try {
      await apiClient.delete(`/admin/banners/${id}`);
      setBanners((prev) => prev.filter((b) => b.id !== id));
      toast.success('Banner deleted');
    } catch (error) {
      console.error('Delete banner error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to delete banner'));
    }
  };

  const handleToggleActive = async (banner: Banner) => {
    try {
      await apiClient.patch(`/admin/banners/${banner.id}`, { isActive: !banner.isActive });
      setBanners((prev) =>
        prev.map((b) => (b.id === banner.id ? { ...b, isActive: !b.isActive } : b)),
      );
      toast.success(banner.isActive ? 'Banner deactivated' : 'Banner activated');
    } catch (error) {
      console.error('Toggle active error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to update banner'));
    }
  };

  const handleDragStart = (id: string) => {
    setDraggedId(id);
  };

  const handleDragOver = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) {
      return;
    }

    const draggedIndex = banners.findIndex((b) => b.id === draggedId);
    const targetIndex = banners.findIndex((b) => b.id === targetId);

    if (draggedIndex === -1 || targetIndex === -1) {
      return;
    }

    const newBanners = [...banners];
    const dragged = newBanners.splice(draggedIndex, 1)[0];
    if (!dragged) {
      return;
    }
    newBanners.splice(targetIndex, 0, dragged);
    setBanners(newBanners);
  };

  const handleDragEnd = async () => {
    if (!draggedId) {
      return;
    }
    setDraggedId(null);

    try {
      const positions = banners.map((b, i) => ({ id: b.id, position: i }));
      await apiClient.post('/admin/banners/reorder', { positions });
    } catch (error) {
      console.error('Reorder error:', error);
      toast.error(getApiErrorMessage(error, 'Failed to reorder banners'));
      fetchBanners(); // Revert on error
    }
  };

  return (
    <div className="space-y-6">
      {confirmDialog}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Banners</h1>
          <p className="page-subtitle">Manage homepage and promotional banners</p>
        </div>
        <button onClick={handleCreate} className="btn btn-primary">
          + Add Banner
        </button>
      </div>

      {/* Banner Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {loading ? (
          <div className="col-span-full text-center py-12 text-gray-500">Loading banners...</div>
        ) : banners.length === 0 ? (
          <div className="col-span-full text-center py-12 text-gray-500">
            No banners yet. Create your first banner!
          </div>
        ) : (
          banners.map((banner) => (
            <div
              key={banner.id}
              draggable
              onDragStart={() => handleDragStart(banner.id)}
              onDragOver={(e) => handleDragOver(e, banner.id)}
              onDragEnd={handleDragEnd}
              className={`bento-card bento-card-hover cursor-grab overflow-hidden active:cursor-grabbing ${
                draggedId === banner.id ? 'opacity-50' : ''
              }`}
            >
              {/* Banner Preview */}
              <div className="relative aspect-[16/6] bg-gray-100 overflow-hidden">
                {banner.image ? (
                  <img
                    src={banner.image}
                    alt={banner.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400">
                    <svg
                      className="w-12 h-12"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                )}
                <div className="absolute top-2 right-2 flex gap-2">
                  {banner.isActive ? (
                    <span className="pill bg-emerald-50 text-emerald-600">Active</span>
                  ) : (
                    <span className="pill bg-gray-100 text-gray-600">Inactive</span>
                  )}
                </div>
                <div className="absolute top-2 left-2">
                  <span className="px-1.5 h-6 bg-ink/70 text-white text-xs flex items-center justify-center rounded">
                    {banner.position}
                  </span>
                </div>
              </div>

              {/* Banner Info */}
              <div className="p-4">
                <h3 className="text-lg font-black tracking-tight text-gray-900">{banner.title}</h3>
                {banner.titleBn && <p className="text-xs text-gray-500 mt-0.5">{banner.titleBn}</p>}
                {banner.link && (
                  <p className="text-xs text-brand-600 mt-1 truncate">{banner.link}</p>
                )}
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-foreground/[0.04]">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleEdit(banner)}
                      className="text-xs text-brand-600 hover:text-brand-800 font-medium"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleActive(banner)}
                      className="text-xs text-gray-600 hover:text-gray-800 font-medium"
                    >
                      {banner.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      onClick={() => handleDelete(banner.id)}
                      className="text-xs text-red-600 hover:text-red-800 font-medium"
                    >
                      Delete
                    </button>
                  </div>
                  <svg
                    className="w-4 h-4 text-gray-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 8h16M4 16h16"
                    />
                  </svg>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create/Edit Form Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowForm(false)} />
          <div className="relative bg-card rounded-[2rem] shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-foreground/[0.04] flex items-center justify-between">
              <h2 className="text-lg font-black text-gray-900 tracking-tight">
                {editingId ? 'Edit Banner' : 'Create Banner'}
              </h2>
              <button
                onClick={() => setShowForm(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="field-label">Title (English)</label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                    className="field-input w-full"
                    required
                  />
                </div>
                <div>
                  <label className="field-label">শিরোনাম (বাংলা)</label>
                  <input
                    type="text"
                    value={formData.titleBn}
                    onChange={(e) => setFormData((prev) => ({ ...prev, titleBn: e.target.value }))}
                    className="field-input w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="field-label">Subtitle</label>
                  <input
                    type="text"
                    value={formData.subtitle}
                    onChange={(e) => setFormData((prev) => ({ ...prev, subtitle: e.target.value }))}
                    className="field-input w-full"
                  />
                </div>
                <div>
                  <label className="field-label">সাবটাইটেল (বাংলা)</label>
                  <input
                    type="text"
                    value={formData.subtitleBn}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, subtitleBn: e.target.value }))
                    }
                    className="field-input w-full"
                  />
                </div>
              </div>

              <div>
                <label className="field-label">Position</label>
                <select
                  value={formData.position}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      position: e.target.value as BannerPosition,
                    }))
                  }
                  className="field-input w-full"
                >
                  {BANNER_POSITIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="field-hint">
                  {BANNER_POSITIONS.find((o) => o.value === formData.position)?.hint}
                </p>
              </div>

              <div>
                <label className="field-label">Desktop Image</label>
                <input
                  ref={desktopFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleImageUpload(file, 'desktop');
                    }
                    e.target.value = '';
                  }}
                />
                <div className="flex items-center gap-3">
                  {formData.image ? (
                    <div className="relative h-20 w-32 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                      <img
                        src={formData.image}
                        alt="Banner preview"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, image: '' }))}
                        className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-xs text-white shadow"
                        aria-label="Remove image"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-20 w-32 items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 text-xs text-gray-400">
                      No image
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => desktopFileRef.current?.click()}
                    disabled={uploading === 'desktop'}
                    className="btn btn-secondary btn-sm"
                  >
                    {uploading === 'desktop'
                      ? 'Uploading…'
                      : formData.image
                        ? 'Replace image'
                        : 'Upload image'}
                  </button>
                </div>
                {!formData.image && <p className="field-error">A desktop image is required.</p>}
              </div>

              {formData.image && formData.position === 'HERO' && (
                <div className="space-y-6">
                  <div>
                    <label className="field-label">Desktop: focus point and zoom</label>
                    <p className="field-hint mb-2">
                      The banner shows the part of the photo inside the white frame. Drag the dot to
                      move it and zoom in to fill the banner with less of the photo; moving left or
                      right needs some zoom when the photo is narrower than the banner.
                    </p>
                    <FocusPointPicker
                      device="desktop"
                      boxRatio={HERO_SHAPE.desktop}
                      image={formData.image}
                      value={formData.imagePosition}
                      onChange={(imagePosition) =>
                        setFormData((prev) => ({ ...prev, imagePosition }))
                      }
                      zoom={formData.imageZoom}
                      onZoomChange={(imageZoom) => setFormData((prev) => ({ ...prev, imageZoom }))}
                    />
                  </div>
                  <div>
                    <label className="field-label">Phone: focus point and zoom</label>
                    <p className="field-hint mb-2">
                      Phones show the banner in a different shape, and use the mobile image when one
                      is uploaded below. Drag and zoom the same way.
                    </p>
                    <FocusPointPicker
                      device="phone"
                      boxRatio={HERO_SHAPE.phone}
                      image={formData.imageMobile || formData.image}
                      value={formData.mobileImagePosition}
                      zoom={formData.mobileImageZoom}
                      onZoomChange={(mobileImageZoom) =>
                        setFormData((prev) => ({ ...prev, mobileImageZoom }))
                      }
                      onChange={(mobileImagePosition) =>
                        setFormData((prev) => ({ ...prev, mobileImagePosition }))
                      }
                      extra={
                        <button
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              mobileImagePosition: prev.imagePosition,
                              mobileImageZoom: prev.imageZoom,
                            }))
                          }
                          disabled={
                            formData.mobileImagePosition === formData.imagePosition &&
                            formData.mobileImageZoom === formData.imageZoom
                          }
                          className="btn btn-sm btn-secondary"
                        >
                          Same as desktop
                        </button>
                      }
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="field-label">Mobile Image (optional)</label>
                <input
                  ref={mobileFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleImageUpload(file, 'mobile');
                    }
                    e.target.value = '';
                  }}
                />
                <div className="flex items-center gap-3">
                  {formData.imageMobile ? (
                    <div className="relative h-20 w-20 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                      <img
                        src={formData.imageMobile}
                        alt="Mobile banner preview"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, imageMobile: '' }))}
                        className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-xs text-white shadow"
                        aria-label="Remove mobile image"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 text-xs text-gray-400">
                      None
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => mobileFileRef.current?.click()}
                    disabled={uploading === 'mobile'}
                    className="btn btn-secondary btn-sm"
                  >
                    {uploading === 'mobile'
                      ? 'Uploading…'
                      : formData.imageMobile
                        ? 'Replace image'
                        : 'Upload image'}
                  </button>
                </div>
              </div>

              <div>
                <label className="field-label">Link URL</label>
                <input
                  type="text"
                  value={formData.link}
                  onChange={(e) => setFormData((prev) => ({ ...prev, link: e.target.value }))}
                  placeholder="/collections/summer-sale"
                  className="field-input w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="field-label">Button Text</label>
                  <input
                    type="text"
                    value={formData.buttonText}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, buttonText: e.target.value }))
                    }
                    className="field-input w-full"
                  />
                </div>
                <div>
                  <label className="field-label">বাটন টেক্সট (বাংলা)</label>
                  <input
                    type="text"
                    value={formData.buttonTextBn}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, buttonTextBn: e.target.value }))
                    }
                    className="field-input w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="field-label">Start Date</label>
                  <input
                    type="date"
                    value={formData.startDate}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, startDate: e.target.value }))
                    }
                    className="field-input w-full"
                  />
                </div>
                <div>
                  <label className="field-label">End Date</label>
                  <input
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData((prev) => ({ ...prev, endDate: e.target.value }))}
                    className="field-input w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="field-label">Background Color</label>
                  <input
                    type="color"
                    value={formData.backgroundColor}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, backgroundColor: e.target.value }))
                    }
                    className="w-full h-10 border border-gray-300 rounded-lg cursor-pointer"
                  />
                </div>
                <div>
                  <label className="field-label">Text Color</label>
                  <input
                    type="color"
                    value={formData.textColor}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, textColor: e.target.value }))
                    }
                    className="w-full h-10 border border-gray-300 rounded-lg cursor-pointer"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="rounded border-gray-300 text-brand-600"
                />
                <span className="text-sm text-gray-700">Active</span>
              </label>

              <div className="flex gap-3 justify-end pt-4 border-t border-foreground/[0.04]">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="btn btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn btn-primary">
                  {saving ? 'Saving...' : editingId ? 'Update Banner' : 'Create Banner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
