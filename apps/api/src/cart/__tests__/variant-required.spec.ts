import { BadRequestException } from '@nestjs/common';

import { CartService } from '../cart.service';

/** A product sold in options could be added with no option chosen (CART-10). */
describe('CartService.addItem for products with options', () => {
  function build(activeVariants: number) {
    const prisma = {
      product: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'p1', status: 'ACTIVE', quantity: 5, price: 1000 }),
      },
      productVariant: { count: jest.fn().mockResolvedValue(activeVariants), findFirst: jest.fn() },
      cart: { findFirst: jest.fn().mockRejectedValue(new Error('stop: reached cart lookup')) },
    };
    return new CartService(prisma as any);
  }

  it('asks the customer to choose an option when none was sent', async () => {
    await expect(
      build(2).addItem({ productId: 'p1', quantity: 1 } as any, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets products without options through', async () => {
    await expect(build(0).addItem({ productId: 'p1', quantity: 1 } as any, 'u1')).rejects.toThrow(
      'stop: reached cart lookup',
    );
  });
});
