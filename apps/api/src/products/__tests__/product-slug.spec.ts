import { ConflictException } from '@nestjs/common';

import { productSlug } from '../product-slug';
import { ProductsService } from '../products.service';

describe('product URL slug', () => {
  it('is the name followed by price-in-bangladesh', () => {
    expect(productSlug('vivo f23')).toBe('vivo-f23-price-in-bangladesh');
    expect(productSlug('  Samsung Galaxy S24 Ultra (12/256GB)! ')).toBe(
      'samsung-galaxy-s24-ultra-12256gb-price-in-bangladesh',
    );
    expect(productSlug('Casio G-Shock  GA_2100')).toBe('casio-g-shock-ga-2100-price-in-bangladesh');
  });

  it('does not repeat the suffix when the name already says it', () => {
    expect(productSlug('Vivo F23 Price in Bangladesh')).toBe('vivo-f23-price-in-bangladesh');
  });

  it('is empty for a name with no Latin letters or digits', () => {
    expect(productSlug('ঘড়ি')).toBe('');
  });
});

describe('duplicate product names', () => {
  const dto = { name: 'Vivo F23', description: 'x', price: 100, categoryId: 'c1' } as any;

  function serviceWith(found: { byName?: object | null; bySlug?: object | null }) {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(found.byName ?? null),
        findUnique: jest.fn().mockResolvedValue(found.bySlug ?? null),
        create: jest.fn(),
      },
      category: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
    };
    return { service: new ProductsService(prisma as any, {} as any), prisma };
  }

  it('refuses a new product whose name is already used (any letter case)', async () => {
    const { service, prisma } = serviceWith({ byName: { id: 'p0', name: 'vivo f23' } });
    await expect(service.create(dto)).rejects.toThrow(ConflictException);
    await expect(service.create(dto)).rejects.toThrow('A product named "vivo f23" already exists');
    expect(prisma.product.findFirst.mock.calls[0][0].where.name).toEqual({
      equals: 'Vivo F23',
      mode: 'insensitive',
    });
    expect(prisma.product.create).not.toHaveBeenCalled();
  });

  it('refuses a name that gives the same URL as another product', async () => {
    const { service } = serviceWith({ bySlug: { id: 'p0', name: 'Vivo-F23' } });
    await expect(service.create({ ...dto, name: 'Vivo F23!' })).rejects.toThrow(
      'A product named "Vivo-F23" already exists',
    );
  });
});
