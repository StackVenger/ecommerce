/**
 * What to write so a product's stock fields are consistent, or null:
 * a product sold in options takes its quantity from the sum of its active
 * options (BE-04), and ACTIVE/OUT_OF_STOCK follows the stock. DRAFT and
 * ARCHIVED are admin choices and keep their status.
 */
export function stockUpdateFor(product: {
  status: string;
  quantity: number;
  variants: { quantity: number }[];
}): { quantity?: number; status?: 'ACTIVE' | 'OUT_OF_STOCK' } | null {
  const hasVariants = product.variants.length > 0;
  const stock = hasVariants
    ? product.variants.reduce((sum, v) => sum + v.quantity, 0)
    : product.quantity;
  const data: { quantity?: number; status?: 'ACTIVE' | 'OUT_OF_STOCK' } = {};
  if (hasVariants && product.quantity !== stock) {
    data.quantity = stock;
  }
  if (product.status !== 'ARCHIVED' && product.status !== 'DRAFT') {
    const desired = stock <= 0 ? 'OUT_OF_STOCK' : 'ACTIVE';
    if (desired !== product.status) {
      data.status = desired;
    }
  }
  return Object.keys(data).length > 0 ? data : null;
}
