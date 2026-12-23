import { CartService } from '../cart.service';

const line = (productId: string, price: number) => ({
  id: `line-${productId}`,
  productId,
  variantId: null,
  quantity: 1,
  price,
  product: { name: productId, quantity: 5 },
});

/** A signed-in customer's cart that already holds coupon SAVE for "Edifice". */
function build(items: ReturnType<typeof line>[], coupon: object | null = {}) {
  const cart = {
    id: 'c1',
    userId: 'u1',
    couponCode: 'SAVE' as string | null,
    discount: 0,
    items,
  };
  const prisma = {
    cart: {
      update: jest.fn(async ({ data }) => Object.assign(cart, data)),
    },
    coupon: {
      findUnique: jest.fn(async () =>
        coupon
          ? {
              code: 'SAVE',
              type: 'FIXED_AMOUNT',
              value: 100,
              isActive: true,
              startsAt: new Date(0),
              expiresAt: null,
              usageLimit: null,
              usageCount: 0,
              minOrderAmount: null,
              applicableProducts: ['edifice'],
              applicableCategories: [],
              ...coupon,
            }
          : null,
      ),
    },
    product: { findMany: jest.fn(async () => [{ name: 'Casio Edifice' }]) },
  };
  const service = new CartService(prisma as any) as any;
  service.findCartRaw = async () => cart;
  service.getCartByIdSummary = async () => service.summarize(cart);
  return { service, cart, load: () => service.summarize(cart) };
}

describe('a coupon on the cart', () => {
  it('gives its discount on its own product, with no message', async () => {
    const cart = await build([line('edifice', 1000), line('seiko', 500)]).load();
    expect(cart).toMatchObject({ discount: 100, total: 1400, couponMessage: null });
  });

  it('says which product it is for once that product is gone, and comes back with it', async () => {
    const { cart, load } = build([line('seiko', 500)]);
    const without = await load();
    expect(without).toMatchObject({ couponCode: 'SAVE', discount: 0, total: 500 });
    expect(without.couponMessage).toMatch(/only works for "Casio Edifice"/);
    cart.items.push(line('edifice', 1000));
    expect(await load()).toMatchObject({ discount: 100, couponMessage: null });
  });

  it('is refused with the same words when entered for another product', async () => {
    const { service, cart } = build([line('seiko', 500)]);
    cart.couponCode = null;
    await expect(service.applyCoupon({ code: 'save' }, 'u1')).rejects.toThrow(
      /only works for "Casio Edifice"/,
    );
    expect(cart.couponCode).toBeNull();
  });

  it.each([
    ['switched off', { isActive: false }, /no longer active/],
    ['expired', { expiresAt: new Date(1) }, /expired/],
    ['used up', { usageLimit: 3, usageCount: 3 }, /usage limit/],
    ['below its minimum', { minOrderAmount: 5000 }, /৳5,000 or more of its own products/],
    ['deleted', null, /no longer available/],
  ])('explains a coupon that is %s', async (_name, coupon, message) => {
    const cart = await build([line('edifice', 1000)], coupon).load();
    expect(cart.discount).toBe(0);
    expect(cart.couponMessage).toMatch(message);
  });
});
