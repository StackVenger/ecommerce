import { toast } from 'sonner';

/** Where each required product field lives in the form, for the error toast. */
const FIELD_LABELS: Record<string, string> = {
  name: 'Product name (Basic info)',
  description: 'Description (Basic info)',
  price: 'Selling price (Pricing)',
  variantPrice: 'Variant prices (Variants)',
  categoryId: 'Category (Categorization)',
  sku: 'SKU (Basic info)',
  slug: 'URL slug (Basic info)',
};

/**
 * Show the fields that still need attention in one toast, e.g.
 * "Please complete these fields: Description (Basic info): must be at least
 * 10 characters · Category (Categorization): Please select a category".
 */
export function toastProductErrors(errors: Record<string, string>): void {
  const lines = Object.entries(errors).map(([field, message]) => {
    const label = FIELD_LABELS[field] ?? field;
    return `${label}: ${message}`;
  });
  toast.error('Please complete these fields', {
    description: (
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    ),
    duration: 8000,
  });
}
