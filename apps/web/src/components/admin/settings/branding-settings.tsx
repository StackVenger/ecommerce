'use client';

import { ImageIcon, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

type Kind = 'logo' | 'favicon';

const FIELD: Record<Kind, 'logoUrl' | 'faviconUrl'> = { logo: 'logoUrl', favicon: 'faviconUrl' };

const INFO: Record<Kind, { label: string; accept: string; hint: string }> = {
  logo: {
    label: 'Site logo',
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    hint: 'Shown in the store header in place of the bag icon and site name. A wide logo on a transparent background works best (PNG, WebP or SVG, at least 64px tall).',
  },
  favicon: {
    label: 'Favicon',
    accept: 'image/png,image/svg+xml,image/webp',
    hint: 'The small icon in the browser tab. A square PNG or SVG, at least 64×64.',
  },
};

/**
 * Logo and favicon for General settings. They live in the theme
 * (THEME.config), so each change is saved on its own straight away through
 * PATCH /admin/theme with only that field — colours and fonts are untouched —
 * and the store refreshes. Replacing or removing deletes the old upload.
 */
export function BrandingSettings() {
  const [urls, setUrls] = useState<Record<Kind, string>>({ logo: '', favicon: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Kind | null>(null);
  // Saved images that fail to load (e.g. deleted from storage).
  const [broken, setBroken] = useState<Record<Kind, boolean>>({ logo: false, favicon: false });
  const inputs = { logo: useRef<HTMLInputElement>(null), favicon: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    apiClient
      .get('/theme')
      .then(({ data }) => {
        const theme = (data?.data ?? data) as { logoUrl?: string; faviconUrl?: string };
        setUrls({ logo: theme?.logoUrl ?? '', favicon: theme?.faviconUrl ?? '' });
      })
      .catch(() => toast.error('Could not load the current logo'))
      .finally(() => setLoading(false));
  }, []);

  const save = async (kind: Kind, url: string) => {
    await apiClient.patch('/admin/theme', { [FIELD[kind]]: url });
    setUrls((prev) => ({ ...prev, [kind]: url }));
    setBroken((prev) => ({ ...prev, [kind]: false }));
  };

  const upload = async (kind: Kind, file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    setBusy(kind);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await apiClient.post('/upload/image?directory=branding', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const url: string | undefined = (data?.data ?? data)?.url;
      if (!url) {
        throw new Error('Upload response missing url');
      }
      await save(kind, url);
      toast.success(`${INFO[kind].label} updated on the store`);
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, `Could not update the ${INFO[kind].label.toLowerCase()}`),
      );
    } finally {
      setBusy(null);
    }
  };

  const remove = async (kind: Kind) => {
    setBusy(kind);
    try {
      await save(kind, '');
      toast.success(`${INFO[kind].label} removed`);
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, `Could not remove the ${INFO[kind].label.toLowerCase()}`),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-4 border-b border-gray-200 pb-6">
      <div>
        <h3 className="text-base font-black tracking-tight text-gray-900">Logo &amp; favicon</h3>
        <p className="mt-0.5 text-sm text-gray-500">
          Changes are saved and shown on the store right away.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {(['logo', 'favicon'] as Kind[]).map((kind) => {
          const url = urls[kind];
          const working = busy === kind;
          return (
            <div key={kind}>
              <span className="field-label">{INFO[kind].label}</span>
              <input
                ref={inputs[kind]}
                type="file"
                accept={INFO[kind].accept}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) {
                    void upload(kind, file);
                  }
                }}
              />
              <div className="flex items-center gap-3">
                <div className="flex h-16 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-50 p-2">
                  {loading ? (
                    <span className="h-full w-full animate-pulse bg-gray-200" />
                  ) : url && broken[kind] ? (
                    <span className="text-center text-xs text-amber-700">
                      Image missing — upload a new one
                    </span>
                  ) : url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={url}
                      alt={`${INFO[kind].label} preview`}
                      onError={() => setBroken((prev) => ({ ...prev, [kind]: true }))}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-xs text-gray-400">
                      <ImageIcon className="h-5 w-5" />
                      None
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => inputs[kind].current?.click()}
                    disabled={loading || busy !== null}
                    className="btn btn-primary btn-sm"
                  >
                    <Upload className="h-4 w-4" />
                    {working ? 'Saving…' : url ? 'Replace' : 'Upload'}
                  </button>
                  {url && (
                    <button
                      type="button"
                      onClick={() => void remove(kind)}
                      disabled={busy !== null}
                      className="btn btn-secondary btn-sm"
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <p className="field-hint mt-2">{INFO[kind].hint}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
