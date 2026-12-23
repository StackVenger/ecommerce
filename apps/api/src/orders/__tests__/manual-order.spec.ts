import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ManualOrderDto } from '../dto/manual-order.dto';
import { OrdersService } from '../orders.service';

const input = {
  source: 'FACEBOOK',
  items: [{ productId: 'watch', variantId: 'black', quantity: 2 }],
  customerName: ' Test Buyer ',
  phone: '+880 1712-345678',
  address: 'House 1, Road 2',
  district: 'Dhaka',
  expectedTotal: 2060,
};
const dto = (over: object = {}) => plainToInstance(ManualOrderDto, { ...input, ...over });

function build({ stock = 5 } = {}) {
  const tx = {
    productVariant: {
      updateMany: jest.fn(async ({ where }) => ({ count: stock >= where.quantity.gte ? 1 : 0 })),
    },
    product: {
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUnique: jest.fn(async () => null),
    },
    order: {
      create: jest.fn(async ({ data }) => ({ ...data, id: 'o1', items: data.items.create })),
    },
  };
  const prisma = {
    product: {
      findMany: jest.fn(async () => [
        {
          id: 'watch',
          name: 'Watch',
          slug: 'watch',
          sku: 'W',
          price: 900,
          status: 'ACTIVE',
          images: [{ url: 'main.webp' }],
          variants: [
            {
              id: 'black',
              name: 'Black',
              sku: 'W-B',
              price: 1000,
              images: [{ url: 'black.webp' }],
            },
          ],
        },
        {
          id: 'old',
          name: 'Old',
          slug: 'old',
          sku: 'O',
          price: 5,
          status: 'DRAFT',
          images: [],
          variants: [],
        },
      ]),
    },
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const events = { emit: jest.fn() };
  const shipping = {
    calculateShippingByDivision: jest.fn(async () => ({ methods: [{ cost: 60 }] })),
  };
  const service = new OrdersService(
    prisma as any,
    shipping as any,
    {} as any,
    { get: (_: string, fallback: string) => fallback } as any,
    events as any,
    {} as any,
    {} as any,
  );
  const saved = () => tx.order.create.mock.calls[0]![0].data;
  return { service, tx, events, saved };
}

describe('orders entered by staff', () => {
  it('saves the source, live prices, delivery charge and takes the stock', async () => {
    const { service, tx, events, saved } = build();
    const result = await service.createManualOrder(dto());
    expect(result.source).toBe('FACEBOOK');
    expect(saved()).toMatchObject({
      source: 'FACEBOOK',
      stockCommitted: true,
      subtotal: 2000,
      shippingCost: 60,
      totalAmount: 2060,
      guestFullName: 'Test Buyer',
      guestPhone: '01712345678',
    });
    expect(saved().shippingAddress.create).toMatchObject({ district: 'Dhaka', division: 'Dhaka' });
    expect(saved().items.create[0]).toMatchObject({
      unitPrice: 1000,
      sku: 'W-B',
      productImage: 'black.webp',
    });
    expect(saved().payments.create).toMatchObject({
      method: 'CASH_ON_DELIVERY',
      status: 'PENDING',
    });
    expect(tx.productVariant.updateMany).toHaveBeenCalledTimes(1);
    // Alerts staff and starts the courier check; no email without an address.
    expect(events.emit.mock.calls.map((c) => c[0])).toEqual(['order.placed']);
  });

  it('uses the agreed discount and delivery charge, and records a paid order', async () => {
    const { service, saved } = build();
    await service.createManualOrder(
      dto({ discount: 150.5, shippingCost: 0, expectedTotal: 1849.5, paid: true }),
    );
    expect(saved()).toMatchObject({ discountAmount: 150.5, shippingCost: 0, totalAmount: 1849.5 });
    expect(saved().payments.create).toMatchObject({ status: 'PAID', amount: 1849.5 });
  });

  it.each([
    ['a price that changed', { expectedTotal: 1500 }, /price changed/],
    ['a missing option', { items: [{ productId: 'watch', quantity: 1 }] }, /Choose an option/],
    [
      'a product not on sale',
      { items: [{ productId: 'old', quantity: 1 }] },
      /no longer available/,
    ],
    ['a discount above the products', { discount: 2001 }, /discount/],
    ['a wrong phone', { phone: '12345' }, /mobile number/],
    ['an unknown district', { district: 'Paris' }, /district/],
  ])('refuses %s', async (_name, over, message) => {
    const { service, tx } = build();
    await expect(service.createManualOrder(dto(over))).rejects.toThrow(message);
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('refuses more than is in stock', async () => {
    const { service, tx } = build({ stock: 1 });
    await expect(service.createManualOrder(dto())).rejects.toThrow(/sold out/);
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it.each([
    [{}, []],
    [{ email: '', note: ' ' }, []],
    [{ source: 'WEBSITE' }, ['source']],
    [{ source: undefined }, ['source']],
    [{ items: [] }, ['items']],
    [{ items: [{ productId: 'watch', quantity: 0 }] }, ['items']],
    [{ customerName: '  ' }, ['customerName']],
    [{ discount: -5 }, ['discount']],
  ])('checks the form: %j', async (over, fields) => {
    const errors = await validate(dto(over));
    expect(errors.map((e) => e.property)).toEqual(fields);
  });
});
