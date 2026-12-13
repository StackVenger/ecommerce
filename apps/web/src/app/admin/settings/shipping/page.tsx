'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/lib/api/errors';
import { getSettingsByGroup, updateSettings } from '@/lib/api/settings';

/**
 * Delivery rates, as the API charges them (SHIPPING.* settings).
 * Deliveries to the home city's districts use the "inside" rates;
 * everywhere else in Bangladesh uses the "outside" rates.
 */
interface ShippingForm {
  home_city: string;
  home_districts: string;
  standard_inside: string;
  standard_outside: string;
  express_inside: string;
  express_outside: string;
  standard_inside_days: string;
  standard_outside_days: string;
  express_inside_days: string;
  express_outside_days: string;
  enable_free_shipping: string;
  free_shipping_threshold: string;
}

const DEFAULTS: ShippingForm = {
  home_city: 'Dhaka',
  home_districts: 'Dhaka',
  standard_inside: '60',
  standard_outside: '120',
  express_inside: '120',
  express_outside: '200',
  standard_inside_days: '1-2 days',
  standard_outside_days: '3-5 days',
  express_inside_days: 'Same day',
  express_outside_days: '1-2 days',
  enable_free_shipping: 'true',
  free_shipping_threshold: '2000',
};

const KEYS = Object.keys(DEFAULTS) as Array<keyof ShippingForm>;

export default function ShippingSettingsPage() {
  const [form, setForm] = useState<ShippingForm>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSettingsByGroup('shipping')
      .then((data) => {
        const next = { ...DEFAULTS };
        for (const key of KEYS) {
          if (typeof data[key] === 'string' && data[key] !== '') {
            next[key] = data[key];
          }
        }
        if (!data.home_districts && data.home_city) {
          next.home_districts = data.home_city;
        }
        setForm(next);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const set = (key: keyof ShippingForm, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateSettings('shipping', form as unknown as Record<string, string>);
      toast.success('Shipping settings saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save shipping settings'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="animate-pulse text-gray-400">Loading shipping settings...</div>;
  }

  const money = (key: keyof ShippingForm, label: string, hint?: string) => (
    <div>
      <label className="field-label" htmlFor={key}>
        {label}
      </label>
      <input
        id={key}
        type="number"
        min={0}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        className="field-input w-full"
      />
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
  const text = (key: keyof ShippingForm, label: string) => (
    <div>
      <label className="field-label" htmlFor={key}>
        {label}
      </label>
      <input
        id={key}
        type="text"
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        className="field-input w-full"
      />
    </div>
  );

  const city = form.home_city || 'home city';

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <h2 className="text-lg font-heading font-semibold text-gray-900">Shipping Settings</h2>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <h3 className="font-medium text-gray-800">Delivery zones</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text('home_city', 'Home city (e.g. Chattogram)')}
          <div>
            <label className="field-label" htmlFor="home_districts">
              Districts charged at the inside rate
            </label>
            <input
              id="home_districts"
              type="text"
              value={form.home_districts}
              onChange={(e) => set('home_districts', e.target.value)}
              className="field-input w-full"
              placeholder="Chattogram"
            />
            <p className="mt-1 text-xs text-gray-500">Comma-separated district names.</p>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <h3 className="font-medium text-gray-800">Standard delivery</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {money('standard_inside', `Inside ${city} (৳)`)}
          {money('standard_outside', `Outside ${city} (৳)`)}
          {text('standard_inside_days', `Delivery time inside ${city}`)}
          {text('standard_outside_days', `Delivery time outside ${city}`)}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <h3 className="font-medium text-gray-800">Express delivery</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {money('express_inside', `Inside ${city} (৳)`, '0 hides express here.')}
          {money('express_outside', `Outside ${city} (৳)`, '0 hides express here.')}
          {text('express_inside_days', `Delivery time inside ${city}`)}
          {text('express_outside_days', `Delivery time outside ${city}`)}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-gray-800">Free standard delivery</h3>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.enable_free_shipping === 'true'}
              onChange={(e) => set('enable_free_shipping', String(e.target.checked))}
              className="rounded border-gray-300 text-brand-600"
            />
            <span className="text-sm text-gray-600">Enabled</span>
          </label>
        </div>
        {form.enable_free_shipping === 'true' &&
          money(
            'free_shipping_threshold',
            'Orders of this amount or more (৳)',
            'Judged after any coupon discount. Express delivery is always charged.',
          )}
      </section>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save Shipping Settings'}
        </button>
      </div>
    </form>
  );
}
