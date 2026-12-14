/**
 * One-off: move every existing product to the "<name>-price-in-bangladesh"
 * URL. Old URLs are kept as aliases, so links and search results redirect.
 *
 *   node dist/scripts/rename-product-slugs.js           # dry run, prints the plan
 *   node dist/scripts/rename-product-slugs.js --apply   # writes it
 *
 * All renames happen in one transaction (two passes through temporary
 * slugs, so products can swap slugs without a unique-key clash).
 */
import { PrismaClient } from '@prisma/client';

import { planProductSlugs } from './product-slug-plan';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.product.findMany({ select: { id: true, name: true, slug: true } });
    const plan = planProductSlugs(rows);

    console.log(
      `${rows.length} products: ${plan.rename.length} to rename, ${plan.unchanged} already done, ${plan.skipped.length} skipped`,
    );
    for (const r of plan.rename) {
      console.log(`  ${r.from}  ->  ${r.to}`);
    }
    for (const s of plan.skipped) {
      console.log(`  SKIPPED "${s.name}" (${s.slug}): ${s.reason}`);
    }
    if (!apply || plan.rename.length === 0) {
      console.log(apply ? 'Nothing to do.' : 'Dry run: nothing written. Add --apply to rename.');
      return;
    }

    await prisma.$transaction(
      async (tx) => {
        for (const r of plan.rename) {
          await tx.product.update({ where: { id: r.id }, data: { slug: `tmp-${r.id}` } });
        }
        for (const r of plan.rename) {
          await tx.product.update({ where: { id: r.id }, data: { slug: r.to } });
          // The new slug must not linger as an alias of some other product.
          await tx.productSlugAlias.deleteMany({ where: { oldSlug: r.to } });
        }
        const newSlugs = new Set(plan.rename.map((r) => r.to));
        for (const r of plan.rename) {
          if (newSlugs.has(r.from)) {
            continue; // another product now lives at this URL
          }
          await tx.productSlugAlias.upsert({
            where: { oldSlug: r.from },
            create: { oldSlug: r.from, productId: r.id },
            update: { productId: r.id },
          });
        }
      },
      { timeout: 120_000 },
    );
    console.log(`Renamed ${plan.rename.length} products; old URLs redirect.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
