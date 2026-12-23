'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { CountInput } from '@/components/admin/ui/number-input';
import { StatusPill } from '@/components/ui/bento';
import { PasswordInput } from '@/components/ui/password-input';
import { getApiErrorMessage } from '@/lib/api/errors';
import {
  testCaptchaKeys,
  updateSecuritySettings,
  type LimitSubject,
  type RateLimitRule,
  type RiskAction,
  type RiskLevel,
  type RiskRuleKey,
  type SecurityConfig,
  type SecuritySettings,
} from '@/lib/api/security';

import { LEVEL_LABELS } from './shared';

const SUBJECTS: Record<LimitSubject, string> = {
  phone: 'Phone number',
  ip: 'IP address',
  device: 'Device',
  email: 'Email account',
};

const RISK_RULES: Record<RiskRuleKey, { label: string; unit: string }> = {
  phoneOrders: { label: 'Several orders from the same phone', unit: 'orders' },
  ipOrders: { label: 'Several orders from the same IP address', unit: 'orders' },
  devicePhones: { label: 'Several phone numbers on the same device', unit: 'numbers' },
  deviceEmails: { label: 'Several email accounts on the same device', unit: 'accounts' },
  duplicateAttempts: { label: 'The same order submitted again', unit: 'times' },
  refusedDeliveries: { label: 'Earlier deliveries refused', unit: 'refused' },
  addressCustomers: { label: 'Several customers at the same address', unit: 'customers' },
  captchaFailures: { label: 'CAPTCHA failed', unit: 'times' },
};

const RISK_ACTIONS: Record<RiskAction, string> = {
  ALLOW: 'Process normally',
  VERIFY: 'Extra check (CAPTCHA)',
  REVIEW: 'Review by hand',
  RESTRICT: 'Refuse and restrict',
};

interface SectionProps {
  settings: SecuritySettings;
  canEdit: boolean;
  onSaved: (next: SecuritySettings) => void;
}

/** Saves one section; only that section changes on the server. */
function useSave(onSaved: SectionProps['onSaved']) {
  const [saving, setSaving] = useState(false);
  const save = async (body: Parameters<typeof updateSecuritySettings>[0]): Promise<boolean> => {
    setSaving(true);
    try {
      onSaved(await updateSecuritySettings(body));
      toast.success('Saved. It applies to the next order.');
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the settings'));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, save };
}

function Section({
  title,
  description,
  canEdit,
  saving,
  onSubmit,
  extra,
  children,
}: {
  title: string;
  description: string;
  canEdit: boolean;
  saving: boolean;
  onSubmit: () => void;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="bento-card p-5 sm:p-6"
    >
      <h2 className="section-title">{title}</h2>
      <p className="mb-5 mt-1 max-w-3xl text-sm text-gray-600">{description}</p>
      <fieldset disabled={!canEdit || saving} className="min-w-0 space-y-5">
        {children}
      </fieldset>
      {canEdit && (
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {extra}
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
    </form>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 text-brand-600"
      />
      {label}
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <label className="block text-sm font-medium text-gray-800">
      {label}
      <CountInput value={value} onValueChange={onChange} className="field-input mt-1.5" />
    </label>
  );
}

function Cell({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <CountInput
      aria-label={label}
      value={value}
      onValueChange={onChange}
      className="field-input h-9 w-20 px-3"
    />
  );
}

// ─── Order limits ─────────────────────────────────────────

export function LimitsSection({ settings, canEdit, onSaved }: SectionProps) {
  const [rules, setRules] = useState(settings.config.rateLimits);
  const [trusted, setTrusted] = useState(settings.config.trustedIps.join('\n'));
  const { saving, save } = useSave(onSaved);
  const change = (id: string, patch: Partial<RateLimitRule>) =>
    setRules((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <Section
      title="Order limits"
      description="How many orders are accepted before the customer has to wait. The pause starts when the limit is reached; 0 means they wait only until older orders leave the time window."
      canEdit={canEdit}
      saving={saving}
      onSubmit={() =>
        save({ rateLimits: rules, trustedIps: trusted.split(/[\s,]+/).filter(Boolean) })
      }
    >
      <div className="overflow-x-auto">
        <table className="bento-table min-w-[760px]">
          <thead>
            <tr>
              <th>On</th>
              <th>Per</th>
              <th>Orders</th>
              <th>In minutes</th>
              <th>Pause (minutes)</th>
              <th>When reached</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Limit per ${SUBJECTS[r.subject]} on`}
                    checked={r.enabled}
                    onChange={(e) => change(r.id, { enabled: e.target.checked })}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600"
                  />
                </td>
                <td>
                  <select
                    aria-label="Limit per"
                    value={r.subject}
                    onChange={(e) => change(r.id, { subject: e.target.value as LimitSubject })}
                    className="field-input h-9 w-40 px-3"
                  >
                    {Object.entries(SUBJECTS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <Cell
                    label="Orders"
                    value={r.maxOrders}
                    onChange={(maxOrders) => change(r.id, { maxOrders })}
                  />
                </td>
                <td>
                  <Cell
                    label="Time window in minutes"
                    value={r.windowMinutes}
                    onChange={(windowMinutes) => change(r.id, { windowMinutes })}
                  />
                </td>
                <td>
                  <Cell
                    label="Pause in minutes"
                    value={r.cooldownMinutes}
                    onChange={(cooldownMinutes) => change(r.id, { cooldownMinutes })}
                  />
                </td>
                <td>
                  <select
                    aria-label="When reached"
                    value={r.action}
                    onChange={(e) =>
                      change(r.id, { action: e.target.value as RateLimitRule['action'] })
                    }
                    className="field-input h-9 w-48 px-3"
                  >
                    <option value="BLOCK">Refuse the order</option>
                    <option value="VERIFY">Ask for an extra check</option>
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    aria-label={`Remove this ${SUBJECTS[r.subject]} limit`}
                    onClick={() => setRules((all) => all.filter((x) => x.id !== r.id))}
                    className="btn-icon text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        disabled={rules.length >= 20}
        onClick={() =>
          setRules((all) => [
            ...all,
            {
              id: `limit-${Date.now()}`,
              subject: 'phone',
              enabled: true,
              maxOrders: 5,
              windowMinutes: 60,
              cooldownMinutes: 10,
              action: 'BLOCK',
            },
          ])
        }
        className="btn btn-soft btn-sm"
      >
        <Plus className="h-4 w-4" />
        Add a limit
      </button>
      <div className="max-w-xl">
        <label className="field-label" htmlFor="trusted-ips">
          Trusted networks
        </label>
        <textarea
          id="trusted-ips"
          rows={3}
          value={trusted}
          placeholder="One IP address per line"
          onChange={(e) => setTrusted(e.target.value)}
          className="field-input font-mono"
        />
        <p className="mt-1.5 text-xs text-gray-500">
          Offices, campuses or your own shop, where many customers share one IP address. IP limits
          and IP risk points are skipped there; everything else still applies.
        </p>
      </div>
    </Section>
  );
}

// ─── Duplicates ───────────────────────────────────────────

export function DuplicatesSection({ settings, canEdit, onSaved }: SectionProps) {
  const [d, setD] = useState(settings.config.duplicates);
  const { saving, save } = useSave(onSaved);
  const set = (patch: Partial<SecurityConfig['duplicates']>) => setD((v) => ({ ...v, ...patch }));

  return (
    <Section
      title="Duplicate orders"
      description="An order is a duplicate when any ticked customer detail matches a recent order that was not cancelled."
      canEdit={canEdit}
      saving={saving}
      onSubmit={() => save({ duplicates: d })}
    >
      <Check
        label="Look for duplicate orders"
        checked={d.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <NumberField
          label="Compare with orders from the last (minutes)"
          value={d.windowMinutes}
          onChange={(windowMinutes) => set({ windowMinutes })}
        />
        <label className="block text-sm font-medium text-gray-800">
          When a duplicate is found
          <select
            value={d.action}
            onChange={(e) => set({ action: e.target.value as typeof d.action })}
            className="field-input mt-1.5"
          >
            <option value="ALLOW">Accept, and warn the customer</option>
            <option value="FLAG">Accept, but review by hand</option>
            <option value="BLOCK">Refuse it for now</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Check
          label="Same phone"
          checked={d.matchPhone}
          onChange={(matchPhone) => set({ matchPhone })}
        />
        <Check
          label="Same email"
          checked={d.matchEmail}
          onChange={(matchEmail) => set({ matchEmail })}
        />
        <Check
          label="Same delivery address"
          checked={d.matchAddress}
          onChange={(matchAddress) => set({ matchAddress })}
        />
        <Check
          label="Only when the products are the same too"
          checked={d.matchProducts}
          onChange={(matchProducts) => set({ matchProducts })}
        />
      </div>
    </Section>
  );
}

// ─── CAPTCHA ──────────────────────────────────────────────

export function CaptchaSection({ settings, canEdit, onSaved }: SectionProps) {
  const [c, setC] = useState(settings.config.captcha);
  const [secret, setSecret] = useState('');
  const [testing, setTesting] = useState(false);
  const { saving, save } = useSave(onSaved);
  const set = (patch: Partial<SecurityConfig['captcha']>) => setC((v) => ({ ...v, ...patch }));
  const live = settings.config.captcha.enabled;

  const test = async () => {
    setTesting(true);
    try {
      const { ok, message } = await testCaptchaKeys();
      toast[ok ? 'success' : 'error'](message);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not test the keys'));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section
      title="CAPTCHA (Cloudflare Turnstile)"
      description="A free check that tells people from scripts, shown at checkout only when it is needed. Create a widget for your domain in the Cloudflare dashboard under Turnstile and copy both keys here. Without it, orders that need an extra check go to manual review."
      canEdit={canEdit}
      saving={saving}
      onSubmit={async () => {
        if (await save({ captcha: c, ...(secret.trim() ? { turnstileSecret: secret } : {}) })) {
          setSecret('');
        }
      }}
      extra={
        <button
          type="button"
          onClick={test}
          disabled={testing || saving || !settings.hasTurnstileSecret}
          className="btn btn-secondary"
        >
          {testing ? 'Testing…' : 'Test secret key'}
        </button>
      }
    >
      <div className="flex items-center gap-3">
        <Check label="Use CAPTCHA" checked={c.enabled} onChange={(enabled) => set({ enabled })} />
        <StatusPill tone={live ? 'success' : 'neutral'}>{live ? 'On' : 'Off'}</StatusPill>
      </div>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div>
          <label className="field-label" htmlFor="turnstile-site">
            Site key
          </label>
          <input
            id="turnstile-site"
            value={c.siteKey}
            spellCheck={false}
            onChange={(e) => set({ siteKey: e.target.value.trim() })}
            className="field-input"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="turnstile-secret">
            Secret key
          </label>
          <PasswordInput
            id="turnstile-secret"
            autoComplete="new-password"
            value={secret}
            placeholder={settings.hasTurnstileSecret ? 'Saved. Leave empty to keep it' : ''}
            onChange={setSecret}
          />
        </div>
      </div>
      <Check
        label="Ask for it on suspicious orders (medium risk or higher)"
        checked={c.onSuspicious}
        onChange={(onSuspicious) => set({ onSuspicious })}
      />
      <Check
        label="Ask for it after repeated failed submissions"
        checked={c.afterFailures}
        onChange={(afterFailures) => set({ afterFailures })}
      />
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <NumberField
          label="Failed submissions before it is asked for"
          value={c.failureThreshold}
          onChange={(failureThreshold) => set({ failureThreshold })}
        />
        <NumberField
          label="Counted over (minutes)"
          value={c.failureWindowMinutes}
          onChange={(failureWindowMinutes) => set({ failureWindowMinutes })}
        />
      </div>
    </Section>
  );
}

// ─── Risk ─────────────────────────────────────────────────

export function RiskSection({ settings, canEdit, onSaved }: SectionProps) {
  const [risk, setRisk] = useState(settings.config.risk);
  const { saving, save } = useSave(onSaved);
  const { thresholds: t } = risk;
  const setRule = (
    key: RiskRuleKey,
    patch: Partial<SecurityConfig['risk']['rules'][RiskRuleKey]>,
  ) => setRisk((r) => ({ ...r, rules: { ...r.rules, [key]: { ...r.rules[key], ...patch } } }));
  const setThreshold = (key: keyof typeof t, value: number) =>
    setRisk((r) => ({ ...r, thresholds: { ...r.thresholds, [key]: value } }));

  const levels: Array<{ level: RiskLevel; key?: keyof typeof t; range: string }> = [
    { level: 'LOW', range: `0–${t.medium - 1}` },
    { level: 'MEDIUM', key: 'medium', range: `${t.medium}–${t.high - 1}` },
    { level: 'HIGH', key: 'high', range: `${t.high}–${t.critical - 1}` },
    { level: 'CRITICAL', key: 'critical', range: `${t.critical}–100` },
  ];

  return (
    <Section
      title="Risk score"
      description="Every order gets points for each rule that matches, up to 100. The current order is counted."
      canEdit={canEdit}
      saving={saving}
      onSubmit={() => save({ risk })}
    >
      <div className="overflow-x-auto">
        <table className="bento-table min-w-[680px]">
          <thead>
            <tr>
              <th>On</th>
              <th>Rule</th>
              <th>Points</th>
              <th>From</th>
              <th>Within (hours)</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(RISK_RULES) as RiskRuleKey[]).map((key) => {
              const { label, unit } = RISK_RULES[key];
              const rule = risk.rules[key];
              return (
                <tr key={key}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={label}
                      checked={rule.enabled}
                      onChange={(e) => setRule(key, { enabled: e.target.checked })}
                      className="h-4 w-4 rounded border-gray-300 text-brand-600"
                    />
                  </td>
                  <td className="text-gray-900">{label}</td>
                  <td>
                    <Cell
                      label={`${label}: points`}
                      value={rule.points}
                      onChange={(points) => setRule(key, { points })}
                    />
                  </td>
                  <td>
                    <span className="flex items-center gap-2 text-xs text-gray-500">
                      <Cell
                        label={`${label}: from how many`}
                        value={rule.threshold}
                        onChange={(threshold) => setRule(key, { threshold })}
                      />
                      {unit}
                    </span>
                  </td>
                  <td>
                    <Cell
                      label={`${label}: hours`}
                      value={rule.windowHours}
                      onChange={(windowHours) => setRule(key, { windowHours })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {levels.map(({ level, key, range }) => (
          <div key={level} className="space-y-3 rounded-2xl border border-gray-200 p-4">
            <p className="flex items-baseline justify-between text-sm font-semibold text-gray-900">
              {LEVEL_LABELS[level]}
              <span className="text-xs font-normal tabular-nums text-gray-500">{range}</span>
            </p>
            {key && (
              <NumberField
                label="Starts at"
                value={t[key]}
                onChange={(value) => setThreshold(key, value)}
              />
            )}
            <label className="block text-sm font-medium text-gray-800">
              What to do
              <select
                value={risk.actions[level]}
                onChange={(e) =>
                  setRisk((r) => ({
                    ...r,
                    actions: { ...r.actions, [level]: e.target.value as RiskAction },
                  }))
                }
                className="field-input mt-1.5 px-3"
              >
                {Object.entries(RISK_ACTIONS).map(([action, label]) => (
                  <option key={action} value={action}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ))}
      </div>
      <div className="max-w-sm">
        <NumberField
          label="Restrict phone and device for (minutes)"
          value={risk.restrictionMinutes}
          onChange={(restrictionMinutes) => setRisk((r) => ({ ...r, restrictionMinutes }))}
        />
      </div>
    </Section>
  );
}

// ─── Log ──────────────────────────────────────────────────

export function RetentionSection({ settings, canEdit, onSaved }: SectionProps) {
  const [days, setDays] = useState(settings.config.logRetentionDays);
  const { saving, save } = useSave(onSaved);
  return (
    <Section
      title="Activity log"
      description="The log holds phone numbers and IP addresses, so older entries are deleted every night."
      canEdit={canEdit}
      saving={saving}
      onSubmit={() => save({ logRetentionDays: days })}
    >
      <div className="max-w-sm">
        <NumberField label="Keep entries for (days, 7 to 1095)" value={days} onChange={setDays} />
      </div>
    </Section>
  );
}
