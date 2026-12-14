'use client';

import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, Save } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import {
  DEFAULT_HOME_SECTIONS,
  HOME_SECTION_INFO,
  type HomeSection,
  parseHomeSections,
} from '@/lib/home-sections';
import { cn } from '@/lib/utils';

/**
 * Home page layout: the order of the home page sections, which are shown,
 * and the headings of the titled ones. Saved as GENERAL.home_sections; the
 * store's home page reads the same list (lib/home-sections.ts) and is
 * refreshed as soon as this is saved.
 */
export default function HomeLayoutPage() {
  const [sections, setSections] = useState<HomeSection[]>(DEFAULT_HOME_SECTIONS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get('/admin/settings/general');
      const body = res.data?.data ?? res.data ?? {};
      setSections(parseHomeSections(body.home_sections));
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load the home page layout'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = (next: HomeSection[]) => {
    setSections(next);
    setDirty(true);
  };

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= sections.length) {
      return;
    }
    const next = [...sections];
    [next[index], next[target]] = [next[target]!, next[index]!];
    update(next);
  };

  const patch = (index: number, change: Partial<HomeSection>) =>
    update(sections.map((s, i) => (i === index ? { ...s, ...change } : s)));

  const save = async () => {
    setSaving(true);
    try {
      const clean = parseHomeSections(sections);
      await apiClient.put('/admin/settings/general', { home_sections: JSON.stringify(clean) });
      setSections(clean);
      setDirty(false);
      toast.success('Home page layout saved — the store is updated');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the home page layout'));
    } finally {
      setSaving(false);
    }
  };

  const visibleCount = sections.filter((s) => s.visible).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold text-gray-900">Home page layout</h1>
          <p className="mt-1 text-sm text-gray-500">
            Reorder the sections of the store’s home page, hide the ones you don’t need, and change
            section headings.{' '}
            <Link href="/" target="_blank" className="font-medium text-primary hover:underline">
              View home page
            </Link>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => update(DEFAULT_HOME_SECTIONS.map((s) => ({ ...s })))}
            disabled={loading || saving}
            className="btn btn-secondary btn-sm"
          >
            <RotateCcw className="h-4 w-4" />
            Reset to default
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={loading || saving || !dirty}
            className="btn btn-primary btn-sm"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {dirty && (
        <p className="border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          You have unsaved changes.
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          {DEFAULT_HOME_SECTIONS.map((s) => (
            <div key={s.type} className="h-20 animate-pulse border border-gray-200 bg-gray-50" />
          ))}
        </div>
      ) : (
        <ol className="space-y-3">
          {sections.map((section, index) => {
            const info = HOME_SECTION_INFO[section.type];
            return (
              <li
                key={section.type}
                className={cn(
                  'flex gap-3 border bg-card p-4 transition-colors sm:gap-4',
                  section.visible ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-70',
                )}
              >
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move ${info.label} up`}
                    className="flex h-8 w-8 items-center justify-center border border-gray-200 text-gray-600 hover:text-primary disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === sections.length - 1}
                    aria-label={`Move ${info.label} down`}
                    className="flex h-8 w-8 items-center justify-center border border-gray-200 text-gray-600 hover:text-primary disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs tabular-nums text-gray-400">{index + 1}.</span>
                    <h2 className="font-heading text-base font-semibold text-gray-900">
                      {info.label}
                    </h2>
                    <span
                      className={cn(
                        'px-2 py-0.5 text-xs font-medium',
                        section.visible
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-gray-100 text-gray-600',
                      )}
                    >
                      {section.visible ? 'Shown' : 'Hidden'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-gray-500">{info.description}</p>

                  {info.defaultHeading && (
                    <div className="mt-3">
                      <label className="field-label" htmlFor={`heading-${section.type}`}>
                        Heading on the store
                      </label>
                      <input
                        id={`heading-${section.type}`}
                        type="text"
                        maxLength={80}
                        value={section.heading ?? ''}
                        placeholder={info.defaultHeading}
                        onChange={(e) => patch(index, { heading: e.target.value })}
                        className="field-input w-full sm:max-w-md"
                      />
                      <p className="field-hint">Leave empty to use “{info.defaultHeading}”.</p>
                    </div>
                  )}
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => {
                      if (section.visible && visibleCount === 1) {
                        toast.error('Keep at least one section on the home page.');
                        return;
                      }
                      patch(index, { visible: !section.visible });
                    }}
                    aria-pressed={!section.visible}
                    className={cn('btn btn-sm', section.visible ? 'btn-secondary' : 'btn-primary')}
                  >
                    {section.visible ? (
                      <>
                        <EyeOff className="h-4 w-4" />
                        Hide
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4" />
                        Show
                      </>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
