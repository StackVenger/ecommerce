import { skuBaseFromName, variantSku } from '../products/product-sku';

export interface SkuRow {
  id: string;
  name: string;
  sku: string;
  /** Oldest first; each with its option values in the product's option order. */
  variants: Array<{ id: string; name: string; sku: string; values: string[] }>;
}

export interface SkuChange {
  kind: 'product' | 'variant';
  id: string;
  label: string;
  from: string;
  to: string;
}

function unique(sku: string, taken: Set<string>): string {
  let candidate = sku;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = `${sku}-${n}`;
  }
  taken.add(candidate);
  return candidate;
}

/**
 * New SKUs for every product (oldest first): a base from the name, and for
 * each variant the base plus its option values (APPLE → APPLE-BLACK). A clash
 * gets -2, -3… Only SKUs that actually change are returned.
 */
export function planProductSkus(rows: SkuRow[]): SkuChange[] {
  const productSkus = new Set<string>();
  const variantSkus = new Set<string>();
  const changes: SkuChange[] = [];
  for (const row of rows) {
    const base = unique(skuBaseFromName(row.name) || 'PRODUCT', productSkus);
    if (base !== row.sku) {
      changes.push({ kind: 'product', id: row.id, label: row.name, from: row.sku, to: base });
    }
    for (const v of row.variants) {
      const values = v.values.length > 0 ? v.values : v.name.split(/\s*[/,|]\s*/);
      const to = unique(variantSku(base, values), variantSkus);
      if (to !== v.sku) {
        changes.push({
          kind: 'variant',
          id: v.id,
          label: `${row.name} (${v.name})`,
          from: v.sku,
          to,
        });
      }
    }
  }
  return changes;
}
