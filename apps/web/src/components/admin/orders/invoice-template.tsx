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
  return `৳\u00a0${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

      {/* Invoice */}
      <div
        ref={printRef}
        className="invoice-print-area theme-light mx-auto max-w-4xl overflow-x-auto border border-gray-200 bg-card p-6 sm:p-10 print:overflow-visible print:border-0 print:p-0"
        style={{ fontFamily: "'Noto Sans Bengali', 'Noto Sans', sans-serif" }}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b-2 border-gray-800 pb-6">
          <div>
            {data.store.logo && (
              <img src={data.store.logo} alt={data.store.name} className="h-12 mb-2" />
            )}
            <h1 className="font-heading text-2xl font-semibold text-gray-900">{data.store.name}</h1>
            <p className="text-sm text-gray-600">{data.store.nameBn}</p>
            <p className="text-sm text-gray-600 mt-1">{data.store.address}</p>
            {data.store.addressBn && (
              <p className="text-sm text-gray-600">{data.store.addressBn}</p>
            )}
            {data.store.phone && <p className="text-sm text-gray-600">Phone: {data.store.phone}</p>}
            {data.store.email && <p className="text-sm text-gray-600">Email: {data.store.email}</p>}
            {data.store.taxId && (
              <p className="text-sm text-gray-600">TIN/BIN: {data.store.taxId}</p>
            )}
          </div>
          <div className="text-right">
            <h2 className="font-heading text-3xl font-semibold text-gray-900">INVOICE</h2>
            <p className="text-lg text-gray-600">চালান</p>
            <div className="mt-4 space-y-1">
              <p className="text-sm">
                <span className="text-gray-600">Invoice #:</span>{' '}
                <span className="font-medium">{data.invoiceNumber}</span>
              </p>
              <p className="text-sm">
                <span className="text-gray-600">Order #:</span>{' '}
                <span className="font-medium">{data.orderNumber}</span>
              </p>
              <p className="text-sm">
                <span className="text-gray-600">Date / তারিখ:</span>{' '}
                <span className="font-medium">
                  {new Date(data.invoiceDate).toLocaleDateString('en-BD', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </span>
              </p>
              <p className="text-sm">
                <span className="text-gray-600">Payment / পেমেন্ট:</span>{' '}
                <span
                  className={`font-medium ${data.paymentStatus === 'paid' ? 'text-green-700' : 'text-red-700'}`}
                >
                  {data.paymentStatus === 'paid' ? 'Paid / পরিশোধিত' : 'Unpaid / অপরিশোধিত'}
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* Billing / Shipping */}
        <div className="grid grid-cols-2 gap-8 mt-6">
          <div>
            <h3 className="text-sm font-semibold text-gray-700 uppercase mb-2">
              Bill To / বিল প্রাপক
            </h3>
            <p className="text-sm font-medium text-gray-900">{data.billingAddress.name}</p>
            <p className="text-sm text-gray-600">{data.billingAddress.address}</p>
            <p className="text-sm text-gray-600">
              {[data.billingAddress.area, data.billingAddress.city].filter(Boolean).join(', ')}
            </p>
            <p className="text-sm text-gray-600">{data.billingAddress.postalCode}</p>
            <p className="text-sm text-gray-600">{data.billingAddress.phone}</p>
            <p className="text-sm text-gray-600">{data.customer.email}</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-700 uppercase mb-2">
              Ship To / প্রাপকের ঠিকানা
            </h3>
            <p className="text-sm font-medium text-gray-900">{data.shippingAddress.name}</p>
            <p className="text-sm text-gray-600">{data.shippingAddress.address}</p>
            <p className="text-sm text-gray-600">
              {[data.shippingAddress.area, data.shippingAddress.city].filter(Boolean).join(', ')}
            </p>
            <p className="text-sm text-gray-600">{data.shippingAddress.postalCode}</p>
            <p className="text-sm text-gray-600">{data.shippingAddress.phone}</p>
          </div>
        </div>

        {/* Items Table */}
        <div className="mt-8">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-300 bg-gray-100 text-gray-800">
                <th className="px-4 py-2.5 text-left font-heading text-xs font-semibold uppercase">
                  #
                </th>
                <th className="px-4 py-2.5 text-left font-heading text-xs font-semibold uppercase">
                  Item / পণ্য
                </th>
                <th className="px-4 py-2.5 text-left font-heading text-xs font-semibold uppercase">
                  SKU
                </th>
                <th className="px-4 py-2.5 text-center font-heading text-xs font-semibold uppercase">
                  Qty / পরিমাণ
                </th>
                <th className="px-4 py-2.5 text-right font-heading text-xs font-semibold uppercase">
                  Price / মূল্য
                </th>
                <th className="px-4 py-2.5 text-right font-heading text-xs font-semibold uppercase">
                  Total / মোট
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {data.items.map((item, index) => (
                <tr key={index} className={index % 2 === 0 ? 'bg-card' : 'bg-gray-50'}>
                  <td className="px-4 py-3 text-sm text-gray-600">{index + 1}</td>
                  <td className="px-4 py-3">
                    <div className="text-sm font-medium text-gray-900">{item.name}</div>
                    <div className="text-xs text-gray-500">{item.nameBn}</div>
                    {item.variant && (
                      <div className="text-xs text-gray-400 mt-0.5">{item.variant}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600 font-mono">{item.sku}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-center">{item.quantity}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">
                    {formatBDT(item.unitPrice)}
                  </td>
                  <td className="px-4 py-3 text-sm font-medium text-gray-900 text-right">
                    {formatBDT(item.totalPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="mt-6 flex justify-end">
          <div className="w-72 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Subtotal / উপমোট:</span>
              <span className="text-gray-900">{formatBDT(data.subtotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Shipping / ডেলিভারি:</span>
              <span className="text-gray-900">{formatBDT(data.shippingCost)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Tax / কর (VAT):</span>
              <span className="text-gray-900">{formatBDT(data.tax)}</span>
            </div>
            {data.discount > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">
                  Discount / ছাড় {data.couponCode && `(${data.couponCode})`}:
                </span>
                <span className="text-green-700">-{formatBDT(data.discount)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold pt-2 border-t-2 border-gray-800">
              <span className="text-gray-900">Total / সর্বমোট:</span>
              <span className="text-gray-900">{formatBDT(data.totalAmount)}</span>
            </div>
            <div className="text-xs text-gray-500 text-right">
              In words: Taka {Math.floor(data.totalAmount).toLocaleString()} only
            </div>
          </div>
        </div>

        {/* Payment Method */}
        <div className="mt-8 border border-gray-200 bg-gray-50 p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-1">
            Payment Method / পেমেন্ট পদ্ধতি
          </h3>
          <p className="text-sm text-gray-600">{getPaymentMethodLabel(data.paymentMethod)}</p>
        </div>

        {/* Footer */}
        <div className="mt-8 pt-6 border-t border-gray-200">
          <div className="grid grid-cols-2 gap-8">
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">
                Terms & Conditions / শর্তাবলী
              </h3>
              <ul className="text-xs text-gray-500 space-y-1">
                <li>• Products can be returned within 7 days of delivery.</li>
                <li>• ৭ দিনের মধ্যে পণ্য ফেরত দেওয়া যাবে।</li>
                <li>• Damaged items must be reported within 24 hours.</li>
                <li>• ক্ষতিগ্রস্ত পণ্য ২৪ ঘন্টার মধ্যে জানাতে হবে।</li>
              </ul>
            </div>
            <div className="text-right">
              <div className="mt-12 pt-4 border-t border-gray-400 inline-block">
                <p className="text-sm font-medium text-gray-700">Authorized Signature</p>
                <p className="text-xs text-gray-500">অনুমোদিত স্বাক্ষর</p>
              </div>
            </div>
          </div>
          <div className="text-center mt-8 text-xs text-gray-400">
            <p>Thank you for your purchase! / আপনার ক্রয়ের জন্য ধন্যবাদ!</p>
            <p className="mt-1">{data.store.website}</p>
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

          /* Same design as on screen, just smaller type and tighter spacing
             when printed, so an order of 3-4 items fits on one A4 page. */
          .invoice-print-area {
            font-size: 11px;
            line-height: 1.35;
          }
          .invoice-print-area .text-xs {
            font-size: 9.5px !important;
            line-height: 1.3 !important;
          }
          .invoice-print-area .text-sm {
            font-size: 11px !important;
            line-height: 1.35 !important;
          }
          .invoice-print-area .text-lg {
            font-size: 13px !important;
          }
          .invoice-print-area .text-2xl {
            font-size: 18px !important;
          }
          .invoice-print-area .text-3xl {
            font-size: 22px !important;
          }
          .invoice-print-area .pb-6 {
            padding-bottom: 10px !important;
          }
          .invoice-print-area .pt-6 {
            padding-top: 8px !important;
          }
          .invoice-print-area .mt-8 {
            margin-top: 12px !important;
          }
          .invoice-print-area .mt-6 {
            margin-top: 10px !important;
          }
          .invoice-print-area .mt-4 {
            margin-top: 6px !important;
          }
          .invoice-print-area .mt-12 {
            margin-top: 24px !important;
          }
          .invoice-print-area .mb-2 {
            margin-bottom: 4px !important;
          }
          .invoice-print-area .gap-8 {
            gap: 16px !important;
          }
          .invoice-print-area .p-4 {
            padding: 8px !important;
          }
          .invoice-print-area .space-y-1 > * + * {
            margin-top: 1px !important;
          }
          .invoice-print-area .space-y-2 > * + * {
            margin-top: 3px !important;
          }
          .invoice-print-area th {
            padding: 5px 8px !important;
          }
          .invoice-print-area td {
            padding: 5px 8px !important;
          }
          .invoice-print-area td.font-mono,
          .invoice-print-area td.text-right {
            white-space: nowrap;
          }

          /* Longer invoices: the table header repeats on each page, an item
             row is never split, and the totals block stays in one piece. */
          .invoice-print-area thead {
            display: table-header-group;
          }
          .invoice-print-area tr,
          .invoice-print-area .w-72 {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>
    </div>
  );
}
