'use client';

import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { apiClient } from '@/lib/api/client';

export interface CouponProduct {
  id: string;
  name: string;
  slug: string;
}

interface Props {
  value: CouponProduct[];
  onChange: (next: CouponProduct[]) => void;
}

/** Search products by name or SKU and pick the ones a coupon is for. */
export function CouponProductPicker({ value, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CouponProduct[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      apiClient
        .get<{ data: CouponProduct[] }>('/products', { params: { search: q, limit: 8 } })
        .then(({ data }) => {
          if (alive) {
            setResults((data.data ?? []).map(({ id, name, slug }) => ({ id, name, slug })));
          }
        })
        .catch(() => alive && setResults([]))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const chosen = new Set(value.map((p) => p.id));
  const add = (p: CouponProduct) => {
    if (!chosen.has(p.id)) {
      onChange([...value, p]);
    }
    setQuery('');
    setResults([]);
  };

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search products to add…"
          aria-label="Search products"
          className="field-input w-full pl-9"
        />
        {loading && (
          <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />
        )}
        {results.length > 0 && (
          <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto overscroll-contain border border-gray-200 bg-card shadow-lg">
            {results.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => add(p)}
                  disabled={chosen.has(p.id)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-50 disabled:text-gray-400"
                >
                  <span className="truncate">{p.name}</span>
                  {chosen.has(p.id) && <span className="shrink-0 text-xs">Added</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {value.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {value.map((p) => (
            <li
              key={p.id}
              className="inline-flex max-w-full items-center gap-1 border border-gray-200 bg-gray-50 py-1 pl-2 pr-1 text-xs text-gray-700"
            >
              <span className="truncate">{p.name}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.id !== p.id))}
                className="p-0.5 text-gray-400 hover:text-red-600"
                aria-label={`Remove ${p.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
