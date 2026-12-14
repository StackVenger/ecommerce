import { type Prisma } from '@prisma/client';

/**
 * What customers see in product lists. Plain lists and category pages show
 * products on sale only; a search also finds sold-out products, so people can
 * still find something they saw before. Those come after the in-stock ones
 * (ProductStatus sorts ACTIVE before OUT_OF_STOCK).
 */
export function customerListingWhere(isSearch: boolean): Prisma.ProductWhereInput['status'] {
  return isSearch ? { in: ['ACTIVE', 'OUT_OF_STOCK'] } : 'ACTIVE';
}

export function customerListingOrder(
  isSearch: boolean,
  order: Prisma.ProductOrderByWithRelationInput,
): Prisma.ProductOrderByWithRelationInput[] {
  return isSearch ? [{ status: 'asc' }, order] : [order];
}
