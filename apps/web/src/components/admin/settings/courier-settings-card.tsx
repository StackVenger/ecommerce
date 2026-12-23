'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { StatusPill } from '@/components/ui/bento';
import { NumberInput } from '@/components/ui/number-input';
import { PasswordInput } from '@/components/ui/password-input';
import {
  COURIER_LABELS,
  COURIER_LOGOS,
  testCourierConnection,
  updateCourierConfig,
  type CourierConfig,
  type CourierName,
} from '@/lib/api/couriers';
import { getApiErrorMessage } from '@/lib/api/errors';

const FIELDS: Record<CourierName, Array<{ key: string; label: string; secret?: boolean }>> = {
  PATHAO: [
    { key: 'clientId', label: 'Client ID' },
    { key: 'clientSecret', label: 'Client Secret', secret: true },
  ],
  STEADFAST: [
    { key: 'apiKey', label: 'API Key' },
    { key: 'secretKey', label: 'Secret Key', secret: true },
  ],
};

const HELP: Record<CourierName, string> = {
  PATHAO: 'Find both in the Pathao merchant panel under Developer API.',
  STEADFAST:
    'Find both in the Steadfast portal under API. Steadfast allows a limited number of customer lookups.',
};

/** With one address it is simply "API base URL"; Pathao has two. */
const URL_LABELS = {
  baseUrl: 'API base URL',
  historyBaseUrl: 'Customer history base URL',
} as const;

const urlValues = (config: CourierConfig) =>
  Object.fromEntries(config.baseUrls.map((u) => [u.field, u.value]));

const CONNECTION = {
  CONNECTED: { tone: 'success', label: 'Connected' },
  FAILED: { tone: 'danger', label: 'Connection failed' },
  NOT_TESTED: { tone: 'neutral', label: 'Not tested' },
} as const;

const LOOKUP_TEXT = {
  SUCCESS: 'history received',
  NO_HISTORY: 'answered, customer had no history',
  FAILED: 'failed',
} as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-BD', { dateStyle: 'medium', timeStyle: 'short' });

export function CourierSettingsCard({
  config,
  canEdit,
  onChange,
}: {
  config: CourierConfig;
  canEdit: boolean;
  onChange: (next: CourierConfig) => void;
}) {
  const { courier } = config;
  const name = COURIER_LABELS[courier];
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>(() => urlValues(config));
  const [enabled, setEnabled] = useState(config.isEnabled);
  const [cacheHours, setCacheHours] = useState(String(config.cacheHours));
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const connection = CONNECTION[config.hasCredentials ? config.connectionStatus : 'NOT_TESTED'];

  const report = (next: CourierConfig, okText: string) => {
    onChange(next);
    if (next.connectionStatus === 'FAILED') {
      toast.error(next.connectionMessage ?? `${name}: connection failed`);
    } else {
      toast.success(okText);
    }
  };

  const turnOn = async () => {
    setBusy('save');
    try {
      const next = await updateCourierConfig(courier, { isEnabled: true });
      setEnabled(true);
      report(next, `${name} is on`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Could not turn ${name} on`));
    } finally {
      setBusy(null);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(Number(cacheHours) >= 1 && Number(cacheHours) <= 720)) {
      toast.error('Hours must be between 1 and 720');
      return;
    }
    setBusy('save');
    try {
      const next = await updateCourierConfig(courier, {
        ...keys,
        ...urls,
        isEnabled: enabled,
        cacheHours: Number(cacheHours),
      });
      setKeys({});
      setUrls(urlValues(next));
      report(next, `${name} settings saved`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Could not save the ${name} settings`));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    try {
      report(await testCourierConnection(courier), `${name}: connection works`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, `Could not test the ${name} connection`));
    } finally {
      setBusy(null);
    }
  };

  const locked = !canEdit || busy !== null;

  return (
    <form
      onSubmit={save}
      autoComplete="off"
      className="space-y-5 rounded-xl border border-gray-200 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={COURIER_LOGOS[courier]} alt="" className="h-8 w-8 object-contain" />
          <h3 className="font-heading text-base font-semibold text-gray-900">{name}</h3>
          <StatusPill tone={connection.tone}>{connection.label}</StatusPill>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input
            type="checkbox"
            checked={enabled}
            disabled={locked}
            onChange={(e) => setEnabled(e.target.checked)}
            className="rounded border-gray-300 text-brand-600"
          />
          Use {name} for customer checks
        </label>
      </div>

      {config.hasCredentials && !config.isEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p>{name} is turned off: customers are not being checked with it.</p>
          {canEdit && (
            <button
              type="button"
              onClick={turnOn}
              disabled={busy !== null}
              className="btn btn-primary btn-sm"
            >
              Turn on {name}
            </button>
          )}
        </div>
      )}

      <p className="text-sm text-gray-600">{HELP[courier]}</p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {FIELDS[courier].map((field) => {
          const id = `${courier}-${field.key}`;
          const props = {
            id,
            name: id,
            disabled: locked,
            autoComplete: field.secret ? 'new-password' : 'off',
            placeholder: config.maskedKeys[field.key] ?? '',
            value: keys[field.key] ?? '',
          };
          const set = (value: string) => {
            setKeys((prev) => ({ ...prev, [field.key]: value }));
            // Connecting a courier for the first time means you want to use it.
            if (!config.hasCredentials) {
              setEnabled(true);
            }
          };
          return (
            <div key={field.key}>
              <label className="field-label" htmlFor={id}>
                {field.label}
              </label>
              {field.secret ? (
                <PasswordInput {...props} onChange={set} />
              ) : (
                <input
                  {...props}
                  type="text"
                  spellCheck={false}
                  onChange={(e) => set(e.target.value)}
                  className="field-input"
                />
              )}
            </div>
          );
        })}
        <div>
          <label className="field-label" htmlFor={`${courier}-cache`}>
            Reuse a result for (hours)
          </label>
          <NumberInput
            whole
            id={`${courier}-cache`}
            required
            value={cacheHours}
            disabled={locked}
            onValueChange={(text) => setCacheHours(text)}
            className="field-input"
          />
        </div>
      </div>
      <div className="space-y-4 border-t border-gray-200 pt-5">
        {config.baseUrls.map(({ field, standard }) => {
          const id = `${courier}-${field}`;
          const value = urls[field] ?? '';
          return (
            <div key={field}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label className="field-label" htmlFor={id}>
                  {URL_LABELS[field]}
                </label>
                {canEdit && value !== standard && (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => setUrls((prev) => ({ ...prev, [field]: standard }))}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Use the default
                  </button>
                )}
              </div>
              <input
                id={id}
                type="url"
                inputMode="url"
                spellCheck={false}
                maxLength={300}
                disabled={locked}
                value={value}
                placeholder={standard}
                onChange={(e) => setUrls((prev) => ({ ...prev, [field]: e.target.value }))}
                className="field-input"
              />
            </div>
          );
        })}
        <p className="text-xs text-gray-500">
          Change this only if {name} gives you a new address. Moving to a new website also needs
          both keys entered again, because they are sent there.
        </p>
      </div>
      {config.hasCredentials && (
        <p className="text-xs text-gray-500">
          Keys are saved. Leave a key empty to keep the saved one.
        </p>
      )}

      <div className="space-y-1 text-xs text-gray-500">
        {config.connectionStatus === 'FAILED' && config.connectionMessage && (
          <p className="text-rose-600" role="alert">
            {config.connectionMessage}
          </p>
        )}
        {config.lastTestedAt && <p>Last tested: {when(config.lastTestedAt)}</p>}
        {config.lastLookup && (
          <p>
            Last customer lookup: {LOOKUP_TEXT[config.lastLookup.requestStatus]} (
            {when(config.lastLookup.createdAt)})
            {config.lastLookup.errorMessage && `. ${config.lastLookup.errorMessage}`}
          </p>
        )}
        {config.cooldownUntil && (
          <p className="text-amber-700">
            Lookup limit reached. Paused until {when(config.cooldownUntil)}.
          </p>
        )}
      </div>

      {canEdit && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={test}
            disabled={busy !== null || !config.hasCredentials}
            className="btn btn-secondary"
          >
            {busy === 'test' ? 'Testing…' : 'Test API Connection'}
          </button>
          <button type="submit" disabled={busy !== null} className="btn btn-primary">
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
    </form>
  );
}
