import { type CheckoutDto, PaymentMethod } from '../dto/checkout.dto';
import { OrdersService } from '../orders.service';
import { screeningStub } from '../../security/__tests__/screening-stub';

/**
 * BE-14: checkout never applied a coupon's per-customer limit, and a guest
 * could reuse a single-use coupon with a new email address.
 */
describe('OrdersService coupon limit per customer', () => {
  const coupon = {
    code: 'WELCOME10',
    isActive: true,
    startsAt: null,
    expiresAt: null,
    usageLimit: null,
    usageCount: 0,
    minOrderAmount: null,
    perUserLimit: 1,
    type: 'PERCENTAGE',
    value: 10,
    maxDiscount: null,
  };

  function build(previousUses: number) {
    const prisma = {
      cart: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cart-1',
          items: [
            {
              productId: 'p1',
              variantId: null,
              quantity: 1,
              price: 3000,
              variant: null,
              product: { id: 'p1', name: 'Watch', quantity: 5, status: 'ACTIVE', price: 3000 },
            },
          ],
        }),
      },
      coupon: { findUnique: jest.fn().mockResolvedValue(coupon) },
      order: { count: jest.fn().mockResolvedValue(previousUses) },
    };
    const shipping = {
      calculateShippingByDivision: jest
        .fn()
        .mockResolvedValue({ methods: [{ id: 'standard', cost: 0 }] }),
    };
    const settings = {
      getPublicSettings: jest.fn().mockResolvedValue({
        payment: { enable_cod: true, max_cod_amount: 0, cod_limit_enabled: false },
      }),
    };
    const service = new OrdersService(
      prisma as any,
      shipping as any,
      {} as any,
      {} as any,
      {} as any,
      settings as any,
      screeningStub() as any,
    );
    return { service, prisma };
  }

  const dto: CheckoutDto = {
    shippingMethodId: 'standard',
    paymentMethod: PaymentMethod.COD,
    couponCode: 'welcome10',
    guestFullName: 'Trial User',
    guestPhone: '+880 1712-345678',
    guestEmail: 'New.Address@example.com',
    shippingAddressLine1: '1 Test Road',
    shippingDivision: 'Chattogram',
    shippingDistrict: 'Chattogram',
    shippingPostalCode: '4000',
  };

  it('refuses a single-use coupon a guest already used with the same phone', async () => {
    const { service, prisma } = build(1);
    const result = await service.validateCheckout(dto, undefined, 'sess');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/already used this coupon/);
    const where = prisma.order.count.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: 'CANCELLED' });
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { guestPhone: '01712345678' },
        { guestEmail: { equals: 'new.address@example.com', mode: 'insensitive' } },
      ]),
    );
  });

  it('applies the coupon for a first-time customer', async () => {
    const { service } = build(0);
    const result = await service.validateCheckout(dto, undefined, 'sess');
    expect(result.errors).toEqual([]);
    expect(result.discount).toBe(300);
  });
});
