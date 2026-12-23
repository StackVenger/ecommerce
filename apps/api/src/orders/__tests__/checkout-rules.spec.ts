import { type CheckoutDto, PaymentMethod } from '../dto/checkout.dto';
import { OrdersService } from '../orders.service';
import { SHIPPING_SETTINGS } from './shipping-fixtures';
import { ShippingService } from '../shipping.service';
import { screeningStub } from '../../security/__tests__/screening-stub';

/**
 * Checkout business rules that the storefront promises customers:
 * - Cash on Delivery has no limit unless the admin turns the COD limit on.
 * - No online payment is accepted yet (card, bKash, Nagad, Rocket).
 * - Shipping zone follows the delivery district, not the division.
 * - Guests must leave a name and a valid Bangladeshi mobile number.
 */
describe('OrdersService.validateCheckout — checkout rules', () => {
  const publicSettings = (
    payment: Partial<{
      enable_cod: boolean;
      enable_stripe: boolean;
      max_cod_amount: number;
      cod_limit_enabled: boolean;
    }>,
  ) => ({
    shipping: SHIPPING_SETTINGS,
    payment: {
      enable_cod: true,
      enable_stripe: false,
      max_cod_amount: 10000,
      cod_limit_enabled: false,
      ...payment,
    },
  });

  function build(price: number, payment = {}) {
    const settings = { getPublicSettings: jest.fn().mockResolvedValue(publicSettings(payment)) };
    const prisma = {
      cart: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cart-1',
          items: [
            {
              productId: 'p1',
              variantId: null,
              quantity: 1,
              price,
              variant: null,
              product: { id: 'p1', name: 'Watch', quantity: 5, status: 'ACTIVE', price },
            },
          ],
        }),
      },
      address: { findFirst: jest.fn() },
      coupon: { findUnique: jest.fn() },
    };
    const shipping = new ShippingService(prisma as any, settings as any);
    const service = new OrdersService(
      prisma as any,
      shipping,
      {} as any,
      {} as any,
      {} as any,
      settings as any,
      screeningStub() as any,
    );
    return { service };
  }

  const guestDto = (overrides: Partial<CheckoutDto> = {}): CheckoutDto => ({
    shippingMethodId: 'standard',
    paymentMethod: PaymentMethod.COD,
    guestFullName: 'Trial User',
    guestPhone: '01700000000',
    shippingFullName: 'Trial User',
    shippingPhone: '01700000000',
    shippingAddressLine1: '123 Test Road',
    shippingDivision: 'Chattogram',
    shippingDistrict: 'Chattogram',
    shippingArea: 'Agrabad',
    shippingPostalCode: '4000',
    ...overrides,
  });

  it('accepts Cash on Delivery of any amount while the COD limit is off', async () => {
    const { service } = build(185000);
    const result = await service.validateCheckout(guestDto(), undefined, 'sess');
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('rejects Cash on Delivery above the limit once the admin turns it on', async () => {
    const { service } = build(13500, { cod_limit_enabled: true });
    const result = await service.validateCheckout(guestDto(), undefined, 'sess');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/Cash on Delivery.*10,000/);
  });

  it('accepts Cash on Delivery at or below the COD limit', async () => {
    const { service } = build(9000, { cod_limit_enabled: true });
    const result = await service.validateCheckout(guestDto(), undefined, 'sess');
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('rejects card payment even if Stripe is switched on (not connected yet)', async () => {
    const { service } = build(3000, { enable_stripe: true });
    const result = await service.validateCheckout(
      guestDto({ paymentMethod: PaymentMethod.CARD }),
      undefined,
      'sess',
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/coming soon/i);
  });

  it('rejects bKash, which has no payment gateway yet', async () => {
    const { service } = build(3000, { enable_stripe: true });
    const result = await service.validateCheckout(
      guestDto({ paymentMethod: PaymentMethod.BKASH }),
      undefined,
      'sess',
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/coming soon/i);
  });

  it('rejects Cash on Delivery when COD is disabled', async () => {
    const { service } = build(500, { enable_cod: false });
    const result = await service.validateCheckout(guestDto(), undefined, 'sess');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/Cash on Delivery is not available/);
  });

  it('gives free standard shipping above the threshold', async () => {
    const { service } = build(9000);
    const result = await service.validateCheckout(guestDto(), undefined, 'sess');
    expect(result.shippingCost).toBe(0);
    expect(result.total).toBe(9000);
  });

  it('prices shipping by district: Faridpur (Dhaka division) is outside Dhaka', async () => {
    const { service } = build(1000);
    const result = await service.validateCheckout(
      guestDto({ shippingDivision: 'Dhaka', shippingDistrict: 'Faridpur' }),
      undefined,
      'sess',
    );
    expect(result.shippingCost).toBe(120);
  });

  it('requires a guest phone number in Bangladeshi mobile format', async () => {
    const { service } = build(1000);
    const missing = await service.validateCheckout(
      guestDto({ guestPhone: undefined, shippingPhone: undefined }),
      undefined,
      'sess',
    );
    expect(missing.valid).toBe(false);
    expect(missing.errors.join(' ')).toMatch(/phone/i);

    const bad = await service.validateCheckout(
      guestDto({ guestPhone: '12345', shippingPhone: '12345' }),
      undefined,
      'sess',
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors.join(' ')).toMatch(/mobile number/i);
  });

  it('requires a guest name', async () => {
    const { service } = build(1000);
    const result = await service.validateCheckout(
      guestDto({ guestFullName: undefined, shippingFullName: undefined }),
      undefined,
      'sess',
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/name is required/i);
  });

  // A signed-in customer can type an address at checkout instead of saving one first.
  const memberDto = (overrides: Partial<CheckoutDto> = {}): CheckoutDto => {
    const { guestFullName: _n, guestPhone: _p, ...rest } = guestDto(overrides);
    return rest;
  };

  it('lets a signed-in customer check out with a typed address (no saved address)', async () => {
    const { service } = build(1500);
    const result = await service.validateCheckout(memberDto(), 'user-1');
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.shippingCost).toBe(120); // Dhaka-based fixture: Chattogram is outside
  });

  it('defaults to standard delivery when no delivery option is sent', async () => {
    const { service } = build(1500);
    const result = await service.validateCheckout(
      memberDto({ shippingMethodId: undefined }),
      'user-1',
    );
    expect(result.valid).toBe(true);
    expect(result.shippingCost).toBe(120);
  });

  it("rejects a typed address whose district isn't in the chosen division", async () => {
    const { service } = build(1500);
    const result = await service.validateCheckout(
      memberDto({ shippingDivision: 'Dhaka', shippingDistrict: 'Chattogram' }),
      'user-1',
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/Chattogram district is in Chattogram division/);
  });

  it('requires a valid mobile number on a typed address', async () => {
    const { service } = build(1500);
    const result = await service.validateCheckout(memberDto({ shippingPhone: '12345' }), 'user-1');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/11-digit/);
  });
});
