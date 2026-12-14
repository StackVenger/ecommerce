/**
 * One-off: give every product a base SKU from its name and every variant
 * the base plus its option values (APPLE, APPLE-BLACK, APPLE-RED). Orders
 * keep the SKU they were placed with.
 *
 *   node dist/scripts/rename-product-skus.js           # dry run, prints the plan
 *   node dist/scripts/rename-product-skus.js --apply   # writes it
 *
 * One transaction, two passes through temporary SKUs so products and
 * variants can swap SKUs without a unique-key clash.
 */
import { PrismaClient } from '@prisma/client';

import { planProductSkus, type SkuRow } from './product-sku-plan';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaClient();
  try {
    const products = await prisma.product.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        sku: true,
        attributes: { orderBy: { createdAt: 'asc' }, select: { id: true } },
        variants: {
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            name: true,
            sku: true,
            attributeValues: { select: { attributeId: true, value: true } },
          },
        },
      },
    });
    const rows: SkuRow[] = products.map((p) => {
      const order = new Map(p.attributes.map((a, i) => [a.id, i]));
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        variants: p.variants.map((v) => ({
          id: v.id,
          name: v.name,
          sku: v.sku,
          values: [...v.attributeValues]
            .sort((a, b) => (order.get(a.attributeId) ?? 99) - (order.get(b.attributeId) ?? 99))
            .map((av) => av.value),
        })),
      };
    });
    const changes = planProductSkus(rows);
    const variantCount = rows.reduce((n, r) => n + r.variants.length, 0);

    console.log(
      `${rows.length} products, ${variantCount} variants: ${changes.length} SKUs to change`,
    );
    for (const c of changes) {
      console.log(`  ${c.kind === 'variant' ? '  ' : ''}${c.from}  ->  ${c.to}`);
    }
    if (!apply || changes.length === 0) {
      console.log(apply ? 'Nothing to do.' : 'Dry run: nothing written. Add --apply to change.');
      return;
    }

    await prisma.$transaction(
      async (tx) => {
        for (const c of changes) {
          const data = { sku: `TMP-${c.id}` };
          if (c.kind === 'product') {
            await tx.product.update({ where: { id: c.id }, data });
          } else {
            await tx.productVariant.update({ where: { id: c.id }, data });
          }
        }
        for (const c of changes) {
          const data = { sku: c.to };
          if (c.kind === 'product') {
            await tx.product.update({ where: { id: c.id }, data });
          } else {
            await tx.productVariant.update({ where: { id: c.id }, data });
          }
        }
      },
      { timeout: 300_000 },
    );
    console.log(`Changed ${changes.length} SKUs.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
