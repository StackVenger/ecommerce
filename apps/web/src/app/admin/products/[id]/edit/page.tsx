'use client';

import {
  Save,
  ArrowLeft,
  Info,
  DollarSign,
  ImageIcon,
  Layers,
  Tag,
  Trash2,
  Eye,
  Loader2,
} from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { CategorizationForm } from '@/components/admin/products/categorization-form';
import { MediaForm } from '@/components/admin/products/media-form';
import { PricingForm } from '@/components/admin/products/pricing-form';
import { SeoForm } from '@/components/admin/products/seo-form';
import { VariantsForm } from '@/components/admin/products/variants-form';
import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { RichTextEditor } from '@/components/admin/ui/rich-text-editor';
import { toastProductErrors } from '@/lib/admin/product-form';
import { productPricesFromVariants, variantsMissingPrice } from '@/lib/admin/variant-pricing';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { normalizeSku, rebaseVariantSkus, skuInput } from '@/lib/product-sku';
import { productSlug } from '@/lib/product-slug';
import { cn } from '@/lib/utils';

// ──────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────

interface ProductImage {
  id: string;
  url: string;
  thumbnailUrl?: string | null;
  alt?: string | null;
  isPrimary?: boolean;
  sortOrder?: number;
}

interface ProductFormData {
  name: string;
  nameBn: string;
  slug: string;
  description: string;
  descriptionBn: string;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  costPrice: number | null;
  quantity: number;
  lowStockThreshold: number;
  weight: number | null;
  categoryId: string;
  brandId: string;
  tags: string[];
  images: string[];
  /** The photo cards cross-fade to on hover, or null. */
  hoverImageUrl: string | null;
  status: string;
  isFeatured: boolean;
  metaTitle: string;
  metaDescription: string;
  options: OptionType[];
  variants: Variant[];
}

interface OptionType {
  id: string;
  name: string;
  values: string[];
}

interface Variant {
  id: string;
  options: Record<string, string>;
  price: number | null;
  compareAtPrice?: number | null;
  costPrice?: number | null;
  stock: number;
  lowStockThreshold: number;
  sku: string;
  isActive: boolean;
  isDefault?: boolean;
  imageUrls?: string[];
}

// ──────────────────────────────────────────────────────────
// Tabs
// ──────────────────────────────────────────────────────────

type TabId = 'basic' | 'pricing' | 'media' | 'variants' | 'categorization' | 'seo';

const tabs: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'basic', label: 'Basic Info', icon: Info },
  { id: 'pricing', label: 'Pricing & Inventory', icon: DollarSign },
  { id: 'media', label: 'Media', icon: ImageIcon },
  { id: 'variants', label: 'Variants', icon: Layers },
  { id: 'categorization', label: 'Categories & SEO', icon: Tag },
];

// ──────────────────────────────────────────────────────────
// Variant hydration
// ──────────────────────────────────────────────────────────

interface ApiVariantAttributeValue {
  attribute: { id: string; name: string };
  value: string;
}
interface ApiVariantImage {
  id: string;
  url: string;
  thumbnailUrl?: string | null;
  alt?: string | null;
}
interface ApiVariant {
  id: string;
  sku: string;
  price: number | string | null;
  compareAtPrice?: number | string | null;
  costPrice?: number | string | null;
  quantity: number;
  lowStockThreshold?: number;
  isActive: boolean;
  isDefault?: boolean;
  attributeValues?: ApiVariantAttributeValue[];
  images?: ApiVariantImage[];
}

/**
 * Convert the API variant shape (attributeValues → attribute.name) into the
 * admin-form shape (flat options map per variant + distinct options list).
 */
function hydrateVariants(
  raw: unknown,
  rawAttributes?: any[],
): { options: OptionType[]; variants: Variant[] } {
  if (!Array.isArray(raw)) {
    return { options: [], variants: [] };
  }

  const valuesByName = new Map<string, Set<string>>();
  const variants: Variant[] = (raw as ApiVariant[]).map((v) => {
    const options: Record<string, string> = {};
    for (const av of v.attributeValues ?? []) {
      options[av.attribute.name] = av.value;
      if (!valuesByName.has(av.attribute.name)) {
        valuesByName.set(av.attribute.name, new Set());
      }
      valuesByName.get(av.attribute.name)!.add(av.value);
    }
    return {
      id: v.id,
      options,
      price: v.price !== null && v.price !== undefined ? Number(v.price) : null,
      compareAtPrice:
        v.compareAtPrice !== null && v.compareAtPrice !== undefined
          ? Number(v.compareAtPrice)
          : null,
      costPrice: v.costPrice !== null && v.costPrice !== undefined ? Number(v.costPrice) : null,
      stock: v.quantity ?? 0,
      lowStockThreshold: v.lowStockThreshold ?? 10,
      sku: v.sku ?? '',
      isActive: v.isActive ?? true,
      isDefault: v.isDefault ?? false,
      imageUrls: Array.isArray(v.images) ? v.images.map((img) => img.url) : [],
    };
  });

  let options: OptionType[] = [];
  if (Array.isArray(rawAttributes) && rawAttributes.length > 0) {
    options = rawAttributes.map((attr: any) => {
      const activeVals = valuesByName.get(attr.name) ?? new Set<string>();
      const orderedVals = (attr.values as string[]).filter((v) => activeVals.has(v));
      const extraVals = Array.from(activeVals).filter((v) => !orderedVals.includes(v));
      return {
        id: attr.id ?? `opt-${attr.name}`,
        name: attr.name,
        values: [...orderedVals, ...extraVals],
      };
    });
  } else {
    options = Array.from(valuesByName.entries()).map(([name, vals]) => ({
      id: `opt-${name}`,
      name,
      values: Array.from(vals).sort(),
    }));
  }

  return { options, variants };
}

// ──────────────────────────────────────────────────────────
// Variant Stock Summary
// ──────────────────────────────────────────────────────────

/**
 * Read-only card shown at the top of the Variants tab so admin can see the
 * rolled-up on-hand count without summing rows by eye. Updates live as the
 * form state changes and as the background poll merges fresh stock values.
 */
function VariantStockSummary({ variants }: { variants: Variant[] }) {
  const summary = useMemo(() => {
    const active = variants.filter((v) => v.isActive !== false);
    const total = active.reduce((sum, v) => sum + (v.stock ?? 0), 0);
    const lowCount = active.filter(
      (v) => (v.stock ?? 0) > 0 && (v.stock ?? 0) <= (v.lowStockThreshold ?? 10),
    ).length;
    const outCount = active.filter((v) => (v.stock ?? 0) <= 0).length;
    return { total, activeCount: active.length, lowCount, outCount };
  }, [variants]);

  if (summary.activeCount === 0) {
    return null;
  }

  return (
    <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm">
      <div>
        <span className="text-gray-500">Total stock</span>{' '}
        <span className="text-lg font-semibold text-gray-900">{summary.total}</span>{' '}
        <span className="text-gray-500">
          across {summary.activeCount} active variant{summary.activeCount === 1 ? '' : 's'}
        </span>
      </div>
      {summary.lowCount > 0 && (
        <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-700">
          {summary.lowCount} low
        </span>
      )}
      {summary.outCount > 0 && (
        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
          {summary.outCount} out of stock
        </span>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Product Edit Page
// ──────────────────────────────────────────────────────────

/**
 * Admin product edit page.
 *
 * Reuses all form components from the product creation flow but
 * pre-populates fields with existing product data. All prices in BDT (৳).
 */
export default function AdminProductEditPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;

  const [activeTab, setActiveTab] = useState<TabId>('basic');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [existingImages, setExistingImages] = useState<ProductImage[]>([]);
  const { confirm, dialog: confirmDialog } = useConfirm();

  /**
   * Snapshot of stock values as they were when the form last hydrated from
   * the server. Used by `handleSave` to decide whether to send `quantity` /
   * `stock` in the Save payload — if the admin didn't touch a field, we
   * omit it so the API leaves the live DB value alone (preserves customer
   * order decrements that arrived after the form loaded).
   *
   * Variants are keyed by canonical option fingerprint, matching how the
   * backend identifies variants in replaceVariants.
   */
  // The saved name and URL slug, so the slug preview can tell a rename.
  const savedSlugRef = useRef({ name: '', slug: '' });
  const initialStockRef = useRef<{
    productQuantity: number;
    variants: Map<string, number>;
  }>({ productQuantity: 0, variants: new Map() });

  /** Stable fingerprint of a variant's option tuple — same algorithm as
   *  backend (orders/products services) and variants-form.tsx. */
  const fingerprintOptions = (opts: Record<string, string>): string =>
    JSON.stringify(Object.fromEntries(Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))));

  const [formData, setFormData] = useState<ProductFormData>({
    name: '',
    nameBn: '',
    slug: '',
    description: '',
    descriptionBn: '',
    sku: '',
    price: 0,
    compareAtPrice: null,
    costPrice: null,
    quantity: 0,
    lowStockThreshold: 10,
    weight: null,
    categoryId: '',
    brandId: '',
    tags: [],
    images: [],
    hoverImageUrl: null,
    status: 'DRAFT',
    isFeatured: false,
    metaTitle: '',
    metaDescription: '',
    options: [],
    variants: [],
  });

  // ─── Load Product Data ────────────────────────────────────────────

  useEffect(() => {
    async function loadProduct() {
      try {
        setIsLoading(true);
        const { data } = await apiClient.get(`/products/by-id/${productId}`);
        const product = data.data ?? data;
        const images: ProductImage[] = Array.isArray(product.images) ? product.images : [];
        const { options, variants } = hydrateVariants(product.variants, product.attributes);

        // Snapshot stock for dirty-tracking (used by handleSave to decide
        // whether to overwrite the field at save-time).
        initialStockRef.current = {
          productQuantity: product.quantity ?? 0,
          variants: new Map(variants.map((v) => [fingerprintOptions(v.options), v.stock])),
        };

        setExistingImages(images);
        savedSlugRef.current = { name: (product.name ?? '').trim(), slug: product.slug ?? '' };
        setFormData({
          name: product.name ?? '',
          nameBn: product.nameBn ?? '',
          slug: product.slug ?? '',
          description: product.description ?? '',
          descriptionBn: product.descriptionBn ?? '',
          sku: product.sku ?? '',
          price: Number(product.price ?? 0),
          compareAtPrice:
            product.compareAtPrice !== null && product.compareAtPrice !== undefined
              ? Number(product.compareAtPrice)
              : null,
          costPrice:
            product.costPrice !== null && product.costPrice !== undefined
              ? Number(product.costPrice)
              : null,
          quantity: product.quantity ?? 0,
          lowStockThreshold:
            product.inventory?.lowStockThreshold ?? product.lowStockThreshold ?? 10,
          weight:
            product.weight !== null && product.weight !== undefined ? Number(product.weight) : null,
          categoryId: product.categoryId ?? product.category?.id ?? '',
          brandId: product.brandId ?? product.brand?.id ?? '',
          tags: product.tags ?? [],
          images: images.map((img) => img.url),
          hoverImageUrl: product.hoverImageUrl ?? null,
          status: product.status ?? 'DRAFT',
          isFeatured: product.isFeatured ?? false,
          metaTitle: product.metaTitle ?? '',
          metaDescription: product.metaDescription ?? '',
          options,
          variants,
        });
      } catch (err) {
        console.error('Failed to load product:', err);
        setErrors({ _form: 'Failed to load product data.' });
        toast.error(getApiErrorMessage(err, 'Failed to load product'));
      } finally {
        setIsLoading(false);
      }
    }

    if (productId) {
      loadProduct();
    }
  }, [productId]);

  // ─── Live stock refresh (poll + on-focus) ─────────────────────────
  //
  // Admin uses these numbers to decide when to restock; if they sit at
  // stale values for hours the decisions are wrong. Quietly refetch every
  // 30s and whenever the tab regains focus, and merge ONLY the stock
  // fields the admin hasn't already edited. Dirty fields are left alone
  // so an in-progress edit isn't clobbered by the background poll.

  const refreshStockFromServer = useCallback(async () => {
    if (!productId) {
      return;
    }
    try {
      const { data } = await apiClient.get(`/products/by-id/${productId}`);
      const product = data?.data ?? data;
      if (!product) {
        return;
      }
      const liveQuantity: number = product.quantity ?? 0;
      const liveVariants = Array.isArray(product.variants) ? product.variants : [];

      // Index live variant stock by option fingerprint so we can match it
      // against the form's current rows regardless of array order.
      const liveVariantStockByFp = new Map<string, number>();
      for (const v of liveVariants) {
        const opts: Record<string, string> = {};
        for (const av of v.attributeValues ?? []) {
          opts[av.attribute.name] = av.value;
        }
        liveVariantStockByFp.set(fingerprintOptions(opts), v.quantity ?? 0);
      }

      setFormData((prev) => {
        let mutated = false;
        const next = { ...prev };

        // Product.quantity — only refresh when admin hasn't edited it.
        if (
          prev.quantity === initialStockRef.current.productQuantity &&
          liveQuantity !== prev.quantity
        ) {
          next.quantity = liveQuantity;
          initialStockRef.current.productQuantity = liveQuantity;
          mutated = true;
        }

        // Per-variant stock — only refresh rows where the admin's value
        // still equals what we loaded for that row.
        const nextVariants = prev.variants.map((v) => {
          const fp = fingerprintOptions(v.options);
          const liveStock = liveVariantStockByFp.get(fp);
          if (liveStock === undefined) {
            return v;
          }
          const initial = initialStockRef.current.variants.get(fp);
          if (initial !== undefined && v.stock === initial && liveStock !== v.stock) {
            initialStockRef.current.variants.set(fp, liveStock);
            mutated = true;
            return { ...v, stock: liveStock };
          }
          return v;
        });
        if (mutated) {
          next.variants = nextVariants;
          return next;
        }
        return prev;
      });
    } catch (err) {
      // Background refresh — never disrupt the admin's session on a transient failure.
      console.debug('Stock refresh failed:', err);
    }
  }, [productId]);

  useEffect(() => {
    if (!productId || isLoading) {
      return;
    }
    const POLL_MS = 30_000;
    const interval = setInterval(refreshStockFromServer, POLL_MS);
    const onFocus = () => {
      refreshStockFromServer();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [productId, isLoading, refreshStockFromServer]);

  // ─── Form Update Handler ──────────────────────────────────────────

  const updateField = <K extends keyof ProductFormData>(field: K, value: ProductFormData[K]) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      // The URL slug follows the name and cannot be edited: renaming shows
      // the new URL, going back to the saved name shows the saved one.
      // Variant SKUs start with the product SKU: keep them in step.
      if (field === 'sku' && typeof value === 'string') {
        next.sku = skuInput(value);
        next.variants = rebaseVariantSkus(prev.variants, prev.sku, next.sku);
      }
      if (field === 'name' && typeof value === 'string') {
        const saved = savedSlugRef.current;
        next.slug = value.trim() === saved.name ? saved.slug : productSlug(value) || saved.slug;
      }
      return next;
    });

    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  // ─── Save Handler ─────────────────────────────────────────────────

  const handleSave = async () => {
    const newErrors: Record<string, string> = {};
    if (!formData.name.trim()) {
      newErrors.name = 'Product name is required';
    } else if (formData.name.trim().length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }
    if (!formData.description.trim()) {
      newErrors.description = 'Description is required';
    } else if (formData.description.trim().length < 10) {
      newErrors.description = 'Description must be at least 10 characters';
    }
    if (formData.variants.length > 0) {
      const missing = variantsMissingPrice(formData.variants);
      if (missing > 0) {
        newErrors.variantPrice = `${missing} variant${missing === 1 ? '' : 's'} still need${missing === 1 ? 's' : ''} a selling price`;
      }
    } else if (!formData.price || formData.price <= 0) {
      newErrors.price = 'Selling price is required';
    }
    if (!formData.categoryId) {
      newErrors.categoryId = 'Please select a category';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      if (newErrors.name || newErrors.description) {
        setActiveTab('basic');
      } else if (newErrors.price) {
        setActiveTab('pricing');
      } else if (newErrors.variantPrice) {
        setActiveTab('variants');
      } else if (newErrors.categoryId) {
        setActiveTab('categorization');
      }
      toastProductErrors(newErrors);
      return;
    }

    try {
      setIsSaving(true);
      // Only send `quantity` when the admin actually edited it. Otherwise
      // omit it so the API doesn't overwrite live stock that customer orders
      // may have decremented since the form was loaded.
      const productQuantityDirty = formData.quantity !== initialStockRef.current.productQuantity;
      // With variants the product's own prices are the ones of the variant the
      // shop shows first, so price filters and sorting see a real price.
      const variantPrices =
        formData.variants.length > 0 ? productPricesFromVariants(formData.variants) : null;
      const payload: Record<string, unknown> = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        descriptionBn: formData.descriptionBn.trim() || undefined,
        // The product SKU (with variants, the base their SKUs start with).
        sku: normalizeSku(formData.sku) || undefined,
        price: variantPrices?.price ?? formData.price,
        compareAtPrice: variantPrices
          ? variantPrices.compareAtPrice
          : (formData.compareAtPrice ?? undefined),
        costPrice: variantPrices ? variantPrices.costPrice : (formData.costPrice ?? undefined),
        lowStockThreshold: formData.lowStockThreshold,
        weight: formData.weight ?? undefined,
        categoryId: formData.categoryId,
        brandId: formData.brandId || undefined,
        tags: formData.tags,
        isFeatured: formData.isFeatured,
        hoverImageUrl:
          formData.hoverImageUrl && formData.images.includes(formData.hoverImageUrl)
            ? formData.hoverImageUrl
            : null,
        status: formData.status,
        metaTitle: formData.metaTitle.trim() || undefined,
        metaDescription: formData.metaDescription.trim() || undefined,
      };
      if (productQuantityDirty) {
        payload.quantity = formData.quantity;
      }
      const { data: patchResponse } = await apiClient.patch(`/products/${productId}`, payload);
      const updated = patchResponse?.data ?? patchResponse;

      if (updated) {
        if (updated.slug) {
          savedSlugRef.current = { name: (updated.name ?? '').trim(), slug: updated.slug };
        }
        setFormData((prev) => ({
          ...prev,
          name: updated.name ?? prev.name,
          slug: updated.slug ?? prev.slug,
          sku: updated.sku ?? prev.sku,
        }));
      }

      const existingUrls = new Set(existingImages.map((img) => img.url));
      const currentUrls = new Set(formData.images);

      const toRemove = existingImages.filter((img) => !currentUrls.has(img.url));
      const toAdd = formData.images.filter((url) => !existingUrls.has(url));

      await Promise.all([
        ...toRemove.map((img) =>
          apiClient
            .delete(`/products/${productId}/images/${img.id}`)
            .catch((err) => console.error(`Failed to remove image ${img.id}:`, err)),
        ),
        ...toAdd.map((url) =>
          apiClient
            .post(`/products/${productId}/images`, { url })
            .catch((err) => console.error(`Failed to add image ${url}:`, err)),
        ),
      ]);

      // Persist image order. Diffing by URL above ignores positional changes,
      // so the server keeps its original sortOrder unless we PATCH explicitly.
      let postMutationImages: ProductImage[] = existingImages;
      if (toAdd.length > 0 || toRemove.length > 0) {
        const { data: postMutation } = await apiClient.get(`/products/by-id/${productId}`);
        const postProduct = postMutation?.data ?? postMutation;
        postMutationImages = Array.isArray(postProduct?.images) ? postProduct.images : [];
      }

      const idsByUrl = new Map<string, string[]>();
      for (const img of postMutationImages) {
        if (!idsByUrl.has(img.url)) {
          idsByUrl.set(img.url, []);
        }
        idsByUrl.get(img.url)!.push(img.id);
      }
      const desiredIds: string[] = [];
      for (const url of formData.images) {
        const queue = idsByUrl.get(url);
        if (queue && queue.length > 0) {
          desiredIds.push(queue.shift()!);
        }
      }
      const currentIds = [...postMutationImages]
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((img) => img.id);
      const orderChanged =
        desiredIds.length === currentIds.length && desiredIds.some((id, i) => id !== currentIds[i]);

      if (orderChanged) {
        await apiClient
          .patch(`/products/${productId}/images/reorder`, { imageIds: desiredIds })
          .catch((err) => {
            console.error('Failed to reorder images:', err);
            toast.error('Image reorder failed — other changes were saved');
          });
      }

      // Bulk-replace variants. The API matches existing rows by option-tuple
      // fingerprint, so we just send the cleaned current list and skip any
      // half-entered rows whose options map is empty.
      //
      // Stock is sent ONLY when the admin edited the variant's stock from
      // the value loaded into the form. Otherwise we omit it so the API
      // preserves the live DB value (including any concurrent customer-order
      // decrements that happened after this form loaded).
      const cleanVariants = formData.variants
        .map((v) => {
          const cleanOptions: Record<string, string> = {};
          for (const [k, val] of Object.entries(v.options)) {
            const key = k.trim();
            const value = typeof val === 'string' ? val.trim() : '';
            if (key && value) {
              cleanOptions[key] = value;
            }
          }
          const fp = fingerprintOptions(cleanOptions);
          const initialStock = initialStockRef.current.variants.get(fp);
          const isNewVariant = initialStock === undefined;
          const stockDirty = !isNewVariant && v.stock !== initialStock;
          const payload: Record<string, unknown> = {
            options: cleanOptions,
            price: v.price,
            compareAtPrice: v.compareAtPrice ?? null,
            costPrice: v.costPrice ?? null,
            lowStockThreshold: v.lowStockThreshold ?? 10,
            sku: v.sku.trim() || undefined,
            isActive: v.isActive,
            isDefault: v.isDefault === true,
            imageUrls: Array.isArray(v.imageUrls) ? v.imageUrls : [],
          };
          // New rows need an initial stock; existing rows only resync stock
          // when the admin explicitly edited it.
          if (isNewVariant || stockDirty) {
            payload.stock = v.stock;
          }
          return payload;
        })
        .filter((v) => Object.keys((v.options ?? {}) as Record<string, string>).length > 0);

      await apiClient
        .put(`/products/${productId}/variants/replace`, {
          variants: cleanVariants,
          options: formData.options.map((o) => ({
            name: o.name,
            values: o.values,
          })),
        })
        .catch((err) => {
          console.error('Failed to replace variants:', err);
          // The save handler shows this as the one error toast.
          throw new Error(
            `Variants were not saved: ${getApiErrorMessage(err, 'please retry')}. Other changes were saved.`,
          );
        });

      // Refetch so new variant IDs, images, and any server-normalised fields
      // flow back into local state.
      const { data } = await apiClient.get(`/products/by-id/${productId}`);
      const fresh = data.data ?? data;
      const images: ProductImage[] = Array.isArray(fresh.images) ? fresh.images : [];
      const hydrated = hydrateVariants(fresh.variants, fresh.attributes);
      setExistingImages(images);
      // Reset the dirty-tracking snapshot — everything in the form now
      // matches the DB after this save, so the next Save should start fresh.
      initialStockRef.current = {
        productQuantity: fresh.quantity ?? 0,
        variants: new Map(hydrated.variants.map((v) => [fingerprintOptions(v.options), v.stock])),
      };
      setFormData((prev) => ({
        ...prev,
        quantity: fresh.quantity ?? prev.quantity,
        images: images.map((img) => img.url),
        hoverImageUrl: fresh.hoverImageUrl ?? null,
        options: hydrated.options,
        variants: hydrated.variants,
        slug: fresh.slug ?? prev.slug,
        sku: fresh.sku ?? prev.sku,
        name: fresh.name ?? prev.name,
      }));

      setLastSaved(new Date());
      toast.success('Product saved');
    } catch (err) {
      console.error('Failed to save product:', err);
      const msg = getApiErrorMessage(err, 'Failed to save product');
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // ─── Delete Handler ───────────────────────────────────────────────

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete this product?',
      description: 'This action cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }

    try {
      setIsDeleting(true);
      await apiClient.delete(`/products/${productId}`);
      toast.success('Product deleted');
      router.push('/admin/products');
    } catch (err) {
      console.error('Failed to delete product:', err);
      toast.error(getApiErrorMessage(err, 'Failed to delete product'));
    } finally {
      setIsDeleting(false);
    }
  };

  // ─── Loading State ────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-brand-600" />
          <p className="mt-3 text-sm text-gray-500">Loading product...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {confirmDialog}
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <button
            onClick={() => router.push('/admin/products')}
            className="rounded-xl p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-all"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="page-title">Edit Product</h1>
            <p className="page-subtitle">
              {formData.name || 'Untitled Product'}
              {lastSaved && (
                <span className="ml-2 text-green-600">
                  · Last saved{' '}
                  {lastSaved.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <a
            href={`/products/${formData.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm gap-1.5"
          >
            <Eye className="h-4 w-4" />
            Preview
          </a>
          <button
            onClick={handleDelete}
            disabled={isDeleting}
            className="btn btn-danger-soft btn-sm gap-1.5"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
          <button onClick={handleSave} disabled={isSaving} className="btn btn-primary gap-2">
            <Save className="h-4 w-4" />
            {isSaving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {/* Status Toggle */}
      <div className="flex flex-wrap items-center gap-3 rounded-[1.5rem] border border-foreground/[0.04] bg-card px-4 py-3 shadow-bento sm:gap-4 sm:px-5">
        <label className="flex items-center gap-3">
          <select
            value={formData.status}
            onChange={(e) => updateField('status', e.target.value)}
            className="field-input font-medium w-auto py-2.5"
          >
            <option value="ACTIVE">Visible on store</option>
            <option value="DRAFT">Hidden from store</option>
            <option value="OUT_OF_STOCK">Visible, marked out of stock</option>
            <option value="ARCHIVED">Archived (hidden)</option>
          </select>
        </label>
        <span
          className={cn(
            'pill whitespace-normal',
            formData.status === 'ACTIVE'
              ? 'bg-emerald-50 text-emerald-600'
              : formData.status === 'ARCHIVED'
                ? 'bg-gray-100 text-gray-600'
                : formData.status === 'OUT_OF_STOCK'
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-amber-50 text-amber-600',
          )}
        >
          {formData.status === 'ACTIVE'
            ? 'Customers can see and order this product.'
            : formData.status === 'ARCHIVED'
              ? 'This product is archived and hidden.'
              : formData.status === 'OUT_OF_STOCK'
                ? 'This product is out of stock.'
                : 'Hidden: customers can’t see or order it. Choose “Visible on store” and save to show it again.'}
        </span>
      </div>

      {/* Tab Navigation */}
      <nav
        className="flex gap-1 overflow-x-auto rounded-[1.5rem] border border-foreground/[0.04] bg-card p-2 shadow-bento scrollbar-none"
        aria-label="Product sections"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            aria-pressed={activeTab === tab.id}
            className={cn('chip', activeTab === tab.id && 'chip-active')}
          >
            <tab.icon className="h-4 w-4" />
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Tab Content */}
      {activeTab === 'basic' && (
        <div className="bento-card p-6 sm:p-8">
          <h2 className="mb-6 text-lg font-black text-gray-900 tracking-tight">
            Basic Information
          </h2>
          <div className="space-y-6">
            <div>
              <label htmlFor="edit-name" className="field-label">
                Product Name <span className="text-red-500">*</span>
              </label>
              <input
                id="edit-name"
                type="text"
                value={formData.name}
                onChange={(e) => updateField('name', e.target.value)}
                className={cn(
                  'field-input w-full',
                  errors.name
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                    : 'border-gray-300 focus:border-brand-500 focus:ring-brand-500',
                )}
              />
              {errors.name && <p className="field-error">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="edit-slug" className="field-label">
                URL Slug
              </label>
              <div className="flex min-w-0 overflow-hidden rounded-2xl border border-foreground/[0.06] bg-gray-50">
                <span className="inline-flex shrink-0 items-center border-r border-foreground/[0.06] px-4 text-sm font-bold text-gray-500">
                  /products/
                </span>
                <input
                  id="edit-slug"
                  type="text"
                  value={formData.slug}
                  readOnly
                  tabIndex={-1}
                  placeholder="Made from the product name"
                  className="min-w-0 flex-1 cursor-default bg-transparent px-4 py-3 text-sm font-medium text-gray-600 outline-none"
                />
              </div>
              <p className="field-hint mt-1.5">
                Made automatically from the product name, and cannot be edited. Renaming the product
                changes it; old links still redirect to the new one.
              </p>
            </div>

            <div>
              <label className="field-label">
                Description <span className="text-red-500">*</span>
              </label>
              <RichTextEditor
                value={formData.description}
                onChange={(html) => updateField('description', html)}
                placeholder="Describe the product in detail..."
                ariaLabel="Product description"
                invalid={Boolean(errors.description)}
              />
              {errors.description && <p className="field-error">{errors.description}</p>}
            </div>

            <div>
              <label className="field-label">
                Description (বাংলা)
                {formData.description.trim().length > 0 &&
                  formData.descriptionBn.trim().length === 0 && (
                    <span className="pill pill-warning ml-2 px-2 py-0.5">Bn missing</span>
                  )}
              </label>
              <RichTextEditor
                value={formData.descriptionBn}
                onChange={(html) => updateField('descriptionBn', html)}
                placeholder="পণ্যের বিস্তারিত বিবরণ..."
                ariaLabel="Product description (Bangla)"
              />
            </div>

            {/* SKU: the product's SKU, or the base every variant SKU starts with */}
            <div className="sm:max-w-md">
              <label htmlFor="edit-sku" className="field-label">
                {formData.variants.length > 0 ? 'Base SKU' : 'SKU'}
              </label>
              <input
                id="edit-sku"
                type="text"
                value={formData.sku}
                onChange={(e) => updateField('sku', e.target.value)}
                onBlur={(e) => updateField('sku', normalizeSku(e.target.value))}
                className={cn(
                  'field-input w-full uppercase',
                  errors.sku
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                    : 'border-gray-300 focus:border-brand-500 focus:ring-brand-500',
                )}
              />
              {errors.sku && <p className="field-error">{errors.sku}</p>}
              <p className="field-hint mt-1.5">
                {formData.variants.length > 0 ? (
                  <>
                    Every variant SKU starts with it, e.g.{' '}
                    <span className="font-mono">{normalizeSku(formData.sku) || 'APPLE'}-BLACK</span>
                    . Change it and the variant SKUs follow.
                  </>
                ) : (
                  'The code for this product in orders and stock lists.'
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'pricing' && (
        <PricingForm
          data={{
            price: formData.price,
            compareAtPrice: formData.compareAtPrice,
            costPrice: formData.costPrice,
            quantity: formData.quantity,
            lowStockThreshold: formData.lowStockThreshold,
            weight: formData.weight,
          }}
          onChange={(field, value) => updateField(field as keyof ProductFormData, value as never)}
          errors={errors}
          hasVariants={formData.variants.length > 0}
          variants={formData.variants}
          onOpenVariants={() => setActiveTab('variants')}
        />
      )}

      {activeTab === 'media' && (
        <MediaForm
          images={formData.images}
          onChange={(images) => updateField('images', images)}
          hoverImage={formData.hoverImageUrl}
          onHoverImageChange={(url) => updateField('hoverImageUrl', url)}
        />
      )}

      {activeTab === 'variants' && (
        <>
          <VariantStockSummary variants={formData.variants} />
          <VariantsForm
            options={formData.options}
            variants={formData.variants}
            onOptionsChange={(options) => updateField('options', options)}
            onVariantsChange={(variants) => updateField('variants', variants)}
            basePrice={formData.price}
            baseSku={normalizeSku(formData.sku)}
            productImages={formData.images}
          />
        </>
      )}

      {activeTab === 'categorization' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <CategorizationForm
            categoryId={formData.categoryId}
            brandId={formData.brandId}
            tags={formData.tags}
            isFeatured={formData.isFeatured}
            onCategoryChange={(id) => updateField('categoryId', id)}
            onBrandChange={(id) => updateField('brandId', id)}
            onTagsChange={(tags) => updateField('tags', tags)}
            onFeaturedChange={(featured) => updateField('isFeatured', featured)}
          />
          <SeoForm
            metaTitle={formData.metaTitle}
            metaDescription={formData.metaDescription}
            slug={formData.slug}
            productName={formData.name}
            onMetaTitleChange={(val) => updateField('metaTitle', val)}
            onMetaDescriptionChange={(val) => updateField('metaDescription', val)}
          />
        </div>
      )}
    </div>
  );
}
