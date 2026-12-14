import { type PrismaService } from '../prisma/prisma.service';

/**
 * Product ids by stock condition — the same rule as the admin Stock column
 * (apps/web components/admin/products/stock-status.tsx):
 *
 * - out:     no active variants and quantity <= 0, or every active
 *            variant has quantity <= 0
 * - restock: no active variants and 0 < quantity <= the product's alert
 *            level (Inventory.lowStockThreshold, 10 if none); or some
 *            active variant still in stock and some active variant at or
 *            below its own alert level (sold out included)
 */
export async function productIdsByStock(
  prisma: PrismaService,
  kind: 'out' | 'restock',
): Promise<string[]> {
  const rows =
    kind === 'out'
      ? await prisma.$queryRaw<{ id: string }[]>`
          SELECT p.id FROM products p
          WHERE (
            NOT EXISTS (SELECT 1 FROM product_variants v
                        WHERE v."productId" = p.id AND v."isActive")
            AND p.quantity <= 0
          ) OR (
            EXISTS (SELECT 1 FROM product_variants v
                    WHERE v."productId" = p.id AND v."isActive")
            AND NOT EXISTS (SELECT 1 FROM product_variants v
                            WHERE v."productId" = p.id AND v."isActive" AND v.quantity > 0)
          )`
      : await prisma.$queryRaw<{ id: string }[]>`
          SELECT p.id FROM products p
          LEFT JOIN inventories i ON i."productId" = p.id
          WHERE (
            NOT EXISTS (SELECT 1 FROM product_variants v
                        WHERE v."productId" = p.id AND v."isActive")
            AND p.quantity > 0
            AND p.quantity <= COALESCE(i."lowStockThreshold", 10)
          ) OR (
            EXISTS (SELECT 1 FROM product_variants v
                    WHERE v."productId" = p.id AND v."isActive" AND v.quantity > 0)
            AND EXISTS (SELECT 1 FROM product_variants v
                        WHERE v."productId" = p.id AND v."isActive"
                          AND v.quantity <= v."lowStockThreshold")
          )`;
  return rows.map((r) => r.id);
}
