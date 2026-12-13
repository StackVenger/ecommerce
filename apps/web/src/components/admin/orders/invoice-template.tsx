'use client';

import React, { useRef } from 'react';

import { getPaymentMethodLabel } from '@/lib/orders/format';

interface InvoiceItem {
  name: string;
  nameBn: string;
  sku: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface InvoiceData {
  orderNumber: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  customer: {
    name: string;
    email: string;
    phone: string;
  };
  shippingAddress: {
    name: string;
    address: string;
    city: string;
    area: string;
    postalCode: string;
    phone: string;
  };
  billingAddress: {
    name: string;
    address: string;
    city: string;
    area: string;
    postalCode: string;
    phone: string;
  };
  items: InvoiceItem[];
  subtotal: number;
  shippingCost: number;
  tax: number;
  discount: number;
  couponCode: string | null;
  totalAmount: number;
  store: {
    name: string;
    nameBn: string;
    address: string;
    addressBn: string;
    phone: string;
    email: string;
    website: string;
    logo: string;
    taxId: string;
  };
}

interface InvoiceTemplateProps {
  data: InvoiceData;
  showActions?: boolean;
}

function formatBDT(amount: number): string {
  // Non-breaking space: the ৳ sign never ends up on a line of its own.
  return `৳\u00a0${amount.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function InvoiceTemplate({ data, showActions = true }: InvoiceTemplateProps) {
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div>
      {/* Print Actions */}
      {showActions && (
        <div className="mx-auto mb-6 flex max-w-4xl items-center justify-between gap-3 print:hidden">
          <a href="/admin/orders" className="btn btn-secondary btn-sm">
            &larr; Back to Orders
          </a>
          <div className="flex items-center gap-3">
            <button type="button" onClick={handlePrint} className="btn btn-primary">
              Print Invoice
            </button>
          </div>
        </div>
      )}

      {/* Invoice: compact so an order of up to about 4 items fits one A4 page */}
      <div
        ref={printRef}
        className="invoice-print-area theme-light mx-auto max-w-4xl overflow-x-auto border border-gray-200 bg-card p-6 text-[13px] leading-snug text-gray-900 sm:p-8 print:overflow-visible print:border-0 print:p-0 print:text-[11px]"
        style={{ fontFamily: "'Noto Sans Bengali', 'Noto Sans', sans-serif" }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-6 border-b-2 border-gray-800 pb-3">
          <div className="min-w-0">
            {data.store.logo && (
              <img src={data.store.logo} alt={data.store.name} className="mb-1 h-10" />
            )}
            <h1 className="font-heading text-xl font-semibold">
              {data.store.name}
              {data.store.nameBn && (
                <span className="ml-2 text-sm font-normal text-gray-500">{data.store.nameBn}</span>
              )}
            </h1>
            {data.store.address && <p className="text-gray-600">{data.store.address}</p>}
            <p className="text-gray-600">
              {[
                data.store.phone && `Phone: ${data.store.phone}`,
                data.store.email && `Email: ${data.store.email}`,
                data.store.taxId && `TIN/BIN: ${data.store.taxId}`,
              ]
                .filter(Boolean)
                .join('  ·  ')}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <h2 className="font-heading text-2xl font-semibold leading-none">
              INVOICE <span className="text-base font-normal text-gray-500">/ চালান</span>
            </h2>
            <dl className="mt-2 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-left">
              <dt className="text-gray-500">Invoice #</dt>
              <dd className="font-medium">{data.invoiceNumber}</dd>
              <dt className="text-gray-500">Order #</dt>
              <dd className="font-medium">{data.orderNumber}</dd>
              <dt className="text-gray-500">Date / তারিখ</dt>
              <dd className="font-medium">
                {new Date(data.invoiceDate).toLocaleDateString('en-BD', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'Asia/Dhaka',
                })}
              </dd>
              <dt className="text-gray-500">Payment / পেমেন্ট</dt>
              <dd
                className={`font-medium ${data.paymentStatus === 'paid' ? 'text-green-700' : 'text-red-700'}`}
              >
                {data.paymentStatus === 'paid' ? 'Paid / পরিশোধিত' : 'Unpaid / অপরিশোধিত'}
              </dd>
            </dl>
          </div>
        </div>

        {/* Billing / Shipping */}
        <div className="mt-3 grid grid-cols-2 gap-6">
          {(
            [
              ['Bill To / বিল প্রাপক', data.billingAddress, data.customer.email],
              ['Ship To / প্রাপকের ঠিকানা', data.shippingAddress, ''],
            ] as const
          ).map(([title, addr, email]) => (
            <div key={title}>
              <h3 className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                {title}
              </h3>
              <p className="font-medium">{addr.name}</p>
              {addr.address && <p className="text-gray-600">{addr.address}</p>}
              <p className="text-gray-600">
                {[[addr.area, addr.city].filter(Boolean).join(', '), addr.postalCode]
                  .filter(Boolean)
                  .join(' ')}
              </p>
              <p className="text-gray-600">{[addr.phone, email].filter(Boolean).join('  ·  ')}</p>
            </div>
          ))}
        </div>

        {/* Items Table: the header repeats on every printed page; a row is never split */}
        <table className="mt-4 w-full border-collapse">
          <thead className="[display:table-header-group]">
            <tr className="border-y border-gray-300 bg-gray-100 text-[11px] uppercase text-gray-700">
              <th className="w-6 px-2 py-1.5 text-left font-semibold">#</th>
              <th className="px-2 py-1.5 text-left font-semibold">Item / পণ্য</th>
              <th className="px-2 py-1.5 text-left font-semibold">SKU</th>
              <th className="px-2 py-1.5 text-center font-semibold">Qty</th>
              <th className="px-2 py-1.5 text-right font-semibold">Price / মূল্য</th>
              <th className="px-2 py-1.5 text-right font-semibold">Total / মোট</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, index) => (
              <tr key={index} className="break-inside-avoid border-b border-gray-200">
                <td className="px-2 py-1.5 align-top text-gray-500">{index + 1}</td>
                <td className="px-2 py-1.5 align-top">
                  <span className="font-medium">{item.name}</span>
                  {item.nameBn && <span className="ml-1 text-gray-500">{item.nameBn}</span>}
                  {item.variant && <div className="text-[11px] text-gray-500">{item.variant}</div>}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 align-top font-mono text-[11px] text-gray-600">
                  {item.sku}
                </td>
                <td className="px-2 py-1.5 text-center align-top">{item.quantity}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right align-top">
                  {formatBDT(item.unitPrice)}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right align-top font-medium">
                  {formatBDT(item.totalPrice)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Payment + terms beside the totals; kept together on one page */}
        <div className="mt-3 grid break-inside-avoid grid-cols-[1fr_16rem] gap-6">
          <div className="space-y-2">
            <div className="border border-gray-200 bg-gray-50 px-3 py-2">
              <span className="font-semibold text-gray-700">Payment Method / পেমেন্ট পদ্ধতি: </span>
              <span className="text-gray-700">{getPaymentMethodLabel(data.paymentMethod)}</span>
            </div>
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Terms &amp; Conditions / শর্তাবলী
              </h3>
              <ul className="mt-0.5 space-y-0.5 text-[11px] text-gray-500">
                <li>
                  • Products can be returned within 7 days of delivery. / ৭ দিনের মধ্যে পণ্য ফেরত
                  দেওয়া যাবে।
                </li>
                <li>
                  • Damaged items must be reported within 24 hours. / ক্ষতিগ্রস্ত পণ্য ২৪ ঘন্টার
                  মধ্যে জানাতে হবে।
                </li>
              </ul>
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-600">Subtotal / উপমোট</span>
              <span className="whitespace-nowrap">{formatBDT(data.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Shipping / ডেলিভারি</span>
              <span className="whitespace-nowrap">{formatBDT(data.shippingCost)}</span>
            </div>
            {data.tax > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-600">Tax / কর (VAT)</span>
                <span className="whitespace-nowrap">{formatBDT(data.tax)}</span>
              </div>
            )}
            {data.discount > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-600">
                  Discount / ছাড় {data.couponCode && `(${data.couponCode})`}
                </span>
                <span className="whitespace-nowrap text-green-700">
                  -{formatBDT(data.discount)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t-2 border-gray-800 pt-1 text-base font-bold">
              <span>Total / সর্বমোট</span>
              <span className="whitespace-nowrap">{formatBDT(data.totalAmount)}</span>
            </div>
            <div className="text-right text-[11px] text-gray-500">
              In words: Taka {Math.floor(data.totalAmount).toLocaleString()} only
            </div>
          </div>
        </div>

        {/* Signature + thank you */}
        <div className="mt-6 flex break-inside-avoid items-end justify-between gap-6">
          <p className="text-[11px] text-gray-500">
            Thank you for your purchase! / আপনার ক্রয়ের জন্য ধন্যবাদ!
            {data.store.website && <span className="ml-1">· {data.store.website}</span>}
          </p>
          <div className="w-48 border-t border-gray-400 pt-1 text-center">
            <p className="font-medium text-gray-700">Authorized Signature</p>
            <p className="text-[11px] text-gray-500">অনুমোদিত স্বাক্ষর</p>
          </div>
        </div>
      </div>

      {/* Print Styles */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          /* Print only the invoice (the admin sidebar and header stay hidden). */
          .invoice-print-area,
          .invoice-print-area * {
            visibility: visible;
          }
          .invoice-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            max-width: none;
            background: #fff !important;
            color: #111827 !important;
          }
          .print\\:hidden {
            display: none !important;
          }
          @page {
            margin: 10mm 12mm;
            size: A4;
          }
          .invoice-print-area tr,
          .break-inside-avoid {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .invoice-print-area thead {
            display: table-header-group;
          }
        }
      `}</style>
    </div>
  );
}
