'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/lib/api/errors';
import {
  addToBlacklist,
  updateBlacklistEntry,
  type BlacklistEntry,
  type BlacklistType,
} from '@/lib/api/security';

import { BLACKLIST_LABELS } from './shared';

const DURATIONS = [
  { value: '', label: 'Permanent' },
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: 'custom', label: 'Until a date…' },
];

const PLACEHOLDER: Record<BlacklistType, string> = {
  PHONE: '017XXXXXXXX',
  IP: '103.10.20.30',
  DEVICE: 'Device id from the Devices tab',
};

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Adds a restriction, or changes the reason and end date of one (`entry`). */
export function BlockDialog({
  type: startType = 'PHONE',
  value: startValue = '',
  entry,
  onClose,
  onSaved,
}: {
  type?: BlacklistType;
  value?: string;
  entry?: BlacklistEntry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<BlacklistType>(entry?.type ?? startType);
  const [value, setValue] = useState(entry?.value ?? startValue);
  const [reason, setReason] = useState(entry?.reason ?? '');
  const [duration, setDuration] = useState(entry?.expiresAt ? 'custom' : '');
  const [until, setUntil] = useState(entry?.expiresAt ? toLocalInput(entry.expiresAt) : '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const expiresAt =
      duration === ''
        ? null
        : duration === 'custom'
          ? new Date(until).toISOString()
          : new Date(Date.now() + Number(duration) * 86_400_000).toISOString();
    setBusy(true);
    try {
      if (entry) {
        await updateBlacklistEntry(entry.id, { reason, expiresAt });
        toast.success('Restriction updated');
      } else {
        await addToBlacklist({ type, value, reason, expiresAt });
        toast.success(`${BLACKLIST_LABELS[type]} blocked`);
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the restriction'));
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="block-title"
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-transparent"
      />
      <form
        onSubmit={submit}
        className="relative z-10 max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-[2rem] border border-foreground/[0.04] bg-card p-6 shadow-2xl"
      >
        <h2 id="block-title" className="font-heading text-xl font-semibold text-gray-900">
          {entry ? 'Change restriction' : 'Block from ordering'}
        </h2>
        <div>
          <label className="field-label" htmlFor="block-type">
            What to block
          </label>
          <select
            id="block-type"
            value={type}
            disabled={!!entry}
            onChange={(e) => setType(e.target.value as BlacklistType)}
            className="field-input"
          >
            {Object.entries(BLACKLIST_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="block-value">
            {BLACKLIST_LABELS[type]}
          </label>
          <input
            id="block-value"
            required
            maxLength={60}
            value={value}
            disabled={!!entry}
            placeholder={PLACEHOLDER[type]}
            onChange={(e) => setValue(e.target.value)}
            className="field-input"
          />
          {type === 'IP' && !entry && (
            <p className="mt-1.5 text-xs text-amber-700">
              Mobile networks and offices share one IP address between many customers. Block it only
              for a short time.
            </p>
          )}
        </div>
        <div>
          <label className="field-label" htmlFor="block-reason">
            Reason
          </label>
          <textarea
            id="block-reason"
            required
            rows={2}
            maxLength={300}
            value={reason}
            placeholder="Only staff see this"
            onChange={(e) => setReason(e.target.value)}
            className="field-input"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="block-duration">
            For how long
          </label>
          <select
            id="block-duration"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            className="field-input"
          >
            {DURATIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
          {duration === 'custom' && (
            <input
              type="datetime-local"
              required
              aria-label="Blocked until"
              value={until}
              min={toLocalInput(new Date().toISOString())}
              onChange={(e) => setUntil(e.target.value)}
              className="field-input mt-2"
            />
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`btn ${entry ? 'btn-primary' : 'btn-danger'}`}
          >
            {busy ? 'Saving…' : entry ? 'Save' : 'Block'}
          </button>
        </div>
      </form>
    </div>
  );
}
