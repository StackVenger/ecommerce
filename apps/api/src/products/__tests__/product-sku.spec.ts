import { BadRequestException, ConflictException } from '@nestjs/common';

import { ProductsService } from '../products.service';

/**
 * A product without variants has one SKU (the admin's, or generated). A
 * product with variants is sold by variant, each with its own SKU. A taken
 * SKU is refused with a message instead of being dropped silently.
 */
describe('product and variant SKUs', () => {
  const dto = { name: 'Vivo F23', description: 'xxxxxxxxxx', price: 100, categoryId: 'c1' } as any;

  function service(prisma: Record<string, unknown>) {
    return new ProductsService(prisma as any, {} as any);
  }

  it('uses the SKU the admin typed when creating a product', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'p1', slug: 's' });
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create,
      },
      category: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
      inventory: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    await service(prisma)
      .create({ ...dto, sku: 'vivo-f23 ' })
      .catch(() => undefined);
    expect(create.mock.calls[0][0].data.sku).toBe('VIVO-F23');
  });

  it('refuses a SKU another product has, naming it', async () => {
    const prisma = {
      product: {
        // name check: free; SKU check: taken
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'p0', name: 'Vivo F25' }),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      category: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
    };
    await expect(service(prisma).create({ ...dto, sku: 'VF23' })).rejects.toThrow(
      new ConflictException('SKU "VF23" is already used by "Vivo F25"'),
    );
    expect(prisma.product.create).not.toHaveBeenCalled();
  });

  it('refuses two variants with the same SKU', async () => {
    const prisma = {
      product: { findUnique: jest.fn().mockResolvedValue({ id: 'p1', slug: 'vivo', price: 100 }) },
      productVariant: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const variants = [
      { options: { Color: 'Red' }, sku: 'VF23-A', isActive: true },
      { options: { Color: 'Blue' }, sku: 'vf23-a', isActive: true },
    ];
    await expect(
      service(prisma).replaceVariants('p1', { variants, options: [] } as any),
    ).rejects.toThrow(new BadRequestException('Two variants have the same SKU "VF23-A"'));
  });

  it("refuses a variant SKU another product's variant has", async () => {
    const findFirst = jest.fn().mockResolvedValue({ sku: 'VF23-A', product: { name: 'Vivo F25' } });
    const prisma = {
      product: { findUnique: jest.fn().mockResolvedValue({ id: 'p1', slug: 'vivo', price: 100 }) },
      productVariant: { findFirst },
    };
    const variants = [{ options: { Color: 'Red' }, sku: 'VF23-A', isActive: true }];
    await expect(
      service(prisma).replaceVariants('p1', { variants, options: [] } as any),
    ).rejects.toThrow(new ConflictException('SKU "VF23-A" is already used by "Vivo F25"'));
    expect(findFirst.mock.calls[0][0].where).toEqual({
      sku: { in: ['VF23-A'] },
      NOT: { productId: 'p1' },
    });
  });
});
