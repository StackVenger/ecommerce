import { productSlug } from '../products/product-slug';

export interface SlugRow {
  id: string;
  name: string;
  slug: string;
}

export interface SlugPlan {
  /** Products whose slug moves to the new format. */
  rename: Array<{ id: string; name: string; from: string; to: string }>;
  /** Already in the new format. */
  unchanged: number;
  /** Left alone, with the reason (duplicate name, no Latin letters…). */
  skipped: Array<{ id: string; name: string; slug: string; reason: string }>;
}

/**
 * Works out the new URL slug ("<name>-price-in-bangladesh") for every
 * existing product. Products that would end up with the same slug (names
 * that differ only in case or punctuation) are left alone and reported, so
 * the admin can rename them; so are names with no Latin letters or digits.
 */
export function planProductSlugs(rows: SlugRow[]): SlugPlan {
  const plan: SlugPlan = { rename: [], unchanged: 0, skipped: [] };
  const byTarget = new Map<string, SlugRow[]>();
  for (const row of rows) {
    const to = productSlug(row.name);
    if (!to) {
      plan.skipped.push({ ...row, reason: 'name has no Latin letters or digits' });
      continue;
    }
    byTarget.set(to, [...(byTarget.get(to) ?? []), row]);
  }
  const current = new Map(rows.map((r) => [r.slug, r.id]));
  for (const [to, group] of byTarget) {
    if (group.length > 1) {
      for (const row of group) {
        plan.skipped.push({
          ...row,
          reason: `same name as ${group
            .filter((g) => g.id !== row.id)
            .map((g) => `"${g.name}"`)
            .join(', ')}`,
        });
      }
      continue;
    }
    const [row] = group;
    if (!row) {
      continue;
    }
    if (row.slug === to) {
      plan.unchanged++;
      continue;
    }
    // Another product still holds this slug (and is not moving off it).
    const holder = current.get(to);
    if (holder && holder !== row.id) {
      const holderRow = rows.find((r) => r.id === holder);
      const holderMoves = holderRow && productSlug(holderRow.name) !== to;
      if (!holderMoves) {
        plan.skipped.push({ ...row, reason: `URL ${to} is taken by another product` });
        continue;
      }
    }
    plan.rename.push({ id: row.id, name: row.name, from: row.slug, to });
  }
  return plan;
}
