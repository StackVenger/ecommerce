'use client';

import { ArrowLeft, Minus, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { LineImage, ProductPicker, type OrderLine } from '@/components/admin/orders/product-picker';
import { PageHeader, SectionHeader } from '@/components/ui/bento';
import { NumberInput } from '@/components/ui/number-input';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { calculateShipping } from '@/lib/api/orders';
import { BD_DIVISIONS } from '@/lib/bd-geography';
import { MANUAL_SOURCES, ORDER_SOURCES } from '@/lib/orders/source';

const PHONE = /^(?:\+?88)?01[3-9]\d{8}$/;

const EMPTY = {
  source: '',
  customerName: '',
  phone: '',
  email: '',
  address: '',
  area: '',
  district: '',
  postalCode: '',
  note: '',
};

const money = (n: number) => Math.round(n * 100) / 100;
/** An amount typed by staff: empty is 0, anything unusable is NaN. */
const amount = (text: string) => (text.trim() === '' ? 0 : money(Number(text)));
const taka = (n: number) =>
  `৳ ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CreateOrderPage() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [lines, setLines] = useState<(OrderLine & { quantity: number })[]>([]);
  const [discountText, setDiscountText] = useState('');
  /** The shop's usual delivery charge for the district; null until known. */
  const [usualCharge, setUsualCharge] = useState<number | null>(null);
  /** A charge typed by staff instead of the usual one; null when untouched. */
  const [chargeText, setChargeText] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [saving, setSaving] = useState(false);

  const set =
    (field: keyof typeof EMPTY) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const subtotal = money(lines.reduce((sum, l) => sum + l.price * l.quantity, 0));
  const discount = amount(discountText);
  const goods = Math.max(0, money(subtotal - (discount || 0)));
  const charge = chargeText === null ? usualCharge : amount(chargeText);
  const total = money(goods + (charge || 0));
  const { district } = form;

  useEffect(() => {
    setUsualCharge(null);
    if (!district) {
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      calculateShipping({ district, subtotal: goods })
        .then((r) => !cancelled && setUsualCharge(r.methods[0]?.cost ?? 0))
        .catch(() => !cancelled && toast.error('Could not load the delivery charge. Type it in.'));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [district, goods]);

  const setQuantity = (key: string, quantity: number, least = 1) =>
    setLines((prev) =>
      prev.map((l) =>
        l.key === key ? { ...l, quantity: Math.min(Math.max(least, quantity), l.stock) } : l,
      ),
    );

  const add = (line: OrderLine) =>
    setLines((prev) =>
      prev.some((l) => l.key === line.key)
        ? prev.map((l) =>
            l.key === line.key
              ? { ...l, ...line, quantity: Math.min(l.quantity + 1, line.stock) }
              : l,
          )
        : [...prev, { ...line, quantity: 1 }],
    );

  /** What still stops the order from being saved, in words; null when nothing does. */
  const problem = (): string | null => {
    if (lines.length === 0) {
      return 'Add at least one product';
    }
    if (lines.some((l) => l.quantity < 1)) {
      return 'Enter a quantity for every product';
    }
    if (!PHONE.test(form.phone.replace(/[\s-]/g, ''))) {
      return 'Enter a valid 11-digit mobile number (e.g. 017XXXXXXXX)';
    }
    if (!(discount >= 0) || discount > subtotal) {
      return 'The discount must be between 0 and the price of the products';
    }
    if (charge === null) {
      return 'Wait for the delivery charge, or type it in';
    }
    if (!(charge >= 0)) {
      return 'Enter a valid delivery charge';
    }
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) {
      return;
    }
    const stop = problem();
    if (stop) {
      toast.error(stop);
      return;
    }
    setSaving(true);
    try {
      const { data } = await apiClient.post('/admin/orders', {
        ...form,
        items: lines.map(({ productId, variantId, quantity }) => ({
          productId,
          variantId,
          quantity,
        })),
        discount,
        shippingCost: charge,
        expectedTotal: total,
        paid,
      });
      const order = data.data ?? data;
      toast.success(`Order ${order.orderNumber} created`);
      router.push(`/admin/orders/${order.id}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not create the order'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <PageHeader
        eyebrow={
          <Link
            href="/admin/orders"
            className="mb-1 inline-flex w-fit items-center gap-1.5 text-sm text-gray-500 transition-colors hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.5} />
            Orders
          </Link>
        }
        title="Create Order"
        description="Enter an order you received on social media, by phone or in person"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <section className="bento-card p-5 sm:p-6">
            <SectionHeader title="Source" caption="Where did this order come from?" />
            <select
              required
              aria-label="Order source"
              value={form.source}
              onChange={set('source')}
              className="field-input sm:max-w-xs"
            >
              <option value="">Choose a source</option>
              {MANUAL_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {ORDER_SOURCES[s]}
                </option>
              ))}
            </select>
          </section>

          <section className="bento-card p-5 sm:p-6">
            <SectionHeader title="Products" />
            <ProductPicker
              quantities={Object.fromEntries(lines.map((l) => [l.key, l.quantity]))}
              onAdd={add}
            />
            {lines.length > 0 && (
              <>
                <h3 className="mt-6 text-sm font-semibold text-gray-900">On this order</h3>
                <ul className="divide-y divide-gray-200">
                  {lines.map((l) => (
                    <li key={l.key} className="flex flex-wrap items-center gap-3 py-3">
                      <LineImage src={l.image} />
                      <div className="min-w-0 flex-1 basis-40">
                        <p className="line-clamp-2 text-sm font-medium text-gray-900">{l.name}</p>
                        <p className="text-xs text-gray-500">
                          {l.option && `${l.option} · `}
                          {taka(l.price)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`One less ${l.name}`}
                          disabled={l.quantity <= 1}
                          onClick={() => setQuantity(l.key, l.quantity - 1)}
                          className="btn btn-soft btn-sm px-2"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <NumberInput
                          whole
                          // Empty while a new number is being typed; 1 when left empty.
                          value={l.quantity || ''}
                          aria-label={`Quantity of ${l.name}`}
                          onValueChange={(text) => setQuantity(l.key, Number(text), 0)}
                          onBlur={() => setQuantity(l.key, l.quantity)}
                          className="field-input w-16 px-1 text-center"
                        />
                        <button
                          type="button"
                          aria-label={`One more ${l.name}`}
                          disabled={l.quantity >= l.stock}
                          onClick={() => setQuantity(l.key, l.quantity + 1)}
                          className="btn btn-soft btn-sm px-2"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <span className="w-28 text-right text-sm font-semibold tabular-nums text-gray-900">
                        {taka(money(l.price * l.quantity))}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${l.name}`}
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                        className="btn btn-ghost btn-sm px-2 text-gray-500 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="bento-card p-5 sm:p-6">
            <SectionHeader title="Customer and delivery" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="field-label" htmlFor="customer-name">
                  Customer name *
                </label>
                <input
                  id="customer-name"
                  required
                  maxLength={100}
                  value={form.customerName}
                  onChange={set('customerName')}
                  className="field-input"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="customer-phone">
                  Mobile number *
                </label>
                <input
                  id="customer-phone"
                  type="tel"
                  required
                  maxLength={30}
                  placeholder="017XXXXXXXX"
                  value={form.phone}
                  onChange={set('phone')}
                  className="field-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="customer-address">
                  Address *
                </label>
                <input
                  id="customer-address"
                  required
                  maxLength={300}
                  placeholder="House, road, village or area"
                  value={form.address}
                  onChange={set('address')}
                  className="field-input"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="customer-district">
                  District *
                </label>
                <select
                  id="customer-district"
                  required
                  value={form.district}
                  onChange={set('district')}
                  className="field-input"
                >
                  <option value="">Choose a district</option>
                  {Object.entries(BD_DIVISIONS).map(([division, districts]) => (
                    <optgroup key={division} label={division}>
                      {districts.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="customer-area">
                  Area / Thana
                </label>
                <input
                  id="customer-area"
                  maxLength={100}
                  value={form.area}
                  onChange={set('area')}
                  className="field-input"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="customer-postcode">
                  Postal code
                </label>
                <input
                  id="customer-postcode"
                  maxLength={10}
                  value={form.postalCode}
                  onChange={set('postalCode')}
                  className="field-input"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="customer-email">
                  Email
                </label>
                <input
                  id="customer-email"
                  type="email"
                  value={form.email}
                  onChange={set('email')}
                  className="field-input"
                />
                <p className="mt-1 text-xs text-gray-500">
                  If you add one, the customer gets the order confirmation by email.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="order-note">
                  Note
                </label>
                <textarea
                  id="order-note"
                  rows={3}
                  maxLength={1000}
                  placeholder="For example the customer's profile name, or a delivery request"
                  value={form.note}
                  onChange={set('note')}
                  className="field-input"
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="lg:col-span-4">
          <section className="bento-card space-y-4 p-5 sm:p-6 lg:sticky lg:top-24">
            <SectionHeader title="Summary" className="mb-0" />
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">Products</span>
              <span className="font-semibold tabular-nums text-gray-900">{taka(subtotal)}</span>
            </div>
            <div>
              <label className="field-label" htmlFor="order-discount">
                Discount (৳)
              </label>
              <NumberInput
                id="order-discount"
                placeholder="0"
                value={discountText}
                onValueChange={(text) => setDiscountText(text)}
                className="field-input"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="order-delivery">
                Delivery charge (৳)
              </label>
              <NumberInput
                id="order-delivery"
                placeholder={district ? 'Loading…' : 'Choose a district'}
                value={chargeText ?? usualCharge ?? ''}
                onValueChange={(text) => setChargeText(text)}
                className="field-input"
              />
              {chargeText !== null && (
                <button
                  type="button"
                  onClick={() => setChargeText(null)}
                  className="mt-1 text-xs font-medium text-primary hover:underline"
                >
                  Use the usual charge{usualCharge !== null && ` (${taka(usualCharge)})`}
                </button>
              )}
            </div>
            <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              <span>
                Already paid in full
                <span className="block text-xs text-gray-500">
                  Leave this off for cash on delivery.
                </span>
              </span>
            </label>
            <div className="flex items-center justify-between border-t border-gray-200 pt-4">
              <span className="font-semibold text-gray-900">Total</span>
              <span className="text-xl font-semibold tabular-nums text-gray-900">
                {taka(total)}
              </span>
            </div>
            <button type="submit" disabled={saving} className="btn btn-primary w-full">
              {saving ? 'Creating…' : 'Create Order'}
            </button>
          </section>
        </aside>
      </div>
    </form>
  );
}
