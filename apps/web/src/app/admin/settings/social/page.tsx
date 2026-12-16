'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/lib/api/errors';
import { getSettingsByGroup, updateSettings } from '@/lib/api/settings';

interface SocialForm {
  facebook_url: string;
  twitter_url: string;
  tiktok_url: string;
  youtube_url: string;
  instagram_url: string;
  email: string;
  whatsapp_number: string;
}

const EMPTY: SocialForm = {
  facebook_url: '',
  twitter_url: '',
  tiktok_url: '',
  youtube_url: '',
  instagram_url: '',
  email: '',
  whatsapp_number: '',
};

type UrlField = 'facebook_url' | 'twitter_url' | 'tiktok_url' | 'youtube_url' | 'instagram_url';

const URL_FIELDS: { key: UrlField; label: string; placeholder: string }[] = [
  { key: 'facebook_url', label: 'Facebook', placeholder: 'https://facebook.com/yourpage' },
  { key: 'twitter_url', label: 'X (Twitter)', placeholder: 'https://x.com/yourhandle' },
  { key: 'tiktok_url', label: 'TikTok', placeholder: 'https://www.tiktok.com/@yourhandle' },
  { key: 'youtube_url', label: 'YouTube', placeholder: 'https://youtube.com/@yourchannel' },
  { key: 'instagram_url', label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
];

function urlError(value: string): string | null {
  const v = value.trim();
  if (!v) {
    return null;
  }
  try {
    const { protocol } = new URL(v);
    return protocol === 'https:' || protocol === 'http:' ? null : 'Must start with https://';
  } catch {
    return 'Enter the full link, starting with https://';
  }
}

function emailError(value: string): string | null {
  const v = value.trim();
  if (!v) {
    return null;
  }
  return /^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(v)
    ? null
    : 'Enter an email address, e.g. yourshop@gmail.com';
}

function phoneError(value: string): string | null {
  const v = value.trim();
  if (!v) {
    return null;
  }
  const digits = v.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 && /^[+\d\s()-]+$/.test(v)
    ? null
    : 'Enter a phone number, e.g. +880 1XXX-XXXXXX';
}

/**
 * Social media links shown as icons in the site footer. Each icon appears
 * only when its field is filled in, and opens the link saved here.
 */
export default function SocialSettingsPage() {
  const [form, setForm] = useState<SocialForm>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      getSettingsByGroup('social').catch(() => ({}) as Record<string, string>),
      getSettingsByGroup('general').catch(() => ({}) as Record<string, string>),
    ])
      .then(([social, general]) => {
        const next = { ...EMPTY };
        for (const key of Object.keys(EMPTY) as (keyof SocialForm)[]) {
          next[key] = social[key] ?? '';
        }
        // The WhatsApp number used to live under General.
        if (!next.whatsapp_number && general.whatsapp_number) {
          next.whatsapp_number = general.whatsapp_number;
        }
        setForm(next);
      })
      .finally(() => setLoading(false));
  }, []);

  const set = (key: keyof SocialForm, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const errors: Partial<Record<keyof SocialForm, string | null>> = {
    ...Object.fromEntries(URL_FIELDS.map(({ key }) => [key, urlError(form[key])])),
    email: emailError(form.email),
    whatsapp_number: phoneError(form.whatsapp_number),
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasErrors) {
      toast.error('Please fix the highlighted fields');
      return;
    }
    setSaving(true);
    try {
      const values = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, v.trim()]),
      ) as Record<string, string>;
      await updateSettings('social', values);
      toast.success('Social media links saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save social media links'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="animate-pulse text-gray-400">Loading settings...</div>;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div>
        <h2 className="text-lg font-heading font-semibold text-gray-900">Social media</h2>
        <p className="mt-1 text-sm text-gray-500">
          These show as icons in the website footer. An icon appears only when its field is filled
          in, and clicking it opens the link you save here.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {URL_FIELDS.map(({ key, label, placeholder }) => (
          <div key={key}>
            <label htmlFor={`social-${key}`} className="field-label">
              {label} link
            </label>
            <input
              id={`social-${key}`}
              type="url"
              inputMode="url"
              value={form[key]}
              onChange={(e) => set(key, e.target.value)}
              className="field-input block w-full"
              placeholder={placeholder}
              aria-invalid={Boolean(errors[key])}
            />
            {errors[key] && <p className="field-error">{errors[key]}</p>}
          </div>
        ))}

        <div>
          <label htmlFor="social-email" className="field-label">
            Gmail / email address
          </label>
          <input
            id="social-email"
            type="email"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            className="field-input block w-full"
            placeholder="yourshop@gmail.com"
            aria-invalid={Boolean(errors.email)}
          />
          {errors.email ? (
            <p className="field-error">{errors.email}</p>
          ) : (
            <p className="field-hint">
              Opens the shopper&apos;s email app. Leave empty to use the support email from General.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="social-whatsapp" className="field-label">
            WhatsApp number
          </label>
          <input
            id="social-whatsapp"
            type="tel"
            value={form.whatsapp_number}
            onChange={(e) => set('whatsapp_number', e.target.value)}
            className="field-input block w-full"
            placeholder="+880 1XXX-XXXXXX"
            aria-invalid={Boolean(errors.whatsapp_number)}
          />
          {errors.whatsapp_number ? (
            <p className="field-error">{errors.whatsapp_number}</p>
          ) : (
            <p className="field-hint">
              Opens a WhatsApp chat. Leave empty to use the helpline number from General.
            </p>
          )}
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save social media'}
        </button>
      </div>
    </form>
  );
}
