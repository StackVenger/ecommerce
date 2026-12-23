'use client';

import { Package, Search } from 'lucide-react';
import { useEffect, useState } from 'react';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

interface Picture {
  url: string;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  price: number | string;
  quantity: number;
  images?: Picture[];
  variants?: {
    id: string;
    name: string;
    price: number | string;
    quantity: number;
    images?: Picture[];
  }[];
}

/** A product, or one option of it, that can be put on an order. */
export interface OrderLine {
  key: string;
  productId: string;
  variantId?: string;
  name: string;
  option?: string;
  image?: string;
  price: number;
  stock: number;
}

/** One line per option; a product without options is a single line. */
export function linesOf(product: Product): OrderLine[] {
  const base = { productId: product.id, name: product.name };
  const image = product.images?.[0]?.url;
  if (!product.variants?.length) {
    return [
      { ...base, key: product.id, image, price: Number(product.price), stock: product.quantity },
    ];
  }
  return product.variants.map((v) => ({
    ...base,
    key: v.id,
    variantId: v.id,
    option: v.name,
    image: v.images?.[0]?.url ?? image,
    price: Number(v.price),
    stock: v.quantity,
  }));
}

export function LineImage({ src }: { src?: string }) {
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden border border-gray-200 bg-gray-50">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <Package className="h-5 w-5 text-gray-300" />
      )}
    </div>
  );
}

/** Search products on sale and add them, option by option, to an order. */
export function ProductPicker({
  quantities,
  onAdd,
}: {
  /** How many of each line are on the order already, by line key. */
  quantities: Record<string, number>;
  onAdd: (line: OrderLine) => void;
}) {
  const [term, setTerm] = useState('');
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const search = term.trim();
    setError(null);
    if (!search) {
      setLines([]);
      setState('idle');
      return undefined;
    }
    setState('loading');
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await apiClient.get('/products', {
          params: { search, status: 'ACTIVE', limit: 8 },
        });
        const found: Product[] = Array.isArray(data) ? data : (data.data?.data ?? data.data ?? []);
        if (!cancelled) {
          setLines(found.flatMap(linesOf));
        }
      } catch (err) {
        if (!cancelled) {
          setLines([]);
          setError(getApiErrorMessage(err, 'Could not search products'));
        }
      } finally {
        if (!cancelled) {
          setState('done');
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term]);

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          // Enter searches; it must not submit the order.
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          placeholder="Search by product name or SKU"
          aria-label="Search products"
          className="field-input pl-11"
        />
      </div>
      <div aria-live="polite">
        {error && <p className="field-error">{error}</p>}
        {state === 'loading' && lines.length === 0 && (
          <p className="mt-3 text-sm text-gray-500">Searching…</p>
        )}
        {state === 'done' && !error && lines.length === 0 && (
          <p className="mt-3 text-sm text-gray-500">No products on sale match your search.</p>
        )}
      </div>
      {lines.length > 0 && (
        <ul className="mt-3 max-h-80 divide-y divide-gray-200 overflow-y-auto border border-gray-200">
          {lines.map((line) => {
            const added = quantities[line.key] ?? 0;
            const left = line.stock - added;
            return (
              <li key={line.key} className="flex items-center gap-3 p-3">
                <LineImage src={line.image} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-medium text-gray-900">{line.name}</p>
                  <p className="text-xs text-gray-500">
                    {line.option && `${line.option} · `}৳{line.price.toLocaleString('en-IN')} ·{' '}
                    {line.stock > 0 ? `${line.stock} in stock` : 'Out of stock'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={left <= 0}
                  onClick={() => onAdd(line)}
                  aria-label={`Add ${line.name}${line.option ? `, ${line.option}` : ''}`}
                  className="btn btn-soft btn-sm shrink-0"
                >
                  {added > 0 ? `Added (${added})` : 'Add'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
