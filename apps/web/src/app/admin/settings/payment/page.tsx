'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { NumberInput } from '@/components/ui/number-input';
import { getApiErrorMessage } from '@/lib/api/errors';
import { getSettingsByGroup, updateSettings } from '@/lib/api/settings';

interface PaymentSettings {
  enable_cod: string;
  cod_extra_charge: string;
  min_order_amount: string;
  max_cod_amount: string;
  cod_limit_enabled: string;
  enable_bkash: string;
  enable_nagad: string;
  enable_rocket: string;
  enable_stripe: string;
  stripe_public_key: string;
  stripe_secret_key: string;
  stripe_webhook_secret: string;
  bdt_to_usd_rate: string;
}

const DEFAULTS: PaymentSettings = {
  enable_cod: 'true',
  cod_extra_charge: '0',
  min_order_amount: '100',
  max_cod_amount: '10000',
  cod_limit_enabled: 'false',
  enable_bkash: 'false',
  enable_nagad: 'false',
  enable_rocket: 'false',
  enable_stripe: 'false',
  stripe_public_key: '',
  stripe_secret_key: '',
  stripe_webhook_secret: '',
  bdt_to_usd_rate: '110',
};

export default function PaymentSettingsPage() {
  const [form, setForm] = useState<PaymentSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSettingsByGroup('payment')
      .then((data) => setForm({ ...DEFAULTS, ...data } as PaymentSettings))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleChange = (field: keyof PaymentSettings, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.cod_limit_enabled === 'true' && !(Number(form.max_cod_amount) > 0)) {
      toast.error('Enter a maximum COD order total above 0, or turn the limit off');
      return;
    }
    setSaving(true);
    try {
      await updateSettings('payment', form as unknown as Record<string, string>);
      toast.success('Payment settings saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save payment settings'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="animate-pulse text-gray-400">Loading payment settings...</div>;
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <h2 className="text-lg font-heading font-semibold text-gray-900">Payment Settings</h2>

      {/* Cash on Delivery */}
      <section className="space-y-4 rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium text-gray-800">Cash on Delivery (COD)</h3>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.enable_cod === 'true'}
              onChange={(e) => handleChange('enable_cod', String(e.target.checked))}
              className="rounded border-gray-300 text-brand-600"
            />
            <span className="text-sm text-gray-600">Enabled</span>
          </label>
        </div>
        {form.enable_cod === 'true' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm text-gray-600">Extra charge (৳)</label>
              <NumberInput
                value={form.cod_extra_charge}
                onValueChange={(text) => handleChange('cod_extra_charge', text)}
                className="field-input w-full"
              />
            </div>
            <div>
              <label className="block text-sm text-gray-600">Min order (৳)</label>
              <NumberInput
                value={form.min_order_amount}
                onValueChange={(text) => handleChange('min_order_amount', text)}
                className="field-input w-full"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  checked={form.cod_limit_enabled === 'true'}
                  onChange={(e) => handleChange('cod_limit_enabled', String(e.target.checked))}
                  className="rounded border-gray-300 text-brand-600"
                />
                Limit COD order total
              </label>
              {form.cod_limit_enabled === 'true' ? (
                <NumberInput
                  value={form.max_cod_amount}
                  onValueChange={(text) => handleChange('max_cod_amount', text)}
                  className="field-input mt-1 w-full"
                  aria-label="Maximum COD order total (৳)"
                  placeholder="Max order total (৳)"
                />
              ) : (
                <p className="mt-1 text-xs text-gray-500">
                  No limit: COD is offered for any order total.
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Online payments are not connected yet */}
      <section className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-4">
        <h3 className="font-medium text-gray-800">Online payments</h3>
        <p className="text-sm text-gray-600">
          bKash, Nagad and card payments are not connected yet. Customers see them at checkout as
          &ldquo;Coming soon&rdquo; and cannot choose them; every order is Cash on Delivery.
        </p>
      </section>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save Payment Settings'}
        </button>
      </div>
    </form>
  );
}
