'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { getApiErrorMessage } from '@/lib/api/errors';
import { getSettingsByGroup, updateSettings } from '@/lib/api/settings';
import { BD_DIVISIONS, canonicalPlace, divisionOf } from '@/lib/bd-geography';

/**
 * Delivery charges, as the API charges them (SHIPPING.* settings).
 * Every district of the home division (or, in custom mode, the listed
 * districts) pays the "inside" charge; the rest of Bangladesh pays "outside".
 * Checkout has no delivery choice: it always uses these standard charges.
 */
interface ShippingForm {
  home_division: string;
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
  home_division: '',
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
  // Delivery charge per district (blank = the inside/outside charge).
  const [rates, setRates] = useState<Record<string, string>>({});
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
        try {
          const saved = JSON.parse(data.district_rates || '{}') as Record<string, unknown>;
          const loaded: Record<string, string> = {};
          for (const [district, amount] of Object.entries(saved)) {
            const name = canonicalPlace(district);
            if (name && amount !== null && amount !== '') {
              loaded[name] = String(amount);
            }
          }
          setRates(loaded);
        } catch {
          setRates({});
        }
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
      const districtRates: Record<string, number> = {};
      for (const [district, amount] of Object.entries(rates)) {
        if (amount.trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0) {
          districtRates[district] = Number(amount);
        }
      }
      await updateSettings('shipping', {
        ...(form as unknown as Record<string, string>),
        district_rates: JSON.stringify(districtRates),
      });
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

  const homeDistricts = form.home_districts
    .split(',')
    .map((d) => canonicalPlace(d.trim()))
    .filter(Boolean);
  /** The charge a district pays when it has no price of its own. */
  const defaultRate = (district: string) => {
    const inside = form.home_division
      ? divisionOf(district) === form.home_division
      : homeDistricts.includes(district);
    return inside ? form.standard_inside : form.standard_outside;
  };
  const customCount = Object.values(rates).filter((v) => v.trim() !== '').length;

  const area = form.home_division
    ? `${form.home_division} Division`
    : form.home_city || 'home city';

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <h2 className="text-lg font-heading font-semibold text-gray-900">Shipping Settings</h2>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <h3 className="font-medium text-gray-800">Delivery area</h3>
        <div>
          <label className="field-label" htmlFor="home_division">
            Charge the inside rate for
          </label>
          <select
            id="home_division"
            value={form.home_division}
            onChange={(e) => set('home_division', e.target.value)}
            className="field-input w-full sm:max-w-sm"
          >
            {Object.keys(BD_DIVISIONS).map((division) => (
              <option key={division} value={division}>
                All of {division} Division
              </option>
            ))}
            <option value="">A custom list of districts</option>
          </select>
          <p className="mt-1 text-xs text-gray-500">
            Customers choose their division and district at checkout; the delivery charge is worked
            out from it.
          </p>
        </div>
        {!form.home_division && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {text('home_city', 'Area name (e.g. Chattogram)')}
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
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <h3 className="font-medium text-gray-800">Default delivery charge</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {money('standard_inside', `Inside ${area} (৳)`)}
          {money('standard_outside', `Outside ${area} (৳)`)}
          {text('standard_inside_days', `Delivery time inside ${area}`)}
          {text('standard_outside_days', `Delivery time outside ${area}`)}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-medium text-gray-800">Delivery charge by district</h3>
            <p className="mt-1 text-xs text-gray-500">
              Set a price for any district. When a customer picks that district at checkout, its
              price is used automatically. Leave a box empty to use the charge above (shown in
              grey).
            </p>
          </div>
          {customCount > 0 && (
            <button
              type="button"
              onClick={() => setRates({})}
              className="text-xs font-medium text-rose-600 hover:underline"
            >
              Clear all {customCount} district prices
            </button>
          )}
        </div>
        <div className="space-y-5">
          {Object.entries(BD_DIVISIONS).map(([division, districts]) => (
            <div key={division}>
              <p className="mb-2 text-sm font-semibold text-gray-700">{division} Division</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {districts.map((district) => (
                  <label key={district} className="block">
                    <span className="mb-1 block truncate text-xs text-gray-600">{district}</span>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                        ৳
                      </span>
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={rates[district] ?? ''}
                        placeholder={defaultRate(district)}
                        onChange={(e) =>
                          setRates((prev) => ({ ...prev, [district]: e.target.value }))
                        }
                        aria-label={`Delivery charge for ${district}`}
                        className="field-input w-full pl-7"
                      />
                    </div>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-gray-800">Free delivery</h3>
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
            'Judged after any coupon discount.',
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
